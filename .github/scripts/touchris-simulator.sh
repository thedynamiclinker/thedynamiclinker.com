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
let textRequest = VNRecognizeTextRequest()
textRequest.recognitionLevel = .accurate
textRequest.usesLanguageCorrection = false
try VNImageRequestHandler(cgImage: cg).perform([textRequest])
let target = CommandLine.arguments[2]
for observation in textRequest.results ?? [] {
    guard let candidate = observation.topCandidates(1).first,
          let match = candidate.string.range(of: target, options: .caseInsensitive) else { continue }
    let box = (try? candidate.boundingBox(for: match))?.boundingBox ?? observation.boundingBox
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
xcrun simctl install "$phone" "$work/build/Build/Products/Debug-iphonesimulator/TouchRis2.app"
xcrun simctl launch "$phone" org.ld0.lanternduel

screen_word() {
  local file="$1" word="$2" attempt
  for attempt in {1..15}; do
    xcrun simctl io "$phone" screenshot "$screens/$file.png" >&2
    if "$work/read-screen" "$screens/$file.png" "$word"; then return 0; fi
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

tap_word home Practice
tap_word before-drop Drop
sleep 0.4
screen_word after-drop Menu
if cmp -s "$screens/before-drop.png" "$screens/after-drop.png"; then
  echo 'Drop left the screen unchanged.' >&2
  exit 1
fi
tap_word match Menu
screen_word paused Resume
xcrun simctl openurl "$phone" 'touchris2://room/ABCDEFGH'
screen_word invitation ABCDEFGH
echo 'iPhone smoke passed: Practice, Drop, pause, and a prefilled room invitation.'
