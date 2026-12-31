"""Verify and sign the YTDL APK from this run without executing application code."""
import base64
import hashlib
from io import BytesIO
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
PACKAGE = 'org.rootenterprise.ytdl'
HOSTS = ('https://ld0.org', 'https://thedynamiclinker.com')
ROUTE = '/yhwh/android/ytdl.apk'
BASELINE = '.github/android-suite/baseline.json'
INPUTS = {'native/ytdl', '.github/workflows/ytdl-apk.yml', '.github/scripts/ytdl-release.py',
          '.github/scripts/android-previews.py', BASELINE}
MAX_APK = 96 * 1024**2
RUNTIME = 'assets/runtime.zip'
SITE = 'python/usr/lib/python3.12/site-packages/'
LIBS = {'lib/arm64-v8a/lib' + name + '.so' for name in ('python', 'qjs', 'ffmpeg', 'ffprobe')}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def entries(archive, count, limit):
    items = archive.infolist()
    names = set(archive.namelist())
    check(0 < len(items) == len(names) <= count and sum(i.file_size for i in items) <= limit,
          'Duplicate entries or unexpected archive size')
    check(all(not name.startswith('/') and '..' not in name.split('/') and '\\' not in name
              for name in names), 'Unsafe entry in release')
    return names


def hashes(archive, names):
    result = {}
    for name in names:
        with archive.open(name) as source:
            result[name] = hashlib.file_digest(source, 'sha256').digest()
    return result


def payload(path):
    # Compare the uncompressed files in both ZIP layers. Packaging timestamps
    # change on each build, including timestamps inside the Python environment.
    check(0 < path.stat().st_size <= MAX_APK, 'Unexpected APK size')
    with ZipFile(path) as apk:
        names = entries(apk, 256, 192 * 1024**2)
        check({'classes.dex', 'AndroidManifest.xml', 'resources.arsc', RUNTIME} <= names and
              {name for name in names if name.startswith('lib/')} == LIBS,
              'Expected the complete arm64 YTDL package')
        body = hashes(apk, names - {RUNTIME, 'META-INF/MANIFEST.MF', 'META-INF/YTDL.RSA', 'META-INF/YTDL.SF'})
        with ZipFile(BytesIO(apk.read(RUNTIME))) as runtime:
            files = entries(runtime, 32768, 512 * 1024**2)
            check({'links', 'launcher.py', SITE + 'yt_dlp/__main__.py', SITE + 'yt_dlp_ejs/__init__.py',
                   SITE + 'certifi/cacert.pem', 'ffmpeg/usr/lib/libmp3lame.so'} <= files,
                  'Incomplete YTDL runtime')
            return body, hashes(runtime, files)


def current():
    # Concurrent unrelated website and iOS releases do not supersede this APK.
    def ids(ref):
        env = {key: os.environ[key] for key in ('PATH', 'HOME', 'GH_TOKEN')}
        data = subprocess.check_output(['gh', 'api', f'repos/{ROOT}/git/trees/{ref}?recursive=1'],
                                       env=env, timeout=60)
        tree = json.loads(data)
        found = {i['path']: i['sha'] for i in tree['tree'] if i['path'] in INPUTS}
        check(not tree.get('truncated') and found.keys() == INPUTS, 'Incomplete YTDL source tree')
        return found
    return ids('master') == ids(os.environ['GITHUB_SHA'])


def live(api, target):
    # A network error, redirect or a missing file on just one host is never
    # evidence that this is a new application.
    digests = set()
    for host in HOSTS:
        status = api['output']('curl', '-sS', '--retry', '3', '--max-time', '90',
                               '--max-filesize', str(MAX_APK), '-H', 'Cache-Control: no-cache',
                               '-o', target, '-w', '%{http_code}', host + ROUTE)
        check(status in ('200', '404'), 'Unable to check the YTDL release')
        digests.add(api['sha'](target) if status == '200' else None)
    check(len(digests) == 1, 'YTDL downloads disagree')
    return digests.pop()


def provision(api, ns, code, pin, prior, digest, tmp):
    check(os.environ['GITHUB_EVENT_NAME'] == 'push' and code == 1 and
          pin is None and prior is None and digest is None, 'Restore the original YTDL signing identity')
    with tempfile.TemporaryDirectory(dir=tmp) as folder:
        store, password = Path(folder) / 'app.p12', Path(folder) / 'pass'
        password.write_text(secrets.token_urlsafe(32))
        args = ['-keystore', store, '-storepass:file', password, '-alias', 'ytdl']
        subprocess.run(['keytool', '-genkeypair', *args, '-storetype', 'PKCS12',
                        '-keyalg', 'RSA', '-keysize', '3072', '-validity', '12000',
                        '-dname', 'CN=YTDL'], check=True)
        signer = hashlib.sha256(subprocess.check_output(['keytool', '-exportcert', *args])).hexdigest()
        identity = dict(package=PACKAGE, signer=signer, password=password.read_text(),
                        p12=base64.b64encode(store.read_bytes()).decode())
    check(current() and api['get'](ns, 'ytdl-signing') is None and api['get'](ns, 'ytdl-published') is None,
          'Refusing to replace an existing YTDL signing or publication record')
    api['put'](ns, 'ytdl-signing', identity)
    for _ in range(20):
        saved = api['get'](ns, 'ytdl-signing')
        if saved is not None:
            check(saved == identity, 'Unexpected YTDL signing identity')
            return signer
        time.sleep(5)
    raise RuntimeError('Could not confirm persistence of the YTDL signing identity')


