package io.github.colonelpanic8.freefall.recording

import android.app.Activity
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.util.DisplayMetrics
import android.view.Display
import android.view.WindowManager

/** Owns a single consent result and projection. Independent of the call service:
 * stopping either service never stops, restarts or reconfigures the other. */
class RecordingService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private val thread = HandlerThread("Wobot screen")
    private lateinit var worker: Handler
    private var session = -1L
    private var requestId = 0
    private var finished = false
    private var display: VirtualDisplay? = null
    private var projection: MediaProjection? = null
    private var writer: RecordingWriter? = null
    private var mixer: RecordingMixer? = null
    @Volatile private var error: String? = null
    private val callback = object : MediaProjection.Callback() {
        override fun onStop() = finishOnWorker()
    }

    override fun onBind(intent: Intent?) = null

    @Suppress("DEPRECATION")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        requestId = startId
        val id = intent?.getLongExtra(RecordingControl.ID, -1) ?: -1
        if (session != -1L) {
            if (intent?.action == RecordingControl.STOP && session == id) finishCapture()
            return START_NOT_STICKY
        }
        if (intent == null || intent.action == RecordingControl.STOP || !RecordingControl.attach(this, id)) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        session = id
        thread.start()
        worker = Handler(thread.looper)
        try {
            val n = ongoing("Wobot audio and available app audio")
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(RecordingControl.ACTIVE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
            } else startForeground(RecordingControl.ACTIVE, n)
            val token = intent.getParcelableExtra<Intent>(RecordingControl.GRANT)
            intent.removeExtra(RecordingControl.GRANT)
            if (token == null || RecordingControl.state.value.phase == "saving") finishCapture()
            else worker.post { begin(token) }
        } catch (_: RuntimeException) {
            error = "Android couldn’t start screen capture. Try REC again."
            finishCapture()
        }
        return START_NOT_STICKY
    }

    @Suppress("DEPRECATION")
    private fun ongoing(detail: String): android.app.Notification {
        val stop = Intent(this, RecordingService::class.java).setAction(RecordingControl.STOP)
            .putExtra(RecordingControl.ID, session)
        val action = PendingIntent.getService(this, session.toInt(), stop,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return RecordingControl.notification(this).setContentTitle("Wobot is recording your screen")
            .setContentText(detail).setOngoing(true).setUsesChronometer(true)
            .addAction(android.R.drawable.ic_media_pause, "Stop and save", action).build()
    }

    @Suppress("DEPRECATION")
    private fun begin(token: Intent) {
        if (finished) return
        try {
            val manager = checkNotNull(getSystemService(MediaProjectionManager::class.java))
            val capture = checkNotNull(manager.getMediaProjection(Activity.RESULT_OK, token))
            projection = capture
            capture.registerCallback(callback, worker)
            val size = if (Build.VERSION.SDK_INT >= 30) {
                val bounds = checkNotNull(getSystemService(WindowManager::class.java)).maximumWindowMetrics.bounds
                bounds.width() to bounds.height()
            } else {
                val metrics = DisplayMetrics()
                checkNotNull(getSystemService(DisplayManager::class.java)?.getDisplay(Display.DEFAULT_DISPLAY)).getRealMetrics(metrics)
                metrics.widthPixels to metrics.heightPixels
            }
            // One encoder surface for the entire movie. Android fits the shared
            // window to that surface when the user rotates or resizes it.
            val (width, height) = RecordingWriter.dimensions(size.first, size.second)
            val output = RecordingWriter(this, width, height) { reason ->
                error = reason
                worker.post { finishOnWorker() }
            }
            val surface = output.start()
            writer = output
            display = checkNotNull(capture.createVirtualDisplay("Wobot recording", width, height,
                resources.configuration.densityDpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                surface, null, worker))
            val audio = RecordingMixer(this, worker, output, ::statusChanged)
            mixer = audio
            audio.start(capture)
        } catch (_: Exception) {
            error = "Couldn’t record this screen. Check available storage and try REC again."
            finishOnWorker()
        }
    }

    private fun statusChanged(detail: String) {
        main.post {
            if (RecordingControl.state.value.phase != "saving") {
                RecordingControl.recording(this, detail)
                if (detail.isNotEmpty()) runCatching {
                    getSystemService(NotificationManager::class.java)?.notify(RecordingControl.ACTIVE, ongoing(detail))
                }
            }
        }
    }

    fun finishCapture() {
        if (::worker.isInitialized) worker.post { finishOnWorker() }
    }

    private fun finishOnWorker() {
        if (finished) return
        finished = true
        main.post { RecordingControl.saving(this) }
        runCatching { mixer?.stop() }
        runCatching { display?.release() }
        runCatching { projection?.unregisterCallback(callback) }
        runCatching { projection?.stop() }
        val uri = runCatching { writer?.finish() }.getOrNull()
        main.post {
            stopForeground(STOP_FOREGROUND_REMOVE)
            val message = when {
                uri == null -> error ?: "Recording ended before a video could be saved."
                Build.VERSION.SDK_INT >= 29 -> "Saved to Movies/Wobot."
                else -> "Saved on this phone in Wobot."
            }
            RecordingControl.complete(this, uri, message)
            runCatching { notifyResult(uri, message) }
            stopSelf(requestId)
        }
        thread.quitSafely()
    }

    private fun notifyResult(uri: Uri?, message: String) {
        val n = RecordingControl.notification(this).setContentTitle(if (uri != null) "Wobot video saved" else "Recording ended")
            .setContentText(message).setAutoCancel(true)
        if (uri != null) {
            val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "video/mp4").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            n.setContentIntent(PendingIntent.getActivity(this, RecordingControl.SAVED, Intent.createChooser(view, "Play video"),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        }
        getSystemService(NotificationManager::class.java)?.notify(RecordingControl.SAVED, n.build())
    }

    override fun onDestroy() {
        finishCapture()
        super.onDestroy()
    }
}
