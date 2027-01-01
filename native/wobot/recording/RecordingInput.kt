package io.github.colonelpanic8.freefall.recording

import android.content.Context
import android.os.Handler
import android.os.Looper
import io.github.colonelpanic8.freefall.speech.speechDetector
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import java.io.File
import java.nio.ByteBuffer
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream
import kotlin.math.min

private fun commandTimeUs() = System.nanoTime() / 1_000

/** One tap on an authorized live phone session. The gating policy stays in
 * AndroidSkydiveSession. The input channel has no access to assistant output. */
internal class RecordingInput(context: Context, private val allowed: () -> Boolean) {
    private val app = context.applicationContext
    @Volatile private var active: Commands? = null
    @Volatile private var enabled = false

    @Synchronized fun gate(authorized: Boolean, speaking: Boolean) {
        enabled = authorized
        if (!authorized) {
            active?.shutdown()
            active = null
            return
        }
        val worker = active ?: Commands().also {
            active = it
            Thread(it, "Wobot-local-commands").apply { isDaemon = true }.start()
        }
        worker.speaking(speaking)
    }

    fun accept(data: ByteBuffer, bytes: Int) {
        // syncMicrophone sets enabled on mute, pause, disconnect or a change
        // in permissions. Keep binder calls off WebRTC’s real-time audio thread.
        if (!enabled || bytes !in 960..data.remaining() || bytes % 960 != 0) return
        val time = commandTimeUs()
        RecordingAudio.microphone(data, bytes, time)
        active?.offer(data, bytes, time)
    }

    private class Audio(val generation: Long, val time: Long, val pcm: ShortArray)

    private inner class Commands : Runnable {
        private val queue = ArrayBlockingQueue<Audio>(240)
        @Volatile private var closed = false
        @Volatile private var generation = 0L
        @Volatile private var blockedUntil = 0L

        @Synchronized fun speaking(talking: Boolean) {
            if (talking == (blockedUntil == Long.MAX_VALUE)) return
            // Android keeps the original echo guard for 250 ms. Allow for a
            // further Bluetooth output tail before accepting any new command.
            blockedUntil = if (talking) Long.MAX_VALUE else commandTimeUs() + 200_000
            generation++
            queue.clear()
        }

        fun shutdown() {
            closed = true
            queue.clear()
        }

        @Synchronized fun offer(data: ByteBuffer, bytes: Int, time: Long) {
            if (closed || time < blockedUntil) return
            var pos = data.position()
            repeat(bytes / 960) {
                // 10 ms, 48 kHz little-endian mono to 16 kHz. Absolute reads
                // leave WebRTC's data, byte order, limit and cursor untouched.
                val samples = ShortArray(160)
                for (i in samples.indices) {
                    var sum = 0
                    repeat(3) {
                        sum += (data.get(pos).toInt() and 255) or (data.get(pos + 1).toInt() shl 8)
                        pos += 2
                    }
                    samples[i] = (sum / 3).toShort()
                }
                if (!queue.offer(Audio(generation, time, samples))) {
                    generation++
                    queue.clear()
                    blockedUntil = time + 500_000
                    return
                }
            }
        }

        override fun run() {
            try {
                // Rapid pause/resume cannot allocate two model instances.
                synchronized(decoderLock) {
                    if (closed) return
                    val path = modelDirectory(app)
                    if (closed) return
                    Model(path.absolutePath).use { model ->
                        if (closed) return
                        decode(model)
                    }
                }
            } catch (_: Exception) {
                // An unavailable native decoder must not affect live calls or
                // typed requests. Never put captured speech into a crash log.
            } catch (_: LinkageError) {
                // Device ABI unsupported. Keep the explicit controls working.
            } finally {
                shutdown()
            }
        }

        private fun decode(model: Model) {
            // Include similar-sounding alternatives so a question or negation
            // needn't be forced into the closest start/stop command.
            val grammar = app.assets.open("recording-phrases.json").bufferedReader().use { it.readText() }
            val detector = speechDetector()
            val main = Handler(Looper.getMainLooper())
            var turn = -1L
            var previous = 0L
            var count = 0
            var quiet = 0
            var voiced = 0
            // Keep 180 ms before the first voiced frame so quiet consonants survive.
            val lead = ShortArray(18 * 160)
            var head = 0
            // Reject long utterances in full. Never recognize just their tail.
            val utterance = ShortArray(16_000 * 5)
            try {
                while (!closed) {
                    val audio = queue.poll(100, TimeUnit.MILLISECONDS) ?: continue
                    if (audio.generation != generation || closed) continue
                    if (turn != audio.generation || audio.time - previous > 180_000) {
                        turn = audio.generation
                        lead.fill(0)
                        head = 0
                        count = 0
                        quiet = 0
                        voiced = 0
                    }
                    previous = audio.time
                    val frame = audio.pcm
                    var energy = 0L
                    for (sample in frame) energy += sample * sample
                    val speech = (detector?.voiced(frame) ?: true) && energy > 90L * 90 * frame.size
                    if (speech) {
                        quiet = 0
                        voiced++
                    } else quiet++
                    if (count == 0) {
                        if (!speech) {
                            frame.copyInto(lead, head)
                            head = (head + frame.size) % lead.size
                            continue
                        }
                        lead.copyInto(utterance, 0, head)
                        lead.copyInto(utterance, lead.size - head, 0, head)
                        count = lead.size
                        lead.fill(0)
                        head = 0
                    }
                    if (count + frame.size <= utterance.size) frame.copyInto(utterance, count)
                    count = min(count + frame.size, utterance.size + 1)
                    if (quiet < 43) continue
                    if (voiced >= 23 && count <= utterance.size && commandTimeUs() - audio.time < 1_200_000 &&
                        audio.generation == generation && !closed) {
                        // Reuse the model. A fresh recognizer starts word timestamps at
                        // zero for each clip, including after microphone interruptions.
                        val start = Recognizer(model, 16000f, grammar).use { decoder ->
                            decoder.setWords(true)
                            decoder.acceptWaveForm(utterance, count)
                            finalRequest(decoder.finalResult, count / 16000.0)
                        }
                        if (start != null) main.post {
                            if (!closed && active === this && enabled && allowed() &&
                                generation == audio.generation && commandTimeUs() - audio.time < 1_700_000) {
                                RecordingControl.request(app, start)
                            }
                        }
                    }
                    utterance.fill(0, 0, min(count, utterance.size))
                    count = 0
                    quiet = 0
                    voiced = 0
                }
            } finally {
                utterance.fill(0)
                lead.fill(0)
                detector?.close()
            }
        }
    }

