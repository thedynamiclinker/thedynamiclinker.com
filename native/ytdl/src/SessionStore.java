package org.rootenterprise.ytdl;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;

import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Only the validated YouTube session goes here. The service and UI share one process. */
final class SessionStore {
    private static final String PROVIDER = "AndroidKeyStore";
    private static final String ALIAS = "ytdl.youtube.session.v1";
    private static final int LIMIT = YouTube.LIMIT;
    private static final int IV = 12, TAG = 16;

    private SessionStore() {}

    private static AtomicFile file(Context context) {
        return new AtomicFile(new File(context.getNoBackupFilesDir(), "youtube-session.v1"));
    }

    private static KeyStore keys() throws Exception {
        KeyStore store = KeyStore.getInstance(PROVIDER);
        store.load(null);
        return store;
    }

    private static SecretKey key(boolean create) throws Exception {
        SecretKey key = (SecretKey) keys().getKey(ALIAS, null);
        if (key != null) return key;
        if (!create) throw new IOException("Missing session key");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }

    static synchronized boolean present(Context context) {
        // Let AtomicFile recover an interrupted write, even if the key was lost.
        try (FileInputStream ignored = file(context).openRead()) {
            return true;
        } catch (IOException absent) {
            return false;
        }
    }

    private static byte[] sealed(AtomicFile file) throws IOException {
        try (FileInputStream in = file.openRead()) {
            long length = in.getChannel().size();
            if (length <= IV + TAG || length > LIMIT + IV + TAG)
                throw new IOException("Invalid session size");
            byte[] bytes = new byte[(int) length];
            new DataInputStream(in).readFully(bytes);
            return bytes;
        }
    }

    static synchronized void save(Context context, byte[] session) throws Exception {
        if (session == null || session.length == 0 || session.length > LIMIT)
            throw new IOException("Invalid session size");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        byte[] iv = cipher.getIV();
        if (iv == null || iv.length != IV) throw new IOException("Invalid session IV");
        byte[] bytes = ByteBuffer.allocate(IV + session.length + TAG)
                .put(iv).put(cipher.doFinal(session)).array();
        AtomicFile target = file(context);
        FileOutputStream out = target.startWrite();
        try {
            out.write(bytes);
            target.finishWrite(out);
        } catch (IOException | RuntimeException failure) {
            target.failWrite(out);
            throw failure;
        }
        // Some Android versions only log rename failures in finishWrite().
        if (!Arrays.equals(bytes, sealed(target))) throw new IOException("Session save failed");
    }

    static synchronized byte[] read(Context context) throws Exception {
        if (!present(context)) return null;
        byte[] bytes = sealed(file(context));
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(TAG * 8, bytes, 0, IV));
        return cipher.doFinal(bytes, IV, bytes.length - IV);
    }

    static synchronized void forget(Context context) throws Exception {
        file(context).delete();
        KeyStore store = keys();
        if (store.containsAlias(ALIAS)) store.deleteEntry(ALIAS);
        if (present(context)) throw new IOException("Session removal failed");
    }
}
