"""Publish the pinned YHWH Mobile Mix build with the fork's independent Android key."""
import base64
import importlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.request

preview = importlib.import_module("android-previews")
APP = "yhwh-mobile-mix"
PACKAGE = "org.rootenterprise.yhwhmobilemix"
REPO = "new-human-shell/yhwh-mobile"
NAME = APP + ".apk"
URL = preview.HOST + NAME
ALIAS = URL.replace("thedynamiclinker.com", "ld0.org")
PIN_FILE = Path(".github/mobile-mix-source.txt")
SOURCE = preview.TEMP / "release-input" / NAME


def pin():
    revision = PIN_FILE.read_text().strip()
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("Expected a full Git commit in the Mobile Mix source pin")
    return revision


def download():
    revision = pin()
    tag = "mobile-mix-android-" + revision
    api = ["gh", "api"]
    ref = json.loads(preview.output(*api, f"repos/{REPO}/git/ref/tags/{tag}"))["object"]
    if ref["type"] != "commit" or ref["sha"] != revision:
        raise ValueError("The Android release tag does not point to the pinned commit")
    release = json.loads(preview.output(*api, f"repos/{REPO}/releases/tags/{tag}"))
    assets = [asset for asset in release["assets"] if asset["name"] == NAME and asset["state"] == "uploaded"]
    if release["draft"] or not release["prerelease"] or release["tag_name"] != tag or len(assets) != 1:
        raise ValueError("Missing published APK for the pinned Android release")
    SOURCE.parent.mkdir(exist_ok=True)
    preview.run("gh", "release", "download", tag, "--repo", REPO, "--pattern", NAME, "--dir", SOURCE.parent)
    if "sha256:" + preview.sha(SOURCE) != assets[0].get("digest"):
        raise ValueError("Downloaded APK does not match the pinned release asset")


def live_apk(url, path, revision):
    # Bypass stale edge 404s and old cached downloads when checking an update.
    request = urllib.request.Request(url + "?release=" + revision,
                                     headers={"Cache-Control": "no-cache", "User-Agent": "LD-Android-Publisher"})
    try:
        with urllib.request.urlopen(request, timeout=90) as response, path.open("wb") as target:
            shutil.copyfileobj(response, target)
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return None
        raise
    return preview.sha(path)


def create_signer(ns):
    # The signing namespace is private and never bound to a public download Worker.
    with tempfile.TemporaryDirectory(dir=preview.TEMP) as directory:
        password = secrets.token_urlsafe(48)
        secret = Path(directory) / "password"
        store = Path(directory) / "key.p12"
        secret.write_text(password)
        preview.run("keytool", "-genkeypair", "-noprompt", "-storetype", "PKCS12", "-keystore", store,
                    "-storepass:file", secret, "-alias", APP, "-keyalg", "RSA", "-keysize", "3072",
                    "-validity", "10000", "-dname", "CN=YHWH Mobile Mix")
        record = {"p12": base64.b64encode(store.read_bytes()).decode(), "password": password}
        preview.put(ns, APP + "-signing", record)
        if preview.get(ns, APP + "-signing") != record:
            raise RuntimeError("The signing record could not be verified in the private namespace")


def publish():
    revision = pin()
    package, code = preview.metadata(SOURCE)
    if package != PACKAGE or code < 1:
        raise ValueError("Unexpected Android package or version")
    preview.run(preview.tools("zipalign"), "-c", "4", SOURCE)
    ns = preview.storage()
    record = preview.get(ns, APP + "-published")
    previous = preview.TEMP / "previous-mix.apk"
    primary_digest = live_apk(URL, previous, revision)
    digest = primary_digest or live_apk(ALIAS, previous, revision)
    if preview.get(ns, APP + "-signing") is None:
        if digest or record:
            raise RuntimeError("Restore the existing signing key before publishing an update")
        create_signer(ns)

    signed = preview.TEMP / NAME
    preview.sign(ns, APP, SOURCE, signed)
    signer = preview.certificate(signed)
    signed_hash = preview.sha(signed)
    if record and (record["signer"] != signer or record["code"] > code or
                   (record["code"] == code and (record["sha"] != revision or record["sha256"] != signed_hash))):
        raise ValueError("Release conflicts with the recorded signer or version")
    if digest:
        old_package, old_code = preview.metadata(previous)
        if old_package != PACKAGE or preview.certificate(previous) != signer:
            raise ValueError("The live APK has a different package or signer")
        if old_code > code or (old_code == code and digest != signed_hash):
            raise ValueError("The live version is newer or differs at the same version code")
    if primary_digest != signed_hash:
        preview.run("python3", "publisher/bin/publish-apk", "--name", "yhwh-apk-mobile-mix", "--", signed, URL)

    for attempt in range(18):
        try:
            if all(live_apk(url, previous, revision) == signed_hash for url in (URL, ALIAS)):
                break
        except OSError:
            if attempt == 17:
                raise
        if attempt == 17:
            raise RuntimeError("Signed APK did not verify on both download domains")
        time.sleep(5)
    preview.put(ns, APP + "-published", {"sha": revision, "code": code, "signer": signer, "sha256": signed_hash})
    print(f"Verified {PACKAGE} version {code} SHA-256 {signed_hash} signer {signer} from {revision}")


if __name__ == "__main__":
    os.umask(0o077)
    {"download": download, "publish": publish}[sys.argv[1]]()
