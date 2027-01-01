package io.github.colonelpanic8.freefall.recording

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.min

private fun nowUs() = System.nanoTime() / 1_000
private fun tick(us: Long) = us / 1000 * 48 + us % 1000 * 48 / 1000
private const val FRAME = 960

/** Clocked mono PCM, never a second AudioRecord. Only the recorder can arm this sink. */
internal object RecordingAudio {
    @Volatile private var active: Mix? = null

    fun start() { active = Mix(tick(nowUs())) }
    fun stop() { active = null }
    fun mix(nowUs: Long): ShortArray = active?.read(tick(nowUs)) ?: ShortArray(FRAME)

    /** Playback is stereo. Leave headroom for the two voices and ignore the
     * unused end of the buffer after a short nonblocking read. */
    fun addPlayback(mono: ShortArray, stereo: ShortArray, count: Int) {
        for (i in 0 until min(mono.size, min(stereo.size, count) / 2)) {
            val app = (stereo[2 * i].toInt() + stereo[2 * i + 1]) * 3 / 10
            mono[i] = (mono[i] + app).coerceIn(-32768, 32767).toShort()
        }
    }

    fun microphone(input: ByteBuffer, bytes: Int, time: Long) {
        active?.write(input, bytes, tick(time))
    }

    fun prepare(owner: Any, id: String) { active?.prepare(owner, id) }
    fun format(owner: Any, id: String?, rate: Int, encoding: Int, channels: Int) {
        active?.voice(owner, id)?.format(rate, encoding, channels)
    }
    fun startVoice(owner: Any, id: String?) {
        active?.voice(owner, id)?.start(tick(nowUs()))
    }
    fun synthesized(owner: Any, id: String?, bytes: ByteArray?) {
        if (bytes != null) active?.voice(owner, id)?.append(bytes)
    }
    fun finish(owner: Any, id: String?) {
        if (id != null) active?.voice(owner, id)?.end(tick(nowUs()))
    }
    fun cancel(owner: Any) { active?.cancel(owner) }

    private class Mix(val first: Long) {
        private val mic = ShortArray(48_000)
        private var end = first
        @Volatile private var speech: Speech? = null
        private var tail: Speech? = null

        @Synchronized fun prepare(owner: Any, id: String) {
            speech?.end(tick(nowUs()))
            tail = speech
            speech = Speech(owner, id)
        }

        fun voice(owner: Any, id: String?) = speech?.takeIf { it.owner === owner && it.id == id }

        fun cancel(owner: Any) {
            speech?.takeIf { it.owner === owner }?.end(tick(nowUs()))
        }

        // The receipt time is the end of a WebRTC frame. Smooth callback jitter,
        // leave real pauses silent, never move the SDK buffer's position.
        @Synchronized fun write(src: ByteBuffer, bytes: Int, at: Long) {
            if (bytes !in 2..src.remaining() || bytes > 9600 || bytes % 2 != 0) return
            val base = at - bytes / 2
            val start = if (end != first && base in (end - 960)..(end + 960)) end else maxOf(base, first)
            if (start > end) {
                for (n in maxOf(start - mic.size, end) until start) mic[(n % mic.size).toInt()] = 0
            }
            val skip = maxOf(first - base, 0L).coerceAtMost(bytes / 2L).toInt()
            var index = start
            var pos = src.position() + 2 * skip
            while (pos < src.position() + bytes) {
                mic[(index++ % mic.size).toInt()] =
                    ((src.get(pos).toInt() and 255) or (src.get(pos + 1).toInt() shl 8)).toShort()
                pos += 2
            }
            end = index
        }

        fun read(until: Long): ShortArray {
            val out = ShortArray(FRAME)
            val start = until - FRAME
            val current: Speech?
            val previous: Speech?
            synchronized(this) {
                val from = maxOf(first, start, end - mic.size)
                for (i in from until min(until, end)) out[(i - start).toInt()] = mic[(i % mic.size).toInt()]
                current = speech
                previous = tail
                if (previous != null && previous.doneBefore(start)) tail = null
                if (current != null && current.doneBefore(start)) speech = null
            }
            previous?.addTo(out, start)
            current?.addTo(out, start)
            return out
        }
    }

