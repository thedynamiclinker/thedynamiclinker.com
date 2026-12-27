package org.ld0.tabulate;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.JsonReader;
import android.util.JsonToken;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.StringReader;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;
import org.json.JSONException;

public final class MainActivity extends Activity {
    private static final int MIC = 1, PICK = 2, CREATE_XML = 3, CREATE_AUDIO = 4;
    private static final int PAPER = 0xfff5f0e4;
    private WebView page;
    private ValueCallback<Uri[]> picker;
    private String pendingXml;
    private final ExecutorService audioIO = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private AudioExport exporting;
    private Capture capture;
    private ChatAssistant account;
    private boolean foreground, requesting, startPending;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        audioIO.execute(() -> SharedAudio.clean(getApplicationContext()));
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(PAPER);
        page = new WebView(this);
        page.setBackgroundColor(PAPER);
        frame.addView(page);
        setContentView(frame);
        fitWindow(frame);

        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // file:///android_asset remains available. No network or arbitrary file access.
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return true; }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
        });
        page.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*"), PICK);
                } catch (ActivityNotFoundException e) {
                    picker.onReceiveValue(null);
                    picker = null;
                    emit("error", "No file picker is available on this device.");
                }
                return true;
            }
        });
        page.addJavascriptInterface(new Bridge(), "TabulateAndroid");
        account = ChatAssistant.attach(this, page);
        page.addJavascriptInterface(account, "TabulatePlan");
        page.loadUrl("file:///android_asset/index.html");
    }

    private void fitWindow(FrameLayout root) {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
            int dark = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            root.post(() -> {
                WindowInsetsController bars = root.getWindowInsetsController();
                if (bars != null) bars.setSystemBarsAppearance(dark, dark);
            });
            window.setNavigationBarColor(PAPER);
            root.requestApplyInsets();
        } else if (Build.VERSION.SDK_INT >= 26) {
            window.setNavigationBarColor(PAPER);
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                    | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    @Override public void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if (code == PICK && picker != null) {
            picker.onReceiveValue(uri == null ? null : new Uri[]{uri});
            picker = null;
        } else if (code == CREATE_XML) {
            String xml = pendingXml;
            pendingXml = null;
            if (result != RESULT_OK) return;
            if (uri == null || xml == null) {
                emit("error", "Could not save the score. Please export it again.");
                return;
            }
            writeScore(uri, xml);
        } else if (code == CREATE_AUDIO) {
            if (exporting == null || !exporting.choosing || exporting.text != null) return;
            if (result != RESULT_OK) {
                discardAudio();
                emit("audioCancel", "");
            } else if (uri == null) {
                discardAudio();
                emit("error", "Please choose a writable location for the audio.");
            } else {
                saveAudio(uri);
            }
        }
    }

    // The existing acknowledged audio stream serves three explicit actions:
    // save, share via the chooser, or confirm one request to a custom agent.
    private static final class AudioExport {
        final String extension, type, text;
        final AudioAgent agent;
        AlertDialog confirmation;
        Runnable timeout;
        boolean busy, choosing;
        File file;
        FileOutputStream stream;
        int size;

        AudioExport(String command) throws JSONException, URISyntaxException {
            if (command.startsWith("audio:open:")) {
                extension = command.substring(11);
                text = null;
                agent = null;
            } else {
                JSONObject request = new JSONObject(command.substring(11));
                if (!(request.opt("ext") instanceof String) || !(request.opt("text") instanceof String))
                    throw new IllegalArgumentException();
                extension = request.getString("ext");
                text = request.getString("text");
                if (text.trim().isEmpty() || text.length() > 74000) throw new IllegalArgumentException();
                if (command.startsWith("agentAudio:")) {
                    if (!(request.opt("url") instanceof String) ||
                            request.has("token") && !(request.opt("token") instanceof String))
                        throw new IllegalArgumentException();
                    agent = new AudioAgent(request.getString("url"), request.optString("token", ""));
                } else agent = null;
            }
            type = text == null && "bin".equals(extension) ? "application/octet-stream" : SharedAudio.mime(extension);
        }

        void accept(String command, File cache) throws IOException {
            if (file == null) {
                file = File.createTempFile("tabulate-audio-", "." + extension, cache);
                stream = new FileOutputStream(file);
            } else if ("audio:finish".equals(command) && size > 0) {
                stream.close();
                stream = null;
            } else if (command.startsWith("audio:data:") && command.length() <= 11 + 65536) {
                String payload = command.substring(11);
                byte[] block = Base64.decode(payload, Base64.NO_WRAP);
                int limit = agent == null ? 250 * 1024 * 1024 : AudioAgent.MAX_AUDIO;
                if (block.length == 0 || block.length > 49152 || size + block.length > limit ||
                        !Base64.encodeToString(block, Base64.NO_WRAP).equals(payload)) throw new IOException();
                stream.write(block);
                size += block.length;
            } else throw new IOException();
        }

        void discard() {
            try { if (stream != null) stream.close(); } catch (IOException ignored) {}
            if (file != null) file.delete();
        }
    }

    private void discardAudio() {
        AudioExport old = exporting;
        exporting = null;
        if (old == null) return;
        if (old.confirmation != null) old.confirmation.dismiss();
        if (old.timeout != null) main.removeCallbacks(old.timeout);
        if (old.agent != null) old.agent.cancel();
        audioIO.execute(old::discard);
    }

    private void audioCommand(String command) {
        if ("audio:abort".equals(command)) {
            discardAudio();
            return;
        }
        if (command.startsWith("audio:open:") || command.startsWith("shareAudio:") || command.startsWith("agentAudio:")) {
            if (exporting != null || command.length() > 150000) {
                discardAudio();
                emit("error", "Could not start the audio export. Try again.");
                return;
            }
            try {
                exporting = new AudioExport(command);
            } catch (IllegalArgumentException | JSONException | URISyntaxException e) {
                emit("error", command.startsWith("agentAudio:") ?
                        "Check the public HTTPS address, token and audio format. Do not include credentials, a query or fragment in the address." :
                        "Check the audio format and request length.");
                return;
            }
        }
        AudioExport job = exporting;
        if (!foreground || job == null || job.busy || job.choosing) {
            discardAudio();
            emit("error", "Could not prepare the audio. Try exporting again.");
            return;
        }
        job.busy = true;
        audioIO.execute(() -> {
            try {
                job.accept(command, getCacheDir());
                runOnUiThread(() -> audioProgress(job));
            } catch (IOException | RuntimeException e) {
                runOnUiThread(() -> {
                    if (exporting != job) return;
                    discardAudio();
                    emit("error", job.agent == null ? "Could not prepare the audio. Check free space or try a shorter recording." :
                            "Could not prepare the audio. Check free space and choose a recording of at most 24 MB.");
                });
            }
        });
    }

    private void audioProgress(AudioExport job) {
        if (exporting != job) return;
        job.busy = false;
        if (!foreground) {
            discardAudio();
            emit("audioCancel", "");
        } else if (job.stream != null) {
            emit("audioReady", "");
        } else if (job.agent != null) {
            confirmUpload(job);
        } else if (job.text != null) {
            try {
                SharedAudio.offer(this, job.file, job.extension, job.text);
                exporting = null;
                emit("saved", "Opened sharing options. Check the attachment and instructions in the app you choose.");
            } catch (IOException | RuntimeException e) {
                discardAudio();
                emit("error", "Could not share this audio. Save the file and copy the instructions separately.");
            }
        } else {
            try {
                job.choosing = true;
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(job.type)
                        .putExtra(Intent.EXTRA_TITLE, "Tabulate." + job.extension), CREATE_AUDIO);
            } catch (ActivityNotFoundException | SecurityException e) {
                discardAudio();
                emit("error", "Android could not open the save dialog.");
            }
        }
    }

    private void cancelUpload(AudioExport job) {
        if (exporting != job) return;
        discardAudio();
        emit("audioCancel", "Upload cancelled.");
    }

    private void confirmUpload(AudioExport job) {
        job.choosing = true;
        String size = String.format(Locale.US, "%,d bytes", job.size);
        String message = "Send your audio (" + size + "), instructions" +
                (job.agent.authenticated() ? " and access token" : "") + " to\n\n" + job.agent.destination() +
                "\n\nThis service may keep the recording and charge you. Send only if you trust it.";
        job.confirmation = new AlertDialog.Builder(this)
                .setTitle("Send audio to your agent?")
                .setMessage(message)
                .setNegativeButton("Cancel", (dialog, which) -> cancelUpload(job))
                .setOnCancelListener(dialog -> cancelUpload(job))
                .setPositiveButton("Send audio", (dialog, which) -> {
                    if (exporting != job || !foreground) { cancelUpload(job); return; }
                    job.confirmation = null;
                    job.timeout = () -> {
                        if (exporting != job) return;
                        discardAudio();
                        emit("error", "The audio request timed out.");
                    };
                    main.postDelayed(job.timeout, 120000);
                    audioIO.execute(() -> upload(job));
                }).show();
    }

    private void upload(AudioExport job) {
        String result = null;
        try {
            AudioAgent.Reply response = job.agent.upload(job.file, job.extension, job.type, job.text);
            if (response.wav != null) {
                // Only generated Base64 goes into this literal. Do this on the worker,
                // avoiding a second JSON escape pass over megabytes on the UI thread.
                result = call("audioPlan", "'data:audio/wav;base64," +
                        Base64.encodeToString(response.wav, Base64.NO_WRAP) + "'");
            } else {
                try (JsonReader json = new JsonReader(new StringReader(response.json))) {
                    if (json.peek() != JsonToken.BEGIN_OBJECT) throw new IOException();
                    json.skipValue();
                    if (json.peek() != JsonToken.END_DOCUMENT) throw new IOException();
                }
                result = call("audioPlan", JSONObject.quote(response.json));
            }
        } catch (IOException | RuntimeException ignored) {
            // Do not show URLs, bearer tokens, upstream errors or response bodies.
        } finally {
            job.discard();
        }
        final String reply = result;
        runOnUiThread(() -> {
            if (exporting != job) return;
            main.removeCallbacks(job.timeout);
            exporting = null;
            if (reply == null) emit("error", "No usable audio or edit returned. Check the service address and access settings.");
            else if (page != null) page.evaluateJavascript(reply, null);
        });
    }

    private void saveAudio(Uri destination) {
        AudioExport job = exporting;
        exporting = null;
        audioIO.execute(() -> {
            try (FileInputStream in = new FileInputStream(job.file);
                 OutputStream out = getContentResolver().openOutputStream(destination, "w")) {
                if (out == null) throw new IOException();
                byte[] block = new byte[64 * 1024];
                int count;
                while ((count = in.read(block)) != -1) out.write(block, 0, count);
            } catch (IOException | RuntimeException e) {
                runOnUiThread(() -> emit("error", "Could not save the audio. Try another location."));
                return;
            } finally {
                job.discard();
            }
            runOnUiThread(() -> emit("saved", "Saved audio."));
        });
    }

    // The page supplies only score text. Android's document picker supplies the destination.
    private void exportScore(String xml) {
        if (pendingXml != null || !foreground) return;
        if (!xml.contains("<score-partwise") || !xml.contains("</score-partwise>")) {
            emit("error", "Could not read the MusicXML score.");
            return;
        }
        pendingXml = xml;
        try {
            startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/vnd.recordare.musicxml+xml")
                    .putExtra(Intent.EXTRA_TITLE, "Tabulate.musicxml"), CREATE_XML);
        } catch (ActivityNotFoundException | SecurityException e) {
            pendingXml = null;
            emit("error", "Android could not open the save dialog.");
        }
    }

    private void writeScore(Uri uri, String xml) {
        new Thread(() -> {
            try {
                OutputStream stream = getContentResolver().openOutputStream(uri, "w");
                if (stream == null) throw new IOException("No output stream");
                try (OutputStreamWriter writer = new OutputStreamWriter(stream, StandardCharsets.UTF_8)) {
                    writer.write(xml);
                }
                runOnUiThread(() -> emit("saved", "Saved MusicXML."));
            } catch (IOException | RuntimeException e) {
                runOnUiThread(() -> emit("error", "Could not save MusicXML. Try another location."));
            }
        }, "Tabulate MusicXML").start();
    }

    public final class Bridge {
        @JavascriptInterface public boolean canShareAudio() {
            return new Intent(Intent.ACTION_SEND).setType("audio/*").resolveActivity(getPackageManager()) != null;
        }
        @JavascriptInterface public boolean canAgentAudio() { return true; }
        @JavascriptInterface public void postMessage(String message) {
            runOnUiThread(() -> {
                if (page == null || message == null) return;
                if ("stop".equals(message)) {
                    stopInput();
                } else if ("start".equals(message)) {
                    if (!foreground) {
                        emit("error", "Return to Tabulate to record.");
                    } else if (capture == null && !requesting) {
                        startPending = true;
                        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                            begin();
                        } else {
                            requesting = true;
                            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC);
                        }
                    }
                } else if (message.startsWith("xml:")) {
                    exportScore(message.substring(4));
                } else if (message.startsWith("audio:") || message.startsWith("shareAudio:") || message.startsWith("agentAudio:")) {
                    audioCommand(message);
                } else if (message.startsWith("share:") && foreground) {
                    if (message.length() > 200000) {
                        emit("error", "This tab is too long to share in one message.");
                        return;
                    }
                    Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                            .putExtra(Intent.EXTRA_TEXT, message.substring(6));
                    try {
                        startActivity(Intent.createChooser(send, "Share tab"));
                    } catch (ActivityNotFoundException e) {
                        emit("error", "Install a sharing app or copy the tab.");
                    }
                }
            });
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != MIC) return;
        requesting = false;
        if (!startPending) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            begin();
        } else {
            startPending = false;
            emit("error", "Allow microphone access in Settings → Apps → Tabulate → Permissions to record.");
        }
    }

    private void begin() {
        if (!foreground || !startPending || requesting || capture != null) return;
        startPending = false;
        page.setKeepScreenOn(true);
        capture = new Capture(this);
        capture.start();
    }

    private void stopInput() {
        startPending = false;
        if (capture != null) capture.stopping = true;
        else emit("stop", "");
    }

    private static String call(String type, String json) {
        return "window.tabulateInput && window.tabulateInput('" + type + "'," + json + ")";
    }

    private void emit(String type, String text) {
        if (page != null) page.evaluateJavascript(call(type, JSONObject.quote(text)), null);
    }

    void started(int rate) {
        if (page != null) page.evaluateJavascript(call("start", Integer.toString(rate)), null);
    }

    void samples(String base64, ValueCallback<String> done) {
        if (page != null) page.evaluateJavascript(call("pcm", "'" + base64 + "'"), done);
    }

    void ended(String error) {
        capture = null;
        if (page == null) return;
        page.setKeepScreenOn(false);
        if (error == null) emit("stop", "");
        else emit("error", error);
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        page.onResume();
        account.onResume(this);
        begin();
    }

    @Override protected void onPause() {
        foreground = false;
        account.onPause(this);
        if (capture != null) stopInput();
        page.onPause();
        super.onPause();
    }

    @Override protected void onDestroy() {
        discardAudio();
        audioIO.shutdown();
        if (capture != null) capture.stopping = true;
        if (picker != null) picker.onReceiveValue(null);
        page.removeJavascriptInterface("TabulateAndroid");
        account.detach(this);
        page.removeJavascriptInterface("TabulatePlan");
        ((FrameLayout)page.getParent()).removeView(page);
        page.destroy();
        page = null;
        super.onDestroy();
    }
}
