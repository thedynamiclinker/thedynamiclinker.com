"""Sign only the new Helth package from its dedicated release inbox."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import secrets
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
TEMP = Path(os.environ['RUNNER_TEMP'])
PIN = HERE.parent / 'helth-source.txt'
STATE = TEMP / 'helth-state.json'
PLAN = TEMP / 'helth-build.json'
APK = TEMP / 'helth-unsigned.apk'
PACKAGE = 'org.ld0.yhwh.helth'
URL = 'https://thedynamiclinker.com/yhwh/android/yhwh-helth.apk'
HOSTS = (URL, URL.replace('thedynamiclinker.com', 'ld0.org'))
API = runpy.run_path(str(HERE / 'android-previews.py'))
BUILD = runpy.run_path(str(HERE / 'public-android.py'))
PRIVATE = runpy.run_path(str(HERE / 'private-builds.py'))
CONFIG = BUILD['CONFIG']
PINNED = next((v for v in CONFIG.values() if v['package'] == PACKAGE), None)



def check(condition, error):
    if not condition:
        raise ValueError(error)


def current(url, target):
    status = API['output']('curl', '-sS', '--retry', '3', '--max-time', '45',
                           '-H', 'Cache-Control: no-cache', '-o', target, '-w', '%{http_code}', url)
    check(status in ('200', '404'), 'Unable to verify the existing Helth download')
    return status == '200'


def provision(ns):
    # Only the initial publisher rollout can create an identity. Never recreate
    # a lost signing record after release, even if the download is unavailable.
    check(os.environ['GITHUB_EVENT_NAME'] == 'push' and not PIN.exists() and not PINNED,
          'Restore the original Helth signing record')
    with tempfile.TemporaryDirectory(dir=TEMP) as tmp:
        store, password = Path(tmp) / 'app.p12', Path(tmp) / 'pass'
        for url in HOSTS:
            check(not current(url, Path(tmp) / 'existing.apk'), 'A Helth preview already exists')
        password.write_text(secrets.token_urlsafe(32))
        args = ['-keystore', store, '-storepass:file', password, '-alias', 'helth']
        subprocess.run(['keytool', '-genkeypair', *args, '-storetype', 'PKCS12',
                        '-keyalg', 'RSA', '-keysize', '3072', '-validity', '12000',
                        '-dname', 'CN=YHWH Helth'], check=True)
        cert = subprocess.check_output(['keytool', '-exportcert', *args])
        signer = hashlib.sha256(cert).hexdigest()
        record = dict(signer=signer, password=password.read_text(),
                      p12=base64.b64encode(store.read_bytes()).decode())
        check(API['get'](ns, 'helth-signing') is None and API['get'](ns, 'helth-published') is None,
              'Refusing to replace an existing signing or release record')
        API['put'](ns, 'helth-signing', record)
        for _ in range(20):
            if API['get'](ns, 'helth-signing') == record:
                return signer
            time.sleep(5)
    raise RuntimeError('Could not verify persistence of the Helth identity')


def identity():
    ns = API['storage']()
    prior = API['get'](ns, 'helth-published')
    record = API['get'](ns, 'helth-signing')
    if record is None:
        check(prior is None, 'Missing original Helth signing record')
        signer = provision(ns)
    else:
        signer = record['signer']
    check(re.fullmatch('[0-9a-f]{64}', signer), 'Invalid signing fingerprint')
    check(not PINNED or PINNED['signer'] == signer, 'Helth catalog certificate mismatch')
    check(not prior or prior['signer'] == signer, 'Helth publisher certificate mismatch')
    print('Helth preview certificate SHA-256:', signer, flush=True)
    STATE.write_text(json.dumps(dict(signer=signer, code=prior['code'] if prior else 0,
                                     sha=prior['sha'] if prior else None)))


def stage():
    state = json.loads(STATE.read_text())
    item = PRIVATE['source']('helth.apk')
    if not item or item['sha'] == state['sha']:
        print('No new Android Helth upload.')
        return
    PRIVATE['download']('helth.apk', item).replace(APK)
    package, code = API['metadata'](APK)
    check(package == PACKAGE, 'Unexpected Helth package')
    if code <= state['code']:
        print('Already published a current or newer version.')
        return
    details = API['output'](API['tools']('aapt2'), 'dump', 'badging', APK).splitlines()
    version = re.search(r"versionName='([0-9]+[.][0-9]+[.][0-9]+)'", details[0])
    check(version and "application-label:'YHWH Helth'" in details and 'application-debuggable' not in details,
          'Unexpected version, label or build type')
    build = dict(version_name=version[1], version_code=code, commit=item['sha'], run_id=item['run'])
    API['run'](API['tools']('zipalign'), '-c', '4', APK)
    check(subprocess.run([API['tools']('apksigner'), 'verify', APK], capture_output=True).returncode != 0,
          'The Helth candidate must be unsigned')
    for path, digest in BUILD['WORKER'].items():
        BUILD['fetch_script']('the-third-mountain', BUILD['WORKER_REF'], path, TEMP / 'publisher' / path, digest)
    PLAN.write_text(json.dumps(dict(build, unsigned=API['sha'](APK))))
    with open(os.environ['GITHUB_OUTPUT'], 'a') as output:
        print('pending=true', file=output)


def publish():
    build = json.loads(PLAN.read_text())
    signer = json.loads(STATE.read_text())['signer']
    code = build['version_code']
    ns = API['storage']()
    prior = API['get'](ns, 'helth-published')
    check(not prior or (prior['code'] < code and prior['signer'] == signer), 'Stale or incompatible upgrade')
    check(API['sha'](APK) == build['unsigned'], 'Helth archive changed after verification')
    signed, previous = TEMP / 'helth.apk', TEMP / 'old-helth.apk'
    API['sign'](ns, 'helth', APK, signed)
    check(API['certificate'](signed) == signer and API['metadata'](signed) == (PACKAGE, code),
          'Helth release identity changed')
    digest = API['sha'](signed)
    for url in HOSTS:
        if not current(url, previous):
            check(not prior, 'Previously published Helth is missing')
            continue
        pkg, old_code = API['metadata'](previous)
        check(pkg == PACKAGE and API['certificate'](previous) == signer, 'Different Helth channel')
        old_digest = API['sha'](previous)
        check((old_code < code and (not prior or old_digest == prior['sha256']))
              or (old_code == code and old_digest == digest), 'Refusing a downgrade or replacement')
    if PRIVATE['source']('helth.apk')['digest'] != build['unsigned']:
        print('Newer Helth commit detected, skipping superseded build.')
        return
    os.environ.pop('GH_TOKEN', None)
    os.environ['ROOT_WRANGLER'] = str(TEMP / 'cli/node_modules/.bin/wrangler')
    API['run']('python3', TEMP / 'publisher/bin/publish-apk', '--name', 'yhwh-apk-helth-preview', '--', signed, URL)
    for attempt in range(18):
        try:
            if all(API['fetch'](url, previous) == digest for url in HOSTS):
                break
        except subprocess.CalledProcessError:
            pass
        time.sleep(5)
    else:
        raise RuntimeError('Could not verify Helth on both domains')
    API['put'](ns, 'helth-published', dict(code=code, signer=signer, sha=build['commit'],
                                           run=build['run_id'], sha256=digest))
    print('Verified both domains:', PACKAGE, build['version_name'], code, digest, signer)
    with open(os.environ['GITHUB_OUTPUT'], 'a') as output:
        print('published=true', file=output)


if __name__ == '__main__':
    os.umask(0o077)
    {'identity': identity, 'stage': stage, 'publish': publish}[sys.argv[1]]()
