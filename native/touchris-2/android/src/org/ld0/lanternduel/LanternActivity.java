package org.ld0.lanternduel;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;
import java.io.IOException;
import java.io.InputStream;

public final class LanternActivity extends Activity {
    private static final String HOST = "ld0.org";
    private static final String GAME_PATH = "/yhwh/ios/touchris-2/";
    private static final String HOME = "https://" + HOST + GAME_PATH;
    private static final String LEGACY_HOST = "lantern-duel.bluishpapaya5.chatgpt.site";
    private static final String LEGACY_HOME = "https://" + LEGACY_HOST + "/";
    private WebView game;
    private String startURL;
    private boolean migratingBest, readingBest, writingBest;

    private static boolean httpsOrigin(Uri uri, String host) {
        return uri != null && "https".equals(uri.getScheme()) && host.equals(uri.getHost())
            && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private static boolean isGamePage(Uri uri) {
        return httpsOrigin(uri, HOST) && GAME_PATH.equals(uri.getEncodedPath());
    }

    private static String incomingRoom(Uri uri) {
        if (uri == null || !uri.isHierarchical() || uri.getUserInfo() != null) return null;
        String path = uri.getEncodedPath();
        String scheme = uri.getScheme();
        if (("touchris2".equals(scheme) || "lanternduel".equals(scheme)) &&
                "room".equals(uri.getHost()) && uri.getPort() == -1 && path != null &&
                path.matches("/[A-HJ-NP-Z2-9]{8}")) return path.substring(1);
        boolean publicGame = (httpsOrigin(uri, HOST) || httpsOrigin(uri, "thedynamiclinker.com"))
            && (GAME_PATH.equals(path) || GAME_PATH.substring(0, GAME_PATH.length() - 1).equals(path));
        boolean legacyGame = httpsOrigin(uri, LEGACY_HOST) && "/".equals(path);
        if (!publicGame && !legacyGame) return null;
        String code = uri.getQueryParameter("room");
        return code != null && code.matches("[A-HJ-NP-Z2-9]{8}") ? code : null;
    }

    private void openGame(Uri invitation) {
        String room = incomingRoom(invitation);
        startURL = room == null ? HOME : HOME + "?room=" + room;
        if (migratingBest) return;
        if (getPreferences(MODE_PRIVATE).getBoolean("bestMovedToLD0", false)) {
            game.loadUrl(startURL);
            return;
        }
        // WebView localStorage is origin-scoped. Read the previous version's best offline.
        migratingBest = true;
        readingBest = true;
        game.loadDataWithBaseURL(LEGACY_HOME, "<html></html>", "text/html", "UTF-8", null);
    }

    private void finishMigration() {
        migratingBest = false;
        getPreferences(MODE_PRIVATE).edit().putBoolean("bestMovedToLD0", true).apply();
        game.loadUrl(startURL);
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        game = new WebView(this);
        // The AOSP virtual display can use a software layer for this 2D canvas game.
        if ("ranchu".equals(Build.HARDWARE) || "goldfish".equals(Build.HARDWARE)) {
            game.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
        }
        game.setBackgroundColor(0xff0e1726);
        game.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(game);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUserAgentString(settings.getUserAgentString() + " LanternDuelNative/Android");
        game.setWebChromeClient(new WebChromeClient());
        game.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                if ("lantern-share".equals(uri.getScheme()) && "invite".equals(uri.getHost()) && req.isForMainFrame()) {
                    String code = uri.getLastPathSegment();
                    Uri current = view.getUrl() == null ? null : Uri.parse(view.getUrl());
                    if (isGamePage(current) && code != null && code.matches("[A-HJ-NP-Z2-9]{8}")) {
                        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                            .putExtra(Intent.EXTRA_TEXT, "Play TouchRis 2 with me! " + HOME + "?room=" + code);
                        startActivity(Intent.createChooser(send, "Invite a player"));
                    }
                    return true;
                }
                return !req.isForMainFrame() || !isGamePage(uri);
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                String path = uri.getEncodedPath();
                if (!httpsOrigin(uri, HOST) || path == null || !path.startsWith(GAME_PATH) || !"GET".equals(req.getMethod())) return null;
                String name = GAME_PATH.equals(path) ? "index.html" : path.substring(GAME_PATH.length());
                if (!name.matches("[A-Za-z0-9_-]+[.][A-Za-z0-9]+")) return null;
                try {
                    InputStream file = getAssets().open("game/" + name);
                    String mime = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript"
                        : name.endsWith(".css") ? "text/css" : name.endsWith(".svg") ? "image/svg+xml"
                        : name.endsWith(".png") ? "image/png" : "application/octet-stream";
                    return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null, file);
                } catch (IOException unused) {
                    return null;
                }
            }

            @Override public void onPageFinished(WebView view, String url) {
                if (readingBest) {
                    readingBest = false;
                    view.evaluateJavascript("(function(){try{var n=Number(localStorage.getItem('touchris2.personalBest'));"
                        + "return Number.isSafeInteger(n)&&n>0?n:0}catch(e){return 0}})()", best -> {
                        if (isFinishing() || isDestroyed()) return;
                        if (best == null || !best.matches("[1-9][0-9]{0,15}")) {
                            finishMigration();
                            return;
                        }
                        writingBest = true;
                        String copy = "<script>try{var k='touchris2.personalBest',n=Number(localStorage.getItem(k));"
                            + "localStorage.setItem(k,String(Math.max(Number.isSafeInteger(n)?n:0," + best
                            + ")))}catch(e){}</script>";
                        view.loadDataWithBaseURL(HOME, copy, "text/html", "UTF-8", null);
                    });
                } else if (writingBest) {
                    writingBest = false;
                    finishMigration();
                }
            }
        });
        openGame(getIntent().getData());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (incomingRoom(intent.getData()) != null) openGame(intent.getData());
    }

    @Override public void onBackPressed() {
        game.evaluateJavascript("window.lanternBack ? window.lanternBack() : false", result -> {
            if (!"true".equals(result)) finish();
        });
    }

    @Override protected void onDestroy() {
        game.destroy();
        super.onDestroy();
    }
}
