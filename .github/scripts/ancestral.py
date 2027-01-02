"""On deploy/ancestral, bootstrap once, then commit only the two files from prepare.

    python3 .github/scripts/ancestral.py prepare unsigned.apk transport.der 2

Use the public transport certificate printed by the first run. Keep the APK
signing identity in the independent preview signing store across all releases.
"""
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import runpy
import secrets
import subprocess
import sys
import tempfile
import time
from zipfile import ZipFile

APP = 'ancestral'
PACKAGE = 'org.rootenterprise.ancestral'
WORKER = 'yhwh-apk-ancestral'
DIR = Path('.github/ancestral')
PLAN = DIR / 'release.json'
ENVELOPE = DIR / 'ancestral.cms'
RELEASE = APP + '-published'
TRANSPORT = APP + '-transport'
SIGNING = APP + '-signing'


# Only the exact native launchers packaged from the two pinned 0.18.1 AARs
# are part of the LuTube build. Old archives contain none of these libraries.
LUTUBE = {
    'lib/arm64-v8a/libffmpeg.so': '1b8d5c371ea79e6e7a1930b31f2ad6a2731e48d75ceddc9c36dffda6e0092401',
    'lib/arm64-v8a/libffprobe.so': 'a4d4a6d1562aa87934e99ee1a43f8090ec1040659cedb667d6edf3aa08408c5e',
    'lib/arm64-v8a/libpython.so': '58ba29cfc5a6d88281c07b2b480fb1d8cce1b78f280b002347f792cfd9cf5901',
    'lib/arm64-v8a/libqjs.so': 'a0fe160a8cd76eec34132f945664856e96687d701e3b1ff28dff44ea1fad13bc',
    'lib/armeabi-v7a/libpython.so': '33fb8c0fd0a6c2b0d8178f68c05c4d62e09d30d49455ec65ce3a4edb52fa74d0',
    'lib/x86/libpython.so': '7984cfef7f1213628043d1b4b025ac2f3697e4f72a3c8dc7a15969af04de36a2',
    'lib/x86_64/libpython.so': '894dd7e4f8dcc47dd8e87b5d2696e0e6eb03d125683e8b81475682fb8f619e87',
}


def verify_bare(apk):
    with ZipFile(apk) as z:
        names = z.namelist()
        required = {'AndroidManifest.xml','resources.arsc','classes.dex','assets/index.html','assets/style.css','assets/app.js'}
        if 'assets/lutube/index.html' in names:
            required.update(LUTUBE)
            if any(name not in names or hashlib.sha256(z.read(name)).hexdigest() != digest
                   for name, digest in LUTUBE.items()):
                raise ValueError('Missing or changed LuTube launcher')
        if not required.issubset(names) or len(set(names)) != len(names) or z.testzip():
            raise ValueError('Missing or invalid Ancestral files')
        if any(not (p in required or p.startswith(('assets/', 'res/'))) or '..' in p for p in names):
            raise ValueError('Unexpected file in APK')


def fingerprint(data):
    return hashlib.sha256(data).hexdigest()


def prepare(apk, der, code):
    verify_bare(apk)
    DIR.mkdir(parents=True, exist_ok=True)
    pem = subprocess.check_output(['openssl', 'x509', '-inform', 'DER', '-in', der])
    subprocess.run(['openssl', 'cms', '-encrypt', '-binary', '-aes256', '-in', apk,
                    '-outform', 'DER', '-out', ENVELOPE, '-recip', '/dev/stdin',
                    '-keyopt', 'rsa_padding_mode:oaep', '-keyopt', 'rsa_oaep_md:sha256'],
                   input=pem, check=True)
    plan = dict(code=int(code), sha256=fingerprint(Path(apk).read_bytes()),
                transport=fingerprint(Path(der).read_bytes()), envelope=fingerprint(ENVELOPE.read_bytes()))
    PLAN.write_text(json.dumps(plan, indent=2) + '\n')
    print(PLAN, ENVELOPE, plan['sha256'])


def live():
    with tempfile.TemporaryDirectory(dir=api['TEMP']) as tmp:
        path = Path(tmp) / "current.apk"
        status = api['output']("curl", "-sS", "--max-time", "90", "--retry", "3",
                               "--output", path, "--write-out", "%{http_code}", URL)
        if status == "404":
            return None
        if status != "200":
            raise RuntimeError("Unexpected download status " + status)
        return path.read_bytes()


def save_once(name, value):
    if api['get'](ns, name) is not None:
        raise RuntimeError('Refusing to replace existing keys')
    api['put'](ns, name, value)
    for _ in range(15):
        if api['get'](ns, name) == value:
            return
        time.sleep(5)
    raise RuntimeError('Could not verify key persistence')


def bootstrap(work):
    signing = api['get'](ns, SIGNING)
    if not signing:
        if api['get'](ns, RELEASE) or live() is not None:
            raise RuntimeError('A previous download exists. Restore its signing record.')
        password, store = work / 'password', work / 'signing.p12'
        password.write_text(secrets.token_urlsafe(32))
        run('keytool', '-genkeypair', '-keystore', store, '-storetype', 'PKCS12',
            '-storepass:file', password, '-alias', APP, '-keyalg', 'RSA', '-keysize', '3072',
            '-validity', '12000', '-dname', 'CN=Ancestral')
        cert = subprocess.check_output(['keytool', '-exportcert', '-keystore', store,
                                        '-storepass:file', password, '-alias', APP])
        signing = dict(password=password.read_text(), p12=base64.b64encode(store.read_bytes()).decode(),
                       signer=fingerprint(cert))
        save_once(SIGNING, signing)
    transport = api['get'](ns, TRANSPORT)
    if not transport:
        key, cert = work / 'transport.pem', work / 'transport.der'
        run('openssl', 'req', '-new', '-newkey', 'rsa:3072', '-x509', '-nodes', '-days', '3650',
            '-subj', '/CN=Ancestral Transport', '-keyout', key, '-outform', 'DER', '-out', cert,
            '-addext', 'keyUsage=critical,keyEncipherment', stderr=subprocess.DEVNULL)
        transport = dict(key=key.read_text(), cert=base64.b64encode(cert.read_bytes()).decode())
        save_once(TRANSPORT, transport)
    print('APK signer:', signing['signer'])
    print('Transport public DER:', transport['cert'])


