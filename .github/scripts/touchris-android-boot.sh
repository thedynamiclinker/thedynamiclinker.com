#!/usr/bin/env bash
# Boot the emulator for all subsequent steps of this GitHub job.
set -euo pipefail
sdk="${ANDROID_HOME:?Android SDK required}"
export PATH="$sdk/platform-tools:$sdk/emulator:$PATH"
printf '%s\n' "$sdk/platform-tools" "$sdk/emulator" >> "$GITHUB_PATH"
export ANDROID_USER_HOME="$RUNNER_TEMP/touchris-android-user"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
printf 'ANDROID_USER_HOME=%s\nANDROID_EMULATOR_HOME=%s\nANDROID_AVD_HOME=%s\n' \
  "$ANDROID_USER_HOME" "$ANDROID_EMULATOR_HOME" "$ANDROID_AVD_HOME" >> "$GITHUB_ENV"
mkdir -p "$ANDROID_AVD_HOME"
avd=touchris
device="$ANDROID_AVD_HOME/$avd.avd"
image='system-images;android-35;google_apis;x86_64'
log="$RUNNER_TEMP/touchris-android-evidence"
mkdir -p "$log"
sudo chmod a+rw /dev/kvm
"$sdk/cmdline-tools/latest/bin/sdkmanager" --install platform-tools "$image"
archive="$RUNNER_TEMP/emulator-linux_x64-15004761.zip"
curl -fL --retry 3 --retry-all-errors --max-time 160 -o "$archive" \
  https://dl.google.com/android/repository/emulator-linux_x64-15004761.zip
echo "58bfdf0572f06ec007a7287154cdc6b2ebfea947d07a1e26a0f6b5e1a39e9191  $archive" | sha256sum -c
mkdir -p "$RUNNER_TEMP/touchris-pinned-sdk"
unzip -q "$archive" -d "$RUNNER_TEMP/touchris-pinned-sdk"
emulator="$RUNNER_TEMP/touchris-pinned-sdk/emulator/emulator"
# The 36.x desktop launcher needs libpulse even for a version check. Use its
# headless executable for every operation and validate the actual shared objects.
if ! dpkg-query -W -f='${Status}\n' libpulse0 libx11-6 2>/dev/null | grep -Fxc 'install ok installed' | grep -qx 2; then
  sudo apt-get -qq update
  sudo apt-get -qq install --no-install-recommends -y libpulse0 libx11-6
fi
emudir="$(dirname "$emulator")"
LD_LIBRARY_PATH="$emudir/lib64:$emudir/lib64/qt/lib" \
  ldd "$emudir/qemu/linux-x86_64/qemu-system-x86_64-headless" > "$log/loader.txt"
if grep -F 'not found' "$log/loader.txt"; then exit 1; fi
"$emulator" -no-window -version
echo no | "$sdk/cmdline-tools/latest/bin/avdmanager" create avd \
  --name "$avd" --device pixel_6 --package "$image" --path "$device" --force
test -s "$device/config.ini"
# Keep software framebuffers and the guest heap small for a hosted runner.
sed -i -E '/^(hw.lcd.(height|width|density)|hw.ramSize|vm.heapSize)[[:space:]]*=/d' "$device/config.ini"
printf '%s\n' 'hw.lcd.width=720' 'hw.lcd.height=1280' 'hw.lcd.density=280' \
  'hw.ramSize=2048' 'vm.heapSize=192' >> "$device/config.ini"
# The SDK command-line tools and emulator can select different user config roots.
# Anchor the AVD descriptor in the exact directory the emulator will search.
printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$device" > "$ANDROID_AVD_HOME/$avd.ini"
"$emulator" -no-window -list-avds | tee "$log/avds.txt"
grep -Fx "$avd" "$log/avds.txt"
adb start-server
# Keep the emulator in its own service across Actions steps and record its exit status.
unit=touchris-android-emulator
sudo systemd-run --unit="$unit" --uid="$(id -u)" --gid="$(id -g)" --service-type=exec \
  --setenv="HOME=$HOME" --setenv="PATH=$PATH" --setenv="ANDROID_HOME=$sdk" \
  --setenv="ANDROID_USER_HOME=$ANDROID_USER_HOME" --setenv="ANDROID_AVD_HOME=$ANDROID_AVD_HOME" \
  --setenv="ANDROID_EMULATOR_HOME=$ANDROID_EMULATOR_HOME" \
  --property="StandardOutput=append:$log/emulator.log" --property=StandardError=inherit \
  "$emulator" -avd "$avd" -port 5554 -no-window -no-audio -no-boot-anim \
  -no-snapshot -gpu lavapipe -feature -Vulkan -cores 2 -memory 2048 \
  -camera-back none -camera-front none
export ANDROID_SERIAL=emulator-5554
echo "ANDROID_SERIAL=$ANDROID_SERIAL" >> "$GITHUB_ENV"
for ((i=0; i<90; i++)); do
  if ! systemctl is-active --quiet "$unit"; then tail -80 "$log/emulator.log"; exit 1; fi
  if [[ "$(adb get-state 2>/dev/null || true)" == device ]]; then break; fi
  sleep 2
done
if [[ "$(adb get-state 2>/dev/null || true)" != device ]]; then tail -80 "$log/emulator.log"; exit 1; fi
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
# Install the previous production release first; Android must accept the new package as an update.
previous_commit=cc1aac618c42823d35a1a58765d3a04b6c0e7342
git fetch --quiet --no-tags --depth=1 origin "$previous_commit"
git show "$previous_commit:releases/android/touchris-2.apk" > "$RUNNER_TEMP/touchris-1.0.4.apk"
echo "730dcceb36dccb2399e4ff058a168114865e6b6f983ad52367912d280aaae9a9  $RUNNER_TEMP/touchris-1.0.4.apk" | sha256sum -c
adb install "$RUNNER_TEMP/touchris-1.0.4.apk"
adb install -r releases/android/touchris-2.apk
adb shell am start -W -n org.ld0.lanternduel/.LanternActivity
