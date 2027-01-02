"""Publish a device IPA to the hub without signing or waiting for other platforms."""
import json
import os
from pathlib import Path
import plistlib
import subprocess
import tempfile
import time
import zipfile


# These paths are the build inputs, so unrelated hub commits never discard an IPA.
APPS = {
    "LuTube": ("lutube-ios.yml", "lutube-ios", "org.rootenterprise.lutube",
               [".github/workflows/lutube-ios.yml"]),
    "YTDL": ("ytdl-ios.yml", "ytdl-ios", "org.rootenterprise.ytdl",
             [".github/workflows/ytdl-ios.yml", "native/ytdl-ios"]),
    "BTSIdeas": ("bts-ideas-ios.yml", "bts-ideas-ios", "org.rootenterprise.btsideas",
                 [".github/workflows/bts-ideas-ios.yml", "native/bts-ideas/ios", "site/bts-ideas"]),
    "GoStrokeYourself": ("go-stroke-yourself-ios.yml", "go-stroke-yourself-ios", "org.rootenterprise.gostrokeyourself",
                         [".github/workflows/go-stroke-yourself-ios.yml", "native/go-stroke-yourself/ios",
                          "site/go-stroke-yourself"]),
    "BTSHouse": ("bts-house-ios.yml", "bts-house-ios", "org.rootenterprise.btshouse",
                 [".github/workflows/bts-house-ios.yml", "native/bts-house/ios", "site/bts-house",
                  "site/abc-house/catalog.js", "site/abc-house/start.js", "site/abc-house/shell.css",
                  *["site/yhwh/ios/ancestral/" + name for name in
                    ("abc-*", "art/abc-*", "art/pup-*", "fonts", "avatar.js", "farm-age.js", "farm-art.js")]]),
    "Wobot": ("wobot.yml", "wobot-ios", "org.ld0.wobot",
              ["native/wobot/ios", "native/tabulate/ios"]),
    "Tabulate": ("tabulate.yml", "tabulate-ios", "org.ld0.tabulate",
                 ["native/tabulate/ios", "site/yhwh/ios/tabulate"]),
    "TouchRis2": ("touchris-ios-native.yml", "TouchRis2-for-personal-signing",
                  "org.ld0.lanternduel", ["site/yhwh/ios/TouchRis2-Xcode.zip"]),
}


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def api(path):
    return json.loads(output("gh", "api", f"repos/{os.environ['GITHUB_REPOSITORY']}/{path}"))


def select(workflow):
    # Called from a device job, the artifact is available even if Android is still building.
    run_id = os.environ.get("DEVICE_RUN")
    if run_id:
        return int(run_id), os.environ["GITHUB_SHA"]
    endpoint = f"actions/workflows/{workflow}/runs?event=push&branch=master&status=success&per_page=1"
    run = api(endpoint)["workflow_runs"][0]
    if (run["path"] != ".github/workflows/" + workflow or run["head_branch"] != "master"
            or run["event"] != "push" or run["conclusion"] != "success"
            or run["head_repository"]["full_name"] != os.environ["GITHUB_REPOSITORY"]):
        raise ValueError("Expected an approved default-branch device build")
    return int(run["id"]), run["head_sha"]


def verify(path, bundle):
    with zipfile.ZipFile(path) as archive:
        paths = archive.namelist()
        plists = [p for p in paths if p.startswith("Payload/") and
                  p.endswith(".app/Info.plist") and p.count("/") == 2]
        if len(plists) != 1 or any(p.endswith(".mobileprovision") for p in paths):
            raise ValueError("Expected a single device app without personal profiles")
        info = plistlib.loads(archive.read(plists[0]))
        binary = plists[0].removesuffix("Info.plist") + info["CFBundleExecutable"]
        if (info["CFBundleIdentifier"] != bundle or info["CFBundleSupportedPlatforms"] != ["iPhoneOS"]
                or archive.getinfo(binary).file_size == 0 or archive.testzip()):
            raise ValueError("Invalid device archive")
        print(f"Verified {bundle} {info['CFBundleShortVersionString']} ({info['CFBundleVersion']})")


def publish(app):
    workflow, artifact, bundle, sources = APPS[app]
    run, source = select(workflow)
    path = Path("site/yhwh/ios") / f"{app}-unsigned.ipa"
    output("git", "fetch", "--depth=1", "--filter=blob:none", "origin", source)
    with tempfile.TemporaryDirectory() as tmp:
        output("gh", "run", "download", str(run), "--name", artifact, "--dir", tmp)
        ipa = Path(tmp) / path.name
        verify(ipa, bundle)
        for attempt in range(5):
            # A parallel release may have advanced master. Recheck source on every retry.
            output("git", "fetch", "--depth=1", "--filter=blob:none", "origin", "master")
            output("git", "checkout", "--detach", "FETCH_HEAD")
            if output("git", "diff", "--name-only", "--no-renames", source, "HEAD", "--", *sources):
                print(f"Skipping superseded {app} build {source}")
                return
            if path.is_file() and path.read_bytes() == ipa.read_bytes():
                print(f"{app} is current")
                return
            if app in ("BTSHouse", "BTSIdeas", "GoStrokeYourself", "YTDL", "LuTube") and path.is_file():
                def build_number(file):
                    with zipfile.ZipFile(file) as archive:
                        return int(plistlib.loads(archive.read(f"Payload/{app}.app/Info.plist"))["CFBundleVersion"])
                if build_number(path) >= build_number(ipa):
                    print(f"A newer or equal {app} build is already published.")
                    return
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(ipa.read_bytes())
            output("git", "add", "--", str(path))
            output("git", "-c", "user.name=github-actions[bot]", "-c",
                   "user.email=41898282+github-actions[bot]@users.noreply.github.com",
                   "commit", "-m", f"Publish {app} for iPhone and iPad ({source[:12]})")
            if subprocess.run(["git", "push", "origin", "HEAD:master"]).returncode == 0:
                # Pushes by GITHUB_TOKEN do not trigger the normal hub workflow.
                output("gh", "workflow", "run", "publish-hub.yml", "--ref", "master")
                # LuTube is available for personal signing only.
                if app != "LuTube":
                    output("gh", "workflow", "run", "coo-family.yml", "--ref", "master")
                return
            time.sleep(attempt + 1)
        raise RuntimeError("Could not fast-forward the hub")


if __name__ == "__main__":
    publish(os.environ["APP"])
