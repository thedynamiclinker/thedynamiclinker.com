package io.github.colonelpanic8.freefall.speech

import java.nio.ByteBuffer

/** One gate per live microphone. The recorder owns process(), the UI owns playback.
 * The recognizer sees 10 ms windows at 16 kHz on both phone and watch. */
internal class BargeIn(
    sampleRate: Int,
    private val newDetector: () -> Detector?,
    private val onVoice: (Long) -> Unit,
) {
    interface Detector : AutoCloseable {
        fun voiced(frame: ShortArray): Boolean
    }

    private val stride = sampleRate / 16000
    private val frame = ShortArray(160)
    private val history = ByteArray(14 * 320 * stride) // up to 140 ms, only for an authorized interruption
    private var write = 0
    private var draining = false
    private var quiet = 0
    @Volatile private var lastVoice = 0L
    fun userSpeaking() = lastVoice != 0L && System.nanoTime() - lastVoice < 400_000_000L
    private var generation = 0L
    private var id: String? = null
    private var detector: Detector? = null
    private var pending = false
    private var evidence = 0
    private val recent = ShortArray(200)
    @Volatile private var reference: EchoReference? = null

    @Synchronized fun monitor(utterance: String?) {
        if (id == utterance) return
        reset()
        if (utterance != null) {
            id = utterance
            detector = newDetector()
        }
    }

    @Synchronized fun reset() {
        endTurn()
        draining = false
        quiet = 0
        lastVoice = 0L
        write = 0
        history.fill(0)
    }

    private fun endTurn(keepDetector: Boolean = false) {
        generation++
        id = null
        pending = false
        evidence = 0
        reference = null
        if (!keepDetector) {
            detector?.close()
            detector = null
        }
        recent.fill(0)
        frame.fill(0)
    }

    // Only the matching utterance can hand its first syllable back to the live mic.
    @Synchronized fun accept(token: Long): Boolean {
        if (!pending || generation != token) return false
        endTurn(keepDetector = true)
        draining = true
        return true
    }

    @Synchronized fun beginSynthesis(key: String?, rate: Int, format: Int, channels: Int) {
        if (key != null && key == id && rate in 8000..96000 && channels in 1..2 && format in 2..4) {
            reference = EchoReference(key, rate, format, channels)
        }
    }

    fun synthesized(key: String?, bytes: ByteArray?) {
        val sink = reference ?: return
        if (sink.id == key && bytes != null) sink.append(bytes)
    }

    /** Never advance the SDK buffer's position. No allocation, engine calls or
     * channel I/O on the steady-state recorder path. */
    @Synchronized fun process(pcm: ByteBuffer, size: Int) {
        if (detector == null && !draining) return
        val bytes = 320 * stride
        if (size <= 0 || size > pcm.remaining() || size % bytes != 0) return
        for (base in pcm.position() until pcm.position() + size step bytes) {
            if (detector == null && !draining) return
            var power = 0L
            var pos = base
            for (i in frame.indices) {
                var sum = 0
                repeat(stride) {
                    sum += (pcm.get(pos).toInt() and 255) or (pcm.get(pos + 1).toInt() shl 8)
                    pos += 2
                }
                val sample = sum / stride
                frame[i] = sample.toShort()
                power += sample * sample
            }
            for (index in base until base + bytes) {
                val saved = history[write]
                history[write] = pcm.get(index)
                if (draining) pcm.put(index, saved)
                if (++write == history.size) write = 0
            }
            if (pending) continue
            val voiced = detector?.voiced(frame) == true
            if (draining) {
                quiet = if (voiced && power >= 100L * 100 * frame.size) 0 else quiet + 1
                if (quiet == 0) lastVoice = System.nanoTime()
                if (quiet >= 18) {
                    draining = false
                    history.fill(0)
                    endTurn()
                }
                continue
            }
            recent.copyInto(recent, 0, 20)
            for (i in 0 until 20) {
                var sum = 0
                for (j in i * 8 until i * 8 + 8) sum += frame[j]
                recent[180 + i] = (sum / 8).toShort()
            }
            // VAD has hangover. Require actual energy as well so a click cannot trigger it.
            val floor = if (reference == null) 280L else 125L
            evidence = if (voiced && power >= floor * floor * frame.size) evidence + 1 else maxOf(0, evidence - 2)
            if (evidence < 9) continue
            if (reference?.matches(recent) == true) {
                evidence = 5
                continue
            }
            pending = true
            onVoice(generation)
        }
    }
}

/** Hardware echo cancellation is not present on every audio route. Compare the
 * last 100 ms of mic audio with Wobot's own synthesized waveform. Keep just
 * 2 kHz mono in memory, bounded by the speech playback timeout. */
private class EchoReference(val id: String, val rate: Int, val format: Int, val channels: Int) {
    private val samples = ShortArray(2000 * 120)
    private var sum = 0
    private var n = 0
    private var phase = 0
    private var start = 0L
    // The first comparison can span the silence just before playback.
    @Volatile private var length = 200

    // UtteranceProgressListener callbacks can run on separate binder threads.
    @Synchronized fun append(data: ByteArray) {
        val width = when (format) { 3 -> 1; 4 -> 4; else -> 2 } // Android PCM 8, float, 16
        var cursor = length
        if (start == 0L) start = System.nanoTime()
        val input = ByteBuffer.wrap(data).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        while (input.remaining() >= channels * width && cursor < samples.size) {
            repeat(channels) {
                sum += when (format) {
                    3 -> ((input.get().toInt() and 255) - 128) shl 8
                    4 -> (input.float.coerceIn(-1f, 1f) * 32767).toInt()
                    else -> input.short.toInt()
                }
                n++
            }
            phase += 2000
            if (phase >= rate) {
                samples[cursor++] = (sum / n).toShort()
                phase -= rate
                sum = 0
                n = 0
            }
        }
        length = cursor
    }

    fun matches(mic: ShortArray): Boolean {
        val available = length
        if (available <= mic.size) return false
        // Synthesis can lead the loudspeaker. Search around the playback clock,
        // allowing Bluetooth latency and small timing differences in either direction.
        val now = 200 + ((System.nanoTime() - start) / 500_000L).toInt()
        val first = maxOf(0, now - 2600)
        val last = minOf(available - mic.size, now + 400)
        if (first > last) return false
        var energy = 0L
        var ref = 0L
        for (i in mic.indices) {
            energy += mic[i] * mic[i]
            ref += samples[first + i] * samples[first + i]
        }
        for (offset in first..last) {
            var dot = 0L
            for (i in mic.indices) dot += samples[offset + i] * mic[i]
            // Normalized correlation is independent of the speaker volume and polarity.
            if (ref > 0 && dot.toDouble() * dot > 0.26 * energy * ref) return true
            if (offset < last) {
                val add = samples[offset + mic.size]
                val remove = samples[offset]
                ref += add * add - remove * remove
            }
        }
        return false
    }
}
