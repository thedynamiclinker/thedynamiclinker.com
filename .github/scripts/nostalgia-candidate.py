"""Seal the verified bare Maker 1.3.1 for the designated private tester."""
import base64
import hashlib
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile

os.umask(0o077)
repo = Path(__file__).parent
release = runpy.run_path(str(repo / 'nostalgia.py'))
api = runpy.run_path(str(repo / 'android-previews.py'))
material = Path('.github/nostalgia-candidate')
plan = json.loads((material / 'release.json').read_text())
envelope = material / 'maker.cms'
recipient = material / 'recipient.pem'
expected_app = 'e40a924fcd00ee7812bf497f3eb50e3fbc4db3295ee547d98cc94d41ea5d5d2a'
expected_signer = 'f6f8e84900f3f8277e8333a43759d835109f13284176e47737d324d82b3f09c8'
expected_transport = '8aef3db4854e221a0a300e5755e3fdbb667bb7b84a0a1b7cf6c87331c37da29a'
expected_recipient = '2f39426002ec224dfb8685e5c084f8e649dc03429f18852651b2b27510d6a3b2'
recipient_der = subprocess.check_output(['openssl', 'x509', '-in', recipient, '-outform', 'DER'])
if (plan['code'] != 15 or plan['sha256'] != expected_app or plan['transport'] != expected_transport
        or api['sha'](envelope) != plan['envelope'] or hashlib.sha256(recipient_der).hexdigest() != expected_recipient):
    raise ValueError('Unexpected candidate inputs')

namespace = api['storage']()
record = api['get'](namespace, release['RELEASE'])
transport = api['get'](namespace, release['TRANSPORT'])
if (not record or record['signer'] != expected_signer or record['code'] >= plan['code']
        or not transport or hashlib.sha256(base64.b64decode(transport['cert'])).hexdigest() != expected_transport):
    raise RuntimeError('Existing release or transport identity has changed')
with tempfile.TemporaryDirectory(dir=api['TEMP']) as tmp:
    work = Path(tmp)
    key = work / 'transport.pem'
    source = work / 'maker.apk'
    signed = work / 'candidate.apk'
    key.write_text(transport['key'])
    subprocess.run(['openssl', 'cms', '-decrypt', '-binary', '-inform', 'DER', '-in', envelope,
                    '-inkey', key, '-out', source], check=True)
    key.unlink()
    if api['sha'](source) != expected_app or api['metadata'](source) != (release['PACKAGE'], plan['code']):
        raise ValueError('Package, digest or version does not match the verified source build')
    release['verify_bare'](source)
    subprocess.run([api['tools']('zipalign'), '-c', '4', source], check=True)
    api['sign'](namespace, release['APP'], source, signed)
    if api['certificate'](signed) != expected_signer:
        raise ValueError('Unexpected signing identity')
    subprocess.run(['openssl', 'cms', '-encrypt', '-binary', '-aes-256-cbc', '-outform', 'DER',
                    '-in', signed, '-out', 'candidate.cms', recipient], check=True)
    print('Verified candidate', release['PACKAGE'], plan['code'], 'APK SHA256', api['sha'](signed),
          'signer', expected_signer, 'envelope', api['sha'](Path('candidate.cms')))
