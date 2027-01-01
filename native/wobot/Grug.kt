package io.github.colonelpanic8.freefall.ui

import io.github.colonelpanic8.freefall.FreefallApplication
import io.github.colonelpanic8.freefall.LocalGamePhone
import io.github.colonelpanic8.freefall.control.ShizukuControlHost
import kotlinx.coroutines.launch
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.colonelpanic8.freefall.control.ScreenControlStatus

/** A link can propose text, but never opens the mic, grants access or starts a session. */
internal fun Intent.wobotDraft(): String? {
    val uri = data ?: return null
    if (action != Intent.ACTION_VIEW || uri.scheme != "wobot" || uri.host != "open") return null
    return uri.getQueryParameter("prompt")?.take(2000)?.trim()?.takeIf { it.isNotEmpty() }
}

@Composable
internal fun WobotOptions(grug: Boolean, change: (Boolean) -> Unit, open: () -> Unit) {
    var details by remember { mutableStateOf(false) }
    val context = LocalContext.current
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween) {
        Row(Modifier.clickable { change(!grug) }.heightIn(min = 48.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = grug, onCheckedChange = change)
            Text("Grug", fontWeight = FontWeight.Bold)
        }
        TextButton(onClick = { details = true }) { Text(if (grug) "No Wi-Fi?" else "Offline help") }
        TextButton(onClick = open) { Text(if (grug) "Tools" else "Manager") }
    }
    if (details) {
        var licenses by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { details = false },
            title = { Text(if (licenses) "Open source" else if (grug) "Grug leave cave" else "Away from Wi-Fi") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (licenses) {
                        for (file in context.assets.list("licenses").orEmpty()) {
                            Text(file, fontWeight = FontWeight.Bold)
                            Text(remember(file) { context.assets.open("licenses/" + file).bufferedReader().use { it.readText() } })
                        }
                    } else {
                        Text(if (grug) "Start tools. Leave Wi-Fi. Tap Test hands. See “Hands work here”? All good. ChatGPT still need internet. Mobile data good."
                            else "Wireless pairing requires Wi-Fi. Once started, the service uses Android Binder. Skydive can use mobile data.")
                        Text(if (grug) "Phone kill tools? Try USB debugging with trusted computer, or use root if phone already rooted. After reboot, start again."
                            else "Some phones stop the service on disconnect. Use the manager’s USB start command on a trusted computer, or root on a rooted device. Start again after reboot.")
                        TextButton(onClick = {
                            try {
                                context.startActivity(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS))
                            } catch (error: RuntimeException) {
                                io.github.colonelpanic8.freefall.data.AppLog.w("Permission", "Developer settings unavailable", error)
                                android.widget.Toast.makeText(context, "Open Android Settings → System → Developer options.", android.widget.Toast.LENGTH_LONG).show()
                            }
                        }) {
                            Text("Developer options")
                        }
                        TextButton(onClick = { licenses = true }) { Text("Freefall & Shizuku licenses") }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { if (licenses) licenses = false else details = false }) { Text("Back") } },
        )
    }
}

@Composable
internal fun GrugHome(
    control: ScreenControlStatus, signedIn: Boolean, tvName: String?, overlay: Boolean,
    mic: Boolean, changeMic: (Boolean) -> Unit, open: () -> Unit,
    ask: () -> Unit, settings: () -> Unit, lastReply: String?,
) {
    val context = LocalContext.current
    val usable = tvName != null || control.ready
    Surface(color = MaterialTheme.colorScheme.surfaceContainer, shape = MaterialTheme.shapes.large) {
        Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(when {
                !usable -> "Give Wobot hands"
                !signedIn -> "Give Wobot brain"
                tvName != null -> "Wobot see " + tvName
                else -> "What need doing?"
            }, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            if (LocalGamePhone.current != null && tvName == null) {
                Text(if (!usable) "Thumbs equipped  0 / 2" else "Thumbs equipped  2 / 2",
                    style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            }
            if (!usable) {
                if (Build.VERSION.SDK_INT >= 30) {
                    Text("First time? Join Wi-Fi. Tap Tools, then Pair. Turn on Wireless debugging. Tap those words to get six numbers. Type them in Wobot notification. Tap Start.")
                    Button(onClick = { if (rikka.shizuku.Shizuku.pingBinder()) ask() else open() },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) {
                        Text(if (rikka.shizuku.Shizuku.pingBinder()) "Connect tools" else "Start tools")
                    }
                } else {
                    Text("Use Portal on this phone for screen control.")
                    Button(onClick = settings) { Text("Set up Portal") }
                }
            } else {
                Text(if (tvName != null) "●  TV selected" else if (control.shizukuReady) "●  Tools ready" else "●  " + (control.activeRoute?.label ?: "Connected"),
                    color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                if (control.shizukuReady && tvName == null) {
                    val scope = rememberCoroutineScope()
                    var checking by remember { mutableStateOf(false) }
                    var result by remember { mutableStateOf("") }
                    OutlinedButton(enabled = !checking, onClick = {
                        checking = true
                        result = ""
                        scope.launch {
                            try {
                                val host = (context.applicationContext as FreefallApplication).shizukuHost
                                val status = host?.requestAccess()
                                result = if (status == ShizukuControlHost.ALLOWED) "Hands work here" else status ?: "Tools off"
                            } finally { checking = false }
                        }
                    }) { Text(if (checking) "Checking…" else "Test hands") }
                    if (result.isNotEmpty()) Text(result)
                }
                if (signedIn) {
                    Text("Start or send words to share screen with OpenAI. Mic on? Audio goes too. Wobot can tap and type. End stops sharing.")
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(if (mic) "Mic on when start" else "Type only")
                        Switch(checked = mic, onCheckedChange = changeMic)
                    }
                    if (tvName == null && !overlay && Build.VERSION.SDK_INT >= 26) {
                        OutlinedButton(onClick = { context.openOverlayPermissionSettings() }) { Text("Let Wobot draw on screen") }
                    }
                    lastReply?.takeIf { it.isNotBlank() }?.let { Text(it) }
                }
            }
            TextButton(onClick = settings) { Text("More tools · TV, voice, Portal") }
        }
    }
}


@Composable
internal fun wobotLabel(normal: String, simple: String): String {
    val prefs = LocalContext.current.getSharedPreferences("wobot", 0)
    return if (LocalGamePhone.current?.grug?.value ?: prefs.getBoolean("grug", true)) simple else normal
}
