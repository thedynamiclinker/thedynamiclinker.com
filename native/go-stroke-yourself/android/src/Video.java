package org.ld0.gostrokeyourself;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.Toast;
import java.util.Collections;
import static android.view.ViewGroup.LayoutParams.*;

/** Only the packaged guide gets this bridge. Remote video gets its own unprivileged view. */
final class Video {
    private final MainActivity host;
    private final FrameLayout root;
    private final WebView guide;
    private LinearLayout screen;
    private WebView player;

    Video(MainActivity host, FrameLayout root, WebView guide) {
        this.host = host;
        this.root = root;
        this.guide = guide;
    }

    static String embed(String id, double start) {
        if (id == null || !id.matches("[a-zA-Z0-9_-]{11}") ||
                start < 0 || start > 86400 || start != (int)start) return null;
        String end = "OxmiSRD0ZqU".equals(id) && start == 1047 ? "&end=1270" : "";
        return "https://www.youtube-nocookie.com/embed/" + id + "?start=" + (int)start + end
                + "&playsinline=1&autoplay=1&fs=0";
    }

    @JavascriptInterface public void play(String id, double start) {
        String url = embed(id, start);
        if (url == null) return;
        host.runOnUiThread(() -> {
            if (player != null || host.isFinishing() || host.isDestroyed() ||
                    !guide.isShown() || !MainActivity.isHome(guide.getUrl())) return;
            show(url, Uri.parse("https://www.youtube.com/watch?v=" + id + "&t=" + (int)start + "s"));
        });
    }

    private Button button(String label, View.OnClickListener tap) {
        Button button = new Button(host);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(18);
        button.setOnClickListener(tap);
        return button;
    }

    private void show(String url, Uri fallback) {
        screen = new LinearLayout(host);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setBackgroundColor(0xfffff7e5);
        LinearLayout controls = new LinearLayout(host);
        Button done = button("Close", v -> close());
        controls.addView(done, new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1));
        controls.addView(button("Open YouTube", v -> open(fallback)), new LinearLayout.LayoutParams(0, WRAP_CONTENT, 2));
        screen.addView(controls, MATCH_PARENT, WRAP_CONTENT);

        player = new WebView(host);
        player.setBackgroundColor(0xff000000);
        WebSettings settings = player.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        player.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (!"https".equals(target.getScheme())) return true;
                if (!request.isForMainFrame() || url.equals(target.toString())) return false;
                if (request.hasGesture() && target.getHost() != null) open(target);
                return true;
            }
        });
        screen.addView(player, new LinearLayout.LayoutParams(MATCH_PARENT, 0, 1));
        guide.setVisibility(View.INVISIBLE);
        root.addView(screen);
        done.requestFocus();
        player.loadUrl(url, Collections.singletonMap("Referer", "https://" + host.getPackageName()));
    }

    private void open(Uri uri) {
        try {
            host.startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException | SecurityException unavailable) {
            Toast.makeText(host, "No app could open that link.", Toast.LENGTH_LONG).show();
        }
    }

    boolean close() {
        if (player == null) return false;
        root.removeView(screen);
        screen.removeView(player);
        player.stopLoading();
        player.destroy();
        screen = null;
        player = null;
        guide.setVisibility(View.VISIBLE);
        guide.requestFocus();
        return true;
    }
}
