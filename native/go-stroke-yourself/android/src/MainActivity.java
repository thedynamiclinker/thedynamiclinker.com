package org.ld0.gostrokeyourself;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;

/** One packaged page with local storage. Never expose the bridges to remote pages. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ENTRY = "https://" + HOST + "/go-stroke-yourself/index.html?native=1";
    private static final String FEED = "https://ld0.org/api/go-stroke-yourself/feed";
    private WebView guide;
    private AppUpdates updates;
    private Speech speech;
    private Account account;
    private Video video;

    static boolean isHome(String url) {
        return ENTRY.equals(url) || (url != null && url.startsWith(ENTRY + "#"));
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xffffbf32);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        guide = new WebView(this);
        guide.setBackgroundColor(0xfffff7e5);
        root.addView(guide);
        setContentView(root);
        WebSettings settings = guide.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        guide.setWebViewClient(new LocalGuide());
        updates = new AppUpdates(this, guide);
        speech = new Speech(this, guide);
        account = new Account(this, guide);
        video = new Video(this, root, guide);
        guide.addJavascriptInterface(updates, "AndroidUpdates");
        guide.addJavascriptInterface(speech, "AndroidSpeech");
        guide.addJavascriptInterface(account, "AndroidAccount");
        guide.addJavascriptInterface(video, "AndroidVideo");
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        String last = state == null ? null : state.getString("page");
        guide.loadUrl(isHome(last) ? last : ENTRY);
    }

    private static String mime(String path) {
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".woff")) return "font/woff";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        return "text/plain";
    }

    // Chromium may probe the start of an MP3, then request the rest.
    // Only short recordings in the app bundle can reach this method.
    private static final Pattern RANGE = Pattern.compile("bytes=([0-9]{0,9})-([0-9]{0,9})");
    private WebResourceResponse clip(String asset, String range) throws IOException {
        byte[] bytes;
        try (InputStream in = getAssets().open(asset)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            int n;
            while ((n = in.read(buffer)) != -1) {
                if (out.size() + n > 2 * 1024 * 1024) throw new IOException();
                out.write(buffer, 0, n);
            }
            bytes = out.toByteArray();
        }
        int start = 0, end = bytes.length - 1;
        Map<String, String> headers = new HashMap<>();
        headers.put("Accept-Ranges", "bytes");
        Matcher m = RANGE.matcher(range == null ? "" : range);
        boolean partial = m.matches() && !(m.group(1).isEmpty() && m.group(2).isEmpty());
        if (partial) {
            if (m.group(1).isEmpty()) {
                start = Math.max(0, bytes.length - Integer.parseInt(m.group(2)));
            } else {
                start = Integer.parseInt(m.group(1));
                if (!m.group(2).isEmpty()) end = Math.min(end, Integer.parseInt(m.group(2)));
            }
            if (start > end) {
                headers.put("Content-Range", "bytes */" + bytes.length);
                return new WebResourceResponse("audio/mpeg", null, 416, "Range Not Satisfiable",
                        headers, new ByteArrayInputStream(new byte[0]));
            }
            headers.put("Content-Range", "bytes " + start + "-" + end + "/" + bytes.length);
        }
        headers.put("Content-Length", Integer.toString(end - start + 1));
        return new WebResourceResponse("audio/mpeg", null, partial ? 206 : 200,
                partial ? "Partial Content" : "OK", headers, new ByteArrayInputStream(bytes, start, end - start + 1));
    }

    // The page cannot supply arbitrary hosts, query parameters, headers or request bodies.
    private static WebResourceResponse feed() throws IOException {
        HttpsURLConnection c = (HttpsURLConnection)new URL(FEED).openConnection();
        try {
            c.setConnectTimeout(6500);
            c.setReadTimeout(15000);
            c.setUseCaches(false);
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod("GET");
            c.setRequestProperty("Accept", "application/json");
            if (c.getResponseCode() != 200) throw new IOException();
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[16384];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if (out.size() + n > 1024 * 1024) throw new IOException();
                    out.write(buffer, 0, n);
                }
                return new WebResourceResponse("application/json", "UTF-8", 200, "OK",
                        Collections.singletonMap("Access-Control-Allow-Origin", "*"),
                        new ByteArrayInputStream(out.toByteArray()));
            }
        } finally {
            c.disconnect();
        }
    }

    // mailto: and sms: URIs are opaque on Android. Preserve one layer of URL encoding.
    private static Intent compose(Uri uri, boolean email) {
        String s = uri.getEncodedSchemeSpecificPart();
        int sep = s.indexOf('?');
        if (sep < 0 && !email) sep = s.indexOf('&');
        String to = Uri.decode(sep < 0 ? s : s.substring(0, sep));
        Uri fields = Uri.parse("https://localhost/?" + (sep < 0 ? "" : s.substring(sep + 1)));
        String body = fields.getQueryParameter("body");
        if (body == null) body = "";
        if (!email) {
            if (!to.matches("[+0-9() .-]*")) return null;
            return new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(to, "+-")))
                    .putExtra("sms_body", body);
        }
        if (!to.isEmpty() && !to.matches("[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+")) return null;
        String subject = fields.getQueryParameter("subject");
        subject = subject == null ? "" : subject.replace('\r', ' ').replace('\n', ' ');
        // Several clients read the URI only. Others use the standard Android extras.
        String address = "mailto:" + Uri.encode(to, "@+") + "?subject=" + Uri.encode(subject)
                + "&body=" + Uri.encode(body);
        Intent draft = new Intent(Intent.ACTION_SENDTO, Uri.parse(address));
        if (!to.isEmpty()) draft.putExtra(Intent.EXTRA_EMAIL, new String[]{to});
        return draft.putExtra(Intent.EXTRA_SUBJECT, subject).putExtra(Intent.EXTRA_TEXT, body);
    }

    private final class LocalGuide extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!request.isForMainFrame()) return true;
            if (isHome(uri.toString())) return false;
            if (!isHome(view.getUrl())) return true;
            String scheme = uri.getScheme();
            Intent intent;
            // The system dialer and message composer should receive only the number.
            if ("tel:988?oai_link_source=model_response_hotline".equals(uri.toString())) {
                intent = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:988"));
            } else if ("sms:988?oai_link_source=model_response_hotline".equals(uri.toString())) {
                intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:988"));
            } else if ("https".equals(scheme) && uri.getHost() != null && !HOST.equals(uri.getHost())) {
                intent = new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE);
            } else if ("mailto".equals(scheme)) {
                intent = compose(uri, true);
            } else if ("sms".equals(scheme) || "smsto".equals(scheme)) {
                intent = compose(uri, false);
            } else if ("tel".equals(scheme) && uri.getSchemeSpecificPart().matches("[+0-9() .-]+")) {
                intent = new Intent(Intent.ACTION_DIAL, uri);
            } else return true;
            try {
                if (intent == null) throw new ActivityNotFoundException();
                startActivity(intent);
            } catch (ActivityNotFoundException | SecurityException missing) {
                String message = "mailto".equals(scheme)
                        ? "No email app opened. Copy the draft and paste it into your email."
                        : "No app could open that link.";
                Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show();
            }
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getEncodedPath();
            try {
                if ("GET".equals(request.getMethod())) {
                    if (!request.isForMainFrame() && FEED.equals(uri.toString())) return feed();
                    if ("https".equals(uri.getScheme()) && HOST.equals(uri.getEncodedAuthority())
                            && path != null && path.matches("/go-stroke-yourself/[A-Za-z0-9_./-]+")
                            && !path.contains("..") && (!request.isForMainFrame() || isHome(uri.toString()))) {
                        if (path.endsWith(".mp3"))
                            return clip(path.substring(1), request.getRequestHeaders().get("Range"));
                        String type = mime(path);
                        return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                                getAssets().open(path.substring(1)));
                    }
                }
            } catch (IOException unavailable) {
                // The app can show its saved reading list offline.
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private void back() {
        if (video.close()) return;
        guide.evaluateJavascript("Boolean(window.gsyBack && window.gsyBack())", handled -> {
            if (!isFinishing() && !isDestroyed() && !"true".equals(handled)) finish();
        });
    }

    @Override public void onBackPressed() { back(); }

    @Override protected void onResume() {
        super.onResume();
        if (isHome(guide.getUrl())) guide.evaluateJavascript("window.FarmUpdates?.resume?.()", null);
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        if (isHome(guide.getUrl())) state.putString("page", guide.getUrl());
        super.onSaveInstanceState(state);
    }

    @Override protected void onStop() {
        video.close();
        speech.pause();
        super.onStop();
    }

    @Override protected void onDestroy() {
        video.close();
        updates.close();
        speech.close();
        account.close();
        guide.removeJavascriptInterface("AndroidUpdates");
        guide.removeJavascriptInterface("AndroidSpeech");
        guide.removeJavascriptInterface("AndroidAccount");
        guide.removeJavascriptInterface("AndroidVideo");
        ((FrameLayout)guide.getParent()).removeView(guide);
        guide.destroy();
        super.onDestroy();
    }
}
