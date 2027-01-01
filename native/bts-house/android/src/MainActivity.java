package org.rootenterprise.btshouse.offline;

import android.app.Activity;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.File;
import java.io.FileInputStream;
import java.util.Collections;

/** The same private origin keeps the game's saves across APK updates. */
public final class MainActivity extends Activity {
    private static final String TAG = "BTSHouse";
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ENTRY = "https://" + HOST + "/bts-house/index.html";
    private static final String BASE = "/yhwh/ios/ancestral/";
    private WebView game;
    private Narrator narrator;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xffe7d6ff);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        game = new WebView(this);
        game.setBackgroundColor(0xffe7d6ff);
        root.addView(game);
        setContentView(root);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setMediaPlaybackRequiresUserGesture(false);
        game.setWebViewClient(new Assets());
        narrator = new Narrator(game);
        game.addJavascriptInterface(narrator, "AncestralNative");
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        game.loadUrl(ENTRY);
    }

    private static String mime(String path) {
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".woff")) return "font/woff";
        if (path.endsWith(".ttf")) return "font/ttf";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }

    private final class Assets extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !request.isForMainFrame() || !ENTRY.equals(request.getUrl().toString());
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getEncodedPath();
            if ("https".equals(url.getScheme()) && HOST.equals(url.getEncodedAuthority())
                    && "GET".equals(request.getMethod()) && path != null
                    && (!request.isForMainFrame() || ENTRY.equals(url.toString()))
                    && (path.startsWith("/abc-house/") || path.startsWith("/bts-house/") || path.startsWith(BASE))
                    && !path.contains("..") && path.matches("[A-Za-z0-9_./-]+")) {
                try {
                    if (path.matches(BASE + "bts-score/[0-5][.]mp3")) {
                        // WebView calls this interceptor off the UI thread. The page loads
                        // entirely from assets and stays playable during a cache miss.
                        int index = path.charAt(path.length() - 5) - '0';
                        try {
                            File track = BtsScore.track(getNoBackupFilesDir(), index);
                            return new WebResourceResponse("audio/mpeg", null, 200, "OK",
                                    Collections.singletonMap("Content-Length", Long.toString(track.length())),
                                    new FileInputStream(track));
                        } catch (IOException | SecurityException failure) {
                            Log.w(TAG, "Soundtrack unavailable for track " + index, failure);
                            return new WebResourceResponse("text/plain", "UTF-8", 503, "Unavailable",
                                    Collections.singletonMap("Cache-Control", "no-store"),
                                    new ByteArrayInputStream(new byte[0]));
                        }
                    }
                    String type = mime(path);
                    return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                            getAssets().open(path.substring(1)));
                } catch (IOException missing) {
                    Log.e(TAG, "Missing asset " + path);
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (ENTRY.equals(url)) checkYard(40);
        }
    }

    // An HTML load alone doesn't prove the deferred game scripts finished.
    private void checkYard(int attempts) {
        if (isDestroyed() || isFinishing()) return;
        game.evaluateJavascript("Array.from(document.querySelectorAll("
                + "'#abc-house[open][data-page=yard] #abc-choices button[data-visit]'"
                + ")).some(b => b.offsetWidth > 0 && b.offsetHeight > 0)", visible -> {
            if ("true".equals(visible)) Log.i(TAG, "Yard ready");
            else if (attempts > 0) game.postDelayed(() -> checkYard(attempts - 1), 250);
            else Log.w(TAG, "Yard not visible after loading");
        });
    }

    private void back() {
        game.evaluateJavascript("Boolean(window.handleBack && window.handleBack())", handled -> {
            if (!"true".equals(handled) && !isDestroyed()) finish();
        });
    }

    @Override public void onBackPressed() { back(); }

    @Override protected void onResume() {
        super.onResume();
        narrator.resume();
        game.onResume();
        game.evaluateJavascript("window.dispatchEvent(new Event('pageshow'))", null);
    }

    @Override protected void onPause() {
        narrator.pause();
        game.evaluateJavascript("window.dispatchEvent(new Event('pagehide'))", null);
        game.onPause();
        super.onPause();
    }

    @Override protected void onDestroy() {
        narrator.close();
        ((ViewGroup)game.getParent()).removeView(game);
        game.destroy();
        super.onDestroy();
    }
}
