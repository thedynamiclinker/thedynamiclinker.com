"""Archive an LD iPhone project on one disposable GitHub-hosted macOS runner."""
import base64
import contextlib
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import secrets
import sys
import tempfile
import zipfile

from cryptography.hazmat.primitives.serialization import Encoding, pkcs12
from tools import family_profiles as profiles
from tools.family_targets import APPS, generate, one, run


def require(test):
    if not test:
        raise ValueError("Release check failed")


def configure(data, target, team, names):
    """Set manual signing only on app and extension targets in the temporary checkout."""
    objects = data["objects"]
    seen = set()
    for obj in objects.values():
        if obj.get("isa") != "PBXNativeTarget":
            continue
        product = obj.get("productType", "")
        if product == "com.apple.product-type.application":
            bid = target.bundle
        elif product == "com.apple.product-type.app-extension":
            bid = target.extension
        else:
            continue
        require(bid and bid in names and bid not in seen)
        configs = objects[obj["buildConfigurationList"]]["buildConfigurations"]
        release = one(objects[k] for k in configs if objects[k]["name"] == "Release")
        opts = release["buildSettings"]
        for key in list(opts):
            if key.split("[")[0] in {"CODE_SIGN_IDENTITY", "PROVISIONING_PROFILE",
                                     "PROVISIONING_PROFILE_SPECIFIER", "CODE_SIGN_STYLE",
                                     "DEVELOPMENT_TEAM", "CODE_SIGNING_ALLOWED"}:
                opts.pop(key)
        opts.update(CODE_SIGN_STYLE="Manual", DEVELOPMENT_TEAM=team,
                    CODE_SIGN_IDENTITY="Apple Distribution",
                    PROVISIONING_PROFILE_SPECIFIER=names[bid], CODE_SIGNING_ALLOWED="YES")
        seen.add(bid)
    require(seen == set(target.ids))


@contextlib.contextmanager
def identity(work, p12, password, profile_data):
    # The keychain, profiles and temporary file exist only on this fresh hosted runner.
    chain = work / "signing.keychain-db"
    pwd = secrets.token_hex(32)
    original = [s.strip().strip('"') for s in run("security", "list-keychains", "-d", "user").decode().splitlines() if s.strip()]
    installed = []
    file = work / "signing.p12"
    run("security", "create-keychain", "-p", pwd, chain)
    try:
        run("security", "set-keychain-settings", "-lut", "7200", chain)
        run("security", "unlock-keychain", "-p", pwd, chain)
        file.write_bytes(p12)
        run("security", "import", file, "-k", chain, "-P", password, "-T", "/usr/bin/codesign", "-T", "/usr/bin/security")
        file.unlink()
        run("security", "set-key-partition-list", "-S", "apple-tool:,apple:,codesign:", "-s", "-k", pwd, chain)
        run("security", "list-keychains", "-d", "user", "-s", chain, *original)
        folder = Path.home() / "Library/Developer/Xcode/UserData/Provisioning Profiles"
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        names = {}
        for bid, blob in profile_data.items():
            profile = profiles._read_profile(blob)
            require(re.fullmatch(r"[A-Fa-f0-9-]{36}", profile["UUID"]))
            dest = folder / (profile["UUID"] + ".mobileprovision")
            with dest.open("xb") as writer:
                installed.append(dest)
                writer.write(blob)
            names[bid] = profile["UUID"]
        yield names
    finally:
        file.unlink(missing_ok=True)
        for dest in installed:
            dest.unlink(missing_ok=True)
        try:
            run("security", "list-keychains", "-d", "user", "-s", *original)
        finally:
            run("security", "delete-keychain", chain)


