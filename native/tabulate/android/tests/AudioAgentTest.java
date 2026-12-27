package org.ld0.tabulate;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.cert.Certificate;
import javax.net.ssl.HttpsURLConnection;

/** Host-JVM test. No DNS lookups, real credentials or outbound traffic. */
public final class AudioAgentTest {
    private static final String ADDRESS = "https://my-music.example.org:8443/edit";
    private static final class Fake extends HttpsURLConnection {
        final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        int status = 200;
        int declared = -1;
        String mime = "application/json";
        byte[] response = "{\"plan\":1}".getBytes(StandardCharsets.UTF_8);
        boolean closed;
        Fake() throws IOException { super(URI.create(ADDRESS).toURL()); }
        @Override public void connect() { throw new AssertionError("Unexpected network request"); }
        @Override public boolean usingProxy() { return false; }
        @Override public String getCipherSuite() { return ""; }
        @Override public Certificate[] getLocalCertificates() { return null; }
        @Override public Certificate[] getServerCertificates() { return null; }
        @Override public OutputStream getOutputStream() { return bytes; }
        @Override public InputStream getInputStream() { return new ByteArrayInputStream(response); }
        @Override public int getResponseCode() { return status; }
        @Override public int getContentLength() { return declared; }
        @Override public String getContentType() { return mime; }
        @Override public void disconnect() { closed = true; }
        int length() { return fixedContentLength; }
    }
    private static void check(boolean ok) { if (!ok) throw new AssertionError(); }
    private static void invalid(String url, String token) throws Exception {
        try { new AudioAgent(url, token); throw new AssertionError("Accepted an invalid address or token"); }
        catch (IllegalArgumentException | URISyntaxException expected) {}
    }
    private static void fails(AudioAgent agent, Fake c, File f) throws Exception {
        try { agent.post(c, f, "wav", "audio/wav", "Review"); throw new AssertionError("Expected upload failure"); }
        catch (IOException expected) {}
    }
    private static Fake wave(int length) throws IOException {
        Fake c = new Fake();
        c.mime = "Audio/WAV; rate=44100";
        c.response = ByteBuffer.allocate(length).order(ByteOrder.LITTLE_ENDIAN)
                .putInt(0x46464952).putInt(length - 8).putInt(0x45564157)
                .putInt(0x20746d66).putInt(16).putShort((short)1).putShort((short)1)
                .putInt(44100).putInt(88200).putShort((short)2).putShort((short)16)
                .putInt(0x61746164).putInt(length - 44).putShort((short)-2026).array();
        return c;
    }
    public static void main(String[] args) throws Exception {
        for (String address : new String[]{"http://example.org/a", "https://example.org/a?x=1",
                "https://example.org/a#fragment", "https://user@example.org/", "https://localhost/",
                "https://music.local/", "https://house.lan/", "https://127.0.0.1/", "https://[::1]/",
                "https://example.org:0/", "https://example.org:65536/"}) invalid(address, "");
        invalid(ADDRESS, "token\r\nHeader: x");
        for (String address : new String[]{"127.0.0.1","10.1.1.1","192.168.1.1","172.29.10.1","169.254.1.1",
                "0.0.0.0","100.100.100.100","198.18.1.1","224.0.0.1","::","::1","::ffff:127.0.0.1",
                "fc00::1","fe80::1","2001:db8::1","2002:a00:1::1"}) check(!AudioAgent.isPublic(InetAddress.getByName(address)));
        check(AudioAgent.isPublic(InetAddress.getByName("8.8.8.8")));
        check(AudioAgent.isPublic(InetAddress.getByName("2606:4700:4700::1111")));
        File file = File.createTempFile("audio-test", ".wav");
        try {
            byte[] content = new byte[]{0,13,10,(byte)255};
            Files.write(file.toPath(), content);
            AudioAgent agent = new AudioAgent(ADDRESS, "unit-test");
            check(agent.destination().equals("my-music.example.org:8443"));
            Fake c = new Fake();
            AudioAgent.Reply answer = agent.post(c, file, "wav", "audio/wav", "音乐");
            check(c.closed && answer.wav == null && answer.json.equals("{\"plan\":1}") && c.length() == c.bytes.size());
            check("audio/wav, application/json".equals(c.getRequestProperty("Accept")));
            check(!c.getInstanceFollowRedirects() && c.getConnectTimeout() > 0 && c.getReadTimeout() > 0);
            check(c.getRequestMethod().equals("POST") && "Bearer unit-test".equals(c.getRequestProperty("Authorization")));
            String data = c.bytes.toString("ISO-8859-1");
            check(data.contains("name=\"instructions\""));
            check(data.contains(new String("音乐".getBytes(StandardCharsets.UTF_8), StandardCharsets.ISO_8859_1)));
            check(data.contains("name=\"audio\"; filename=\"audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n" +
                    new String(content, StandardCharsets.ISO_8859_1)));
            check(!data.contains("unit-test"));
            AudioAgent anonymous = new AudioAgent(ADDRESS, "");
            Fake redirect = new Fake(); redirect.status = 302;
            fails(anonymous, redirect, file);
            check(redirect.getRequestProperty("Authorization") == null);
            Fake tooBig = new Fake(); tooBig.response = new byte[32001];
            fails(anonymous, tooBig, file);
            Fake rendered = wave(AudioAgent.MAX_WAV);
            AudioAgent.Reply audio = agent.post(rendered, file, "wav", "audio/wav", "Make a new sound");
            check(rendered.closed && audio.json == null && java.util.Arrays.equals(audio.wav, rendered.response));
            Fake overLimit = wave(AudioAgent.MAX_WAV + 2);
            fails(anonymous, overLimit, file);
            Fake declaredLarge = wave(46); declaredLarge.declared = AudioAgent.MAX_WAV + 1;
            fails(anonymous, declaredLarge, file);
            Fake mislabeled = wave(65536); mislabeled.mime = "application/json";
            fails(anonymous, mislabeled, file);
            Fake truncated = new Fake(); truncated.mime = "audio/wav";
            fails(anonymous, truncated, file);
            Fake wrongHeader = wave(80000); wrongHeader.response[0] = 0;
            fails(anonymous, wrongHeader, file);
            Fake wrongType = wave(80000); wrongType.response[9] = 0;
            fails(anonymous, wrongType, file);
            Fake cancelled = new Fake(); agent.cancel();
            fails(agent, cancelled, file); check(cancelled.bytes.size() == 0);
            try (java.io.RandomAccessFile oversized = new java.io.RandomAccessFile(file, "rw")) {
                oversized.setLength(AudioAgent.MAX_AUDIO+1);
            }
            Fake large = new Fake(); fails(anonymous, large, file); check(large.bytes.size() == 0);
        } finally { Files.deleteIfExists(file.toPath()); }
        System.out.println("Passed Android agent JSON and WAV replies, destination, cancellation, redirect and size checks.");
    }
}
