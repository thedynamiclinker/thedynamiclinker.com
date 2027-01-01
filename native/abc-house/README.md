# ABC House for Android

ABC House opens straight into the yard. Its launcher and saves belong to
`org.ld0.abchouse`. It starts offline even on first launch. Tickets, drawings
and settings survive updates signed with the same key. Uninstalling erases
the app's local data. The web edition and Ancestral keep separate saves.

The build reuses the web launcher and the verified game files from
`site/yhwh/ios/ancestral`. The WebView only loads the files inside the APK.
The app requests no Android permissions. Recorded prompts are bundled,
and other clues use installed Android voices. Play side by side on one
tablet or use Ancestral for invitations to other devices.

## Check a build

From the repository root with Android SDK 35, build tools 35.0.0, JDK 21
and Node 24 installed, run the following commands. The browser test uses
Python Playwright and Chromium. The device test uses a fresh emulator.

```sh
bash native/abc-house/build.sh
apk=native/abc-house/ABC-House.apk
work=$(mktemp -d)
unzip -q "$apk" 'assets/*' -d "$work"
python3 native/abc-house/tests/offline.py "$work/assets"
bash native/abc-house/smoke.sh "$apk"
```

## Release

For each release, including a refresh from the shared game files, increase
`versionCode` and `versionName` in AndroidManifest.xml on master. The ABC
House workflow builds, tests on an emulator, then signs on a separate
runner and verifies both mirrors. Keep the original signing record in the
hosted signing store. The CEO page and Update All use the signed release
at `/yhwh/android/abc-house.apk`.
