"""Sign the vetted Weather build, preserving the original local channel."""
import base64, hashlib, os, runpy, secrets, subprocess, tempfile, time
from pathlib import Path

os.umask(0o077)
api = runpy.run_path('.github/scripts/android-previews.py')
run, output = api['run'], api['output']
APP = 'yhwh-weather-2'
KEY = APP + '-signing'
RELEASE = APP + '-published'
URL = api['HOST'] + APP + '.apk'
TMP = api['TEMP']
PACKAGE = 'com.thedynamiclinker.yhwh.weather.agent'
version = int(os.environ['VERSION_CODE'])
unsigned = TMP / 'build/weather-unsigned.apk'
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
if not record or record.get('signer') != '979d9527ac226668423366ab461bcb26fdc1bd5c20d6ae12a17fd64a7ab7927a':
    raise SystemExit('Restore the existing Weather signing record.')
signed = TMP / (APP + '.apk')
api['sign'](ns, APP, unsigned, signed)
signer = api['certificate'](signed)
if signer != record['signer'] or api['metadata'](signed) != (PACKAGE,version):
    raise SystemExit('Signing identity or package mismatch')
digest = api['sha'](signed)
if digest != os.environ['SIGNED_SHA256']:
    raise SystemExit('Signed APK differs from the tested release')
print('Signed Weather APK', digest, 'signer', signer, flush=True)
if status == '200':
    old, code = api['metadata'](prior)
    if old != PACKAGE or api['certificate'](prior) != signer or code > version:
        raise SystemExit('Incompatible package, signing identity or version')
    if code == version and api['sha'](prior) != digest:
        raise SystemExit('Increase versionCode for a new APK')
# Keep the previous URL as an update-compatible alias. Do not touch yhwh-weather.apk,
# which belongs to a different local Android package.
canonical = api['HOST'] + 'weather.apk'
stable = TMP / 'weather-stable.apk'
stable_status = output('curl', '-sS', '--max-time', '60', '--retry', '2', '-o', stable, '-w', '%{http_code}', canonical)
if stable_status == '200':
    previous_package, previous_code = api['metadata'](stable)
    if previous_package != PACKAGE or api['certificate'](stable) != signer or previous_code > version:
        raise SystemExit('A different channel owns this URL')
    if previous_code == version and api['sha'](stable) != digest:
        raise SystemExit('Increase versionCode first')
elif stable_status != '404':
    raise SystemExit('Could not confirm canonical URL availability')
if stable_status != '200' or api['sha'](stable) != digest:
    run('python3', TMP / 'publisher/bin/publish-apk','--name','yhwh-apk-weather-current','--',signed,canonical)
if status != '200' or api['sha'](prior) != digest:
    run('python3', TMP / 'publisher/bin/publish-apk','--name','yhwh-apk-weather-2','--',signed,URL)
for _ in range(18):
    try:
        for address in [canonical, URL, canonical.replace('thedynamiclinker.com','ld0.org'), URL.replace('thedynamiclinker.com','ld0.org')]:
            if api['fetch'](address, TMP / 'live.apk') != digest:
                raise ValueError('Pending deployment')
        break
    except (ValueError, subprocess.CalledProcessError):
        time.sleep(5)
else:
    raise SystemExit('Weather APK could not be verified on both domains')
api['put'](ns, RELEASE, dict(code=version, sha256=digest, signer=signer, sha=os.environ['BUILD_COMMIT']))
print('Verified YHWH Weather on both domains', digest, signer, os.environ['BUILD_COMMIT'])
