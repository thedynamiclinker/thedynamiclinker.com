#!/usr/bin/env python3
"""Write an OTA installation manifest for a signed ad hoc IPA on macOS."""

import argparse
from datetime import datetime, timezone
from pathlib import Path
import plistlib
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from xml.parsers.expat import ExpatError
from zipfile import is_zipfile


BUNDLE_IDS = {
    "wobot": "org.ld0.wobot",
    "tabulate": "org.ld0.tabulate",
    "yhwh-mobile": "org.rootenterprise.yhwhmobile",
    "yhwh-health": "org.ld0.yhwh-health",
    "yhwh-helth": "org.ld0.yhwh.helth",
    "yhwh-journal": "dev.rskottap.yhwhhealth",
    "yhwh-weather": "org.ld0.yhwh-weather",
    "yhwh-cloud": "com.thedynamiclinker.yhwh.cloud",
    "we-board": "org.weboard.ime",
    "nostalgia": "org.rootenterprise.nostalgia",
    "optimal": "com.thedynamiclinker.optimal",
    "ancestral": "org.rootenterprise.ancestral",
    "dos-loom": "org.ld0.dos",
    "touchris-2": "org.ld0.lanternduel",
}
DISTRIBUTION_SIGNER = (
    "=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.4] exists"
)


class InvalidBuild(Exception):
    pass


def run(message, *args):
    result = subprocess.run(args, capture_output=True)
    if result.returncode:
        raise InvalidBuild(message)
    return result.stdout


def validate_profile(profile, signed, leaf_certificate, bundle_id):
    devices = profile.get("ProvisionedDevices")
    if (not isinstance(devices, list) or not devices
            or not all(isinstance(d, str) and d.strip() for d in devices)
            or profile.get("ProvisionsAllDevices") or "iOS" not in profile["Platform"]):
        raise InvalidBuild("Expected an iOS profile restricted to registered devices.")
    expiry = profile["ExpirationDate"]
    if expiry.replace(tzinfo=timezone.utc) <= datetime.now(timezone.utc):
        raise InvalidBuild("The embedded provisioning profile has expired.")

    allowed = profile["Entitlements"]
    if allowed.get("get-task-allow") or signed.get("get-task-allow"):
        raise InvalidBuild("The profile or app enables debugging.")
    if leaf_certificate not in profile["DeveloperCertificates"]:
        raise InvalidBuild("The profile does not authorize the signing certificate.")
    team = signed["com.apple.developer.team-identifier"]
    if team not in profile["TeamIdentifier"] or team != allowed["com.apple.developer.team-identifier"]:
        raise InvalidBuild("The app and profile team identifiers differ.")

    app_id = signed["application-identifier"]
    if app_id not in [f"{prefix}.{bundle_id}" for prefix in profile["ApplicationIdentifierPrefix"]]:
        raise InvalidBuild("The signed application identifier does not match the bundle.")
    pattern = allowed["application-identifier"]
    if not (app_id == pattern or (pattern.endswith("*") and app_id.startswith(pattern[:-1]))):
        raise InvalidBuild("The profile does not authorize this application identifier.")


def signed_profile(bundle, bundle_id, prefix):
    profile = plistlib.loads(run("Could not decode the embedded provisioning profile.",
        "/usr/bin/security", "cms", "-D", "-i", bundle / "embedded.mobileprovision"))
    signed = plistlib.loads(run("Could not read the signed app entitlements.", "/usr/bin/codesign",
        "--display", "--entitlements", "-", "--xml", f"--extract-certificates={prefix}", bundle))
    validate_profile(profile, signed, Path(f"{prefix}0").read_bytes(), bundle_id)
    return profile, signed


