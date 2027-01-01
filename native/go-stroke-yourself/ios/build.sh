#!/bin/bash
# Device archive only. The family workflow provisions and signs it separately.
set -euo pipefail
cd "$(dirname "$0")/../../.."
src=native/go-stroke-yourself/ios
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
app="$work/Payload/GoStrokeYourself.app"
mkdir -p "$app"
python3 "$src/bundle.py" "$app/web"
cp "$src/Info.plist" "$app/Info.plist"
plutil -replace CFBundleVersion -string "${GITHUB_RUN_NUMBER:-1}" "$app/Info.plist"
plutil -lint "$app/Info.plist"
for size in 60@2x:120 60@3x:180 76:76 76@2x:152 83@2x:167; do
    sips -s format png -Z "${size#*:}" site/go-stroke-yourself/icon-1024.png \
        --out "$app/Icon${size%:*}.png" >/dev/null
done
xcrun --sdk macosx swiftc -target "$(uname -m)-apple-macosx14.0" -parse-as-library -swift-version 5 \
    "$src/AppUpdate.swift" "$src/CheckUpdates.swift" -o "$work/check-updates"
"$work/check-updates"
xcrun --sdk macosx swiftc -target "$(uname -m)-apple-macosx14.0" -parse-as-library -swift-version 5 \
    "$src/LocalFiles.swift" "$src/CheckFiles.swift" -o "$work/check-files"
"$work/check-files" "$app"
bash "$src/smoke.sh" "$app" "$work"
xcrun --sdk iphoneos swiftc -parse-as-library -swift-version 5 -Osize \
    -target arm64-apple-ios16.4 -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" \
    "$src/GoStrokeYourself.swift" "$src/LocalFiles.swift" "$src/AppUpdate.swift" -o "$app/GoStrokeYourself"
test "$(lipo -archs "$app/GoStrokeYourself")" = arm64
(cd "$work" && zip -q -X -r GoStrokeYourself-unsigned.ipa Payload)
ipa="$work/GoStrokeYourself-unsigned.ipa"
unzip -tq "$ipa"
# The hub publishes each download as a single static asset.
(( $(stat -f%z "$ipa") < 25 * 1024 * 1024 ))
mv "$ipa" "${RUNNER_TEMP:-$PWD}/GoStrokeYourself-unsigned.ipa"
