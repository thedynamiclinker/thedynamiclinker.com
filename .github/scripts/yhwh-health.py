"""Publish the managed YHWH Health build at its canonical download URL."""
import base64, hashlib, os, runpy, secrets, subprocess, tempfile, time
from pathlib import Path

os.umask(0o077)
api = runpy.run_path('.github/scripts/android-previews.py')
run, output = api['run'], api['output']
# Keep the existing private signing records independent of the public filename.
APP = 'yhwh-health-2'
KEY = APP + '-signing'
RELEASE = APP + '-published'
URL = api['HOST'] + 'yhwh-health.apk'
TMP = api['TEMP']
PACKAGE = 'com.thedynamiclinker.yhwh.health.mobile'
version = int(os.environ['VERSION_CODE'])
unsigned = TMP / 'build/health-unsigned.apk'
if unsigned.is_symlink() or api['sha'](unsigned) != os.environ['BUILD_SHA256']:
    raise SystemExit('Wrong build digest')
if api['metadata'](unsigned) != (PACKAGE, version):
    raise SystemExit('Unexpected Android package or version')
run(api['tools']('zipalign'), '-c', '4', unsigned)
ns = api['storage']()
record = api['get'](ns, KEY)
prior = TMP / 'previous.apk'
status = output('curl', '-sS', '--max-time', '60', '--retry', '2', '-o', prior, '-w', '%{http_code}', URL)
if status not in ('404', '200'):
    raise SystemExit('Cannot determine prior version: ' + status)
if not record:
    if status != '404' or api['get'](ns, RELEASE):
        raise SystemExit('An earlier release exists. Restore the original Health 2 key.')
    with tempfile.TemporaryDirectory(dir=TMP) as work:
        password, store = Path(work) / 'password', Path(work) / 'health.p12'
        password.write_text(secrets.token_urlsafe(32))
        run('keytool','-genkeypair','-keystore',store,'-storetype','PKCS12',
            '-storepass:file',password,'-alias',APP,'-keyalg','RSA','-keysize','3072',
            '-validity','12000','-dname','CN=YHWH Health 2')
        cert = subprocess.check_output(['keytool','-exportcert','-keystore',store,
                                        '-storepass:file',password,'-alias',APP])
        record = dict(password=password.read_text(), p12=base64.b64encode(store.read_bytes()).decode(),
                      signer=hashlib.sha256(cert).hexdigest())
        api['put'](ns, KEY, record)
    for _ in range(15):
        if api['get'](ns, KEY) == record:
            break
        time.sleep(5)
    else:
        raise SystemExit('Could not confirm signing record')
signed = TMP / 'yhwh-health.apk'
api['sign'](ns, APP, unsigned, signed)
signer = api['certificate'](signed)
if signer != record['signer'] or api['metadata'](signed) != (PACKAGE,version):
    raise SystemExit('Signing identity or package mismatch')
digest = api['sha'](signed)
if digest != os.environ['SIGNED_SHA256']:
    raise SystemExit('Signed APK differs from the tested release')
print('Signed Health APK', digest, 'signer', signer, flush=True)
# The original locally signed APK is the only allowed package transition.
legacy = status == '200' and api['sha'](prior) == '300b8cdf56cb350731070e90f6459f9cff923c09c69905542b4d78807117a8a9'
if legacy:
    live = api['fetch'](api['HOST'] + APP + '.apk', TMP / 'managed.apk')
    if live != digest:
        raise SystemExit('Managed APK has changed. Check the latest signed build.')
    print('Replacing local 1.2.1 with the byte-identical managed download', live)
elif status == '200':
    old, code = api['metadata'](prior)
    if old != PACKAGE or api['certificate'](prior) != signer or code > version:
        raise SystemExit('Incompatible package, signing identity or version')
    if code == version and api['sha'](prior) != digest:
        raise SystemExit('Increase versionCode for a new APK')
if status != '200' or api['sha'](prior) != digest:
    run('python3', TMP / 'publisher/bin/publish-apk','--name','yhwh-apk-health','--',signed,URL)
for _ in range(18):
    try:
        for address in [URL, URL.replace('thedynamiclinker.com', 'ld0.org')]:
            if api['fetch'](address, TMP / 'live.apk') != digest:
                raise ValueError('Pending deployment')
        break
    except (ValueError, subprocess.CalledProcessError):
        time.sleep(5)
else:
    raise SystemExit('Health APK could not be verified on both domains')
api['put'](ns, RELEASE, dict(code=version, sha256=digest, signer=signer, sha=os.environ['BUILD_COMMIT']))
print('Verified YHWH Health on both domains', digest)
