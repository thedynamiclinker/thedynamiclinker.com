"""Export reviewed iPhone payloads for registered devices on an ephemeral Mac.

No build scripts, Swift packages or other code from the input run on this Mac.
Xcode handles the final Release Testing signatures, including embedded targets.
"""

from contextlib import ExitStack, contextmanager
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import plistlib
import re
import runpy
import secrets
import shlex
import shutil
import stat
import subprocess
import sys
import zipfile

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.serialization import pkcs12


MANIFEST = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'ios-family-manifest.py'))
EXTENSIONS = {'we-board': '.keyboard', 'yhwh-health': '.widget', 'yhwh-helth': '.share'}
GROUPS = 'com.apple.security.application-groups'
HEALTH = 'com.apple.developer.healthkit'
TEAM = 'com.apple.developer.team-identifier'
APP_ID = 'application-identifier'
SECURITY = '/usr/bin/security'
CODESIGN = '/usr/bin/codesign'
UPDATE_FILES = {'ancestral': 'AncestralUpdates.txt', 'bts-house': 'BTSHouseUpdates.txt',
                'bts-ideas': 'BTSIdeasUpdates.txt', 'go-stroke-yourself': 'GoStrokeYourselfUpdates.txt'}


class SigningError(Exception):
    """Only fixed, non-sensitive messages may be sent to the workflow log."""


def require(condition, message):
    if not condition:
        raise SigningError(message)


def run(message, *args):
    # Never echo stderr, args or subprocess exceptions: keychain operations
    # include short-lived passwords and Xcode diagnostics can include UDIDs.
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'USER', 'TMPDIR', 'DEVELOPER_DIR',
                                      'LANG', 'LOGNAME') if k in os.environ}
    try:
        result = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True,
                                timeout=240, env=env)
    except (OSError, subprocess.TimeoutExpired):
        raise SigningError(message) from None
    require(not result.returncode, message)
    return result.stdout


def bundle_ids(slug, source_digest=None):
    require(slug in MANIFEST['BUNDLE_IDS'] and slug != 'yhwh-journal',
            'Only LD family apps can use this signer.')
    main = MANIFEST['BUNDLE_IDS'][slug]
    if slug == 'ytdl':
        return [main, MANIFEST['YTDL_SHARE']]
    if slug == 'wobot' and source_digest != MANIFEST['WOBOT_LEGACY']:
        return [main, *MANIFEST['WOBOT_EXTENSIONS']]
    return [main, main + EXTENSIONS[slug]] if slug in EXTENSIONS else [main]


def archive_ids(slug, path):
    return bundle_ids(slug, sha256(path.read_bytes()).hexdigest() if slug == 'wobot' else None)


def unpack(ipa, directory):
    """Extract only regular payload files. Never restore links or AppleDouble."""
    with zipfile.ZipFile(ipa) as archive:
        require(sum(f.file_size for f in archive.infolist()) < 1024**3,
                'Device archive exceeds the extraction limit.')
        for f in archive.infolist():
            if f.filename.startswith('__MACOSX/') or f.filename == 'Payload/':
                continue
            parts = f.filename.rstrip('/').split('/')
            mode = f.external_attr >> 16
            require(len(parts) >= 2 and parts[0] == 'Payload' and parts[1].endswith('.app')
                    and all(p not in ('', '.', '..') and '\\' not in p for p in parts)
                    and stat.S_IFMT(mode) in (0, stat.S_IFREG, stat.S_IFDIR)
                    and not f.filename.lower().endswith('.mobileprovision'),
                    'Unexpected entry in unsigned device archive.')
            if f.is_dir():
                continue
            target = directory.joinpath(*parts[1:])
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(f) as src, target.open('xb') as dst:
                shutil.copyfileobj(src, dst)
            target.chmod(0o755 if mode & 0o111 else 0o644)
    apps = list(directory.glob('*.app'))
    require(len(apps) == 1 and apps[0].is_dir() and not list(apps[0].rglob('*.app')),
            'Expected exactly one iPhone app.')
    return apps[0]


