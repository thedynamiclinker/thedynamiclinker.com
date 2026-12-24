#!/usr/bin/env bash
# Build unchanged, committed native source trees. All credentials stay out of this job.
set -euo pipefail
app=$1
revision=$2
version=$3
code=$4
control=$5
export VERSION_CODE="$code" VERSION_NAME="$version"
test "$(git rev-parse HEAD)" = "$revision"
case "$app" in
  mobile)
    export NODE_ENV=production CI=1 EXPO_NO_TELEMETRY=1
    npm ci --include=dev --no-audit --no-fund
    npm run typecheck
    node --experimental-strip-types --test test/*.test.mjs
    npx --no-install expo prebuild --platform android --no-install
    (cd android && ./gradlew :app:assembleRelease --no-daemon --max-workers=3 \
      -Dorg.gradle.jvmargs="-Xmx5g -XX:MaxMetaspaceSize=1g" \
      -PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64 -Pexpo.useLegacyPackaging=true)
    apk=android/app/build/outputs/apk/release/app-release.apk
    ;;
  cloud)
    npm ci --no-audit --no-fund
    (cd android && bash gradlew --no-daemon -PpreviewCode="$code" assembleRelease)
    apk=android/build/outputs/apk/release/yhwh-cloud-release-unsigned.apk
    ;;
  board)
    bash gradlew --no-daemon -PpreviewCode="$code" :core:coreTest :app:testDebugUnitTest :app:assembleRelease
    apk=app/build/outputs/apk/release/app-release-unsigned.apk
    ;;
  weather|health)
    flags=()
    if [ "$app" = health ]; then flags=(-PmanagedApk); fi
    bash gradlew --no-daemon "${flags[@]}" testDebugUnitTest assembleRelease
    mapfile -t apks < <(find build/outputs/apk/release -maxdepth 1 -name '*-unsigned.apk')
    test "${#apks[@]}" = 1
    apk="${apks[0]}"
    ;;
  ancestral)
    UNSIGNED_ONLY=1 bash tools/build.sh
    apk=build/ancestral-unsigned.apk
    ;;
  optimal)
    COMPILE_SDK=35 BUILD_TOOLS=35.0.0 UNSIGNED=1 bash build.sh
    apk=build/optimal-unsigned.apk
    ;;
  nostalgia)
    VERSION_CODE="$code" python3 tools/build.py --ld
    apk=build/nostalgia-unsigned.apk
    ;;
  *) exit 2;;
esac
bt="$ANDROID_HOME/build-tools/35.0.0"
"$bt/zipalign" -c 4 "$apk"
"$bt/aapt2" dump badging "$apk" > "$RUNNER_TEMP/badging"
grep -F "versionCode='$code' versionName='$version'" "$RUNNER_TEMP/badging" >/dev/null
mkdir -p "$RUNNER_TEMP/sealed"
openssl x509 -in "$control/transport.crt" -outform DER | sha256sum | grep -F '8aef3db4854e221a0a300e5755e3fdbb667bb7b84a0a1b7cf6c87331c37da29a'
openssl cms -encrypt -binary -aes256 -in "$apk" -outform DER -out "$RUNNER_TEMP/sealed/$app.cms" \
  -recip "$control/transport.crt" -keyopt rsa_padding_mode:oaep -keyopt rsa_oaep_md:sha256
python3 - "$app" "$revision" "$apk" "$RUNNER_TEMP/sealed/$app.json" <<'PY'
import hashlib,json,sys
from pathlib import Path
app,commit,apk,out=sys.argv[1:]
record=dict(app=app,source=commit,sha256=hashlib.file_digest(Path(apk).open("rb"),"sha256").hexdigest())
Path(out).write_text(json.dumps(record)+"\n")
print(json.dumps(record))
PY
