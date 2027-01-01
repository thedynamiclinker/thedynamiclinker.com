package org.rootenterprise.ytdl;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;

/** Keep the picker result off the UI thread and deliver it once across rotations. */
final class SessionChange {
    private final Handler main = new Handler(Looper.getMainLooper());
    private MainActivity screen;
    boolean busy;
    private String message;
    private String retry;

    void attach(MainActivity activity) {
        screen = activity;
        if (screen != null && message != null) {
            String info = message, video = retry;
            message = retry = null;
            screen.sessionChanged(info, video);
        }
    }

    void start(Context app, Uri uri, String video) {
        if (busy) return;
        busy = true;
        new Thread(() -> {
            String result;
            String next = null;
            byte[] data = null;
            try {
                if (uri == null) {
                    SessionStore.forget(app);
                    result = "YouTube disconnected.";
                } else {
                    try (InputStream in = app.getContentResolver().openInputStream(uri)) {
                        if (in == null) throw new IOException();
                        data = YouTube.session(in, System.currentTimeMillis() / 1000);
                    }
                    SessionStore.save(app, data);
                    result = "YouTube session saved. You can delete the original file now.";
                    next = video;
                }
            } catch (YouTube.InvalidSession invalid) {
                result = invalid.getMessage();
            } catch (Exception failure) {
                result = uri == null ? "Couldn’t disconnect. Try again." : "Couldn’t import this file. Try again.";
            } finally {
                if (data != null) Arrays.fill(data, (byte) 0);
            }
            String info = result, retryVideo = next;
            main.post(() -> {
                busy = false;
                message = info;
                retry = retryVideo;
                attach(screen);
            });
        }, "YTDL session").start();
    }
}
