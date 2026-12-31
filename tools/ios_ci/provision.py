"""One-machine setup and renewal. The App Store Connect key never leaves this machine."""
import argparse
from base64 import b64encode
import fcntl
import gzip
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
import tempfile
import uuid

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from family_apple import Apple, BUNDLES, EXTENSIONS, HEALTH, MissingCapability, MissingGroup, ProvisionError


REPO = 'thedynamiclinker/thedynamiclinker.com'
ENV = 'environments/coo-ios'
POLICY = {'protected_branches': False, 'custom_branch_policies': True}
SWITCH = 'actions/variables/COO_FAMILY_ENABLED'
MARKER = ENV + '/variables/COO_SETUP_ID'
APPS = {k: v for k, v in BUNDLES.items() if k != 'yhwh-journal'}
RESTORE = 'Existing COO setup detected. Restore the original ~/.config/ld0-coo and its Apple key before retrying.'
KEY_NAME = re.compile(r'AuthKey_([A-Z0-9]{10})\.p8')


def require(ok, message):
    if not ok:
        raise ProvisionError(message)


def gh(*args, data=b'', missing=False):
    # Prefer a fixed host, no command-line secret values, no debug traces or response dumps.
    env = {k: v for k, v in os.environ.items() if k in {
        'PATH', 'HOME', 'LANG', 'XDG_CONFIG_HOME', 'GH_CONFIG_DIR', 'GH_TOKEN',
        'GITHUB_TOKEN', 'DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR'}}
    env.update(GH_HOST='github.com', GH_PROMPT_DISABLED='1', GH_NO_UPDATE_NOTIFIER='1')
    try:
        result = subprocess.run(['gh', *args], env=env, input=data, capture_output=True, timeout=90)
    except FileNotFoundError:
        raise ProvisionError('Install GitHub CLI (gh) before continuing.') from None
    except subprocess.TimeoutExpired:
        raise ProvisionError('GitHub timed out. Retry from this machine to reconcile the setup.') from None
    if result.returncode:
        if missing and b'HTTP 404' in result.stderr:
            return None
        if args[0] == 'auth':
            raise ProvisionError('Run gh auth login --hostname github.com with an LD repository admin account.')
        raise ProvisionError('GitHub failed during ' + ' '.join(args[:2]) +
                             '. Check repository admin, environments, variables, secrets and Actions access.')
    return result.stdout


def api(path, method='GET', body=None, *, missing=False):
    args = ['api', f'repos/{REPO}/{path}'.rstrip('/'), '--method', method]
    if body is not None:
        args.extend(['--input', '-'])
    result = gh(*args, data=json.dumps(body).encode() if body is not None else b'', missing=missing)
    return json.loads(result) if result else None


def variable(path, value):
    base, name = path.rsplit('/', 1)
    current = api(path, missing=True)
    fields = {'name': name, 'value': value}
    if current is None:
        api(base, 'POST', fields)
    elif current.get('value') != value:
        api(path, 'PATCH', fields)
    require(api(path)['value'] == value, 'Could not verify ' + name)


def secret(name, value):
    require(0 < len(value) <= 48 * 1024, f'{name} exceeds the GitHub secret size limit.')
    gh('secret', 'set', name, '--repo', REPO, '--env', 'coo-ios', data=value.encode('ascii'))


def github_access():
    gh('auth', 'status', '--hostname', 'github.com')
    repo = api('')
    require(repo.get('id') == 1483459560 and repo.get('full_name') == REPO and
            repo.get('default_branch') == 'master' and repo.get('permissions', {}).get('admin'),
            'Use a GitHub administrator of ' + REPO + ' on its master branch.')
    require(api('actions/workflows/coo-family.yml').get('state') == 'active',
            'The COO family workflow must be installed and enabled on master.')


