package org.rootenterprise.ytdl;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.webkit.MimeTypeMap;

import org.json.JSONTokener;

import java.io.*;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.CancellationException;

public final class DownloadService extends Service {
    static final String CANCEL = "org.rootenterprise.ytdl.CANCEL";
    private static final String CHANNEL = "downloads";
    private static final int NOTIFICATION = 41;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Engine engine;
    private Options options;
    private String title = "", ext = "", failure = "";
    private boolean finished, signed, expired;
    private DownloadIssue issue;
    private int attempts;
    private String version = "", runtime = "";
    private static volatile long lastYouTubeStart; // worker only, one transfer at a time
    private NotificationManager manager;

    static final class State {
        final boolean busy;
        final String message;
        final int percent;
        final Uri saved;
        final Options failed;
        final DownloadIssue issue;
        final String details;
        State(boolean busy, String message, int percent, Uri saved) {
            this(busy, message, percent, saved, null, null, "");
        }
        State(boolean busy, String message, int percent, Uri saved, Options failed,
              DownloadIssue issue, String details) {
            this.failed = failed;
            this.issue = issue;
            this.details = details;
            this.busy = busy;
            this.message = message;
            this.percent = percent;
            this.saved = saved;
        }
    }

    // Both the UI observer and the snapshot are accessed on the main thread.
    static State state = new State(false, "", -1, null);
    static Runnable observer;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        if (intent == null || CANCEL.equals(intent.getAction())) {
            if (engine != null) engine.cancel();
            else stopSelf();
            return START_NOT_STICKY;
        }
        if (engine != null) return START_NOT_STICKY;
        engine = new Engine(this);
        options = new Options(intent.getStringExtra("link"), Options.Mode.valueOf(intent.getStringExtra("mode")),
                intent.getStringExtra("prefix"), intent.getStringExtra("title"), intent.getBooleanExtra("clean", true));
        signed = intent.getBooleanExtra("useSession", false) && !options.youtube.isEmpty();
        manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW));
        state = new State(true, "Preparing YTDL…", -1, null);
        startForeground(NOTIFICATION, notification());
        if (observer != null) observer.run();
        new Thread(this::download, "YTDL").start();
        return START_NOT_STICKY;
    }

    private Notification notification() {
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.arrow).setContentIntent(open).setOnlyAlertOnce(true)
                .setContentTitle(state.busy ? "YTDL" : state.saved != null ? "Download saved" : "YTDL stopped")
                .setContentText(state.message).setAutoCancel(!state.busy);
        if (state.busy) {
            PendingIntent cancel = PendingIntent.getService(this, 0,
                    new Intent(this, DownloadService.class).setAction(CANCEL), flags);
            builder.setProgress(100, Math.max(0, state.percent), state.percent < 0)
                    .addAction(new Notification.Action.Builder(null, "Cancel", cancel).build());
        }
        return builder.build();
    }

    private void post(boolean busy, String message, int progress, Uri uri) {
        main.post(() -> {
            if (finished) return;
            if (!busy && uri == null && issue != null) {
                String details = "yt-dlp " + version + "\n" + runtime + "\n"
                        + (signed ? "YouTube session" : "Signed out") + "  ·  " + options.mode
                        + "\nAttempts  " + attempts + "\nResult  " + issue.name();
                state = new State(false, message, progress, null, options, issue, details);
            } else state = new State(busy, message, progress, uri);
            if (observer != null) observer.run();
            if (busy) {
                manager.notify(NOTIFICATION, notification());
            } else {
                finished = true;
                stopForeground(STOP_FOREGROUND_REMOVE);
                manager.notify(NOTIFICATION + 1, notification());
                stopSelf();
            }
        });
    }

    private void readLine(String line) throws Exception {
        if (line.equals("starting")) {
            failure = "Couldn’t read the video. Check the link and try again.";
            post(true, signed ? "Trying with your YouTube account…" : "Reading the link…", -1, null);
        } else if (line.matches("version=[0-9.]+")) {
            version = line.substring(8);
        } else if (line.startsWith("WARNING:")) {
            if (line.contains("YouTube account cookies are no longer valid")) expired = true;
            if (line.contains("No supported JavaScript runtime") || line.contains("No JavaScript runtime"))
                runtime = "JavaScript runtime unavailable";
            else if (line.contains("challenge solving failed")) runtime = "Player script failed";
        } else if (line.startsWith("title=")) {
            title = String.valueOf(new JSONTokener(line.substring(6)).nextValue());
            post(true, "Downloading " + title, -1, null);
        } else if (line.startsWith("percent=")) {
            try {
                float value = Float.parseFloat(line.substring(8).replace("%", "").trim());
                int pct = Math.max(0, Math.min(100, Math.round(value)));
                post(true, pct + "%  ·  " + title, pct, null);
            } catch (NumberFormatException ignored) { /* Unknown source size */ }
        } else if (line.startsWith("processing=")) {
            String action = options.mode == Options.Mode.MP3 ? "Preparing MP3…" : "Finishing video…";
            post(true, action, -1, null);
        } else if (line.matches("complete=[A-Za-z0-9]{1,10}")) {
            ext = line.substring(9).toLowerCase(Locale.ROOT);
        } else if (line.startsWith("ERROR:")) {
            issue = DownloadIssue.classify(line);
            if (expired && signed && (issue.account || issue == DownloadIssue.OTHER)) issue = DownloadIssue.SESSION;
            failure = issue.explain(!options.youtube.isEmpty(), signed);
        }
    }

    private byte[] loadSession() throws Exception {
        byte[] data = null;
        try {
            data = SessionStore.read(this);
            if (data == null) throw new IOException();
            return YouTube.session(new ByteArrayInputStream(data), System.currentTimeMillis() / 1000);
        } catch (Exception invalid) {
            issue = DownloadIssue.SESSION;
            failure = issue.message;
            throw invalid;
        } finally {
            if (data != null) Arrays.fill(data, (byte) 0);
        }
    }

    private void transfer() throws Exception {
        boolean youtube = !options.youtube.isEmpty(), refreshed = false;
        while (true) {
            engine.check();
            issue = null;
            expired = false;
            title = ext = "";
            runtime = "QuickJS configured";
            if (youtube) {
                // Space consecutive attempts without delaying the first download.
                long wait = lastYouTubeStart + 5000 - SystemClock.elapsedRealtime();
                if (refreshed) wait = Math.max(1500, wait);
                if (lastYouTubeStart != 0 && wait > 0) {
                    post(true, "Waiting a moment before trying YouTube…", -1, null);
                    for (; wait > 0; wait -= 100) {
                        engine.check();
                        Thread.sleep(Math.min(wait, 100));
                    }
                }
                lastYouTubeStart = SystemClock.elapsedRealtime();
            }
            byte[] session = signed ? loadSession() : null;
            try {
                attempts++;
                engine.run(options, this::readLine, session);
                issue = null;
                return;
            } catch (Engine.DownloadFailed stopped) {
                engine.check();
                if (issue == null) {
                    issue = expired ? DownloadIssue.SESSION : DownloadIssue.OTHER;
                    failure = issue.message;
                }
                switch (issue.next(youtube, signed, youtube && SessionStore.present(this), refreshed)) {
                    case SIGN_IN:
                        signed = true;
                        break;
                    case REFRESH:
                        refreshed = true;
                        post(true, "Refreshing the video link…", -1, null);
                        break;
                    default: throw stopped;
                }
            } finally {
                if (session != null) Arrays.fill(session, (byte) 0);
            }
        }
    }

    private void download() {
        try {
            failure = "Couldn’t start YTDL. Check your free space and try again.";
            transfer();
            engine.check();
            File media = new File(engine.work, "media." + ext);
            if (ext.isEmpty() || media.length() == 0 || (options.mode == Options.Mode.MP3 && !ext.equals("mp3"))) {
                failure = "The download didn’t produce a complete file. Try another link.";
                throw new IOException();
            }
            post(true, "Saving to Downloads/YTDL…", -1, null);
            failure = "Couldn’t save the file. Check your free space and try again.";
            String name = options.fileName(title, ext);
            Uri uri = save(media, name);
            // Android can add a suffix to preserve a previous download.
            try (Cursor c = getContentResolver().query(uri,
                    new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) name = c.getString(0);
            } catch (RuntimeException ignored) {}
            getSharedPreferences("recent", MODE_PRIVATE).edit()
                    .putString("uri", uri.toString()).putString("name", name).apply();
            post(false, name, 100, uri);
        } catch (Exception error) {
            try { engine.check(); }
            catch (CancellationException cancelled) { issue = null; failure = "Download cancelled."; }
            post(false, failure, -1, null);
        } finally {
            Engine.remove(engine.work);
        }
    }

    private Uri save(File media, String name) throws IOException {
        ContentResolver resolver = getContentResolver();
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        ContentValues row = new ContentValues();
        row.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        row.put(MediaStore.MediaColumns.MIME_TYPE, mime == null ? "application/octet-stream" : mime);
        row.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/YTDL/");
        row.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, row);
        if (uri == null) throw new IOException();
        boolean saved = false;
        try {
            try (InputStream input = new FileInputStream(media); OutputStream output = resolver.openOutputStream(uri)) {
                if (output == null) throw new IOException();
                engine.copy(input, output, new byte[128 * 1024]);
            }
            engine.check();
            row.clear();
            row.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (resolver.update(uri, row, null, null) != 1) throw new IOException();
            saved = true;
            return uri;
        } finally {
            if (!saved) resolver.delete(uri, null, null);
        }
    }

    @Override public void onTimeout(int startId, int type) {
        if (engine != null) engine.cancel();
        stopSelf();
    }

    @Override public void onDestroy() {
        if (!finished && engine != null) {
            finished = true;
            engine.cancel();
            state = new State(false, "Download interrupted. Try again.", -1, null);
            if (observer != null) observer.run();
        }
        super.onDestroy();
    }
}
