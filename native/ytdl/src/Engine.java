package org.rootenterprise.ytdl;

import android.content.Context;
import android.system.Os;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** A single private workspace per download, with an offline, APK-scoped engine. */
final class Engine {
    private final Context context;
    final File work;
    private volatile Process process;
    private volatile boolean cancelled;

    Engine(Context context) {
        this.context = context;
        work = new File(context.getNoBackupFilesDir(), "transfer");
    }

    void cancel() {
        cancelled = true;
        Process p = process;
        if (p != null) {
            try { p.getOutputStream().close(); }
            catch (IOException ignored) { p.destroy(); }
        }
    }

    void check() {
        if (cancelled) throw new CancellationException();
    }

    static void remove(File file) {
        if (!Files.isSymbolicLink(file.toPath()) && file.isDirectory()) {
            File[] files = file.listFiles();
            if (files != null) for (File child : files) remove(child);
        }
        file.delete();
    }

    void copy(InputStream input, OutputStream output, byte[] buffer) throws IOException {
        int read;
        while ((read = input.read(buffer)) >= 0) {
            check();
            output.write(buffer, 0, read);
        }
    }

    private File install() throws Exception {
        File root = new File(context.getNoBackupFilesDir(), "runtime");
        long updated = context.getPackageManager().getPackageInfo(context.getPackageName(), 0).lastUpdateTime;
        File ready = new File(root, "installed-" + updated);
        if (ready.isFile()) return root;
        remove(root);
        if (!root.mkdirs()) throw new IOException("Cannot create the runtime folder");
        byte[] buffer = new byte[64 * 1024];
        String inside = root.getCanonicalPath() + "/";
        try (ZipInputStream input = new ZipInputStream(new BufferedInputStream(
                context.getAssets().open("runtime.zip")))) {
            ZipEntry entry;
            while ((entry = input.getNextEntry()) != null) {
                check();
                File file = new File(root, entry.getName());
                if (!file.getCanonicalPath().startsWith(inside)) throw new IOException("Invalid package");
                file.getParentFile().mkdirs();
                try (FileOutputStream out = new FileOutputStream(file)) {
                    copy(input, out, buffer);
                }
            }
        }
        for (String line : Files.readAllLines(new File(root, "links").toPath())) {
            String[] fields = line.split("\t", 2);
            File link = new File(root, fields[0]);
            File target = new File(link.getParentFile(), fields[1]);
            if (!link.getCanonicalPath().startsWith(inside) || !target.getCanonicalPath().startsWith(inside))
                throw new IOException("Invalid package");
            Os.symlink(fields[1], link.getPath());
        }
        if (!ready.createNewFile()) throw new IOException("Could not finish setup");
        return root;
    }

    interface Listener {
        void update(String line) throws Exception;
    }

    static final class DownloadFailed extends IOException {}

    void run(Options options, Listener listener, byte[] session) throws Exception {
        if (session != null && options.youtube.isEmpty()) throw new IllegalArgumentException();
        remove(work);
        if (!work.mkdir()) throw new IOException("Cannot prepare storage");
        File root = install();
        check();
        String bin = context.getApplicationInfo().nativeLibraryDir;
        String python = root + "/python/usr";
        List<String> command = new ArrayList<>();
        Collections.addAll(command, bin + "/libpython.so", "-B", "-u", root + "/launcher.py");
        command.addAll(options.arguments(bin + "/libffmpeg.so", bin + "/libqjs.so"));
        ProcessBuilder builder = new ProcessBuilder(command).directory(work).redirectErrorStream(true);
        Map<String, String> env = builder.environment();
        env.put("LD_LIBRARY_PATH", python + "/lib:" + root + "/ffmpeg/usr/lib");
        env.put("PYTHONHOME", python);
        env.put("PYTHONUTF8", "1");
        env.put("HOME", work.getPath());
        env.put("TMPDIR", work.getPath());
        env.put("SSL_CERT_FILE", python + "/lib/python3.12/site-packages/certifi/cacert.pem");
        env.put("PATH", env.get("PATH") + ":" + bin);
        if (session != null) env.put("YTDL_SESSION_LENGTH", Integer.toString(session.length));
        else env.remove("YTDL_SESSION_LENGTH");
        listener.update("starting");
        process = builder.start();
        try (BufferedReader output = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
            check();
            if (session != null) {
                OutputStream pipe = process.getOutputStream();
                pipe.write(session);
                pipe.flush();
                Arrays.fill(session, (byte) 0);
            }
            String line;
            while ((line = output.readLine()) != null) {
                check();
                listener.update(line);
            }
            int code = process.waitFor();
            check();
            if (code != 0) throw new DownloadFailed();
        } finally {
            try { process.getOutputStream().close(); }
            catch (IOException ignored) { process.destroy(); }
            process = null;
        }
    }
}