def targets(app, ids):
    extensions = list((app / 'PlugIns').glob('*.appex'))
    require(len(extensions) == len(ids) - 1 and set(app.rglob('*.appex')) == set(extensions),
            'Missing or unexpected extension.')
    bundles = {}
    for path in [app, *extensions]:
        info = plistlib.loads((path / 'Info.plist').read_bytes())
        identifier = info['CFBundleIdentifier']
        exe = info['CFBundleExecutable']
        require(identifier not in bundles and (identifier == ids[0] if path == app else identifier in ids[1:])
                and info['CFBundleSupportedPlatforms'] == ['iPhoneOS']
                and info['CFBundlePackageType'] == ('APPL' if path == app else 'XPC!')
                and exe and Path(exe).name == exe and (path / exe).is_file(),
                'Wrong device, executable or bundle identifier.')
        if identifier in MANIFEST['WOBOT_EXTENSIONS']:
            require(info.get('NSExtension', {}).get('NSExtensionPointIdentifier')
                    == MANIFEST['WOBOT_EXTENSIONS'][identifier], 'Incorrect Wobot extension point.')
        (path / exe).chmod(0o755)
        bundles[identifier] = path
    return {identifier: bundles[identifier] for identifier in ids}


def configure_controls(bundles, entitlements):
    # The unsigned builder has no team selected. Resolve AppIdentifierPrefix
    # from the Apple profiles before sealing either Info.plist.
    main, controls = MANIFEST['WOBOT'], MANIFEST['CONTROLS']
    groups = MANIFEST['KEYCHAIN']
    shared = entitlements[main][groups][-1]
    require(entitlements[controls][groups] == [shared], 'Wobot and Controls have different App ID prefixes.')
    for identifier in (main, controls):
        path = bundles[identifier] / 'Info.plist'
        info = plistlib.loads(path.read_bytes())
        info['DiveControlGroup'] = shared
        path.write_bytes(plistlib.dumps(info, fmt=plistlib.FMT_BINARY))


def update_file(app, slug, token, *, exported=False):
    """Only the hosted signer may add an app-specific update token."""
    if slug not in UPDATE_FILES:
        require(token is None, 'Unexpected update configuration for this app.')
        return
    require(isinstance(token, str) and re.fullmatch('[a-f0-9]{32}', token),
            'Missing or invalid private update configuration.')
    path = app / UPDATE_FILES[slug]
    data = token.encode('ascii')
    if exported:
        require(not path.is_symlink() and path.is_file() and path.read_bytes() == data,
                'Xcode changed the private update configuration.')
    else:
        require(not path.exists(), 'Unsigned archive contains a private update configuration.')
        with path.open('xb') as f:
            f.write(data)


def claims(slug, identifier, profile, leaf, team, devices, *, legacy=False):
    """Build only the entitlements declared by these targets, never profile wildcards."""
    main = bundle_ids(slug)[0]
    allowed = profile['Entitlements']
    require(devices and set(map(str.upper, profile['ProvisionedDevices'])) == set(map(str.upper, devices)),
            'The profile does not cover exactly the selected devices.')
    ent = {TEAM: team, APP_ID: allowed[APP_ID], 'get-task-allow': False}
    MANIFEST['validate_profile'](profile, ent, leaf, identifier)
    if slug == 'ytdl':
        ent[MANIFEST['KEYCHAIN']] = MANIFEST['ytdl_groups'](identifier, profile)
    if slug == 'wobot' and not legacy:
        try:
            ent.update(MANIFEST['wobot_claims'](identifier, profile))
        except MANIFEST['InvalidBuild'] as error:
            raise SigningError(str(error)) from None
    if slug in EXTENSIONS:
        group = 'group.' + main
        require(group in allowed.get(GROUPS, []), 'The shared App Group is missing.')
        ent[GROUPS] = [group]
    if identifier == main and slug in ('yhwh-health', 'yhwh-helth'):
        require(allowed.get(HEALTH) is True, 'HealthKit is missing from the app profile.')
        ent[HEALTH] = True
    return ent


