"""Publish the browser journal from the same unsigned build listed on COO."""
import hashlib
import json
import plistlib
import re
import sys
from pathlib import Path
from zipfile import ZipFile

PREFIX = "Payload/YHWHHealth.app/"
BUNDLE = "org.ld0.yhwh.helth"
SAFE = re.compile(r"(?:[A-Za-z0-9_-]+\.(?:js|css)|assets/[A-Za-z0-9_-]+\.(?:png|webp|woff2)|assets/food-icons\.svg|assets/usda\.json|index\.html|manifest\.webmanifest|rxnorm\.json|_headers)")
NEEDED = {"app.js", "helth.js", "index.html", "voice.js", "sw.js", "manifest.webmanifest",
          "assets/icon-192.png", "assets/icon-512.png", "rxnorm.json", "_headers"}


def export(source, receipt, dest):
    if hashlib.sha256(source.read_bytes()).hexdigest() != receipt["digest"]:
        raise ValueError("The IPA does not match the verified release")
    files = {}
    with ZipFile(source) as ipa:
        info = plistlib.loads(ipa.read(PREFIX + "Info.plist"))
        if info["CFBundleIdentifier"] != BUNDLE or str(info["CFBundleVersion"]) != str(receipt["number"]):
            raise ValueError("Wrong app or build number")
        for entry in ipa.infolist():
            if not entry.filename.startswith(PREFIX + "web/") or entry.is_dir():
                continue
            name = entry.filename.removeprefix(PREFIX + "web/")
            if not SAFE.fullmatch(name) or name in files or entry.file_size > 16 * 1024 * 1024:
                raise ValueError("Unexpected web resource")
            files[name] = ipa.read(entry)
    if not NEEDED <= files.keys() or any(not files[k] for k in NEEDED):
        raise ValueError("Missing required offline assets")
    # The public site has its own origin. Do not share browser storage with the hub.
    dest.mkdir(parents=True, exist_ok=False)
    for name, content in files.items():
        if name == "_headers":
            content = content.replace(b"/*\n", b"/*\n  X-Robots-Tag: noindex, nofollow\n", 1)
            if b"X-Robots-Tag: noindex, nofollow" not in content.split(b"\n\n")[0]:
                raise ValueError("Missing site privacy headers")
        path = dest / name
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(content)
    (dest / "robots.txt").write_text("User-agent: *\nDisallow: /\n")
    config = dict(name="ld-yhwh-helth", compatibility_date="2026-12-07",
                  workers_dev=True, preview_urls=False,
                  assets=dict(directory="./web", html_handling="auto-trailing-slash", not_found_handling="none"))
    (dest.parent / "wrangler.json").write_text(json.dumps(config))
    print("Prepared YHWH Helth", info["CFBundleShortVersionString"], receipt["number"], receipt["sha"], len(files), "assets")


if __name__ == "__main__":
    receipt = json.loads(Path(".github/private-ios.json").read_text())["helth.ipa"]
    export(Path("site/yhwh/ios/yhwh-helth-unsigned.ipa"), receipt, Path(sys.argv[1]) / "web")
