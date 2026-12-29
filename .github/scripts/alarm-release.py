"""The independently signed Alarm preview never replaces the old local-key APK."""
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
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
TEMP = Path(os.environ['RUNNER_TEMP'])
PIN = HERE.parent / 'alarm-source.txt'
STATE = TEMP / 'alarm-state.json'
PLAN = TEMP / 'alarm-build.json'
APK = TEMP / 'alarm-unsigned.apk'
PACKAGE = 'com.thedynamiclinker.yhwh.tenistime.preview'
URL = 'https://thedynamiclinker.com/yhwh/android/alarm.apk'
HOSTS = (URL, URL.replace('thedynamiclinker.com', 'ld0.org'))
REPO = 'new-human-shell/yhwh-alarm'
API = runpy.run_path(str(HERE / 'android-previews.py'))
BUILD = runpy.run_path(str(HERE / 'public-android.py'))
BUILD['SOURCES']['alarm'] = (REPO, 1487802052, 'master', 'android.yml', 'build.gradle')
CONFIG = BUILD['CONFIG']
PINNED = next((v for v in CONFIG.values() if v['package'] == PACKAGE), None)
CONFIG.setdefault('alarm', {'code': 5})


def check(condition, error):
    if not condition:
        raise ValueError(error)


def current(url, target):
    status = API['output']('curl', '-sS', '--retry', '3', '--max-time', '45',
                           '-H', 'Cache-Control: no-cache', '-o', target, '-w', '%{http_code}', url)
    check(status in ('200', '404'), 'Unable to verify the existing Alarm download')
    return status == '200'


def provision(ns):
    # Only the initial publisher rollout can create an identity. Never recreate
    # a lost signing record after release, even if the download is unavailable.
    check(os.environ['GITHUB_EVENT_NAME'] == 'push' and not PIN.exists() and not PINNED,
          'Restore the original Alarm signing record')
    with tempfile.TemporaryDirectory(dir=TEMP) as tmp:
        store, password = Path(tmp) / 'app.p12', Path(tmp) / 'pass'
        for url in HOSTS:
            check(not current(url, Path(tmp) / 'existing.apk'), 'An Alarm preview already exists')
        password.write_text(secrets.token_urlsafe(32))
        args = ['-keystore', store, '-storepass:file', password, '-alias', 'alarm']
        subprocess.run(['keytool', '-genkeypair', *args, '-storetype', 'PKCS12',
                        '-keyalg', 'RSA', '-keysize', '3072', '-validity', '12000',
                        '-dname', 'CN=YHWH Alarm'], check=True)
        cert = subprocess.check_output(['keytool', '-exportcert', *args])
        signer = hashlib.sha256(cert).hexdigest()
        record = dict(signer=signer, password=password.read_text(),
                      p12=base64.b64encode(store.read_bytes()).decode())
        check(API['get'](ns, 'alarm-signing') is None and API['get'](ns, 'alarm-published') is None,
              'Refusing to replace an existing signing or release record')
        API['put'](ns, 'alarm-signing', record)
        for _ in range(20):
            if API['get'](ns, 'alarm-signing') == record:
                return signer
            time.sleep(5)
    raise RuntimeError('Could not verify persistence of the Alarm identity')


def identity():
    ns = API['storage']()
    prior = API['get'](ns, 'alarm-published')
    record = API['get'](ns, 'alarm-signing')
    if record is None:
        check(prior is None, 'Missing original Alarm signing record')
        signer = provision(ns)
    else:
        signer = record['signer']
    check(re.fullmatch('[0-9a-f]{64}', signer), 'Invalid signing fingerprint')
    check(not PINNED or PINNED['signer'] == signer, 'Alarm catalog certificate mismatch')
    check(not prior or prior['signer'] == signer, 'Alarm publisher certificate mismatch')
    print('Alarm preview certificate SHA-256:', signer, flush=True)
    STATE.write_text(json.dumps(dict(signer=signer, code=prior['code'] if prior else 5,
                                     sha=prior['sha'] if prior else None)))


