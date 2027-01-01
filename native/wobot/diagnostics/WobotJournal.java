package io.github.colonelpanic8.freefall.data;

import android.app.ActivityManager;
import android.app.Application;
import android.app.ApplicationExitInfo;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Process;

import io.github.colonelpanic8.freefall.BuildConfig;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/** Main-process diagnostics only. Nothing here logs to logcat or opens a network connection. */
public final class WobotJournal {
    private static final String VERSION = BuildConfig.VERSION_NAME + "+" + BuildConfig.VERSION_CODE;
    private static WobotJournal current;
    private final JournalStore store;
    private final File shares;
    private final SharedPreferences preferences;
    private final ThreadPoolExecutor writer = new ThreadPoolExecutor(
        1, 1, 0, TimeUnit.MILLISECONDS, new ArrayBlockingQueue<>(1024),
        task -> new Thread(task, "WobotJournal"));
    private final AtomicLong lost = new AtomicLong();

    // Capture before queuing. Delayed speech must not be attributed to a subsequent request.
    private long session, sequence, request, voice;
    private boolean snippets;

    private WobotJournal(Application app) {
        store = new JournalStore(new File(app.getNoBackupFilesDir(), "wobot-history"), VERSION, 4 << 20, 16);
        shares = new File(app.getCacheDir(), "wobot-shares");
        preferences = app.getSharedPreferences("wobot-history", 0);
        snippets = preferences.getBoolean("snippets", true);
    }

