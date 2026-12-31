"""Publish only verified ad hoc IPAs. Never upload a signed package as a CI artifact."""
from base64 import b64decode
from datetime import datetime, timedelta, timezone
import gzip
from hashlib import sha256
import json
from io import BytesIO
from zipfile import ZipFile
import os
from pathlib import Path
import plistlib
import re
import sys
from tempfile import TemporaryDirectory
from urllib.error import HTTPError

from family_apple import _decode_profile
from provision import connect, ProvisionError
from family_sign import sign, SigningError, MANIFEST, bundle_ids
from sources import APPS, BUNDLES, receive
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


def covered_devices(payload):
    """Inspect the actual download. Device identifiers never leave this process."""
    with ZipFile(BytesIO(payload)) as package:
        name, = [n for n in package.namelist()
                 if re.fullmatch(r"Payload/[^/]+[.]app/embedded[.]mobileprovision", n)]
        profile = _decode_profile(package.read(name))
        devices = frozenset(v.upper() for v in profile["ProvisionedDevices"])
        if not devices:
            raise ValueError("No registered devices in the signed package")
        return devices


class Publisher:
    def __init__(self, bucket, invite, build):
        if not re.fullmatch("[a-f0-9]{32}", invite) or not re.fullmatch(r"[1-9]\d*-r[1-9]\d*", build):
            raise ValueError("Missing or invalid family configuration")
        self.coverage = {}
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
        self.check_delivery(slug, url, live, digest(payload), original=payload)
        self.catalog["apps"][slug] = {
            "build": self.build, "expires": expiry, "source": source,
            "profiles": profiles, "sha256": digest(payload),
        }

    def check_delivery(self, slug, url, live, expected_digest, original=None):
        item, = plistlib.loads(live)["items"]
        if (item["metadata"]["bundle-identifier"] != BUNDLES[slug]
                or item["assets"] != [{"kind": "software-package", "url": url + "app.ipa"}]):
            raise ValueError("Invalid live manifest")
        payload = request(url + "app.ipa")
        if (original is not None and payload != original) or digest(payload) != expected_digest:
            raise ValueError("Invalid live package")
        if request(url + "app.ipa", headers={"Range": "bytes=0-31"}) != payload[:32]:
            raise ValueError("The package did not support byte ranges")
        self.coverage[slug] = covered_devices(payload)

    def check_coverage(self):
        if not self.coverage:
            return
        union = frozenset.union(*self.coverage.values())
        different = sorted(slug for slug, devices in self.coverage.items() if devices != union)
        if different:
            print("::warning::Some registered devices are missing from " + ", ".join(different))
        else:
            print(f"All {len(self.coverage)} verified downloads cover the same registered family devices.")
        return different

    def recheck(self, slug, entry):
        # Only a known slug and a validated build number can form a download URL.
        if slug not in APPS or not re.fullmatch(r"[1-9]\d*-r[1-9]\d*", entry["build"]):
            raise ValueError("Unexpected previous release")
        url = LIVE + self.prefix + slug + "/" + entry["build"] + "/"
        self.check_delivery(slug, url, request(url + "manifest.plist"), entry["sha256"])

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
    source = Path(os.environ["RUNNER_TEMP"]) / "unsigned-inputs"
    inputs = receive(source, os.environ["COO_INPUT_DIGESTS"])
    publisher = Publisher(R2(), invite, build)
    cloud = None
    try:
        client = connect(p12, password)
        cloud_p12 = client.p12(password)
        cloud = client
        print("Verified Apple team, hosted distribution identity and enabled devices.")
    except ProvisionError as error:
        print(f"::warning::{error}")
    except Exception as error:
        print(f"::warning::Check the Cloudflare Apple bindings and team access ({type(error).__name__}).")
    refresh = os.environ.get("COO_REFRESH_ASSIGNMENTS") == "true"
    success = set()
    changed = 0
    for slug in APPS:
        if slug not in inputs:
            continue

        phase = "profile selection"
        try:
            previous = publisher.catalog["apps"].get(slug)
            profiles = None
            cached = True
            identity = p12
            if cloud:
                try:
                    profiles = cloud.profiles(slug, BUNDLES[slug], refresh=refresh)
                    cached = False
                    identity = cloud_p12
                except ProvisionError as error:
                    print(f"::warning::{slug} Apple provisioning. {error}")
                except Exception as error:
                    print(f"::warning::{slug} Apple profile lookup failed ({type(error).__name__}).")
            if not profiles:
                # Preserve the last verified release during provider outages. Never
                # replace a newly issued profile with an older cached device list.
                if previous and current(previous, inputs[slug], previous.get("profiles")):
                    try:
                        publisher.recheck(slug, previous)
                    except (HTTPError, ValueError, KeyError, TypeError):
                        pass
                    else:
                        print(f"{slug} already current and rechecked on ld0.org", flush=True)
                        success.add(slug)
                        continue
                if slug not in ready or not values[slug]:
                    print(f"::warning::{slug} needs an Apple profile. See https://ld0.org/yhwh/ios/todo/#extensions")
                    continue
                profiles = profiles_for(slug, values[slug])
            fingerprint = digest(b"".join(profiles[k] for k in sorted(profiles)))
            if cached and previous and previous.get("profiles") != fingerprint:
                print(f"::warning::{slug} needs the latest Apple profiles before republishing.")
                continue
            if current(previous, inputs[slug], fingerprint):
                try:
                    publisher.recheck(slug, previous)
                except (HTTPError, ValueError, KeyError, TypeError):
                    print(f"::warning::{slug} delivery check failed. Rebuilding the release.")
                else:
                    print(f"{slug} already current and rechecked on ld0.org", flush=True)
                    success.add(slug)
                    continue
            phase = "Apple signing"
            ipa = folder / (slug + "-signed.ipa")
            expiry = sign(slug, source / (slug + ".ipa"), ipa, identity, password, profiles)
            phase = "private delivery"
            publisher.stage(slug, ipa, expiry, inputs[slug], fingerprint, folder)
            print(f"{slug} signed and checked on ld0.org", flush=True)
            if datetime.fromisoformat(expiry) < datetime.now(timezone.utc) + timedelta(days=14):
                print(f"::warning::{slug} signing expires soon. Check the Apple team key and available distribution slots.")
            success.add(slug)
            changed += 1
        except SigningError as error:
            print(f"::error::{slug} {error}")
        except Exception as error:
            print(f"::error::{slug} failed during {phase} ({type(error).__name__})")
    success.difference_update(publisher.check_coverage() or [])
    if changed:
        publisher.commit()
    # Only report a count after the live catalog and the packages have been checked.
    # The separate coverage job requires all family apps, even if every ready app succeeded.
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        print(f"current={len(success)}", file=out)
    print(f"{len(success)}/{len(APPS)} current, {changed} newly published. The family link is unchanged.")
    return ready <= success


if __name__ == "__main__":
    os.umask(0o077)
    try:
        with TemporaryDirectory() as tmp:
            done = run(Path(tmp))
    except HTTPError as exc:
        sys.exit(f"Private release failed (HTTP {exc.code}). Check the upload identity and R2 binding.")
    except Exception as exc:
        sys.exit(f"Family release could not finish ({type(exc).__name__}). Check cloud credentials and storage.")
    if not done:
        sys.exit("At least one provisioned app failed. Other validated releases were kept.")
