package org.ld0.tabulate;

import android.content.ClipData;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.UUID;

/** Only finished, explicitly shared files live here. Access requires a
 * per-URI read grant from the system chooser. No directory listing or writes. */
public final class SharedAudio extends ContentProvider {
    private static final String AUTHORITY = "org.ld0.tabulate.sharedaudio";
    private static final long LIFETIME = 60 * 60 * 1000L;

    private static File directory(Context context) {
        return new File(context.getCacheDir(), "shared-audio");
    }

    static String mime(String extension) {
        switch (extension) {
            case "wav": return "audio/wav";
            case "m4a": case "mp4": return "audio/mp4";
            case "mp3": return "audio/mpeg";
            case "ogg": return "audio/ogg";
            case "flac": return "audio/flac";
            case "aac": return "audio/aac";
            case "webm": return "audio/webm";
            case "caf": return "audio/x-caf";
            case "aif": return "audio/aiff";
            default: throw new IllegalArgumentException();
        }
    }

    static void clean(Context context) {
        // Also clean up if the OS killed us while sharing or staging audio.
        long cutoff = System.currentTimeMillis() - LIFETIME;
        File[] files = directory(context).listFiles();
        if (files != null) for (File f : files) if (f.lastModified() <= cutoff) f.delete();
        File[] staged = context.getCacheDir().listFiles();
        if (staged != null) for (File f : staged)
            if (f.getName().startsWith("tabulate-audio-") && f.lastModified() <= cutoff) f.delete();
    }

    static void offer(Context context, File staged, String extension, String text) throws IOException {
        Intent send = new Intent(Intent.ACTION_SEND).setType(mime(extension));
        if (send.resolveActivity(context.getPackageManager()) == null) throw new IOException();
        File dir = directory(context);
        if (!dir.isDirectory() && !dir.mkdir()) throw new IOException();
        File file = new File(dir, UUID.randomUUID().toString().replace("-", "") + "." + extension);
        if (!staged.renameTo(file)) throw new IOException();
        try {
            Uri uri = new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(file.getName()).build();
            send.putExtra(Intent.EXTRA_TEXT, text).putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri("Tabulate audio", uri));
            context.startActivity(Intent.createChooser(send, "Share recording and instructions"));
            // The receiver may open the stream after this activity resumes.
            new Handler(Looper.getMainLooper()).postDelayed(file::delete, LIFETIME);
        } catch (RuntimeException e) {
            file.delete();
            throw e;
        }
    }

    private File file(Uri uri) {
        String path = uri.getEncodedPath();
        if (!"content".equals(uri.getScheme()) || !AUTHORITY.equals(uri.getAuthority()) ||
                uri.getQuery() != null || uri.getFragment() != null || path == null ||
                !path.matches("/[a-f0-9]{32}\\.[a-z0-9]{3,4}")) return null;
        File f = new File(directory(getContext()), path.substring(1));
        if (!f.isFile() || System.currentTimeMillis() - f.lastModified() >= LIFETIME) return null;
        return f;
    }

    @Override public boolean onCreate() { return true; }

    @Override public String getType(Uri uri) {
        File f = file(uri);
        return f == null ? null : mime(f.getName().substring(33));
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = file(uri);
        if (f == null || !"r".equals(mode)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public Cursor query(Uri uri, String[] columns, String selection, String[] args, String order) {
        File f = file(uri);
        if (f == null) return null;
        if (columns == null) columns = new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(columns, 1);
        MatrixCursor.RowBuilder row = cursor.newRow();
        for (String name : columns) {
            if (OpenableColumns.DISPLAY_NAME.equals(name)) row.add("Tabulate" + f.getName().substring(32));
            else if (OpenableColumns.SIZE.equals(name)) row.add(f.length());
            else row.add(null);
        }
        return cursor;
    }

    @Override public Uri insert(Uri u, ContentValues v) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri u, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException(); }
}
