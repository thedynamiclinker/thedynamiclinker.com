package org.ld0.tabulate;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLSocketFactory;

/** One user-confirmed request to the user's own service. Never uses plan credentials. */
final class AudioAgent {
    static final int MAX_AUDIO = 24 * 1024 * 1024;
    static final int MAX_WAV = 8 * 1024 * 1024;
    private static final int MAX_REPLY = 32000;
    private final URI target;
    private final String token;
    private volatile HttpsURLConnection active;
    private volatile boolean cancelled;

    AudioAgent(String address, String token) throws URISyntaxException {
        if (address.length() > 2048 || token.length() > 2048 ||
                (!token.isEmpty() && !token.matches("[-a-zA-Z0-9._~+/]+=*"))) throw new IllegalArgumentException();
        URI uri = new URI(address).parseServerAuthority();
        String host = uri.getHost();
        if (!"https".equalsIgnoreCase(uri.getScheme()) || host == null || host.length() > 253 ||
                uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null ||
                uri.getPort() == 0 || uri.getPort() > 65535 || uri.getRawAuthority().endsWith(":"))
            throw new IllegalArgumentException();
        String name = host.toLowerCase(Locale.ROOT);
        if (!name.matches("[a-z0-9.-]+\\.[a-z][a-z0-9-]+") ||
                name.matches(".*\\.(localhost|local|localdomain|internal|home|lan|home\\.arpa)"))
            throw new IllegalArgumentException();
        target = uri;
        this.token = token;
    }

    String destination() { return target.getRawAuthority(); }
    boolean authenticated() { return !token.isEmpty(); }

    static boolean isPublic(InetAddress address) {
        if (address == null || address.isAnyLocalAddress() || address.isLinkLocalAddress() ||
                address.isLoopbackAddress() || address.isSiteLocalAddress() || address.isMulticastAddress())
            return false;
        byte[] bytes = address.getAddress();
        int a = bytes[0] & 255, b = bytes[1] & 255, c = bytes[2] & 255;
        if (bytes.length == 4) {
            return a > 0 && a < 224 && !(a == 100 && b >= 64 && b <= 127) &&
                    !(a == 192 && (b == 0 && (c == 0 || c == 2) || b == 88 && c == 99)) &&
                    !(a == 198 && (b == 18 || b == 19 || b == 51 && c == 100)) &&
                    !(a == 203 && b == 0 && c == 113);
        }
        // Use global unicast IPv6 only, excluding tunnels and documentation ranges.
        int d = bytes[3] & 255;
        return bytes.length == 16 && (a & 0xe0) == 0x20 &&
                !(a == 0x20 && (b == 2 || b == 1 && (c < 2 || c == 13 && d == 184))) &&
                !(a == 0x3f && b == 0xff && c < 16);
    }

    // Check the actual connected peer as well as the DNS results. Retain
    // Android's own certificate chain and hostname verification.
    private static final class PublicTLS extends SSLSocketFactory {
        private final SSLSocketFactory delegate;
        PublicTLS(SSLSocketFactory original) { delegate = original; }
        @Override public String[] getDefaultCipherSuites() { return delegate.getDefaultCipherSuites(); }
        @Override public String[] getSupportedCipherSuites() { return delegate.getSupportedCipherSuites(); }
        @Override public Socket createSocket(Socket s, String host, int port, boolean autoClose) throws IOException {
            if (!isPublic(s.getInetAddress())) { s.close(); throw new IOException(); }
            return delegate.createSocket(s, host, port, autoClose);
        }
        private Socket checked(Socket s) throws IOException {
            if (isPublic(s.getInetAddress())) return s;
            s.close();
            throw new IOException();
        }
        @Override public Socket createSocket(String host, int port) throws IOException {
            return checked(delegate.createSocket(host, port));
        }
        @Override public Socket createSocket(String host, int port, InetAddress local, int localPort) throws IOException {
            return checked(delegate.createSocket(host, port, local, localPort));
        }
        @Override public Socket createSocket(InetAddress host, int port) throws IOException {
            return checked(delegate.createSocket(host, port));
        }
        @Override public Socket createSocket(InetAddress host, int port, InetAddress local, int localPort) throws IOException {
            return checked(delegate.createSocket(host, port, local, localPort));
        }
    }

