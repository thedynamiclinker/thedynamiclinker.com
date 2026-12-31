package io.github.colonelpanic8.freefall.recording

import android.content.ContentValues
import android.content.Context
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.view.Surface
import androidx.core.content.FileProvider
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.ArrayDeque
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.locks.LockSupport
import kotlin.math.abs

/**
 * One recording. After start, only the encoder thread may touch codecs, samples
 * or the muxer. Detach the virtual display and stop the mixer before finish.
 */
internal class RecordingWriter(
    context: Context,
    private val width: Int,
    private val height: Int,
    private val onError: (String) -> Unit,
) {
    companion object {
        private const val AVC = MediaFormat.MIMETYPE_VIDEO_AVC
        private const val AAC = MediaFormat.MIMETYPE_AUDIO_AAC
        private const val HZ = 48_000
        private const val FPS = 30
        private const val EOS = MediaCodec.BUFFER_FLAG_END_OF_STREAM
        private const val MP4 = MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4
        private fun clock() = System.nanoTime() / 1_000

        private fun encoders() = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.mapNotNull { codec ->
            if (!codec.isEncoder || AVC !in codec.supportedTypes) return@mapNotNull null
            val caps = runCatching { codec.getCapabilitiesForType(AVC) }.getOrNull() ?: return@mapNotNull null
            if (MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface !in caps.colorFormats) return@mapNotNull null
            caps.videoCapabilities?.let { codec.name to it }
        }

        /** Preserve the aspect ratio in either orientation and honor codec alignment. */
        fun dimensions(width: Int, height: Int): Pair<Int, Int> {
            require(width > 0 && height > 0)
            val candidates = encoders()
            for (edge in intArrayOf(1920, 1600, 1280, 960, 800, 640)) {
                val scale = minOf(1.0, edge.toDouble() / maxOf(width, height), edge * 9.0 / 16 / minOf(width, height))
                for ((_, caps) in candidates) {
                    val wa = maxOf(2, caps.widthAlignment)
                    val ha = maxOf(2, caps.heightAlignment)
                    val w = (width * scale).toInt() / wa * wa
                    val h = (height * scale).toInt() / ha * ha
                    if (w > 0 && h > 0 && caps.areSizeAndRateSupported(w, h, FPS.toDouble())) return w to h
                }
            }
            error("This phone cannot encode the screen at a supported size.")
        }
    }

    private val app = context.applicationContext
    private val resolver = app.contentResolver
    private var pendingUri: Uri? = null
    private var privateFile: File? = null
    private val name = "Wobot-${System.currentTimeMillis()}.mp4"
    private lateinit var muxer: MediaMuxer
    private lateinit var video: MediaCodec
    private lateinit var sound: MediaCodec
    private lateinit var surface: Surface
    private lateinit var timeline: RecordingClock
    private var end = 0L
    private var result: Uri? = null
    private val worker = Thread(::encode, "Wobot MP4")

    private class Pcm(val data: ShortArray, val us: Long, var offset: Int = 0)
    private val incoming = ArrayBlockingQueue<Pcm>(160)
    @Volatile private var accepting = false
    @Volatile private var overloaded = false

    fun start(): Surface {
        check(worker.state == Thread.State.NEW && !::muxer.isInitialized)
        try {
            muxer = openMovie()
            startVideo()
            sound = MediaCodec.createEncoderByType(AAC)
            val format = MediaFormat.createAudioFormat(AAC, HZ, 1).apply {
                setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
                setInteger(MediaFormat.KEY_BIT_RATE, 128_000)
            }
            sound.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            sound.start()
            timeline = RecordingClock(clock())
            accepting = true
            worker.start()
            return surface
        } catch (failure: Throwable) {
            accepting = false
            release()
            discard()
            throw failure
        }
    }

    private fun startVideo() {
        for ((codecName, caps) in encoders()) {
            if (!caps.areSizeAndRateSupported(width, height, FPS.toDouble())) continue
            val format = MediaFormat.createVideoFormat(AVC, width, height).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_FRAME_RATE, FPS)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
                setInteger(MediaFormat.KEY_BIT_RATE, caps.bitrateRange.clamp((width * height * 4).coerceIn(1_200_000, 9_000_000)))
                setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 250_000L)
                if (Build.VERSION.SDK_INT >= 29) {
                    setFloat(MediaFormat.KEY_MAX_FPS_TO_ENCODER, FPS.toFloat())
                    setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0)
                }
            }
            val codec = runCatching { MediaCodec.createByCodecName(codecName) }.getOrNull() ?: continue
            var input: Surface? = null
            try {
                codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
                input = codec.createInputSurface()
                codec.start()
                surface = input
                video = codec
                return
            } catch (_: Exception) {
                // A hardware instance may already be busy with the live session.
                input?.release()
                runCatching { codec.release() }
            }
        }
        error("No screen encoder available. Close another recording and try again.")
    }

    /** 48 kHz mono PCM16. The timestamp is System.nanoTime()/1000 of the first sample.
     * No codec calls, waits, disk writes or failure callbacks on the mixer thread. */
    fun audio(pcm: ShortArray, presentationTimeUs: Long) {
        if (!accepting || pcm.isEmpty()) return
        if (pcm.size > HZ || !incoming.offer(Pcm(pcm.copyOf(), presentationTimeUs))) overloaded = true
        LockSupport.unpark(worker)
    }

    fun finish(): Uri? {
        if (accepting) {
            end = clock() - timeline.epoch
            accepting = false
            LockSupport.unpark(worker)
        }
        if (Thread.currentThread() != worker) worker.join()
        return result
    }

    private class Track {
        var index = -1
        var last = -1L
        var done = false
    }

    private val picture = Track()
    private val audioTrack = Track()
    private val info = MediaCodec.BufferInfo()
    private var audioEos = false
    private var videoEos = false
    private var muxing = false
    private class Sample(val index: Int, val bytes: ByteBuffer, val info: MediaCodec.BufferInfo)
    private val early = ArrayDeque<Sample>()
    private var earlyBytes = 0

    private fun encode() {
        var message = "Couldn’t save the recording. Check available storage."
        try {
            while (!picture.done || !audioTrack.done) {
                if (overloaded) error("Audio encoder overloaded")
                if (!accepting && !videoEos) {
                    video.signalEndOfInputStream()
                    videoEos = true
                }
                // Alternate bounded batches. Draining just one busy encoder can
                // stall the other and eventually block the projection surface.
                var progress = feedAudio()
                repeat(4) {
                    if (drain(video, picture)) progress = true
                    if (drain(sound, audioTrack)) progress = true
                }
                val elapsed = clock() - timeline.epoch
                if (!accepting && elapsed - end > 6_000_000) error("Encoder did not flush")
                if (elapsed > 10_000_000 && (picture.last < 0 || audioTrack.last < 0)) error("Missing media")
                if (!progress) LockSupport.parkNanos(3_000_000)
            }
            check(muxing && picture.last >= 0 && audioTrack.last >= 0)
            // Give the last frame its full duration, even on a completely static screen.
            val tail = MediaCodec.BufferInfo().apply { set(0, 0, maxOf(end, picture.last + 1_000), EOS) }
            muxer.writeSampleData(picture.index, ByteBuffer.allocateDirect(1), tail)
            muxer.stop()
            result = publish()
        } catch (_: Exception) {
            if (overloaded) message = "The phone couldn’t keep up with recording. Close other apps and retry."
            else if (picture.last < 0) message = "No screen frames arrived. Try sharing the screen again."
            else if (audioTrack.last < 0) message = "No audio arrived. Check the recording settings."
        } finally {
            accepting = false
            release()
            if (result == null) {
                discard()
                onError(message)
            }
        }
    }

    private fun feedAudio(): Boolean {
        if (audioEos) return false
        val closing = !accepting
        val chunk = incoming.peek()
        if (chunk == null && !closing) return false
        val index = sound.dequeueInputBuffer(0)
        if (index < 0) return false
        if (chunk == null) {
            sound.queueInputBuffer(index, 0, 0, timeline.audioEnd, EOS)
            audioEos = true
        } else {
            val buffer = checkNotNull(sound.getInputBuffer(index))
            buffer.clear()
            val samples = minOf(buffer.capacity() / 2, chunk.data.size - chunk.offset)
            check(samples > 0)
            buffer.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().put(chunk.data, chunk.offset, samples)
            val pts = timeline.audio(chunk.us, chunk.offset, samples)
            sound.queueInputBuffer(index, 0, samples * 2, pts, 0)
            chunk.offset += samples
            if (chunk.offset == chunk.data.size) incoming.remove()
        }
        return true
    }

    private fun drain(codec: MediaCodec, track: Track): Boolean {
        if (track.done) return false
        val index = codec.dequeueOutputBuffer(info, 0)
        if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
            check(track.index < 0)
            track.index = muxer.addTrack(codec.outputFormat)
            if (picture.index >= 0 && audioTrack.index >= 0) {
                muxer.start()
                muxing = true
                for (sample in early) muxer.writeSampleData(sample.index, sample.bytes, sample.info)
                early.clear()
            }
            return true
        }
        if (index < 0) return false
        try {
            val flags = info.flags
            if (info.size > 0 && flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
                if (track !== picture || track.last >= 0 || flags and MediaCodec.BUFFER_FLAG_KEY_FRAME != 0)
                    write(track, checkNotNull(codec.getOutputBuffer(index)))
            }
            track.done = flags and EOS != 0
        } finally {
            codec.releaseOutputBuffer(index, false)
        }
        return true
    }

    private fun write(track: Track, bytes: ByteBuffer) {
        check(track.index >= 0)
        val pts = if (track === picture) timeline.video(info.presentationTimeUs, clock()) else info.presentationTimeUs
        track.last = maxOf(track.last + 1, pts)
        info.presentationTimeUs = track.last
        info.flags = info.flags and EOS.inv()
        if (muxing) {
            muxer.writeSampleData(track.index, bytes, info)
        } else {
            // Keep startup samples until both codec-specific formats arrive.
            // Return the original output buffer promptly even if a track is late.
            earlyBytes += info.size
            check(earlyBytes <= 8 * 1024 * 1024 && early.size < 600)
            bytes.position(info.offset)
            bytes.limit(info.offset + info.size)
            val copy = ByteBuffer.allocateDirect(info.size)
            copy.put(bytes)
            copy.flip()
            val saved = MediaCodec.BufferInfo().apply { set(0, info.size, track.last, info.flags) }
            early.addLast(Sample(track.index, copy, saved))
        }
    }

    private fun openMovie(): MediaMuxer {
        if (Build.VERSION.SDK_INT >= 29) {
            val values = ContentValues().apply {
                put(MediaStore.Video.Media.DISPLAY_NAME, name)
                put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
                put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Wobot")
                put(MediaStore.Video.Media.IS_PENDING, 1)
            }
            val uri = checkNotNull(resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values))
            pendingUri = uri
            return checkNotNull(resolver.openFileDescriptor(uri, "rw")).use { MediaMuxer(it.fileDescriptor, MP4) }
        }
        val directory = File(checkNotNull(app.getExternalFilesDir(Environment.DIRECTORY_MOVIES)), "Wobot")
        check(directory.isDirectory || directory.mkdirs())
        val file = File.createTempFile(".wobot-", ".part", directory)
        privateFile = file
        return MediaMuxer(file.absolutePath, MP4)
    }

    private fun publish(): Uri {
        if (Build.VERSION.SDK_INT >= 29) {
            val uri = checkNotNull(pendingUri)
            val values = ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }
            check(resolver.update(uri, values, null, null) > 0)
            return uri
        }
        val temp = checkNotNull(privateFile)
        val finished = File(temp.parentFile, name)
        check(!finished.exists() && temp.renameTo(finished))
        privateFile = finished
        return FileProvider.getUriForFile(app, app.packageName + ".recordings", finished)
    }

    private fun discard() {
        pendingUri?.let { runCatching { resolver.delete(it, null, null) } }
        runCatching { privateFile?.delete() }
    }

    private fun release() {
        incoming.clear()
        early.clear()
        if (::video.isInitialized) runCatching { video.release() }
        if (::sound.isInitialized) runCatching { sound.release() }
        if (::surface.isInitialized) runCatching { surface.release() }
        if (::muxer.isInitialized) runCatching { muxer.release() }
    }
}

