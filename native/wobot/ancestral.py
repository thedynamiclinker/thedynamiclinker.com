"""Add an in-task entry to the existing Android UI. No second controller or RPC."""
from pathlib import Path
import shutil

from voice import edit

HERE = Path(__file__).resolve().parent


def install_ancestral(main):
    src = main / 'java/io/github/colonelpanic8/freefall'
    shutil.copy(HERE / 'AncestralActivity.kt', src / 'AncestralActivity.kt')
    (main / 'res/font').mkdir(exist_ok=True)
    shutil.copy(HERE / 'Jersey10-Regular.ttf', main / 'res/font/jersey10.ttf')
    shutil.copy(HERE / 'OFL.txt', main / 'assets/licenses/Jersey10.txt')
    edit(main / 'AndroidManifest.xml', '            android:name=".MainActivity"', '''            android:name=".AncestralActivity"
            android:exported="true"
            android:taskAffinity=""
            android:windowSoftInputMode="adjustResize" />

        <activity
            android:name=".MainActivity"''')

    activity = src / 'MainActivity.kt'
    edit(activity, 'class MainActivity : ComponentActivity()', 'open class MainActivity : ComponentActivity()')
    edit(activity, '        super.onCreate(savedInstanceState)', '''        super.onCreate(savedInstanceState)
        if (this is AncestralActivity && !intent.isAncestralEntry()) {
            finish()
            return
        }''')
    edit(activity, '        super.onNewIntent(intent)\n        handleIntent(intent)',
         '''        super.onNewIntent(intent)
        if (this !is AncestralActivity) handleIntent(intent)''')
    edit(activity, '        intent.wobotDraft()?.let', '''        if (this is AncestralActivity) {
            // Consume only presentation hints and a draft. Never dispatch extras.
            proposedDraft = intent.wobotDraft()
            settingsOpen = proposedDraft == null && intent.data?.getQueryParameter("panel") == "settings"
            return
        }
        intent.wobotDraft()?.let''')
    edit(activity, '    private fun returnToSharedApp() {', '''    private fun returnToSharedApp() {
        // The caller is directly underneath us. Do not background its entire task.
        if (this is AncestralActivity) {
            if (!isDestroyed && !isFinishing) finish()
            return
        }''')
    # During task changes the previous dashboard can stop after the new one
    # starts. Do not unpause screen sharing until both have actually left.
    edit(src / 'FreefallApplication.kt', '    val backgroundSince = MutableStateFlow<Long?>(0L)',
         '''    val backgroundSince = MutableStateFlow<Long?>(0L)
    var visibleDashboards = 0''')
    edit(activity, '        freefall.backgroundSince.value = null', '''        freefall.visibleDashboards++
        freefall.backgroundSince.value = null''')
    edit(activity, '        if (!dictating) freefall.backgroundSince.value =', '''        freefall.visibleDashboards--
        if (!dictating && freefall.visibleDashboards == 0) freefall.backgroundSince.value =''')
    edit(activity, '        freefall.shizukuHost?.onHostResumed()', '''        freefall.shizukuHost?.attach(this)
        freefall.shizukuHost?.onHostResumed()''')
    edit(activity, 'import io.github.colonelpanic8.freefall.ui.FreefallTheme\n', '')
    edit(activity, '            FreefallTheme(mode = settings.themeMode)', '            WobotTheme(mode = settings.themeMode)')

    app = src / 'ui/FreefallApp.kt'
    edit(app, 'import android.content.ClipData', '''import io.github.colonelpanic8.freefall.LocalGamePhone
import io.github.colonelpanic8.freefall.GameWordmark
import android.content.ClipData''')
    edit(app, '    var grug by remember { mutableStateOf(prefs.getBoolean("grug", true)) }',
         '''    val grugState: androidx.compose.runtime.MutableState<Boolean> =
        LocalGamePhone.current?.grug ?: remember { mutableStateOf(prefs.getBoolean("grug", true)) }
    var grug by grugState''')
    edit(app, '        FreefallWordmark()', '''        val game = LocalGamePhone.current
        if (game == null) FreefallWordmark() else GameWordmark(game, session.speaking, Modifier.weight(1f))''')
