"""Share the device's local voice selection and speech formatting across both builds."""
from pathlib import Path
import shutil

HERE = Path(__file__).resolve().parent


def edit(path, old, new):
    text = path.read_text()
    assert text.count(old) == 1, (str(path), old)
    path.write_text(text.replace(old, new))


def install_voice(android):
    base = 'src/main/java/io/github/colonelpanic8/freefall'
    phone = android / 'app' / base
    watch = android / 'wear' / base
    for source in (phone, watch):
        (source / 'speech').mkdir(exist_ok=True)
        for file in ('SpokenReplies.kt', 'WobotVoice.kt'):
            shutil.copy(HERE / file, source / 'speech' / file)

    tts = phone / 'skydive/FreefallTts.kt'
    wear = watch / 'wear/Speech.kt'
    for path in (tts, wear):
        edit(path, 'import android.content.Context', '''import android.content.Context
import io.github.colonelpanic8.freefall.speech.WobotVoice
import io.github.colonelpanic8.freefall.speech.spokenReply''')
        edit(path, '    private var ready = false', '''    private var voice: WobotVoice? = null
    private var ready = false''')

    edit(tts, r'rawText.replace(Regex("\\s+"), " ").trim()', 'spokenReply(rawText)')
    edit(tts, '        } else if (engine == null) {', '''        } else prepare()
    }

    private var onReady: ((WobotVoice?) -> Unit)? = null

    @MainThread
    fun prepare(callback: ((WobotVoice?) -> Unit)? = null) {
        if (closed) return
        if (ready) {
            callback?.invoke(voice)
            return
        }
        if (callback != null) onReady = callback
        if (engine == null) {''')
    edit(tts, '}.onFailure { AppLog.w(TAG, "TTS initialization failed", it) }.getOrNull()',
         '''}.onFailure { AppLog.w(TAG, "TTS initialization failed", it) }.getOrNull()
            if (engine == null) onReady?.invoke(null)''')
    edit(tts, '            latest = null\n            return', '''            latest = null
            onReady?.invoke(null)
            return''')
    edit(tts, '        ready = true', '''        voice = WobotVoice(app, current)
        ready = true
        onReady?.invoke(voice)
        onReady = null''')
    edit(tts, '        withEngine { shutdown() }\n        engine = null', '''        withEngine { shutdown() }
        engine = null
        onReady = null
        voice = null''')
    edit(tts, 'engine?.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)', 'voice?.speak(text, id)')
    edit(phone / 'skydive/SkydivePrompts.kt', 'so keep replies concise and conversational."',
         '''so keep replies concise and conversational. " +
            "Use short sentences with natural pauses. Skip Markdown and long URLs unless requested. " +
            "Keep exact names and numbers."''')
    shutil.copy(HERE / 'VoicePicker.kt', phone / 'ui/VoicePicker.kt')
    edit(phone / 'ui/SettingsSheet.kt', '''                    onSelect = { onTtsModeChange(TtsMode.valueOf(it)) },
                )''', '''                    onSelect = { onTtsModeChange(TtsMode.valueOf(it)) },
                )
                VoicePicker()''')

    edit(wear, '    private fun configure() {', '''    private fun configure() {
        voice = engine?.let { WobotVoice(context, it) }''')
    edit(wear, '        val id = ++current', '''        val reply = spokenReply(text)
        if (reply.isEmpty()) return stop()
        val id = ++current''')
    edit(wear, 'engine?.speak(text, TextToSpeech.QUEUE_FLUSH, null, id.toString())',
         'voice?.speak(reply, id.toString())')
    edit(wear, '5_000L + text.length * 150L', '5_000L + reply.length * 150L')
