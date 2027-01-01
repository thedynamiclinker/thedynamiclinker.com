package io.github.colonelpanic8.freefall.recording

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle

@Composable
internal fun RecordingButton() {
    val context = LocalActivity.current ?: LocalContext.current
    val state by RecordingControl.state.collectAsStateWithLifecycle()
    val recording = state.phase == "recording"
    val label = when (state.phase) {
        "recording" -> "Stop recording"
        "starting" -> "Starting recording"
        "saving" -> "Saving video"
        "consent" -> "Review screen recording"
        else -> "Record screen"
    }
    IconButton(
        onClick = { RecordingControl.request(context, !recording) },
        enabled = state.phase == "idle" || state.phase == "consent" || recording,
        modifier = Modifier.size(48.dp).semantics { contentDescription = label },
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(12.dp).background(MaterialTheme.colorScheme.error, if (recording) RectangleShape else CircleShape))
            Text(if (recording) "Stop" else "REC", style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
internal fun RecordingStatus(grug: Boolean) {
    val context = LocalContext.current
    val state by RecordingControl.state.collectAsStateWithLifecycle()
    val clip = state.clip?.takeIf { state.phase == "idle" }
    val title = when (state.phase) {
        "consent" -> "Tap REC to review screen recording."
        "starting" -> "Starting recording…"
        "recording" -> if (grug) "Wobot filming. Say “Stop recording” or tap Stop." else "Recording screen · Say “Stop recording” or tap Stop to save."
        "saving" -> "Saving recording…"
        else -> ""
    }
    if (title.isEmpty() && state.message.isBlank() && clip == null) return
    Column(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }) {
        if (title.isNotEmpty()) {
            Text(title, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
        }
        if (state.message.isNotBlank() && state.message != title) {
            Text(state.message, style = MaterialTheme.typography.bodyMedium)
        }
        if (clip != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TextButton(onClick = { openClip(context, clip, share = false) }) { Text("Play video") }
                TextButton(onClick = { openClip(context, clip, share = true) }) { Text("Share video") }
            }
        }
    }
}

private fun openClip(context: Context, clip: Uri, share: Boolean) {
    if (clip.scheme != "content") return
    val target = if (share) {
        Intent(Intent.ACTION_SEND).setType("video/mp4").putExtra(Intent.EXTRA_STREAM, clip)
    } else {
        Intent(Intent.ACTION_VIEW).setDataAndType(clip, "video/mp4")
    }
    target.clipData = ClipData.newRawUri("Wobot recording", clip)
    target.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    try {
        context.startActivity(Intent.createChooser(target, if (share) "Share video" else "Play video"))
    } catch (_: RuntimeException) {
        Toast.makeText(context, "Couldn’t open that video.", Toast.LENGTH_SHORT).show()
    }
}