def check_export(ipa, target, team, der, phones, expires):
    # Verify the exact set of registered devices on every exported target, including extensions.
    with zipfile.ZipFile(ipa) as package:
        names = package.namelist()
        require(len(names) == len(set(names)))
        main = one(n[:-10] for n in names if re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", n))
        bundles = [main] + [n[:-10] for n in names
                            if re.fullmatch(re.escape(main) + r"PlugIns/[^/]+\.appex/Info\.plist", n)]
        require(len(bundles) == len(target.ids))
        for location, expected in zip(bundles, target.ids):
            info = plistlib.loads(package.read(location + "Info.plist"))
            require(info["CFBundleIdentifier"] == expected)
            if location == main:
                require(info["CFBundleSupportedPlatforms"] == ["iPhoneOS"])
                version = info["CFBundleVersion"]
                require(isinstance(version, str) and version.strip())
            blob = package.read(location + "embedded.mobileprovision")
            require(profiles._matching_id(blob, {expected}, team, der, phones) == expected)
            limit = profiles._read_profile(blob)["ExpirationDate"].replace(tzinfo=timezone.utc)
            expires = min(expires, limit)
    require(expires > datetime.now(timezone.utc))
    return version, expires.strftime("%Y-%m-%dT%H:%M:%SZ")


def archive(args, work, cwd, signed):
    path = work / "App.xcarchive"
    extra = [] if signed else ["CODE_SIGNING_ALLOWED=NO"]
    run("xcodebuild", "-quiet", *args, "-configuration", "Release",
        "-destination", "generic/platform=iOS", "-derivedDataPath", work/"Derived",
        "-archivePath", path, *extra, "archive", cwd=cwd)
    return path


def main():
    os.umask(0o077)
    stage = "runner and project"
    try:
        slug, mode = sys.argv[1:]
        target = APPS[slug]
        require(sys.platform == "darwin" and os.environ["LD_RUNNER_TYPE"] == "github-hosted")
        require(mode in ("build", "publish"))
        real = mode == "publish"
        if real:
            require(os.environ["GITHUB_REF"] == "refs/heads/master" and
                    os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch" and
                    os.environ["GITHUB_REPOSITORY"] == "thedynamiclinker/thedynamiclinker.com")
        src = Path("source").resolve()
        root = Path(os.environ["RUNNER_TEMP"])
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            work = Path(tmp)
            entry, project, scheme = generate(slug, src)
            args = ["-workspace" if entry.suffix == ".xcworkspace" else "-project", entry, "-scheme", scheme]
            if not real:
                stage = "unsigned device archive"
                path = archive(args, work, entry.parent, False)
                app = one((path/"Products/Applications").glob("*.app"))
                info = plistlib.loads((app/"Info.plist").read_bytes())
                require(info["CFBundleIdentifier"] == target.bundle and
                        info["CFBundleSupportedPlatforms"] == ["iPhoneOS"])
                ext = [plistlib.loads(p.read_bytes())["CFBundleIdentifier"]
                       for p in (app/"PlugIns").glob("*.appex/Info.plist")]
                require(ext == target.ids[1:])
                print("Unsigned archive checked for device platform and bundle IDs.")
                return 0
            stage = "Apple distribution identity"
            team = os.environ["APPLE_TEAM_ID"]
            p12 = base64.b64decode("".join(os.environ["IOS_DISTRIBUTION_P12_BASE64"].split()), validate=True)
            password = os.environ["IOS_DISTRIBUTION_P12_PASSWORD"]
            key, cert, _ = pkcs12.load_key_and_certificates(p12, password.encode())
            require(key and cert and re.fullmatch(r"[A-Z0-9]{10}", team))
            der = cert.public_bytes(Encoding.DER)
            stage = "profiles"
            blobs, phones = profiles.prepare(target.ids, der, team, create=True)
            stage = "keychain and project signing"
            with identity(work, p12, password, blobs) as names:
                file = project / "project.pbxproj"
                project_data = plistlib.loads(run("plutil", "-convert", "xml1", "-o", "-", file))
                configure(project_data, target, team, names)
                file.write_bytes(plistlib.dumps(project_data, sort_keys=False))
                stage = "signed device archive"
                path = archive(args, work, entry.parent, True)
                stage = "Release Testing export"
                opts = work / "ExportOptions.plist"
                opts.write_bytes(plistlib.dumps(dict(
                    method="release-testing", signingStyle="manual", teamID=team,
                    signingCertificate=hashlib.sha1(der).hexdigest().upper(),
                    provisioningProfiles=names, destination="export", thinning="<none>",
                    manageAppVersionAndBuildNumber=False)))
                run("xcodebuild", "-quiet", "-exportArchive", "-archivePath", path,
                    "-exportOptionsPlist", opts, "-exportPath", work/"export")
                ipa = one((work/"export").glob("*.ipa"))
                stage = "export verification"
                version, expiry = check_export(ipa, target, team, der, phones, cert.not_valid_after_utc)
            stage = "private handoff to publisher"
            out = root / "ld-release"
            out.mkdir(mode=0o700)
            ipa.rename(out / "app.ipa")
            (out/"release.json").write_text(json.dumps(dict(slug=slug, version=version, expiry=expiry)))
        print("Device archive exported for the private verification step.")
        return 0
    except profiles.ProfileError as error:
        print(str(error), file=sys.stderr)
    except Exception:
        print(f"Stopped during {stage}. No release was published.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
