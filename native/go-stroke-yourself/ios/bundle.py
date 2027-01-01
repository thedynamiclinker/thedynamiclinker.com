"""Ship the same offline pages and assets as the web app, without the service worker."""
from pathlib import Path
import re
import shutil
import struct
import sys

ROOT = Path(__file__).resolve().parents[3] / "site/go-stroke-yourself"
ASSET = re.compile(r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:html|js|css|json|webmanifest|webp|jpe?g|png|svg|woff2?|ttf|otf|mp3)")


def bundle(root, target):
    target.mkdir(parents=True)
    for item in sorted(root.iterdir()):
        if item.name == "sw.js" or not (ASSET.fullmatch(item.name) or item.name in {"anton.txt", "atkinson.txt"}):
            continue
        if item.is_symlink() or not item.is_file() or not item.stat().st_size:
            raise ValueError("Invalid app asset " + item.name)
        shutil.copyfile(item, target / item.name)
    for name in ("index.html", "style.css", "app.js", "data.js", "carlin.jpg", "icon-1024.png"):
        if not (target / name).is_file():
            raise ValueError("Missing " + name)
    # Only the separate, unprivileged player may load remote video.
    entry = target / "index.html"
    html, count = re.subn(r'frame-src [^;"]+', "frame-src 'none'", entry.read_text())
    if count != 1:
        raise ValueError("Expected one frame-src policy")
    entry.write_text(html)
    data = (target / "icon-1024.png").read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n" or struct.unpack_from(">II", data, 16) != (1024, 1024):
        raise ValueError("Check the 1024 px app icon")
    print("Prepared the offline Go Stroke Yourself bundle")


if __name__ == "__main__":
    bundle(ROOT, Path(sys.argv[1]))
