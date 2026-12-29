"""Copy only the public Forecast folder. Never execute code from the app in CI."""
import hashlib
import json
from pathlib import Path
import plistlib
import re
import shutil
import subprocess
import sys
import zipfile

site = Path("site/yhwh/ios/weather")
receipt = Path(".github/weather-web.json")
app = "Payload/YHWHWeather.app/"


def tree(ref):
    return subprocess.check_output(["git", "rev-parse", f"{ref}:{site}"], text=True).strip()


def mirror(ipa, digest):
    if "sha256:" + hashlib.sha256(ipa.read_bytes()).hexdigest() != digest:
        raise ValueError("Weather release changed during transfer")
    if tree("HEAD") != json.loads(receipt.read_text())["tree"]:
        raise ValueError("This Safari page has independent edits. Review before replacing it.")
    with zipfile.ZipFile(ipa) as archive:
        info = plistlib.loads(archive.read(app + "Info.plist"))
        if info["CFBundleIdentifier"] != "org.ld0.yhwh-weather":
            raise ValueError("Unexpected iPhone package")
        files = {}
        prefix = app + "Forecast/"
        for entry in archive.infolist():
            if not entry.filename.startswith(prefix) or entry.is_dir():
                continue
            name = entry.filename.removeprefix(prefix)
            if (not re.fullmatch(r"(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-][A-Za-z0-9._-]*", name)
                    or name in files or entry.file_size > 10_000_000):
                raise ValueError("Unexpected Weather resource")
            files[name] = archive.read(entry)
    if not all(files.get(name) for name in ("index.html", "weather.js", "app.webmanifest", "sw.js")):
        raise ValueError("Incomplete Safari app")
    shutil.rmtree(site)
    for name, data in files.items():
        path = site / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    subprocess.run(["git", "add", "-A", "--", site], check=True)
    staged = subprocess.check_output(["git", "write-tree"], text=True).strip()
    receipt.write_text(json.dumps({"digest": digest, "tree": tree(staged)}, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    mirror(Path(sys.argv[1]), sys.argv[2])