def verify_branch(state):
    message = 'Refusing to use coo-ios. Its only allowed deployment rule must be the branch master.'
    require(api(ENV).get('deployment_branch_policy') == POLICY, message)
    rules = api(ENV + '/deployment-branch-policies')
    require(rules['total_count'] == 1 and len(rules['branch_policies']) == 1, message)
    rule = rules['branch_policies'][0]
    # GitHub's legacy policy response may omit 'type'. Accept that only
    # for the exact rule ID created by this computer with type=branch.
    pinned = bool(state.get('branch_rule')) and state['branch_rule'] == rule.get('id')
    require(rule['name'] == 'master' and (rule.get('type') == 'branch'
            or (rule.get('type') is None and pinned)), message)


def setup_id(state):
    # Bind the stored credentials, not a particular path or selection of devices.
    keys = ('issuer', 'key_hash', 'signing_pem', 'password', 'invite')
    return sha256(json.dumps([state[k] for k in keys]).encode()).hexdigest()


def check_existing(state):
    env = api(ENV, missing=True)
    if env is None:
        require(not (state and state.get('configured')) and api(SWITCH, missing=True) is None, RESTORE)
        return
    require(state, RESTORE)
    marker = api(MARKER, missing=True)
    if marker is None:
        # A failed first setup may have stopped before the branch rule or initial variable.
        require(not state.get('configured') and env.get('deployment_branch_policy') == POLICY
                and api(SWITCH, missing=True) is None and api(ENV + '/secrets')['total_count'] == 0
                and api(ENV + '/variables')['total_count'] == 0, RESTORE)
        return
    require(marker.get('value') == setup_id(state), RESTORE)
    verify_branch(state)


def claim_environment(state, path):
    check_existing(state)
    if not api(ENV, missing=True):
        api(ENV, 'PUT', {'deployment_branch_policy': POLICY})
    if api(MARKER, missing=True) is None:
        if api(ENV + '/deployment-branch-policies')['total_count'] == 0:
            created = api(ENV + '/deployment-branch-policies', 'POST', {'name': 'master', 'type': 'branch'})
            require(created and created.get('name') == 'master' and created.get('type', 'branch') == 'branch',
                    'GitHub did not confirm creation of the requested deployment branch policy.')
            state['branch_rule'] = created['id']
            checkpoint(path, state)
        verify_branch(state)
        # POST only. Concurrent initializers cannot replace someone else's fingerprint.
        api(ENV + '/variables', 'POST', {'name': 'COO_SETUP_ID', 'value': setup_id(state)})
    check_existing({**state, 'configured': True})


def private_dir():
    folder = Path.home() / '.config' / 'ld0-coo'
    root = Path(__file__).resolve().parents[2]
    require(not folder.is_symlink() and not folder.resolve().is_relative_to(root)
            and not any((p / '.git').exists() for p in (folder, *folder.parents)),
            'Keep the COO configuration outside all Git checkouts.')
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = folder.lstat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o700,
            'The local COO configuration directory must be owned by you with permissions 0700.')
    return folder


def read_private(path, *, apple_key=False):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as src:
        info = os.fstat(src.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1
                and 0 < info.st_size < 65536, 'Use a private file owned by your account.')
        if apple_key and info.st_mode & 0o077:
            os.fchmod(src.fileno(), 0o600)
        else:
            require(not info.st_mode & 0o077, 'Protect the local COO configuration with permissions 0600.')
        return src.read()


def checkpoint(path, state):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        out.write(json.dumps(state).encode())
        out.flush()
        os.fsync(out.fileno())
    os.replace(out.name, path)
    directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def select_key(explicit, state, prompt):
    if explicit or state:
        selected = Path(explicit or state['key_path']).expanduser()
    else:
        keys = sorted({p.absolute() for base in (Path.cwd(), Path.home() / 'Downloads')
                       for p in base.glob('AuthKey_*.p8') if KEY_NAME.fullmatch(p.name) and p.is_file()})
        if len(keys) == 1:
            selected = keys[0]
        else:
            for i, p in enumerate(keys, 1):
                print(f'{i}. {p}')
            choice = prompt('Choose a key number or enter the path to AuthKey_XXXXXXXXXX.p8: ').strip()
            selected = keys[int(choice)-1] if choice.isdecimal() and 0 < int(choice) <= len(keys) else Path(choice).expanduser()
    match = KEY_NAME.fullmatch(selected.name)
    require(match and selected.is_file(), 'Provide the downloaded App Store Connect team AuthKey_XXXXXXXXXX.p8 file with --key.')
    return selected.absolute(), match[1]


