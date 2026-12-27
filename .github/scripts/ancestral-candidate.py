"""Select an Ancestral APK by its successful app build. Confirm both published feed rows."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from urllib.request import Request, urlopen

REPO = 'new-human-shell/ancestral'
DIR = Path('.github/ancestral')
TEMP = Path(os.environ['RUNNER_TEMP'])
PACKAGE = 'org.rootenterprise.ancestral'
APK_PATH = '/yhwh/android/ancestral.apk'
PAGE_PATH = '/yhwh/android/mobile/'
HOSTS = ('https://thedynamiclinker.com', 'https://ld0.org')


def github(path):
    return json.loads(subprocess.check_output(['gh', 'api', f'repos/{REPO}/{path}']))


def successful_run(candidate):
    """A candidate can arrive immediately after a push, before a run exists."""
    run_id = candidate.get('run_id')
    commit = candidate['commit']
    if not re.fullmatch('[a-f0-9]{40}', commit) or ('run_id' in candidate and type(run_id) is not int):
        raise ValueError('Invalid candidate commit or run')
    deadline = time.monotonic() + 600
    while time.monotonic() < deadline:
        if run_id is None:
            runs = github(f'actions/workflows/android.yml/runs?branch=main&event=push&head_sha={commit}')['workflow_runs']
            if not runs:
                time.sleep(2)
                continue
            run = runs[0]
            run_id = run['id']
        else:
            run = github(f'actions/runs/{run_id}')
        if (run['head_repository']['full_name'] != REPO or run['head_branch'] != 'main'
                or run['head_sha'] != commit or run['path'] != '.github/workflows/android.yml'
                or run['event'] != 'push' or run['id'] != run_id):
            raise ValueError('Selected artifact must come from the exact Ancestral main build')
        if run['status'] == 'completed':
            if run['conclusion'] != 'success':
                raise RuntimeError(f'Ancestral build {run_id} ended with {run["conclusion"]}')
            return run_id
        time.sleep(2 if deadline - time.monotonic() > 540 else 10)
    raise TimeoutError(f'No completed Ancestral build for {commit}')


def download(candidate):
    device = 'device_run_id' in candidate
    if (device and type(candidate['device_run_id']) is not int) or (candidate.get('verify_0123') and not device):
        raise ValueError('Diagnostics require a valid device_run_id')
    run_id = successful_run(candidate)
    print(f'Using Ancestral CI run {run_id} for commit {candidate["commit"]}, version {candidate["version_name"]}')
    with TemporaryDirectory(dir=TEMP) as folder:
        subprocess.run(['gh', 'run', 'download', str(run_id), '--repo', REPO,
                        '--name', 'ancestral-release', '--dir', folder], check=True)
        for name in ('release.json', 'ancestral.cms'):
            source = Path(folder) / name
            if not source.is_file() or source.is_symlink():
                raise ValueError('Unexpected artifact layout: ' + name)
            shutil.copyfile(source, DIR / name)
    plan = json.loads((DIR / 'release.json').read_text())
    if plan['code'] != candidate['version_code']:
        raise ValueError('Selected package does not match the requested version')
    # Bind the independently verified run ID to the local copy used by the signer.
    (DIR / 'candidate.json').write_text(json.dumps(dict(candidate, run_id=run_id)))
    with open(os.environ['GITHUB_OUTPUT'], 'a') as outputs:
        print('device=' + json.dumps(device), file=outputs)
        print('settings=' + json.dumps({'verify_0123': candidate.get('verify_0123') is True}), file=outputs)


def confirm_device_test(candidate):
    run_id = candidate['device_run_id']
    if type(run_id) is not int:
        raise ValueError('Invalid Android test run ID')
    for attempt in range(48):
        run = github(f'actions/runs/{run_id}')
        if (run['head_repository']['full_name'] != REPO or run['head_branch'] != 'main'
                or run['head_sha'] != candidate['commit'] or run['path'] != '.github/workflows/inbox-device.yml'
                or run['event'] != 'push'):
            raise ValueError('Android inbox test targeted different source')
        if run['status'] == 'completed':
            if run['conclusion'] != 'success':
                raise ValueError('The real Android inbox test failed')
            print(f'Android inbox test passed in run {run_id}')
            return
        time.sleep(10)
    raise RuntimeError('Android inbox test is still running')


def public_url(url):
    return urlopen(Request(url, headers={'User-Agent': 'Ancestral release check',
                                         'Cache-Control': 'no-cache'}), timeout=35)


def verify(candidate, attempts=8):
    digest = (TEMP / 'ancestral-digest').read_text().strip()
    for origin in HOSTS:
        for attempt in range(attempts):
            try:
                with public_url(origin + PAGE_PATH) as response:
                    if f'href="{APK_PATH}"' not in response.read().decode():
                        raise ValueError('Catalog is missing the Ancestral download')
                with public_url(origin + PAGE_PATH + 'updates.json') as response:
                    feed = json.load(response)
                rows = [r for r in feed['apps'] if r['packageName'] == PACKAGE]
                if (len(rows) != 1 or rows[0]['versionCode'] != candidate['version_code']
                        or rows[0]['versionName'] != candidate['version_name'] or rows[0]['sha256'] != digest
                        or rows[0]['url'] not in {h + APK_PATH for h in HOSTS}):
                    raise ValueError('Live Ancestral update does not match the signed package')
                print(f'{origin}: install link and version {candidate["version_name"]} verified, SHA256 {digest}')
                break
            except (ValueError, KeyError, OSError):
                if attempt == attempts - 1:
                    raise
                time.sleep(5)


def refresh(candidate):
    # Public mirror updates may reach the catalog's HEAD and GET requests
    # at different times. Retry only the index, never signing or the upload.
    transient = ('Mirrors have different APKs: ancestral.apk',
                 'Publication changed during download: ancestral.apk',
                 'Production changed while building the feed. Retry.')
    for delay in (1, 2, 4, 8, 16, None):
        proc = subprocess.run([sys.executable, 'production/.github/android-suite/catalog.py', 'deploy'],
                              stderr=subprocess.PIPE, text=True)
        sys.stderr.write(proc.stderr)
        if proc.returncode:
            if delay is None or not any(reason in proc.stderr for reason in transient):
                proc.check_returncode()
        else:
            try:
                verify(candidate, attempts=1)
                return
            except (ValueError, KeyError, OSError):
                if delay is None:
                    raise
        print(f'Waiting {delay}s for the Ancestral mirrors to agree', flush=True)
        time.sleep(delay)


if __name__ == '__main__':
    candidate = json.loads((DIR / 'candidate.json').read_text())
    if sys.argv[1:] == ['refresh']:
        refresh(candidate)
    elif sys.argv[1:] == ['verify']:
        verify(candidate)
    elif sys.argv[1:] == ['confirm-device']:
        confirm_device_test(candidate)
    else:
        download(candidate)
