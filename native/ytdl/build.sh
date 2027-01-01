#!/usr/bin/env bash
# Build the unsigned, zip-aligned APK. Signing belongs to the release workflow.
set -euo pipefail
output=$(realpath -m "${1:?Pass the APK output path}")
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
platform=${ANDROID_JAR:-"$sdk/platforms/android-35/android.jar"}
tools=${BUILD_TOOLS:-"$sdk/build-tools/35.0.0"}
cache=${YTDL_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/ytdl}
mkdir -p "$cache" "$(dirname "$output")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,dex,tests}

compiler=(java -m jdk.compiler/com.sun.tools.javac.Main)
"${compiler[@]}" -source 8 -target 8 -Xlint:-options -encoding UTF-8 -d "$tmp/tests" \
    src/Options.java src/YouTube.java src/DownloadIssue.java tests/OptionsTest.java tests/YouTubeTest.java
java -ea -cp "$tmp/tests" org.rootenterprise.ytdl.OptionsTest
java -ea -cp "$tmp/tests" org.rootenterprise.ytdl.YouTubeTest

fetch() {
    local dest="$cache/$1" hash=$2 url=$3
    if ! echo "$hash  $dest" | sha256sum --check --status 2>/dev/null; then
        curl -fsSL --retry 3 --proto '=https' "$url" -o "$tmp/$1"
        echo "$hash  $tmp/$1" | sha256sum --check
        mv "$tmp/$1" "$dest"
    fi
}

aar=https://repo.maven.apache.org/maven2/io/github/junkfood02/youtubedl-android
whl=https://files.pythonhosted.org/packages
fetch library.aar 579b5fb480892b1abc2b218c2089699d52759cc8d7ba256bf876453f0365faef \
    "$aar/library/0.18.1/library-0.18.1.aar"
fetch ffmpeg.aar 0a87ffa6cf912b0fe76c1a99b9107f543ee2f247935fae2c71f0822eb7bc5f49 \
    "$aar/ffmpeg/0.18.1/ffmpeg-0.18.1.aar"
fetch ytdlp.whl 76b13e5485f34841bf10807be1103bb9d8e0551c0aef9aedbfd0e8eb69d9d974 \
    "$whl/c8/b0/648ddb4e9c0a03af66f85e363f8034def1ca281c48e73118238e00676299/yt_dlp-2026.12.12-py3-none-any.whl"
fetch ejs.whl 26645e3c6ef8cf9fe1ecd99fbbc56c4e2571ee00d0e405bf042b8ceeed55659b \
    "$whl/96/5b/283da7401a1450e3da44781dc95c6877ffb66769094e4cccf2a3f5443a66/yt_dlp_ejs-0.9.0-py3-none-any.whl"
fetch certifi.whl 7422df25243767b9877031a2248cb14d09ddac9beee846f4cef3d5c9191d488f \
    "$whl/6d/39/5eec3296860b94ac20bb8ed807725b88f6adfab3f343df592afd975f5f86/certifi-2026.11.20-py3-none-any.whl"

PYTHONPATH="$cache/ytdlp.whl:$cache/ejs.whl" python3 -S -B tests/test_session.py

# The five WebP libraries in FFmpeg 0.18.1 were built for 4 KB pages.
fetch webp.deb 8ba7fcfadd1a9957a7632c6407d6ef3e41d34dbd96a41769b245592ed4559045 \
    "https://packages.termux.dev/apt/termux-main/pool/main/libw/libwebp/libwebp_1.6.0.0.0.1%2Breally1.6.0_aarch64.deb"
dpkg-deb -x "$cache/webp.deb" "$tmp/webp"

"$tools/aapt2" compile --dir res -o "$tmp/res.zip"
"$tools/aapt2" link --manifest AndroidManifest.xml -I "$platform" --java "$tmp" \
    -o "$tmp/base.apk" "$tmp/res.zip"
"${compiler[@]}" -source 8 -target 8 -encoding UTF-8 -Xlint:-options \
    -bootclasspath "$platform:$tools/core-lambda-stubs.jar" \
    -d "$tmp/classes" src/*.java "$tmp/org/rootenterprise/ytdl/R.java"
"$tools/d8" --min-api 29 --lib "$platform" --output "$tmp/dex" \
    "$tmp"/classes/org/rootenterprise/ytdl/*.class
python3 package.py "$tmp" "$cache"
"$tools/zipalign" -f 4 "$tmp/base.apk" "$output"
"$tools/zipalign" -c 4 "$output"
"$tools/aapt" dump badging "$output" | grep -E '^package:|^native-code:|^launchable-activity:'
