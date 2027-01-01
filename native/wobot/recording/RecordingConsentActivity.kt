package io.github.colonelpanic8.freefall.recording

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import io.github.colonelpanic8.freefall.FreefallApplication
import io.github.colonelpanic8.freefall.ui.FreefallTheme
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** Private, one-shot review. A voice request or notification can show this
 * screen, but only a tap here can open Android's capture approval sheet. */
class RecordingConsentActivity : ComponentActivity() {
    private val app get() = application as FreefallApplication
    private var paused = false
    private var delivered = false
    private var waiting by mutableStateOf(false)

    private val projection = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == RESULT_OK && result.data != null) complete(result.data) else complete(null)
    }
    private val playbackPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        io.github.colonelpanic8.freefall.data.AppLog.i("Permission", "Recording audio granted=$it")
        if (!it) android.widget.Toast.makeText(this, "Recording video without app audio. Allow Microphone in Android settings for sound.", android.widget.Toast.LENGTH_LONG).show()
        askAndroid()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (RecordingControl.state.value.phase != "consent") {
            delivered = true
            finish()
            return
        }
        // Android restores the pending activity result after rotation. Never
        // save the projection token or relaunch a prompt to recover it.
        waiting = savedInstanceState?.getBoolean("promptPending") == true
        enableEdgeToEdge()
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        window.decorView.filterTouchesWhenObscured = true
        onBackPressedDispatcher.addCallback(this) { complete(null) }
        lifecycleScope.launch {
            RecordingControl.state.first { it.phase != "consent" }
            delivered = true
            finish()
        }
        setContent {
            FreefallTheme(app.settings.current.themeMode) {
                Surface(Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier.safeDrawingPadding().verticalScroll(rememberScrollState()).padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
                    ) {
                        Column(Modifier.widthIn(max = 480.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text("Record your screen?", style = MaterialTheme.typography.headlineSmall)
                            Text("Android will ask what to capture. A full screen recording can include private messages and notifications.")
                            Text("Your voice is included while Wobot listens. Return to the app you’re controlling to keep talking. Mute Wobot’s mic or end the session to leave your voice out.")
                            if (Build.VERSION.SDK_INT >= 29) {
                                Text("Android 10 and later can also record audio from apps that allow it, even outside a session. You can decline audio permission and still record video.")
                            } else {
                                Text("Recording other apps’ audio requires Android 10 or later.")
                            }
                            Text("Say “Stop recording” while Wobot is listening, tap Stop in Wobot or use the notification to save the video here.")
                            Button(
                                onClick = ::review,
                                enabled = !waiting,
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(if (waiting) "Waiting for Android…" else "Continue") }
                            TextButton(onClick = { complete(null) }, modifier = Modifier.fillMaxWidth()) { Text("Cancel") }
                        }
                    }
                }
            }
        }
    }

    // Match the dashboard's refusal to run on Wobot's own virtual display.
    private fun onSessionDisplay() =
        Build.VERSION.SDK_INT >= 30 && display?.let { app.controller.isSessionDisplay(it.displayId) } == true

    override fun onResume() {
        super.onResume()
        if (onSessionDisplay()) complete(null)
    }

    private fun review() {
        if (waiting || delivered || isFinishing || RecordingControl.state.value.phase != "consent") return
        if (onSessionDisplay()) return complete(null)
        waiting = true
        if (Build.VERSION.SDK_INT >= 29 &&
            checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
        ) {
            try {
                playbackPermission.launch(Manifest.permission.RECORD_AUDIO)
            } catch (_: RuntimeException) {
                complete(null)
            }
        } else askAndroid()
    }

    private fun askAndroid() {
        if (!waiting || delivered || isFinishing || RecordingControl.state.value.phase != "consent") return
        try {
            if (onSessionDisplay()) return complete(null)
            val manager = getSystemService(MediaProjectionManager::class.java) ?: return complete(null)
            projection.launch(manager.createScreenCaptureIntent())
        } catch (_: RuntimeException) {
            complete(null)
        }
    }

    private fun complete(data: Intent?) {
        if (delivered) return
        delivered = true
        if (RecordingControl.state.value.phase == "consent") {
            val grant = data?.takeUnless { onSessionDisplay() }
            RecordingControl.consent(this, if (grant == null) RESULT_CANCELED else RESULT_OK, grant)
        }
        finish()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("promptPending", waiting)
        super.onSaveInstanceState(outState)
    }

    // Pause the shared phone session just as the Wobot dashboard does.
    // Android may cover this activity completely with its own chooser.
    override fun onStart() {
        super.onStart()
        if (!paused && !isFinishing) {
            paused = true
            app.visibleDashboards++
            app.backgroundSince.value = null
        }
    }

    private fun releasePause() {
        if (!paused) return
        paused = false
        app.visibleDashboards--
        if (app.visibleDashboards == 0) app.backgroundSince.value = SystemClock.uptimeMillis()
    }

    override fun onStop() {
        if (!waiting || delivered) releasePause()
        super.onStop()
    }

    override fun onDestroy() {
        releasePause()
        if (isFinishing && !delivered && !isChangingConfigurations) complete(null)
        super.onDestroy()
    }
}
