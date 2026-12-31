package io.github.colonelpanic8.freefall.speech

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.random.Random

// Inject speech decisions so the state and PCM tests also run without an Android VM.
private class Detector : BargeIn.Detector {
    var voice = true
    var closed = false
    override fun voiced(frame: ShortArray): Boolean {
        check(!closed && frame.size == 160)
        return voice
    }
    override fun close() { check(!closed); closed = true }
}

fun main() {
    for (rate in listOf(16000, 48000)) {
        val frameSize = rate / 100
        val events = mutableListOf<Long>()
        lateinit var detector: Detector
        val gate = BargeIn(rate, { Detector().also { detector = it } }, events::add)
        fun send(level: Int, count: Int = 1): Int {
            val buf = ByteBuffer.allocateDirect(2 * frameSize * count).order(ByteOrder.LITTLE_ENDIAN)
            repeat(frameSize * count) { buf.putShort(level.toShort()) }
            buf.flip()
            gate.process(buf, buf.remaining())
            check(buf.position() == 0)
            return buf.getShort(0).toInt()
        }
        repeat(20) { check(send(800) == 800) } // no mic authorization
        gate.monitor("one")
        send(12000)
        repeat(20) { send(0) } // tap followed by the detector's hangover
        detector.voice = false
        repeat(20) { send(2500) } // loud non-speech
        detector.voice = true
        repeat(20) { send(25) } // hiss
        check(events.isEmpty())

        gate.monitor("two")
        // The mic hears the loudspeaker after a 50 ms delay, with lower gain.
        val random = Random(71)
        val out = ByteBuffer.allocate(320 * 22).order(ByteOrder.LITTLE_ENDIAN)
        repeat(out.capacity() / 2) { out.putShort(random.nextInt(-5000, 5000).toShort()) }
        gate.beginSynthesis("two", 16000, 2, 1)
        gate.synthesized("two", out.array())
        repeat(5) { send(0) }
        out.flip()
        repeat(22) {
            val echo = ByteBuffer.allocate(frameSize * 2).order(ByteOrder.LITTLE_ENDIAN)
            repeat(160) {
                val sample = (out.short / 2).toShort()
                repeat(rate / 16000) { echo.putShort(sample) }
            }
            echo.flip()
            gate.process(echo, echo.remaining())
        }
        check(events.isEmpty())
        gate.monitor("three")
        repeat(8) { send(1200) }
        check(events.isEmpty())
        send(1200, 5)
        check(events.size == 1)
        gate.reset() // muted before the queued main-thread stop
        check(detector.closed)
        gate.monitor("four")
        check(!gate.accept(events.first()))
        send(1800, 5)
        send(1800, 5)
        check(events.size == 2 && gate.accept(events.last()))
        check(!gate.accept(events.last()))
        gate.monitor(null) // stop callback, still authorized
        repeat(4) { check(send(900) == 0) }
        repeat(10) { check(send(900) == 1800) } // all ten interrupted frames were retained
        check(gate.userSpeaking())
        repeat(20) { send(0) }
        check(detector.closed && send(1550) == 1550)
        gate.reset()
        check(!gate.userSpeaking())
        gate.monitor("five")
        send(830, 10)
        gate.monitor("six")
        check(!gate.accept(events.last())) // late stop cannot silence new playback
        gate.reset()
        check(send(650) == 650)
    }
    println("Phone and watch interruptions, echo, short noises, mute, stale events and first syllable passed")
}
