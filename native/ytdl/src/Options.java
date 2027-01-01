package org.rootenterprise.ytdl;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Phone equivalents of y, yy and Y. User text is never evaluated as a command or format string. */
final class Options {
    enum Mode { VIDEO, MP3, BEST }
    final String url, prefix, title;
    final boolean clean;
    final String youtube;
    final Mode mode;

    Options(String text, Mode mode, String prefix, String title, boolean clean) {
        this.url = firstLink(text);
        this.youtube = YouTube.video(url);
        this.mode = mode;
        this.prefix = prefix.trim();
        this.title = title.trim();
        this.clean = clean;
    }

    private static final Pattern LINK = Pattern.compile("(?i)\\bhttps://[^\\s<>\"\\p{Cntrl}]+");

    static String firstLink(String text) {
        Matcher matches = LINK.matcher(text);
        while (matches.find()) {
            String link = matches.group().replaceFirst("[.,!;’”]+$", "");
            if (link.endsWith(")") && !link.contains("(")) link = link.substring(0, link.length() - 1);
            try {
                URI parsed = URI.create(link);
                if (parsed.getHost() != null && parsed.getUserInfo() == null) return link;
            } catch (IllegalArgumentException ignored) {}
        }
        return "";
    }

    List<String> arguments(String ffmpeg, String quickjs) {
        if (url.isEmpty()) throw new IllegalArgumentException("Paste an HTTPS link to a video.");
        List<String> args = new ArrayList<>(Arrays.asList(
            "--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cache-dir",
            "--no-playlist", "--playlist-items", "1", "--no-simulate",
            "--socket-timeout", "30", "--retries", "3",
            "--no-js-runtimes", "--js-runtimes", "quickjs:" + quickjs,
            "--ffmpeg-location", ffmpeg, "--color", "never", "--newline", "--progress",
            "--progress-delta", "0.5", "--progress-template", "download:percent=%(progress._percent_str)s",
            "--print", "before_dl:title=%(title)j", "--print", "post_process:processing=%(ext)s",
            "--print", "after_move:complete=%(ext)s", "-o", "media.%(ext)s"));
        if (mode == Mode.MP3) {
            Collections.addAll(args, "--extract-audio", "--audio-format", "mp3", "--audio-quality", "0");
        } else if (mode == Mode.BEST) {
            Collections.addAll(args, "-f", "bv*+ba/b");
        }
        if (!youtube.isEmpty()) {
            // Match the request spacing from yt-dlp's sleep preset, without
            // imposing a 10–20 second wait before every individual stream.
            Collections.addAll(args, "--sleep-requests", "0.75");
        }
        Collections.addAll(args, "--", youtube.isEmpty() ? url : youtube);
        return args;
    }

    String fileName(String sourceTitle, String ext) {
        String stem = title.isEmpty() ? sourceTitle : title;
        if (!ext.isEmpty()) stem = stem.replaceFirst("(?i)\\." + Pattern.quote(ext) + "$", "");
        if (!prefix.isEmpty()) stem = prefix + "-" + stem;
        // Match fixnames -s including ASCII-only case folding. Preserve international titles.
        if (clean) {
            StringBuilder folded = new StringBuilder();
            for (char c : stem.toCharArray()) folded.append(c >= 'A' && c <= 'Z' ? (char)(c + 32) : c);
            stem = folded.toString().replaceAll("[_\\s()⧸+]", "-")
                .replaceAll("[!,;‘’'“”#\"：:｜|?＂？\\[\\]]", "")
                .replaceFirst("\\.txt$", "").replace("&", "-and-")
                .replaceAll("-+\\.", ".").replaceAll("\\.-+", "-").replaceAll("\\.+", ".");
        }
        stem = stem.replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|\\u202A-\\u202E\\u2066-\\u2069]", "-");
        if (clean) stem = stem.replaceAll("-+", "-");
        // Leave space for extensions and Android's duplicate-name suffix, even with multibyte text.
        if (stem.length() > 180) stem = stem.substring(0, 180);
        while (!stem.isEmpty() && (Character.isHighSurrogate(stem.charAt(stem.length() - 1))
                || stem.getBytes(StandardCharsets.UTF_8).length > 180)) {
            stem = stem.substring(0, stem.length() - 1);
        }
        stem = stem.replaceAll("^[\\s.\\-]+|[\\s.\\-]+$", "");
        if (stem.isEmpty()) stem = "download";
        return ext.isEmpty() ? stem : stem + "." + ext.toLowerCase(Locale.ROOT);
    }
}
