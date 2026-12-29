"""One-time provisioning for the journal's separate Android install."""
import base64
import os
from pathlib import Path
import runpy
import secrets
import subprocess
import tempfile

os.umask(0o077)
api = runpy.run_path(str(Path(__file__).with_name('android-previews.py')))
ns = api['storage']()
get, put = api['get'], api['put']
record = 'yhwh-journal-signing'
saved = get(ns, record)
if saved is None:
    if get(ns, 'yhwh-journal-published'):
        raise RuntimeError('Recover the original signer before releasing another build')
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        password = secrets.token_urlsafe(42)
        (d/'pass').write_text(password)
        subprocess.run(['keytool','-genkeypair','-storetype','PKCS12','-keystore',d/'journal.p12',
            '-alias','journal','-storepass:file',d/'pass','-keyalg','RSA','-keysize','3072',
            '-validity','12000','-dname','CN=YHWH Health Journal','-noprompt'],check=True)
        subprocess.run(['openssl','req','-new','-x509','-newkey','rsa:3072','-nodes',
            '-subj','/CN=LD Journal Package Transport','-days','12000','-keyout',d/'transport.key',
            '-out',d/'transport.pem'],stderr=subprocess.DEVNULL,check=True)
        saved = dict(password=password,p12=base64.b64encode((d/'journal.p12').read_bytes()).decode(),
                     transport=(d/'transport.key').read_text(),public=(d/'transport.pem').read_text())
        put(ns, record, saved)
# Log only the public certificate and the Android certificate fingerprint.
with tempfile.TemporaryDirectory() as d:
    d = Path(d)
    (d/'pass').write_text(saved['password'])
    (d/'journal.p12').write_bytes(base64.b64decode(saved['p12']))
    cert = subprocess.check_output(['keytool','-exportcert','-alias','journal','-keystore',d/'journal.p12','-storepass:file',d/'pass'])
    import hashlib
    print('Journal signer:',hashlib.sha256(cert).hexdigest())
    public = subprocess.check_output(['openssl','x509','-outform','DER'],input=saved['public'].encode())
    print('Journal transport certificate:',base64.b64encode(public).decode())
