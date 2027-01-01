#!/usr/bin/env bash
# Reuse the signed app's original identity. Never provision a replacement in a build.
set -euo pipefail
umask 077
export TZ=UTC LC_ALL=C
app=$(cd "$(dirname "$0")" && pwd)
site=$(cd "$app/../../../site" && pwd)
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
[[ -f "$platform" && -x "$tools/aapt2" ]] || {
    echo 'Set ANDROID_HOME with SDK platform 35 and build tools 35.0.0.' >&2
    exit 1
}
output=${OUTPUT_APK:-"$app/BTS-House.apk"}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,dex,assets,res/drawable-nodpi}
cp -R "$app/res/." "$tmp/res/"
cp "$site/bts-house/icon-512.png" "$tmp/res/drawable-nodpi/icon_bts.png"
python3 "$app/bundle.py" "$tmp/assets"
"$tools/aapt2" compile --dir "$tmp/res" -o "$tmp/res.zip"
"$tools/aapt2" link -o "$tmp/base.apk" -I "$platform" --manifest "$app/AndroidManifest.xml" \
    -A "$tmp/assets" "$tmp/res.zip"
if command -v javac >/dev/null; then compiler=(javac); else compiler=(java -m jdk.compiler/com.sun.tools.javac.Main); fi
"${compiler[@]}" -source 8 -target 8 -Xlint:-options -bootclasspath "$platform" \
    -classpath "$platform:$tools/core-lambda-stubs.jar" -d "$tmp/classes" "$app"/src/*.java
"$tools/d8" --lib "$platform" --min-api 26 --output "$tmp/dex" \
    "$tmp"/classes/org/rootenterprise/btshouse/offline/*.class
(cd "$tmp/dex" && touch -t 198001010000 classes.dex && zip -q -X ../base.apk classes.dex)
"$tools/zipalign" -f -p 4 "$tmp/base.apk" "$tmp/aligned.apk"
if [[ -n "${BTS_SIGNING_DIR:-}" ]]; then
    "$tools/apksigner" sign --ks "$BTS_SIGNING_DIR/bts-house.p12" --ks-key-alias house \
        --ks-pass file:"$BTS_SIGNING_DIR/password" --v4-signing-enabled false \
        --out "$tmp/BTS-House.apk" "$tmp/aligned.apk"
    "$tools/apksigner" verify --print-certs "$tmp/BTS-House.apk" > "$tmp/certs"
    grep -Fxq 'Signer #1 certificate SHA-256 digest: c319c3c9bffa8814620406a02d516d5e8ad9726391cacd156d31dd941d6da1c3' "$tmp/certs"
    echo "Verified original BTS House signer."
else
    echo "Unsigned test build. Set BTS_SIGNING_DIR outside Git for a release."
    mv "$tmp/aligned.apk" "$tmp/BTS-House.apk"
fi
"$tools/zipalign" -c 4 "$tmp/BTS-House.apk"
"$tools/aapt" dump badging "$tmp/BTS-House.apk" > "$tmp/badging"
grep -E '^(package|sdkVersion|targetSdkVersion|uses-permission):' "$tmp/badging"
grep -Fq "package: name='org.rootenterprise.btshouse.offline'" "$tmp/badging"
[[ $(grep '^uses-permission' "$tmp/badging") == "uses-permission: name='android.permission.INTERNET'" ]]
python3 "$app/bundle.py" "$tmp/assets" "$tmp/BTS-House.apk"
mv "$tmp/BTS-House.apk" "$output"
sha256sum "$output"
