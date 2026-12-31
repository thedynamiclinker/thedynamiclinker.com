#!/usr/bin/env python3
"""Turn a *fresh*, pinned Shizuku + Shizuku-API tree into Wobot libraries.

Build with ./gradlew :manager:exportWobot. Keep the native plugins, shell dex,
view binding, API and server in their original Android Gradle toolchain.
"""
import json
import re
import shutil
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(sys.argv[1]).resolve()
MAIN = ROOT / 'manager/src/main'
JAVA = MAIN / 'java/moe/shizuku/manager'
SERVER = ROOT / 'server/src/main/java/rikka/shizuku/server'
APP = 'org.ld0.wobot'
OLD = 'moe.shizuku.privileged.api'
PERM = 'moe.shizuku.manager.permission'
NOTICE = 'Modified by The Dynamic Linker for Wobot. See assets/licenses/Shizuku.txt.'


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    if NOTICE not in data:
        if path.suffix == '.xml':
            i = data.index('?>') + 2 if data.startswith('<?xml') else 0
            data = data[:i] + '\n<!-- ' + NOTICE + ' -->\n' + data[i:]
            ET.fromstring(data)
        else:
            data = '// ' + NOTICE + '\n' + data
    path.write_text(data)


def edit(path, *replacements):
    data = path.read_text()
    for old, new in replacements:
        if old not in data:
            raise ValueError(f'Unexpected source in {path}: {old!r}')
        data = data.replace(old, new)
    write(path, data)


def cut(data, start, end, replacement=''):
    a = data.index(start)
    b = data.index(end, a)
    return data[:a] + replacement + data[b:]


def build():
    # Avoid embedding git history or requiring a Git checkout in the build sandbox.
    root = ROOT / 'build.gradle'
    project = root.read_text().split('def gitCommitId =')[0]
    write(root, project + """
ext {
    versionCode = 1
    versionName = "${api_version_major}.6.0-wobot"
}
""")
    # AutoResConfig expects an application variant. Keep the locale chooser
    # by deriving the same tags from the translated resource directories.
    locales = {'en'}
    for directory in (MAIN / 'res').glob('values-*'):
        tag = directory.name[7:]
        if re.fullmatch(r'[a-z]{2,3}(-r[A-Z]{2})?', tag) or tag.startswith('b+'):
            locales.add(tag.removeprefix('b+').replace('+', '-').replace('-r', '-'))
    tags = json.dumps(['SYSTEM', *sorted(locales)])[1:-1]
    write(MAIN / 'java/rikka/shizuku/manager/ShizukuLocales.kt', f"""package rikka.shizuku.manager
object ShizukuLocales {{
    val LOCALES = arrayOf<CharSequence>({tags})
    val DISPLAY_LOCALES = LOCALES
}}
""")
    gradle = ROOT / 'manager/build.gradle'
    data = gradle.read_text()
    if f'applicationId "{OLD}"' not in data:
        raise ValueError('The manager transformation requires a fresh upstream checkout.')
    data = data[data.index('plugins {'):].replace('com.android.application', 'com.android.library')
    data = data.replace("    id('dev.rikka.tools.autoresconfig')\n", '')
    data = cut(data, '        applicationId ', '        externalNativeBuild', f"""        buildConfigField 'String', 'APPLICATION_ID', '"{APP}"'
""")
    data = cut(data, '    signingConfigs {', '    externalNativeBuild {')
    data = cut(data, '    packagingOptions {', '    lint {')
    data = cut(data, 'autoResConfig {', 'materialThemeBuilder {')
    data = cut(data, 'def collapseReleaseResourceNames', 'configurations.configureEach {', """
tasks.configureEach {
    if (name == 'preReleaseBuild' || name == 'mergeReleaseAssets') dependsOn(':shell:assembleRelease')
    if (name == 'preDebugBuild' || name == 'mergeDebugAssets') dependsOn(':shell:assembleDebug')
}
""")
    data = data.split("apply from: rootProject.file('signing.gradle')")[0]
    # Ensure transitive resources are not inlined into library bytecode.
    settings = ROOT / 'gradle.properties'
    settings.write_text('# ' + NOTICE + '\n' + settings.read_text().replace('android.nonFinalResIds=false', 'android.nonFinalResIds=true') + '\nandroid.sdk.channel=3\n')
    write(gradle, data + EXPORT)
    for path in (gradle, ROOT / 'api/rish/build.gradle'):
        edit(path, ('3.31.0+', '3.31.6'))


