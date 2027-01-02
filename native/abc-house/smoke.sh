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
grep -F "launchable-activity: name='$pkg.MainActivity'" "$out/badging.txt"
"$tools/aapt2" dump resources "$apk" > "$out/resources.txt"
"$tools/aapt2" dump xmltree --file AndroidManifest.xml "$apk" > "$out/manifest.txt"
grep -F 'android:roundIcon(' "$out/manifest.txt"
grep -F 'res/mipmap-anydpi-v26/adaptive_launcher.xml' "$out/resources.txt"
grep -E '\(sw600dp(-v26)?\) @mipmap/adaptive_launcher' "$out/resources.txt"
grep -E '\(sw1dp(-v26)?\) @mipmap/abc_house' "$out/resources.txt"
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
diagnose() {
    adb shell dumpsys package "$pkg" > "$out/package.txt" || true
    adb logcat -d -v brief -s PackageManager PackageInstaller ActivityTaskManager ABCHouse AndroidRuntime chromium > "$out/emulator.log" || true
    grep -Ei 'abchouse|installation failed|fatal exception|chromium.*error' "$out/emulator.log" | tail -50 || true
    adb exec-out screencap -p > "$out/failure.png" || true
}
trap diagnose ERR
# Keep the tablet's 1280 x 800 dp layout and use one pixel per dp on the
# hosted software renderer. This test runs exclusively on a disposable AVD.
adb shell wm size 1280x800
adb shell wm density 160
# Have the package manager commit the entire APK before testing its launcher.
adb install --no-incremental "$tmp/test.apk"
# Check the resource Android actually resolves with the emulator's tablet metrics.
adb shell cmd overlay lookup "$pkg" "$pkg:mipmap/launcher" | tee "$out/selected-icon.txt"
grep -F 'adaptive_launcher.xml' "$out/selected-icon.txt"
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
user=$(adb shell am get-current-user | tr -d '\r')
adb shell pm path --user "$user" "$pkg" | grep '^package:'
intent=(-a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p "$pkg")
# Just like the home screen, launch the concrete component returned by
# PackageManager. A package-only implicit start can require CATEGORY_DEFAULT.
component=$(adb shell cmd package resolve-activity --brief --user "$user" "${intent[@]}" | tr -d '\r' | tail -n1)
echo "Resolved launcher: $component"
[[ "$component" == "$pkg/.MainActivity" || "$component" == "$pkg/$pkg.MainActivity" ]]
adb shell am start -W --user "$user" -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$component"

# The activity reports readiness only after the WebView renders the yard and game buttons.
for attempt in {1..45}; do
    sleep 1
    adb logcat -d -v brief -s ABCHouse:I AndroidRuntime:E chromium:E > "$out/startup.log"
    if grep -Fq 'Yard ready' "$out/startup.log"; then
        # Verify the rendered WebView via Android, not only the JS layout.
        # The first dump can precede WebView accessibility initialization.
        capture() {
            local screen=$1 label=$2 point x y
            for retry in {1..6}; do
                sleep 3
                if timeout 20s adb shell uiautomator dump "/sdcard/$screen.xml" &&
                   adb exec-out cat "/sdcard/$screen.xml" > "$out/$screen.xml"; then
                    # A cold Pixel Tablet can show a launcher ANR over a healthy
                    # WebView. Only tap Wait for that exact system dialog. Always
                    # re-read the UI, and never dismiss an ABC House failure.
                    if point=$(python3 - "$out/$screen.xml" <<'PY'
import re, sys, xml.etree.ElementTree as ET
nodes = list(ET.parse(sys.argv[1]).iter('node'))
def system_item(resource, text):
    return next((n for n in nodes if n.get('package') == 'android'
                 and n.get('resource-id') == 'android:id/' + resource
                 and n.get('text') == text), None)
title = system_item('alertTitle', "Pixel Launcher isn't responding")
wait = system_item('aerr_wait', 'Wait')
if title is None or wait is None or wait.get('enabled') != 'true':
    sys.exit(1)
x, y, right, bottom = map(int, re.findall(r'-?\d+', wait.get('bounds')))
print((x + right) // 2, (y + bottom) // 2)
PY
                    ); then
                        echo 'Waiting for Pixel Launcher to recover on the emulator.'
                        read -r x y <<< "$point"
                        adb shell input tap "$x" "$y"
                        continue
                    fi
                    grep -qiE "$label" "$out/$screen.xml" || continue
                    sleep 3
                    adb exec-out screencap -p > "$out/$screen.png"
                    return 0
                fi
            done
            echo "Android did not show $label" >&2
            return 1
        }
        capture yard 'Page 2'
        # Resolve the button in screen pixels for this device and tap it.
        tap_button() {
            local point x y
            point=$(python3 - "$out/$1.xml" "$2" <<'PY'
import re, sys, xml.etree.ElementTree as ET
for node in ET.parse(sys.argv[1]).iter('node'):
    if node.get('package') != 'org.ld0.abchouse':
        continue
    if sys.argv[2].lower() in (node.get('text', '') + node.get('content-desc', '')).lower():
        x, y, right, bottom = map(int, re.findall(r'-?\d+', node.get('bounds')))
        if right > x and bottom > y:
            print((x + right) // 2, (y + bottom) // 2)
            break
else:
    raise SystemExit('Missing bounds for ' + sys.argv[2])
PY
            )
            read -r x y <<< "$point"
            adb shell input tap "$x" "$y"
        }
        tap_button yard 'Settings'
        capture voices 'Import voices'
        grep -qi 'Experimental Daddy and Mommy voices' "$out/voices.xml"
        tap_button voices 'Import voices'
        capture picker 'com\.(google\.)?android\.documentsui'
        adb shell input keyevent KEYCODE_BACK
        # Back on DocumentsUI can also dismiss the nested WebView dialog.
        # In either case verify Settings remains usable without an import.
        capture cancelled 'Import voices|Page 2'
        if grep -qi 'Import voices' "$out/cancelled.xml"; then
            tap_button cancelled 'Done'
        else
            tap_button cancelled 'Settings'
            capture reopened 'Import voices'
            tap_button reopened 'Done'
        fi
        capture returned 'Page 2'
        echo 'Family voice settings opened the Android file picker and handled cancellation.'
        tap_button returned 'Page 2'
        capture games 'Sudoku|Family Fling'
        adb shell input keyevent KEYCODE_BACK
        capture landing 'Update ABC House'
        grep -qi 'Resume ABC House' "$out/landing.xml"
        adb shell pidof "$pkg"
        echo 'ABC House opened the yard, Page 2 and the update screen offline.'
        exit 0
    fi
done
diagnose
tail -100 "$out/startup.log" >&2
echo 'ABC House did not reach the yard.' >&2
exit 1
