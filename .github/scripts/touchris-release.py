"""Sign data from this run only. Never execute app code on the publisher."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import time
from zipfile import ZipFile

ROOT = 'thedynamiclinker/thedynamiclinker.com'
PACKAGE = 'org.ld0.lanternduel'
SIGNER = '397bd22286a2ea260a92654ef0144b17f7e7439c68e8480036aa082be643ce71'
APP = 'touchris-2'
HOSTS = ('https://ld0.org', 'https://thedynamiclinker.com')
ROUTE = '/yhwh/android/' + APP + '.apk'
INPUTS = ('native/touchris-2/android', 'site/yhwh/ios/touchris-2',
          '.github/workflows/touchris-2-apk.yml', '.github/scripts/touchris-release.py')
SIGNATURES = {'META-INF/LANTERN.RSA', 'META-INF/LANTERN.SF', 'META-INF/MANIFEST.MF'}


def payload(apk):
    with ZipFile(apk) as contents:
        entries = contents.infolist()
        if (len(entries) > 1000 or sum(f.file_size for f in entries) > 100 * 1024**2 or
                len(set(contents.namelist())) != len(entries)):
            raise ValueError('Unexpected APK contents')
        return {name: hashlib.sha256(contents.read(name)).hexdigest()
                for name in contents.namelist() if name not in SIGNATURES}


def current():
    # Ignore unrelated concurrent hub commits, including automated IPA promotions.
    def ids(ref):
        env = {k: os.environ[k] for k in ('PATH', 'HOME', 'GH_TOKEN')}
        result = subprocess.check_output(['gh', 'api', f'repos/{ROOT}/git/trees/{ref}?recursive=1'],
                                         timeout=60, env=env)
        tree = json.loads(result)
        hashes = {e['path']: e['sha'] for e in tree['tree'] if e['path'] in INPUTS}
        if tree.get('truncated') or hashes.keys() != set(INPUTS):
            raise ValueError('Incomplete source tree')
        return hashes
    return ids('master') == ids(os.environ['GITHUB_SHA'])


def publish():
    if (os.environ.get('GITHUB_REPOSITORY') != ROOT or os.environ.get('GITHUB_REF') != 'refs/heads/master'
            or os.environ.get('GITHUB_EVENT_NAME') not in ('push', 'workflow_dispatch')):
        raise ValueError('Expected a trusted master release')
    os.umask(0o077)
    script = Path(__file__).with_name('android-previews.py')
    if hashlib.sha256(script.read_bytes()).hexdigest() != 'd34c675d7b706e9572e668090f110f4e48450a4354c60abde42a7205a904520e':
        raise ValueError('Review the updated signing helper before use')
    api = runpy.run_path(str(script))
    tmp = Path(os.environ['RUNNER_TEMP'])
    source = tmp / 'input/touchris-unsigned.apk'
    if not source.is_file() or source.is_symlink() or source.stat().st_size > 50 * 1024**2:
        raise ValueError('Expected one unsigned APK from this run')
    if not current():
        print('A newer source revision has arrived. Skipping this build.')
        return
    api['run'](api['tools']('zipalign'), '-c', '4', source)
    package, code = api['metadata'](source)
    if package != PACKAGE or code < 9:
        raise ValueError('Wrong package or obsolete build')
    with tempfile.TemporaryDirectory(dir=tmp) as folder:
        prior, signed = Path(folder)/'prior.apk', Path(folder)/'signed.apk'
        previous = {api['fetch'](host + ROUTE, prior) for host in HOSTS}
        old_package, old_code = api['metadata'](prior)
        if (len(previous) != 1 or old_package != package or api['certificate'](prior) != SIGNER
                or old_code > code):
            raise ValueError('The live mirrors, signing identity or version have changed')
        ns = api['storage']()
        record = api['get'](ns, APP + '-signing')
        if not record or record.get('package') != package or record.get('signer') != SIGNER:
            raise ValueError('The original TouchRis signing identity is required')
        api['sign'](ns, APP, source, signed)
        if (api['certificate'](signed) != SIGNER or api['metadata'](signed) != (PACKAGE, code) or
                payload(signed) != payload(source)):
            raise ValueError('Signed package verification failed')
        if code == old_code:
            if payload(signed) != payload(prior):
                raise ValueError('Increase versionCode in the TouchRis manifest before publishing changes')
            print(f'Cloud signer verified against live build {code}. Keeping the exact installed release.')
            return
        if not current():
            print('Superseded before publication. Keeping the live build.')
            return
        # Limit publisher access to the existing deployment variables.
        env = {k: os.environ[k] for k in ('PATH', 'HOME', 'RUNNER_TEMP', 'ROOT_WRANGLER',
                                         'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID',
                                         'WRANGLER_SEND_METRICS', 'WRANGLER_HIDE_BANNER')}
        api['run']('python3', 'publisher/bin/publish-apk', '--name', 'yhwh-apk-lantern-duel',
                   '--', signed, HOSTS[1] + ROUTE, env=env)
        digest = api['sha'](signed)
        for _ in range(18):
            try:
                if all(api['fetch'](host + ROUTE + '?release=' + digest, prior) == digest for host in HOSTS):
                    print(f'Verified production build {code} on both domains, SHA256 {digest}.')
                    return
            except subprocess.CalledProcessError:
                pass
            time.sleep(5)
        raise RuntimeError('The two release hosts did not converge')


if __name__ == '__main__':
    publish()
