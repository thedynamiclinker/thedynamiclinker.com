"""Publish new versions from the four public Android builds with existing LD signers.

App sources are read only as text. No checkout, import or execution of application
code. The publishing code comes from the previously deployed website revisions.
"""
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
SUITE = HERE.parent / 'android-suite'
CONFIG = json.loads((SUITE / 'baseline.json').read_text())
TEMP = Path(os.environ['RUNNER_TEMP'])
ROOT = TEMP / 'public-android'
PLAN = ROOT / 'builds.json'
# Repository, immutable GitHub repository ID, release branch, workflow, version source.
SOURCES = {
    'weather': ('new-human-shell/yhwh-weather', 1488652226, 'master', 'weather.yml', 'build.gradle'),
    'health': ('yhwhs-sacred-landfill/yhwh-health', 1487802039, 'master', 'health.yml', 'build.gradle'),
    'optimal': ('new-human-shell/optimal', 1509383769, 'master', 'android.yml', 'build.sh'),
    'ancestral': ('new-human-shell/ancestral', 1509319818, 'master', 'android.yml', 'app/src/main/AndroidManifest.xml'),
}
# Each signer runs unmodified and uses the same shared Android signing functions.
PUBLISHERS = {
    'weather': ('yhwh-weather', '9bbde54d34164999555ddfd62e87e1ea2a0912d4',
                '3b90787c722a75362162db7ca3088460c9256c1ec16b8120301d054507de8579'),
    'health': ('yhwh-health', 'cc984118bea3552ddb3bb7ee929dd7a8329907de',
               '0d6996a7bb978e2b24804aded3aece1fa4520e770ed9dfea83823e4c7478f7ea'),
    'optimal': ('optimal', '645067729b2c587d7cce0695313eabdc8a477e5a',
                '797301e828b6f653f32939b25b7fd4801254a2fcd68a40cb5147288a637c4968'),
    'ancestral': ('ancestral', '8531d499b9b22a4e518fbe9db893a8feb9e720a1',
                  '23a2f3b1cf838fda80b0653adbb2e454dd21335ed48b5e897f04b8536c122613'),
}
SHARED_SHA = 'd34c675d7b706e9572e668090f110f4e48450a4354c60abde42a7205a904520e'
WORKER_REF = '2f4db333cf60380e0e7a0229b8f0b852d4b2b65f'
WORKER = {
    'bin/publish-apk': 'd293f4bf6d46201b5087af2d7f6f4acfead2b4f8abdb28019818c3e0368c8070',
    'lib/cloudflare/apk-download.mjs': 'd40ce1ea3245078969412764a4360fb8100a74028b5260bfc2b7d42159eacf79',
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def github(repo, path, binary=False):
    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'GH_TOKEN')}
    blob = subprocess.check_output(['gh', 'api', f'repos/{repo}/{path}'], env=env, timeout=90)
    return blob if binary else json.loads(blob)


def head(repo, branch):
    sha = github(repo, f'branches/{branch}')['commit']['sha']
    if not re.fullmatch('[0-9a-f]{40}', sha):
        raise ValueError('Invalid branch SHA')
    return sha


def version(app, source):
    if app == 'ancestral':
        code = re.findall(r'android:versionCode="(\d+)"', source)
        name = re.findall(r'android:versionName="([^"]+)"', source)
    elif app == 'optimal':
        code = re.findall(r'^VERSION_CODE="\$\{VERSION_CODE:-(\d+)\}"', source, re.M)
        name = re.findall(r'^VERSION_NAME="\$\{VERSION_NAME:-([^}]+)\}"', source, re.M)
    else:
        code = re.findall(r'^\s*versionCode\s+(\d+)\s*$', source, re.M)
        name = re.findall(r"""^\s*versionName\s+['"]([^'"]+)['"]\s*$""", source, re.M)
    if len(code) != 1 or len(name) != 1 or not re.fullmatch(r'[0-9]+(?:\.[0-9]+){1,3}', name[0]):
        raise ValueError('Unrecognized Android version declaration for ' + app)
    return int(code[0]), name[0]


