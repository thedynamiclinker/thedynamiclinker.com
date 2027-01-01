#!/usr/bin/env bash
# One application, two upstream builds. No signing keys are used by these Gradle jobs.
set -euo pipefail
cd "$(dirname "$0")"
home=$PWD
work=${WOBOT_BUILD:-$(mktemp -d)}
mkdir -p "$work"
work=$(cd "$work" && pwd)
fetch() {
    local name=$1 rev=$2 root="$work/$3"
    git init -q "$root"
    git -C "$root" fetch -q --depth 1 "https://github.com/$name.git" "$rev"
    git -C "$root" checkout --quiet --detach FETCH_HEAD
    test "$(git -C "$root" rev-parse HEAD)" = "$rev"
}
fetch colonelpanic8/freefall cb284a88fc5c57250c62a48f1bab03c9db11e91e Freefall
fetch RikkaApps/Shizuku b844bc491f1790c72328e1a8e5b2349f8978f0ea Shizuku
fetch RikkaApps/Shizuku-API a27f6e4151ba7b39965ca47edb2bf0aeed7102e5 Shizuku/api
python3 "$home/manager.py" "$work/Shizuku"
sed -i "s/29.0.13113456/29.0.14206865/g" "$work/Shizuku/build.gradle"
python3 "$home/phone.py" "$work/Freefall"
python3 "$home/recording_audio.py" "$work/Freefall/android/app/src/main/assets"
export WOBOT_DIR="$work/Shizuku/out/wobot"
export FREEFALL_VERSION_CODE=11 FREEFALL_VERSION_NAME=0.5.2
sdk="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
"$sdk" "platforms;android-36" "build-tools;36.0.0" "cmake;3.31.6" "ndk;29.0.14206865" "platforms;android-37.1" "build-tools;37.0.0"
cd "$work/Shizuku"
bash gradlew --no-daemon --max-workers=3 :manager:exportWobot
test -s "$WOBOT_DIR/wobot.gradle"
cd "$work/Freefall/android"
bash gradlew --no-daemon --no-configuration-cache --max-workers=3 :app:assembleRelease :wear:assembleRelease \
    :app:testReleaseUnitTest --tests '*SkydiveAgentTest'
cp app/build/outputs/apk/release/app-release-unsigned.apk "$home/Wobot.apk"
cp wear/build/outputs/apk/release/wear-release-unsigned.apk "$home/Wobot-Wear.apk"
"$ANDROID_HOME/build-tools/37.0.0/aapt" dump badging "$home/Wobot.apk" | grep -E '^package:|^launchable-activity:'
unzip -l "$home/Wobot.apk" > "$work/assets"
grep -E 'lib/arm64-v8a/(libadb|libshizuku|libwobot)|assets/licenses/' "$work/assets"