@contextmanager
def keychain(work, key, certificate):
    # Rewrap in the legacy P12 format understood by macOS security import.
    # Both CLI passwords are independent random secrets used only on this runner.
    transient = secrets.token_hex(32)
    encryption = (serialization.PrivateFormat.PKCS12.encryption_builder()
                  .kdf_rounds(50000).key_cert_algorithm(pkcs12.PBES.PBESv1SHA1And3KeyTripleDESCBC)
                  .hmac_hash(hashes.SHA1()).build(transient.encode()))
    archive = work / 'distribution.p12'
    archive.write_bytes(pkcs12.serialize_key_and_certificates(
        b'LD family', key, certificate, None, encryption))
    path = work / 'family.keychain-db'
    password = secrets.token_hex(32)
    msg = 'Unable to prepare the temporary signing keychain.'
    original = shlex.split(run(msg, SECURITY, 'list-keychains', '-d', 'user').decode())
    with ExitStack() as cleanup:
        run(msg, SECURITY, 'create-keychain', '-p', password, path)
        cleanup.callback(run, msg, SECURITY, 'delete-keychain', path)
        cleanup.callback(run, msg, SECURITY, 'list-keychains', '-d', 'user', '-s', *original)
        run(msg, SECURITY, 'list-keychains', '-d', 'user', '-s', path, *original)
        run(msg, SECURITY, 'unlock-keychain', '-p', password, path)
        run(msg, SECURITY, 'import', archive, '-P', transient, '-k', path, '-T', CODESIGN)
        archive.unlink()
        run(msg, SECURITY, 'set-key-partition-list', '-S', 'apple-tool:,apple:', '-s',
            '-k', password, path)
        yield certificate.fingerprint(hashes.SHA1()).hex().upper()


def prepare_archive(work, archive, bundles, identity, entitlements, certificate, team):
    """Supply target entitlements to Xcode without executing a project build."""
    app = next(iter(bundles.values()))
    info = plistlib.loads((app / 'Info.plist').read_bytes())
    name = info['CFBundleName']
    properties = {
        'ApplicationPath': 'Applications/' + app.name, 'Architectures': ['arm64'],
        'CFBundleIdentifier': info['CFBundleIdentifier'],
        'CFBundleShortVersionString': info['CFBundleShortVersionString'],
        'CFBundleVersion': info['CFBundleVersion'], 'Team': team,
        'SigningIdentity': certificate.subject.get_attributes_for_oid(x509.NameOID.COMMON_NAME)[0].value,
    }
    (archive / 'Info.plist').write_bytes(plistlib.dumps({
        'ArchiveVersion': 2, 'ApplicationProperties': properties, 'Name': name,
        'SchemeName': name, 'CreationDate': datetime.now(timezone.utc).replace(tzinfo=None),
    }))
    cmd = [CODESIGN, '--force', '--sign', identity, '--timestamp=none']
    libraries = [*app.rglob('*.framework'), *app.rglob('*.dylib')]
    for library in sorted(libraries, key=lambda p: len(p.parts), reverse=True):
        run('Could not sign embedded library.', *cmd, library)
    for identifier, path in reversed(bundles.items()):
        plist = work / (identifier + '.plist')
        plist.write_bytes(plistlib.dumps(entitlements[identifier]))
        run('Could not prepare target for Xcode export.', *cmd,
            '--generate-entitlement-der', '--entitlements', plist, path)


def export(work, archive, identity, team, uuids):
    options = work / 'ExportOptions.plist'
    options.write_bytes(plistlib.dumps({
        'method': 'release-testing', 'destination': 'export', 'signingStyle': 'manual',
        'teamID': team, 'signingCertificate': identity, 'provisioningProfiles': uuids,
        'manageAppVersionAndBuildNumber': False, 'thinning': '<none>',
    }))
    output = work / 'export'
    run('Xcode Release Testing export failed.', '/usr/bin/xcodebuild', '-exportArchive',
        '-archivePath', archive, '-exportPath', output, '-exportOptionsPlist', options)
    exported = list(output.glob('*.ipa'))
    require(len(exported) == 1, 'Expected one signed device package.')
    return exported[0]


