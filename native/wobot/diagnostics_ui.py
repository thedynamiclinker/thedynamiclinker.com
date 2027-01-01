"""Keep the live log and expose the on-device history from the same page."""
from pathlib import Path
import shutil

from voice import edit


def install_diagnostics_ui(main):
    ui = main / 'java/io/github/colonelpanic8/freefall/ui'
    shutil.copy(Path(__file__).parent / 'JournalHistory.kt', ui)
    # Only exported snapshots live here. Never expose the journal itself.
    edit(main / 'res/xml/wobot_recordings.xml', '</paths>',
         '    <cache-path name="logs" path="wobot-shares/" />\n</paths>')
    edit(ui / 'LogPage.kt', '''        Text(
            "Newest first. Kept until Wobot closes. Typed text, replies and notifications are left out.",''',
         '''        var tab by rememberSaveable { mutableStateOf("history") }
        SegmentedRow(
            options = listOf("history" to "History", "live" to "Live"),
            selected = tab,
            onSelect = { tab = it },
        )
        if (tab == "history") {
            JournalHistory()
            return@Column
        }
        Text(
            "Latest events since launch. Choose History for saved sessions and request snippets.",''')
    edit(ui / 'LogPage.kt', 'onClick = AppLog::clear) { Text("Clear") }',
         'onClick = AppLog::clear) { Text("Clear live") }')
    edit(ui / 'SettingsSheet.kt',
         'wobotLabel("Connection steps, actions and problems", "What happened? What broke?")',
         'wobotLabel("Review or share saved sessions and requests", "See what happened. Share log.")')
