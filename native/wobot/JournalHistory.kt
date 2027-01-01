package io.github.colonelpanic8.freefall.ui

import android.content.ClipData
import android.content.Context
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.colonelpanic8.freefall.FreefallApplication
import io.github.colonelpanic8.freefall.data.AppLog
import io.github.colonelpanic8.freefall.data.WobotJournal
import io.github.colonelpanic8.freefall.skydive.SessionPhase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

@Composable
internal fun JournalHistory() {
    val context = LocalContext.current
    val app = context.applicationContext as FreefallApplication
    val session by app.controller.sessionState.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var snippets by remember { mutableStateOf(WobotJournal.requestTextEnabled()) }
    var confirmClear by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    var preview by remember { mutableStateOf<List<String>>(emptyList()) }
    var revision by remember { mutableStateOf(0) }

    LaunchedEffect(revision) {
        try {
            preview = withContext(Dispatchers.IO) {
                WobotJournal.recent().lineSequence().filter { it.isNotBlank() }.toList().asReversed()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            status = "Couldn’t read saved logs."
        }
    }

    fun runAction(progress: String, failure: String, action: suspend () -> Unit) {
        if (busy) return
        busy = true
        status = progress
        scope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                status = failure
            } finally {
                busy = false
            }
        }
    }

    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        if (uri != null && uri.scheme == "content") {
            runAction("Saving…", "Couldn’t save. Check free space or try another folder.") {
                withContext(Dispatchers.IO) {
                    checkNotNull(app.contentResolver.openOutputStream(uri)).buffered().use { WobotJournal.export(it) }
                }
                status = "Saved the full log."
            }
        }
    }

    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text("Clear all logs?") },
            text = { Text("This deletes Wobot’s live and saved logs on this device. Copies you saved or sent stay where they are.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmClear = false
                    runAction("Clearing…", "Couldn’t clear all logs.") {
                        withContext(Dispatchers.IO) { WobotJournal.clear() }
                        AppLog.clear()
                        preview = emptyList()
                        revision++
                        status = "Logs cleared."
                    }
                }) { Text("Clear all") }
            },
            dismissButton = { TextButton(onClick = { confirmClear = false }) { Text("Cancel") } },
        )
    }

    // Opening the chooser would resume screen control outside the dashboard.
    val controlling = session.active && session.phase != SessionPhase.HANDOFF
    val canExport = !controlling && !busy
    LazyColumn(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Text(
                "Wobot keeps up to 64 MB on this device. Exports include all saved sessions and may contain private details.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Button(enabled = canExport, onClick = {
                    runAction("Preparing log…", "Couldn’t share. Try Save instead.") {
                        val send = withContext(Dispatchers.IO) { shareHistory(app) }
                        if (app.controller.sessionState.value.let { it.active && it.phase != SessionPhase.HANDOFF }) {
                            status = "End the session to share."
                        } else {
                            context.startActivity(Intent.createChooser(send, "Share Wobot log"))
                            status = ""
                        }
                    }
                }) { Text("Share all") }
                TextButton(enabled = canExport, onClick = {
                    try {
                        save.launch("Wobot-log.txt")
                    } catch (_: RuntimeException) {
                        status = "Couldn’t open the file picker. Try Share all."
                    }
                }) { Text("Save") }
                TextButton(enabled = !busy, onClick = { confirmClear = true }) { Text("Clear") }
            }
        }
        if (controlling) item { Text("End the session to share or save the log.") }
        if (status.isNotEmpty()) item { Text(status, style = MaterialTheme.typography.bodyMedium) }
        item {
            SettingSwitchRow(
                title = "Save request snippets",
                subtitle = "Includes short excerpts and approximate voice transcripts when available. Clear the log to remove older snippets.",
                checked = snippets,
                onCheckedChange = {
                    WobotJournal.setRequestTextEnabled(it)
                    snippets = WobotJournal.requestTextEnabled()
                },
            )
        }
        item {
            Text("Recent entries · newest first", style = MaterialTheme.typography.titleMedium)
        }
        items(preview) { line ->
            SelectionContainer { Text(line, style = ActionLogTextStyle) }
        }
    }
}

// Never put the full journal in an Intent or map it into memory. Keep small
// exports directly readable in mail and compress longer histories on disk.
private fun shareHistory(app: Context): Intent {
    val dir = File(app.cacheDir, "wobot-shares")
    check(dir.isDirectory || dir.mkdirs())
    dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(1)?.forEach { it.delete() }
    val text = File.createTempFile("Wobot-log-", ".txt", dir)
    var file = text
    try {
        text.outputStream().buffered().use { WobotJournal.export(it) }
        if (text.length() > 15L * 1024 * 1024) {
            file = File.createTempFile("Wobot-log-", ".zip", dir)
            ZipOutputStream(file.outputStream().buffered()).use { zip ->
                zip.putNextEntry(ZipEntry("Wobot-log.txt"))
                text.inputStream().use { it.copyTo(zip) }
                zip.closeEntry()
            }
            text.delete()
        }
        val uri = FileProvider.getUriForFile(app, app.packageName + ".recordings", file)
        return Intent(Intent.ACTION_SEND).apply {
            type = if (file == text) "text/plain" else "application/zip"
            putExtra(Intent.EXTRA_SUBJECT, "Wobot log")
            putExtra(Intent.EXTRA_STREAM, uri)
            clipData = ClipData.newRawUri("Wobot log", uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    } catch (e: Exception) {
        file.delete()
        text.delete()
        throw e
    }
}
