#!/usr/bin/env bash
# Build only the unsigned, aligned APK. Release credentials stay on the isolated publisher.
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$src/../../.." && pwd)"
web="${TOUCHRIS_WEB:-$root/site/yhwh/ios/touchris-2}"
dest="${1:?Pass an output path for the unsigned APK}"
: "${ANDROID_JAR:=${ANDROID_HOME:?Set ANDROID_HOME or ANDROID_JAR}/platforms/android-35/android.jar}"
: "${BUILD_TOOLS:=${ANDROID_HOME:?Set ANDROID_HOME or BUILD_TOOLS}/build-tools/35.0.0}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,dex,assets/game,res/drawable-nodpi} "$(dirname "$dest")"
cp -R "$web/." "$tmp/assets/game/"
cp -R "$src/res/." "$tmp/res/"
cp "$web/icon-192.png" "$tmp/res/drawable-nodpi/lantern.png"
"$BUILD_TOOLS/aapt2" compile --dir "$tmp/res" -o "$tmp/res.zip"
"$BUILD_TOOLS/aapt2" link -I "$ANDROID_JAR" --manifest "$src/AndroidManifest.xml" \
  -A "$tmp/assets" -o "$tmp/base.apk" "$tmp/res.zip"
main="$src/src/org/ld0/lanternduel/LanternActivity.java"
boot="$ANDROID_JAR:$BUILD_TOOLS/core-lambda-stubs.jar"
if [[ -n ${ECJ_JAR:-} ]]; then
  java -jar "$ECJ_JAR" -1.8 -proc:none -bootclasspath "$boot" -d "$tmp/classes" "$main"
else
  javac -source 8 -target 8 -bootclasspath "$boot" -d "$tmp/classes" "$main"
fi
mapfile -t classes < <(find "$tmp/classes" -name '*.class' | sort)
if [[ -n ${R8_JAR:-} ]]; then
  java -cp "$R8_JAR" com.android.tools.r8.D8 --min-api 26 --lib "$ANDROID_JAR" --output "$tmp/dex" "${classes[@]}"
else
  "$BUILD_TOOLS/d8" --min-api 26 --lib "$ANDROID_JAR" --output "$tmp/dex" "${classes[@]}"
fi
(cd "$tmp/dex" && zip -q "$tmp/base.apk" classes.dex)
"$BUILD_TOOLS/zipalign" -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
"$BUILD_TOOLS/zipalign" -c 4 "$tmp/aligned.apk"
install -m 644 "$tmp/aligned.apk" "$dest"
