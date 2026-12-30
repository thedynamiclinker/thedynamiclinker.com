"""Publish only verified ad hoc IPAs. Never upload a signed package as a CI artifact."""
from base64 import b64decode
from datetime import datetime, timedelta, timezone
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import plistlib
import re
import secrets
import sys
from tempfile import TemporaryDirectory
from urllib.error import HTTPError

from family_sign import sign, SigningError, MANIFEST, bundle_ids
from sources import APPS, BUNDLES, collect
from storage import LIVE, R2, request


def decode(value):
    return b64decode(value, validate=True)


def profiles_for(slug, value):
    raw = json.loads(gzip.decompress(decode(value)))
    if set(raw) != set(bundle_ids(slug)):
        raise ValueError("Unexpected provisioning targets")
    return {name: decode(data) for name, data in raw.items()}


def digest(data):
    return sha256(data).hexdigest()


def current(entry, source, profiles):
    try:
        expiry = datetime.strptime(entry["expires"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        return (entry["source"] == source and entry["profiles"] == profiles
                and expiry > datetime.now(timezone.utc) + timedelta(days=14)
                and re.fullmatch(r"[1-9]\d*-r[1-9]\d*", entry["build"]) is not None)
    except (KeyError, TypeError, ValueError):
        return False


class Publisher:
    def __init__(self, bucket, invite, build):
        if not re.fullmatch("[a-f0-9]{32}", invite) or not re.fullmatch(r"[1-9]\d*-r[1-9]\d*", build):
            raise ValueError("Missing or invalid family configuration")
        self.bucket = bucket
        self.prefix = invite + "/"
        self.key = self.prefix + "releases.json"
        self.build = build
        self.initial = bucket.read(self.key)
        self.catalog = {"apps": {}} if self.initial is None else json.loads(self.initial)
        if not isinstance(self.catalog.get("apps"), dict):
            raise ValueError("Unexpected catalog")
        if self.initial is not None and request(LIVE + self.key) != self.initial:
            raise ValueError("Live release list differs from storage")

    def stage(self, slug, ipa, expiry, source, profiles, folder):
        if slug not in APPS or datetime.strptime(expiry, "%Y-%m-%dT%H:%M:%SZ").replace(
                tzinfo=timezone.utc) <= datetime.now(timezone.utc):
            raise ValueError("Not a valid family release")
        root = f"{self.prefix}{slug}/{self.build}/"
        url = LIVE + root
        payload = ipa.read_bytes()
        with TemporaryDirectory(dir=folder) as tmp:
            plist = MANIFEST["make_manifest"](slug, ipa, url + "app.ipa", Path(tmp).resolve())
        manifest = plistlib.dumps(plist, sort_keys=False)
        self.bucket.write(root + "app.ipa", payload)
        self.bucket.write(root + "manifest.plist", manifest)
        live = request(url + "manifest.plist")
        if live != manifest:
            raise ValueError("Manifest changed in transit")
        item, = plistlib.loads(live)["items"]
        if (item["metadata"]["bundle-identifier"] != BUNDLES[slug]
                or item["assets"] != [{"kind": "software-package", "url": url + "app.ipa"}]
                or request(url + "app.ipa") != payload):
            raise ValueError("Invalid live package")
        if request(url + "app.ipa", headers={"Range": "bytes=0-31"}) != payload[:32]:
            raise ValueError("The package did not support byte ranges")
        self.catalog["apps"][slug] = {
            "build": self.build, "expires": expiry, "source": source,
            "profiles": profiles, "sha256": digest(payload),
        }

    def commit(self):
        # The workflow concurrency group serializes all family releases. Also
        # refuse to clobber an out-of-band update during a long export.
        if self.bucket.read(self.key) != self.initial:
            raise ValueError("Catalog was changed elsewhere")
        body = json.dumps(self.catalog, sort_keys=True, separators=(",", ":")).encode()
        self.bucket.write(self.key, body, self.initial)
        if request(LIVE + self.key) != body:
            raise ValueError("Check the live catalog")


def run(folder):
    # Remove credentials from the environment before validation or subprocesses.
    p12 = decode(os.environ.pop("COO_FAMILY_P12"))
    password = os.environ.pop("COO_FAMILY_PASSWORD")
    invite = os.environ.pop("COO_FAMILY_INVITE")
    ready = set(os.environ.pop("COO_READY_APPS").split(","))
    if not p12 or not password or not ready <= set(APPS):
        raise ValueError("Incomplete provisioning")
    values = {slug: os.environ.pop("COO_PROFILE_" + slug.upper().replace("-", "_"), "")
              for slug in APPS}
    build = os.environ["GITHUB_RUN_ID"] + "-r" + os.environ["GITHUB_RUN_ATTEMPT"]
    publisher = Publisher(R2(), invite, build)
    inputs = collect(folder)
    success = 0
    changed = 0
    for slug in APPS:
        if slug not in inputs:
            continue
        if slug not in ready or not values[slug]:
            print(f"::warning::{slug} needs a valid profile. Run the local COO setup.")
            continue
        phase = "profile selection"
        try:
            profiles = profiles_for(slug, values[slug])
            fingerprint = digest(b"".join(profiles[k] for k in sorted(profiles)))
            previous = publisher.catalog["apps"].get(slug)
            if (os.environ.get("GITHUB_EVENT_NAME") != "workflow_dispatch"
                    and current(previous, inputs[slug], fingerprint)):
                print(f"{slug} already current")
                success += 1
                continue
            phase = "Apple signing"
            ipa = folder / (slug + "-signed.ipa")
            expiry = sign(slug, folder / (slug + ".ipa"), ipa, p12, password, profiles)
            phase = "private delivery"
            publisher.stage(slug, ipa, expiry, inputs[slug], fingerprint, folder)
            print(f"{slug} signed and checked on ld0.org", flush=True)
            if datetime.fromisoformat(expiry) < datetime.now(timezone.utc) + timedelta(days=14):
                print(f"::warning::{slug} signing expires soon. Refresh using the Linux setup.")
            success += 1
            changed += 1
        except SigningError as error:
            print(f"::error::{slug} {error}")
        except Exception as error:
            print(f"::error::{slug} failed during {phase} ({type(error).__name__})")
    if changed:
        publisher.commit()
    print(f"{success}/{len(APPS)} current, {changed} newly published. Private link stays on the setup computer.")
    return success == len(APPS)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        with TemporaryDirectory() as tmp:
            done = run(Path(tmp))
    except HTTPError as exc:
        sys.exit(f"Private release failed (HTTP {exc.code}). Check the upload identity and R2 binding.")
    except Exception as exc:
        sys.exit(f"Family release could not finish ({type(exc).__name__}). Check setup and storage.")
    if not done:
        sys.exit("Some inputs or profiles failed. Other validated releases were kept.")