EXPORT = r'''
// Resolve external modules again in the host, so Kotlin and AndroidX versions
// can align with Compose. Ship internal projects as AARs, never raw classes.jar.
def modules = ['manager', 'server', 'starter', 'common', 'api', 'provider',
               'aidl', 'shared', 'server-shared', 'rish']
tasks.register('exportWobot') {
    dependsOn modules.collect { ":${it}:assembleRelease" }
    doLast {
        def target = rootProject.file('out/wobot')
        target.mkdirs()
        def deps = new TreeSet<String>()
        deps.add('androidx.databinding:viewbinding:8.10.1')
        modules.each { key ->
            def module = rootProject.project(":${key}")
            def archive = module.layout.buildDirectory.file("outputs/aar/${key}-release.aar").get().asFile
            if (!archive.isFile()) throw new GradleException("Missing ${archive}")
            project.copy { from archive; into target }
            ['api', 'implementation'].each { bucket ->
                module.configurations.getByName(bucket).allDependencies.withType(org.gradle.api.artifacts.ExternalModuleDependency).each { dep ->
                    if (dep.group && dep.version && dep.group != 'org.jetbrains.kotlin') {
                        deps.add("${dep.group}:${dep.name}:${dep.version}".toString())
                    }
                }
            }
        }
        def script = """def wobotRoot = project.file(project.findProperty('wobotDir') ?: System.getenv('WOBOT_DIR'))
configurations.configureEach {
    exclude group: 'androidx.appcompat', module: 'appcompat'
}
dependencies {
    add('implementation', fileTree(dir: wobotRoot, include: ['*.aar']))
"""
        deps.each { coord -> script += "    add('implementation', '${coord}')\n" }
        new File(target, 'wobot.gradle').text = script + "}\n"
        // The executable is named like a library so Android extracts it.
        // Some AGP versions omit CMake executable targets from a library AAR.
        new java.util.zip.ZipFile(new File(target, 'manager-release.aar')).withCloseable { zip ->
            if (!zip.getEntry('assets/rish_shizuku.dex')) throw new GradleException('Missing terminal dex')
            if (!zip.getEntry('jni/arm64-v8a/libadb.so')) throw new GradleException('Missing ADB pairing library')
            if (!zip.getEntry('jni/arm64-v8a/libshizuku.so')) {
                def executable = project.fileTree('build/intermediates/cxx') {
                    include '**/obj/*/libshizuku.so'
                    exclude '**/Debug/**'
                }.files
                if (!executable.any { it.parentFile.name == 'arm64-v8a' })
                    throw new GradleException('Cannot find native starter')
                executable.each { lib ->
                    project.copy {
                        from lib
                        into new File(target, "jniLibs/${lib.parentFile.name}")
                    }
                }
                new File(target, 'wobot.gradle') << "android.sourceSets.main.jniLibs.srcDir(new File(wobotRoot, 'jniLibs'))\n"
            }
        }
    }
}
'''


