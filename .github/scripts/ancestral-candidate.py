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


def download(candidate):
    run_id = candidate['run_id']
    commit = candidate['commit']
    if type(run_id) is not int or not re.fullmatch('[a-f0-9]{40}', commit):
        raise ValueError('Invalid candidate commit or run')
    run = github(f'actions/runs/{run_id}')
    if (run['head_repository']['full_name'] != REPO or run['head_branch'] != 'main'
            or run['head_sha'] != commit or run['path'] != '.github/workflows/android.yml'
            or run['event'] != 'push' or run['conclusion'] != 'success'):
        raise ValueError('Selected artifact must come from the exact successful Ancestral main build')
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
    with open(os.environ['GITHUB_OUTPUT'], 'a') as outputs:
        print('settings=' + json.dumps({'verify_0123': candidate.get('verify_0123') is True}), file=outputs)
    print(f'Using Ancestral CI run {run_id} for commit {commit}, version {candidate["version_name"]}')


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


def verify(candidate):
    digest = (TEMP / 'ancestral-digest').read_text().strip()
    for origin in HOSTS:
        for attempt in range(8):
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
                if attempt == 7:
                    raise
                time.sleep(5)


if __name__ == '__main__':
    candidate = json.loads((DIR / 'candidate.json').read_text())
    if sys.argv[1:] == ['verify']:
        verify(candidate)
    elif sys.argv[1:] == ['confirm-device']:
        confirm_device_test(candidate)
    else:
        download(candidate)
