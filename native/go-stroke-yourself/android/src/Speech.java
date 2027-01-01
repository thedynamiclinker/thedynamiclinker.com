package org.ld0.gostrokeyourself;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import java.util.Locale;
import java.util.Set;

/** Read on request with an installed English voice. State stays on the main thread. */
final class Speech {
    private final MainActivity host;
    private final WebView view;
    private TextToSpeech engine;
    private boolean ready, closed;
    private String pending, utterance;
    private int sequence;

    Speech(MainActivity host, WebView view) {
        this.host = host;
        this.view = view;
    }

    @JavascriptInterface public void speak(String text) {
        host.runOnUiThread(() -> {
            if (closed || !MainActivity.isHome(view.getUrl())) return;
            stopCurrent();
            pending = text == null ? "" : text.trim();
            if (pending.isEmpty()) {
                end(false);
            } else if (engine == null) {
                try {
                    engine = new TextToSpeech(host, status -> view.post(() -> initialize(status)));
                } catch (RuntimeException unavailable) {
                    end(true);
                }
            } else if (ready) next();
        });
    }

    @JavascriptInterface public void stop() {
        host.runOnUiThread(this::stopCurrent);
    }

    private boolean localEnglish(Voice voice) {
        return voice != null && !voice.isNetworkConnectionRequired()
                && "en".equals(voice.getLocale().getLanguage())
                && !voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
    }

    private void initialize(int status) {
        if (closed) return;
        try {
            if (status == TextToSpeech.SUCCESS) {
                engine.setLanguage(Locale.US);
                if (!localEnglish(engine.getVoice())) {
                    Set<Voice> options = engine.getVoices();
                    if (options != null) for (Voice v : options) {
                        if (localEnglish(v) && engine.setVoice(v) == TextToSpeech.SUCCESS) break;
                    }
                }
                ready = localEnglish(engine.getVoice());
            }
            if (ready) {
                engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) {}
                    @Override public void onDone(String id) {
                        view.post(() -> { if (id.equals(utterance)) next(); });
                    }
                    @Override public void onStop(String id, boolean interrupted) {
                        view.post(() -> { if (id.equals(utterance)) end(false); });
                    }
                    @Override public void onError(String id) {
                        view.post(() -> { if (id.equals(utterance)) end(true); });
                    }
                });
                if (pending != null) next();
                return;
            }
        } catch (RuntimeException unavailable) {
            ready = false;
        }
        engine.shutdown();
        engine = null;
        if (pending != null) end(true);
    }

    private void next() {
        if (pending == null || pending.isEmpty()) {
            end(false);
            return;
        }
        int limit = TextToSpeech.getMaxSpeechInputLength() - 1;
        int at = pending.length();
        if (at > limit) {
            at = pending.lastIndexOf(' ', limit);
            if (at < limit / 2) at = limit;
            if (Character.isLowSurrogate(pending.charAt(at))) at--;
        }
        String piece = pending.substring(0, at);
        pending = pending.substring(at).trim();
        utterance = Integer.toString(++sequence);
        try {
            if (engine.speak(piece, TextToSpeech.QUEUE_ADD, null, utterance) == TextToSpeech.SUCCESS) return;
        } catch (RuntimeException unavailable) {
            // End in the same way as an asynchronous synthesis failure.
        }
        end(true);
    }

    private void end(boolean failed) {
        pending = utterance = null;
        if (closed || !MainActivity.isHome(view.getUrl())) return;
        if (failed) Toast.makeText(host, "Couldn’t read aloud. Check your phone’s offline English voice.",
                Toast.LENGTH_LONG).show();
        view.evaluateJavascript("window.gsySpeechEnd?.()", null);
    }

    private void stopCurrent() {
        pending = utterance = null;
        if (ready && engine != null) engine.stop();
    }

    void pause() {
        if (pending == null) return;
        stopCurrent();
        end(false);
    }

    void close() {
        closed = true;
        stopCurrent();
        if (engine != null) engine.shutdown();
        engine = null;
    }
}