    private companion object {
        val decoderLock = Any()

        fun finalRequest(result: String, seconds: Double): Boolean? {
            val finished = JSONObject(result)
            val words = finished.optJSONArray("result") ?: return null
            if (words.length() !in 2..8) return null
            // Refuse a recognized substring when the speaker said more than the
            // command. The clip has 180 ms of lead-in and 430 ms of trailing quiet.
            val onset = words.optJSONObject(0)?.optDouble("start") ?: return null
            val end = words.optJSONObject(words.length() - 1)?.optDouble("end") ?: return null
            if (onset !in 0.0..0.32 || seconds - end !in 0.12..0.50) return null
            // The model recognizes the custom name as "robot" or "whoa but".
            val raw = finished.optString("text")
            val text = when {
                raw.startsWith("robot ") -> raw.removePrefix("robot ")
                raw.startsWith("whoa but ") -> raw.removePrefix("whoa but ")
                else -> raw
            }
            val request = recordingCommand(text) ?: return null
            val required = text.split(' ').size
            for (i in 0 until words.length()) {
                val threshold = if (i < words.length() - required) 0.60 else 0.65
                val confidence = words.optJSONObject(i)?.optDouble("conf", 0.0) ?: return null
                if (confidence !in threshold..1.0) return null
            }
            return request
        }

        // Vosk requires a filesystem path. Unpack the signed, pinned model once
        // into private non-backed-up storage. Audio and words never touch disk.
        fun modelDirectory(context: Context): File {
            val model = "vosk-model-small-en-us-0.15"
            val destination = File(context.noBackupFilesDir, model)
            if (destination.isDirectory) return destination
            val temporary = File(context.noBackupFilesDir, "$model.part")
            temporary.deleteRecursively()
            check(temporary.mkdirs())
            ZipInputStream(context.assets.open("commands.zip").buffered()).use { zip ->
                while (true) {
                    val item = zip.nextEntry ?: break
                    if (item.isDirectory) continue
                    check(item.name.startsWith("$model/"))
                    val file = File(temporary, item.name.substringAfter('/'))
                    check(file.canonicalPath.startsWith(temporary.canonicalPath + File.separator))
                    file.parentFile?.mkdirs()
                    file.outputStream().buffered().use { zip.copyTo(it) }
                }
            }
            check(temporary.renameTo(destination))
            return destination
        }
    }
}
