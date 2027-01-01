package io.github.colonelpanic8.freefall.recording

import android.content.Context
import android.os.Handler
import android.os.Looper
import io.github.colonelpanic8.freefall.data.WobotJournal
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
internal class RecordingInput(
    context: Context,
    private val onPauseWork: () -> Unit,
    private val allowed: () -> Boolean,
) {
    private enum class Request { PAUSE_WORK, START_RECORDING, STOP_RECORDING }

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
    private class Piece(val token: Long, val generation: Long, val pcm: ShortArray, val last: Boolean)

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
                WobotJournal.log("WARNING", "Voice", "Local voice commands and transcripts unavailable")
            } catch (_: LinkageError) {
                WobotJournal.log("WARNING", "Voice", "Local speech library unavailable on this device")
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
            val notes = VoiceNotes(model, main)
            try {
                while (!closed) {
                    val audio = queue.poll(100, TimeUnit.MILLISECONDS) ?: continue
                    if (audio.generation != generation || closed) continue
                    if (turn != audio.generation || audio.time - previous > 180_000) {
                        notes.discard()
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
                    // Energy alone is too weak a signal for taking notes. Keep the
                    // original command recognizer independent of the journal.
                    if (detector != null) notes.accept(audio, voiced, quiet, utterance, count)
                    if (quiet < 43) continue
                    if (voiced >= 23 && count <= utterance.size && commandTimeUs() - audio.time < 1_200_000 &&
                        audio.generation == generation && !closed) {
                        // Reuse the model. A fresh recognizer starts word timestamps at
                        // zero for each clip, including after microphone interruptions.
                        val request = Recognizer(model, 16000f, grammar).use { decoder ->
                            decoder.setWords(true)
                            decoder.acceptWaveForm(utterance, count)
                            finalRequest(decoder.finalResult, count / 16000.0)
                        }
                        if (request != null) main.post {
                            if (!closed && active === this && enabled && allowed() &&
                                generation == audio.generation && commandTimeUs() - audio.time < 1_700_000) {
                                when (request) {
                                    Request.PAUSE_WORK -> onPauseWork()
                                    Request.START_RECORDING -> RecordingControl.request(app, true)
                                    Request.STOP_RECORDING -> RecordingControl.request(app, false)
                                }
                            }
                        }
                    }
                    utterance.fill(0, 0, min(count, utterance.size))
                    count = 0
                    quiet = 0
                    voiced = 0
                }
            } finally {
                notes.close()
                utterance.fill(0)
                lead.fill(0)
                detector?.close()
            }
        }

        // This decoder never issues commands. Feed it only VAD-confirmed speech
        // from the live phone mic. Vosk permits independent recognizers to share
        // one model. The model must outlive both recognizers.
        private inner class VoiceNotes(private val model: Model, private val main: Handler) : Runnable {
            private val pieces = ArrayBlockingQueue<Piece>(6)
            private val buffer = ShortArray(320 * 16) // 320 ms, off the WebRTC thread
            private var used = 0
            private var worker: Thread? = null
            @Volatile private var stopped = false
            @Volatile private var token = 0L

            fun discard() {
                token = 0L
                used = 0
                buffer.fill(0)
                while (true) {
                    val part = pieces.poll() ?: break
                    part.pcm.fill(0)
                }
            }

            fun accept(audio: Audio, voiced: Int, quiet: Int, utterance: ShortArray, count: Int) {
                if (stopped) return
                try {
                    if (voiced == 23 && quiet == 0) {
                        // Same 230 ms speech threshold as recording commands.
                        // Reject stale or interrupted speech. Sparse noise before
                        // the first word can push the lead-in beyond one second.
                        discard()
                        if (count > utterance.size || commandTimeUs() - audio.time > 600_000 ||
                            closed || !enabled || generation != audio.generation ||
                            !WobotJournal.requestTextEnabled()) return
                        token = WobotJournal.beginVoiceRequest()
                        if (token == 0L) return
                        if (worker == null) worker = Thread(this, "Wobot-voice-notes").apply {
                            isDaemon = true
                            start()
                        }
                        offer(audio, utterance.copyOfRange(maxOf(0, count - 16_000), count), false)
                    } else if (token != 0L && voiced >= 23) {
                        audio.pcm.copyInto(buffer, used)
                        used += audio.pcm.size
                        if (used == buffer.size || quiet >= 43) {
                            offer(audio, buffer.copyOf(used), quiet >= 43)
                            used = 0
                            buffer.fill(0)
                        }
                    }
                } catch (_: Exception) {
                    stopped = true
                    discard()
                } catch (_: LinkageError) {
                    stopped = true
                    discard()
                }
            }

            private fun offer(audio: Audio, pcm: ShortArray, last: Boolean) {
                // No backpressure on commands. Drop an entire unfinished note
                // rather than splicing words from opposite sides of a gap.
                if (!current(token, audio.generation) ||
                    !pieces.offer(Piece(token, audio.generation, pcm, last))) {
                    pcm.fill(0)
                    discard()
                }
            }

            private fun current(id: Long, turn: Long) =
                !closed && !stopped && enabled && active === this@Commands &&
                    turn == generation && id != 0L && id == token && WobotJournal.voiceRequestActive(id)

            override fun run() {
                var decoder: Recognizer? = null
                var id = 0L
                var turn = 0L
                var samples = 0
                try {
                    android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
                    while (!closed && !stopped) {
                        val part = pieces.poll(100, TimeUnit.MILLISECONDS)
                        val previous = decoder
                        if (previous != null && !current(id, turn)) {
                            decoder = null
                            previous.close()
                        }
                        if (part == null) continue
                        try {
                            if (!current(part.token, part.generation)) continue
                            val recognizer = decoder ?: Recognizer(model, 16_000f).also {
                                decoder = it
                                id = part.token
                                turn = part.generation
                                samples = 0
                            }
                            samples += part.pcm.size
                            val endpoint = recognizer.acceptWaveForm(part.pcm, part.pcm.size)
                            // Limit decoder history even if there is no pause.
                            if (endpoint || part.last || samples >= 8 * 16_000) {
                                val words = JSONObject(recognizer.finalResult).optString("text").trim()
                                decoder = null
                                recognizer.close()
                                if (words.isNotEmpty() && current(part.token, part.generation)) {
                                    val request = part.token
                                    val epoch = part.generation
                                    main.post {
                                        runCatching {
                                            if (current(request, epoch) && allowed()) {
                                                WobotJournal.finishVoiceRequest(request, words)
                                            }
                                        }
                                    }
                                }
                            }
                        } finally {
                            part.pcm.fill(0)
                        }
                    }
                } catch (_: Exception) {
                    WobotJournal.log("WARNING", "Voice", "Local transcription stopped. Recording commands still enabled.")
                } catch (_: LinkageError) {
                    WobotJournal.log("WARNING", "Voice", "Local transcription unsupported")
                } finally {
                    stopped = true
                    runCatching { decoder?.close() }
                }
            }

            fun close() {
                stopped = true
                discard()
                // Wait only on the commands worker, never on the UI or audio callback.
                worker?.join()
            }
        }
    }

    private companion object {
        val decoderLock = Any()

        private fun finalRequest(result: String, seconds: Double): Request? {
            val finished = JSONObject(result)
            val words = finished.optJSONArray("result") ?: return null
            if (words.length() !in 1..8) return null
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
            val request = when {
                pauseCommand(text) -> Request.PAUSE_WORK
                words.length() < 2 -> return null
                else -> when (recordingCommand(text)) {
                    true -> Request.START_RECORDING
                    false -> Request.STOP_RECORDING
                    null -> return null
                }
            }
            val required = text.split(' ').size
            for (i in 0 until words.length()) {
                val threshold = when {
                    i < words.length() - required -> 0.60
                    request == Request.PAUSE_WORK -> 0.85
                    else -> 0.65
                }
                val confidence = words.optJSONObject(i)?.optDouble("conf", 0.0) ?: return null
                if (confidence !in threshold..1.0) return null
            }
            return request
        }

        // Vosk requires a filesystem path. Unpack the signed, pinned model once
        // into private non-backed-up storage. Notes never persist any audio.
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