def publish():
    check(os.environ.get('GITHUB_REPOSITORY') == ROOT and os.environ.get('GITHUB_REF') == 'refs/heads/master'
          and os.environ.get('GITHUB_EVENT_NAME') in ('push', 'workflow_dispatch'), 'Expected a master release')
    os.umask(0o077)
    helper = Path(__file__).with_name('android-previews.py')
    check(hashlib.sha256(helper.read_bytes()).hexdigest() ==
          'd34c675d7b706e9572e668090f110f4e48450a4354c60abde42a7205a904520e', 'Review the changed signing helper')
    api = runpy.run_path(str(helper))
    tmp = Path(os.environ['RUNNER_TEMP'])
    source = tmp / 'input/ytdl-unsigned.apk'
    check(source.is_file() and not source.is_symlink() and list(source.parent.iterdir()) == [source],
          'Expected one unsigned APK from this run')
    if not current():
        print('Skipping a superseded build.')
        return
    candidate = payload(source)
    api['run'](api['tools']('zipalign'), '-c', '4', source)
    package, code = api['metadata'](source)
    info = api['output'](api['tools']('aapt2'), 'dump', 'badging', source).splitlines()
    check(package == PACKAGE and code >= 1 and (code != 1 or "versionName='1.0.0'" in info[0].split()) and
          'application-debuggable' not in info and "native-code: 'arm64-v8a'" in info, 'Unexpected YTDL build')
    check(subprocess.run([api['tools']('apksigner'), 'verify', source], capture_output=True).returncode != 0,
          'YTDL must arrive unsigned')
    catalog = json.loads(Path(BASELINE).read_text())
    pins = [row for key, row in catalog.items()
            if key == 'ytdl' or row.get('package') == PACKAGE or row.get('file') == 'ytdl.apk']
    check(len(pins) <= 1, 'Ambiguous YTDL catalog pin')
    pin = pins[0] if pins else None
    if pin is not None:
        check(pin['package'] == PACKAGE and pin['file'] == 'ytdl.apk', 'Wrong YTDL catalog entry')
    with tempfile.TemporaryDirectory(dir=tmp) as folder:
        old, signed = Path(folder) / 'old.apk', Path(folder) / 'ytdl.apk'
        digest = live(api, old)
        ns = api['storage']()
        prior = api['get'](ns, 'ytdl-published')
        record = api['get'](ns, 'ytdl-signing')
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
                          'YTDL download differs from a pinned build')
            if installed == code:
                check(payload(old) == candidate, 'Increase versionCode before publishing changes')
                print(f'Keeping the installed YTDL build {code}, SHA256 {digest}, signer {signer}.')
                return
        api['sign'](ns, 'ytdl', source, signed)
        check(api['certificate'](signed) == signer and api['metadata'](signed) == (PACKAGE, code)
              and payload(signed) == candidate, 'YTDL signature, package or contents changed')
        check(api['get'](ns, 'ytdl-published') == prior and live(api, old) == digest,
              'The existing YTDL release changed during signing')
        if not current():
            print('New source revision arrived. Keeping the current release.')
            return
        env = {k: os.environ[k] for k in ('PATH', 'HOME', 'RUNNER_TEMP', 'ROOT_WRANGLER',
                                         'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID',
                                         'WRANGLER_SEND_METRICS', 'WRANGLER_HIDE_BANNER')}
        api['run']('python3', 'publisher/bin/publish-apk', '--name', 'yhwh-apk-ytdl',
                   '--', signed, HOSTS[1] + ROUTE, env=env)
        digest = api['sha'](signed)
        for _ in range(18):
            try:
                if live(api, old) == digest:
                    break
            except (ValueError, subprocess.CalledProcessError):
                pass
            time.sleep(5)
        else:
            raise RuntimeError('Could not verify YTDL on both domains')
        api['put'](ns, 'ytdl-published', dict(code=code, signer=signer, sha=os.environ['GITHUB_SHA'],
                                             run=int(os.environ['GITHUB_RUN_ID']), sha256=digest))
        print(f'Verified YTDL build {code} on both domains, SHA256 {digest}, signer {signer}.')


if __name__ == '__main__':
    publish()