def manifest():
    # Keep authorization and provider permissions intact. The app module owns
    # the sole launcher, process, application class and backup policy.
    path = MAIN / 'AndroidManifest.xml'
    data = path.read_text()
    data = cut(data, '    <uses-permission\n        android:name="android.permission.WRITE_SECURE_SETTINGS"', '    <uses-feature')
    data = cut(data, '    <uses-permission\n        android:name="moe.shizuku.manager.permission.API_V23"', '        <activity\n            android:name=".management.', '''
    <application>
        <activity android:name=".MainActivity" android:exported="false" />
''')
    data = re.sub(r'<activity\s+[^>]+>', lambda m: m[0] if 'android:theme=' in m[0] else
                  m[0].replace('<activity', '<activity android:theme="@style/AppTheme"', 1), data)
    data = cut(data, '            android:name=".receiver.BootCompleteReceiver"', '            <intent-filter>\n                <action android:name="android.intent.action.BOOT_COMPLETED"', '''            android:name=".receiver.BootCompleteReceiver"
            android:enabled="false"
            android:exported="false">
''')
    data = data.replace('android:directBootAware="true"', 'android:directBootAware="false"')
    data = data.replace(PERM, APP + '.permission')
    data = data.replace('android:name=".', 'android:name="moe.shizuku.manager.')
    data = data.replace('android:permission="org.ld0.wobot.permission.API"', 'android:permission="org.ld0.wobot.permission.API_V23"')
    write(path, data)
    provider = ROOT / 'api/provider/src/main/AndroidManifest.xml'
    # This APK *is* the manager. Do not also register as a client of an
    # independently installed Shizuku, which would race to supply its binder.
    write(provider, '<manifest xmlns:android="http://schemas.android.com/apk/res/android" />\n')
    edit(JAVA / 'ShizukuApplication.kt', ('class ShizukuApplication :', 'open class ShizukuApplication :'))
    for path in [*(MAIN / 'res').glob('mipmap*/*.png'), *(MAIN / 'res').glob('drawable*/ic_launcher.xml'),
                 MAIN / 'res/xml/backup_descriptor.xml', MAIN / 'res/xml/data_extraction_rules.xml']:
        path.unlink()
    for layout in ('about_dialog', 'app_list_item'):
        edit(MAIN / f'res/layout/{layout}.xml', ('tools:src="@drawable/ic_launcher"', 'tools:src="@drawable/ic_system_icon"'))
    assets = MAIN / 'assets/licenses'
    assets.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(ROOT / 'LICENSE', assets / 'Shizuku.txt')
    shutil.copyfile(ROOT / 'api/LICENSE', assets / 'Shizuku-API.txt')
    (assets / 'Wobot-bridge.txt').write_text(
        'Wobot embeds a modified Shizuku manager and server by RikkaApps.\n'
        'https://github.com/RikkaApps/Shizuku\nhttps://github.com/RikkaApps/Shizuku-API\n'
        'Changes include app identity, authorization isolation, setup, UI, and library packaging.\n')


