package io.github.colonelpanic8.freefall.data;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.StandardOpenOption;
import java.util.Objects;

/** Standalone JVM regression checks. No Android SDK, device, account or network required. */
public final class JournalStoreTest {
    private static final String CONTEXT = "session=12 request=3";

    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }

    private static String export(JournalStore store) throws IOException {
        try (JournalStore.Snapshot snapshot = store.snapshot()) {
            ByteArrayOutputStream stream = new ByteArrayOutputStream();
            snapshot.writeTo(stream);
            return stream.toString("UTF-8");
        }
    }

    public static void main(String[] args) throws IOException {
        check(JournalStore.clean("Install app from ld0.org", true).equals("Install app from ld0.org"));
        check(JournalStore.clean("Use PIN 9831", true).equals("[redacted]"));
        check(JournalStore.clean("my password is private", false).equals("[redacted]"));
        check(JournalStore.clean("pass word is hello", true).equals("[redacted]"));
        check(JournalStore.clean("Use one two three four", true).equals("[redacted]"));
        check(JournalStore.clean("https://example.test/?private=abc", false).equals("[redacted]"));
        check(!JournalStore.clean("Mail demo@example.test", true).contains("example.test"));
        check(!JournalStore.clean("Use 1 2 3 4", true).contains("1"));
        check(!JournalStore.clean("number 1234 5678 9012 3456", false).contains("5678"));
        check(JournalStore.clean("1 ".repeat(2048), true).equals("[redacted]"));
        check(!JournalStore.clean("a\nb\rc\t", false).contains("\n"));
        check(JournalStore.clean("a ".repeat(130), true).length() == 241);

        File directory = Files.createTempDirectory("wobot-test").toFile();
        try {
            JournalStore first = new JournalStore(directory, "1.0+1", 256, 3);
            first.append(0, CONTEXT, "START", "first", true);
            File file = Objects.requireNonNull(directory.listFiles())[0];
            Files.writeString(file.toPath(), "interrupted", StandardOpenOption.APPEND);
            JournalStore second = new JournalStore(directory, "1.1+2", 256, 3);
            second.append(1, CONTEXT, "INFO", "你好", false);
            String initial = export(second);
            check(initial.equals("1970-01-01T00:00:00.000Z Wobot/1.0+1 " + CONTEXT + " START first\n"
                + "1970-01-01T00:00:00.001Z Wobot/1.1+2 " + CONTEXT + " INFO 你好\n"));
            try (JournalStore.Snapshot before = second.snapshot()) {
                for (int i = 0; i < 50; i++) second.append(i, CONTEXT, "INFO", "👋 " + i, false);
                check(Objects.requireNonNull(directory.listFiles()).length == 3);
                String rotated = export(second);
                check(!rotated.contains("first") && rotated.endsWith("👋 49\n"));
                try (JournalStore.Snapshot tail = second.snapshot()) {
                    String recent = tail.recent(146);
                    check(recent.startsWith("1970-") && recent.endsWith("👋 49\n") && !recent.contains("�"));
                }
                // A slow share sees only its original files and byte lengths, even after rotation.
                ByteArrayOutputStream copy = new ByteArrayOutputStream();
                before.writeTo(copy);
                check(initial.equals(copy.toString("UTF-8")));
            }
            try (JournalStore.Snapshot failing = second.snapshot()) {
                failing.writeTo(new OutputStream() {
                    @Override public void write(int value) throws IOException { throw new IOException("No space"); }
                });
                throw new AssertionError("A failed export must be reported");
            } catch (IOException e) {
                check("No space".equals(e.getMessage()));
            }
            second.clear();
            check(export(second).isEmpty());
            second.append(50, CONTEXT, "START", "after clear", false);
            check(export(second).endsWith("after clear\n"));
        } finally {
            for (File file : Objects.requireNonNull(directory.listFiles())) Files.delete(file.toPath());
            Files.delete(directory.toPath());
        }
    }
}
