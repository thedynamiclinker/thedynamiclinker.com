package io.github.colonelpanic8.freefall.recording

import android.Manifest
import android.annotation.TargetApi
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioPlaybackCaptureConfiguration
import android.media.AudioRecord
import android.media.projection.MediaProjection
import android.os.Build
import android.os.Handler
import android.os.Process

/** The only AudioRecord here is an Android playback mix. No physical input,
 * routing or focus changes. The live session already supplies the microphone. */
internal class RecordingMixer(
    private val context: Context,
    private val handler: Handler,
    private val output: RecordingWriter,
    private val status: (String) -> Unit,
) : Runnable {
    private var playback: AudioRecord? = null
    private var nextUs = 0L
    private val stereo = ShortArray(960 * 2)
    private val unavailable = "Other app audio unavailable. Wobot voice and active mic only."
    private fun clock() = System.nanoTime() / 1000

    fun start(projection: MediaProjection) {
        if (Build.VERSION.SDK_INT >= 29 && context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            try {
                playback = playbackOnly(projection)
                playback?.startRecording()
                check(playback?.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            } catch (_: Exception) { closePlayback() }
        }
        RecordingAudio.start()
        status(if (playback != null) "" else unavailable)
        nextUs = clock() + 20_000
        handler.postDelayed(this, 60)
    }

    @TargetApi(29)
    private fun playbackOnly(projection: MediaProjection): AudioRecord {
        val config = AudioPlaybackCaptureConfiguration.Builder(projection)
            .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
            .addMatchingUsage(AudioAttributes.USAGE_GAME)
            .addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
            .excludeUid(Process.myUid())
            .build()
        val min = AudioRecord.getMinBufferSize(48000, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_16BIT)
        val format = AudioFormat.Builder().setSampleRate(48000).setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setChannelMask(AudioFormat.CHANNEL_IN_STEREO).build()
        return AudioRecord.Builder().setAudioPlaybackCaptureConfig(config)
            .setAudioFormat(format).setBufferSizeInBytes(maxOf(min, stereo.size * 2 * 10)).build()
    }

    // Wait two blocks for asynchronous WebRTC and speech callbacks. Use fixed
    // sample timestamps, not wall time or the scheduling jitter of each tick.
    override fun run() {
        val until = clock() - 40_000
        if (until - nextUs > 200_000) nextUs = until
        while (nextUs <= until) {
            emit()
            nextUs += 20_000
        }
        handler.postDelayed(this, maxOf(1L, (nextUs + 40_000 - clock() + 999) / 1000))
    }

    private fun emit() {
        val mixed = RecordingAudio.mix(nextUs)
        playback?.let { source ->
            val count = try {
                source.read(stereo, 0, stereo.size, AudioRecord.READ_NON_BLOCKING)
            } catch (_: RuntimeException) { -1 }
            if (count < 0) {
                closePlayback()
                status(unavailable)
            } else {
                for (i in 0 until count / 2) {
                    val app = (stereo[2 * i].toInt() + stereo[2 * i + 1]) * 3 / 10
                    mixed[i] = (mixed[i] + app).coerceIn(-32768, 32767).toShort()
                }
            }
        }
        output.audio(mixed, nextUs - 20_000)
    }

    fun stop() {
        handler.removeCallbacks(this)
        val now = clock()
        try {
            if (nextUs != 0L && now - nextUs <= 200_000) {
                while (nextUs <= now) {
                    emit()
                    nextUs += 20_000
                }
            }
        } finally {
            RecordingAudio.stop()
            closePlayback()
        }
    }

    private fun closePlayback() {
        runCatching { playback?.stop() }
        runCatching { playback?.release() }
        playback = null
    }
}