def bridge():
    for path in (MAIN / 'jni/starter.cpp', ROOT / 'starter/src/main/java/moe/shizuku/starter/ServiceStarter.java',
                 ROOT / 'shell/src/main/java/rikka/shizuku/shell/ShizukuShellLoader.java', SERVER / 'ServerConstants.java',
                 ROOT / 'api/provider/src/main/java/rikka/shizuku/ShizukuProvider.java'):
        edit(path, (f'"{OLD}"', f'"{APP}"'))
    for path in (JAVA / 'Manifest.java', SERVER / 'BinderSender.java', SERVER / 'ServerConstants.java',
                 ROOT / 'api/provider/src/main/java/rikka/shizuku/ShizukuProvider.java'):
        edit(path, (PERM, APP + '.permission'))
    edit(MAIN / 'jni/starter.cpp', ('shizuku_server', 'wobot_server'))
    edit(SERVER / 'ShizukuConfigManager.java', ('/com.android.shell/shizuku.json', '/com.android.shell/wobot.json'))
    # The old API permission is only a discovery marker. Never declare it,
    # grant it, or use it as proof of access. Do not contend with a stock
    # manager installed in the same Android user profile.
    path = SERVER / 'ShizukuService.java'
    data = path.read_text().replace('import static android.Manifest.permission.WRITE_SECURE_SETTINGS;\n', '')
    data = data.replace('shizuku_server', 'wobot_server')
    data = cut(data, '        } else {\n            try {\n                PermissionManagerApis.grantRuntimePermission(MANAGER_APPLICATION_ID,',
               '        try {\n            application.bindApplication(reply);', '''        } else {
            // The calling UID and attached package have already been checked.
            // The manager has server access by design. Report it to the in-app client.
            reply.putBoolean(BIND_APPLICATION_PERMISSION_GRANTED, true);
        }
''')
    data = data.replace('            data.enforceInterface(ShizukuApiConstants.BINDER_DESCRIPTOR);',
                        '            data.enforceInterface(ShizukuApiConstants.BINDER_DESCRIPTOR);\n            enforceManagerPermission("getApplications");')
    i = data.index('    private ParcelableListSlice<PackageInfo> getApplications(')
    data = data[:i] + '''    static boolean isClient(PackageInfo pi, int user) {
        if (pi.requestedPermissions == null) return false;
        if (ArraysKt.contains(pi.requestedPermissions, PERMISSION)) return true;
        return ArraysKt.contains(pi.requestedPermissions, "moe.shizuku.manager.permission.API_V23")
            && PackageManagerApis.getPackageInfoNoThrow("moe.shizuku.privileged.api", 0, user) == null;
    }

''' + data[i:].replace('&& ArraysKt.contains(pi.requestedPermissions, PERMISSION))', '&& isClient(pi, user))').replace(
        'if (ArraysKt.contains(pi.requestedPermissions, PERMISSION))', 'if (isClient(pi, userId))')
    write(path, data)
    edit(SERVER / 'BinderSender.java', ('else if (ArraysKt.contains(pi.requestedPermissions, PERMISSION))',
                                        'else if (ShizukuService.isClient(pi, userId))'))
    # Keep Android in charge of wireless debugging, pairing expiry, and USB debugging.
    path = JAVA / 'home/AdbDialogFragment.kt'
    data = cut(path.read_text(), '        if (context.checkSelfPermission(WRITE_SECURE_SETTINGS)', '        dialog.getButton(AlertDialog.BUTTON_POSITIVE)')
    write(path, data.replace('import android.Manifest.permission.WRITE_SECURE_SETTINGS\n', ''))
    path = JAVA / 'receiver/BootCompleteReceiver.kt'
    data = path.read_text().replace('import android.Manifest.permission.WRITE_SECURE_SETTINGS\n', '')
    data = data.replace('&& context.checkSelfPermission(WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED',
                        '&& (Build.VERSION.SDK_INT < 37 || context.checkSelfPermission("android.permission.ACCESS_LOCAL_NETWORK") == PackageManager.PERMISSION_GRANTED)')
    data = cut(data, '        Settings.Global.putInt(', '        val pending = goAsync()')
    write(path, data)
    edit(JAVA / 'settings/SettingsFragment.kt', ('isComponentEnabled(componentName)', 'isComponentEnabled(componentName, false)'))
    edit(JAVA / 'adb/AdbKey.kt', ('        Log.d(TAG, privateKey.toString())', ''))
    edit(JAVA / 'adb/AdbPairingClient.kt', ('        Log.d(TAG, theirPeerInfo.toString())', ''))
    edit(JAVA / 'adb/AdbPairingService.kt', ('private const val notificationId = 1', 'private const val notificationId = 7402'),
         ('return START_REDELIVER_INTENT', 'return START_NOT_STICKY'),
         ('onInput(code.toString(), port)', 'onInput(code.toString().trim(), port)'),
         ('                e.printStackTrace()', '                handleResult(false, AdbKeyException(e))'),
         ('    override fun onBind(intent:', '''    override fun onTimeout(startId: Int) {
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onBind(intent:'''))
    for path in (JAVA / 'adb/AdbPairingService.kt', JAVA / 'home/AdbPairDialogFragment.kt',
                 JAVA / 'starter/StarterActivity.kt', JAVA / 'receiver/BootCompleteReceiver.kt'):
        edit(path, (', "shizuku")', ', "Wobot")'))


