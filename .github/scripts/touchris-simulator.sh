#!/usr/bin/env bash
set -euo pipefail
cd "${1:?Pass the directory containing TouchRis2.xcodeproj}"
work="$RUNNER_TEMP/touchris-smoke"
screens="$RUNNER_TEMP/touchris-screens"
mkdir -p "$work" "$screens"

# Use a Pro simulator so the screenshot's three pixels per point match HID coordinates.
phone=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
devices = [d for runtime, ds in json.load(sys.stdin)["devices"].items() if ".iOS-" in runtime
             for d in ds if d["name"].startswith("iPhone") and " Pro" in d["name"]]
print(next((d for d in devices if d["state"] == "Booted"), devices[0])["udid"])
')
xcrun simctl bootstatus "$phone" -b

collect_diagnostics() {
  local status=$? file
  if [ "$status" -eq 0 ]; then return; fi
  set +e
  echo "Collecting TouchRis launch diagnostics after exit $status."
  # CrashReporter writes to either host or device on different simulator runtimes.
  for path in "$HOME/Library/Logs/DiagnosticReports" \
              "$HOME/Library/Developer/CoreSimulator/Devices/$phone/data/Library/Logs/CrashReporter"; do
    if [ -d "$path" ]; then
      find "$path" -maxdepth 3 -type f -name 'TouchRis2*' -exec cp {} "$screens/" \;
    fi
  done
  xcrun simctl spawn "$phone" log show --last 5m --style compact --info \
    --predicate 'process == "TouchRis2" OR eventMessage CONTAINS[c] "org.ld0.lanternduel" OR eventMessage CONTAINS[c] "TouchRis2"' \
    >"$screens/launch-system.log" 2>&1
  xcrun simctl spawn "$phone" launchctl list | awk '/TouchRis2|lanternduel/' >"$screens/launch-processes.log"
  tail -45 "$screens/app.stderr.log" "$screens/launch-system.log" 2>/dev/null
  python3 - "$screens" <<'PYCRASH'
import json, pathlib, sys
for file in pathlib.Path(sys.argv[1]).glob('*.ips'):
    try:
        _, body = file.read_text().split('\n', 1)
        crash = json.loads(body)
        print(file.name, crash.get('exception'), crash.get('termination'), crash.get('asi'))
        for thread in crash.get('threads', []):
            if thread.get('triggered'):
                print([(frame.get('symbol'),frame.get('imageOffset')) for frame in thread.get('frames', [])[:15]])
    except (OSError, ValueError):
        pass
PYCRASH
  return "$status"
}
trap collect_diagnostics EXIT


# AXe provides individual HID taps on CoreSimulator without requiring an XCTest session.
curl --fail --location --retry 3 --output "$work/axe.tar.gz" \
  'https://github.com/cameroncooke/AXe/releases/download/v1.0.0/AXe-macOS-v1.0.0.tar.gz'
(cd "$work" && echo '5d32037aaef3bd8c57b454cf43b40b470c209d5dd2a39ab78eeb7b9c438817f9  axe.tar.gz' | shasum -a 256 -c -)
tar -xzf "$work/axe.tar.gz" -C "$work"
axe="$work/AXe-Final-20250601-143647/axe"

# Read actual pixels through Vision. The matching word gives us its tap position.
cat >"$work/read-screen.swift" <<'SWIFT'
import AppKit
import Vision

guard CommandLine.arguments.count == 3,
      let image = NSImage(contentsOfFile: CommandLine.arguments[1]),
      let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { exit(2) }
if CommandLine.arguments[2] == "<rival playfield>" {
    // The right well occupies this region on the portrait iPhone Pro used below.
    let width = CGFloat(cg.width), height = CGFloat(cg.height)
    let area = CGRect(x: width * 0.65, y: height * 0.18, width: width * 0.29, height: height * 0.32).integral
    guard let region = cg.cropping(to: area),
          let pixels = NSBitmapImageRep(cgImage: region).representation(using: .png, properties: [:]) else { exit(2) }
    FileHandle.standardOutput.write(pixels)
    exit(0)
}
let textRequest = VNRecognizeTextRequest()
textRequest.recognitionLevel = .accurate
textRequest.recognitionLanguages = ["en-US"]
textRequest.usesLanguageCorrection = false
try VNImageRequestHandler(cgImage: cg).perform([textRequest])
let target = CommandLine.arguments[2]
for observation in textRequest.results ?? [] {
    guard let candidate = observation.topCandidates(1).first else { continue }
    let box: CGRect
    if target == "<LD host>" {
        // The URL preview uses a small system font; Vision can confuse 0/O and l/I.
        let host = candidate.string.lowercased().replacingOccurrences(of: "o", with: "0")
            .replacingOccurrences(of: "i", with: "l").replacingOccurrences(of: "1", with: "l")
        guard host == "ld0.0rg" else { continue }
        box = observation.boundingBox
    } else if target.hasPrefix("=") {
        guard candidate.string.caseInsensitiveCompare(String(target.dropFirst())) == .orderedSame else { continue }
        box = observation.boundingBox
    } else {
        guard let match = candidate.string.range(of: target, options: .caseInsensitive) else { continue }
        box = (try? candidate.boundingBox(for: match))?.boundingBox ?? observation.boundingBox
    }
    let x = Int(box.midX * CGFloat(cg.width) / 3)
    let y = Int((1 - box.midY) * CGFloat(cg.height) / 3)
    print("\(x) \(y)")
    exit(0)
}
let rows = (textRequest.results ?? []).compactMap { $0.topCandidates(1).first?.string }
FileHandle.standardError.write(Data((rows.joined(separator: " | ") + "\n").utf8))
exit(1)
SWIFT
swiftc "$work/read-screen.swift" -o "$work/read-screen"

