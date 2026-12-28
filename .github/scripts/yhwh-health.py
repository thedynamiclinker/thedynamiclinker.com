"""Publish the managed YHWH Health build at its canonical download URL."""
import os, runpy, subprocess, time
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
if status != '200':
    raise SystemExit('Cannot verify the installed Health APK')
if not record or record['signer'] != '84d701e4a2c03b2dce1496a2733ba51f662e91d8601574cc72e4a9b8e1461467':
    raise SystemExit('Restore the original managed Health signing record.')
signed = TMP / 'yhwh-health.apk'
api['sign'](ns, APP, unsigned, signed)
signer = api['certificate'](signed)
if signer != record['signer'] or api['metadata'](signed) != (PACKAGE,version):
    raise SystemExit('Signing identity or package mismatch')
digest = api['sha'](signed)
if digest != os.environ['SIGNED_SHA256']:
    raise SystemExit('Signed APK differs from the tested release')
print('Signed Health APK', digest, 'signer', signer, flush=True)
old, code = api['metadata'](prior)
if old != PACKAGE or api['certificate'](prior) != signer or code > version:
    raise SystemExit('Incompatible package, signing identity or version')
if code == version and api['sha'](prior) != digest:
    raise SystemExit('Increase versionCode for a new APK')
if api['sha'](prior) != digest:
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
