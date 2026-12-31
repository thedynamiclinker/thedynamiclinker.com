#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
app="$work/Payload/Wobot.app"
mkdir -p "$app"
python3 ios/prepare.py "$work"
xcrun --sdk iphoneos swiftc -swift-version 5 -parse-as-library -target arm64-apple-ios16.0 \
    -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" -Osize \
    ios/Wobot.swift ios/ReadAloud.swift "$work/PlanBridge.swift" ../tabulate/ios/LoopbackSignIn.swift -o "$app/Wobot"
xcrun --sdk iphoneos ibtool --compile "$app/LaunchScreen.storyboardc" --target-device iphone --target-device ipad \
    --minimum-deployment-target 16.0 --module Wobot ../tabulate/ios/LaunchScreen.storyboard
xcrun swift ios/Icon.swift "$app"
plutil -lint "$app/Info.plist"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --strict "$app"
(cd "$work" && zip -qr Wobot-unsigned.ipa Payload)
mv "$work/Wobot-unsigned.ipa" .
unzip -tq Wobot-unsigned.ipa