WIRELESS = """
    private var pendingWireless = ""
    private val notificationSettings = registerForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()
    ) { wireless("pair", false) }

    private val wirelessPermissions = registerForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions()
    ) {
        val requested = pendingWireless
        pendingWireless = ""
        if (requested.isNotEmpty()) wireless(requested, false)
    }

    fun wireless(action: String, ask: Boolean = true) {
        if (android.os.Build.VERSION.SDK_INT < 30 || action !in setOf("start", "pair")) return
        val network = "android.permission.ACCESS_LOCAL_NETWORK"
        val split = isInMultiWindowMode || (display?.displayId ?: 0) > 0
        val requested = mutableListOf<String>()
        fun missing(key: String) = checkSelfPermission(key) != android.content.pm.PackageManager.PERMISSION_GRANTED
        if (android.os.Build.VERSION.SDK_INT >= 37 && missing(network)) requested.add(network)
        if (android.os.Build.VERSION.SDK_INT >= 33 && action == "pair" && !split &&
            missing(android.Manifest.permission.POST_NOTIFICATIONS)) requested.add(android.Manifest.permission.POST_NOTIFICATIONS)
        if (requested.isNotEmpty() && ask) {
            pendingWireless = action
            wirelessPermissions.launch(requested.toTypedArray())
        } else if (network in requested) {
            MaterialAlertDialogBuilder(this)
                .setMessage("Allow nearby devices so Wobot can find Wireless debugging on this phone.")
                .setPositiveButton("App settings") { _, _ ->
                    startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        android.net.Uri.parse("package:$packageName")))
                }.setNegativeButton(android.R.string.cancel, null).show()
        } else if (action == "pair") {
            val nm = getSystemService(android.app.NotificationManager::class.java)
            val channel = moe.shizuku.manager.adb.AdbPairingService.notificationChannel
            val blocked = nm.getNotificationChannel(channel)?.importance == android.app.NotificationManager.IMPORTANCE_NONE
            if (split) {
                AdbPairDialogFragment().show(supportFragmentManager)
            } else if (!nm.areNotificationsEnabled() || blocked) {
                val grug = getSharedPreferences("wobot", 0).getBoolean("grug", true)
                MaterialAlertDialogBuilder(this)
                    .setTitle(if (grug) "Notifications off" else "Choose how to pair")
                    .setMessage(if (grug) "Open Wobot and Settings side by side. Put six numbers in Wobot. Or turn notifications on."
                        else "Use split screen to keep the Wireless debugging code visible while you type it here, or enable pairing notifications.")
                    .setPositiveButton("Split screen") { _, _ ->
                        AdbPairDialogFragment().show(supportFragmentManager)
                    }
                    .setNeutralButton("Notifications") { _, _ ->
                        val settings = if (nm.areNotificationsEnabled() && blocked)
                            Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                                .putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, channel)
                        else Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        settings.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)
                        try {
                            notificationSettings.launch(settings)
                        } catch (_: android.content.ActivityNotFoundException) {
                            notificationSettings.launch(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                android.net.Uri.parse("package:$packageName")))
                        }
                    }
                    .setNegativeButton(android.R.string.cancel, null).show()
            } else {
                startActivity(Intent(this, moe.shizuku.manager.adb.AdbPairingTutorialActivity::class.java))
            }
        } else {
            AdbDialogFragment().show(supportFragmentManager)
        }
    }
"""


