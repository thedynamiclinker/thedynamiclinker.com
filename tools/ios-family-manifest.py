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
    "ytdl": "org.rootenterprise.ytdl",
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
    "bts-house": "org.rootenterprise.btshouse",
    "bts-ideas": "org.rootenterprise.btsideas",
    "go-stroke-yourself": "org.rootenterprise.gostrokeyourself",
    "dos-loom": "org.ld0.dos",
    "touchris-2": "org.ld0.lanternduel",
}
DISTRIBUTION_SIGNER = (
    "=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.4] exists"
)
# The only reviewed single-target Wobot input (0.2.2 build 4).
WOBOT_LEGACY = "8ffd556309abd061a67bd1c02c0c43238b968b52cb819fa1a4a29e2b7f866b74"
YTDL = BUNDLE_IDS["ytdl"]
YTDL_SHARE = YTDL + ".share"
WOBOT = BUNDLE_IDS["wobot"]
ROUTE = WOBOT + ".route"
CONTROLS = WOBOT + ".Controls"
WOBOT_EXTENSIONS = {
    ROUTE: "com.apple.networkextension.packet-tunnel",
    CONTROLS: "com.apple.widgetkit-extension",
}
NETWORK = "com.apple.developer.networking.networkextension"
INFERENCE = "com.apple.developer.background-tasks.continued-processing.inference"
MEMORY = "com.apple.developer.kernel.increased-memory-limit"
KEYCHAIN = "keychain-access-groups"


class InvalidBuild(Exception):
    pass


def ytdl_groups(identifier, profile):
    # The share extension writes to its own keychain. The app can only
    # read that one additional group, with its own private group first.
    app_id = profile["Entitlements"]["application-identifier"]
    prefix, _, bundle = app_id.partition(".")
    if (identifier not in (YTDL, YTDL_SHARE) or bundle != identifier or not prefix
            or prefix not in profile["ApplicationIdentifierPrefix"]):
        raise InvalidBuild("YTDL requires explicit app and extension identifiers.")
    groups = [app_id, app_id + ".share"] if identifier == YTDL else [app_id]
    allowed = profile["Entitlements"].get(KEYCHAIN)
    if not isinstance(allowed, list) or any(g not in allowed and prefix + ".*" not in allowed for g in groups):
        raise InvalidBuild("The YTDL profile does not permit its share inbox.")
    return groups


def wobot_claims(identifier, profile):
    """Reduce the Apple profile to just this Mobile Dive target's entitlements."""
    allowed = profile["Entitlements"]
    app_id = allowed["application-identifier"]
    prefix, _, bundle = app_id.partition(".")
    if (identifier not in (WOBOT, ROUTE, CONTROLS) or bundle != identifier
            or not prefix or prefix not in profile["ApplicationIdentifierPrefix"]):
        raise InvalidBuild("Wobot requires an explicit App ID for each target.")
    ent = {}
    if identifier in (WOBOT, ROUTE):
        providers = allowed.get(NETWORK)
        if not isinstance(providers, list) or "packet-tunnel-provider" not in providers:
            raise InvalidBuild("Wobot and its route require Network Extensions for a packet tunnel.")
        ent[NETWORK] = ["packet-tunnel-provider"]
    if identifier == WOBOT:
        for capability in (INFERENCE, MEMORY):
            if allowed.get(capability) is not True:
                raise InvalidBuild("The Wobot profile lacks " + capability + ".")
            ent[capability] = True
    if identifier in (WOBOT, CONTROLS):
        # The app's own group stays first so its private items are never shared.
        groups = [app_id, prefix + "." + CONTROLS] if identifier == WOBOT else [app_id]
        permitted = allowed.get(KEYCHAIN)
        if not isinstance(permitted, list) or any(
                group not in permitted and prefix + ".*" not in permitted for group in groups):
            raise InvalidBuild("The Wobot Controls keychain group is missing.")
        ent[KEYCHAIN] = groups
    return ent


def verify_wobot(identifier, profile, signed, info, controls_group):
    required = wobot_claims(identifier, profile)
    if (signed["application-identifier"] != profile["Entitlements"]["application-identifier"]
            or any(signed.get(key) != required.get(key) for key in (KEYCHAIN, NETWORK, MEMORY, INFERENCE))):
        raise InvalidBuild("The exported Wobot entitlements differ from the intended target.")
    if identifier in (WOBOT, CONTROLS) and (
            required[KEYCHAIN][-1] != controls_group or info.get("DiveControlGroup") != controls_group):
        raise InvalidBuild("The app and widget must use the same Controls keychain group.")
    if identifier != WOBOT and (info.get("NSExtension", {}).get("NSExtensionPointIdentifier")
                                != WOBOT_EXTENSIONS[identifier]):
        raise InvalidBuild("The Wobot extension point does not match its bundle ID.")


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
    local = slug == "wobot" and (info.get("CFBundleShortVersionString"), info.get("CFBundleVersion")) != ("0.2.2", "4")
    if local:
        controls_group = signed["application-identifier"] + ".Controls"
        verify_wobot(bundle_id, profile, signed, info, controls_group)
    required = {
        "we-board": {"org.weboard.ime.keyboard": "group.org.weboard.ime"},
        "yhwh-health": {"org.ld0.yhwh-health.widget": "group.org.ld0.yhwh-health"},
        "yhwh-helth": {"org.ld0.yhwh.helth.share": "group.org.ld0.yhwh.helth"},
        "yhwh-journal": {"dev.rskottap.yhwhhealth.share": "group.dev.rskottap.yhwhhealth"},
    }.get(slug, {})
    extensions = set()
    for number, extension in enumerate((app / "PlugIns").glob("*.appex")):
        ext_info = plistlib.loads((extension / "Info.plist").read_bytes())
        identifier = ext_info["CFBundleIdentifier"]
        if not identifier.startswith(bundle_id + ".") or identifier in extensions:
            raise InvalidBuild("Unexpected extension bundle identifier.")
        extensions.add(identifier)
        ext_profile, ext_signed = signed_profile(extension, identifier, work / f"ext-{number}-cert")
        if local:
            verify_wobot(identifier, ext_profile, ext_signed, ext_info, controls_group)
        if (set(profile["ProvisionedDevices"]) - set(ext_profile["ProvisionedDevices"])
                or signed["com.apple.developer.team-identifier"] != ext_signed["com.apple.developer.team-identifier"]):
            raise InvalidBuild("The extension does not cover the app team and family devices.")
        if slug == "ytdl":
            if (identifier != YTDL_SHARE or ext_info.get("NSExtension", {}).get("NSExtensionPointIdentifier")
                    != "com.apple.share-services" or signed.get(KEYCHAIN) != ytdl_groups(YTDL, profile)
                    or ext_signed.get(KEYCHAIN) != ytdl_groups(identifier, ext_profile)
                    or signed[KEYCHAIN][-1] != ext_signed[KEYCHAIN][0]):
                raise InvalidBuild("YTDL requires its dedicated signed Share inbox.")
        group = required.get(identifier)
        if group and any(group not in ent.get("com.apple.security.application-groups", [])
                         for ent in (signed, ext_signed, profile["Entitlements"], ext_profile["Entitlements"])):
            raise InvalidBuild("The app and extension must share their application group.")
    if slug == "ytdl" and extensions != {YTDL_SHARE}:
        raise InvalidBuild("The YTDL share extension is missing.")
    if slug == "wobot" and extensions != (set(WOBOT_EXTENSIONS) if local else set()):
        raise InvalidBuild("Unexpected Wobot extension set.")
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
