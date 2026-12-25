#!/usr/bin/env bash
# Boot the emulator for all subsequent steps of this GitHub job.
set -euo pipefail
sdk="${ANDROID_HOME:?Android SDK required}"
avd=touchris
image='system-images;android-35;google_apis;x86_64'
log="$RUNNER_TEMP/touchris-android-evidence"
mkdir -p "$log"
sudo chmod a+rw /dev/kvm
"$sdk/cmdline-tools/latest/bin/sdkmanager" --install platform-tools emulator "$image"
echo no | "$sdk/cmdline-tools/latest/bin/avdmanager" create avd --name "$avd" --device pixel_6 --package "$image" --force
adb start-server
nohup "$sdk/emulator/emulator" -avd "$avd" -port 5554 -no-window -no-audio -no-boot-anim \
  -no-snapshot -gpu swiftshader_indirect -camera-back none -camera-front none -cores 2 \
  > "$log/emulator.log" 2>&1 < /dev/null &
export ANDROID_SERIAL=emulator-5554
echo "ANDROID_SERIAL=$ANDROID_SERIAL" >> "$GITHUB_ENV"
timeout 180 adb wait-for-device
for ((i=0; i<120; i++)); do
  [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] && break
  sleep 2
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell settings put system screen_off_timeout 1800000
adb shell svc power stayon true
for key in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global "$key" 0; done
adb install -r releases/android/touchris-2.apk
adb shell am start -W -n org.ld0.lanternduel/.LanternActivity
