#!/usr/bin/env bash
# Run against a clean Android emulator after build.sh. Sign only disposable test copies.
set -euo pipefail
cd "$(dirname "$0")/.."
tools="$ANDROID_HOME/build-tools/35.0.0"
platform="$ANDROID_HOME/platforms/android-35/android.jar"
tmp=$(mktemp -d "$PWD/build/smoke.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,dex,app}
# Compile the tests against the render classes in the target app. Instrumentation
# supplies Android's real org.json implementation, without a remote dependency.
javac -source 8 -target 8 -Xlint:-options -bootclasspath "$platform:$tools/core-lambda-stubs.jar" \
    -d "$tmp/app" android/src/{PlanProtocol,RemoteRender}.java
javac -source 8 -target 8 -Xlint:-options -bootclasspath "$platform:$tools/core-lambda-stubs.jar" \
    -cp "$tmp/app" -d "$tmp/classes" android/tests/{CaptureTest,RemoteRenderTest}.java
"$tools/d8" --min-api 23 --lib "$platform" --classpath "$tmp/app" --output "$tmp/dex" \
    "$tmp"/classes/org/ld0/tabulate/{test/,}*.class
"$tools/aapt2" link --manifest android/tests/AndroidManifest.xml -I "$platform" -o "$tmp/probe.apk"
(cd "$tmp/dex" && zip -q "$tmp/probe.apk" classes.dex)
"$tools/zipalign" -f 4 "$tmp/probe.apk" "$tmp/test.apk"
keytool -genkeypair -alias smoke -keyalg RSA -keysize 2048 -validity 1 -dname CN=Emulator \
    -keystore "$tmp/test.jks" -storepass android -keypass android
for apk in build/tabulate-unsigned.apk "$tmp/test.apk"; do
    "$tools/apksigner" sign --ks "$tmp/test.jks" --ks-pass pass:android --out "$tmp/$(basename "$apk").signed.apk" "$apk"
    adb install -g "$tmp/$(basename "$apk").signed.apk"
done
adb shell am instrument -w org.ld0.tabulate.test/.CaptureTest | tee "$tmp/result.txt"
grep -q 'Tabulate capture passed' "$tmp/result.txt"