def ui():
    edit(JAVA / 'home/HomeActivity.kt',
         ('    private val binderReceivedListener', WIRELESS + '\n    private val binderReceivedListener'),
         ('        setContentView(binding.root)', '''        setContentView(binding.root)
        supportActionBar?.setDisplayHomeAsUpEnabled(true)
        if (savedInstanceState == null) intent.getStringExtra("wobot.setup")?.let { wireless(it) }'''))
    path = JAVA / 'home/StartWirelessAdbViewHolder.kt'
    data = path.read_text().replace('onPairClicked(v.context)', 'v.context.asActivity<HomeActivity>().wireless("pair")')
    data = data.replace('AdbDialogFragment().show(context.asActivity<FragmentActivity>().supportFragmentManager)',
                        'context.asActivity<HomeActivity>().wireless("start")')
    write(path, data.split('    @RequiresApi(Build.VERSION_CODES.R)\n    private fun onPairClicked')[0] + '}\n')
    edit(JAVA / 'settings/IntegerSimpleMenuPreference.java',
         ('import moe.shizuku.manager.R;', 'import rikka.preference.simplemenu.R;'),
         ('R.styleable.ListPreference', 'androidx.preference.R.styleable.ListPreference'),
         ('R.styleable.Preference', 'androidx.preference.R.styleable.Preference'))
    edit(JAVA / 'settings/SettingsFragment.kt', ('R.dimen.rd_activity_horizontal_margin', 'rikka.material.R.dimen.rd_activity_horizontal_margin'))
    edit(JAVA / 'settings/SettingsActivity.kt', ('R.style.ThemeOverlay_Rikka_Material3_Preference', 'R.style.WobotPreferenceTheme'))
    edit(MAIN / 'res/values/themes_overlay.xml', ('</resources>', '    <style name="WobotPreferenceTheme" parent="ThemeOverlay.Rikka.Material3.Preference" />\n</resources>'))
    edit(JAVA / 'authorization/RequestPermissionActivity.kt', ('"Shizuku: ', '"Wobot · '))
    for path in (MAIN / 'res').glob('values*/strings.xml'):
        text = path.read_text()
        if 'Shizuku' in text:
            write(path, text.replace('Shizuku', 'Wobot'))
    path = MAIN / 'res/values/strings.xml'
    data = path.read_text()
    copy = {
        'home_adb_title': 'Start with a USB cable',
        'home_adb_description': 'Plug this phone into a trusted computer and run the command below. No Wi-Fi needed. Repeat after restarting the phone.',
        'home_adb_dialog_view_command_message': '<![CDATA[<font face="monospace">%1$s</font>]]>',
        'home_wireless_adb_title': 'Start on this phone',
        'home_wireless_adb_description': 'First time? Connect to Wi-Fi. Tap Pair, then Start. After a reboot, try Start first.',
        'adb_pairing': 'Pair',
        'adb_pairing_tutorial_content_notification': 'Use the Wobot notification to enter the six digits.',
        'adb_pairing_tutorial_content_network': 'Keep Wi-Fi on while pairing.',
        'adb_pairing_tutorial_content_network_limation_not_foreground': 'No notification? Open Wobot and Settings in split screen. Tap Pair again.',
        'notification_adb_pairing_searching_for_service_title': 'Waiting for Wireless debugging',
        'notification_adb_pairing_service_found_title': 'Type the six numbers here',
        'dialog_adb_pairing_message': 'Tap Wireless debugging, then Pair device with pairing code. Keep Settings open while typing the code here.',
        'adb_pairing_requires_multi_window': 'Open Wobot and Settings in split screen.',
        'adb_pairing_requires_multi_window_reason': 'In Recent apps, tap the Wobot icon and choose Split screen. Open Settings on the other side. In Developer options, tap Wireless debugging, then Pair device with pairing code. Keep that code visible while typing it here.',
        'adb_pairing_tutorial_content_miui': 'No reply box? Try Android notification style in Settings.',
        'adb_pairing_tutorial_content_miui_2': 'Or open Wobot and Settings in split screen and tap Pair again.',
        'adb_pairing_tutorial_content_finish': 'Return to Wobot and tap Start.',
        'notification_adb_pairing_succeed_text': 'Return to Wobot and tap Start.',
        'adb_pairing_tutorial_content_left_is_clickable': 'Tap the words Wireless debugging to open the settings page.',
        'home_root_title': 'Start with root',
        'home_root_description': 'For rooted phones. No Wi-Fi needed. You can opt into starting on boot in Settings.',
        'home_app_management_title': 'Allowed apps',
        'home_app_management_empty': 'Compatible apps appear here. Apps that need the original Shizuku manager may require a separate install.',
        'home_learn_more_title': 'About the Shizuku API',
        'home_learn_more_description': 'Read the original developer guide.',
        'action_stop': 'Stop phone control',
        'permission_label': 'control this device through Wobot',
        'permission_description': 'Allows this app to use the local developer service on this phone.',
        'dialog_stop_message': 'Stop the local service for Wobot and all authorized apps?',
        'settings_start_on_boot': 'Start phone control on boot',
        'settings_start_on_boot_summary': 'Requires root or an already enabled, paired wireless debugging connection. Never starts screen sharing.',
    }
    for key, value in copy.items():
        data, n = re.subn(rf'(<string name="{key}"[^>]*>).*?(</string>)', lambda m: m[1] + value + m[2], data, flags=re.S)
        assert n == 1, key
    write(path, data)


