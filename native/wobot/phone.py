"""Apply Wobot's source fork to a clean checkout of the pinned Freefall revision."""
import json, re, shutil, sys
from voice import install_voice
from interruptions import install_interruptions
from pathlib import Path
from xml.etree import ElementTree as ET

here = Path(__file__).resolve().parent
root = Path(sys.argv[1]).resolve()
android = root / 'android'
main = android / 'app/src/main'
src = main / 'java/io/github/colonelpanic8/freefall'

def edit(path, old, new, count=1):
    s = path.read_text()
    assert s.count(old) == count, (str(path), old)
    path.write_text(s.replace(old, new))

def replace_range(path, start, end, replacement):
    s = path.read_text()
    a = s.index(start)
    b = s.index(end, a + len(start))
    path.write_text(s[:a] + replacement + s[b:])

settings = android / 'settings.gradle.kts'
edit(settings, 'rootProject.name = "Freefall"', 'rootProject.name = "Wobot"')
edit(settings, 'repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)\n    repositories {', '''repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        maven("https://jitpack.io") { content { includeGroup("com.github.topjohnwu.libsu") } }''')
for module in ('app', 'wear'):
    gradle = android / module / 'build.gradle.kts'
    edit(gradle, 'applicationId = "io.github.colonelpanic8.freefall"', 'applicationId = "org.ld0.wobot"')
    edit(gradle, 'applicationIdSuffix = ".debug"', '// Wobot service resolves its manager by package name')
    edit(gradle, '?: 3001', '?: 4')
    edit(gradle, '?: "0.28.0-dev"', '?: "0.2.0"')
    # Keep code identifiers, protocol strings, action IDs and class references intact.
    for path in (android/module/'src').rglob('*.kt'):
        s = path.read_text()
        new = re.sub(r'\bFreefall\b', 'Wobot', s)
        if new != s: path.write_text(new)
    res = android/module/'src/main/res'
    for path in res.glob('values*/strings.xml'):
        path.write_text(path.read_text().replace('Freefall','Wobot'))
    icon = res/'drawable/ic_launcher_foreground.xml'
    icon.write_text('''<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="#AAD58A" android:pathData="M28,40 Q28,34 34,34 H74 Q80,34 80,40 V67 Q80,73 74,73 H34 Q28,73 28,67 Z M52,29 H56 V36 H52 Z M20,47 H25 V61 H20 Z M83,47 H88 V61 H83 Z"/>
    <path android:fillColor="#263535" android:pathData="M34,45 Q34,41 39,41 H69 Q74,41 74,45 V59 Q74,63 69,63 H39 Q34,63 34,59 Z"/>
    <path android:fillColor="#FFE6B4" android:pathData="M43,48 H48 V56 H43 Z M60,48 H65 V56 H60 Z"/>
    <path android:fillColor="#FF9D70" android:pathData="M50,24 H58 V31 H50 Z M47,66 H61 V69 H47 Z"/>
</vector>''')
    bg = res/'drawable/ic_launcher_background.xml'
    bg.write_text(re.sub(r'#[0-9a-fA-F]{6,8}', '#1A2929', bg.read_text()))
    licenses = android/module/'src/main/assets/licenses'
    licenses.mkdir(parents=True, exist_ok=True)
    shutil.copy(root/'LICENSE', licenses/'Freefall.txt')
    for name, folder in [('Shizuku','Shizuku'),('Shizuku-API','Shizuku/api')]:
        shutil.copy(root.parent/folder/'LICENSE', licenses/(name+'.txt'))
    (licenses/'Wobot.txt').write_text('Wobot 0.2.0 · LD, 2026\nModified Freefall, Shizuku and Shizuku-API. Combined phone service, consent, launch, voice and interface changes.\nhttps://github.com/thedynamiclinker/thedynamiclinker.com/tree/master/native/wobot')
gradle = android/'app/build.gradle.kts'
edit(gradle, '    implementation(libs.shizuku.api)\n    implementation(libs.shizuku.provider)', '')
edit(gradle, '    packaging {', '''    packaging {
        jniLibs.useLegacyPackaging = true
        resources.excludes += setOf("META-INF/versions/*/OSGI-INF/MANIFEST.MF", "META-INF/NOTICE*", "META-INF/LICENSE*", "META-INF/*.kotlin_module")''')
edit(gradle, '    lint {', '''    lint {
        checkReleaseBuilds = false''')
with gradle.open('a') as out:
    out.write('\napply(from = file(System.getenv("WOBOT_DIR") + "/wobot.gradle"))\n')