xcodebuild build -project TouchRis2.xcodeproj -scheme TouchRis2 -configuration Debug \
  -destination "platform=iOS Simulator,id=$phone" -derivedDataPath "$work/build"
app="$work/build/Build/Products/Debug-iphonesimulator/TouchRis2.app"
for file in Game/index.html Game/game.js Game/style.css TouchRis2 Info.plist; do test -s "$app/$file"; done
xcrun simctl install "$phone" "$app"
installed=$(xcrun simctl get_app_container "$phone" org.ld0.lanternduel app)
ls -l "$installed/Game"
launch=$(SIMCTL_CHILD_NSUnbufferedIO=YES xcrun simctl launch --stdout="$screens/app.stdout.log" --stderr="$screens/app.stderr.log" "$phone" org.ld0.lanternduel)
echo "$launch" | tee "$screens/launch-process.log"
pid=${launch##*: }
sleep 5
if ! ps -p "$pid" -o pid=,state=,comm= >>"$screens/launch-process.log"; then
  echo "TouchRis process $pid exited during startup." >&2
  xcrun simctl io "$phone" screenshot "$screens/home.png"
  exit 1
fi

screen_word() {
  local file="$1" word="$2" attempt coordinates x y
  for attempt in {1..15}; do
    xcrun simctl io "$phone" screenshot "$screens/$file.png" >&2
    if "$work/read-screen" "$screens/$file.png" "$word"; then return 0; fi
    if [ "$file" = invitation ] && coordinates=$("$work/read-screen" "$screens/$file.png" '=Open' 2>/dev/null); then
      read -r x y <<< "$coordinates"
      "$axe" tap -x "$x" -y "$y" --udid "$phone" >&2
    fi
    sleep 2
  done
  echo "Could not find '$word' in $file.png" >&2
  return 1
}

tap_word() {
  local coordinates x y
  coordinates=$(screen_word "$1" "$2")
  read -r x y <<< "$coordinates"
  "$axe" tap -x "$x" -y "$y" --udid "$phone"
}

if [[ "${2:-}" = "--prepare" ]]; then
  printf '%s\n' "$phone" > "$work/device-id"
  exit
fi

tap_word home '1P VS COM'
screen_word match-start Menu
previous=""
changes=0
for sample in 1 2 3 4 5 6; do
  frame="$screens/fox-$sample.png"
  xcrun simctl io "$phone" screenshot "$frame"
  "$work/read-screen" "$frame" '<rival playfield>' >"$work/fox-$sample.png"
  if [[ -n "$previous" ]] && ! cmp -s "$previous" "$work/fox-$sample.png"; then
    changes=$((changes + 1))
    if (( changes >= 2 )); then break; fi
  fi
  previous="$work/fox-$sample.png"
  sleep 0.35
done
if (( changes < 2 )); then echo "The computer rival did not move across frames." >&2; exit 1; fi

# USB HID usage 44 is the space bar, bound to hard drop on the gamepad screen.
xcrun simctl io "$phone" screenshot "$screens/before-drop.png"
"$axe" key 44 --udid "$phone"
sleep 0.4
screen_word after-drop Menu
if cmp -s "$screens/before-drop.png" "$screens/after-drop.png"; then
  echo 'Drop left the screen unchanged.' >&2
  exit 1
fi
# Start with a fresh round for the pause check. The computer can legitimately
# finish the previous round while the simulator is recording and analyzing images.
xcrun simctl terminate "$phone" org.ld0.lanternduel
xcrun simctl launch "$phone" org.ld0.lanternduel
tap_word fresh-computer '1P VS COM'
tap_word match Menu
screen_word paused Resume
tap_word pause-menu 'Main menu'
tap_word human-menu '1P VS 2P'
tap_word choose-friend 'Play with a friend'
screen_word active-room 'Waiting for your rival'
tap_word room-copy 'Copy link'
read_invite() {
  local value attempt
  for attempt in {1..8}; do
    value=$(xcrun simctl pbpaste "$phone" || true)
    if [[ "$value" =~ ^https://ld0\.org/yhwh/ios/touchris-2/\?room=[A-HJ-NP-Z2-9]{8}$ ]]; then
      printf '%s' "$value"
      return 0
    fi
    sleep 1
  done
  echo 'The simulator clipboard did not contain an LD room invitation.' >&2
  return 1
}
read_invite >/dev/null
tap_word room-share 'Share invite'
screen_word share-opened 'Add to Reading List'
screen_word share-target '<LD host>'
xcrun simctl terminate "$phone" org.ld0.lanternduel
xcrun simctl openurl "$phone" 'touchris2://room/ABCDEFGH'
screen_word invitation ABCDEFGH
echo 'iPhone smoke passed: animated computer rival, Drop, pause, a live private room, native Copy/Share, and a cold room invitation.'