/** A common monotonic origin for the projection and the 48 kHz mixer. */
internal class RecordingClock(val epoch: Long) {
    private var videoOffset: Long? = null
    private var previous = -1L
    var audioEnd = 0L
        private set

    // A mixer chunk can span several input buffers. Keep its sample positions
    // even if it spent time in a queue or previous callbacks arrived late.
    fun audio(firstUs: Long, offset: Int, samples: Int): Long {
        val start = maxOf(audioEnd, firstUs - epoch + offset * 1_000_000L / 48_000)
        audioEnd = start + samples * 1_000_000L / 48_000
        return start
    }

    fun video(rawUs: Long, arrival: Long): Long {
        // MediaProjection normally uses the monotonic clock. Some encoders
        // rebase timestamps or use a boot-time clock including deep sleep.
        // Anchor those once, then keep frame intervals despite polling jitter.
        val elapsed = arrival - epoch
        val offset = videoOffset ?: if (rawUs in (epoch - 100_000)..(arrival + 100_000)) epoch else rawUs - elapsed
        var pts = rawUs - offset
        if (pts < previous || abs(pts - elapsed) > 2_000_000) {
            videoOffset = rawUs - elapsed
            pts = elapsed
        } else {
            videoOffset = offset
        }
        previous = maxOf(previous + 1, pts)
        return previous
    }
}
