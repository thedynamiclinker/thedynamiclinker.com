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

APP = 'ancestral'
PACKAGE = 'org.rootenterprise.ancestral'
WORKER = 'yhwh-apk-ancestral'
DIR = Path('.github/ancestral')
PLAN = DIR / 'release.json'
ENVELOPE = DIR / 'ancestral.cms'
RELEASE = APP + '-published'
TRANSPORT = APP + '-transport'
SIGNING = APP + '-signing'
def verify_bare(apk):
    with ZipFile(apk) as z:
        names = z.namelist()
        required = {'AndroidManifest.xml','resources.arsc','classes.dex','assets/index.html','assets/style.css','assets/app.js'}
        if not required.issubset(names) or len(set(names)) != len(names) or z.testzip():
            raise ValueError('Missing or invalid Ancestral files')
        if any(not (p in required or p.startswith(('assets/', 'res/'))) or '..' in p for p in names):
            raise ValueError('Unexpected file in APK')


def fingerprint(data):
    return hashlib.sha256(data).hexdigest()


def sign_candidate(work):
    plan = json.loads(PLAN.read_text())
    if plan['code'] != 17 or plan['sha256'] != 'f60c242062b8733a390de426fb103bbfe4856ad659ebb533acc943cb1c20a520':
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
        raise ValueError('Unexpected ancestral package or version')
    run(api['tools']('zipalign'), '-c', '4', source)
    api['sign'](ns, APP, source, signed)
    signer, digest = api['certificate'](signed), api['sha'](signed)
    if signer != signing['signer'] or signer != 'e48dd44809dbb89185f923e283a41052b1b0f845094620c1c003a215538ba511':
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
    receipt = dict(package=PACKAGE, version='0.12.1', code=plan['code'],
                   source_commit='d4653c40d2623be63977bfd85474e49cc3e5d806', unsigned_sha256=plan['sha256'],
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
