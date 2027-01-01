package io.github.colonelpanic8.freefall.recording

import java.nio.ByteBuffer
import java.nio.ByteOrder

// Host JVM test. No microphone, projection or speech engine required.
private fun now() = System.nanoTime() / 1_000
private fun checkFrame(at: Long, expected: Int) {
    val mixed = RecordingAudio.mix(at)
    check(mixed.size == 960 && mixed.all { it.toInt() == expected }) {
        "Expected $expected over 20 ms of 48 kHz mono, got ${mixed.minOrNull()} to ${mixed.maxOrNull()}"
    }
}

fun main() {
    val mic = ByteBuffer.allocateDirect(1924).order(ByteOrder.LITTLE_ENDIAN)
    mic.putInt(0)
    repeat(960) { mic.putShort(12_000) }
    mic.flip()
    mic.position(4)
    RecordingAudio.stop()
    RecordingAudio.microphone(mic, 1920, now())
    checkFrame(now(), 0)

    RecordingAudio.start()
    try {
        val t = now() + 20_000
        RecordingAudio.microphone(mic, 1920, t)
        check(mic.position() == 4 && mic.limit() == 1924)
        checkFrame(t, 12_000)
        checkFrame(t + 20_000, 0)
        RecordingAudio.microphone(mic, 1920, t + 1_200_000)
        checkFrame(t, 0) // expired ring buffer
        checkFrame(t + 1_200_000, 12_000)
    } finally {
        RecordingAudio.stop()
    }

    // Stereo synthesis can split even one PCM sample across callbacks. Only
    // the current voice owner may contribute, and only after playback starts.
    val owner = Any()
    val other = Any()
    val stereo = ByteBuffer.allocate(24_000 * 4).order(ByteOrder.LITTLE_ENDIAN)
    repeat(24_000) { stereo.putShort(10_000).putShort(20_000) }
    val bytes = stereo.array()
    RecordingAudio.start()
    try {
        RecordingAudio.prepare(owner, "a")
        RecordingAudio.format(owner, "a", 24_000, 2, 2)
        RecordingAudio.synthesized(other, "a", ByteArray(bytes.size))
        RecordingAudio.synthesized(owner, "b", ByteArray(bytes.size))
        RecordingAudio.synthesized(owner, "a", bytes.copyOfRange(0, 3))
        RecordingAudio.synthesized(owner, "a", bytes.copyOfRange(3, bytes.size))
        checkFrame(now() + 20_000, 0)
        RecordingAudio.startVoice(owner, "a")
        RecordingAudio.cancel(other)
        val t = now() + 20_000
        RecordingAudio.microphone(mic, 1920, t)
        checkFrame(t, 27_000)
        val withApp = RecordingAudio.mix(t)
        RecordingAudio.addPlayback(withApp, shortArrayOf(5000, 1000, 32767, 32767, -6000, -4000), 4)
        check(withApp[0].toInt() == 28_800) // both voices + audible playback
        check(withApp[1].toInt() == 32_767) // loud input never wraps negative
        check(withApp[2].toInt() == 27_000) // no stale samples on a short read
        checkFrame(t + 20_000, 15_000)
        RecordingAudio.cancel(owner)
        RecordingAudio.startVoice(owner, "a")
        checkFrame(now() + 60_000, 0)
    } finally {
        RecordingAudio.stop()
    }
    checkFrame(now(), 0)
    println("PASS mic ownership, silence, ring rollover, split stereo PCM, app playback, resampling, overlap and interruption")
}
