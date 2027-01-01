#!/bin/bash
# prepare.sh DEPENDENCIES_DIR APP_BUNDLE {iphoneos|iphonesimulator}
# The caller links against DEPENDENCIES_DIR/slice and signs staged frameworks.
set -euo pipefail
exec python3 "$(dirname "$0")/stage.py" "$@"
