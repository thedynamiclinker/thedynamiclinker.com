"""Publish only the two independent Android preview apps from successful master builds."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

# The digest allows exactly one transition from the original laptop-built app.
APPS = {
    'weboard': ('new-human-shell/the-we-board', 'org.weboard.ime.preview', 'yhwh-apk-weboard',
                'e90a6ff626ea20ab33d97c1cd15077d235e27c2302dd99af218792e43da0ca7c'),
    'yhwh-cloud': ('new-human-shell/yhwh-cloud', 'com.thedynamiclinker.yhwh.cloud.preview',
                   'yhwh-apk-cloud', 'd5f42143aabb2fd9ccd052c43e3e9d170284eda08bc68e7e1e9547fa66b5373e'),
}
TEMP = Path(os.environ['RUNNER_TEMP'])
PLAN = TEMP / 'android-builds.json'
TITLE = 'LD Android Preview Signing'
HOST = 'https://thedynamiclinker.com/yhwh/android/'


def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def output(*args):
    return run(*args, stdout=subprocess.PIPE, text=True).stdout.strip()


def cf(path, body=None, method=None, missing=False):
    account = os.environ['CLOUDFLARE_ACCOUNT_ID']
    url = f'https://api.cloudflare.com/client/v4/accounts/{account}/storage/kv/namespaces{path}'
    headers = {'Authorization': 'Bearer ' + os.environ['CLOUDFLARE_API_TOKEN'],
               'Content-Type': 'application/json', 'User-Agent': 'LD-Android-Publisher'}
    data = json.dumps(body).encode() if body is not None else None
    try:
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=40) as response:
            return json.load(response)
    except urllib.error.HTTPError as exc:
        if missing and exc.code == 404:
            return None
        raise RuntimeError(f'Cloudflare KV request returned HTTP {exc.code}') from None


def storage():
    # Private, deliberately never bound to either HTTP Worker.
    page = 1
    while True:
        listing = cf(f'?per_page=100&page={page}')
        for ns in listing['result']:
            if ns['title'] == TITLE:
                return ns['id']
        if page >= listing['result_info']['total_pages']:
            break
        page += 1
    return cf('', {'title': TITLE}, 'POST')['result']['id']


def get(ns, name):
    return cf(f'/{ns}/values/{name}', missing=True)


def put(ns, name, value):
    if not cf(f'/{ns}/values/{name}', value, 'PUT')['success']:
        raise RuntimeError('Could not persist private Android release data')


def select():
    ns = storage()
    selected = {}
    for app, (repo, *_) in APPS.items():
        head = output('gh', 'api', f'repos/{repo}/branches/master', '--jq', '.commit.sha')
        url = f'repos/{repo}/actions/workflows/android-preview.yml/runs?branch=master&head_sha={head}&status=success'
        builds = json.loads(output('gh', 'api', url))['workflow_runs']
        release = get(ns, app + '-published')
        for job in builds:
            if (job['head_sha'] != head or job['head_branch'] != 'master'
                    or job['head_repository']['full_name'] != repo
                    or job['event'] not in ('push', 'workflow_dispatch')
                    or job['conclusion'] != 'success'):
                continue
            code = int(job['run_number']) + 100
            if not release or code > release['code']:
                selected[app] = dict(run=int(job['id']), sha=head, code=code)
                print(f'{app} build {code} from {head}')
            break
    PLAN.write_text(json.dumps(dict(namespace=ns, builds=selected)))
    with open(os.environ['GITHUB_OUTPUT'], 'a') as outputs:
        print('pending=' + ('yes' if selected else 'no'), file=outputs)


def download():
    for app, build in json.loads(PLAN.read_text())['builds'].items():
        run('gh', 'run', 'download', str(build['run']), '--repo', APPS[app][0],
            '--name', 'android-preview', '--dir', TEMP / app)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def tools(name):
    paths = sorted((Path(os.environ['ANDROID_HOME']) / 'build-tools').glob('*/' + name))
    return next(p for p in reversed(paths) if re.fullmatch(r'\d+\.\d+\.\d+', p.parent.name))


def metadata(apk):
    text = output(tools('aapt2'), 'dump', 'badging', apk)
    match = re.search(r"^package: name='([^']+)' versionCode='([0-9]+)'", text)
    if not match:
        raise RuntimeError('Missing package metadata')
    return match[1], int(match[2])


def certificate(apk):
    details = output(tools('apksigner'), 'verify', '--print-certs', apk)
    found = re.findall(r'certificate SHA-256 digest: ([0-9a-f]{64})', details)
    if len(found) != 1:
        raise RuntimeError('Expected a single signing certificate')
    return found[0]


def sign(ns, app, source, destination, initial):
    # A different key per package. Never expose signing material to an app build,
    # a Git checkout, downloadable artifacts, or the public Worker.
    with tempfile.TemporaryDirectory(dir=TEMP) as folder:
        store, password = Path(folder) / 'app.p12', Path(folder) / 'pass'
        saved = get(ns, app + '-signing')
        if saved:
            password.write_text(saved['password'])
            store.write_bytes(base64.b64decode(saved['p12'], validate=True))
        elif initial:
            password.write_text(secrets.token_urlsafe(32))
            run('keytool', '-genkeypair', '-keystore', store, '-storetype', 'PKCS12',
                '-storepass:file', password, '-alias', app, '-keyalg', 'RSA', '-keysize', '3072',
                '-validity', '12000', '-dname', f'CN={app} Preview, O=New Human Shell')
            saved = dict(password=password.read_text(), p12=base64.b64encode(store.read_bytes()).decode())
            put(ns, app + '-signing', saved)
            for _ in range(12):
                if get(ns, app + '-signing') == saved:
                    break
                time.sleep(6)
            else:
                raise RuntimeError('Could not verify the stored preview key')
        else:
            raise RuntimeError('The current preview key is unavailable. Keeping the installed identity.')
        run(tools('apksigner'), 'sign', '--ks', store, '--ks-pass', 'file:' + str(password),
            '--out', destination, source)


def fetch(url, path):
    run('curl', '-fsS', '--retry', '3', '--max-time', '90', url, '-o', path)
    return sha(path)


def publish_one(ns, app, build):
    _, package, worker, first_sha = APPS[app]
    url = HOST + app + '.apk'
    source = TEMP / app / 'preview.apk'
    if not source.is_file() or source.is_symlink() or metadata(source) != (package, build['code']):
        raise RuntimeError('Unexpected preview package or version')
    run(tools('zipalign'), '-c', '4', source)
    previous = TEMP / (app + '-previous.apk')
    prior_hash = fetch(url, previous)
    first = prior_hash == first_sha
    signed = TEMP / (app + '.apk')
    sign(ns, app, source, signed, first)
    signer = certificate(signed)
    digest = sha(signed)
    if not first:
        old_package, old_code = metadata(previous)
        if old_package != package or certificate(previous) != signer:
            raise RuntimeError('Another release channel owns this download')
        if old_code >= build['code'] and digest != prior_hash:
            raise RuntimeError('Refusing to overwrite a newer or different build')
    if prior_hash != digest:
        run('python3', TEMP / 'publisher/bin/publish-apk', '--name', worker, '--', signed, url)
    for _ in range(12):
        try:
            for addr in [url, url.replace('thedynamiclinker.com', 'ld0.org')]:
                if fetch(addr, TEMP / 'live.apk') != digest:
                    raise ValueError('Waiting for the new Worker version')
            break
        except (ValueError, subprocess.CalledProcessError):
            time.sleep(5)
    else:
        raise RuntimeError('Release could not be verified on both domains')
    put(ns, app + '-published', dict(**build, sha256=digest, signer=signer))
    print(f"Verified {app} code {build['code']} from {build['sha']} SHA256 {digest} signer {signer}")


def publish():
    plan = json.loads(PLAN.read_text())
    failures = []
    for app, build in plan['builds'].items():
        try:
            publish_one(plan['namespace'], app, build)
        except Exception as exc:
            print(f'::error::{app} publication failed: {exc}')
            failures.append(app)
    if failures:
        raise SystemExit(1)


if __name__ == '__main__':
    os.umask(0o077)
    {'select': select, 'download': download, 'publish': publish}[sys.argv[1]]()
