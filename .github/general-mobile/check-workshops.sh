#!/usr/bin/env bash
set -euo pipefail
gate="$GITHUB_WORKSPACE/.github/general-mobile"
assets="$RUNNER_TEMP/test-workshops"
python3 "$gate/extract_workshops.py" "$assets"
export REPLY_HARNESS="$gate/verify_replies.cjs"
python3 "$gate/check_no_demo_apks.py" "$RUNNER_TEMP/signed-updates" --harness "$gate/verify_replies.cjs" --chrome "$(command -v google-chrome)" --receipt "$RUNNER_TEMP/feature-proof-workshops.json"
node "$gate/verify_replies.cjs" "$assets" --sparse
node "$gate/check_runtime.cjs" --chrome "$assets"/*.js