def sign(slug: str, source: Path, destination: Path, p12: bytes, password: str,
         profiles: dict[str, bytes], devices: set[str] | None = None, *,
         update_token: str | None = None) -> str:
    """Write a verified ad hoc IPA and return the earliest profile/certificate expiry."""
    ids = archive_ids(slug, source)
    require(sys.platform == 'darwin' and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted',
            'Signing requires a GitHub-hosted Mac.')
    require(set(ids) == profiles.keys(), 'Expected one profile per target.')
    key, certificate, _ = pkcs12.load_key_and_certificates(p12, password.encode())
    require(key and certificate, 'Missing distribution identity.')
    team = certificate.subject.get_attributes_for_oid(x509.NameOID.ORGANIZATIONAL_UNIT_NAME)[0].value
    leaf = certificate.public_bytes(serialization.Encoding.DER)
    expiry = certificate.not_valid_after_utc
    require(certificate.not_valid_before_utc <= datetime.now(timezone.utc) < expiry,
            'Distribution certificate is not currently valid.')

    with TemporaryDirectory() as tmp, ExitStack() as cleanup:
        work = Path(tmp).resolve()
        archive = work / 'Family.xcarchive'
        app = unpack(source, archive / 'Products/Applications')
        bundles = targets(app, ids)
        update_file(app, slug, update_token)
        installed = Path.home() / 'Library/Developer/Xcode/UserData/Provisioning Profiles'
        installed.mkdir(parents=True, exist_ok=True)
        entitlements, uuids = {}, {}
        for identifier, path in bundles.items():
            embedded = path / 'embedded.mobileprovision'
            embedded.write_bytes(profiles[identifier])
            profile = plistlib.loads(run('Apple profile decoding failed.', SECURITY,
                                          'cms', '-D', '-i', embedded))
            if devices is None:
                devices = set(profile['ProvisionedDevices'])
            entitlements[identifier] = claims(slug, identifier, profile, leaf, team, devices,
                                              legacy=slug == 'wobot' and len(ids) == 1)
            expiry = min(expiry, profile['ExpirationDate'].replace(tzinfo=timezone.utc))
            uuid = profile['UUID']
            require(re.fullmatch(r'[A-Fa-f0-9-]{36}', uuid), 'Invalid profile UUID.')
            location = installed / (uuid + '.mobileprovision')
            with location.open('xb') as f:
                cleanup.callback(location.unlink, missing_ok=True)
                f.write(profiles[identifier])
            uuids[identifier] = uuid
        if MANIFEST['CONTROLS'] in bundles:
            configure_controls(bundles, entitlements)
        with keychain(work, key, certificate) as identity:
            prepare_archive(work, archive, bundles, identity, entitlements, certificate, team)
            ipa = export(work, archive, identity, team, uuids)

        # Verify the actual exported payload, including profile and signing identity,
        # before it may leave this runner. The publisher supplies the real package URL.
        MANIFEST['make_manifest'](slug, ipa, 'https://ld0.org/app.ipa', work)
        exported, = (work / 'unpacked/Payload').glob('*.app')
        update_file(exported, slug, update_token, exported=True)
        for i, (identifier, target) in enumerate(bundles.items()):
            path = exported / target.relative_to(app)
            prefix = work / f'exported-{i}-'
            run('Invalid distribution signature.', CODESIGN, '--verify', '--strict',
                '-R', MANIFEST['DISTRIBUTION_SIGNER'], path)
            run('Could not verify signing identity.', CODESIGN, '--display',
                f'--extract-certificates={prefix}', path)
            require(Path(f'{prefix}0').read_bytes() == leaf
                    and (path / 'embedded.mobileprovision').read_bytes() == profiles[identifier],
                    'Xcode changed the distribution certificate or selected profile.')
        destination = Path(destination)
        with destination.open('xb') as dst, ipa.open('rb') as src:
            destination.chmod(0o600)
            shutil.copyfileobj(src, dst)
        return expiry.strftime('%Y-%m-%dT%H:%M:%SZ')