def identity(args, state, prompt):
    key, kid = select_key(args.key, state, prompt)
    issuer = args.issuer or (state and state['issuer']) or prompt('App Store Connect team Issuer ID: ').strip()
    try:
        issuer = str(uuid.UUID(issuer))
    except ValueError:
        raise ProvisionError('Use the Issuer ID UUID from App Store Connect > Users and Access > Integrations.') from None
    p8 = read_private(key, apple_key=True)
    digest = sha256(p8).hexdigest()
    if state:
        require(state['issuer'] == issuer and state['kid'] == kid and state['key_hash'] == digest, RESTORE)
    else:
        signing = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        state = dict(issuer=issuer, kid=kid, key_hash=digest, invite=secrets.token_hex(16),
                     password=secrets.token_hex(24), signing_pem=signing.private_bytes(
                         serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                         serialization.NoEncryption()).decode())
    apple = Apple(issuer, kid, p8, state['signing_pem'].encode())
    state['key_path'] = str(key)
    return state, apple


def b64(value):
    return b64encode(value).decode('ascii')


def profiles(apple, repair_prompt=None):
    ready = {}
    pending = []

    def collect(slug, refresh=False):
        bundle = APPS[slug]
        try:
            items = apple.profiles(slug, bundle, refresh=True) if refresh else apple.profiles(slug, bundle)
            expected = {bundle}
            if slug in EXTENSIONS:
                expected.add(bundle + '.' + EXTENSIONS[slug])
            require(set(items) == expected and all(items.values()), 'Incomplete profile set.')
            payload = json.dumps({key: b64(value) for key, value in items.items()}, separators=(',', ':'))
            packed = b64(gzip.compress(payload.encode(), mtime=0))
            require(len(packed) <= 48 * 1024, 'Profiles exceed the GitHub secret limit.')
            ready[slug] = packed
            print(f'{slug} profiles verified.')
        except ProvisionError as exc:
            print(f'{slug} pending. {exc}', file=sys.stderr)
            if isinstance(exc, MissingCapability) and slug in EXTENSIONS:
                if not refresh:
                    pending.append(slug)
                if isinstance(exc, MissingGroup):
                    print(f'Assign group.{bundle} to both {bundle} and {bundle}.{EXTENSIONS[slug]} using '
                          'https://developer.apple.com/account/resources/identifiers/list/applicationGroup '
                          'and https://developer.apple.com/account/resources/identifiers/list/bundleId', file=sys.stderr)
                if slug in HEALTH:
                    print(f'Check HealthKit on the main app {bundle}.', file=sys.stderr)

    for slug in APPS:
        collect(slug)
    if pending and repair_prompt:
        print('Check these apps in Apple Developer: ' + ', '.join(pending), file=sys.stderr)
        print('Instructions: https://ld0.org/yhwh/ios/todo/#extensions', file=sys.stderr)
        answer = repair_prompt('After saving the assignments, type yes to recheck and replace incomplete profiles once: ')
        if answer.strip().lower() == 'yes':
            for slug in pending:
                collect(slug, refresh=True)
    require(ready, 'No profiles were ready. Resolve the Apple errors and rerun this command.')
    return ready


