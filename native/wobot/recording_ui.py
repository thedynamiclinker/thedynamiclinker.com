"""Expose the same recording session in Wobot and its in-game dashboard."""
from pathlib import Path
import shutil

from voice import edit

HERE = Path(__file__).resolve().parent


def install_recording_ui(main):
    src = main / 'java/io/github/colonelpanic8/freefall'
    dest = src / 'recording'
    dest.mkdir(exist_ok=True)
    for filename in ('RecordingUi.kt', 'RecordingConsentActivity.kt'):
        shutil.copy(HERE / 'recording' / filename, dest / filename)

    ui = src / 'ui/FreefallApp.kt'
    edit(ui, 'import android.content.ClipData', '''import io.github.colonelpanic8.freefall.recording.RecordingButton
import io.github.colonelpanic8.freefall.recording.RecordingStatus
import android.content.ClipData''')
    # Keep the control next to Settings, including in active sessions. The
    # status, saved clip and errors stay in the scrollable dashboard.
    edit(ui, '                    session.errorBanner?.let { error ->', '''                    RecordingStatus(grug)
                    session.errorBanner?.let { error ->''')
    edit(ui, 'if (game == null) FreefallWordmark() else GameWordmark(',
         'if (game == null) FreefallWordmark(Modifier.weight(1f)) else GameWordmark(')
    edit(ui, '''            IconButton(
                onClick = onOpenSettings,''', '''            RecordingButton()
            IconButton(
                onClick = onOpenSettings,''')

    # The consent activity holds the same dashboard pause during Android's
    # permission sheets. Recheck it when issuing or retrying a pending action.
    session = src / 'skydive/AndroidSkydiveSession.kt'
    edit(session, 'if (!current() || connecting || screenSize() != frameScreen)',
         'if (pausedByUser || !current() || connecting || screenSize() != frameScreen)')
    edit(session, '''                    val canStillDispatch = {
                        !stopped &&''', '''                    val canStillDispatch = {
                        !pausedByUser && !stopped &&''')