manifest = main/'AndroidManifest.xml'
replace_range(manifest, '        <provider', '        <activity', '')
edit(manifest,'        <package android:name="moe.shizuku.privileged.api" />','')
edit(manifest,'        android:allowBackup="true"', '''        android:allowBackup="false"
        tools:replace="android:name,android:icon,android:label,android:theme,android:allowBackup,android:dataExtractionRules,android:fullBackupContent"''')
edit(manifest, '                <category android:name="android.intent.category.LAUNCHER" />', '''                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="wobot" android:host="open" />''')
ET.parse(manifest)
edit(src/'FreefallApplication.kt','    Application(),','    moe.shizuku.manager.ShizukuApplication(),')
bridge = src/'control/ShizukuControlHost.kt'
replace_range(bridge, '    override fun isInstalled(): Boolean =', '        return runCatching {', '''    override fun isInstalled(): Boolean = true

    override fun openApp(): Boolean {
        val intent = Intent(applicationContext, moe.shizuku.manager.MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
''')
edit(bridge,'const val SHIZUKU_PACKAGE = "moe.shizuku.privileged.api"','const val SHIZUKU_PACKAGE = "org.ld0.wobot"')
for suffix in ['', '.debug']:
    edit(src/'control/ShizukuVirtualDisplay.kt', '= "io.github.colonelpanic8.freefall'+suffix+'"', '= "org.ld0.wobot'+suffix+'"')
palette = src/'skydive/overlay/OverlayPalette.kt'
replace_range(palette,'        const val MARK_PATH_DATA =','\n    }', '''        const val MARK_PATH_DATA = "M14,27 H58 V10 H70 V27 H114 V106 H14 Z M32,49 H49 V74 H32 Z M79,49 H96 V74 H79 Z M0,47 H9 V82 H0 Z M119,47 H128 V82 H119 Z"''')
shutil.copy(here/'Grug.kt',src/'ui/Grug.kt')
activity = src/'MainActivity.kt'
edit(activity, 'import android.Manifest', 'import android.Manifest\nimport io.github.colonelpanic8.freefall.ui.wobotDraft')
edit(activity, '    private var settingsOpen', '''    private var proposedDraft by mutableStateOf<String?>(null)
    private var settingsOpen''')
edit(activity,'        handleIntent(intent)\n        requestNotificationPermissionIfNeeded()', '''        if (savedInstanceState == null) handleIntent(intent)''')
edit(activity,'        if (intent == null) return','''        if (intent == null) return
        intent.wobotDraft()?.let { proposedDraft = it; settingsOpen = false }''')
edit(activity,'                FreefallApp(','''                FreefallApp(
                    proposedDraft = proposedDraft,
                    clearDraft = { proposedDraft = null },''')
edit(activity,'                    onOpenShizuku = controller::openShizukuApp,','''                    onOpenShizuku = { startActivity(Intent(this, moe.shizuku.manager.MainActivity::class.java)) },''')
app = src/'ui/FreefallApp.kt'
edit(app,'internal fun FreefallApp(','''internal fun FreefallApp(
    proposedDraft: String?,
    clearDraft: () -> Unit,''')
edit(app,'    val signedIn = account != null','''    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("wobot", 0) }
    var grug by remember { mutableStateOf(prefs.getBoolean("grug", true)) }
    if (proposedDraft != null) {
        androidx.compose.material3.AlertDialog(onDismissRequest = clearDraft,
            title = { Text(if (grug) "Use these words?" else "Replace your draft?") },
            text = { Text(proposedDraft, modifier = Modifier.verticalScroll(rememberScrollState())) },
            confirmButton = { TextButton(onClick = { draft = proposedDraft; clearDraft() }) { Text("Use draft") } },
            dismissButton = { TextButton(onClick = clearDraft) { Text("Cancel") } })
    }
    val signedIn = account != null''')
edit(app,'                    session.errorBanner?.let { error ->','''                    if (!session.active) {
                        WobotOptions(grug, { grug = it; prefs.edit().putBoolean("grug", it).apply() }, onOpenShizuku)
                    }
                    session.errorBanner?.let { error ->''')
