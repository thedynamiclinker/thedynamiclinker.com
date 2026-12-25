"""Narrow device checks only when replacing one existing pinned revision."""
import os
from pathlib import Path
import re
import subprocess

from tools.family_targets import APPS


def changed_pin(previous, current):
    for slug, target in APPS.items():
        if not re.fullmatch("[a-f0-9]{40}", target.revision):
            continue
        prefix = f'"{slug}": Target("{target.repo}", "'
        match = re.search(re.escape(prefix) + r'([a-f0-9]{40})"', previous)
        if match and match[1] != target.revision:
            start, end = match.span(1)
            if previous[:start] + target.revision + previous[end:] == current:
                return slug
    return "all"


if __name__ == "__main__":
    path = Path("tools/family_targets.py")
    old = subprocess.run(["git", "show", f"{os.environ['PREVIOUS']}:{path}"], capture_output=True)
    choice = changed_pin(old.stdout.decode(), path.read_text()) if old.returncode == 0 else "all"
    print(f"app={choice}")
