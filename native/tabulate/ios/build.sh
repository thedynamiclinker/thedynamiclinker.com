#!/bin/bash
# On macOS with Xcode. The device package still requires personal signing.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk=${1:-iphoneos}
case "$sdk" in
    iphoneos) platform=iPhoneOS; arch=arm64; min=12.0; target=arm64-apple-ios12.0 ;;
    iphonesimulator) platform=iPhoneSimulator; arch=$(uname -m); min=15.0; target="$arch-apple-ios15.0-simulator" ;;
    *) echo "Expected iphoneos or iphonesimulator" >&2; exit 2 ;;
esac
web=${TABULATE_WEB:-"$PWD/web"}
test -s "$web/index.html"
test -s "$web/pitch.js"
mkdir -p build
tmp=$(mktemp -d "$PWD/build/ios.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
app="$tmp/Payload/Tabulate.app"
mkdir -p "$app"
ditto --norsrc "$web" "$app/web"
cp ios/Info.plist "$app/Info.plist"
plutil -replace CFBundleSupportedPlatforms -json "[\"$platform\"]" "$app/Info.plist"
plutil -replace MinimumOSVersion -string "$min" "$app/Info.plist"
plutil -insert DTPlatformName -string "$sdk" "$app/Info.plist"
plutil -lint "$app/Info.plist"
icon="$web/icon.png"
[[ -f "$icon" ]] || icon="$web/apple-touch-icon.png"
for pair in 60@2x:120 60@3x:180 76:76 76@2x:152 83@2x:167; do
    sips -s format png -Z "${pair#*:}" "$icon" --out "$app/Icon${pair%:*}.png" >/dev/null
done
xcrun --sdk "$sdk" ibtool --compile "$app/LaunchScreen.storyboardc" --target-device iphone --target-device ipad \
    --minimum-deployment-target "$min" --module Tabulate ios/LaunchScreen.storyboard
xcrun --sdk "$sdk" clang -target "$target" -isysroot "$(xcrun --sdk "$sdk" --show-sdk-path)" \
    -fobjc-arc -fblocks -Os -Wall -Wno-deprecated-declarations -Werror=implicit-function-declaration \
    -framework UIKit -framework CoreGraphics -framework WebKit -framework AVFoundation -framework Foundation \
    ios/Tabulate.m -o "$app/Tabulate"
test "$(lipo -archs "$app/Tabulate")" = "$arch"
framework="$app/Frameworks/TabulateAccount.framework"
mkdir -p "$framework"
cp ios/AccountInfo.plist "$framework/Info.plist"
plutil -replace CFBundleSupportedPlatforms -json "[\"$platform\"]" "$framework/Info.plist"
planTarget="${target/ios12.0/ios15.0}"
xcrun --sdk "$sdk" swiftc -swift-version 5 -parse-as-library -emit-library -module-name TabulateAccount \
    -target "$planTarget" -sdk "$(xcrun --sdk "$sdk" --show-sdk-path)" -Osize \
    -Xlinker -install_name -Xlinker @rpath/TabulateAccount.framework/TabulateAccount \
    ios/TabulateAccount.swift ios/LoopbackSignIn.swift ios/PlanBridge.swift ios/AudioRender.swift -o "$framework/TabulateAccount"
codesign --force --sign - --timestamp=none "$framework"
codesign --verify --strict "$framework"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --strict "$app"
if [[ "$sdk" = iphoneos ]]; then
    ( cd "$tmp" && zip -qr Tabulate-unsigned.ipa Payload )
    mv -f "$tmp/Tabulate-unsigned.ipa" build/
    unzip -tq build/Tabulate-unsigned.ipa
    shasum -a 256 build/Tabulate-unsigned.ipa
else
    ditto --norsrc "$app" build/Tabulate.app
fi
