package org.ld0.tabulate;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import static org.ld0.tabulate.PlanProtocol.*;

/**
 * A single paid API render. The only upload is the recording in a fresh
 * OpenAI container. Model text, code and supplied URLs are never executed,
 * displayed or used to choose an endpoint on this device.
 */
final class RemoteRender {
    static final int TIMEOUT_MS = 600000;
    private static final int MAX_WAV = 8 * 1024 * 1024;
    private static final String AUDIO_PREFIX = "data:audio/wav;base64,";
    private static final String CONTAINERS = "/containers";
    interface Connect { HttpsURLConnection open(URL url) throws IOException; }
    interface Update { void show(String stage, String text); }
    private final Connect connect;
    private final Update update;
    private final String key;
    private volatile HttpsURLConnection active;
    private volatile boolean canceled, expired;

    RemoteRender(String apiKey, Update update) throws Notice {
        this(apiKey, update, url -> (HttpsURLConnection)url.openConnection());
    }
    RemoteRender(String apiKey, Update update, Connect connect) throws Notice {
        this.key = audioKey(apiKey);
        this.update = update;
        this.connect = connect;
    }
    void cancel() {
        canceled = true;
        HttpsURLConnection current = active;
        if (current != null) new Thread(current::disconnect, "Cancel Tabulate render").start();
    }
    void timeout() { expired = true; cancel(); }
    private void check() throws Notice {
        if (expired) throw new Notice("The audio edit timed out. Try a shorter recording.");
        if (canceled) throw new Notice("Canceled.");
    }
    private static String id(JSONObject object, String pattern) throws Notice {
        Object value = object.opt("id");
        if (!(value instanceof String) || !((String)value).matches(pattern + "[A-Za-z0-9_-]{1,128}"))
            throw new Notice("The audio workspace returned an invalid file or workspace ID.");
        return (String)value;
    }
    // Stream in small ASCII chunks to avoid building another full-size file
    // alongside the WebView string and parsed data URL.
    private void sendFile(HttpsURLConnection c, String recording) throws Exception {
        String boundary = "Tabulate-" + UUID.randomUUID();
        byte[] head = bytes("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"recording.txt\"\r\n" +
                "Content-Type: text/plain\r\n\r\n");
        byte[] tail = bytes("\r\n--" + boundary + "--\r\n");
        c.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
        c.setFixedLengthStreamingMode(head.length + recording.length() - AUDIO_PREFIX.length() + tail.length);
        try (OutputStream out = c.getOutputStream()) {
            check();
            out.write(head);
            for (int at = AUDIO_PREFIX.length(); at < recording.length(); at += 32768) {
                check();
                out.write(recording.substring(at, Math.min(at + 32768, recording.length())).getBytes(StandardCharsets.US_ASCII));
            }
            out.write(tail);
        }
    }
    // All paths below are constants or built from validated API-issued IDs.
    // The cleanup request has its own short deadline and survives cancellation.
    private byte[] request(String path, JSONObject body, String recording, boolean audio, boolean cleanup) throws Exception {
        if (!cleanup) check();
        HttpsURLConnection c = connect.open(new URL(API + path));
        if (!cleanup) active = c;
        try {
            if (!cleanup) check();
            c.setConnectTimeout(cleanup ? 3000 : 15000);
            c.setReadTimeout(cleanup ? 3000 : path.equals("/responses") ? TIMEOUT_MS : 40000);
            c.setUseCaches(false);
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod(cleanup ? "DELETE" : body != null || recording != null ? "POST" : "GET");
            c.setRequestProperty("Authorization", "Bearer " + key);
            c.setRequestProperty("Cache-Control", "no-store");
            c.setRequestProperty("Accept", audio ? "application/octet-stream, audio/wav" : "application/json");
            if (body != null || recording != null) {
                c.setDoOutput(true);
                if (recording != null) sendFile(c, recording);
                else {
                    byte[] payload = bytes(body.toString());
                    c.setRequestProperty("Content-Type", "application/json");
                    c.setFixedLengthStreamingMode(payload.length);
                    try (OutputStream out = c.getOutputStream()) { check(); out.write(payload); }
                }
            }
            int status = c.getResponseCode();
            if (status < 200 || status >= 300) throw new HttpFailure(status);
            if (cleanup) return null;
            int limit = audio ? MAX_WAV : 4 * 1024 * 1024;
            if (c.getContentLength() > limit) throw tooLarge(audio);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] chunk = new byte[16384];
                for (int n; (n = in.read(chunk)) != -1;) {
                    // Finish reading a successful creation receipt to know
                    // which workspace to delete if cancellation just arrived.
                    if (!path.equals(CONTAINERS)) check();
                    if (n > limit - out.size()) throw tooLarge(audio);
                    out.write(chunk, 0, n);
                }
                return out.toByteArray();
            }
        } finally {
            if (!cleanup) active = null;
            c.disconnect();
        }
    }
    private static Notice tooLarge(boolean audio) {
        return new Notice(audio ? "The finished WAV is over 8 MiB. Try a shorter edit or mono sound." :
                "The audio service returned too much information. Try again.");
    }
    private static String editedFile(JSONObject files, String container, String uploadId) throws Notice {
        JSONArray entries = files.optJSONArray("data");
        if (entries != null) for (int n = 0; n < entries.length(); n++) {
            JSONObject f = entries.optJSONObject(n);
            if (f == null || !container.equals(f.opt("container_id")) || !"assistant".equals(f.opt("source"))) continue;
            String path = f.optString("path", "");
            if (!"edited.wav".equals(path.substring(path.lastIndexOf('/') + 1))) continue;
            String file = id(f, "cfile_");
            if (file.equals(uploadId)) continue;
            if (f.optLong("bytes", 0) > MAX_WAV) throw tooLarge(true);
            return file;
        }
        throw new Notice("The model did not finish an audio file. Try the edit again or change the instructions.");
    }
    static JSONObject editRequest(JSONObject data, String container) throws Exception {
        JSONObject interpreter = new JSONObject().put("type", "code_interpreter").put("container", container);
        return withEffort(new JSONObject().put("model", "gpt-6.3-astra").put("store", false)
                .put("tools", new JSONArray().put(interpreter)).put("tool_choice", "required")
                .put("instructions", data.getString("instructions")).put("input", data.getString("input")), data);
    }
    byte[] render(JSONObject data) throws Exception {
        check();
        Object audio = data.opt("audioUrl"), rules = data.opt("instructions"), input = data.opt("input");
        if (!(audio instanceof String) || !((String)audio).startsWith(AUDIO_PREFIX) || !inlineAudio((String)audio))
            throw new Notice("Choose a shorter WAV recording before sending.");
        if (!(rules instanceof String) || ((String)rules).isEmpty() || ((String)rules).length() > 49000 ||
                !(input instanceof String) || ((String)input).isEmpty() || ((String)input).length() > 74000)
            throw new Notice("Describe the change in a shorter message.");
        withEffort(new JSONObject(), data); // Validate before creating a billable workspace.
        String workspace = null;
        try {
            update.show("Workspace", "Preparing a temporary audio workspace…");
            JSONObject create = new JSONObject().put("name", "Tabulate").put("memory_limit", "1g")
                    .put("expires_after", new JSONObject().put("anchor", "last_active_at").put("minutes", 20));
            String container = id(json(request(CONTAINERS, create, null, false, false)), "(?:cntr_|container_)");
            workspace = CONTAINERS + "/" + container;
            check();
            update.show("Upload", "Sending your recording to OpenAI…");
            String files = workspace + "/files";
            JSONObject uploaded = json(request(files, null, (String)audio, false, false));
            String uploadId = id(uploaded, "cfile_");
            if (!container.equals(uploaded.opt("container_id"))) throw new Notice("Could not verify the recording upload.");
            check();
            update.show("Render", "Recording uploaded. Making your edit…");
            JSONObject response = json(request("/responses", editRequest(data, container), null, false, false));
            if (!"completed".equals(response.opt("status"))) throw new Notice("The model did not finish this edit. Try again.");
            check();
            update.show("Download", "Getting the finished audio…");
            String file = editedFile(json(request(files, null, null, false, false)), container, uploadId);
            byte[] wav = request(files + "/" + file + "/content", null, null, true, false);
            check();
            if (wav.length < 12 || wav[0] != 'R' || wav[1] != 'I' || wav[2] != 'F' || wav[3] != 'F' ||
                    wav[8] != 'W' || wav[9] != 'A' || wav[10] != 'V' || wav[11] != 'E')
                throw new Notice("The audio service did not return a WAV recording. Your original is safe.");
            return wav;
        } catch (HttpFailure e) {
            check();
            switch (e.code) {
                case 401: throw new Notice("OpenAI declined this API key. Check your key in Smart fix settings.");
                case 403: case 404: throw new Notice("Check this API project's access to containers, Code Interpreter and GPT-6.3 Astra.");
                case 429: throw new Notice("Check the API project's usage or billing limits, or try later.");
                default: throw new Notice("OpenAI could not complete the audio edit (HTTP " + e.code + ").");
            }
        } catch (IOException e) {
            check();
            throw new Notice(e instanceof SocketTimeoutException ? "OpenAI took too long to finish the edit. Try again." :
                    "The audio connection was interrupted. Check your connection and try again.");
        } finally {
            if (workspace != null) {
                try { request(workspace, null, null, false, true); }
                catch (Exception ignored) { /* Creation also set a 20-minute inactivity expiry. */ }
            }
        }
    }
}