def candidate(app, previous):
    repo, repo_id, branch, workflow, path = SOURCES[app]
    sha = head(repo, branch)
    source = github(repo, f'contents/{path}?ref={sha}')
    code, name = version(app, base64.b64decode(source['content']).decode())
    if code <= max(previous['versionCode'], CONFIG[app]['code']):
        print(f'{app}: source {code}, already serving {previous["versionCode"]}')
        return
    # Never fall back to an earlier build while a newer push is running.
    runs = github(repo, f'actions/workflows/{workflow}/runs?branch={branch}&head_sha={sha}&event=push')['workflow_runs']
    for run in runs:
        if (run['head_sha'] != sha or run['head_repository']['full_name'] != repo
                or run['head_repository']['id'] != repo_id or run['repository']['id'] != repo_id
                or run['event'] != 'push' or run['head_branch'] != branch
                or run['path'] != '.github/workflows/' + workflow):
            continue
        if run['status'] != 'completed' or run['conclusion'] != 'success':
            break
        if app == 'ancestral' and '[inbox-device]' in run['head_commit']['message']:
            print('Ancestral device test requested. Leave this candidate to the upgrade-test workflow.')
            return
        print(f'{app}: {name} ({code}) from {repo} {sha}, run {run["id"]}')
        return dict(commit=sha, run_id=run['id'], version_code=code, version_name=name)
    print(f'{app}: waiting for a successful push at {sha}')


