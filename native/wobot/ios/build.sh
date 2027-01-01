#!/bin/bash
# Build on a clean hosted Mac. No Apple identity or pairing record is needed.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
upstream="$work/mobile-dive"
revision=bef38f141ced1b81f2e3dc215d571140e64e5d50
export HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1
if [[ -z ${DEVELOPER_DIR:-} && -d /Applications/Xcode_27.3.app/Contents/Developer ]]; then
    export DEVELOPER_DIR=/Applications/Xcode_27.3.app/Contents/Developer
fi
xcodebuild -version
xcrun --sdk iphoneos --show-sdk-version | grep -Eq '^27[.](3|[4-9]|[1-9][0-9])([.]|$)' || {
    echo 'Select Xcode 27.3 with its iOS SDK.' >&2; exit 1;
}
if ! xcrun --sdk iphoneos metal --version >/dev/null 2>&1; then
    xcodebuild -downloadComponent MetalToolchain
fi
command -v xcodegen >/dev/null || brew install xcodegen
export RUSTUP_TOOLCHAIN=1.95.0
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal
rustup target add --toolchain "$RUSTUP_TOOLCHAIN" aarch64-apple-ios

git init -q "$upstream"
for turn in 1 2 3; do
    if git -C "$upstream" fetch -q --no-tags --depth=1 https://github.com/PallavAg/mobile-dive.git "$revision"; then
        break
    fi
    if [[ $turn == 3 ]]; then exit 1; fi
    sleep "$((turn * 3))"
done
git -C "$upstream" checkout -q --detach FETCH_HEAD
[[ "$(git -C "$upstream" rev-parse HEAD)" == "$revision" ]]
# Fail closed if the local-only UI or provider lock is missing.
python3 "$here/local.py" "$upstream"
python3 "$here/typeonly.py" "$upstream"
python3 "$here/prepare-local.py" "$upstream"
python3 "$here/family.py" "$upstream"
MACOSX_DEPLOYMENT_TARGET=14.0 xcrun --sdk macosx swiftc -swift-version 5 -parse-as-library "$here/FamilyAccess.swift" "$here/FamilyCatalog.swift" \
    "$here/FamilyCatalogTests.swift" -o "$work/family-tests"
"$work/family-tests"
icon="$upstream/iOS/App/Assets.xcassets/AppIcon.appiconset/Icon.png"
if command -v resvg >/dev/null || brew install resvg; then
    resvg --width 1024 --background '#20282a' "$here/../../../site/wobot/icon.svg" "$icon"
else
    sips -z 1024 1024 "$here/icons/Icon60@3x.png" --out "$icon" >/dev/null
fi

for scale in 1 2 3; do
    sips -Z "$((116 * scale))" "$icon" --out \
        "$upstream/iOS/App/Assets.xcassets/LaunchMark.imageset/Art@${scale}x.png" >/dev/null
done

# Keep upstream's locked Rust graph and pinned CoreAI patch.
(cd "$upstream" && FLIGHT_FETCH_LOCKED=1 bash Tools/prepare.sh)
# Run the same archive and version checks on the host with synthetic IPAs.
# Use the prepared, locked engine. No signing material or device access.
(
    cd "$upstream/build/TestFlight/engine/RoamRun/RoamRunDevice"
    cargo fetch --locked --target "$(rustc -vV | awk '/^host:/ {print $2}')"
    cargo test --lib --locked --offline family_transport::tests
)
stage="$upstream/build/TestFlight/src"
xcodebuild -quiet -project "$stage/MobileDive.xcodeproj" -scheme MobileDive \
    -destination 'generic/platform=iOS' -configuration Release \
    -derivedDataPath "$work/DerivedData" -clonedSourcePackagesDirPath "$work/Packages" \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
mkdir -p "$work/Payload"
app="$work/Payload/Wobot.app"
ditto --norsrc --noextattr "$work/DerivedData/Build/Products/Release-iphoneos/MobileDive.app" "$app"
python3 "$here/prepare-local.py" --verify "$app"
(cd "$work" && zip -q -X -r Wobot-unsigned.ipa Payload)
ipa="$work/Wobot-unsigned.ipa"
unzip -tq "$ipa"
bytes=$(stat -f%z "$ipa")
echo "Wobot device archive: $bytes bytes"
(( bytes < 100 * 1024 * 1024 )) || { echo "Archive exceeds the COO package limit." >&2; exit 1; }
mv "$ipa" Wobot-unsigned.ipa
