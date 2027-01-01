#!/usr/bin/env bash
# Build the unsigned, zip-aligned APK. The release workflow owns the signing key.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
platform=${ANDROID_JAR:-"$sdk/platforms/android-35/android.jar"}
tools=${BUILD_TOOLS:-"$sdk/build-tools/35.0.0"}
web=${TABULATE_WEB:-"$PWD/web"}
[[ -f "$web/index.html" && -f "$platform" && -x "$tools/aapt2" ]] || {
    echo "Expected Tabulate web assets, Android platform 35 and build-tools 35.0.0." >&2
    exit 1
}
mkdir -p build
tmp=$(mktemp -d "$PWD/build/tmp.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,dex,res/mipmap-xxxhdpi}
cp -R android/res/. "$tmp/res/"
icon="$web/apple-touch-icon.png"
[[ -f "$icon" ]] || icon="$web/icon.png"
cp "$icon" "$tmp/res/mipmap-xxxhdpi/tabulate.png"
mkdir -p "$tmp/res/drawable-nodpi"
cp "$web/icon.png" "$tmp/res/drawable-nodpi/tabulate_tablet.png"
"$tools/aapt2" compile --dir "$tmp/res" -o "$tmp/res.zip"
"$tools/aapt2" link --manifest android/AndroidManifest.xml -I "$platform" \
    -A "$web" -o "$tmp/base.apk" "$tmp/res.zip"
if command -v javac >/dev/null; then compiler=(javac); else compiler=(java -m jdk.compiler/com.sun.tools.javac.Main); fi
"${compiler[@]}" -source 8 -target 8 -Xlint:-options -bootclasspath "$platform:$tools/core-lambda-stubs.jar" \
    -d "$tmp/classes" android/src/*.java
"$tools/d8" --min-api 23 --lib "$platform" --output "$tmp/dex" "$tmp"/classes/org/ld0/tabulate/*.class
(cd "$tmp/dex" && zip -q "$tmp/base.apk" classes.dex)
"$tools/zipalign" -f 4 "$tmp/base.apk" build/tabulate-unsigned.apk
"$tools/zipalign" -c 4 build/tabulate-unsigned.apk