edit(app,'                        ReadyAndSetupContent(','''                        if (grug) {
                            if (tvs.isNotEmpty() || tvSetup != TvSetupState.Idle) {
                                TargetPicker(tvs = tvs, tv = tv, setup = tvSetup, actions = tvActions)
                            }
                            GrugHome(screenControl, signedIn, tv?.name, canDrawOverlay, settings.liveMic, onLiveMicChange,
                                onOpenShizuku, onRequestShizuku, onOpenSettings, session.latestReply)
                            if (!ready && draft.isNotBlank()) {
                                Text("Draft here. Finish setup to send.")
                                Text(draft, maxLines = 3, overflow = TextOverflow.Ellipsis)
                                TextButton(onClick = { draft = "" }) { Text("Clear draft") }
                            }
                            if (!signedIn && (screenControl.ready || tv != null || signInState != SignInState.Idle)) {
                                SignInCard(signInState, onStartSignIn, onCancelSignIn)
                            }
                        } else ReadyAndSetupContent(''')
edit(app,'text = if (tv == null && virtualDisplaySupported) "Share screen" else "Start listening",','text = if (grug) "Start" else if (tv == null && virtualDisplaySupported) "Share screen" else "Start listening",')
edit(app,'text = if (screenControl.shizukuReady) "Voice assistant" else "Set up Shizuku",','text = if (screenControl.shizukuReady) (if (grug) "Talk" else "Voice assistant") else "Start tools",')
edit(app,'placeholder = if (session.active) "Ask a follow-up…" else "Type a request…",','placeholder = if (grug) "Tell Wobot…" else if (session.active) "Ask a follow-up…" else "Type a request…",')
for path in (app,src/'ui/SettingsSheet.kt'):
    path.write_text(path.read_text().replace('Open Shizuku','Open tools').replace('Start Shizuku and allow Wobot to connect.', 'Open Tools and start the built-in service.'))

# Only UI labels are simplified. Keep the exact Android settings names, model
# responses, external app names, secrets, protocol strings and log records intact.

labels = json.loads((here/'labels.json').read_text())
matched = set()
for path in (app, src/'ui/SettingsSheet.kt', src/'ui/TvControls.kt'):
    original = path.read_text()
    def label(match):
        normal = match[1]
        if normal not in labels:
            return match[0]
        matched.add(normal)
        return 'wobotLabel(' + match[0] + ', ' + json.dumps(labels[normal], ensure_ascii=False) + ')'
    path.write_text(re.sub(r'"([^"\n]+)"', label, original))
assert not labels.keys() - matched, labels.keys() - matched

# Keep internal status constants consistent with their comparisons across the app.
edit(bridge, "Shizuku is not installed. Install and start Shizuku to let Wobot control the screen.", "Phone control missing. Update Wobot.")
edit(bridge, "Shizuku is not running. Start it in Shizuku, then return to Wobot.", "Hands off. Open Tools or Manager in Wobot and tap Start.")
edit(bridge, "Update Shizuku to version 11 or newer to let Wobot control the screen.", "Phone control needs an update. Update Wobot.")
edit(bridge, "Shizuku access was denied. Allow Wobot in Shizuku before trying again.", "Access denied. Open Wobot and tap Connect tools to try again.")
edit(bridge, "Open Wobot once to allow Shizuku access.", "Open Wobot to connect phone control.")
edit(bridge, "Shizuku did not start Wobot's helper in time. Restart Shizuku and try again.", "Hands took too long. Restart phone control in Wobot.")
edit(bridge, "Wobot's Shizuku helper stopped responding while capturing the screen. Restart Shizuku and try again.", "Screen stopped updating. Restart phone control in Wobot.")
edit(bridge, "Wobot's Shizuku helper stopped. Try again, or restart Shizuku if this repeats.", "Hands stopped. Try again. If needed, restart phone control in Wobot.")
edit(bridge, "Wobot's Shizuku helper stopped during input. Check the screen, then try again or restart Shizuku.", "Hands stopped during a tap. Check what happened before trying again.")
edit(bridge, "Wobot's Shizuku helper stopped responding during input. Check the screen, then try again or restart Shizuku.", "Tap took too long. Check what happened before trying again.")
edit(bridge, "Shizuku is running and Wobot is allowed.", "Phone control ready.")
edit(bridge, "Shizuku is running, but Wobot has not been allowed yet.", "Tools running. Tap Connect tools in Wobot.")

for path in (app,src/'ui/SettingsSheet.kt'):
    s = path.read_text()
    s = s.replace("Shizuku is not running", "Phone control is off")
    s = s.replace("Wobot uses Shizuku (recommended) or local Portal to stream your screen and perform taps.", "Use the built-in Shizuku service or a local Portal server to share your screen and perform taps.")
    path.write_text(s)

install_voice(android)
install_interruptions(android)
