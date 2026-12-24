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

APP = 'optimal'
PACKAGE = 'com.thedynamiclinker.optimal'
WORKER = 'yhwh-apk-optimal'
DIR = Path('.github/optimal')
PLAN = DIR / 'release.json'
ENVELOPE = DIR / 'optimal.cms'
RELEASE = APP + '-published'
TRANSPORT = APP + '-transport'
SIGNING = APP + '-signing'
def verify_bare(apk):
    with ZipFile(apk) as z:
        names = z.namelist()
        required = {'AndroidManifest.xml','resources.arsc','classes.dex','assets/index.html','assets/engine.js','assets/trace.js','assets/app.js'}
        if not required.issubset(names) or len(set(names)) != len(names) or z.testzip():
            raise ValueError('Missing or invalid Optimal files')
        if any(not (p in required or p.startswith(('assets/', 'res/'))) or '..' in p for p in names):
            raise ValueError('Unexpected file in APK')


def fingerprint(data):
    return hashlib.sha256(data).hexdigest()


def sign_candidate(work):
    plan = json.loads(PLAN.read_text())
    if plan['code'] != 21 or plan['sha256'] != '84f2cda85cd017aec742f04dca9e4fc896f3a4adbeba7e08f544c509fe5951b2':
        raise ValueError('Unexpected candidate source')
    if api['sha'](ENVELOPE) != plan['envelope']:
        raise ValueError('Mismatched release envelope')
    signing = api['get'](ns, SIGNING)
    transport = api['get'](ns, TRANSPORT)
    record = api['get'](ns, RELEASE)
    if not signing or not transport or fingerprint(base64.b64decode(transport['cert'])) != plan['transport']:
        raise RuntimeError('Restore the existing release records')
    if record and (record['signer'] != signing['signer'] or record['code'] > plan['code']):
        raise RuntimeError('Refusing a signer change or downgrade')
    source, signed = work / 'unsigned.apk', work / 'signed.apk'
    key = work / 'transport.pem'
    key.write_text(transport['key'])
    run('openssl', 'cms', '-decrypt', '-binary', '-inform', 'DER', '-in', ENVELOPE,
        '-inkey', key, '-out', source)
    key.unlink()
    if api['sha'](source) != plan['sha256']:
        raise ValueError('Unexpected unsigned build')
    verify_bare(source)
    if api['metadata'](source) != (PACKAGE, plan['code']):
        raise ValueError('Unexpected optimal package or version')
    run(api['tools']('zipalign'), '-c', '4', source)
    api['sign'](ns, APP, source, signed)
    signer, digest = api['certificate'](signed), api['sha'](signed)
    if signer != signing['signer'] or signer != 'c996ea1145eca5e907f031ac751b6d77ef44c9d04476cfcfe2ff9e94009743d1':
        raise RuntimeError('Unexpected signing certificate')
    recipient = DIR / 'candidate-recipient.pem'
    der = subprocess.check_output(['openssl', 'x509', '-in', recipient, '-outform', 'DER'])
    if fingerprint(der) != '2f39426002ec224dfb8685e5c084f8e649dc03429f18852651b2b27510d6a3b2':
        raise ValueError('Unexpected candidate recipient')
    output = Path('candidate-output')
    output.mkdir(mode=0o700)
    encrypted = output / (APP + '.cms')
    run('openssl', 'cms', '-encrypt', '-binary', '-aes-256-cbc', '-outform', 'DER',
        '-in', signed, '-out', encrypted, recipient)
    receipt = dict(package=PACKAGE, version='1.8.1', code=plan['code'],
                   source_commit='cf361b88fa90223df55ca1c4a483b9332289586c', unsigned_sha256=plan['sha256'],
                   sha256=digest, signer=signer, envelope_sha256=api['sha'](encrypted))
    (output / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print('Verified candidate', PACKAGE, plan['code'], digest, signer, flush=True)


if __name__ == '__main__':
    os.umask(0o077)
    api = runpy.run_path(str(Path(__file__).with_name('android-previews.py')))
    run = api['run']
    ns = api['storage']()
    with tempfile.TemporaryDirectory(dir=api['TEMP']) as folder:
        sign_candidate(Path(folder))
