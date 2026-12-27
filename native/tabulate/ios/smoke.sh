#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
xcrun --sdk macosx swiftc -swift-version 5 -parse-as-library -target "$(uname -m)-apple-macosx12.0" \
    ios/AudioRender.swift ios/tests/RenderCheck.swift -o build/RenderCheck
build/RenderCheck
bash ios/build.sh iphonesimulator
device=$(python3 - <<'PY'
import json, subprocess
devices = json.loads(subprocess.check_output(['xcrun', 'simctl', 'list', 'devices', 'available', '-j']))['devices']
phones = [(tuple(map(int, runtime.split('.iOS-')[1].split('-'))), phone['udid'])
          for runtime, group in devices.items() if '.iOS-' in runtime
          for phone in group if phone['name'].startswith('iPhone')]
if not phones:
    raise SystemExit('Install an iOS Simulator runtime in Xcode first')
print(max(phones,key=lambda x:(x[0][0]==18,x[0]))[1])
PY
)
echo "Starting the iPhone simulator"
xcrun simctl boot "$device" || xcrun simctl list devices booted | grep -F "$device"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" build/Tabulate.app
id=org.ld0.tabulate
data="$(xcrun simctl get_app_container "$device" "$id" data)"
result="$data/Documents/smoke.txt"
rm -f "$result"
xcrun simctl launch --terminate-running-process "$device" "$id" --smoke
for i in {1..60}; do
    if [[ -s "$result" ]]; then
        cat "$result"; echo
        grep -q '^3 notes,' "$result"
        exit 0
    fi
    sleep 1
done
echo 'The bundled app did not return a transcription within 60 seconds.' >&2
exit 1
