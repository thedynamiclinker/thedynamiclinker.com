"""Publish two Wobot APKs with one signing identity. Run on the isolated signer only."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import secrets
import subprocess
import tempfile
import time
from types import SimpleNamespace
import urllib.request

android = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('android-previews.py'))))
PACKAGE = 'org.ld0.wobot'
KEY = 'wobot-signing'
TARGETS = {'wobot': 'Wobot.apk', 'wobot-wear': 'Wobot-Wear.apk'}


def urls(app):
    canonical = android.HOST + app + '.apk'
    return canonical, canonical.replace('thedynamiclinker.com', 'ld0.org')


def confirm_unclaimed(app):
    def listing(path):
        req = urllib.request.Request('https://api.cloudflare.com/client/v4' + path,
            headers={'Authorization': 'Bearer ' + os.environ['CLOUDFLARE_API_TOKEN']})
        with urllib.request.urlopen(req, timeout=30) as response:
            result = json.load(response)
        if not result['success'] or result.get('result_info', {}).get('total_pages', 1) > 1:
            raise RuntimeError('Could not verify Worker ownership')
        return result['result']

    worker = 'yhwh-apk-' + app
    scripts = listing('/accounts/' + os.environ['CLOUDFLARE_ACCOUNT_ID'] + '/workers/scripts')
    zone, = listing('/zones?name=thedynamiclinker.com')
    routes = listing('/zones/' + zone['id'] + '/workers/routes')
    if (any(s['id'] == worker for s in scripts) or
            any('/yhwh/android/' + app + '.apk' in r['pattern'] or r.get('script') == worker for r in routes)):
        raise RuntimeError('Existing download route or Worker for ' + app)


def initialize(ns):
    # The serialized release workflow is the sole writer. Check the key listing
    # as well as the individual lookup to account for KV negative caching.
    with tempfile.TemporaryDirectory(dir=android.TEMP) as folder:
        store, password = Path(folder) / 'app.p12', Path(folder) / 'password'
        password.write_text(secrets.token_hex(32))
        opts = ('-alias', 'wobot', '-storetype', 'PKCS12', '-keystore', store, '-storepass:file', password)
        android.run('keytool', '-genkeypair', *opts, '-keyalg', 'RSA', '-keysize', '3072',
                    '-validity', '15000', '-dname', 'CN=Wobot, O=LD')
        cert = android.run('keytool', '-exportcert', *opts, stdout=subprocess.PIPE).stdout
        record = dict(package=PACKAGE, signer=hashlib.sha256(cert).hexdigest(),
                      password=password.read_text(), p12=base64.b64encode(store.read_bytes()).decode())
    listed = android.cf(f'/{ns}/keys?prefix=wobot-')
    if not listed['success'] or listed['result'] or android.get(ns, KEY) is not None:
        raise RuntimeError('Existing Wobot records. Restore the original key.')
    android.put(ns, KEY, record)
    for _ in range(18):
        saved = android.get(ns, KEY)
        if saved == record:
            return saved
        if saved is not None:
            break
        time.sleep(5)
    raise RuntimeError('Could not verify the Wobot signing record')


def current(app):
    results = []
    for i, url in enumerate(urls(app)):
        path = android.TEMP / f'{app}-prior-{i}.apk'
        status = android.output('curl', '-sS', '--max-time', '90', '--output', path,
                                '--write-out', '%{http_code}', url)
        if status == '404':
            results.append(None)
            continue
        if status != '200':
            raise RuntimeError(f'Unable to verify {url} (HTTP {status})')
        package, code = android.metadata(path)
        if package != PACKAGE:
            raise RuntimeError('Another Android package owns this download')
        results.append(dict(code=code, signer=android.certificate(path), sha256=android.sha(path)))
    if results[0] != results[1]:
        raise RuntimeError('Download domains disagree for ' + app)
    return results[0]


def prepare(ns, app):
    apk = android.TEMP / 'wobot' / TARGETS[app]
    if not apk.is_file() or apk.is_symlink():
        raise RuntimeError('Missing ' + app)
    package, code = android.metadata(apk)
    badging = android.output(android.tools('aapt2'), 'dump', 'badging', apk)
    watch = "uses-feature: name='android.hardware.type.watch'" in badging
    if package != PACKAGE or code < 1 or watch != (app == 'wobot-wear'):
        raise RuntimeError('Unexpected Wobot package, version or form factor')
    android.run(android.tools('zipalign'), '-c', '4', apk)
    live = current(app)
    prior = android.get(ns, app + '-published')
    if not live:
        if prior is not None or code != 1:
            raise RuntimeError('Missing existing ' + app + ' release. Restore the original first.')
        confirm_unclaimed(app)
    elif prior and any(prior.get(k) != v for k, v in live.items()):
        raise RuntimeError('Live release differs from its verified record')
    elif live['code'] > code:
        raise RuntimeError('A newer release already exists')
    return apk, code, live


def publish():
    if (os.environ.get('GITHUB_REPOSITORY') != 'thedynamiclinker/thedynamiclinker.com'
            or os.environ.get('GITHUB_REF') != 'refs/heads/master'
            or os.environ.get('GITHUB_EVENT_NAME') not in ('push', 'workflow_dispatch')):
        raise RuntimeError('Only a master release job may sign Wobot')
    ns = android.storage()
    builds = {app: prepare(ns, app) for app in TARGETS}
    if len({code for _, code, _ in builds.values()}) != 1:
        raise RuntimeError('Android and Wear OS version codes differ')
    key = android.get(ns, KEY)
    if key is None and not any(live for _, _, live in builds.values()):
        key = initialize(ns)
    if (not key or key.get('package') != PACKAGE or not key.get('password')
            or not key.get('p12') or not re.fullmatch('[0-9a-f]{64}', key.get('signer', ''))):
        raise RuntimeError('Missing or invalid original Wobot signing record')
    signer = key['signer']
    receipts = {}
    # Validate both outputs before changing either route.
    for app, (source, code, live) in builds.items():
        if live and live['signer'] != signer:
            raise RuntimeError('Unexpected signing identity on ' + app)
        signed = android.TEMP / (app + '.apk')
        android.sign(ns, 'wobot', source, signed)
        if android.certificate(signed) != signer or android.metadata(signed) != (PACKAGE, code):
            raise RuntimeError('Signed APK identity check failed')
        digest = android.sha(signed)
        if live and code == live['code'] and live['sha256'] != digest:
            raise RuntimeError('Increment the version code before replacing ' + app)
        receipts[app] = dict(file=signed.name, package=PACKAGE, code=code, signer=signer, sha256=digest)
    for app, receipt in receipts.items():
        live = builds[app][2]
        digest = receipt['sha256']
        if not live or live['sha256'] != digest:
            android.run('python3', 'publisher/bin/publish-apk', '--name', 'yhwh-apk-' + app,
                        '--', android.TEMP / receipt['file'], urls(app)[0])
        for _ in range(18):
            try:
                if all(android.fetch(url + '?release=' + digest, android.TEMP / 'wobot-live.apk') == digest
                       for url in urls(app)):
                    break
            except subprocess.CalledProcessError:
                pass
            time.sleep(5)
        else:
            raise RuntimeError('Both download domains must serve the signed ' + app)
        android.put(ns, app + '-published', dict(receipt, sha=os.environ['GITHUB_SHA'],
                                                run=int(os.environ['GITHUB_RUN_ID'])))
        print('Verified ' + app + ' ' + json.dumps(receipt), flush=True)
    (android.TEMP / 'wobot-receipt.json').write_text(json.dumps(receipts, indent=2) + '\n')


if __name__ == '__main__':
    os.umask(0o077)
    publish()
