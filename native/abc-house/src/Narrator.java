package org.ld0.abchouse;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import java.util.Locale;
import java.util.Set;

/** Variable clues complement the game's packed recordings. Use installed voices only. */
public final class Narrator {
    private final WebView game;
    private final TextToSpeech tts;
    private boolean initializing = true, ready, active, closed;
    private Runnable pending;

    Narrator(WebView game) {
        this.game = game;
        tts = new TextToSpeech(game.getContext().getApplicationContext(), status -> game.post(() -> {
            if (closed) return;
            initializing = false;
            ready = status == TextToSpeech.SUCCESS;
            if (pending != null) pending.run();
            pending = null;
        }));
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {}
            @Override public void onDone(String id) { finish(id, true); }
            @Override public void onError(String id) { finish(id, false); }
        });
    }

    @JavascriptInterface public void catHaptic() {
        game.post(() -> {
            if (active && !closed) game.performHapticFeedback(android.view.HapticFeedbackConstants.KEYBOARD_TAP);
        });
    }

    @JavascriptInterface public void speakQuest(String speaker, String text) {
        if (speaker == null || text == null || text.length() > 500) return;
        game.post(() -> {
            if (!active) return;
            if (initializing) pending = () -> speak(speaker, text);
            else speak(speaker, text);
        });
    }

    private void speak(String speaker, String text) {
        Locale wanted = speaker.startsWith("abc-ko-") ? Locale.KOREA
                : "abcPig".equals(speaker) ? Locale.UK : Locale.US;
        Set<Voice> voices = ready ? tts.getVoices() : null;
        Voice best = null;
        if (voices != null) for (Voice voice : voices) {
            if (voice.isNetworkConnectionRequired()
                    || voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
                    || !voice.getLocale().getLanguage().equals(wanted.getLanguage())) continue;
            if (best == null || score(voice, wanted) > score(best, wanted)) best = voice;
        }
        if (best == null || tts.setVoice(best) != TextToSpeech.SUCCESS) {
            finish(speaker, false);
            return;
        }
        tts.setSpeechRate(speaker.startsWith("abc-") ? 0.78f : 0.87f);
        tts.setPitch(1.07f);
        if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, speaker) == TextToSpeech.ERROR) {
            finish(speaker, false);
        }
    }

    private int score(Voice voice, Locale wanted) {
        return voice.getQuality() + (voice.getLocale().getCountry().equals(wanted.getCountry()) ? 1000 : 0);
    }

    // Only numbered phrases need completion callbacks. The game ignores stale IDs.
    private void finish(String id, boolean ok) {
        if (id == null || !id.matches("abc-(en|ko)-[0-9]+")) return;
        game.post(() -> {
            if (!closed) game.evaluateJavascript(
                    "window.ABCKorean?.finish(" + id.substring(7) + "," + ok + ")", null);
        });
    }

    @JavascriptInterface public void stopQuestVoice() { game.post(this::stop); }

    private void stop() {
        pending = null;
        if (ready && !closed) tts.stop();
    }

    void resume() { active = true; }
    void pause() { active = false; stop(); }
    void close() { closed = true; tts.shutdown(); }
}
