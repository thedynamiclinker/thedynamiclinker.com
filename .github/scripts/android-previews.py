"""Publish only the two independent Android preview apps from successful master builds."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

# Pin the certificate of each preview so subsequent APKs install over it.
APPS = {
    'weboard': ('new-human-shell/the-we-board', 'org.weboard.ime.preview', 'yhwh-apk-weboard',
                '1b23f541f412bfd212633af47385eb7f93ec261ccefab2827cfa267b0efc4190'),
    'yhwh-cloud': ('new-human-shell/yhwh-cloud', 'com.thedynamiclinker.yhwh.cloud.preview',
                   'yhwh-apk-cloud', 'e4a6f2322a08ee47fa791f3e9ed82a7b8e95deb29b7ff3c43517f08e34fec2d0'),
}
VERIFIED_PREVIEWS = {
    'ce8dbf8c64048ecebe91cace492bfc19a71098cb': (51493296055, '660cef094fba95e13e10f63cb20de08f94403399f7a4b9b41016058ed7c4611e'),
    'cc4f9ba3e729f9b7feb9d99f96d8b2e2d6d0ae18': (51493303795, '75e4b0019f641e20f929f767111d7cffa78f2dd1eadce2d3cf83fa3f96e58920'),
}
# Native releases signed and tested by the eight-app release.
GENERAL_RELEASES = {
    '3282239b988a20e9425cddf5d2ae42568eb0ea5b': (111, '003be89511dfc7e5372935561b1f0b10c2987dbf8fd9b0ff57c1165544c32ce9'),
    'c581e04ea9caff8eeaafd5cfe9ccb02eacf19f00': (117, '289af8b919822933c2d10f07621315967f4ad9dd63113c2f2052b947cfb567a6'),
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
    raise RuntimeError('Missing preview signing namespace. Restore the existing signing records.')


def get(ns, name):
    return cf(f'/{ns}/values/{name}', missing=True)


def put(ns, name, value):
    if not cf(f'/{ns}/values/{name}', value, 'PUT')['success']:
        raise RuntimeError('Could not persist private Android release data')


def push_runs(repo, head):
    path = f'repos/{repo}/actions/workflows/android-preview.yml/runs?branch=master&head_sha={head}&event=push'
    runs = json.loads(output('gh', 'api', path))['workflow_runs']
    return [job for job in runs if job['head_sha'] == head and job['head_branch'] == 'master'
            and job['head_repository']['full_name'] == repo and job['event'] == 'push']


def wait_for_pins():
    # A pin can arrive while the app is compiling. Wait outside the shared
    # production lock. Selection rechecks master and the exact successful run.
    pins = json.loads((Path(__file__).parents[1] / 'android-previews.json').read_text())
    for app, head in pins.items():
        repo = APPS[app][0]
        if not re.fullmatch('[0-9a-f]{40}', head):
            raise ValueError('Invalid source revision')
        if head != output('gh', 'api', f'repos/{repo}/branches/master', '--jq', '.commit.sha'):
            continue
        for attempt in range(120):
            jobs = push_runs(repo, head)
            if any(job['conclusion'] == 'success' for job in jobs):
                break
            if jobs and all(job['status'] == 'completed' for job in jobs):
                raise RuntimeError(f'{app} build failed at {head}')
            if not jobs and attempt >= 5:
                raise RuntimeError(f'No Android push build for {app} at {head}')
            time.sleep(5)
        else:
            raise TimeoutError(f'{app} still building. Scheduled publication will retry.')


def select():
    ns = storage()
    selected = {}
    for app, (repo, *_) in APPS.items():
        head = output('gh', 'api', f'repos/{repo}/branches/master', '--jq', '.commit.sha')
        release = get(ns, app + '-published')
        # A manually tested suite release is the build of record for its exact
        # source. A subsequent default-branch CI run must not repackage it.
        if release and release.get('sha') == head and release.get('signer') == APPS[app][3]:
            req = urllib.request.Request(HOST + app + '.apk', method='HEAD',
                                         headers={'User-Agent': 'YHWH Android release index',
                                                  'Cache-Control': 'no-cache'})
            with urllib.request.urlopen(req, timeout=30) as response:
                etag = response.headers.get('ETag')
            if etag != '"sha256-' + release['sha256'] + '"':
                raise RuntimeError(f'{app} download differs from its signed release record.')
            print(f"{app} already served from {head} at version code {release['code']}.")
            continue
        if head in GENERAL_RELEASES:
            code, digest = GENERAL_RELEASES[head]
            if release and release.get('code', 0) > code:
                print(f'{app} already has a newer signed release; waiting for its source branch.')
                continue
            if release and release.get('code') == code and release.get('sha256') == digest and release.get('sha') == head:
                print(f'{app} native release {code} already verified from {head}.')
                continue
            raise RuntimeError(f'{app} live release record differs from the tested revision {head}.')
        for job in push_runs(repo, head):
            if head in VERIFIED_PREVIEWS and int(job['id']) != VERIFIED_PREVIEWS[head][0]:
                continue
            if job['status'] != 'completed' or job['conclusion'] != 'success':
                continue
            selected[app] = dict(run=int(job['id']), sha=head)
            print(f"{app} from verified build {job['id']} at {head}")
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


def sign(ns, app, source, destination):
    # A different key per package. Never expose signing material to an app build,
    # a Git checkout, downloadable artifacts, or the public Worker.
    with tempfile.TemporaryDirectory(dir=TEMP) as folder:
        store, password = Path(folder) / 'app.p12', Path(folder) / 'pass'
        saved = get(ns, app + '-signing')
        if not saved:
            raise RuntimeError('Missing preview signing record. Restore the original key.')
        password.write_text(saved['password'])
        store.write_bytes(base64.b64decode(saved['p12'], validate=True))
        run(tools('apksigner'), 'sign', '--ks', store, '--ks-pass', 'file:' + str(password),
            '--out', destination, source)


def fetch(url, path):
    run('curl', '-fsS', '--retry', '3', '--max-time', '90', url, '-o', path)
    return sha(path)


def publish_one(ns, app, build):
    _, package, worker, expected_signer = APPS[app]
    url = HOST + app + '.apk'
    source = TEMP / app / 'preview.apk'
    if not source.is_file() or source.is_symlink():
        raise RuntimeError('Missing preview APK')
    actual_package, code = metadata(source)
    if actual_package != package or code < 1:
        raise RuntimeError('Unexpected preview package or version')
    build = dict(build, code=code)
    run(tools('zipalign'), '-c', '4', source)
    previous = TEMP / (app + '-previous.apk')
    prior_hash = fetch(url, previous)
    old_package, old_code = metadata(previous)
    if old_package != package or certificate(previous) != expected_signer:
        raise RuntimeError('Another release channel owns this download')
    signed = TEMP / (app + '.apk')
    sign(ns, app, source, signed)
    signer = certificate(signed)
    if signer != expected_signer:
        raise RuntimeError('The signing key does not match the installed preview')
    digest = sha(signed)
    pin = VERIFIED_PREVIEWS.get(build['sha'])
    if pin and (build['run'], digest) != pin:
        raise RuntimeError('Signed APK differs from the tested release')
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
    {'wait': wait_for_pins, 'select': select, 'download': download, 'publish': publish}[sys.argv[1]]()
