package io.github.colonelpanic8.freefall.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.colonelpanic8.freefall.FreefallApplication
import io.github.colonelpanic8.freefall.skydive.FreefallTts
import io.github.colonelpanic8.freefall.speech.WobotVoice
import java.util.Locale

@Composable
internal fun VoicePicker() {
    val app = LocalContext.current.applicationContext as FreefallApplication
    val session by app.controller.sessionState.collectAsStateWithLifecycle()
    // A live mic must never pick up an audition. Leaving this block disposes the preview.
    if (session.active) return
    var open by remember { mutableStateOf(false) }
    OutlinedButton(onClick = { open = true }) { Text("Choose voice") }
    if (!open) return

    var speaking by remember { mutableStateOf(false) }
    var voices by remember { mutableStateOf<WobotVoice?>(null) }
    var loading by remember { mutableStateOf(true) }
    var selection by remember { mutableStateOf<String?>(null) }
    val preview = remember { FreefallTts(app, { speaking = it }) }
    DisposableEffect(preview) {
        preview.prepare { result ->
            voices = result
            selection = result?.choice
            loading = false
        }
        onDispose { preview.close() }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { preview.stop(); open = false }
    val options = voices?.options.orEmpty()
    val dismiss = { preview.stop(); open = false }
    val choose = { name: String? ->
        preview.stop()
        voices?.choice = name
        selection = name
    }
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text("Wobot’s voice") },
        text = {
            when {
                loading -> Text("Checking installed voices…")
                voices == null -> Text("Speech is unavailable. Check Android’s text-to-speech settings.")
                options.isEmpty() -> Text("No matching voices installed. Wobot will use Android’s default.")
                else -> LazyColumn(Modifier.heightIn(max = 340.dp).selectableGroup()) {
                    item { VoiceRow("Automatic · Voice 1", selection == null) { choose(null) } }
                    itemsIndexed(options) { index, option ->
                        VoiceRow("Voice ${index + 1} · ${option.locale.displayName}", selection == option.name) {
                            choose(option.name)
                        }
                    }
                }
            }
        },
        dismissButton = {
            if (options.isNotEmpty()) {
                TextButton(onClick = {
                    val voice = options.firstOrNull { it.name == selection } ?: options.first()
                    if (speaking || app.isSessionActive()) preview.stop() else preview.speak(sample(voice.locale))
                }) { Text(if (speaking) "Stop" else "Listen") }
            }
        },
        confirmButton = { TextButton(onClick = dismiss) { Text("Done") } },
    )
}

@Composable
private fun VoiceRow(label: String, selected: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp)
            .selectable(selected, role = Role.RadioButton, onClick = onClick),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(selected, onClick = null)
        Spacer(Modifier.width(12.dp))
        Text(label)
    }
}

private fun sample(locale: Locale): String = when (locale.language) {
    "en" -> "Hey, I’m Wobot. How does this sound?"
    "es" -> "Hola, soy Wobot. ¿Qué te parece esta voz?"
    "zh" -> "你好，我是 Wobot。你喜欢这个声音吗？"
    "fr" -> "Bonjour, c’est Wobot. Cette voix te plaît ?"
    "de" -> "Hallo, ich bin Wobot. Wie klingt diese Stimme?"
    else -> locale.getDisplayName(locale)
}
