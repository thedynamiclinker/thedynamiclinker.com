package io.github.colonelpanic8.freefall.data;

import java.io.Closeable;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Pattern;

/** App-private UTF-8 journal. The writer closes each record before accepting another. */
final class JournalStore {
    private static final Pattern SECRET = Pattern.compile(
        "(?i)pass[ _-]?(?:word|phrase|code|wd)|secret|bearer|authorization|cookie|token|"
        + "private[ _-]?key|a ?p ?i[ _-]?key|one[ -]?time|(?:verification|login|pairing|security)[ -]?code|"
        + "social security|seed phrase|credit card|debit card|bank account|"
        + "\\b(?:pin|pwd|otp|2fa|cvv|cvc|sk-[a-z0-9_-]+)\\b|密码|验证码");
    private static final Pattern SPOKEN_CODE = Pattern.compile(
        "(?i)(?:\\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\\b[ ,.-]*){4}");
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cc}\\p{Cf}]+");
    private static final Pattern PRIVATE = Pattern.compile(
        "(?i)(?:[a-z][a-z0-9+.-]{0,15}://|www\\.)\\S+|\\S{1,256}@\\S+|"
        + "\\b[a-z0-9_-]{28,}\\b|(?:\\p{Nd}[ .()-]?){9,}+");
    private static final Pattern CODE = Pattern.compile("(?:\\p{Nd}[ .()-]?){4,}+");
    private static final Pattern FILE_NAME = Pattern.compile("part-[0-9]{10}\\.log");

    static String clean(String text, boolean request) {
        String flat = CONTROL.matcher(text).replaceAll(" ");
        if (SECRET.matcher(flat).find() || (request && SPOKEN_CODE.matcher(flat).find())) return "[redacted]";
        String result = PRIVATE.matcher(flat).replaceAll("[redacted]");
        if (request) result = CODE.matcher(result).replaceAll("[digits]");
        int limit = request ? 240 : 4096;
        if (result.length() <= limit) return result;
        if (Character.isHighSurrogate(result.charAt(limit - 1))) limit--;
        return result.substring(0, limit) + "…";
    }

    private final File directory;
    private final String version;
    private final int partBytes, maxParts;
    private final SimpleDateFormat time = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
    private File active;

    JournalStore(File directory, String version, int partBytes, int maxParts) {
        this.directory = directory;
        this.version = version;
        this.partBytes = partBytes;
        this.maxParts = maxParts;
        time.setTimeZone(TimeZone.getTimeZone("UTC"));
    }

    private File[] parts() throws IOException {
        if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Log directory unavailable");
        File[] files = directory.listFiles((dir, name) -> FILE_NAME.matcher(name).matches());
        if (files == null) throw new IOException("Log directory unreadable");
        Arrays.sort(files);
        return files;
    }

    private static void remove(File file) throws IOException {
        if (!file.delete() && file.exists()) throw new IOException("Could not remove a log segment");
    }

    private static void trimPartialLine(File file) throws IOException {
        try (RandomAccessFile data = new RandomAccessFile(file, "rw")) {
            long end = data.length();
            while (end > 0) {
                data.seek(end - 1);
                if (data.read() == '\n') break;
                end--;
            }
            if (end != data.length()) data.setLength(end);
        }
    }

    synchronized void append(long at, String context, String tag, String message, boolean sync) throws IOException {
        String line = time.format(new Date(at)) + " Wobot/" + version + " " + context
            + " " + clean(tag, false) + " " + clean(message, false) + "\n";
        byte[] bytes = line.getBytes(StandardCharsets.UTF_8);
        try {
            if (active == null) {
                File[] files = parts();
                if (files.length > 0) {
                    active = files[files.length - 1];
                    trimPartialLine(active);
                }
            }
            if (active == null || active.length() + bytes.length > partBytes) {
                File[] files = parts();
                long next = active == null ? 1 : Long.parseLong(active.getName().substring(5, 15)) + 1;
                for (int i = 0; i <= files.length - maxParts; i++) remove(files[i]);
                active = new File(directory, String.format(Locale.US, "part-%010d.log", next));
            }
            try (FileOutputStream out = new FileOutputStream(active, true)) {
                out.write(bytes);
                if (sync) out.getFD().sync();
            }
        } catch (IOException e) {
            active = null;
            throw e;
        }
    }

    synchronized void clear() throws IOException {
        active = null;
        for (File file : parts()) remove(file);
    }

    // Pin descriptors and lengths only. A slow document provider must never stall the writer.
    synchronized Snapshot snapshot() throws IOException {
        return new Snapshot(parts());
    }

    static final class Snapshot implements Closeable {
        private final FileInputStream[] streams;
        private final long[] lengths;
        private long size;

        Snapshot(File[] files) throws IOException {
            streams = new FileInputStream[files.length];
            lengths = new long[files.length];
            try {
                for (int i = 0; i < files.length; i++) {
                    streams[i] = new FileInputStream(files[i]);
                    lengths[i] = streams[i].getChannel().size();
                    size += lengths[i];
                }
            } catch (IOException | RuntimeException e) {
                close();
                throw e;
            }
        }

        void writeTo(OutputStream out) throws IOException {
            byte[] buffer = new byte[32 * 1024];
            for (int i = 0; i < streams.length; i++) {
                long remaining = lengths[i];
                while (remaining > 0) {
                    int count = streams[i].read(buffer, 0, (int) Math.min(buffer.length, remaining));
                    if (count < 0) throw new EOFException();
                    out.write(buffer, 0, count);
                    remaining -= count;
                }
            }
        }

        String recent(int limit) throws IOException {
            byte[] buffer = new byte[(int) Math.min(size, limit)];
            int offset = buffer.length;
            for (int i = streams.length - 1; i >= 0 && offset > 0; i--) {
                int count = (int) Math.min(offset, lengths[i]);
                streams[i].getChannel().position(lengths[i] - count);
                offset -= count;
                new java.io.DataInputStream(streams[i]).readFully(buffer, offset, count);
            }
            // Start at the next complete record, even if the boundary bisects a UTF-8 code point.
            if (size > limit) while (offset < buffer.length && buffer[offset++] != '\n') {}
            return new String(buffer, offset, buffer.length - offset, StandardCharsets.UTF_8);
        }

        @Override public void close() {
            for (FileInputStream in : streams) {
                if (in != null) try { in.close(); } catch (IOException ignored) {}
            }
        }
    }
}
