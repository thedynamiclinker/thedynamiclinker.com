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
import java.util.ArrayList;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import static org.ld0.tabulate.PlanProtocol.*;

/**
 * A single paid API render. The model hears the original clip as input_audio
 * alongside the request. Its isolated Code Interpreter workspace gets the
 * same bytes, losslessly Base64-wrapped in a supported text file. No model
 * output is executed or used to choose an endpoint on this device.
 */
final class RemoteRender {
    static final int TIMEOUT_MS = 900000;
    static final int MAX_WAV = 24 * 1024 * 1024;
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
    // Large clips arrive in consecutive WebView messages. Keep the slices
    // until both uploads finish, never concatenating the encoded recording.
    static final class Recording {
        final String metadata;
        final ArrayList<String> pieces = new ArrayList<>();
        private int length, offset, padding;
        private boolean complete;
        Recording(String metadata) { this.metadata = metadata; }

        boolean add(String piece, boolean last) {
            if (complete || piece == null || piece.isEmpty() || piece.length() > AUDIO_URL_LIMIT - length) return false;
            int start = 0;
            if (pieces.isEmpty()) {
                offset = piece.indexOf(',') + 1;
                if (offset == 0 || offset > 32 ||
                        !piece.substring(0, offset).matches("data:audio/(wav|mpeg|mp4|ogg|webm);base64,")) return false;
                start = offset;
            }
            for (int i = start; i < piece.length(); ++i) {
                char c = piece.charAt(i);
                if (c == '=') {
                    if (++padding > 2) return false;
                } else if (padding != 0 || ((c < 'A' || c > 'Z') && (c < 'a' || c > 'z') &&
                        (c < '0' || c > '9') && c != '+' && c != '/')) return false;
            }
            length += piece.length();
            if (last && (length - offset < 4 || (length - offset) % 4 != 0)) return false;
            pieces.add(piece);
            complete = last;
            return true;
        }
    }