def publish(state, apple, ready):
    check_existing(state)
    # Do not let new scheduled jobs consume a mixture of old and new profiles.
    variable(SWITCH, 'false')
    variable(ENV + '/variables/COO_READY_APPS', 'pending')
    secret('COO_FAMILY_P12', b64(apple.p12(state['password'])))
    secret('COO_FAMILY_PASSWORD', state['password'])
    secret('COO_FAMILY_INVITE', state['invite'])
    for slug, packed in ready.items():
        secret('COO_PROFILE_' + slug.upper().replace('-', '_'), packed)
    check_existing(state)
    variable(ENV + '/variables/COO_READY_APPS', ','.join(sorted(ready)))
    variable(SWITCH, 'true')
    gh('workflow', 'run', 'coo-family.yml', '--repo', REPO, '--ref', 'master')


def run(args, path, prompt):
    github_access()
    state = json.loads(read_private(path)) if path.exists() else None
    check_existing(state)
    fresh = not state
    repair = getattr(args, 'repair_extensions', False)
    if repair:
        require(not fresh and state.get('configured') and not args.udid,
                'Repair needs the original COO setup and its saved devices. Do not pass --udid.')
        previous = set(api(ENV + '/variables/COO_READY_APPS')['value'].split(','))
        require(previous <= set(APPS), 'Finish the last setup before repairing profiles.')
    state, apple = identity(args, state, prompt)
    if fresh:
        # Authenticate before committing an issuer typo to disk. Save the RSA key
        # before any Apple write so interrupted requests never rotate certificates.
        next(apple._list('devices', **{'filter[platform]': 'IOS', 'filter[status]': 'ENABLED'}), None)
        checkpoint(path, state)
    claim_environment(state, path)
    state['configured'] = True
    checkpoint(path, state)
    selected = args.udid or state.get('udids')
    apple.prepare(set(selected) if selected else None)
    state['udids'] = selected
    checkpoint(path, state)
    print(f'Apple verified {len(apple.devices)} enabled iPhones or iPads.')
    ready = profiles(apple, prompt if repair else None)
    if repair:
        require(previous <= ready.keys(), 'A previously ready app failed verification. No GitHub profiles changed.')
        require((ready.keys() - previous) & EXTENSIONS.keys() or set(ready) == set(APPS),
                'No additional extension app is ready. The existing release and GitHub profiles are unchanged.')
    publish(state, apple, ready)
    print(f'Queued {len(ready)}/{len(APPS)} apps. Follow https://github.com/{REPO}/actions/workflows/coo-family.yml')
    if len(ready) < len(APPS):
        print('Repeat this command after resolving pending apps. Keep the same local configuration.')
    return state['invite']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--key', help='Local path to the App Store Connect Admin team key')
    parser.add_argument('--issuer', help='Team Issuer ID (UUID)')
    parser.add_argument('--repair-extensions', action='store_true',
                        help='Recheck App Groups and HealthKit on the original setup computer and retry after a portal edit.')
    parser.add_argument('--udid', action='append', help='Limit to an enabled iPhone or iPad. Repeat to include more. Selection persists.')
    args = parser.parse_args()
    os.umask(0o077)
    require(not os.environ.get('CI') and not os.environ.get('GITHUB_ACTIONS'), 'Run only from a local terminal.')
    folder = private_dir()
    try:
        tty = open('/dev/tty', 'w', encoding='utf-8')
    except OSError:
        raise ProvisionError('Run the setup directly in a local interactive terminal.') from None
    with tty, open('/dev/tty', 'r', encoding='utf-8') as terminal, open(folder / '.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)

        def prompt(label):
            print(label, file=tty, end='', flush=True)
            return terminal.readline().strip()

        invite = run(args, folder / 'state.json', prompt)
        print('Private family link. Open once per registered device in Safari after publication.', file=tty)
        print('https://ld0.org/yhwh/ios/#family=' + invite, file=tty)


if __name__ == '__main__':
    try:
        main()
    except ProvisionError as error:
        sys.exit(str(error))
    except BlockingIOError:
        sys.exit('Another COO setup is running.')
    except Exception as error:
        sys.exit(f'Local setup stopped ({type(error).__name__}). Check the terminal, saved state and network, then retry.')
