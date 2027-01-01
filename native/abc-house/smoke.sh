#!/usr/bin/env bash
# Launch an offline first install on a fresh emulator. Never use a release key.
set -euo pipefail
apk=${1:?Pass the unsigned ABC House APK}
pkg=org.ld0.abchouse
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Set ANDROID_HOME}}
export PATH="$sdk/platform-tools:$PATH"
tools=$(find -L "$sdk/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
out=${RUNNER_TEMP:-$PWD}/abc-smoke
mkdir -p "$out"
"$tools/aapt2" dump badging "$apk" > "$out/badging.txt"
grep -F "package: name='$pkg'" "$out/badging.txt"
if grep -F 'android.permission.INTERNET' "$out/badging.txt"; then
    echo 'ABC House should run entirely from the APK.' >&2
    exit 1
fi

tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
keytool -genkeypair -keystore "$tmp/test.p12" -storepass smokeonly -keypass smokeonly \
    -alias smoke -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=ABC House Emulator'
"$tools/apksigner" sign --ks "$tmp/test.p12" --ks-pass pass:smokeonly \
    --out "$tmp/test.apk" "$apk"
"$tools/apksigner" verify "$tmp/test.apk"
mapfile -t devices < <(adb devices | awk '$1 ~ /^emulator-[0-9]+$/ && $2 == "device" {print $1}')
[[ ${#devices[@]} == 1 ]] || { echo 'Expected one running emulator.' >&2; exit 1; }
export ANDROID_SERIAL="${devices[0]}"
[[ $(adb shell getprop ro.boot.qemu | tr -d '\r') == 1 || $(adb shell getprop ro.kernel.qemu | tr -d '\r') == 1 ]]
if adb shell pm path "$pkg" | grep -q '^package:'; then
    echo 'Use a fresh emulator without ABC House installed.' >&2
    exit 1
fi
adb install "$tmp/test.apk"
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
timeout 15s adb shell am wait-for-broadcast-idle >/dev/null || true
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p "$pkg"

# The activity reports readiness only after the WebView renders the yard and game buttons.
for attempt in {1..45}; do
    sleep 1
    adb logcat -d -v brief -s ABCHouse:I AndroidRuntime:E chromium:E > "$out/startup.log"
    if grep -Fq 'Yard ready' "$out/startup.log"; then
        sleep 1
        adb exec-out screencap -p > "$out/yard.png"
        adb shell pidof "$pkg"
        echo 'ABC House reached the yard on first launch without internet permission.'
        exit 0
    fi
done
adb exec-out screencap -p > "$out/failure.png"
tail -100 "$out/startup.log" >&2
echo 'ABC House did not reach the yard.' >&2
exit 1
