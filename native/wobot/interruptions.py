"""Wire the live microphones into Wobot's local playback gate on the pinned sources."""
from pathlib import Path
import shutil

from voice import edit

HERE = Path(__file__).resolve().parent


def install_interruptions(android):
    package = 'java/io/github/colonelpanic8/freefall'
    phone = android / 'app/src/main' / package
    watch = android / 'wear/src/main' / package / 'wear'
    for module in ('app', 'wear'):
        base = android / module
        edit(base / 'build.gradle.kts', 'dependencies {', '''dependencies {
    implementation("com.cloudflare.realtimekit.android-vad:webrtc:2.0.10-cf.6")''')
        for name in ('BargeIn.kt', 'WebRtcDetector.kt'):
            shutil.copy(HERE / name, base / 'src/main' / package / 'speech' / name)
        shutil.copy(HERE / 'AndroidVad.txt', base / 'src/main/assets/licenses/AndroidVad.txt')

    # One echo reference per utterance. Late callbacks from old syntheses are ignored.
    tts = phone / 'skydive/FreefallTts.kt'
    speech = watch / 'Speech.kt'
    for file, rate, key in ((tts, 48000, 'utteranceId'), (speech, 16000, 'id')):
        edit(file, 'import android.content.Context', '''import android.content.Context
import io.github.colonelpanic8.freefall.speech.BargeIn
import io.github.colonelpanic8.freefall.speech.speechDetector''')
        edit(file, '    private var engine: TextToSpeech? = null', f'''    val input = BargeIn({rate}, ::speechDetector) {{ token ->
        scope.launch {{ interruptSpeech(token) }}
    }}
    private var engine: TextToSpeech? = null''')
        edit(file, f'                override fun onStart({key}: String?) = Unit', f'''                override fun onStart({key}: String?) = Unit

                override fun onBeginSynthesis(id: String?, rate: Int, format: Int, channels: Int) =
                    input.beginSynthesis(id, rate, format, channels)

                override fun onAudioAvailable(id: String?, audio: ByteArray?) =
                    input.synthesized(id, audio)''')

    # Start tracking the utterance even while Android is binding the engine. A
    # follow-up or an interrupt during that delay must clear the pending words.
    edit(tts, '    private val activeId get() = playback.activeId', '''    val activeId get() = playback.activeId
    var canHearUser: () -> Boolean = { false }
    private var quietUntil = 0L

    private fun interruptSpeech(token: Long) {
        if (canHearUser() && input.accept(token)) silence()
    }

    fun silence() {
        // Do not read a trailing status update over the user's first words.
        if (activeId != null) quietUntil = android.os.SystemClock.elapsedRealtime() + 650
        stop()
    }''')
    edit(tts, '''        if (ready) {
            play(text)
        } else prepare()''', '''        play(text)''')
    edit(tts, '        if (closed || text.isEmpty()', '''        if (android.os.SystemClock.elapsedRealtime() < quietUntil || input.userSpeaking()) return
        if (closed || text.isEmpty()''')
    edit(tts, '            latest = null\n            onReady?.invoke(null)', '''            stop()
            onReady?.invoke(null)''')
    edit(tts, '            runCatching { voice?.speak(text, id)', '''            if (!ready) {
                prepare()
                return@start engine != null
            }
            runCatching { voice?.speak(text, id)''')
    edit(tts, '        focus.release()\n        scope.cancel()', '        focus.release()\n        input.reset()\n        scope.cancel()')

    # A call or system dictation taking audio focus is also an interruption.
    edit(tts, '    private fun requestAudioFocus(): (() -> Unit)? {', '''    private val focusChanged = AudioManager.OnAudioFocusChangeListener { change ->
        if (change < 0 && focus.held) silence()
    }

    private fun requestAudioFocus(): (() -> Unit)? {''')
    edit(tts, 'manager.requestAudioFocus(\n                        null,', 'manager.requestAudioFocus(\n                        focusChanged,')
    edit(tts, 'manager.abandonAudioFocus(null)', 'manager.abandonAudioFocus(focusChanged)')
    edit(tts, '.setOnAudioFocusChangeListener {}', '.setOnAudioFocusChangeListener(focusChanged)')

    factory = phone / 'skydive/ScreenWebRtcFactory.kt'
    edit(factory, '        preferredInput: AudioDeviceInfo?,', '''        preferredInput: AudioDeviceInfo?,
        input: io.github.colonelpanic8.freefall.speech.BargeIn,''')
    edit(factory, '''                .setAudioBufferCallback { buffer, format, _, _, bytes, timestamp ->
                    if (format == AudioFormat.ENCODING_PCM_16BIT) screenLevel.observePcm16(buffer, bytes)
                    timestamp
                }.setUseHardwareAcousticEchoCanceler(false)''', '''                .setAudioBufferCallback { buffer, format, channels, rate, bytes, timestamp ->
                    if (format == AudioFormat.ENCODING_PCM_16BIT) {
                        screenLevel.observePcm16(buffer, bytes)
                        if (channels == 1 && rate == 48_000) input.process(buffer, bytes)
                    }
                    timestamp
                }.setUseHardwareAcousticEchoCanceler(true)''')

    session = phone / 'skydive/AndroidSkydiveSession.kt'
    edit(session, '    private val tts = FreefallTts(app, ::onTtsSpeakingChanged)', '''    private val tts = FreefallTts(app, ::onTtsSpeakingChanged).apply {
        canHearUser = { microphoneAuthorized() && watch == null && peer.connected }
    }

    fun silenceReply() = tts.silence()

    private fun microphoneAuthorized() =
        !connecting && !stopped && microphoneProblem == null && (isDetached || backgroundSince.value != null)''')
    edit(session, 'factory.createListeningFactory(screenLevel, headset?.preferredInput(audio))',
         'factory.createListeningFactory(screenLevel, headset?.preferredInput(audio), tts.input)')
    edit(session, '        if (!::peer.isInitialized || !peer.connected) {', '''        if (!::peer.isInitialized || !peer.connected) {
            tts.input.reset()''')
    edit(session, '''        val authorized = !connecting && !stopped && microphoneProblem == null && (isDetached || backgroundSince.value != null)
        val listening = authorized && !ttsSpeaking
        peer.listen(listening)''', '''        val authorized = microphoneAuthorized()
        val listening = authorized && !ttsSpeaking
        // Keep remote audio muted during playback. Only the authorized local
        // detector runs, and a spoken interruption preserves this conversation.
        if (!authorized || watch != null) tts.input.reset()
        if (!listening) peer.listen(false)
        if (authorized && watch == null) tts.input.monitor(tts.activeId)
        if (listening) peer.listen(true)''')
    edit(session, '                                peer.listen(false)', '''                                peer.listen(false)
                                tts.input.reset()''')

    controller = phone / 'FreefallController.kt'
    edit(controller, '            attempt.agent?.sendFollowUp(text)', '''            silenceReply()
            attempt.agent?.sendFollowUp(text)''')
    edit(controller, '    fun interruptCurrentOutput() {', '''    fun silenceReply() {
        current?.session?.silenceReply()
    }

    fun interruptCurrentOutput() {''')
    edit(controller, '        attempt.agent?.interruptCurrentWork()', '''        silenceReply()
        attempt.agent?.interruptCurrentWork()''')
    edit(phone / 'MainActivity.kt', '                    onDictate = ::launchDictation,', '''                    onDictate = { controller.silenceReply(); launchDictation() },
                    onUserTyping = controller::silenceReply,''')
    app = phone / 'ui/FreefallApp.kt'
    edit(app, '    onInterrupt: () -> Unit,', '    onInterrupt: () -> Unit,\n    onUserTyping: () -> Unit,')
    edit(app, 'onDraftChange = { draft = it }', 'onDraftChange = { onUserTyping(); draft = it }')
    edit(phone / 'skydive/SkydiveAgent.kt', 'if (answers == 0 && text != null) {',
         'if (answers == 0 && text != null && pending.isEmpty() && sentRevision == revision) {')

    # The watch already records while visible. Keep that recorder and the existing
    # Data Layer stream. A spoken interruption is local, unlike the hard reset button.
    edit(speech, '    private var current = 0', '''    private var current = 0
    private var quietUntil = 0L

    private fun interruptSpeech(token: Long) {
        if (input.accept(token)) {
            quietUntil = android.os.SystemClock.elapsedRealtime() + 650
            stop()
        }
    }''')
    edit(speech, '    fun speak(text: String) {', '''    fun speak(text: String) {
        if (android.os.SystemClock.elapsedRealtime() < quietUntil || input.userSpeaking()) return''')
    edit(speech, '            waiting = text', '''            waiting = text
            input.monitor((++current).toString())
            speaking.value = true''')
    edit(speech, '                        engine?.shutdown()', '''                        stop()
                        engine?.shutdown()''')
    edit(speech, '        val id = ++current', '''        val id = ++current
        input.monitor(id.toString())''')
    edit(speech, '        engine?.stop()', '''        input.monitor(null)
        engine?.stop()''')
    edit(speech, '                if (id == current) speaking.value = false', '''                if (id == current) {
                    input.monitor(null)
                    speaking.value = false
                }''')
    client = watch / 'PhoneClient.kt'
    edit(client, '        microphone?.cancel()', '''        microphone?.cancel()
        speech.input.reset()''')
    edit(client, '        if (!session.active || !session.hearsWatch) stopListening()', '''        if (!session.active || !session.hearsWatch) stopListening()
        if (!session.active || session.phase == WatchSession.Phase.CONNECTING) speech.stop()''')
    edit(client, '                state.value.spokenReplies -> speech.speak(reply)',
         '                state.value.spokenReplies && session.active && session.phase != WatchSession.Phase.CONNECTING -> speech.speak(reply)')
    edit(client, '                        if (!speech.speaking.value) audio.trySend(it)', '''                        val wasSpeaking = speech.speaking.value
                        speech.input.process(java.nio.ByteBuffer.wrap(it), it.size)
                        if (!wasSpeaking && !speech.speaking.value) audio.trySend(it)''')
    mic = watch / 'Microphone.kt'
    edit(mic, '        try {\n            if (recorder.state', '''        val echo = runCatching {
            android.media.audiofx.AcousticEchoCanceler.create(recorder.audioSessionId)?.apply { enabled = true }
        }.getOrNull()
        try {
            if (recorder.state''')
    edit(mic, '            recorder.release()', '            echo?.release()\n            recorder.release()')
