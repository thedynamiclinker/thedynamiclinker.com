"""On deploy/nostalgia, bootstrap once, then commit only the two files from prepare.

    python3 .github/scripts/nostalgia.py prepare unsigned.apk transport.der 2

Use the public transport certificate printed by the first run. Keep the APK
signing identity in the independent preview signing store across all releases.
"""
import base64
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

APP = 'nostalgia'
PACKAGE = 'org.rootenterprise.nostalgia.maker'
WORKER = 'yhwh-apk-nostalgia'
DIR = Path('.github/nostalgia')
PLAN = DIR / 'release.json'
ENVELOPE = DIR / 'maker.cms'
RELEASE = APP + '-published'
TRANSPORT = APP + '-transport'
SIGNING = APP + '-signing'
FILE_NAMES = {'AndroidManifest.xml', 'resources.arsc', 'classes.dex',
              'res/drawable/nostalgia_icon.xml', 'res/drawable/notification_icon.xml',
              'res/xml/network_security.xml', 'res/xml/copy_projects.xml'}
# Only the six packaged workshop files. No media, user configs or imported assets.
WORKSHOP = {'res/raw/agent_' + name + '.txt' for name in (
    'index_html', 'base_css', 'workshop_css', 'workshop_js', 'native_agent_js', 'start_js'
)}


TABLET_ICON = {'res/mipmap-sw600dp-anydpi-v26/ic_launcher.xml'}


def verify_bare(apk):
    with ZipFile(apk) as z:
        layouts = (FILE_NAMES, FILE_NAMES | WORKSHOP, FILE_NAMES | WORKSHOP | TABLET_ICON)
        if not any(sorted(z.namelist()) == sorted(files) for files in layouts) or z.testzip():
            raise ValueError('Expected only the unsigned maker manifest, resources and code')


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
            '-validity', '12000', '-dname', 'CN=Nostalgia Maker')
        cert = subprocess.check_output(['keytool', '-exportcert', '-keystore', store,
                                        '-storepass:file', password, '-alias', APP])
        signing = dict(password=password.read_text(), p12=base64.b64encode(store.read_bytes()).decode(),
                       signer=fingerprint(cert))
        save_once(SIGNING, signing)
    transport = api['get'](ns, TRANSPORT)
    if not transport:
        key, cert = work / 'transport.pem', work / 'transport.der'
        run('openssl', 'req', '-new', '-newkey', 'rsa:3072', '-x509', '-nodes', '-days', '3650',
            '-subj', '/CN=Nostalgia Transport', '-keyout', key, '-outform', 'DER', '-out', cert,
            '-addext', 'keyUsage=critical,keyEncipherment', stderr=subprocess.DEVNULL)
        transport = dict(key=key.read_text(), cert=base64.b64encode(cert.read_bytes()).decode())
        save_once(TRANSPORT, transport)
    print('APK signer:', signing['signer'])
    print('Transport public DER:', transport['cert'])


def publish(work):
    plan = json.loads(PLAN.read_text())
    if api['sha'](ENVELOPE) != plan['envelope']:
        raise ValueError('Mismatched release envelope')
    signing = api['get'](ns, SIGNING)
    transport = api['get'](ns, TRANSPORT)
    record = api['get'](ns, RELEASE)
    if not signing or not transport or fingerprint(base64.b64decode(transport['cert'])) != plan['transport']:
        raise RuntimeError('Restore the existing release records')
    if record and (record['signer'] != signing['signer'] or record['code'] > plan['code']):
        raise RuntimeError('Refusing a signer change or downgrade')
    source, signed = work / 'maker.apk', work / (APP + '.apk')
    key = work / 'transport.pem'
    key.write_text(transport['key'])
    run('openssl', 'cms', '-decrypt', '-binary', '-inform', 'DER', '-in', ENVELOPE,
        '-inkey', key, '-out', source)
    key.unlink()
    if api['sha'](source) != plan['sha256']:
        raise ValueError('Unexpected unsigned build')
    verify_bare(source)
    if api['metadata'](source) != (PACKAGE, plan['code']):
        raise ValueError('Unexpected maker package or version')
    run(api['tools']('zipalign'), '-c', '4', source)
    api['sign'](ns, APP, source, signed)
    signer, digest = api['certificate'](signed), api['sha'](signed)
    if plan.get('signed_sha256', digest) != digest:
        raise RuntimeError('Signed APK differs from the tested release')
    if signer != signing['signer']:
        raise RuntimeError('Unexpected signing certificate')
    previous = live()
    if previous is not None:
        old = work / 'previous.apk'
        old.write_bytes(previous)
        old_package, old_code = api['metadata'](old)
        if old_package != PACKAGE or api['certificate'](old) != signer:
            raise RuntimeError('Another channel owns this download')
        if old_code >= plan['code'] and fingerprint(previous) != digest:
            raise RuntimeError('Refusing to replace a newer or different build')
    elif record:
        raise RuntimeError('Previous release missing')
    if previous is None or fingerprint(previous) != digest:
        run('python3', api['TEMP'] / 'publisher/bin/publish-apk', '--name', WORKER, '--', signed, URL)
    for _ in range(15):
        try:
            if all(api['fetch'](url, work / 'remote.apk') == digest
                   for url in [URL, URL.replace('thedynamiclinker.com', 'ld0.org')]):
                break
        except subprocess.CalledProcessError:
            pass
        time.sleep(5)
    else:
        raise RuntimeError('Could not verify release on both hosts')
    api['put'](ns, RELEASE, dict(code=plan['code'], sha256=digest, signer=signer, sha=os.environ['GITHUB_SHA']))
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
