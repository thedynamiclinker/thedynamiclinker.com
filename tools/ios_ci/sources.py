"""Fetch only the native archives published by the COO app projects. Never run app code."""
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import runpy
import stat
import sys
from urllib.error import HTTPError
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / "site/yhwh/ios"
MANIFEST = runpy.run_path(str(ROOT / "tools/ios-family-manifest.py"))
BUNDLES = MANIFEST["BUNDLE_IDS"]
LOCAL = {
    "wobot": "Wobot",
    "ytdl": "YTDL",
    "bts-house": "BTSHouse",
    "bts-ideas": "BTSIdeas",
    "go-stroke-yourself": "GoStrokeYourself",
    "ancestral": "Ancestral", "dos-loom": "DOS", "tabulate": "Tabulate",
    "touchris-2": "TouchRis2", "nostalgia": "nostalgia", "yhwh-helth": "yhwh-helth",
}
GITHUB = {
    "yhwh-mobile": "new-human-shell/yhwh-mobile",
    "yhwh-health": "yhwhs-sacred-landfill/yhwh-health",
    "yhwh-cloud": "new-human-shell/yhwh-cloud",
    "yhwh-weather": "new-human-shell/yhwh-weather",
    "we-board": "new-human-shell/the-we-board",
    "optimal": "new-human-shell/optimal",
}
APPS = sorted(set(LOCAL) | set(GITHUB))
# These UIKit entry points were reproduced exiting on iOS 27 without a
# scene configuration. SwiftUI apps such as We Board own a WindowGroup.
UIKIT = {"ancestral", "dos-loom", "optimal", "yhwh-cloud", "yhwh-health", "yhwh-weather"}
LIMIT = 100 * 1024**2


def catalog():
    entries = re.findall(r'class="family-install" data-app="([^"]+)"',
                         (CATALOG / "index.html").read_text())
    if sorted(entries) != sorted(APPS + ["yhwh-journal"]) or set(entries) != set(BUNDLES):
        raise ValueError("COO and signing inputs have diverged")


def fetch(slug, out):
    if slug in LOCAL:
        file = CATALOG / (LOCAL[slug] + "-unsigned.ipa")
        if file.is_symlink() or not file.is_file() or file.stat().st_size > LIMIT:
            raise ValueError("Missing or oversize local device build")
        data = file.read_bytes()
    else:
        repo = GITHUB[slug]
        metadata = os.environ.get("COO_RELEASE_METADATA")
        if metadata and (Path(metadata) / (slug + ".json")).is_file():
            release = json.loads((Path(metadata) / (slug + ".json")).read_text())
        else:
            api = f"https://api.github.com/repos/{repo}/releases/tags/ios-build"
            req = urllib.request.Request(api, headers={"Accept": "application/vnd.github+json"})
            with urllib.request.urlopen(req, timeout=35) as response:
                release = json.load(response)
        name = slug + "-unsigned.ipa"
        url = f"https://github.com/{repo}/releases/download/ios-build/{name}"
        asset, = [a for a in release["assets"] if a["name"] == name]
        if (release["draft"] or release["tag_name"] != "ios-build"
                or asset["browser_download_url"] != url or asset["state"] != "uploaded"
                or asset["uploader"]["login"] != "github-actions[bot]"
                or not 0 < asset["size"] <= LIMIT):
            raise ValueError("Unexpected release metadata")
        with urllib.request.urlopen(url, timeout=120) as response:
            data = response.read(LIMIT + 1)
        if (len(data) != asset["size"]
                or "sha256:" + hashlib.sha256(data).hexdigest() != asset["digest"]):
            raise ValueError("Release digest mismatch")
    out.write_bytes(data)
    return hashlib.sha256(data).hexdigest()


