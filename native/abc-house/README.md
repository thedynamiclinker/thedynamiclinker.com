# ABC House for Android

ABC House opens straight into the yard. Its launcher and saves belong to
`org.ld0.abchouse`. It starts offline even on first launch. Tickets, drawings
and settings survive updates signed with the same key. Uninstalling erases
the app's local data. The web edition and Ancestral keep separate saves.

The build reuses the web launcher and the verified game files from
`site/yhwh/ios/ancestral`. The WebView only loads the files inside the APK.
Only the native updater needs internet and package installation permissions.
Recorded prompts are bundled, and other clues use installed Android voices.
Play side by side on one tablet or use Ancestral for invitations to other devices.

## Family voices

Tap the gear in the yard. **Experimental Daddy and Mommy voices** starts on.
Tap **Daddy**, **Mommy** or **Ramya** to preview the voices. Daddy and Mommy
have 25 built-in prompts each. Ramya has her own device voice profile.
Optionally choose **Import voices** to override the built-in clips with
Family-Voices.json from this device. Turn the switch off to restore
the original narrator. **Remove voices** clears the local copy. The pack
stays separate from drawings, tickets and game saves.

## Update ABC House

On Android the app checks for a new release when you open it. Downloads run
in the background over Wi-Fi or mobile data. A dot on **Back** means a verified
update is ready. Press **Back** from the yard, then **Update ABC House** below
Resume. Android may ask you to allow installs from ABC House or confirm the
update. Keep the existing app installed to preserve its saves.

The installed web edition checks for a new offline copy and verifies its
game files before switching. Close other ABC House windows before updating.
If you tap Resume while files are downloading, you can finish playing and
tap Update ABC House again later.

## Check a build

The Android updater is shared with LuTube. Use the Ancestral revision pinned
in `.github/workflows/abc-house-apk.yml`. Set `ANCESTRAL_SOURCE` to its
checkout if it is outside `ancestral/` or `../ancestral/`.

From the repository root with Android SDK 35, build tools 35.0.0, JDK 21
and Node 24 installed, run the following commands. The browser test uses
Python Playwright and Chromium. The device test uses a fresh emulator.

```sh
bash native/abc-house/build.sh
apk=native/abc-house/ABC-House.apk
work=$(mktemp -d)
unzip -q "$apk" 'assets/*' -d "$work"
python3 native/abc-house/tests/offline.py "$work/assets"
python3 native/abc-house/tests/web_update.py
bash native/abc-house/smoke.sh "$apk"
```

## Release

For each release, including a refresh from the shared game files, increase
`versionCode` and `versionName` in AndroidManifest.xml on master. The ABC
House workflow builds, tests on an emulator, then signs on a separate
runner and verifies both mirrors. Keep the original signing record in the
hosted signing store. The CEO page and Update All use the signed release
at `/yhwh/android/abc-house.apk`.