    // The validated URL alphabet is JSON-safe ASCII, so we can frame both
    // uploads directly without serializing another full-size JSON string.
    private void sendRecording(HttpsURLConnection c, Recording recording, JSONObject metadata) throws Exception {
        byte[] head, tail;
        int offset;
        if (metadata == null) {
            String boundary = "Tabulate-" + UUID.randomUUID();
            head = bytes("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"recording.txt\"\r\n" +
                    "Content-Type: text/plain\r\n\r\n");
            tail = bytes("\r\n--" + boundary + "--\r\n");
            c.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
            offset = recording.offset;
        } else {
            // Serialize only the small metadata object, with an empty URL.
            // The encoder escapes quotes in user text, so a prompt containing
            // the same field name cannot collide with this structural marker.
            String json = metadata.toString(), field = "\"audio_url\":\"";
            int at = json.indexOf(field);
            if (at < 0 || json.charAt(at + field.length()) != '"') throw new IOException();
            at += field.length();
            head = bytes(json.substring(0, at));
            tail = bytes(json.substring(at));
            c.setRequestProperty("Content-Type", "application/json");
            offset = 0;
        }
        c.setFixedLengthStreamingMode(head.length + recording.length - offset + tail.length);
        try (OutputStream out = c.getOutputStream()) {
            check();
            out.write(head);
            byte[] chunk = new byte[32768];
            for (String part : recording.pieces) {
                for (int at = offset; at < part.length(); at += chunk.length) {
                    check();
                    int n = Math.min(chunk.length, part.length() - at);
                    for (int i = 0; i < n; ++i) chunk[i] = (byte)part.charAt(at + i);
                    out.write(chunk, 0, n);
                }
                offset = 0;
            }
            out.write(tail);
        }
    }
    // All paths below are constants or built from validated API-issued IDs.
    // The cleanup request has its own short deadline and survives cancellation.
    private byte[] request(String path, JSONObject body, Recording recording, boolean audio, boolean cleanup) throws Exception {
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
                if (recording != null) sendRecording(c, recording, body);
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
            int length = c.getContentLength();
            if (length > limit) throw tooLarge(audio);
            try (InputStream in = c.getInputStream()) {
                if (audio) {
                    // Read into one bounded array. Chunked responses have no
                    // declared size, so grow only up to the transfer ceiling.
                    byte[] wav = new byte[length >= 0 ? length : 65536];
                    int pos = 0;
                    for (;;) {
                        check();
                        if (pos == wav.length) {
                            int next = in.read();
                            if (next == -1) break;
                            if (pos >= limit) throw tooLarge(true);
                            if (length >= 0) throw new IOException();
                            wav = java.util.Arrays.copyOf(wav, Math.min(limit, pos * 2));
                            wav[pos++] = (byte)next;
                        }
                        int n = in.read(wav, pos, Math.min(32768, wav.length - pos));
                        if (n == -1) break;
                        pos += n;
                    }
                    if (length >= 0 && length != pos) throw new IOException();
                    return pos == wav.length ? wav : java.util.Arrays.copyOf(wav, pos);
                }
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
        return new Notice(audio ? "The finished WAV is over 24 MiB. Try a shorter edit or mono sound." :
                "The audio service returned too much information. Try again.");
    }
    private static String editedFile(JSONObject files, String container, String uploadId) throws Notice {
        JSONArray entries = files.optJSONArray("data");
        JSONObject choice = null;
        if (entries != null) for (int n = 0; n < entries.length(); n++) {
            JSONObject f = entries.optJSONObject(n);
            if (f == null || !container.equals(f.opt("container_id")) || !"assistant".equals(f.opt("source"))) continue;
            String path = f.optString("path", "");
            String name = path.substring(path.lastIndexOf('/') + 1);
            if (!name.toLowerCase(java.util.Locale.ROOT).endsWith(".wav") || uploadId.equals(f.opt("id"))) continue;
            if ("edited.wav".equalsIgnoreCase(name)) {
                choice = f;
                break;
            }
            // The API lists newest files first. Accept a differently named
            // result without passing any model-supplied filename to the OS.
            if (choice == null) choice = f;
        }
        if (choice == null) throw new Notice("The model did not return a WAV. Your original is safe.");
        if (choice.optLong("bytes", 0) > MAX_WAV) throw tooLarge(true);
        return id(choice, "cfile_");
    }
    static JSONObject editMetadata(JSONObject data, String container) throws Exception {
        JSONObject interpreter = new JSONObject().put("type", "code_interpreter").put("container", container);
        JSONArray content = new JSONArray()
                .put(new JSONObject().put("type", "input_audio").put("audio_url", ""))
                .put(new JSONObject().put("type", "input_text").put("text", data.getString("input")));
        JSONObject message = new JSONObject().put("role", "user").put("content", content);
        return withEffort(new JSONObject().put("model", "gpt-6.3-astra").put("store", false)
                .put("tools", new JSONArray().put(interpreter)).put("tool_choice", "required")
                .put("instructions", data.getString("instructions")).put("input", new JSONArray().put(message)), data);
    }
    byte[] render(JSONObject data) throws Exception { return render(data, null); }
    byte[] render(JSONObject data, Recording recording) throws Exception {
        check();
        Object rules = data.opt("instructions"), input = data.opt("input");
        if (recording == null) {
            recording = new Recording(null);
            if (data.opt("audioUrl") instanceof String) recording.add(data.getString("audioUrl"), true);
        }
        if (!recording.complete)
            throw new Notice("Choose a smaller WAV, MP3, M4A, Ogg or WebM recording.");
        if (!(rules instanceof String) || ((String)rules).isEmpty() || ((String)rules).length() > 49000 ||
                !(input instanceof String) || ((String)input).trim().isEmpty() || ((String)input).length() > 74000)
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
            JSONObject uploaded = json(request(files, null, recording, false, false));
            String uploadId = id(uploaded, "cfile_");
            if (!container.equals(uploaded.opt("container_id"))) throw new Notice("Could not verify the recording upload.");
            check();
            update.show("Render", "Recording uploaded. Sending your request and making the edit…");
            JSONObject response = json(request("/responses", editMetadata(data, container), recording, false, false));
            recording.pieces.clear();
            if (!"completed".equals(response.opt("status"))) throw new Notice("The model did not finish this edit. Try again.");
            check();
            String file = editedFile(json(request(files, null, null, false, false)), container, uploadId);
            update.show("Download", "Getting the finished audio…");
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
        } catch (org.json.JSONException e) {
            check();
            throw new Notice("The audio service returned an incomplete response. Your original is safe.");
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
