"""Verify and sign the ABC House APK from this run without executing application code."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import secrets
import subprocess
import tempfile
import time
from zipfile import ZipFile

ROOT = 'thedynamiclinker/thedynamiclinker.com'
PACKAGE = 'org.ld0.abchouse'
HOSTS = ('https://ld0.org', 'https://thedynamiclinker.com')
ROUTE = '/yhwh/android/abc-house.apk'
BASELINE = '.github/android-suite/baseline.json'
INPUTS = {'native/abc-house', 'site/abc-house', '.github/workflows/abc-house-apk.yml', '.github/scripts/abc-house-release.py',
          '.github/scripts/android-previews.py', '.github/scripts/wobot-release.py', BASELINE}
MAX_APK = 64 * 1024**2
ASSETS = 'assets/yhwh/ios/ancestral/'
UPDATE_PERMISSIONS = {
    'android.permission.INTERNET',
    'android.permission.REQUEST_INSTALL_PACKAGES',
    'android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION',
}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def payload(path):
    # Compare uncompressed files so retries can keep a published build exactly
    # as served even when its zip timestamps differ from those of a rebuild.
    check(0 < path.stat().st_size <= MAX_APK, 'Unexpected APK size')
    with ZipFile(path) as apk:
        items = apk.infolist()
        names = set(apk.namelist())
        check(len(items) == len(names) <= 1024 and sum(i.file_size for i in items) <= 2 * MAX_APK,
              'Duplicate entries or unexpected archive size')
        check({'classes.dex', 'AndroidManifest.xml', 'resources.arsc', 'assets/abc-house/index.html',
               'assets/abc-house/start.js', 'assets/abc-house/catalog.js', ASSETS + 'abc-house.js',
               ASSETS + 'abc-sudoku.js', ASSETS + 'abc-angry-family.js', ASSETS + 'abc-parents.js',
               ASSETS + 'lutube/parent-voices.js'} <= names,
              'Missing standalone ABC House assets')
        return {name: hashlib.sha256(apk.read(name)).digest() for name in names
                if not name.startswith('META-INF/')}


def current():
    # Concurrent unrelated website and iOS releases do not supersede this APK.
    def ids(ref):
        env = {key: os.environ[key] for key in ('PATH', 'HOME', 'GH_TOKEN')}
        data = subprocess.check_output(['gh', 'api', f'repos/{ROOT}/git/trees/{ref}?recursive=1'],
                                       env=env, timeout=60)
        tree = json.loads(data)
        found = {i['path']: i['sha'] for i in tree['tree'] if i['path'] in INPUTS
                 or re.fullmatch(r'site/yhwh/ios/ancestral/(?:abc-[^/]+|art/(?:abc|pup)-[^/]+|fonts|avatar[.]js|farm-art[.]js|farm-age[.]js|lutube/parent-voices[.]js)', i['path'])}
        check(not tree.get('truncated') and found.keys() >= INPUTS, 'Incomplete ABC House source tree')
        return found
    return ids('master') == ids(os.environ['GITHUB_SHA'])


def live(api, target, suffix=""):
    # A network error, redirect or a missing file on just one host is never
    # evidence that this is a new application.
    digests = set()
    for host in HOSTS:
        status = api['output']('curl', '-sS', '--retry', '3', '--max-time', '90',
                               '--max-filesize', str(MAX_APK), '-H', 'Cache-Control: no-cache',
                               '-o', target, '-w', '%{http_code}', host + ROUTE + suffix)
        check(status in ('200', '404'), 'Unable to check the ABC House release')
        digests.add(api['sha'](target) if status == '200' else None)
    check(len(digests) == 1, 'ABC House downloads disagree')
    return digests.pop()


def provision(api, ns, code, pin, prior, digest, tmp):
    check(os.environ['GITHUB_EVENT_NAME'] == 'push' and code == 1 and
          pin is None and prior is None and digest is None, 'Restore the original ABC House signing identity')
    # Require an unused route and an empty identity namespace before first signing.
    confirm = runpy.run_path(str(Path(__file__).with_name('wobot-release.py')))['confirm_unclaimed']
    confirm('abc-house')
    listing = api['cf'](f'/{ns}/keys?prefix=abc-house-')
    check(listing['success'] and not listing['result'], 'Restore existing ABC House records')
    with tempfile.TemporaryDirectory(dir=tmp) as folder:
        store, password = Path(folder) / 'app.p12', Path(folder) / 'pass'
        password.write_text(secrets.token_urlsafe(32))
        args = ['-keystore', store, '-storepass:file', password, '-alias', 'abc-house']
        subprocess.run(['keytool', '-genkeypair', *args, '-storetype', 'PKCS12',
                        '-keyalg', 'RSA', '-keysize', '3072', '-validity', '12000',
                        '-dname', 'CN=ABC House, O=LD'], check=True)
        signer = hashlib.sha256(subprocess.check_output(['keytool', '-exportcert', *args])).hexdigest()
        identity = dict(package=PACKAGE, signer=signer, password=password.read_text(),
                        p12=base64.b64encode(store.read_bytes()).decode())
    check(current() and api['get'](ns, 'abc-house-signing') is None and api['get'](ns, 'abc-house-published') is None,
          'Refusing to replace an existing ABC House signing or publication record')
    api['put'](ns, 'abc-house-signing', identity)
    for _ in range(20):
        saved = api['get'](ns, 'abc-house-signing')
        if saved is not None:
            check(saved == identity, 'Unexpected ABC House signing identity')
            return signer
        time.sleep(5)
    raise RuntimeError('Could not confirm persistence of the ABC House signing identity')


def publish():
    check(os.environ.get('GITHUB_REPOSITORY') == ROOT and os.environ.get('GITHUB_REF') == 'refs/heads/master'
          and os.environ.get('GITHUB_EVENT_NAME') in ('push', 'workflow_dispatch'), 'Expected a master release')
    os.umask(0o077)
    helper = Path(__file__).with_name('android-previews.py')
    check(hashlib.sha256(helper.read_bytes()).hexdigest() ==
          'd34c675d7b706e9572e668090f110f4e48450a4354c60abde42a7205a904520e', 'Review the changed signing helper')
    api = runpy.run_path(str(helper))
    tmp = Path(os.environ['RUNNER_TEMP'])
    source = tmp / 'input/abc-house-unsigned.apk'
    check(source.is_file() and not source.is_symlink() and list(source.parent.iterdir()) == [source],
          'Expected one unsigned APK from this run')
    if not current():
        print('Skipping a superseded build.')
        return
    candidate = payload(source)
    api['run'](api['tools']('zipalign'), '-c', '4', source)
    package, code = api['metadata'](source)
    info = api['output'](api['tools']('aapt2'), 'dump', 'badging', source).splitlines()
    check(package == PACKAGE and code >= 16 and 'application-debuggable' not in info and
          not any(line.startswith('native-code:') for line in info), 'Unexpected ABC House build')
    permissions = [line for line in info if line.startswith('uses-permission')]
    check(sorted(permissions) == sorted(f"uses-permission: name='{name}'" for name in UPDATE_PERMISSIONS),
          'ABC House must request only its three update permissions')
    check(subprocess.run([api['tools']('apksigner'), 'verify', source], capture_output=True).returncode != 0,
          'ABC House must arrive unsigned')
    catalog = json.loads(Path(BASELINE).read_text())
    pins = [row for key, row in catalog.items()
            if key == 'abc-house' or row.get('package') == PACKAGE or row.get('file') == 'abc-house.apk']
    check(len(pins) <= 1, 'Ambiguous ABC House catalog pin')
    pin = pins[0] if pins else None
    if pin is not None:
        check(pin['package'] == PACKAGE and pin['file'] == 'abc-house.apk', 'Wrong ABC House catalog entry')
    with tempfile.TemporaryDirectory(dir=tmp) as folder:
        old, signed = Path(folder) / 'old.apk', Path(folder) / 'abc-house.apk'
        digest = live(api, old)
        ns = api['storage']()
        prior = api['get'](ns, 'abc-house-published')
        record = api['get'](ns, 'abc-house-signing')
        if record is None:
            signer = provision(api, ns, code, pin, prior, digest, tmp)
        else:
            check(record.get('package') == PACKAGE, 'Wrong signing record')
            signer = record['signer']
        check(re.fullmatch('[0-9a-f]{64}', signer), 'Invalid signing certificate')
        if digest is None:
            check(pin is None and prior is None and code == 1, 'Previously published APK is missing')
        else:
            pkg, installed = api['metadata'](old)
            check(pkg == PACKAGE and api['certificate'](old) == signer and 1 <= installed <= code,
                  'Wrong live signing identity, package or obsolete candidate')
            for state in (pin, prior):
                if state is not None:
                    check(state['signer'] == signer and state['code'] <= installed and
                          (state['code'] != installed or state['sha256'] == digest),
                          'ABC House download differs from a pinned build')
            if installed == code:
                check(payload(old) == candidate, 'Increase versionCode before publishing changes')
                print(f'Keeping the installed ABC House build {code}, SHA256 {digest}, signer {signer}.')
                return
        api['sign'](ns, 'abc-house', source, signed)
        check(api['certificate'](signed) == signer and api['metadata'](signed) == (PACKAGE, code)
              and payload(signed) == candidate, 'ABC House signature, package or contents changed')
        check(api['get'](ns, 'abc-house-published') == prior and live(api, old) == digest,
              'The existing ABC House release changed during signing')
        if not current():
            print('New source revision arrived. Keeping the current release.')
            return
        env = {k: os.environ[k] for k in ('PATH', 'HOME', 'RUNNER_TEMP', 'ROOT_WRANGLER',
                                         'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID',
                                         'WRANGLER_SEND_METRICS', 'WRANGLER_HIDE_BANNER')}
        api['run']('python3', 'publisher/bin/publish-apk', '--name', 'yhwh-apk-abc-house',
                   '--', signed, HOSTS[1] + ROUTE, env=env)
        digest = api['sha'](signed)
        for _ in range(18):
            try:
                if live(api, old, '?release=' + digest) == digest:
                    break
            except (ValueError, subprocess.CalledProcessError):
                pass
            time.sleep(5)
        else:
            raise RuntimeError('Could not verify ABC House on both domains')
        api['put'](ns, 'abc-house-published', dict(code=code, signer=signer, sha=os.environ['GITHUB_SHA'],
                                             run=int(os.environ['GITHUB_RUN_ID']), sha256=digest))
        print(f'Verified ABC House build {code} on both domains, SHA256 {digest}, signer {signer}.')


if __name__ == '__main__':
    publish()
