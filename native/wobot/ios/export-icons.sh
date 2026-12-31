#!/bin/bash
# Run after changing the store artwork. Commit the five opaque PNGs for Xcode.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p icons
export_icon() {
    inkscape ../../../site/wobot/icon.svg --export-width="$2" \
        --export-background='#20282a' --export-background-opacity=1 \
        --export-png-color-mode=RGB_8 --export-filename="icons/Icon$1.png"
}
export_icon 60@2x 120
export_icon 60@3x 180
export_icon 76 76
export_icon 76@2x 152
export_icon 83@2x 167