    void cancel() {
        cancelled = true;
        HttpsURLConnection connection = active;
        if (connection != null) new Thread(connection::disconnect, "Cancel audio request").start();
    }

    // Do not raise the text allowance for services returning a rendered file.
    // Keep the bytes binary until the WebView handoff on the audio I/O thread.
    static final class Reply {
        final String json;
        final byte[] wav;
        Reply(byte[] data, boolean wave) throws IOException {
            if (wave) {
                if (data.length < 12 || data[0] != 'R' || data[1] != 'I' || data[2] != 'F' || data[3] != 'F' ||
                        data[8] != 'W' || data[9] != 'A' || data[10] != 'V' || data[11] != 'E') throw new IOException();
                wav = data;
                json = null;
            } else {
                json = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(data)).toString();
                wav = null;
            }
        }
    }

    Reply upload(File file, String extension, String type, String text) throws IOException {
        if (cancelled) throw new IOException();
        for (InetAddress address : InetAddress.getAllByName(target.getHost()))
            if (!isPublic(address)) throw new IOException();
        return post((HttpsURLConnection) target.toURL().openConnection(Proxy.NO_PROXY), file, extension, type, text);
    }

    // Kept separate from DNS and connection setup for the offline wire-format test.
    Reply post(HttpsURLConnection c, File file, String extension, String type, String text) throws IOException {
        long length = file.length();
        if (cancelled || length <= 0 || length > MAX_AUDIO) throw new IOException();
        String boundary = "Tabulate-" + UUID.randomUUID();
        byte[] head = ("--" + boundary + "\r\nContent-Disposition: form-data; name=\"instructions\"\r\n" +
                "Content-Type: text/plain; charset=UTF-8\r\n\r\n" + text +
                "\r\n--" + boundary + "\r\nContent-Disposition: form-data; name=\"audio\"; filename=\"audio." +
                extension + "\"\r\nContent-Type: " + type + "\r\n\r\n").getBytes(StandardCharsets.UTF_8);
        byte[] tail = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.US_ASCII);
        active = c;
        try {
            if (cancelled) throw new IOException();
            c.setSSLSocketFactory(new PublicTLS(c.getSSLSocketFactory()));
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(75000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode((int) length + head.length + tail.length);
            c.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
            c.setRequestProperty("Accept", "audio/wav, application/json");
            c.setRequestProperty("Cache-Control", "no-store");
            if (authenticated()) c.setRequestProperty("Authorization", "Bearer " + token);
            byte[] chunk = new byte[16384];
            int n;
            try (FileInputStream in = new FileInputStream(file); OutputStream out = c.getOutputStream()) {
                if (cancelled) throw new IOException();
                out.write(head);
                while ((n = in.read(chunk)) != -1) {
                    if (cancelled) throw new IOException();
                    out.write(chunk, 0, n);
                }
                out.write(tail);
            }
            int code = c.getResponseCode();
            if (cancelled || code < 200 || code >= 300) throw new IOException();
            String mime = c.getContentType();
            boolean wave = mime != null && "audio/wav".equalsIgnoreCase(mime.split(";", 2)[0].trim());
            int limit = wave ? MAX_WAV : MAX_REPLY;
            if (c.getContentLength() > limit) throw new IOException();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                while ((n = in.read(chunk)) != -1) {
                    if (cancelled || bytes.size()+n > limit) throw new IOException();
                    bytes.write(chunk, 0, n);
                }
            }
            if (cancelled || bytes.size() == 0) throw new IOException();
            return new Reply(bytes.toByteArray(), wave);
        } finally {
            active = null;
            c.disconnect();
        }
    }
}