    public static synchronized void install(Application app) {
        if (current != null) return;
        try {
            if (Build.VERSION.SDK_INT >= 28 && !app.getPackageName().equals(Application.getProcessName())) return;
            WobotJournal journal = new WobotJournal(app);
            current = journal;
            journal.writer.execute(() -> journal.startup(app));
            journal.record("START", "Android " + Build.VERSION.RELEASE + " API " + Build.VERSION.SDK_INT
                + " " + Build.MANUFACTURER + " " + Build.MODEL + " pid=" + Process.myPid(), false);
            Thread.UncaughtExceptionHandler prior = Thread.getDefaultUncaughtExceptionHandler();
            if (prior != null) {
                Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
                    try {
                        journal.crash(error);
                    } catch (Throwable ignored) {
                        // Never mask the original exception or prevent Android handling it.
                    } finally {
                        prior.uncaughtException(thread, error);
                    }
                });
            }
        } catch (RuntimeException ignored) {
            // A locked or unavailable data directory must not prevent startup.
        }
    }

    private void startup(Application app) {
        try {
            cleanShares(System.currentTimeMillis() - TimeUnit.DAYS.toMillis(1));
        } catch (IOException | RuntimeException ignored) {}
        if (Build.VERSION.SDK_INT < 30) return;
        try {
            long previous = preferences.getLong("started", 0);
            String version = preferences.getString("version", "unknown");
            preferences.edit().putLong("started", System.currentTimeMillis()).putString("version", VERSION).apply();
            if (previous == 0) return;
            ActivityManager manager = app.getSystemService(ActivityManager.class);
            for (ApplicationExitInfo exit : manager.getHistoricalProcessExitReasons(app.getPackageName(), 0, 8)) {
                if (exit.getTimestamp() < previous || !app.getPackageName().equals(exit.getProcessName())) continue;
                String reason;
                switch (exit.getReason()) {
                    case ApplicationExitInfo.REASON_ANR: reason = "ANR"; break;
                    case ApplicationExitInfo.REASON_CRASH: reason = "crash"; break;
                    case ApplicationExitInfo.REASON_CRASH_NATIVE: reason = "native crash"; break;
                    case ApplicationExitInfo.REASON_LOW_MEMORY: reason = "low memory"; break;
                    default: reason = "reason=" + exit.getReason();
                }
                write(exit.getTimestamp(), "session=- request=-", "PREVIOUS_EXIT",
                    "previous=" + version + " pid=" + exit.getPid() + " " + reason + " status=" + exit.getStatus(),
                    false, false);
                break;
            }
        } catch (RuntimeException ignored) {}
    }

    private void cleanShares(long before) throws IOException {
        File[] files = shares.listFiles();
        if (files == null) return;
        for (File file : files) {
            if (file.isFile() && file.lastModified() <= before && !file.delete() && file.exists()) {
                throw new IOException("Could not remove shared history");
            }
        }
    }

    public static synchronized void beginSession(long id) {
        if (current == null) return;
        current.session = id;
        current.request = current.voice = 0;
    }

    public static synchronized void endSession(long id) {
        if (current != null && current.session == id) current.session = current.request = current.voice = 0;
    }

    public static synchronized void log(String level, String tag, String message) {
        if (current != null) current.record(level + " " + tag, message, false);
    }

    public static synchronized void request(String source, String text) {
        if (current == null) return;
        current.voice = 0;
        current.request = ++current.sequence;
        if (!current.snippets || text == null || text.isEmpty()) {
            current.record("REQUEST " + source, "[no text]", false);
        } else {
            current.record("REQUEST " + source, text, true);
        }
    }

    public static synchronized boolean requestTextEnabled() {
        return current != null && current.snippets;
    }

    public static synchronized void setRequestTextEnabled(boolean enabled) {
        if (current == null) return;
        current.snippets = enabled;
        current.voice = 0;
        current.preferences.edit().putBoolean("snippets", enabled).apply();
        current.record("SETTINGS", "Request snippets enabled=" + enabled, false);
    }

    public static synchronized long beginVoiceRequest() {
        if (!requestTextEnabled() || current.session == 0) return 0;
        current.request = current.voice = ++current.sequence;
        current.record("REQUEST voice", "Speech detected", false);
        return current.voice;
    }

    public static synchronized boolean voiceRequestActive(long token) {
        return token != 0 && requestTextEnabled() && token == current.voice;
    }

    public static synchronized void finishVoiceRequest(long token, String text) {
        if (voiceRequestActive(token) && text != null && !text.isEmpty()) {
            current.record("VOICE approximate-English", text, true);
        }
    }

    private String context() {
        return "session=" + (session == 0 ? "-" : session) + " request=" + (request == 0 ? "-" : request);
    }

    private void record(String tag, String text, boolean snippet) {
        String context = context();
        long now = System.currentTimeMillis();
        String message = text.length() > 4096 ? text.substring(0, 4096) : text;
        try {
            writer.execute(() -> write(now, context, tag, message, snippet, false));
        } catch (RejectedExecutionException e) {
            lost.incrementAndGet();
        }
    }

    private void write(long at, String context, String tag, String message, boolean snippet, boolean sync) {
        long missed = lost.getAndSet(0);
        try {
            if (missed > 0) {
                store.append(at, context, "WARNING", missed + " journal events omitted (storage or backlog)", false);
                missed = 0;
            }
            store.append(at, context, tag, snippet ? JournalStore.clean(message, true) : message, sync);
        } catch (IOException | RuntimeException e) {
            lost.addAndGet(missed + 1);
        }
    }

    private void crash(Throwable error) throws Exception {
        // Class and frame names only. Exception messages can contain account or request data.
        StringBuilder trace = new StringBuilder();
        for (int cause = 0; error != null && cause < 4; cause++, error = error.getCause()) {
            if (cause > 0) trace.append(" caused by ");
            trace.append(error.getClass().getName());
            StackTraceElement[] frames = error.getStackTrace();
            for (int i = 0; i < Math.min(frames.length, 12); i++) trace.append(" at ").append(frames[i]);
        }
        String context;
        synchronized (WobotJournal.class) { context = context(); }
        long at = System.currentTimeMillis();
        writer.submit(() -> write(at, context, "CRASH", trace.toString(), false, true)).get(500, TimeUnit.MILLISECONDS);
    }

    // UI invokes these from an I/O dispatcher. Never wait with the session lock held.
    private static WobotJournal ready(boolean clear) throws IOException {
        WobotJournal journal;
        Future<?> barrier;
        try {
            synchronized (WobotJournal.class) {
                journal = current;
                if (journal == null) throw new IOException("History unavailable");
                if (clear) journal.voice = journal.request = 0;
                barrier = journal.writer.submit(() -> {
                    if (clear) {
                        journal.store.clear();
                        journal.lost.set(0);
                        journal.cleanShares(Long.MAX_VALUE);
                    }
                    return null;
                });
            }
            barrier.get();
            return journal;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException(e);
        } catch (ExecutionException | RejectedExecutionException e) {
            throw new IOException(e);
        }
    }

    public static void export(OutputStream output) throws IOException {
        try (JournalStore.Snapshot snapshot = ready(false).store.snapshot()) {
            snapshot.writeTo(output);
        }
    }

    public static String recent() throws IOException {
        try (JournalStore.Snapshot snapshot = ready(false).store.snapshot()) {
            return snapshot.recent(32 * 1024);
        }
    }

    public static void clear() throws IOException {
        ready(true);
    }
}
