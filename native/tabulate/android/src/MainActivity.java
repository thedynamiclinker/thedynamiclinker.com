package org.ld0.tabulate;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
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
import java.io.IOException;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final int MIC = 1, PICK = 2, CREATE_XML = 3;
    private static final int PAPER = 0xfff5f0e4;
    private WebView page;
    private ValueCallback<Uri[]> picker;
    private String pendingXml;
    private Capture capture;
    private ChatAssistant account;
    private boolean foreground, requesting, startPending;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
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
        }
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
