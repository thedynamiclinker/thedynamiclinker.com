#!/usr/bin/env bash
# Requires Linux, JDK 17, SDK platform 35, build-tools 35.0.0, zip and a fresh
# AOSP SDK emulator without Google apps. No real accounts, speech or microphone.
# WEBOARD_SHA256=... WEBOARD_SIGNER_SHA256=... bash run.sh /path/to/signed.apk
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Set ANDROID_HOME}}
tools="$sdk/build-tools/35.0.0"
android="$sdk/platforms/android-35/android.jar"
board=org.weboard.ime.preview
ime="$board/org.weboard.ime.WeboardService"
app=org.weboard.smoke
tmp=$(mktemp -d)
installed=false
fixture=false
changed=false
cleanup() {
    if $changed; then
        if [[ "$old_provider" == null ]]; then adb shell settings delete secure voice_recognition_service >/dev/null || true
        else adb shell settings put secure voice_recognition_service "'$old_provider'" >/dev/null || true; fi
        if [[ -n "$old_ime" && "$old_ime" != null ]]; then adb shell ime set "$old_ime" >/dev/null || true; fi
        adb shell ime disable "$ime" >/dev/null || true
        if [[ "$hard" == null ]]; then adb shell settings delete secure show_ime_with_hard_keyboard >/dev/null || true
        else adb shell settings put secure show_ime_with_hard_keyboard "$hard" || true; fi
    fi
    if $fixture; then adb uninstall "$app" >/dev/null || true; fi
    if $installed; then adb uninstall "$board" >/dev/null || true; fi
    rm -rf -- "$tmp"
}
trap cleanup EXIT
die(){ echo "$*" >&2; exit 1; }
mode=${1:-}
if [[ "$mode" != --build-only ]]; then
    if [[ "$mode" == --verify-only ]]; then shift; fi
    apk=${1:?Provide a signed We Board APK}
    sha=${WEBOARD_SHA256:?Pin the expected APK SHA-256}
    signer=${WEBOARD_SIGNER_SHA256:?Pin the expected signer SHA-256}
    [[ "$sha" =~ ^[a-fA-F0-9]{64}$ && "$signer" =~ ^[a-fA-F0-9]{64}$ ]] || die 'Invalid expected hashes'
    cp -- "$apk" "$tmp/release.apk"
    apk="$tmp/release.apk"
    [[ $(sha256sum "$apk" | cut -d' ' -f1) == "${sha,,}" ]] || die 'Wrong release SHA-256'
    actual=$("$tools/apksigner" verify --print-certs "$apk" | sed -nE 's/^Signer #[0-9]+ certificate SHA-256 digest: //p')
    [[ "$actual" == "${signer,,}" ]] || die 'Wrong release signer'
    package=$("$tools/aapt" dump badging "$apk" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
    [[ "$package" == "$board" ]] || die 'Wrong package'
    echo 'Verified We Board release file, package and signer.'
    if [[ "$mode" == --verify-only ]]; then exit 0; fi
fi

cat > "$tmp/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="org.weboard.smoke">
    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
    <uses-permission android:name="android.permission.RECORD_AUDIO"/>
    <queries><package android:name="org.weboard.ime.preview"/></queries>
    <application android:allowBackup="false" android:theme="@android:style/Theme.Material.Light.NoActionBar">
        <activity android:name=".Smoke$Host" android:exported="false"
            android:windowSoftInputMode="stateAlwaysVisible|adjustResize"/>
        <service android:name=".Smoke$Speech" android:exported="true"
            android:permission="android.permission.RECORD_AUDIO">
            <intent-filter>
                <action android:name="android.speech.RecognitionService"/>
            </intent-filter>
        </service>
    </application>
    <instrumentation android:name=".Smoke" android:targetPackage="org.weboard.smoke"/>
</manifest>
XML
mkdir "$tmp/classes"
javac -source 8 -target 8 -bootclasspath "$android" -cp "$tools/core-lambda-stubs.jar" \
    -d "$tmp/classes" "$here/Smoke.java"
"$tools/d8" --lib "$android" --min-api 26 --output "$tmp" "$tmp"/classes/org/weboard/smoke/*.class
"$tools/aapt2" link -I "$android" --manifest "$tmp/AndroidManifest.xml" -o "$tmp/test.apk"
(cd "$tmp" && zip -q test.apk classes.dex)
"$tools/zipalign" -f 4 "$tmp/test.apk" "$tmp/aligned.apk"
keytool -genkeypair -noprompt -keystore "$tmp/test.jks" -storepass android -keypass android \
    -alias fixture -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=Disposable Emulator'
"$tools/apksigner" sign --ks "$tmp/test.jks" --ks-pass pass:android --out "$tmp/fixture.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify "$tmp/fixture.apk"
echo 'Built and verified the disposable speech fixture.'
if [[ "$mode" == --build-only ]]; then exit 0; fi

export ANDROID_SERIAL="${ANDROID_SERIAL:-$(adb -e get-serialno)}"
[[ "$ANDROID_SERIAL" =~ ^emulator-[0-9]+$ ]] || die 'SDK emulator required'
adb shell getprop | grep -E '^\[ro\.(kernel|boot)\.qemu\]: \[1\]' >/dev/null || die 'Not running in QEMU'
[[ "$(adb shell getprop sys.boot_completed)" == 1 ]] || die 'Emulator has not completed boot'
packages=$(adb shell pm list packages)
for pkg in "$board" "$app" org.weboard.ime com.google.android.gms; do
    if grep -Fxq "package:$pkg" <<< "$packages"; then die 'Use a fresh default AOSP image'; fi
done
old_ime=$(adb shell settings get secure default_input_method)
old_provider=$(adb shell settings get secure voice_recognition_service)
hard=$(adb shell settings get secure show_ime_with_hard_keyboard)
# This test runs only on a throwaway AOSP emulator. Disconnect before installing
# either APK. No external recognition provider or live ChatGPT request is used.
adb shell cmd connectivity airplane-mode enable
adb shell svc wifi disable
adb shell svc data disable
[[ "$(adb shell settings get global airplane_mode_on)" == 1 ]] || die 'Airplane mode failed'
adb install "$tmp/fixture.apk"
fixture=true
adb install "$apk"
installed=true
# Only these freshly installed disposable-emulator packages get test permissions.
# Android enforces audio access on both sides of the recognition binder, although
# this provider never opens audio and returns a synthetic bundle.
adb shell pm grant "$app" android.permission.RECORD_AUDIO
adb shell pm grant "$board" android.permission.RECORD_AUDIO
changed=true
provider='org.weboard.smoke/.Smoke$Speech'
adb shell settings put secure voice_recognition_service "'$provider'"
[[ "$(adb shell settings get secure voice_recognition_service)" == "$provider" ]] || die 'Test provider did not activate'
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell ime enable "$ime"
adb shell ime set "$ime"
[[ "$(adb shell settings get secure default_input_method)" == "$ime" ]] || die 'We Board did not activate'
timeout 180s adb shell am instrument -w -r "$app/.Smoke" | tr -d '\r' | tee "$tmp/results"
grep -Fxq 'INSTRUMENTATION_RESULT: dictation=PASS' "$tmp/results" || die 'Dictation smoke test failed'
grep -Fxq 'INSTRUMENTATION_CODE: -1' "$tmp/results" || die 'Instrumentation did not finish cleanly'
