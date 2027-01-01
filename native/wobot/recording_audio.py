"""Tap only Wobot's existing authorized mic, speech engine and direct UI input."""
import hashlib
import io
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

from voice import edit

HERE = Path(__file__).resolve().parent
PKG = 'io.github.colonelpanic8.freefall.recording'


def install_recording_audio(main):
    src = main / 'java/io/github/colonelpanic8/freefall'
    (src / 'recording').mkdir(exist_ok=True)
    for name in ('RecordingAudio.kt', 'RecordingInput.kt'):
        shutil.copy(HERE / 'recording' / name, src / 'recording' / name)
    shutil.copy(HERE / 'recording/recording-phrases.json', main / 'assets')
    # JNA binds by name. Wobot currently keeps R8 off for WebRTC.
    with (main.parents[1] / 'proguard-rules.pro').open('a') as rules:
        rules.write('\n-keep class org.vosk.** { *; }\n-keep class com.sun.jna.** { *; }\n')
    edit(main.parents[1] / 'build.gradle.kts', 'dependencies {', '''dependencies {
    implementation(files("libs/vosk.aar", "libs/jna.aar"))''')

    # Explicit Submit or completed system dictation only. No intent, tool response,
    # server label, follow-up history or accessibility event is a local command.
    edit(src / 'MainActivity.kt', '    private fun submit(text: String?) {', '''    private fun submit(text: String?) {
        io.github.colonelpanic8.freefall.recording.recordingCommand(text)?.let { start ->
            freefall.controller.silenceReply()
            io.github.colonelpanic8.freefall.recording.RecordingControl.request(this, start)
            return
        }''')

    session = src / 'skydive/AndroidSkydiveSession.kt'
    edit(session, '    fun silenceReply() = tts.silence()', '''    private val recordingInput = io.github.colonelpanic8.freefall.recording.RecordingInput(app) {
        microphoneAuthorized() && watch == null && ::peer.isInitialized && peer.connected
    }

    fun silenceReply() = tts.silence()''')
    edit(session, 'headset?.preferredInput(audio), tts.input)', 'headset?.preferredInput(audio), tts.input, recordingInput)')
    edit(session, '            tts.input.reset()\n            watch?.open = false',
         '            recordingInput.gate(false, false)\n            tts.input.reset()\n            watch?.open = false')
    edit(session, '        val listening = authorized && !ttsSpeaking',
         '        recordingInput.gate(authorized && watch == null, ttsSpeaking)\n        val listening = authorized && !ttsSpeaking')
    edit(session, '                                tts.input.reset()',
         '                                recordingInput.gate(false, false)\n                                tts.input.reset()')

    rtc = src / 'skydive/ScreenWebRtcFactory.kt'
    edit(rtc, '        input: io.github.colonelpanic8.freefall.speech.BargeIn,',
         '        input: io.github.colonelpanic8.freefall.speech.BargeIn,\n        recorder: ' + PKG + '.RecordingInput,')
    edit(rtc, '                        if (channels == 1 && rate == 48_000) input.process(buffer, bytes)', '''                        if (channels == 1 && rate == 48_000) {
                            recorder.accept(buffer, bytes)
                            input.process(buffer, bytes)
                        }''')

    tts = src / 'skydive/FreefallTts.kt'
    edit(tts, 'import android.content.Context', 'import android.content.Context\nimport ' + PKG + '.RecordingAudio')
    edit(tts, '    private val playback =', '    private val voiceKey = Any()\n    private val playback =')
    edit(tts, 'SpeechPlayback(scope, { withEngine { stop() } })',
         'SpeechPlayback(scope, { RecordingAudio.cancel(voiceKey); withEngine { stop() } })')
    edit(tts, '                override fun onStart(utteranceId: String?) = Unit',
         '                override fun onStart(utteranceId: String?) = RecordingAudio.startVoice(voiceKey, utteranceId)')
    edit(tts, '''                override fun onBeginSynthesis(id: String?, rate: Int, format: Int, channels: Int) =
                    input.beginSynthesis(id, rate, format, channels)

                override fun onAudioAvailable(id: String?, audio: ByteArray?) =
                    input.synthesized(id, audio)''', '''                override fun onBeginSynthesis(id: String?, rate: Int, format: Int, channels: Int) {
                    input.beginSynthesis(id, rate, format, channels)
                    RecordingAudio.format(voiceKey, id, rate, format, channels)
                }

                override fun onAudioAvailable(id: String?, audio: ByteArray?) {
                    input.synthesized(id, audio)
                    RecordingAudio.synthesized(voiceKey, id, audio)
                }''')
    edit(tts, '                    scope.launch { playback.finished(utteranceId) }',
         '                    RecordingAudio.finish(voiceKey, utteranceId)\n                    scope.launch { playback.finished(utteranceId) }')
    edit(tts, '            runCatching { voice?.speak(text, id) == TextToSpeech.SUCCESS }',
         '            RecordingAudio.prepare(voiceKey, id)\n            runCatching { voice?.speak(text, id) == TextToSpeech.SUCCESS }')


def fetch(path, url, digest):
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == digest:
        return
    subprocess.run(['curl', '-fsSL', '--retry', '3', '--max-time', '180', '--proto', '=https',
                    '--output', str(path), url], check=True)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError('Unexpected Wobot dependency: ' + path.name)


def install_assets(assets):
    libs = assets.parents[2] / 'libs'
    maven = 'https://repo.maven.apache.org/maven2/'
    fetch(libs / 'vosk.aar', maven + 'com/alphacephei/vosk-android/0.3.75/vosk-android-0.3.75.aar',
          'ab2f8b91ac8051561aa325546b35fed9a68b36b8121bac5c6fb927525c4adfad')
    fetch(libs / 'jna.aar', maven + 'net/java/dev/jna/jna/5.18.1/jna-5.18.1.aar',
          '7f053e3ec99e14dd71259c82c1c8a02738d64a13c31226b2acc170f3060951e0')
    fetch(assets / 'commands.zip', 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip',
          '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498')
    licenses = assets / 'licenses'
    with zipfile.ZipFile(libs / 'jna.aar') as aar, zipfile.ZipFile(io.BytesIO(aar.read('classes.jar'))) as jar:
        jna = jar.read('META-INF/LICENSE').decode()
    (licenses / 'OfflineCommands.txt').write_text(
        'Vosk Android 0.3.75 and vosk-model-small-en-us-0.15 by Alpha Cephei. Apache License 2.0.\n'
        'https://github.com/alphacep/vosk-api\nhttps://alphacephei.com/vosk/models\n\n'
        'Java Native Access 5.18.1. https://github.com/java-native-access/jna\n'
        'Distributed under Apache License 2.0.\n\n' + jna + '\n\n' + (licenses / 'Shizuku.txt').read_text())


if __name__ == '__main__':
    install_assets(Path(sys.argv[1]).resolve())
