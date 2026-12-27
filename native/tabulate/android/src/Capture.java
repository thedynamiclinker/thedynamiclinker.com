package org.ld0.tabulate;

import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioRecordingConfiguration;
import android.media.MediaRecorder.AudioSource;
import android.os.Build;
import android.os.Process;
import android.os.SystemClock;
import android.util.Base64;
import java.util.concurrent.atomic.AtomicInteger;

/** One capture per take. Only this thread touches the recorder. */
final class Capture extends Thread {
    private static final int MONO = AudioFormat.CHANNEL_IN_MONO;
    private static final int PCM16 = AudioFormat.ENCODING_PCM_16BIT;
    private static final int PACKET = 4096;
    private final MainActivity activity;
    private final AtomicInteger queued = new AtomicInteger();
    volatile boolean stopping;

    Capture(MainActivity activity) {
        super("Tabulate microphone");
        this.activity = activity;
    }

    @Override public void run() {
        String failure = null;
        AudioRecord input = null;
        try {
            Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
            input = open();
            if (!stopping) {
                if (input == null) failure = "Could not open audio input. Close other recording apps and try again.";
                else failure = read(input);
            }
        } catch (SecurityException e) {
            failure = "Check Tabulate’s microphone permission in Settings.";
        } catch (RuntimeException e) {
            failure = "Recording was interrupted. Check your microphone or USB connection.";
        } finally {
            if (input != null) input.release();
            String message = failure;
            activity.runOnUiThread(() -> activity.ended(message));
        }
    }

    private AudioRecord open() {
        AudioManager manager = (AudioManager) activity.getSystemService(Context.AUDIO_SERVICE);
        AudioDeviceInfo usb = null;
        for (AudioDeviceInfo device : manager.getDevices(AudioManager.GET_DEVICES_INPUTS)) {
            int type = device.getType();
            if (type == AudioDeviceInfo.TYPE_USB_DEVICE || type == AudioDeviceInfo.TYPE_USB_HEADSET
                    || type == AudioDeviceInfo.TYPE_USB_ACCESSORY) {
                usb = device;
                break;
            }
        }
        // Prefer raw audio. VOICE_RECOGNITION often avoids unwanted automatic gain control.
        boolean raw = Build.VERSION.SDK_INT >= 24 && "true".equals(
                manager.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED));
        int[] sources = raw ? new int[]{AudioSource.UNPROCESSED, AudioSource.VOICE_RECOGNITION, AudioSource.MIC}
                            : new int[]{AudioSource.VOICE_RECOGNITION, AudioSource.MIC};
        for (int source : sources) {
            for (int rate : new int[]{48000, 44100, 16000}) {
                if (stopping) return null;
                int min = AudioRecord.getMinBufferSize(rate, MONO, PCM16);
                if (min <= 0) continue;
                AudioRecord candidate = null;
                boolean recording = false;
                try {
                    candidate = new AudioRecord(source, rate, MONO, PCM16, Math.max(2 * min, 4 * PACKET));
                    if (candidate.getState() == AudioRecord.STATE_INITIALIZED) {
                        if (usb != null) candidate.setPreferredDevice(usb);
                        candidate.startRecording();
                        recording = candidate.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING;
                        if (recording) return candidate;
                    }
                } catch (IllegalArgumentException | IllegalStateException ignored) {
                    // An unsupported combination can throw instead of returning an uninitialized recorder.
                } finally {
                    if (!recording && candidate != null) candidate.release();
                }
            }
        }
        return null;
    }

    private String read(AudioRecord input) {
        int rate = input.getSampleRate();
        activity.runOnUiThread(() -> activity.started(rate));
        byte[] bytes = new byte[PACKET];
        int filled = 0;
        long lastData = SystemClock.elapsedRealtime(), check = lastData + 500;
        long origin = lastData, frames = 0;
        while (!stopping) {
            int n = input.read(bytes, filled, PACKET - filled, AudioRecord.READ_NON_BLOCKING);
            long now = SystemClock.elapsedRealtime();
            if (n < 0 || now - lastData > 3000) return "Audio input stopped. Reconnect the device and try again.";
            if (Build.VERSION.SDK_INT >= 29 && now >= check) {
                AudioRecordingConfiguration config = input.getActiveRecordingConfiguration();
                if (config != null && config.isClientSilenced())
                    return "Android muted the microphone. Check privacy settings or close other recording apps.";
                check = now + 500;
            }
            if (n == 0) {
                SystemClock.sleep(6);
                continue;
            }
            // Some devices (including a virtual microphone without a host
            // sound card) can deliver initial buffered PCM in a tight loop.
            // Keep the producer within two packets of real time so a burst
            // cannot flood WebView before its first callback is delivered.
            frames += n / 2;
            long ahead = origin + (frames - PACKET) * 1000L / rate - now;
            if (ahead > 0) SystemClock.sleep(ahead);
            lastData = SystemClock.elapsedRealtime();
            filled += n;
            if (filled == PACKET) {
                if (queued.get() >= 24) return "Audio processing fell behind. Close other apps and try a shorter take.";
                post(bytes, filled);
                filled = 0;
            }
        }
        if (filled > 0) post(bytes, filled);
        return null;
    }

    private void post(byte[] bytes, int count) {
        // AudioRecord supplies PCM16 in Android's native little-endian byte order.
        String data = Base64.encodeToString(bytes, 0, count, Base64.NO_WRAP);
        queued.incrementAndGet();
        activity.runOnUiThread(() -> activity.samples(data, ignored -> queued.decrementAndGet()));
    }
}
