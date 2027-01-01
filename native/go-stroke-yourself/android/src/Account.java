package org.ld0.gostrokeyourself;

import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;

/** Account transport for the packaged guide. Never expose cookies or response headers to JS. */
final class Account {
    private static final String ORIGIN = "https://stroke.thedynamiclinker.com";
    private static final String ATTRIBUTES = "; Path=/; HttpOnly; Secure; SameSite=Lax";
    private static final Pattern SESSION = Pattern.compile("__Host-gsy=[a-f0-9]{64}");
    private static final int MAX_BODY = 16384;
    private final MainActivity host;
    private final WebView view;
    private final CookieManager cookies = CookieManager.getInstance();
    // Keep login, password rotation, logout and subsequent reads in order.
    private final ThreadPoolExecutor io = new ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS,
            new ArrayBlockingQueue<>(8));
    private volatile boolean closed;
    private volatile HttpsURLConnection active;

    Account(MainActivity host, WebView view) {
        this.host = host;
        this.view = view;
    }

    private boolean local() {
        return !closed && !host.isFinishing() && !host.isDestroyed() && MainActivity.isHome(view.getUrl());
    }

    @JavascriptInterface public void request(String message) {
        if (closed || message == null || message.length() > MAX_BODY + 256) return;
        final JSONObject call;
        final long id;
        try {
            call = new JSONObject(message);
            Object number = call.opt("id");
            if (!(number instanceof Integer || number instanceof Long)) return;
            id = ((Number)number).longValue();
            if (id < 1 || id > 9007199254740991L) return;
        } catch (JSONException invalid) { return; }
        final String path = call.optString("path", "");
        final boolean get = "account/me".equals(path) || "billing/status".equals(path);
        final boolean post = "account/register".equals(path) || "account/login".equals(path)
                || "account/logout".equals(path) || "account/password".equals(path)
                || "billing/checkout".equals(path) || "billing/portal".equals(path);
        if (!(get && !call.has("body")) && !(post && call.optJSONObject("body") != null)) {
            reply(id, 400, "{\"error\":\"invalid_request\"}");
            return;
        }
        final byte[] body = get ? null : call.optJSONObject("body").toString().getBytes(StandardCharsets.UTF_8);
        if (body != null && body.length > MAX_BODY) {
            reply(id, 413, "{\"error\":\"invalid_request\"}");
            return;
        }
        host.runOnUiThread(() -> {
            if (!local()) return;
            try {
                io.execute(() -> exchange(id, path, body));
            } catch (RejectedExecutionException busy) {
                reply(id, 429, "{\"error\":\"rate_limited\"}");
            }
        });
    }

    private void reply(long id, int code, String json) {
        host.runOnUiThread(() -> {
            if (!local()) return;
            String safe = JSONObject.quote(json).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
            view.evaluateJavascript("window.gsyAccountReply?.(" + id + "," + code + "," + safe + ")", null);
        });
    }

    private String session() {
        String all = cookies.getCookie(ORIGIN + "/");
        if (all != null) for (String pair : all.split(";")) {
            String candidate = pair.trim();
            if (SESSION.matcher(candidate).matches()) return candidate;
        }
        return null;
    }

    private void remember(String setCookie) throws IOException {
        String pair = setCookie == null ? "" : setCookie.split(";", 2)[0].trim();
        if (!SESSION.matcher(pair).matches()) throw new IOException();
        // Reconstruct a host-only HttpOnly cookie using the server's 90-day lifetime.
        cookies.setCookie(ORIGIN + "/", pair + ATTRIBUTES + "; Max-Age=7776000");
        cookies.flush();
        if (!pair.equals(session())) throw new IOException();
    }

    private void exchange(long id, String path, byte[] body) {
        HttpsURLConnection c = null;
        try {
            if (closed) return;
            String prior = session();
            if ("account/logout".equals(path)) {
                // Drop local credentials even if server-side revocation cannot reach the network.
                cookies.setCookie(ORIGIN + "/", "__Host-gsy=" + ATTRIBUTES + "; Max-Age=0");
                cookies.flush();
            }
            c = (HttpsURLConnection)new URL(ORIGIN + "/api/" + path).openConnection();
            active = c;
            if (closed) return;
            c.setConnectTimeout(6500);
            c.setReadTimeout(20000);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("Origin", ORIGIN);
            if (prior != null) c.setRequestProperty("Cookie", prior);
            c.setRequestMethod(body == null ? "GET" : "POST");
            if (body != null) {
                c.setRequestProperty("Content-Type", "application/json");
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream out = c.getOutputStream()) { out.write(body); }
            }
            int status = c.getResponseCode();
            String type = c.getContentType();
            if ((status >= 300 && status < 400) || type == null
                    || !"application/json".equalsIgnoreCase(type.split(";", 2)[0].trim())) throw new IOException();
            String json;
            try (InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream()) {
                if (in == null) throw new IOException();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] chunk = new byte[4096];
                int count;
                while ((count = in.read(chunk)) != -1) {
                    if (closed || out.size() + count > MAX_BODY) throw new IOException();
                    out.write(chunk, 0, count);
                }
                json = new JSONObject(out.toString("UTF-8")).toString();
            }
            if (closed) return;
            if (status == 200 && ("account/register".equals(path) || "account/login".equals(path)
                    || "account/password".equals(path))) remember(c.getHeaderField("Set-Cookie"));
            reply(id, status, json);
        } catch (IOException | JSONException | RuntimeException unavailable) {
            if (!closed) reply(id, 503, "{\"error\":\"unavailable\"}");
        } finally {
            active = null;
            if (c != null) c.disconnect();
        }
    }

    void close() {
        closed = true;
        io.shutdownNow();
        HttpsURLConnection c = active;
        if (c != null) c.disconnect();
    }
}
