"""Sign the tested Tabulate artifact on an isolated runner and verify its public copies."""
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
APP, PACKAGE, WORKER = 'tabulate', 'org.ld0.tabulate', 'yhwh-apk-tabulate'
KEY, RELEASE = APP + '-signing', APP + '-published'
URL = android.HOST + APP + '.apk'
URLS = (URL, URL.replace('thedynamiclinker.com', 'ld0.org'))


def confirm_unclaimed():
    # Missing paths fall through the hub to the origin, which can return
    # a Cloudflare error. Confirm absence of both Worker and route via API.
    def listing(path):
        req = urllib.request.Request('https://api.cloudflare.com/client/v4' + path,
            headers={'Authorization': 'Bearer ' + os.environ['CLOUDFLARE_API_TOKEN']})
        with urllib.request.urlopen(req, timeout=30) as response:
            data = json.load(response)
        if not data['success'] or data.get('result_info', {}).get('total_pages', 1) > 1:
            raise RuntimeError('Could not verify Worker ownership')
        return data['result']

    scripts = listing('/accounts/' + os.environ['CLOUDFLARE_ACCOUNT_ID'] + '/workers/scripts')
    zone, = listing('/zones?name=thedynamiclinker.com')
    routes = listing('/zones/' + zone['id'] + '/workers/routes')
    if (any(s['id'] == WORKER for s in scripts) or
            any('/yhwh/android/tabulate.apk' in r['pattern'] or r.get('script') == WORKER for r in routes)):
        raise RuntimeError('The Tabulate Worker or route already exists. Check the current release.')


def current():
    results = []
    for index, url in enumerate(URLS):
        path = android.TEMP / f'tabulate-prior-{index}.apk'
        status = android.output('curl', '-sS', '--max-time', '45', '--output', path,
                                '--write-out', '%{http_code}', url)
        if status in ('404', '522', '530'):
            results.append(None)
            continue
        if status != '200':
            raise RuntimeError(f'Unable to verify {url} (HTTP {status})')
        package, code = android.metadata(path)
        if package != PACKAGE:
            raise RuntimeError('Another Android package owns this route')
        results.append(dict(code=code, signer=android.certificate(path), sha256=android.sha(path)))
    if results[0] != results[1]:
        raise RuntimeError('Download domains disagree. Refusing to publish.')
    return results[0]


def initialize(ns):
    # The serialized master release job is the sole writer. Check both
    # value and key listing in case a negative lookup is still cached.
    with tempfile.TemporaryDirectory(dir=android.TEMP) as folder:
        p12, password = Path(folder) / 'app.p12', Path(folder) / 'password'
        password.write_text(secrets.token_hex(32))
        opts = ('-alias', APP, '-storetype', 'PKCS12', '-keystore', p12, '-storepass:file', password)
        android.run('keytool', '-genkeypair', *opts, '-keyalg', 'RSA', '-keysize', '3072',
                    '-validity', '15000', '-dname', 'CN=Tabulate, O=LD')
        cert = android.run('keytool', '-exportcert', *opts, stdout=subprocess.PIPE).stdout
        record = dict(package=PACKAGE, signer=hashlib.sha256(cert).hexdigest(),
                      password=password.read_text(), p12=base64.b64encode(p12.read_bytes()).decode())
    listed = android.cf(f'/{ns}/keys?prefix=tabulate-')
    if not listed['success'] or listed['result'] or android.get(ns, KEY) is not None:
        raise RuntimeError('Tabulate already has private records. Refusing to replace any key.')
    android.put(ns, KEY, record)
    for _ in range(18):
        saved = android.get(ns, KEY)
        if saved == record:
            return saved
        if saved is not None:
            break
        time.sleep(5)
    raise RuntimeError('Signing record readback failed. Restore the original key before publishing.')


def publish():
    if (os.environ.get('GITHUB_REPOSITORY') != 'thedynamiclinker/thedynamiclinker.com'
            or os.environ.get('GITHUB_REF') != 'refs/heads/master'
            or os.environ.get('GITHUB_EVENT_NAME') not in ('push', 'workflow_dispatch')):
        raise RuntimeError('Only a master release job may sign Tabulate')
    source = android.TEMP / APP / 'tabulate-unsigned.apk'
    if not source.is_file() or source.is_symlink():
        raise RuntimeError('Missing unsigned Tabulate APK')
    package, code = android.metadata(source)
    if package != PACKAGE or code < 1:
        raise RuntimeError('Unexpected Tabulate package or version')
    android.run(android.tools('zipalign'), '-c', '4', source)
    ns = android.storage()
    saved, prior = android.get(ns, KEY), android.get(ns, RELEASE)
    live = current()
    if live is None:
        if prior is not None or code != 1:
            raise RuntimeError('Missing existing Tabulate APK. Restore the release first.')
        confirm_unclaimed()
        if saved is None:
            saved = initialize(ns)
    if (not saved or saved.get('package') != PACKAGE or not saved.get('password')
            or not saved.get('p12') or not re.fullmatch('[0-9a-f]{64}', saved.get('signer', ''))):
        raise RuntimeError('Missing or invalid original Tabulate signing record')
    signer = saved['signer']
    if live and (live['signer'] != signer or live['code'] > code):
        raise RuntimeError('Unexpected signer or newer version already published')
    if prior is not None and any(prior.get(k) != v for k, v in live.items()):
        raise RuntimeError('Live release differs from its verified record')
    signed = android.TEMP / 'tabulate.apk'
    android.sign(ns, APP, source, signed)
    if android.certificate(signed) != signer or android.metadata(signed) != (PACKAGE, code):
        raise RuntimeError('Signed APK identity check failed')
    digest = android.sha(signed)
    if live and (prior is None or live['code'] == code) and live['sha256'] != digest:
        raise RuntimeError('Refusing to replace a different build without a verified version increase')
    if not live or live['sha256'] != digest:
        android.run('python3', 'publisher/bin/publish-apk', '--name', WORKER, '--', signed, URL)
    for _ in range(18):
        try:
            if all(android.fetch(url + '?release=' + digest, android.TEMP / 'tabulate-live.apk') == digest
                   for url in URLS):
                break
        except subprocess.CalledProcessError:
            pass
        time.sleep(5)
    else:
        raise RuntimeError('Both download domains must serve the signed APK')
    android.put(ns, RELEASE, dict(code=code, signer=signer, sha256=digest, sha=os.environ['GITHUB_SHA'],
                                  run=int(os.environ['GITHUB_RUN_ID'])))
    print(f'Verified Tabulate code {code} SHA256 {digest} signer {signer}')


if __name__ == '__main__':
    os.umask(0o077)
    publish()
