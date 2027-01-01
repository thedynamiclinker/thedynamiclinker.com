#!/bin/bash
# Build and run the unsigned app without any Apple credentials.
set -euo pipefail
src=$(cd "$(dirname "$0")" && pwd)
out=${RUNNER_TEMP:-$PWD}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/icons"
xcrun --sdk macosx swift "$src/Icon.swift" "$work/icons"
xcrun --sdk macosx swiftc -swift-version 5 -parse-as-library -target "$(uname -m)-apple-macosx14.0" \
    "$src/Options.swift" "$src/Tests/OptionsTests.swift" -o "$work/test-options"
"$work/test-options"
bash "$src/MP3/build.sh" "$work/macmp3" "$work/host" macosx
bash "$src/MP3/test.sh" "$work/macmp3"

build_app() {
    local platform=$1 target=$2 app=$3
    local ext="$app/PlugIns/YTDLShare.appex" mp3="$work/$platform-mp3"
    local sdk=$(xcrun --sdk "$platform" --show-sdk-path)
    local slice="$work/runtime/slice"
    mkdir -p "$ext"
    cp "$work"/icons/*.png "$app/"
    cp "$src/Info.plist" "$app/"
    cp "$src/Share.plist" "$ext/Info.plist"
    for info in "$app/Info.plist" "$ext/Info.plist"; do
        plutil -replace CFBundleVersion -string "${GITHUB_RUN_NUMBER:-1}" "$info"
        if [[ "$platform" == iphonesimulator ]]; then
            plutil -replace CFBundleSupportedPlatforms.0 -string iPhoneSimulator "$info"
            plutil -replace DTPlatformName -string iphonesimulator "$info"
        fi
        plutil -lint "$info"
    done
    local swift=(xcrun --sdk "$platform" swiftc -parse-as-library -swift-version 5 -Osize -target "$target" -sdk "$sdk")
    "${swift[@]}" -application-extension -Xlinker -e -Xlinker _NSExtensionMain \
        "$src/Share.swift" "$src/Inbox.swift" "$src/Options.swift" -o "$ext/YTDLShare"
    bash "$src/MP3/build.sh" "$mp3" "$app" "$platform"
    bash "$src/Runtime/prepare.sh" "$work/runtime" "$app" "$platform"
    xcrun --sdk "$platform" clang -target "$target" -isysroot "$sdk" -fobjc-arc -fblocks -Os \
        -F "$slice" -I "$slice/Python.framework/Headers" -c "$src/Runtime/YTDLBridge.m" -o "$work/runtime.o"
    "${swift[@]}" -import-objc-header "$src/Bridge.h" -I "$mp3/include" \
        -F "$slice" -framework Python -framework JavaScriptCore -Xlinker -rpath -Xlinker @executable_path/Frameworks \
        "$src"/{YTDL,Options,Inbox,Downloader}.swift "$src/Tests/Launch.swift" \
        "$src/MP3/MP3.swift" "$mp3/libmp3lame.a" "$work/runtime.o" -o "$app/YTDL"
}

device="$work/Payload/YTDL.app"
build_app iphoneos arm64-apple-ios17.0 "$device"
PYTHONPATH="$device/app" python3 -BS "$src/Runtime/test_engine.py"
test "$(lipo -archs "$device/YTDL")" = arm64
test "$(lipo -archs "$device/PlugIns/YTDLShare.appex/YTDLShare")" = arm64
(cd "$work" && zip -q -X -r YTDL-unsigned.ipa Payload)
ipa="$work/YTDL-unsigned.ipa"
unzip -tq "$ipa"
du -h "$ipa"
(( $(stat -f%z "$ipa") < 95 * 1024 * 1024 ))

sim="$work/Simulator/YTDL.app"
build_app iphonesimulator "$(uname -m)-apple-ios17.0-simulator" "$sim"
for library in "$sim"/Frameworks/*.framework "$sim"/PlugIns/*.appex "$sim"; do
    codesign --force --sign - "$library"
done
phone=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
devices = [(tuple(map(int, runtime.split(".iOS-")[1].split("-"))),
            row["name"] == "iPhone 17 Pro", row["name"], row["udid"])
           for runtime, rows in json.load(sys.stdin)["devices"].items() if ".iOS-" in runtime
           for row in rows if row["name"].startswith("iPhone")]
version, _, name, phone = max(devices)
print("Launch test",name,"iOS",".".join(map(str, version)),file=sys.stderr)
print(phone)')
xcrun simctl bootstatus "$phone" -b
xcrun simctl install "$phone" "$sim"
id=org.rootenterprise.ytdl
data=$(xcrun simctl get_app_container "$phone" "$id" data)
result="$data/Documents/check.txt"
xcrun simctl launch --terminate-running-process "$phone" "$id" --verify-runtime
for i in {1..90}; do
    if [[ -s "$result" ]] && grep -qx ready "$result"; then
        echo "SwiftUI launch, Python, JS, yt-dlp, MP3 and duplicate handling passed."
        mv "$ipa" "$out/"
        exit 0
    fi
    if [[ -s "$result" ]] && grep -q '^Test failed' "$result"; then break; fi
    sleep 1
done
echo "YTDL did not pass the iPhone launch test."
if [[ -s "$result" ]]; then cat "$result"; fi
exit 1
