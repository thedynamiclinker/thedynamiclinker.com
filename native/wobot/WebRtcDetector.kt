package io.github.colonelpanic8.freefall.speech

import com.konovalov.vad.webrtc.VadWebRTC
import com.konovalov.vad.webrtc.config.FrameSize
import com.konovalov.vad.webrtc.config.Mode
import com.konovalov.vad.webrtc.config.SampleRate

// A device without the native library can still type, dictate or tap Interrupt.
internal fun speechDetector(): BargeIn.Detector? = try {
    WebRtcDetector()
} catch (_: LinkageError) {
    null
} catch (_: IllegalArgumentException) {
    null
}

private class WebRtcDetector : BargeIn.Detector {
    private val vad = VadWebRTC(SampleRate.SAMPLE_RATE_16K, FrameSize.FRAME_SIZE_160, Mode.AGGRESSIVE)
    override fun voiced(frame: ShortArray) = vad.isSpeech(frame)
    override fun close() = vad.close()
}