def make_manifest(slug, ipa, url, work):
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username is not None
            or parsed.password is not None or parsed.fragment or any(c.isspace() for c in url)):
        raise InvalidBuild("Use a direct HTTPS package URL without embedded credentials or a fragment.")

    # The system tar preserves the executable modes in an Xcode-exported IPA.
    if not is_zipfile(ipa):
        raise InvalidBuild("Expected an IPA in ZIP format.")
    unpacked = work / "unpacked"
    unpacked.mkdir()
    run("Could not unpack the IPA.", "/usr/bin/tar", "-xf", ipa.resolve(), "-C", unpacked)
    apps = list((unpacked / "Payload").glob("*.app"))
    if len(apps) != 1 or not apps[0].is_dir():
        raise InvalidBuild("Expected one top-level .app in the IPA Payload.")
    app = apps[0]
    if app.resolve() != app or any(
        p.is_symlink() and not p.resolve().is_relative_to(app.resolve()) for p in app.rglob("*")
    ):
        raise InvalidBuild("The app contains a link outside its bundle.")
    run("The app failed Apple distribution signature verification.", "/usr/bin/codesign",
        "--verify", "--deep", "--strict", "-R", DISTRIBUTION_SIGNER, app)

    info = plistlib.loads((app / "Info.plist").read_bytes())
    bundle_id = info["CFBundleIdentifier"]
    if bundle_id != BUNDLE_IDS[slug] or info.get("CFBundleSupportedPlatforms") != ["iPhoneOS"]:
        raise InvalidBuild("Expected the selected app built for a physical iPhone or iPad.")
    profile, signed = signed_profile(app, bundle_id, work / "main-cert")
    required = {
        "we-board": {"org.weboard.ime.keyboard": "group.org.weboard.ime"},
        "yhwh-health": {"org.ld0.yhwh-health.widget": "group.org.ld0.yhwh-health"},
        "yhwh-helth": {"org.ld0.yhwh.helth.share": "group.org.ld0.yhwh.helth"},
        "yhwh-journal": {"dev.rskottap.yhwhhealth.share": "group.dev.rskottap.yhwhhealth"},
    }.get(slug, {})
    extensions = set()
    for number, extension in enumerate((app / "PlugIns").glob("*.appex")):
        identifier = plistlib.loads((extension / "Info.plist").read_bytes())["CFBundleIdentifier"]
        if not identifier.startswith(bundle_id + ".") or identifier in extensions:
            raise InvalidBuild("Unexpected extension bundle identifier.")
        extensions.add(identifier)
        ext_profile, ext_signed = signed_profile(extension, identifier, work / f"ext-{number}-cert")
        if (set(profile["ProvisionedDevices"]) - set(ext_profile["ProvisionedDevices"])
                or signed["com.apple.developer.team-identifier"] != ext_signed["com.apple.developer.team-identifier"]):
            raise InvalidBuild("The extension does not cover the app team and family devices.")
        group = required.get(identifier)
        if group and any(group not in ent.get("com.apple.security.application-groups", [])
                         for ent in (signed, ext_signed, profile["Entitlements"], ext_profile["Entitlements"])):
            raise InvalidBuild("The app and extension must share their application group.")
    if slug == "yhwh-health" and not required.keys() <= extensions:
        raise InvalidBuild("The Health widget extension is missing.")
    if slug == "we-board" and not required.keys() <= extensions:
        raise InvalidBuild("The system keyboard extension is missing.")
    if slug in ("yhwh-journal", "yhwh-helth") and not required.keys() <= extensions:
        raise InvalidBuild("The journal recipe share extension is missing.")
    if slug in ("yhwh-health", "yhwh-journal", "yhwh-helth") and any(not ent.get("com.apple.developer.healthkit")
                                    for ent in (signed, profile["Entitlements"])):
        raise InvalidBuild("HealthKit must be enabled for the Health app.")

    version = info["CFBundleVersion"]
    title = info.get("CFBundleDisplayName") or info.get("CFBundleName")
    if not all(isinstance(s, str) and s.strip() for s in (version, title)):
        raise InvalidBuild("Missing bundle version or app name.")
    return {"items": [{
        "assets": [{"kind": "software-package", "url": url}],
        "metadata": {"bundle-identifier": bundle_id, "bundle-version": version,
                     "kind": "software", "title": title},
    }]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", choices=sorted(BUNDLE_IDS))
    parser.add_argument("ipa", type=Path)
    parser.add_argument("package_url", help="HTTPS IPA URL, or - to read it from stdin")
    args = parser.parse_args()
    if sys.platform != "darwin":
        parser.exit(1, "Apple signature verification requires macOS.\n")
    url = sys.stdin.readline().rstrip("\r\n") if args.package_url == "-" else args.package_url
    try:
        with TemporaryDirectory() as directory:
            manifest = make_manifest(args.app, args.ipa, url, Path(directory).resolve())
            output = plistlib.dumps(manifest, sort_keys=False)
    except InvalidBuild as exc:
        parser.exit(1, f"{exc}\n")
    except (OSError, KeyError, TypeError, ValueError, AttributeError, ExpatError,
            RuntimeError, plistlib.InvalidFileException):
        parser.exit(1, "Invalid IPA, signing metadata or package URL.\n")
    sys.stdout.buffer.write(output)


if __name__ == "__main__":
    main()
