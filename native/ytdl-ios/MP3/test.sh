#!/bin/bash
set -euo pipefail
src=$(cd "$(dirname "$0")" && pwd)
cd "$1"
python3 - <<'PY'
import wave
with wave.open("silent.wav", "wb") as out:
    out.setparams((1, 2, 48000, 0, "NONE", "not compressed"))
    out.writeframes(bytes(48000 * 2))
PY
afconvert -f m4af -d aac silent.wav silent.m4a
xcrun --sdk macosx swiftc -parse-as-library -swift-version 5 -target "$(uname -m)-apple-macosx14.0" \
    -import-objc-header include/lame.h "$src/MP3.swift" "$src/CheckMP3.swift" libmp3lame.a -o check-mp3
./check-mp3
