#!/usr/bin/env bash
set -euo pipefail
gate=.github/general-mobile
python3 "$gate/android_upgrade.py"
python3 "$gate/android_feature_gate.py" "$RUNNER_TEMP/signed-updates" --apps "$APP_ID" --surfaces --services --receipt "$RUNNER_TEMP/feature-proof-android.json"