def publish(work):
    plan = json.loads(PLAN.read_text())
    if api['sha'](ENVELOPE) != plan['envelope']:
        raise ValueError('Mismatched release envelope')
    with ThreadPoolExecutor(max_workers=4) as pool:
        predecessor = pool.submit(live)
        signing, transport, record = pool.map(lambda name: api['get'](ns, name), (SIGNING, TRANSPORT, RELEASE))
        previous = predecessor.result()
    if not signing or not transport or fingerprint(base64.b64decode(transport['cert'])) != plan['transport']:
        raise RuntimeError('Restore the existing release records')
    if record and (record['signer'] != signing['signer'] or record['code'] > plan['code']):
        raise RuntimeError('Refusing a signer change or downgrade')
    source, signed = work / 'unsigned.apk', work / (APP + '.apk')
    key = work / 'transport.pem'
    key.write_text(transport['key'])
    run('openssl', 'cms', '-decrypt', '-binary', '-inform', 'DER', '-in', ENVELOPE,
        '-inkey', key, '-out', source)
    key.unlink()
    if api['sha'](source) != plan['sha256']:
        raise ValueError('Unexpected unsigned build')
    verify_bare(source)
    if api['metadata'](source) != (PACKAGE, plan['code']):
        raise ValueError('Unexpected ancestral package or version')
    candidate = json.loads((DIR / 'candidate.json').read_text())
    manifest = api['output'](api['tools']('aapt2'), 'dump', 'badging', source).splitlines()[0]
    if plan['code'] != candidate['version_code'] or f"versionName='{candidate['version_name']}'" not in manifest.split():
        raise ValueError('The candidate version differs from the built APK')
    run(api['tools']('zipalign'), '-c', '4', source)
    api['sign'](ns, APP, source, signed)
    signer, digest = api['certificate'](signed), api['sha'](signed)
    if plan.get('signed_sha256', digest) != digest:
        raise RuntimeError('Signed APK differs from the tested release')
    if candidate.get('tested_sha256') and digest != candidate['tested_sha256']:
        raise RuntimeError('Signed APK differs from the install-tested candidate')
    if signer != signing['signer']:
        raise RuntimeError('Unexpected signing certificate')
    if previous is not None:
        old = work / 'previous.apk'
        old.write_bytes(previous)
        old_package, old_code = api['metadata'](old)
        if old_package != PACKAGE or api['certificate'](old) != signer:
            raise RuntimeError('Another channel owns this download')
        print(f'Previous APK verified: code {old_code}, signer {signer}, SHA256 {fingerprint(previous)}')
        if old_code >= plan['code'] and fingerprint(previous) != digest:
            raise RuntimeError('Refusing to replace a newer or different build')
    elif record:
        raise RuntimeError('Previous release missing')
    tested = api['TEMP'] / 'ancestral-digest'
    if '--stage' in sys.argv:
        if previous is None:
            raise RuntimeError('Missing previous production installation for upgrade test')
        (api['TEMP'] / 'ancestral-predecessor.apk').write_bytes(previous)
        (api['TEMP'] / 'ancestral-live.apk').write_bytes(signed.read_bytes())
        tested.write_text(digest)
        return
    if 'device_run_id' in candidate and tested.read_text().strip() != digest:
        raise RuntimeError('Signed release differs from the Android-tested package')
    if previous is None or fingerprint(previous) != digest:
        run('python3', api['TEMP'] / 'publisher/bin/publish-apk', '--name', WORKER, '--', signed, URL)
    for attempt in range(15):
        try:
            mirrors = (URL, URL.replace('thedynamiclinker.com', 'ld0.org'))
            with ThreadPoolExecutor(max_workers=2) as pool:
                hashes = list(pool.map(api['fetch'], mirrors, (work / 'primary.apk', work / 'alias.apk')))
            if hashes == [digest, digest]:
                break
        except subprocess.CalledProcessError:
            pass
        time.sleep(min(5, 1 + attempt))
    else:
        raise RuntimeError('Could not verify release on both hosts')
    if not record or record.get('sha256') != digest or record.get('sha') != candidate['commit']:
        api['put'](ns, RELEASE, dict(code=plan['code'], sha256=digest, signer=signer,
                                     sha=candidate['commit'], publisher=os.environ['GITHUB_SHA'], run=candidate['run_id']))
    (api['TEMP'] / 'ancestral-digest').write_text(digest)
    print(f"Verified both hosts, {PACKAGE} code {plan['code']} SHA256 {digest} signer {signer}")


if __name__ == '__main__':
    os.umask(0o077)
    if sys.argv[1:] and sys.argv[1] == 'prepare':
        prepare(*sys.argv[2:])
    else:
        api = runpy.run_path(str(Path(__file__).with_name('android-previews.py')))
        URL = api['HOST'] + APP + '.apk'
        run = api['run']
        ns = api['storage']()
        with tempfile.TemporaryDirectory(dir=api['TEMP']) as folder:
            (publish if PLAN.is_file() else bootstrap)(Path(folder))
