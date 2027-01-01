package org.ld0.gostrokeyourself;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/** Read on request with an installed English voice. State stays on the main thread. */
final class Speech {
    private final MainActivity host;
    private final WebView view;
    private TextToSpeech engine;
    private boolean ready, closed;
    private String pending, utterance;
    private Voice defaultVoice;
    private int sequence;
    // One JS request can span several Android utterances. A legacy reader has no ID.
    private int requestId = -1;

    Speech(MainActivity host, WebView view) {
        this.host = host;
        this.view = view;
    }

    @JavascriptInterface public void speak(String text) {
        speakAs(text, "");
    }

    // Keep the old bridge signatures. A saved voice setting no longer changes the reader.
    @JavascriptInterface public void speakAs(String text, String ignoredRole) {
        speakWithId(text, ignoredRole, -1);
    }

    @JavascriptInterface public void speakWithId(String text, String ignoredRole, int id) {
        host.runOnUiThread(() -> {
            if (closed || !MainActivity.isHome(view.getUrl())) return;
            stopCurrent();
            requestId = id;
            pending = text == null ? "" : text.trim();
            if (pending.isEmpty()) {
                end(false);
            } else if (engine == null) {
                try {
                    engine = new TextToSpeech(host, status -> view.post(() -> initialize(status)));
                } catch (RuntimeException unavailable) {
                    end(true);
                }
            } else if (ready) begin();
        });
    }

    @JavascriptInterface public void stop() {
        host.runOnUiThread(this::stopCurrent);
    }

    private static boolean eligible(Voice voice) {
        return voice != null && !voice.isNetworkConnectionRequired()
                && "en".equals(voice.getLocale().getLanguage())
                && !MAN.matcher(voice.getName().toLowerCase(Locale.ROOT)).find()
                && (voice.getFeatures() == null
                    || !voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED));
    }

    // Android supplies a locale and quality but no standard gender field.
    // Common Google offline IDs and explicit engine labels are hints only.
    private static final Pattern WOMAN = Pattern.compile(
            "en-[a-z]{2}-x-(iog|iob|sfg|tpc|tpf|gba|gbc|aua|auc)-local|"
            + "(^|[-_ .])(female|woman|f[0-9]*|samantha|ava|amy|joanna)([-_ .]|$)");
    private static final Pattern MAN = Pattern.compile(
            "en-[a-z]{2}-x-(iol|iom|tpd|gbb|gbd|rjs|aub|aud|end|ene)-local|"
            + "(^|[-_ .])(male|man|m[0-9]*|daniel|aaron|tom|matthew)([-_ .]|$)");

    private static boolean knownWoman(Voice voice) {
        return WOMAN.matcher(voice.getName().toLowerCase(Locale.ROOT)).find();
    }

    private int score(Voice voice) {
        return voice.getQuality() + (Locale.US.equals(voice.getLocale()) ? 160 : 0)
                + (voice.equals(defaultVoice) ? 1 : 0);
    }

    private void begin() {
        try {
            ArrayList<Voice> voices = new ArrayList<>();
            Set<Voice> options = engine.getVoices();
            if (options != null) for (Voice v : options) if (eligible(v)) voices.add(v);
            if (eligible(defaultVoice) && !voices.contains(defaultVoice)) voices.add(defaultVoice);
            // Try every recognized female voice before any unlabeled offline voice.
            voices.sort((a, b) -> {
                int priority = Boolean.compare(knownWoman(b), knownWoman(a));
                return priority != 0 ? priority : Integer.compare(score(b), score(a));
            });
            for (Voice v : voices) {
                if (engine.setVoice(v) != TextToSpeech.SUCCESS) continue;
                Voice selected = engine.getVoice();
                if (!eligible(selected) || (knownWoman(v) && !knownWoman(selected))) continue;
                engine.setSpeechRate(.93f);
                engine.setPitch(.98f);
                next();
                return;
            }
        } catch (RuntimeException unavailable) {
            // The voice pack may have been removed while the app was open.
        }
        end(true);
    }

    private void initialize(int status) {
        if (closed) return;
        try {
            if (status == TextToSpeech.SUCCESS) {
                engine.setLanguage(Locale.US);
                defaultVoice = engine.getVoice();
                ready = true;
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
                if (pending != null) begin();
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
        // A new request may start while this evaluation waits for the JS thread.
        String id = requestId < 0 ? "" : Integer.toString(requestId);
        view.evaluateJavascript("window.gsySpeechEnd?.(" + id + ")", null);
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
