#!/bin/bash
# Run the same Swift views and app on the newest available iPhone.
set -euo pipefail
src=native/go-stroke-yourself/ios
device=$1
work=$2
sim="$work/Simulator/GoStrokeYourself.app"
mkdir -p "$sim"
cp -R "$device/web" "$sim/web"
cp "$device"/Icon*.png "$device/Info.plist" "$sim/"
plutil -replace CFBundleSupportedPlatforms.0 -string iPhoneSimulator "$sim/Info.plist"
plutil -replace DTPlatformName -string iphonesimulator "$sim/Info.plist"
xcrun --sdk iphonesimulator swiftc -parse-as-library -swift-version 5 \
    -target "$(uname -m)-apple-ios16.4-simulator" -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" \
    "$src/GoStrokeYourself.swift" "$src/LocalFiles.swift" "$src/AppUpdate.swift" -o "$sim/GoStrokeYourself"
codesign --force --sign - "$sim"
phone=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
devices = [(tuple(map(int, runtime.split(".iOS-")[1].split("-"))),
            row["name"] == "iPhone 17 Pro", row["name"], row["udid"])
           for runtime, rows in json.load(sys.stdin)["devices"].items() if ".iOS-" in runtime
           for row in rows if row["name"].startswith("iPhone")]
version, _, name, phone = max(devices)
print("Launch test:",name,"iOS",".".join(map(str, version)),file=sys.stderr)
print(phone)')
xcrun simctl bootstatus "$phone" -b
xcrun simctl install "$phone" "$sim"
id=org.rootenterprise.gostrokeyourself
data=$(xcrun simctl get_app_container "$phone" "$id" data)
result="$data/Documents/launch.txt"
for launch in cold reopen; do
    rm -f "$result"
    xcrun simctl launch --terminate-running-process "$phone" "$id" --check-launch
    for i in {1..65}; do
        if [[ -s "$result" ]] && grep -qx ready "$result"; then break; fi
        sleep 1
    done
    if [[ ! -s "$result" ]] || ! grep -qx ready "$result"; then
        echo "Go Stroke Yourself did not reach the visible app on $launch."
        if [[ -s "$result" ]]; then cat "$result"; fi
        exit 1
    fi
    sleep 2
    xcrun simctl io "$phone" screenshot "$work/$launch.png"
    xcrun --sdk macosx swift "$src/CheckScreen.swift" "$work/$launch.png"
    echo "Verified $launch launch with visible Go Stroke Yourself content and links."
done
