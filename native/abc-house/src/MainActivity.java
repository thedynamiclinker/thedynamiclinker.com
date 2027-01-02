package org.ld0.abchouse;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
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
import java.util.ArrayList;
import java.util.Collections;

/** A private offline origin keeps the game's saves across APK updates. */
public final class MainActivity extends Activity {
    private static final String TAG = "ABCHouse";
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ENTRY = "https://" + HOST + "/abc-house/index.html";
    private static final String UPDATE = "https://" + HOST + "/abc-house/update";
    private static final int PICK = 1;
    private WebView game;
    private Narrator narrator;
    private ValueCallback<Uri[]> picker;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xfffff9e8);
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
        game.setBackgroundColor(0xfffff9e8);
        root.addView(game);
        setContentView(root);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        game.setWebViewClient(new Assets());
        game.setWebChromeClient(new MediaPicker());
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

    // Only Android's browser sees the release URL. No WebView input goes into it.
    private void checkForUpdate() {
        try {
            PackageInfo app = getPackageManager().getPackageInfo(getPackageName(), 0);
            long version = Build.VERSION.SDK_INT >= 28 ? app.getLongVersionCode() : app.versionCode;
            Uri uri = Uri.parse("https://ld0.org/yhwh/android/mobile/update/abc-house/" + version);
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (PackageManager.NameNotFoundException | ActivityNotFoundException | SecurityException e) {
            Toast.makeText(this, "Couldn’t check for updates. Make sure a browser is enabled.",
                    Toast.LENGTH_LONG).show();
        }
    }

    private final class Assets extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) return true;
            String url = request.getUrl().toString();
            if (UPDATE.equals(url) && request.hasGesture() && !request.isRedirect()
                    && "GET".equals(request.getMethod()) && ENTRY.equals(view.getUrl())) {
                checkForUpdate();
            }
            return !ENTRY.equals(url);
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String path = url.getEncodedPath();
            if ("https".equals(url.getScheme()) && HOST.equals(url.getEncodedAuthority())
                    && "GET".equals(request.getMethod()) && path != null
                    && (path.startsWith("/abc-house/") || path.startsWith("/yhwh/ios/ancestral/"))
                    && !path.contains("..") && path.matches("[A-Za-z0-9_./-]+")) {
                try {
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

    // Family Fling can use a hand-picked picture or music without library access.
    private final class MediaPicker extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result,
                                                    FileChooserParams params) {
            String[] types = params.getAcceptTypes();
            if (!ENTRY.equals(view.getUrl()) || types.length != 1 ||
                    !("audio/*".equals(types[0]) || "image/*".equals(types[0]))) return false;
            if (picker != null) picker.onReceiveValue(null);
            picker = result;
            try {
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(types[0])
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE),
                        PICK);
            } catch (ActivityNotFoundException missing) {
                picker = null;
                result.onReceiveValue(null);
            }
            return true;
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK || picker == null) return;
        ArrayList<Uri> files = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            int count = clip == null ? 1 : Math.min(6, clip.getItemCount());
            for (int i = 0; i < count; i++) {
                Uri uri = clip == null ? data.getData() : clip.getItemAt(i).getUri();
                if (uri != null && "content".equals(uri.getScheme())) files.add(uri);
            }
        }
        picker.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
        picker = null;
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
    }

    @Override protected void onPause() {
        narrator.pause();
        game.onPause();
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (picker != null) picker.onReceiveValue(null);
        narrator.close();
        ((ViewGroup)game.getParent()).removeView(game);
        game.destroy();
        super.onDestroy();
    }
}
