"""Copy the standalone guide to the device bundle. Never package deployment files."""
from pathlib import Path
import re
import shutil
import struct
import sys

ROOT = Path(__file__).resolve().parents[3] / 'site/bts-ideas'

def bundle(root, target):
    target.mkdir(parents=True)
    for item in sorted(root.iterdir()):
        if item.name == "sw.js":
            continue
        if not re.fullmatch(r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:html|js|css|json|webmanifest|webp|png|svg|woff2?)", item.name):
            continue
        if item.is_symlink() or not item.is_file() or not item.stat().st_size:
            raise ValueError("Invalid guide asset " + item.name)
        shutil.copyfile(item, target / item.name)
    for name in ("index.html", "app.css", "app.js", "icon-512.png", "icon-1024.png"):
        if not (target / name).is_file():
            raise ValueError("Missing " + name)
    for size in [512, 1024]:
        data = (target / f"icon-{size}.png").read_bytes()
        if data[:8] != b"\x89PNG\r\n\x1a\n" or struct.unpack_from(">II", data, 16) != (size, size):
            raise ValueError(f"Check {size} px app icon")
    if "btsIdeasBack" not in (target / "app.js").read_text():
        raise ValueError("Guide cannot handle native back gesture")
    print("Prepared offline BTS Ideas bundle")

if __name__ == "__main__":
    bundle(ROOT, Path(sys.argv[1]))
