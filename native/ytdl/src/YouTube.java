package org.rootenterprise.ytdl;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Only a single, unambiguous YouTube video may carry a session. */
final class YouTube {
    static final int LIMIT = 256 * 1024;
    private static final String HEADER = "# Netscape HTTP Cookie File";
    private static final String WATCH = "https://www.youtube.com/watch?v=";

    static String video(String link) {
        URI uri;
        try { uri = URI.create(link); }
        catch (IllegalArgumentException bad) { return ""; }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getRawUserInfo() != null
                || uri.getHost() == null || (uri.getPort() != -1 && uri.getPort() != 443)) return "";
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        String path = uri.getRawPath();
        String id = null;
        if (host.equals("youtu.be") || host.equals("www.youtu.be")) {
            if (path.startsWith("/")) id = path.substring(1);
        } else if (host.equals("youtube.com") || host.equals("www.youtube.com")
                || host.equals("music.youtube.com") || host.equals("m.youtube.com")) {
            if (path.equals("/watch") && uri.getRawQuery() != null) {
                for (String item : uri.getRawQuery().split("&")) {
                    if (item.startsWith("v=")) {
                        if (id != null) return "";
                        id = item.substring(2);
                    }
                }
            } else if (path.startsWith("/shorts/") || path.startsWith("/live/") || path.startsWith("/embed/")) {
                id = path.substring(path.indexOf('/', 1) + 1);
            }
        }
        return id != null && id.matches("[a-zA-Z0-9_-]{11}") ? WATCH + id : "";
    }

    static final class InvalidSession extends IOException {
        InvalidSession(String message) { super(message); }
    }

    static byte[] session(InputStream in, long nowSeconds) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096];
        int n;
        while ((n = in.read(buffer)) != -1) {
            if (bytes.size() + n > LIMIT) throw new InvalidSession("Choose a smaller file with only YouTube cookies.");
            bytes.write(buffer, 0, n);
        }
        String[] lines = bytes.toString("UTF-8").replaceFirst("^\uFEFF", "").split("\\r?\\n");
        String hint = "Choose a YouTube cookies.txt file in Netscape format.";
        if (lines.length == 0 || !(lines[0].trim().equals(HEADER) || lines[0].trim().equals("# HTTP Cookie File")))
            throw new InvalidSession(hint);
        StringBuilder clean = new StringBuilder(HEADER).append('\n');
        boolean login = false, sid = false;
        for (String line : lines) {
            if (line.startsWith("#HttpOnly_")) line = line.substring(10);
            else if (line.startsWith("#") || line.trim().isEmpty()) continue;
            String[] f = line.split("\t", -1);
            if (f.length != 7) throw new InvalidSession(hint);
            String domain = f[0].toLowerCase(Locale.ROOT);
            if (!domain.matches("\\.?(?:(?:www|m|music)\\.)?youtube\\.com"))
                throw new InvalidSession("This file includes other sites. Export just youtube.com.");
            if (!f[2].equals("/") || f[6].isEmpty()) continue;
            if (!f[1].matches("TRUE|FALSE") || !f[3].matches("TRUE|FALSE")
                    || !f[5].matches("[A-Za-z0-9_.-]+") || !f[6].matches("[\\x21-\\x7e]+")
                    || f[6].contains(";")) throw new InvalidSession(hint);
            if (!f[4].matches("(?:[0-9]{1,15}(?:\\.[0-9]+)?)?")) throw new InvalidSession(hint);
            long expiry = f[4].isEmpty() ? 0 : Long.parseLong(f[4].split("\\.", 2)[0]);
            if (expiry != 0 && expiry <= nowSeconds) continue;
            // Never widen the supplied site scope or allow cleartext requests.
            if (f[1].equals("FALSE") && domain.startsWith(".")) domain = domain.substring(1);
            if (f[1].equals("TRUE") && !domain.startsWith(".")) domain = "." + domain;
            if (!domain.equals(".youtube.com") && !domain.equals("www.youtube.com")
                    && !domain.equals(".www.youtube.com")) continue;
            if (f[5].equals("LOGIN_INFO")) login = true;
            if (f[5].equals("SAPISID") || f[5].equals("__Secure-1PAPISID")
                    || f[5].equals("__Secure-3PAPISID")) sid = true;
            clean.append(domain).append('\t').append(f[1]).append("\t/\tTRUE\t").append(expiry)
                    .append('\t').append(f[5]).append('\t').append(f[6]).append('\n');
        }
        if (!login || !sid)
            throw new InvalidSession("No current YouTube sign-in found. Sign in to YouTube and export a fresh file.");
        if (clean.length() > LIMIT) throw new InvalidSession(hint);
        return clean.toString().getBytes(StandardCharsets.US_ASCII);
    }
}