def install_checked(path, data, expected):
    if digest(data) != expected:
        raise ValueError('Checksum mismatch for ' + path.name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def fetch_script(repo, rev, path, dest, checksum):
    url = f'https://raw.githubusercontent.com/thedynamiclinker/{repo}/{rev}/{path}'
    data = subprocess.check_output(['curl', '-fsS', '--retry', '3', '--max-time', '45', url])
    install_checked(dest, data, checksum)


def stage(app, build):
    repo, repo_id, branch, _, _ = SOURCES[app]
    sealed = app in ('optimal', 'ancestral')
    name = app + ('-release' if sealed else '-unsigned')
    artifacts = github(repo, f'actions/runs/{build["run_id"]}/artifacts')['artifacts']
    artifact, = [a for a in artifacts if a['name'] == name and not a['expired']]
    if not 0 < artifact['size_in_bytes'] <= 256 * 1024**2:
        raise ValueError('Invalid Android archive size')
    archive = ROOT / (app + '.zip')
    download = github(repo, f'actions/artifacts/{artifact["id"]}/zip', binary=True)
    install_checked(archive, download, artifact['digest'].removeprefix('sha256:'))
    # Never extract arbitrary paths from the archive. Only copy the named data files.
    folder = ROOT / '.github' / app if sealed else TEMP / 'build'
    folder.mkdir(parents=True, exist_ok=True)
    wanted = [app + '.cms', 'release.json'] if sealed else [name + '.apk']
    with ZipFile(archive) as z:
        if sorted(z.namelist()) != sorted(wanted) or sum(i.file_size for i in z.infolist()) > 256 * 1024**2:
            raise ValueError('Unexpected APK artifact contents')
        for item in wanted:
            (folder / item).write_bytes(z.read(item))
    if sealed:
        plan = json.loads((folder / 'release.json').read_text())
        if (plan['code'] != build['version_code'] or plan['envelope'] != digest((folder / (app + '.cms')).read_bytes())
                or not all(re.fullmatch('[a-f0-9]{64}', plan[k]) for k in ('transport', 'sha256'))):
            raise ValueError('Unexpected sealed release')
        if app == 'ancestral':
            (folder / 'candidate.json').write_text(json.dumps(build))
    else:
        build['unsigned'] = digest((folder / wanted[0]).read_bytes())
    script, rev, checksum = PUBLISHERS[app]
    path = '.github/scripts/' + script + '.py'
    fetch_script('thedynamiclinker.com', rev, path, ROOT / path, checksum)


def scan(staging):
    previous = runpy.run_path(str(SUITE / 'catalog.py'))['existing']()
    apps = ('ancestral',) if os.getenv('ANCESTRAL_ONLY') == 'true' else tuple(SOURCES)
    # Only the read-only GitHub queries are independent. Staging and signing
    # stay serialized under the production lock.
    with ThreadPoolExecutor(max_workers=len(apps)) as pool:
        checks = {app: pool.submit(candidate, app, previous[CONFIG[app]['package']]) for app in apps}
        builds = {app: value for app, check in checks.items() if (value := check.result())}
    if builds and staging:
        scripts = ROOT / '.github/scripts'
        install_checked(scripts / 'android-previews.py', (HERE / 'android-previews.py').read_bytes(), SHARED_SHA)
        for path, checksum in WORKER.items():
            fetch_script('the-third-mountain', WORKER_REF, path, TEMP / 'publisher' / path, checksum)
        for app, build in builds.items():
            stage(app, build)
        PLAN.write_text(json.dumps(builds))
    with open(os.environ['GITHUB_OUTPUT'], 'a') as out:
        print('pending=' + json.dumps(bool(builds)), file=out)


def ancestral_receipt(build, previous):
    # A newer build may already be available by the time someone writes a
    # receipt in the app repo. Use the pinned publisher's two-host result here.
    summary = os.getenv('GITHUB_STEP_SUMMARY')
    if not summary:
        return
    try:
        signed = (TEMP / 'ancestral-digest').read_text().strip()
        if not re.fullmatch('[0-9a-f]{64}', signed):
            raise ValueError('Invalid signed digest')
        base = 'https://github.com/' + SOURCES['ancestral'][0]
        sha, run = build['commit'], build['run_id']
        with open(summary, 'a', encoding='utf-8') as out:
            print(f"### Ancestral {build['version_name']} · Android {previous} → {build['version_code']}\n"
                  f"Verified on both download hosts from [{sha[:12]}]({base}/commit/{sha}) "
                  f"([build {run}]({base}/actions/runs/{run})).\n\n"
                  f"Signed APK SHA-256 `{signed}`\n", file=out)
    except (OSError, ValueError):
        # Never hold up the update feed for an optional workflow summary.
        print('::warning::Ancestral receipt unavailable in summary. See the two-host verification log.')


def publish(app, build, api, ns):
    repo, _, branch, _, _ = SOURCES[app]
    config = CONFIG[app]
    package, code = config['package'], build['version_code']
    script, _, checksum = PUBLISHERS[app]
    signer_name = script + '-2' if app in ('health', 'weather') else app
    publisher = ROOT / '.github/scripts' / (script + '.py')
    if digest(publisher.read_bytes()) != checksum:
        raise ValueError('Publisher checksum mismatch')
    # Check the real APK again under the shared release lock. A manual publisher
    # may have advanced production since the feed was generated.
    old = ROOT / 'previous.apk'
    api['fetch'](api['HOST'] + config['file'], old)
    old_package, old_code = api['metadata'](old)
    if old_package != package or api['certificate'](old) != config['signer']:
        raise ValueError('Unexpected existing package or publisher')
    if old_code >= code:
        print(f'{app}: already at code {old_code}, skipping {code}')
        return
    record = api['get'](ns, signer_name + '-signing')
    if not record or record['signer'] != config['signer']:
        raise ValueError('Restore the original signing identity')
    env = dict(os.environ, ROOT_WRANGLER=str(TEMP / 'cli/node_modules/.bin/wrangler'))
    env.pop('GH_TOKEN', None)
    if app in ('health', 'weather'):
        # Independently stage the signed digest the pinned publisher will reproduce.
        apk = TEMP / 'build' / (app + '-unsigned.apk')
        if api['sha'](apk) != build['unsigned'] or api['metadata'](apk) != (package, code):
            raise ValueError('Unexpected unsigned APK')
        badging = api['output'](api['tools']('aapt2'), 'dump', 'badging', apk).splitlines()[0]
        if f"versionName='{build['version_name']}'" not in badging.split():
            raise ValueError('Version name mismatch')
        api['run'](api['tools']('zipalign'), '-c', '4', apk)
        staged = ROOT / (app + '-staged.apk')
        api['sign'](ns, signer_name, apk, staged)
        if api['certificate'](staged) != config['signer'] or api['metadata'](staged) != (package, code):
            raise ValueError('Unexpected signed APK')
        env.update(BUILD_COMMIT=build['commit'], VERSION_CODE=str(code),
                   BUILD_SHA256=build['unsigned'], SIGNED_SHA256=api['sha'](staged))
    if head(repo, branch) != build['commit']:
        print(f'{app}: superseded during preparation, skipping')
        return
    subprocess.run([sys.executable, '-I', publisher], env=env, cwd=ROOT, check=True)
    if app == 'ancestral':
        ancestral_receipt(build, old_code)


def main():
    os.umask(0o077)
    if sys.argv[1] in ('check', 'stage'):
        scan(sys.argv[1] == 'stage')
    elif sys.argv[1] == 'publish':
        helper = ROOT / '.github/scripts/android-previews.py'
        if digest(helper.read_bytes()) != SHARED_SHA:
            raise ValueError('Publisher helper checksum mismatch')
        api = runpy.run_path(str(helper))
        ns = api['storage']()
        for app, build in json.loads(PLAN.read_text()).items():
            publish(app, build, api, ns)
    else:
        raise SystemExit('Expected check, stage or publish')


if __name__ == '__main__':
    main()
