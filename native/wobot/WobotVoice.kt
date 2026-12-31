package io.github.colonelpanic8.freefall.speech

import android.content.Context
import android.speech.tts.TextToSpeech
import java.util.Locale

/** Shared by phone, watch and preview. Keep the user's speech rate and pitch. */
internal class WobotVoice(context: Context, private val engine: TextToSpeech) {
    private val prefs = context.getSharedPreferences("wobot", Context.MODE_PRIVATE)
    private val original = runCatching { engine.voice ?: engine.defaultVoice }.getOrNull()
    private val target = original?.locale ?: Locale.getDefault()
    private val key = "voice.${runCatching { engine.defaultEngine }.getOrNull()}.${target.toLanguageTag()}"
    private val voices = runCatching {
        engine.voices.orEmpty().associateBy { it.name }
    }.getOrDefault(emptyMap())
    val options = rankVoices(
        voices.values.map {
            ReplyVoice(it.name, it.locale, it.quality, it.latency,
                TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty(), it.isNetworkConnectionRequired)
        },
        target, original?.name,
    )
    private var active = original?.name
    var choice: String?
        get() = prefs.getString(key, null)?.takeIf { name -> options.any { it.name == name } }
        set(value) { prefs.edit().putString(key, value).apply() }

    private fun select(name: String): Boolean {
        if (active == name) return true
        val voice = voices[name] ?: return false
        if (runCatching { engine.setVoice(voice) }.getOrNull() != TextToSpeech.SUCCESS) return false
        active = name
        return true
    }

    /** An engine may reject an advertised voice. Fall back synchronously, never
     * retry speech from a callback that could arrive after the user interrupted. */
    fun speak(text: String, id: String): Int {
        val fallback = options.firstOrNull { it.name == original?.name }?.name
        for (name in listOfNotNull(choice, options.firstOrNull()?.name, fallback).distinct()) {
            if (select(name)) break
        }
        fun play() = runCatching {
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)
        }.getOrDefault(TextToSpeech.ERROR)
        val result = play()
        if (result != TextToSpeech.SUCCESS && fallback != null && active != fallback && select(fallback)) return play()
        return result
    }
}
