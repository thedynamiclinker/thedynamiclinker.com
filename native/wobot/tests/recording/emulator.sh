#!/usr/bin/env bash
# Opt-in Android 15 integration test on the workflow's new, signed-out Pixel.
# No grants via appops. Exercise Android's visible picker on the disposable AVD.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
# Reuse the emulator-only safeguards, disposable key, UI driver and EXIT cleanup.
source native/wobot/smoke.sh "$@"
[[ $(adb shell getprop ro.build.version.sdk | tr -d '\r') == 35 ]]
[[ $(adb shell dumpsys account | grep -c 'Account {name=' || :) == 0 ]]
[[ ! $(adb shell 'ls /sdcard/Movies/Wobot/*.mp4 2>/dev/null || true') ]]
adb shell am start -W -n "$pkg/io.github.colonelpanic8.freefall.MainActivity"

# Match only the exact permission controller or SystemUI sheet. No pixel guesses.
system_tap() {
    python3 - "$tmp/ui.xml" "$1" "$2" <<'PY'
import re, subprocess, sys, time
from xml.etree import ElementTree as ET
path, target, caption = sys.argv[1:]
for attempt in range(8):
    time.sleep(0.6)
    try:
        subprocess.run(['adb','shell','uiautomator','dump','/sdcard/wobot-system.xml'], check=True, timeout=15)
        xml = subprocess.check_output(['adb','exec-out','cat','/sdcard/wobot-system.xml'])
        open(path, 'wb').write(xml)
        nodes = list(ET.fromstring(xml).iter('node'))
    except (ET.ParseError, subprocess.SubprocessError):
        continue
    visible = [n.get('text','') for n in nodes if n.get('text')]
    print(target, visible)
    if target == 'permission':
        if any(n.get('package') == 'com.android.systemui' and 'Wobot' in n.get('text','') for n in nodes):
            sys.exit(0)
        packages = ('com.android.permissioncontroller','com.google.android.permissioncontroller')
    else:
        packages = ('com.android.systemui',)
    if target != 'menu' and not any('Wobot' in text for text in visible):
        continue
    if target == 'choose' and 'Entire screen' in visible:
        sys.exit(0)
    if target == 'start' and 'Entire screen' not in visible:
        continue
    for n in nodes:
        if n.get('package') not in packages or n.get('enabled') != 'true':
            continue
        if not re.fullmatch(caption, n.get('text',''), re.I): continue
        l,t,r,b = map(int, re.findall(r'-?\d+', n.get('bounds')))
        if r <= l or b <= t: continue
        subprocess.run(['adb','shell','input','tap',str((l+r)//2),str((t+b)//2)], check=True)
        sys.exit(0)
sys.exit('Did not find expected Android dialog: ' + target)
PY
}

ui 'Record screen' tap
ui 'Continue' tap
system_tap permission 'While using the app|Only this time'
system_tap cancel 'Cancel|Don.t allow'
ui 'Record screen'
[[ ! $(adb shell 'ls /sdcard/Movies/Wobot/*.mp4 2>/dev/null || true') ]]
ui 'Record screen' tap
ui 'Continue' tap
system_tap permission 'While using the app|Only this time'
system_tap choose 'A single app|One app'
if ! grep -q 'text="Entire screen"' "$tmp/ui.xml"; then system_tap menu 'Entire screen'; fi
system_tap start 'Start|Start now|Share screen'
ui 'Stop recording'
capture 10-recording
ui 'Settings' tap
ui 'Done' tap
ui 'Stop recording' tap
ui 'Play video'
ui 'Share video'
capture 11-saved
movie=$(adb shell 'ls /sdcard/Movies/Wobot/*.mp4' | tr -d '\r')
[[ "$movie" =~ ^/sdcard/Movies/Wobot/Wobot-[0-9]+\.mp4$ ]]
adb pull "$movie" "$tmp/test.mp4"
python3 - "$tmp/test.mp4" <<'PY'
import pathlib, sys
data = pathlib.Path(sys.argv[1]).read_bytes()
assert len(data) > 20000 and data[4:8] == b'ftyp'
assert all(tag in data for tag in [b'mdat', b'moov', b'avc1', b'mp4a', b'soun', b'vide'])
print('PASS Android picker cancel, grant, recording, stop, play/share controls, local AVC/AAC movie', len(data))
PY
if command -v ffprobe >/dev/null; then
    ffprobe -v error -show_entries stream=codec_name,duration,nb_frames "$tmp/test.mp4"
fi
