package org.rootenterprise.btshouse.offline;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Six fixed recordings only. Call from a resource worker, never the UI thread. */
final class BtsScore {
    private static final String[] HOSTS = {"https://ld0.org", "https://thedynamiclinker.com"};
    private static final int[] SIZES = {5462756, 7320284, 7390460, 7887884, 10948172, 9338588};
    private static final String[] DIGESTS = {
        "dfc96118d95d50986ec39c85cc9ea5528c39d18ccf059832dbe1c0cd01f7725d",
        "303064de457b38c62e1bb009db6943d7e94b48788a6a372f4b68614fba544dc2",
        "daf87f5e14bd390dcac0c57ba1fd28201a43d7a0f102405a2b52a8f3af6ec907",
        "0020db7cc170178f287c9755068893ea2fefd4a730029bf75afd9983109d1f8f",
        "e1043144f64f422ddee28c6c2dd4226e55e1b2a7f391a9b105b4e9ece5320e83",
        "ada57edba04f6bee18617d3bcc5c6a71d5ec7a4aa4b7a7be84092944038dca66"
    };
    private static final Object[] LOCKS = new Object[SIZES.length];
    static {
        for (int i = 0; i < LOCKS.length; ++i) LOCKS[i] = new Object();
    }

    private BtsScore() {}

    static File track(File parent, int index) throws IOException {
        if (index < 0 || index >= SIZES.length) throw new IOException("Unknown track");
        synchronized (LOCKS[index]) {
            File directory = new File(parent, "bts-score/v1");
            if (!directory.isDirectory() && !directory.mkdirs() && !directory.isDirectory()) {
                throw new IOException("Cannot create music directory");
            }
            String name = index + ".mp3";
            File song = new File(directory, name);
            if (song.isFile() && song.length() == SIZES[index] && valid(song, index)) return song;

            // A fixed temporary name lets the next attempt recover after a process kill.
            File part = new File(directory, name + ".part");
            IOException last = null;
            for (String host : HOSTS) {
                try {
                    download(host + "/bts-house/score/v1/" + name, part, index);
                    if (!valid(part, index)) throw new IOException("Unexpected track checksum");
                    Files.move(part.toPath(), song.toPath(), StandardCopyOption.ATOMIC_MOVE,
                            StandardCopyOption.REPLACE_EXISTING);
                    return song;
                } catch (IOException failure) {
                    last = failure;
                } finally {
                    part.delete();
                }
            }
            throw new IOException("Soundtrack unavailable", last);
        }
    }

    private static void download(String url, File part, int index) throws IOException {
        HttpURLConnection request = (HttpURLConnection) new URL(url).openConnection();
        try {
            request.setConnectTimeout(5000);
            request.setReadTimeout(12000);
            request.setInstanceFollowRedirects(false);
            request.setUseCaches(false);
            request.setRequestProperty("Accept-Encoding", "identity");
            if (request.getResponseCode() != 200) throw new IOException("Track request failed");
            int remaining = SIZES[index];
            long size = request.getContentLengthLong();
            if (size >= 0 && size != remaining) throw new IOException("Unexpected track length");
            try (InputStream input = request.getInputStream();
                 FileOutputStream output = new FileOutputStream(part)) {
                byte[] bytes = new byte[32768];
                int count;
                while ((count = input.read(bytes)) != -1) {
                    if (count > remaining) throw new IOException("Oversized track");
                    output.write(bytes, 0, count);
                    remaining -= count;
                }
                if (remaining != 0) throw new IOException("Truncated track");
            }
        } finally {
            request.disconnect();
        }
    }

    private static boolean valid(File song, int index) throws IOException {
        MessageDigest hash;
        try {
            hash = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException missing) {
            throw new IOException(missing);
        }
        try (InputStream input = new FileInputStream(song)) {
            byte[] bytes = new byte[32768];
            int count;
            while ((count = input.read(bytes)) != -1) hash.update(bytes, 0, count);
        }
        StringBuilder hex = new StringBuilder(64);
        for (byte b : hash.digest()) {
            hex.append(Character.forDigit((b & 255) >>> 4, 16));
            hex.append(Character.forDigit(b & 15, 16));
        }
        return hex.toString().equals(DIGESTS[index]);
    }
}