def stage():
    state = json.loads(STATE.read_text())
    if os.environ['GITHUB_EVENT_NAME'] == 'push' and not PIN.exists():
        print('Initial publisher ready. Waiting for an Alarm source push.')
        return
    on_pin = os.environ['GITHUB_EVENT_NAME'] == 'push' and PIN.exists()
    if on_pin and state['sha'] == PIN.read_text().strip():
        print('Alarm already published for this revision.')
        return
    if on_pin and BUILD['head'](REPO, 'master') != PIN.read_text().strip():
        print('A newer app revision superseded this pin.')
        return
    for attempt in range(61 if on_pin else 1):
        build = BUILD['candidate']('alarm', {'versionCode': state['code']})
        if build:
            break
        if not on_pin or BUILD['head'](REPO, 'master') != PIN.read_text().strip():
            return
        if attempt == 60:
            raise TimeoutError('No new successful push. Scheduled publication will retry.')
        time.sleep(5)
    if on_pin and build['commit'] != PIN.read_text().strip():
        return
    run = BUILD['github'](REPO, f'actions/runs/{build["run_id"]}')
    check(run['name'] == 'Build YHWH Alarm' and run['conclusion'] == 'success',
          'Unexpected Alarm build workflow or status')
    artifacts = BUILD['github'](REPO, f'actions/runs/{build["run_id"]}/artifacts')['artifacts']
    artifact, = [a for a in artifacts if a['name'] == 'alarm-android' and not a['expired']]
    check(0 < artifact['size_in_bytes'] <= 32 * 1024**2, 'Unexpected Alarm archive size')
    data = BUILD['github'](REPO, f'actions/artifacts/{artifact["id"]}/zip', binary=True)
    archive = TEMP / 'alarm.zip'
    BUILD['install_checked'](archive, data, artifact['digest'].removeprefix('sha256:'))
    with ZipFile(archive) as z:
        check(z.namelist() == ['alarm.apk'] and z.getinfo('alarm.apk').file_size <= 32 * 1024**2,
              'Unexpected Alarm archive contents')
        APK.write_bytes(z.read('alarm.apk'))
    check(API['metadata'](APK) == (PACKAGE, build['version_code']), 'Wrong Alarm package or code')
    details = API['output'](API['tools']('aapt2'), 'dump', 'badging', APK).splitlines()
    check(f"versionName='{build['version_name']}'" in details[0].split()
          and "application-label:'YHWH Alarm'" in details and 'application-debuggable' not in details,
          'Wrong Alarm version, label or build type')
    API['run'](API['tools']('zipalign'), '-c', '4', APK)
    check(subprocess.run([API['tools']('apksigner'), 'verify', APK], capture_output=True).returncode != 0,
          'The Alarm candidate must be unsigned')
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
    prior = API['get'](ns, 'alarm-published')
    check(not prior or (prior['code'] < code and prior['signer'] == signer), 'Stale or incompatible upgrade')
    check(API['sha'](APK) == build['unsigned'], 'Alarm archive changed after verification')
    signed, previous = TEMP / 'alarm.apk', TEMP / 'old-alarm.apk'
    API['sign'](ns, 'alarm', APK, signed)
    check(API['certificate'](signed) == signer and API['metadata'](signed) == (PACKAGE, code),
          'Alarm release identity changed')
    digest = API['sha'](signed)
    for url in HOSTS:
        if not current(url, previous):
            check(not prior, 'Previously published Alarm is missing')
            continue
        pkg, old_code = API['metadata'](previous)
        check(pkg == PACKAGE and API['certificate'](previous) == signer, 'Different Alarm channel')
        old_digest = API['sha'](previous)
        check((old_code < code and (not prior or old_digest == prior['sha256']))
              or (old_code == code and old_digest == digest), 'Refusing a downgrade or replacement')
    if BUILD['head'](REPO, 'master') != build['commit']:
        print('Newer Alarm commit detected, skipping superseded build.')
        return
    os.environ.pop('GH_TOKEN', None)
    os.environ['ROOT_WRANGLER'] = str(TEMP / 'cli/node_modules/.bin/wrangler')
    API['run']('python3', TEMP / 'publisher/bin/publish-apk', '--name', 'yhwh-apk-alarm-preview', '--', signed, URL)
    for attempt in range(18):
        try:
            if all(API['fetch'](url, previous) == digest for url in HOSTS):
                break
        except subprocess.CalledProcessError:
            pass
        time.sleep(5)
    else:
        raise RuntimeError('Could not verify Alarm on both domains')
    API['put'](ns, 'alarm-published', dict(code=code, signer=signer, sha=build['commit'],
                                           run=build['run_id'], sha256=digest))
    print('Verified both domains:', PACKAGE, build['version_name'], code, digest, signer)
    with open(os.environ['GITHUB_OUTPUT'], 'a') as output:
        print('published=true', file=output)


if __name__ == '__main__':
    os.umask(0o077)
    {'identity': identity, 'stage': stage, 'publish': publish}[sys.argv[1]]()