    // Android can synthesize seconds ahead. Anchor PCM to onStart, cut at
    // onStop/onDone, and ignore all stale callbacks, even across engine instances.
    private class Speech(val owner: Any, val id: String) {
        @Volatile private var first = Long.MAX_VALUE
        @Volatile private var last = Long.MAX_VALUE
        private var rate = 0
        private var encoding = 0
        private var channels = 0
        private var samples = 0
        private val chunks = ArrayList<ShortArray>()
        private val carry = ByteArray(8)
        private var pending = 0

        @Synchronized fun start(at: Long) { if (first == Long.MAX_VALUE) first = at }
        @Synchronized fun end(at: Long) { last = min(last, at) }
        fun doneBefore(at: Long) = last <= at

        @Synchronized fun format(hz: Int, pcm: Int, count: Int) {
            if (rate != 0 || hz !in 8000..96000 || pcm !in 2..4 || count !in 1..2) return
            rate = hz
            encoding = pcm
            channels = count
        }

        @Synchronized fun append(bytes: ByteArray) {
            if (rate == 0 || last != Long.MAX_VALUE) return
            val width = when (encoding) { 3 -> 1; 4 -> 4; else -> 2 } * channels
            val data = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
            while (data.hasRemaining() && samples < rate * 120) {
                val frame = if (pending > 0 || data.remaining() < width) {
                    val n = min(width - pending, data.remaining())
                    data.get(carry, pending, n)
                    pending += n
                    if (pending < width) return
                    pending = 0
                    ByteBuffer.wrap(carry).order(ByteOrder.LITTLE_ENDIAN)
                } else data
                var sum = 0
                repeat(channels) {
                    sum += when (encoding) {
                        3 -> ((frame.get().toInt() and 255) - 128) shl 8
                        4 -> (frame.float.coerceIn(-1f,1f) * 32767f).toInt()
                        else -> frame.short.toInt()
                    }
                }
                if (samples % 4096 == 0) chunks.add(ShortArray(4096))
                chunks.last()[samples++ % 4096] = (sum / channels).toShort()
            }
        }

        private fun sample(i: Int) = chunks[i / 4096][i % 4096].toInt()

        @Synchronized fun addTo(output: ShortArray, from: Long) {
            if (rate == 0 || first >= from + output.size || last <= from) return
            for (i in output.indices) {
                val t = from + i
                if (t < first || t >= last) continue
                val pos = (t - first) * rate
                val n = (pos / 48000).toInt()
                if (n !in 0 until samples) break
                val voice = sample(n) + ((sample(min(samples - 1, n + 1)) - sample(n)) * (pos % 48000) / 48000).toInt()
                output[i] = (output[i] + voice).coerceIn(-32768, 32767).toShort()
            }
        }
    }
}

// Deliberately match the whole request. Quoted instructions, negations,
// questions, partial recognition and assistant messages are never commands.
private val requestPhrase = Regex(
    """(?:wobot[\s,]+)?(?:please\s+)?(start|stop)\s+(?:(?:(?:a|the)\s+)?(?:screen\s+)?recording|recording\s+my\s+screen)(?:\s+now)?[.!]?""",
    RegexOption.IGNORE_CASE,
)

internal fun recordingCommand(text: String?): Boolean? {
    if (text == null || text.length > 96) return null
    val phrase = requestPhrase.matchEntire(text.trim()) ?: return null
    return phrase.groupValues[1].equals("start", ignoreCase = true)
}

// Pause affects Wobot itself. "Pause the video" and "pause recording" are
// different requests, and a question or a quote must not latch a pause.
private val pausePhrase = Regex(
    """(?:wobot[\s,]+)?(?:please\s+)?pause(?:[\s,]+please)?[.!]?""",
    RegexOption.IGNORE_CASE,
)

internal fun pauseCommand(text: String?): Boolean =
    text != null && text.length <= 64 && pausePhrase.matches(text.trim())