def inspect(slug, path):
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        if len(set(names)) != len(names) or sum(i.file_size for i in z.infolist()) > 500 * 1024**2:
            raise ValueError("Unexpected archive size or duplicate files")
        if any(i.filename.startswith("/") or ".." in i.filename.split("/")
               or stat.S_ISLNK(i.external_attr >> 16) or i.filename.endswith(".mobileprovision")
               for i in z.infolist()):
            raise ValueError("Unsafe archive member or embedded personal profile")
        main, = [n for n in names if re.fullmatch(r"Payload/[^/]+\.app/Info.plist", n)]
        versions = set()
        def identity(p):
            info = plistlib.loads(z.read(p))
            identifier = info["CFBundleIdentifier"]
            if (identifier in MANIFEST["WOBOT_EXTENSIONS"]
                    and info.get("NSExtension", {}).get("NSExtensionPointIdentifier")
                    != MANIFEST["WOBOT_EXTENSIONS"][identifier]):
                raise ValueError("Incorrect Wobot extension point")
            if (identifier == MANIFEST["YTDL_SHARE"] and info.get("NSExtension", {}).get(
                    "NSExtensionPointIdentifier") != "com.apple.share-services"):
                raise ValueError("Incorrect YTDL extension point")
            binary = p[:-len("Info.plist")] + info["CFBundleExecutable"]
            if z.getinfo(binary).file_size == 0 or info.get("CFBundleSupportedPlatforms") != ["iPhoneOS"]:
                raise ValueError("Expected a physical iOS target")
            if p == main and slug in UIKIT:
                sdk = re.fullmatch(r"iphoneos([0-9]+)(?:[.][0-9]+)*", info.get("DTSDKName", ""))
                if sdk and int(sdk[1]) >= 27 and "UIApplicationSceneManifest" not in info:
                    raise ValueError("This iOS SDK requires a window scene on launch")
            versions.add((info["CFBundleShortVersionString"], info["CFBundleVersion"]))
            return identifier
        if identity(main) != BUNDLES[slug] or z.testzip():
            raise ValueError("Wrong bundle or corrupt archive")
        extensions = [identity(n) for n in names if n.endswith(".appex/Info.plist")]
        expected = {"ytdl": ".share", "we-board": ".keyboard", "yhwh-helth": ".share", "yhwh-health": ".widget"}
        required = [BUNDLES[slug] + expected[slug]] if slug in expected else []
        if slug == "wobot" and hashlib.sha256(path.read_bytes()).hexdigest() != MANIFEST["WOBOT_LEGACY"]:
            required = sorted(MANIFEST["WOBOT_EXTENSIONS"])
        if sorted(extensions) != required:
            raise ValueError("Unexpected app extension set")
        if len(versions) != 1:
            raise ValueError("App and extension versions differ")
        return len(extensions)


def collect(folder):
    catalog()
    good = {}
    for slug in APPS:
        file = folder / (slug + ".ipa")
        try:
            digest = fetch(slug, file)
            count = inspect(slug, file)
            print(f"{slug}  device build verified  {count} extension(s)  sha256 {digest}", flush=True)
            good[slug] = digest
        except Exception as exc:
            file.unlink(missing_ok=True)
            reason = f"HTTP {exc.code}" if isinstance(exc, HTTPError) else type(exc).__name__
            print(f"::error::{slug} device build unavailable ({reason})", flush=True)
    (folder / "sources.json").write_text(json.dumps(good, sort_keys=True))
    print(f"{len(good)}/{len(APPS)} native inputs verified. These are unsigned.")
    return good


def receive(directory, digests):
    """Accept only exact archives checked by the Linux job in this workflow run."""
    catalog()
    expected = json.loads(digests)
    if (not isinstance(expected, dict) or not expected or not expected.keys() <= set(APPS)
            or not directory.is_dir() or directory.is_symlink()
            or {p.name for p in directory.iterdir()} != {slug + ".ipa" for slug in expected}):
        raise ValueError("Unexpected unsigned archive set")
    for slug, digest in expected.items():
        path = directory / (slug + ".ipa")
        if (path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= LIMIT
                or hashlib.sha256(path.read_bytes()).hexdigest() != digest):
            raise ValueError("Unsigned archive differs from the preflight")
        inspect(slug, path)
    print(f"{len(expected)}/{len(APPS)} unsigned archives matched the Linux checksums on the Mac.")
    return expected


if __name__ == "__main__":
    if sys.argv[1:] == ["--repositories"]:
        print(json.dumps(GITHUB))
        sys.exit(0)
    directory = Path(sys.argv[1])
    directory.mkdir(mode=0o700, parents=True, exist_ok=False)
    builds = collect(directory)
    if len(builds) != len(APPS):
        sys.exit(1)
