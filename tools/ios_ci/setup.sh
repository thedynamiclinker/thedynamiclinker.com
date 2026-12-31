#!/usr/bin/env bash
# Local bootstrap. Download three pinned Python files, check each, then provision.
# Apple API keys and signing state stay off the website. No sudo or global installs.
set -euo pipefail
setup_coo_ios() (
  umask 077
  for dependency in python3 openssl gh curl sha256sum; do
    command -v "$dependency" >/dev/null || { echo "Missing $dependency on this computer." >&2; exit 1; }
  done
  python3 -c 'import sys; sys.exit(sys.version_info < (3,11))' || {
    echo "Use Python 3.11 or later." >&2; exit 1;
  }
  [[ "$(openssl version)" == "OpenSSL 3."* ]] || { echo 'Use OpenSSL 3.' >&2; exit 1; }
  if ! gh auth status --hostname github.com >/dev/null 2>&1; then
    gh auth login --hostname github.com --git-protocol https --web </dev/tty
  fi
  work=$(mktemp -d)
  trap 'rm -rf -- "$work"' EXIT
  mkdir -p "$work/tools/ios_ci"
  base='https://raw.githubusercontent.com/thedynamiclinker/thedynamiclinker.com/a419be0076c394c63b7f7a5a13cc376f49108b9f'
  while read -r checksum path; do
    curl --proto '=https' -fsS --retry 3 --max-time 60 "$base/$path" -o "$work/$path"
    printf '%s  %s\n' "$checksum" "$work/$path" | sha256sum -c --status -
  done <<'CHECKSUMS'
a247a445363441ffb04500ab36fc41af6e4369c5f00b983c266d128bf466531a  tools/ios-family-manifest.py
673f958586e7db9bbcf501b9235b35f5444fcf3e57d6f1ced40bfef0db65bba9  tools/ios_ci/provision.py
bcf5366539e853e3088f893166e4f7e18005739457ec81f7846f4e92c35ee331  tools/ios_ci/family_apple.py
CHECKSUMS
  python=python3
  if ! python3 -Es -c 'import cryptography as c; assert int(c.__version__.split(".")[0]) >= 45' 2>/dev/null; then
    python3 -m venv "$work/venv"
    python="$work/venv/bin/python"
    "$python" -m pip install -q --only-binary=:all: 'cryptography==48.0.1'
  fi
  "$python" -Es "$work/tools/ios_ci/provision.py" "$@" </dev/tty
)
setup_coo_ios "$@"
