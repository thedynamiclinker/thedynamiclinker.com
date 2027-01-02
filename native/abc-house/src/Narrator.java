package org.ld0.abchouse;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import java.util.ArrayList;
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

    // Android engines often expose only one local voice or omit voice gender.
    // Keep profiles distinct even on those devices, in the same order as ABC House.
    private enum FamilyVoice {
        abcMei(1.06f, .90f, "female", 0),
        abcJason(.87f, .92f, "male", 0),
        abcRamya(.98f, .96f, "female", 1),
        abcMark(.81f, .82f, "male", 1),
        abcLuna(1.24f, .99f, "female", 2),
        abcSusie(.95f, .83f, "female", 3),
        abcSolomon(1.15f, .86f, null, 0);

        final float pitch, rate;
        final java.util.regex.Pattern label;
        final int index;

        FamilyVoice(float pitch, float rate, String gender, int index) {
            this.pitch = pitch;
            this.rate = rate;
            this.label = gender == null ? null
                    : java.util.regex.Pattern.compile("(?i)(?:^|[^a-z])" + gender + "(?:[^a-z]|$)");
            this.index = index;
        }

        static FamilyVoice forTag(String tag) {
            for (FamilyVoice profile : values()) if (profile.name().equals(tag)) return profile;
            return null;
        }

        boolean select(TextToSpeech engine) {
            java.util.Set<Voice> voices = engine.getVoices();
            if (voices == null) return false;
            ArrayList<Voice> local = new ArrayList<>();
            for (Voice v : voices) {
                if (v == null || v.getLocale() == null || !"en".equals(v.getLocale().getLanguage())
                        || v.isNetworkConnectionRequired() || (v.getFeatures() != null
                        && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED))) continue;
                local.add(v);
            }
            // getVoices() returns an unordered set. Keep assignments stable across launches.
            java.util.Collections.sort(local, (a, b) -> {
                int d = Boolean.compare("US".equals(b.getLocale().getCountry()), "US".equals(a.getLocale().getCountry()));
                if (d == 0) d = Integer.compare(b.getQuality(), a.getQuality());
                return d == 0 ? a.getName().compareTo(b.getName()) : d;
            });
            if (label != null) {
                ArrayList<Voice> matches = new ArrayList<>();
                for (Voice v : local) if (label.matcher(v.getName()).find()) matches.add(v);
                if (tryVoices(engine, matches, index)) return true;
            }
            return tryVoices(engine, local, ordinal());
        }

        private boolean tryVoices(TextToSpeech engine, ArrayList<Voice> voices, int start) {
            for (int i = 0; i < voices.size(); i++) {
                Voice v = voices.get((start + i) % voices.size());
                if (engine.setVoice(v) == TextToSpeech.SUCCESS) return true;
            }
            return false;
        }
    }

    private void speak(String speaker, String text) {
        FamilyVoice family = FamilyVoice.forTag(speaker);
        if (family != null) {
            if (!ready || !family.select(tts)) return;
            tts.setPitch(family.pitch);
            tts.setSpeechRate(family.rate);
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, speaker);
            return;
        }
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
