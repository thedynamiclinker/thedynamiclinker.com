package io.github.colonelpanic8.freefall.recording

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import io.github.colonelpanic8.freefall.FreefallApplication
import io.github.colonelpanic8.freefall.R
import io.github.colonelpanic8.freefall.data.AppLog
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

internal data class RecordingState(val phase: String = "idle", val message: String = "", val clip: Uri? = null)

/** One local recording. Serialize the mic callback, dashboard and service events
 * on main. Never retain a projection grant or forward one to a chat session. */
internal object RecordingControl {
    const val REVIEW = 0x574201
    const val ACTIVE = 0x574202
    const val SAVED = 0x574203
    const val STOP = "org.ld0.wobot.STOP_RECORDING"
    const val GRANT = "grant"
    const val ID = "session"
    private const val CHANNEL = "wobot-recordings"
    private val main = Handler(Looper.getMainLooper())
    private val mutable = MutableStateFlow(RecordingState())
    val state: StateFlow<RecordingState> = mutable
    private var current: RecordingService? = null
    private var serial = 0L

    @Suppress("DEPRECATION")
    fun notification(context: Context): Notification.Builder {
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL, "Screen recording", NotificationManager.IMPORTANCE_DEFAULT)
            channel.setSound(null, null)
            context.getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
            Notification.Builder(context, CHANNEL)
        } else Notification.Builder(context)
        return builder.setSmallIcon(R.drawable.ic_stat_freefall).setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
    }

    fun request(context: Context, start: Boolean) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            main.post { request(context, start) }
            return
        }
        val existing = state.value
        AppLog.i("Recording", "Request start=$start phase=${existing.phase}")
        if (!start) {
            when (existing.phase) {
                "consent" -> consent(context, Activity.RESULT_CANCELED, null)
                "starting", "recording" -> {
                    mutable.value = existing.copy(phase = "saving", message = "")
                    current?.finishCapture()
                }
            }
            return
        }
        val foreground = context is Activity || (context.applicationContext as? FreefallApplication)?.visibleDashboards?.let { it > 0 } == true
        if (existing.phase != "idle" && !(existing.phase == "consent" && foreground)) return
        val attempt = ++serial
        mutable.value = existing.copy(phase = "consent", message = "")
        val intent = Intent(context, RecordingConsentActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (context !is Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (foreground) {
            try {
                context.startActivity(intent)
                return
            } catch (_: RuntimeException) { /* Use an explicit user tap instead. */ }
        }
        val manager = context.getSystemService(NotificationManager::class.java)
        try {
            if (manager?.areNotificationsEnabled() != true ||
                (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE)
            ) {
                Toast.makeText(context, "Open Wobot and tap REC to choose your screen.", Toast.LENGTH_LONG).show()
                AppLog.w("Recording", "Notifications off. Open Wobot to request screen capture.")
                mutable.value = existing.copy(message = "Notifications off. Tap REC here or allow notifications in Android settings.")
                return
            }
            // A notification launched over another app must return to that
            // app when the picker closes. Reopening the dashboard pauses voice.
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS)
            val tap = PendingIntent.getActivity(context, REVIEW, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            manager.notify(REVIEW, notification(context).setContentTitle("Record screen?")
                .setContentText("Tap to choose what Android shares with Wobot.")
                .setAutoCancel(true).setContentIntent(tap).build())
            Toast.makeText(context, "Tap Wobot’s notification to choose what to record.", Toast.LENGTH_LONG).show()
            main.postDelayed({
                if (serial == attempt && state.value.phase == "consent" && (context.applicationContext as? FreefallApplication)?.visibleDashboards == 0) {
                    consent(context, Activity.RESULT_CANCELED, null)
                }
            }, 60_000)
        } catch (_: RuntimeException) {
            mutable.value = existing.copy(message = "Open Wobot and tap REC to record.")
        }
    }

    fun consent(context: Context, resultCode: Int, data: Intent?) {
        if (state.value.phase != "consent") return
        context.getSystemService(NotificationManager::class.java)?.cancel(REVIEW)
        AppLog.i("Recording", "Screen capture granted=${resultCode == Activity.RESULT_OK && data != null}")
        if (resultCode != Activity.RESULT_OK || data == null) {
            mutable.value = state.value.copy(phase = "idle", message = "")
            return
        }
        mutable.value = state.value.copy(phase = "starting", message = "")
        val intent = Intent(context, RecordingService::class.java).putExtra(GRANT, data).putExtra(ID, ++serial)
        try {
            checkNotNull(if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent))
        } catch (_: RuntimeException) {
            mutable.value = state.value.copy(phase = "idle", message = "Couldn’t start. Open Wobot and try REC again.")
        }
    }

    fun attach(service: RecordingService, id: Long): Boolean {
        if (id != serial || current != null || state.value.phase !in setOf("starting", "saving")) return false
        AppLog.i("Recording", "Recorder attached")
        current = service
        return true
    }

    fun recording(service: RecordingService, message: String) {
        if (current === service && state.value.phase != "saving") {
            if (state.value.phase != "recording" || message != state.value.message) {
                AppLog.i("Recording", message.ifBlank { "Recording started" })
            }
            mutable.value = state.value.copy(phase = "recording", message = message)
        }
    }

    fun saving(service: RecordingService) {
        if (current === service) mutable.value = state.value.copy(phase = "saving", message = "")
    }

    fun complete(service: RecordingService, uri: Uri?, message: String) {
        if (current !== service) return
        AppLog.i("Recording", "Finished saved=${uri != null} $message")
        current = null
        mutable.value = RecordingState(message = message, clip = uri ?: state.value.clip)
    }
}
