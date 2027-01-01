#!/usr/bin/env bash
# Run only on a fresh, disposable Android emulator. No release keys or accounts.
set -euo pipefail
apk=${1:?Pass the unsigned phone APK}
out=${2:-"$PWD/wobot-smoke"}
test -s "$apk"
mkdir -p "$out"
: "${ANDROID_HOME:=${ANDROID_SDK_ROOT:?Set ANDROID_HOME}}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
mapfile -t devices < <(adb devices | awk '$1 ~ /^emulator-[0-9]+$/ && $2 == "device" { print $1 }')
if [[ ${#devices[@]} -ne 1 ]]; then
    echo 'Expected one connected emulator.' >&2
    exit 1
fi
export ANDROID_SERIAL="${devices[0]}"
if [[ $(adb shell getprop ro.kernel.qemu | tr -d '\r') != 1 && $(adb shell getprop ro.boot.qemu | tr -d '\r') != 1 ]]; then
    echo 'Only a disposable emulator can run this test.' >&2
    exit 1
fi
pkg=org.ld0.wobot
if adb shell pm path "$pkg" | grep -q '^package:'; then
    echo 'Wobot is already installed. Use a fresh emulator.' >&2
    exit 1
fi
tmp=$(mktemp -d)
capture() {
    adb exec-out screencap -p > "$out/$1.png"
    if [[ -s "$tmp/ui.xml" ]]; then cp "$tmp/ui.xml" "$out/$1.xml"; fi
}
cleanup() {
    local code=$?
    trap - EXIT
    set +e
    if ((code)); then
        capture failure
        adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity|wobot' | head -40
        adb logcat -d -b crash > "$out/crash.log"
        adb logcat -d -v brief | grep -Ei 'wobot|shizuku|Freefall|AndroidRuntime|UnsatisfiedLinkError|FATAL EXCEPTION|Caused by:' | tail -240 > "$out/bridge.log"
        tail -80 "$out/crash.log"
        tail -100 "$out/bridge.log"
    fi
    if [[ -e "$tmp/wifi.on" ]]; then adb shell svc wifi enable; fi
    if [[ -e "$tmp/installed" ]]; then adb uninstall "$pkg" > /dev/null; fi
    rm -rf -- "$tmp"
    exit "$code"
}
trap cleanup EXIT
sdktools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
test -x "$sdktools/apksigner"
# This ephemeral keystore and test APK stay outside the artifact directory.
keytool -genkeypair -keystore "$tmp/test.p12" -storepass smokeonly -keypass smokeonly \
    -alias smoke -keyalg RSA -keysize 2048 -validity 2 -dname 'CN=Wobot Emulator Test' >/dev/null
"$sdktools/zipalign" -f 4 "$apk" "$tmp/aligned.apk"
"$sdktools/apksigner" sign --ks "$tmp/test.p12" --ks-pass pass:smokeonly \
    --ks-key-alias smoke --out "$tmp/test.apk" "$tmp/aligned.apk"
"$sdktools/apksigner" verify "$tmp/test.apk"
adb install "$tmp/test.apk"
touch "$tmp/installed"
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
# Let the launcher finish its first boot before driving the new activity.
timeout 15s adb shell am wait-for-broadcast-idle >/dev/null || true
adb shell cmd wifi status | tee "$out/wifi-before.log"
if grep -Eqi 'wi-?fi is enabled' "$out/wifi-before.log"; then touch "$tmp/wifi.on"; fi
adb shell svc wifi enable

# Read actual controls instead of guessing pixels. Wait for the requested label,
# tolerating an activity transition while UIAutomator collects its hierarchy.
ui() {
    local expression=$1 action=${2:-read} xy x y
    for attempt in {1..8}; do
        if timeout 12s adb shell uiautomator dump /sdcard/wobot-ui.xml >/dev/null 2>&1 &&
            adb exec-out cat /sdcard/wobot-ui.xml > "$tmp/ui.xml" &&
            xy=$(python3 - "$tmp/ui.xml" "$expression" "$pkg" "${GITHUB_ACTIONS:-}" <<'PY'
import re, sys
from xml.etree import ElementTree as ET
try:
    root = ET.parse(sys.argv[1])
except ET.ParseError:
    sys.exit(1)
# Cold Pixel 6 CI boots can leave the launcher ANR above the resumed
# dashboard. Only recognize Android's own Wait control for that exact ANR.
if sys.argv[4] == 'true' and any(
        n.get('package') == 'android' and n.get('text') in
        ("Pixel Launcher isn't responding", "Pixel Launcher isn’t responding")
        for n in root.iter('node')):
    for n in root.iter('node'):
        if (n.get('package') == 'android' and n.get('resource-id') == 'android:id/aerr_wait'
                and n.get('text') == 'Wait' and n.get('enabled') == 'true'):
            l,t,r,b = map(int, re.findall(r'-?\d+', n.get('bounds')))
            if r > l and b > t:
                print('launcher-wait', (l+r)//2, (t+b)//2)
                sys.exit(0)
    sys.exit(1)
for n in root.iter('node'):
    if n.get('package') != sys.argv[3]:
        continue
    if not any(re.fullmatch(sys.argv[2], n.get(k,''), re.I | re.S) for k in ('text','content-desc')):
        continue
    l,t,r,b = map(int, re.findall(r'-?\d+', n.get('bounds')))
    if r > l and b > t:
        print((l+r)//2, (t+b)//2)
        break
else:
    sys.exit(1)
PY
            ); then
            if [[ "$xy" == launcher-wait\ * ]]; then
                if [[ ! -e "$tmp/launcher-wait" && ! -e "$out/01-home.png" ]]; then
                    touch "$tmp/launcher-wait"
                    echo "Waiting for Pixel Launcher on cold boot"
                    read -r _ x y <<< "$xy"
                    adb shell input tap "$x" "$y"
                fi
                sleep 1
                continue
            fi
            echo "Found $expression"
            if [[ "$action" == tap ]]; then
                read -r x y <<< "$xy"
                adb shell input tap "$x" "$y"
            fi
            return 0
        fi
        sleep 1
    done
    echo "Expected control missing: $expression" >&2
    if [[ -s "$tmp/ui.xml" ]]; then grep -oE '(text|content-desc)="[^"]+"' "$tmp/ui.xml" >&2 || true; fi
    return 1
}

# Exercise the private explanation only. Never tap Continue, answer an
# Android permission prompt or grant screen/audio capture on the test device.
cancel_recording_review() {
    local dismiss=$1
    ui 'Record screen' tap
    ui 'Record your screen[?]'
    ui 'Continue'
    if [[ "$dismiss" == back ]]; then
        adb shell input keyevent KEYCODE_BACK
    else
        ui 'Cancel' tap
    fi
    ui 'Record screen'
    adb shell dumpsys activity services "$pkg" > "$tmp/recording-services"
    if grep -Eq 'ServiceRecord.*(RecordingService|FreefallService)' "$tmp/recording-services"; then
        echo 'Canceling the recording review must not start a recording or a live session.' >&2
        exit 1
    fi
}

# The game launches a distinct activity on its own back stack. A draft
# requires a tap, unrelated extras cannot route it, and the Grug hint is local.
game() {
    adb shell am start -W -n "$pkg/io.github.colonelpanic8.freefall.AncestralActivity" \
        -a android.intent.action.VIEW -d "wobot://open?$1" \
        --ez io.github.colonelpanic8.freefall.OPEN_SETTINGS true
}
game 'prompt=Pet%20the%20dog'
ui 'Use these words[?]'
ui 'Pet the dog'
ui 'Use draft' tap
ui 'Thumbs equipped.*0 / 2'
ui 'Pet the dog'
capture 00-game
cancel_recording_review cancel
ui 'Pet the dog'
ui 'Back to Ancestral' tap
game 'panel=settings'
ui 'HOW HARD THINK[?]'
ui 'Done' tap
ui 'Back to Ancestral' tap
game 'grug=0'
ui 'Manager'
ui 'Back to Ancestral' tap
if adb shell dumpsys activity services "$pkg" | grep -q 'ServiceRecord.*FreefallService'; then
    echo 'Opening the game dashboard must not start sharing.' >&2
    exit 1
fi
adb shell am start -W -n "$pkg/io.github.colonelpanic8.freefall.MainActivity"
ui 'Grug'
ui 'Give Wobot hands'
capture 01-home
cancel_recording_review back
ui 'Give Wobot hands'
ui 'Settings' tap
ui 'HOW HARD THINK[?]'
capture 01b-settings
if grep -q 'Start it in Shizuku' "$tmp/ui.xml"; then
    echo 'Settings still points to a separate manager.' >&2
    exit 1
fi
ui 'Done' tap
ui 'Give Wobot hands'
ui 'Grug' tap
ui 'Manager'
capture 02-standard
ui 'Settings' tap
ui 'REASONING EFFORT'
ui 'Done' tap
ui 'Manager'
ui 'Grug' tap
ui 'Tools' tap
ui 'Hands off|Wobot is not running'
capture 03-tools

# Simulate a previous denial. The user must have a path that works without
# notifications, as well as a way to change the decision.
perm=android.permission.POST_NOTIFICATIONS
adb shell pm set-permission-flags "$pkg" "$perm" user-set user-fixed
ui '1 +Pair' tap
ui 'Notifications off'
capture 03b-pair-without-notifications
ui 'Split screen' tap
ui 'Open Wobot and Settings in split screen[.]'
capture 03c-split
ui 'Cancel' tap
ui 'Hands off'
adb shell pm clear-permission-flags "$pkg" "$perm" user-set user-fixed
adb shell pm grant "$pkg" "$perm"
ui '1 +Pair' tap
ui 'Tap Wireless debugging[.].*'
capture 03d-pair
adb shell dumpsys activity services "$pkg" > "$tmp/services"
grep -q 'ServiceRecord.*AdbPairingService' "$tmp/services"
adb shell input keyevent KEYCODE_BACK
ui 'Hands off'


# Use exactly the command displayed under USB startup. This ADB transport
# stays local to the emulator while Wi-Fi is disabled later.
base=$(adb shell pm path "$pkg" | tr -d '\r' | sed -n 's/^package:\(.*\)\/base.apk$/\1/p')
[[ "$base" == /data/app/* && "$base" != *' '* ]]
starter="$base/lib/x86_64/libshizuku.so"
adb shell test -x "$starter"
adb shell "$starter" | tee "$out/start.log"
ui 'Hands work|Wobot is running'
capture 04-started
server=$(adb shell pidof wobot_server | tr -d '\r')
[[ "$server" =~ ^[0-9]+$ ]]
adb shell input keyevent KEYCODE_BACK
ui '.*Tools ready.*'
capture 05-connected

adb shell cmd wifi status | tee "$out/wifi-on.log"
grep -Eqi 'wi-?fi is enabled' "$out/wifi-on.log"
adb shell svc wifi disable
for attempt in {1..12}; do
    adb shell cmd wifi status > "$out/wifi-off.log"
    if grep -Eqi 'wi-?fi is disabled' "$out/wifi-off.log"; then break; fi
    sleep 1
done
cat "$out/wifi-off.log"
grep -Eqi 'wi-?fi is disabled' "$out/wifi-off.log"
# Re-entering Tools triggers a fresh permission query, not a cached UI label.
ui 'Tools' tap
ui 'Hands work|Wobot is running'
capture 06-no-wifi
adb shell input keyevent KEYCODE_BACK
ui '.*Tools ready.*'
[[ $(adb shell pidof wobot_server | tr -d '\r') == "$server" ]]

# Require a real UserService binding after disconnect, without capturing the screen.
ui 'Test hands' tap
ui 'Hands work here'
capture 06b-offline-user-service

draft() {
    adb shell am start -W -a android.intent.action.VIEW -d 'wobot://open?prompt=Check%20my%20draft' -p "$pkg"
    ui 'Use these words\?|Replace your draft\?'
    ui 'Check my draft'
}
draft
capture 07-handoff
adb shell input keyevent KEYCODE_BACK
ui 'Tools'
draft
ui 'Use draft' tap
ui 'Check my draft'
ui 'Clear draft' tap
ui 'Tools'
capture 08-return
if adb shell dumpsys activity services "$pkg" | grep -q 'ServiceRecord.*FreefallService'; then
    echo 'A draft must never start a sharing session.' >&2
    exit 1
fi
ui 'Tools' tap
ui 'Hands work|Wobot is running'
ui 'More options' tap
ui 'Stop phone control' tap
ui 'OK' tap
ui 'Hands off|Wobot is not running'
capture 09-stopped
echo 'Wobot passed launch, recording review and cancellation, Grug, USB start, Wi-Fi loss, draft, Back and Stop.' | tee "$out/result.txt"

# The release should still offer history after Android kills the old process.
adb shell am force-stop "$pkg"
adb shell am start -W -n "$pkg/io.github.colonelpanic8.freefall.MainActivity"
ui 'Grug'
adb shell input swipe 540 1660 540 380 400
ui 'CEO downloads'
ui 'Update All'
ui 'Log .*Request and voice snippets on' tap
ui 'Share all'
ui 'Save request snippets'
ui 'Recent entries.*'
capture 10-history
echo 'Verified dashboard shortcuts and history after process restart.' | tee -a "$out/result.txt"