def grug():
    # The same preference backs both the Compose shell and these Views.
    edit(JAVA / 'home/ServerStatusViewHolder.kt',
         ('        textView.text = title.toHtml', '''        if (context.getSharedPreferences("wobot", 0).getBoolean("grug", true)) {
            textView.text = if (ok) "Hands work" else "Hands off"
            summaryView.visibility = View.VISIBLE
            summaryView.text = if (ok) "Go back. Tell Wobot what to do." else "First time? Pair. Already paired? Start."
            return
        }
        textView.text = title.toHtml'''))
    edit(JAVA / 'home/StartWirelessAdbViewHolder.kt', (
        '                .toHtml(HtmlCompat.FROM_HTML_OPTION_TRIM_WHITESPACE)\n        } else {',
        '''                .toHtml(HtmlCompat.FROM_HTML_OPTION_TRIM_WHITESPACE)
            if (context.getSharedPreferences("wobot", 0).getBoolean("grug", true)) {
                binding.text1.text = "Join Wi-Fi. Pair once. Tap Start. Leave Wi-Fi if hands stay on."
                binding.button2.text = "1   Pair"
                binding.button1.text = "2   Start"
                binding.button3.isVisible = false
            }
        } else {'''))
    edit(JAVA / 'home/StartAdbViewHolder.kt', (
        '        binding.text1.text = context.getString(R.string.home_adb_description, Helps.ADB.get())',
        '''        binding.text1.text = if (context.getSharedPreferences("wobot", 0).getBoolean("grug", true))
            "No Wi-Fi? USB debugging on. Plug phone into trusted computer. Run this command there."
        else context.getString(R.string.home_adb_description, Helps.ADB.get())'''))
    edit(JAVA / 'adb/AdbPairingTutorialActivity.kt', (
        '        setContentView(binding.root)', '''        setContentView(binding.root)
        if (getSharedPreferences("wobot", 0).getBoolean("grug", true)) {
            binding.wobotSteps.text = "Tap Wireless debugging. Tap Pair device with pairing code."
            binding.wobotCode.text = "Leave numbers on screen. Pull down. Type all six in Wobot notification."
            binding.wobotFinish.text = "Paired? Tap Wobot notification to start."
        }'''))
    edit(MAIN / 'res/layout/adb_pairing_tutorial_activity.xml', *[
        (f'android:text="@string/adb_pairing_tutorial_content_{key}"',
         f'android:id="@+id/wobot_{name}" android:text="@string/adb_pairing_tutorial_content_{key}"')
        for key, name in [('steps', 'steps'), ('enter_pairing_code', 'code'), ('finish', 'finish')]])
    # A successful pairing only proposes starting. The user must tap the
    # private, immutable notification target to run the starter.
    edit(JAVA / 'adb/AdbPairingService.kt',
         ('                .setContentText(text)', '''                .setContentText(text)
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(this, 7403,
                    Intent(this, moe.shizuku.manager.MainActivity::class.java)
                        .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)
                        .putExtra("wobot.setup", if (success) "start" else "pair"),
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))'''))
    edit(MAIN / 'res/values/strings.xml', (
        'name="notification_adb_pairing_succeed_text">Return to Wobot and tap Start.',
        'name="notification_adb_pairing_succeed_text">Tap to start phone control.'))
    edit(JAVA / 'adb/AdbPairingClient.kt', ('        Log.d(TAG, "write PeerInfo ${toStringShort()}")', ''))
    # R.string.follow_system was inherited from a dependency when the manager was an app.
    edit(MAIN / 'res/values/strings.xml', ('</resources>', '    <string name="follow_system">Follow system</string>\n</resources>'))


if __name__ == '__main__':
    build()
    manifest()
    bridge()
    ui()
    grug()
    print('Prepared Wobot libraries. Run ./gradlew :manager:exportWobot')
