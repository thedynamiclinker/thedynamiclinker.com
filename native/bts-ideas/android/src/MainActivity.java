package org.ld0.btsideas;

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
import java.io.IOException;
import java.util.Collections;

/** Install the guide and local state offline. Open its citations in the user's browser. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ENTRY = "https://" + HOST + "/bts-ideas/index.html?native=1";
    private WebView guide;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xff201237);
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
        guide.setBackgroundColor(0xff201237);
        root.addView(guide);
        setContentView(root);
        WebSettings settings = guide.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setSupportMultipleWindows(false);
        guide.setWebViewClient(new LocalGuide());
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        if (state == null || guide.restoreState(state) == null) guide.loadUrl(ENTRY);
    }

    private static String mime(String path) {
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".woff")) return "font/woff";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }

    private final class LocalGuide extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!request.isForMainFrame() || !"https".equals(uri.getScheme()) || uri.getHost() == null) return true;
            if (HOST.equals(uri.getEncodedAuthority())) {
                String path = uri.getEncodedPath();
                return !"/bts-ideas/index.html".equals(path) && !"/bts-ideas/".equals(path);
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (ActivityNotFoundException missing) {
                Toast.makeText(MainActivity.this, "No browser is available to open this source.", Toast.LENGTH_LONG).show();
            }
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getEncodedPath();
            if ("https".equals(uri.getScheme()) && HOST.equals(uri.getEncodedAuthority())
                    && "GET".equals(request.getMethod()) && path != null && path.startsWith("/bts-ideas/")
                    && !path.contains("..") && path.matches("[A-Za-z0-9_./-]+")) {
                if (path.equals("/bts-ideas/")) path += "index.html";
                try {
                    String type = mime(path);
                    return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                            getAssets().open(path.substring(1)));
                } catch (IOException missing) {
                    // A missing asset must not fall through to a network request.
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private void back() {
        guide.evaluateJavascript("Boolean(window.btsIdeasBack && window.btsIdeasBack())", handled -> {
            if (isFinishing() || isDestroyed() || "true".equals(handled)) return;
            if (guide.canGoBack()) guide.goBack();
            else finish();
        });
    }

    @Override public void onBackPressed() { back(); }

    @Override protected void onSaveInstanceState(Bundle state) {
        guide.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override protected void onDestroy() {
        ((FrameLayout)guide.getParent()).removeView(guide);
        guide.destroy();
        super.onDestroy();
    }
}
