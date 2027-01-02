#!/usr/bin/env bash
# Package the same local games as the standalone site. Only the release job signs.
set -euo pipefail
cd "$(dirname "$0")/../.."
app=native/abc-house
source_root=${ANCESTRAL_SOURCE:-ancestral}
if [[ -z ${ANCESTRAL_SOURCE:-} && ! -d ancestral/app ]]; then source_root=../ancestral; fi
updater="$source_root/app/src/main/java/org/rootenterprise/ancestral/LuTubeUpdates.java"
[[ -f "$updater" ]] || { echo "Set ANCESTRAL_SOURCE to the pinned Ancestral checkout." >&2; exit 1; }
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
platform=${ANDROID_JAR:-"$sdk/platforms/android-35/android.jar"}
tools=${BUILD_TOOLS:-"$sdk/build-tools/35.0.0"}
[[ -f "$platform" && -x "$tools/aapt2" ]] || {
    echo "Set ANDROID_HOME with platform 35 and build-tools 35.0.0." >&2
    exit 1
}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,dex,assets,res/mipmap-xxxhdpi}
node "$app/bundle.mjs" "$tmp/assets"
test -s "$tmp/assets/abc-house/index.html"
cp -R "$app/res/." "$tmp/res/"
cp site/abc-house/icon-192.png "$tmp/res/mipmap-xxxhdpi/abc_house.png"
mkdir -p "$tmp/res/drawable-nodpi"
cp site/abc-house/icon-512.png "$tmp/res/drawable-nodpi/house_tablet.png"
"$tools/aapt2" compile --dir "$tmp/res" -o "$tmp/res.zip"
"$tools/aapt2" link -I "$platform" --manifest "$app/AndroidManifest.xml" \
    -A "$tmp/assets" -o "$tmp/base.apk" "$tmp/res.zip"
if command -v javac >/dev/null; then compiler=(javac); else compiler=(java -m jdk.compiler/com.sun.tools.javac.Main); fi
"${compiler[@]}" -source 8 -target 8 -Xlint:-options -bootclasspath "$platform:$tools/core-lambda-stubs.jar" \
    -d "$tmp/classes" "$app"/src/*.java "$updater"
"$tools/d8" --min-api 26 --lib "$platform" --output "$tmp/dex" \
    "$tmp"/classes/org/ld0/abchouse/*.class "$tmp"/classes/org/rootenterprise/ancestral/LuTubeUpdates*.class
(cd "$tmp/dex" && zip -q -X "$tmp/base.apk" classes.dex)
"$tools/zipalign" -f 4 "$tmp/base.apk" "$app/ABC-House.apk"
"$tools/zipalign" -c 4 "$app/ABC-House.apk"
