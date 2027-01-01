#!/usr/bin/env bash
# Build an unsigned, permission-free APK. The hosted publisher owns the signing identity.
set -euo pipefail
export TZ=UTC LC_ALL=C
app=$(cd "$(dirname "$0")" && pwd)
site=$(cd "$app/../../../site/bts-ideas" && pwd)
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
platform=${ANDROID_JAR:-"$sdk/platforms/android-35/android.jar"}
tools=${BUILD_TOOLS:-"$sdk/build-tools/35.0.0"}
output=${OUTPUT_APK:-"$app/BTS-Ideas-unsigned.apk"}
[[ -f "$platform" && -x "$tools/aapt2" ]] || {
    echo 'Set ANDROID_HOME to SDK platform 35 and build-tools 35.0.0.' >&2
    exit 1
}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,dex,assets/bts-ideas,res/drawable-nodpi}
cp -R "$app/res/." "$tmp/res/"
cp "$site/icon-512.png" "$tmp/res/drawable-nodpi/ideas.png"
python3 - "$site" "$tmp/assets/bts-ideas" <<'PY'
from pathlib import Path
import shutil, sys
source, target = map(Path, sys.argv[1:])
for file in source.rglob('*'):
    if file.is_symlink():
        raise ValueError('Unexpected symbolic link')
    if not file.is_file() or file.suffix not in (
            '.js', '.html', '.css', '.json', '.woff', '.woff2', '.webmanifest',
            '.svg', '.webp', '.png', '.txt'):
        continue
    out = target / file.relative_to(source)
    out.parent.mkdir(exist_ok=True, parents=True)
    shutil.copyfile(file, out)
PY
test -s "$tmp/assets/bts-ideas/index.html"
"$tools/aapt2" compile --dir "$tmp/res" -o "$tmp/res.zip"
"$tools/aapt2" link -I "$platform" --manifest "$app/AndroidManifest.xml" \
    -A "$tmp/assets" -o "$tmp/base.apk" "$tmp/res.zip"
if command -v javac >/dev/null; then compiler=(javac); else compiler=(java -m jdk.compiler/com.sun.tools.javac.Main); fi
"${compiler[@]}" -source 8 -target 8 -Xlint:-options -bootclasspath "$platform:$tools/core-lambda-stubs.jar" \
    -d "$tmp/classes" "$app"/src/*.java
"$tools/d8" --min-api 26 --lib "$platform" --output "$tmp/dex" "$tmp"/classes/org/ld0/btsideas/*.class
(cd "$tmp/dex" && touch -t 198001010000 classes.dex && zip -q -X ../base.apk classes.dex)
"$tools/zipalign" -f 4 "$tmp/base.apk" "$output"
"$tools/zipalign" -c 4 "$output"
"$tools/aapt2" dump badging "$output" > "$tmp/badging"
grep -Fq "package: name='org.ld0.btsideas'" "$tmp/badging"
if grep -E '^(uses-permission|native-code|application-debuggable)' "$tmp/badging"; then exit 1; fi
python3 - "$tmp/assets" "$output" <<'PY'
from pathlib import Path
from zipfile import ZipFile
import sys
assets = Path(sys.argv[1])
with ZipFile(sys.argv[2]) as apk:
    for file in assets.rglob('*'):
        if file.is_file() and file.read_bytes() != apk.read('assets/' + str(file.relative_to(assets))):
            raise ValueError('Changed or missing web asset ' + file.name)
PY
