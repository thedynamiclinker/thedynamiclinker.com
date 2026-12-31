"""Promote approved uploads as data only. Never execute private project code here."""
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import time
import urllib.error
import urllib.request
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
TEMP = Path(os.environ['RUNNER_TEMP'])
BASE = 'https://thedynamiclinker.com/api/mobile-builds/'
ANDROID = {'nostalgia.zip': 'nostalgia', 'loom.apk': 'dos'}
IOS = {'helth.ipa': ('yhwh-helth-unsigned.ipa', 'org.ld0.yhwh.helth'),
       'nostalgia.ipa': ('nostalgia-unsigned.ipa', 'org.rootenterprise.nostalgia'),
       'loom.ipa': ('DOS-unsigned.ipa', 'org.ld0.dos')}
RECEIPT = Path('.github/private-ios.json')
SIGNER_REV = 'dc497257c5f63a73a0391b8e9075d94d6ae68d5d'
SIGNER_SHA = '50506610b67480c2fd8d56b69a7d2127789be5fdfa673ce57497dce64a8735a9'


def source(name):
    req = urllib.request.Request(BASE + name, method='HEAD', headers={'Cache-Control': 'no-cache', 'User-Agent': 'LD mobile release publisher'})
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            h = response.headers
    except urllib.error.HTTPError as err:
        if err.code == 404:
            return None
        raise
    tag = re.fullmatch(r'"sha256-([a-f0-9]{64})"', h['ETag'] or '')
    if not tag or not re.fullmatch('[a-f0-9]{40}', h['X-Source-Sha'] or ''):
        raise ValueError('Missing upload identity for ' + name)
    item = dict(number=int(h['X-Source-Number']), run=int(h['X-Source-Run']),
                sha=h['X-Source-Sha'], digest=tag[1])
    if min(item['number'], item['run']) < 1:
        raise ValueError('Invalid source run')
    return item


def download(name, item):
    path = TEMP / name
    subprocess.run(['curl', '-fsS', '--retry', '2', '--max-time', '60', '--max-filesize',
                    '104857600', '-o', path, BASE + name], check=True)
    if hashlib.sha256(path.read_bytes()).hexdigest() != item['digest']:
        raise ValueError('Upload changed while downloading ' + name)
    print(f"{name}: source {item['sha']}, run {item['run']} (#{item['number']})")
    return path


def maker(path):
    folder = TEMP / '.github/nostalgia'
    folder.mkdir(parents=True, exist_ok=True)
    with ZipFile(path) as z:
        if sorted(z.namelist()) != ['maker.cms', 'release.json'] or sum(
                i.file_size for i in z.infolist()) > 16 * 1024**2:
            raise ValueError('Unexpected Nostalgia envelope contents')
        for name in z.namelist():
            (folder / name).write_bytes(z.read(name))
    plan = json.loads((folder / 'release.json').read_bytes())
    if (type(plan['code']) is not int or plan['code'] <= 0 or
            plan['envelope'] != hashlib.sha256((folder / 'maker.cms').read_bytes()).hexdigest()):
        raise ValueError('Invalid Nostalgia release manifest')
    return plan['code']


def android(stage=False):
    shared = runpy.run_path(str(HERE / 'public-android.py'))
    catalog = runpy.run_path(str(HERE.parent / 'android-suite/catalog.py'))
    config = catalog['CONFIG']
    previous = catalog['existing']()
    builds = {}
    for name, key in ANDROID.items():
        item = source(name)
        if not item:
            continue
        current = previous.get(config[key]['package'], {})
        if key == 'nostalgia':
            code = maker(download(name, item))
            if code <= current.get('versionCode', 0):
                continue
            item['code'] = code
        elif item['digest'] == current.get('sha256'):
            continue
        elif stage:
            download(name, item)
        builds[name] = item

    if builds and stage:
        scripts = TEMP / '.github/scripts'
        shared['install_checked'](scripts / 'android-previews.py',
                                  (HERE / 'android-previews.py').read_bytes(), shared['SHARED_SHA'])
        for path, expected in shared['WORKER'].items():
            shared['fetch_script']('the-third-mountain', shared['WORKER_REF'], path,
                                   TEMP / 'publisher' / path, expected)
        if 'nostalgia.zip' in builds:
            shared['fetch_script']('thedynamiclinker.com', SIGNER_REV, '.github/scripts/nostalgia.py',
                                   scripts / 'nostalgia.py', SIGNER_SHA)
        (TEMP / 'private-android.json').write_text(json.dumps(builds))
    return bool(builds)


def publish_android():
    scripts = TEMP / '.github/scripts'
    api = runpy.run_path(str(scripts / 'android-previews.py'))
    config = json.loads((HERE.parent / 'android-suite/baseline.json').read_text())
    for name, item in json.loads((TEMP / 'private-android.json').read_text()).items():
        app = config[ANDROID[name]]
        url = api['HOST'] + app['file']
        previous = TEMP / 'previous.apk'
        prior = api['fetch'](url, previous)
        package, code = api['metadata'](previous)
        if package != app['package'] or api['certificate'](previous) != app['signer']:
            raise ValueError('Unrecognized existing Android release')
        if source(name) != {k: v for k, v in item.items() if k != 'code'}:
            print('Superseded upload:', name)
            continue
        if name == 'nostalgia.zip':
            if item['code'] <= code:
                continue
            record = api['get'](api['storage'](), 'nostalgia-signing')
            if not record or record['signer'] != app['signer']:
                raise ValueError('Restore the established Nostalgia signer')
            # The pinned publisher decrypts, checks bare contents, signs and verifies both mirrors.
            subprocess.run([sys.executable, '-I', scripts / 'nostalgia.py'], cwd=TEMP, check=True)
            continue
        apk = TEMP / name
        if prior == item['digest']:
            continue
        if (api['sha'](apk) != item['digest'] or api['certificate'](apk) != app['signer']
                or api['metadata'](apk)[0] != package or api['metadata'](apk)[1] <= code):
            raise ValueError('Expected a newer signed DOS APK')
        api['run']('python3', TEMP / 'publisher/bin/publish-apk', apk, url, '--name', 'yhwh-apk-loom')
        for _ in range(18):
            if all(api['fetch'](host + '?release=' + item['digest'], TEMP / 'live.apk') == item['digest']
                   for host in (url, url.replace('thedynamiclinker.com', 'ld0.org'))):
                print('Verified DOS on both hosts', item['digest'])
                break
            time.sleep(5)
        else:
            raise RuntimeError('DOS download verification failed')


def ios_candidates():
    previous = json.loads(RECEIPT.read_text()) if RECEIPT.exists() else {}
    for name in IOS:
        item = source(name)
        if not item:
            continue
        old = previous.get(name)
        if old and item['number'] <= old['number']:
            if item['number'] == old['number'] and item['digest'] != old['digest']:
                raise ValueError('Reused iOS build number for ' + name)
            continue
        yield name, item


def publish_ios():
    app = runpy.run_path(str(HERE / 'ios-device.py'))
    git = app['output']
    for attempt in range(5):
        git('git', 'fetch', '--depth=1', '--filter=blob:none', 'origin', 'master')
        git('git', 'checkout', '--detach', 'FETCH_HEAD')
        receipts = json.loads(RECEIPT.read_text()) if RECEIPT.exists() else {}
        changed = []
        for name, item in ios_candidates():
            filename, bundle = IOS[name]
            ipa = download(name, item)
            app['verify'](ipa, bundle)
            if source(name) != item:
                continue
            path = Path('site/yhwh/ios') / filename
            path.write_bytes(ipa.read_bytes())
            receipts[name] = item
            changed.append(str(path))
        if not changed:
            return
        RECEIPT.write_text(json.dumps(receipts, indent=2) + '\n')
        git('git', 'add', '--', str(RECEIPT), *changed)
        git('git', '-c', 'user.name=github-actions[bot]', '-c',
            'user.email=41898282+github-actions[bot]@users.noreply.github.com',
            'commit', '-m', 'Refresh verified COO downloads for ' + ', '.join(Path(p).name for p in changed))
        if subprocess.run(['git', 'push', 'origin', 'HEAD:master']).returncode == 0:
            git('gh', 'workflow', 'run', 'publish-hub.yml', '--ref', 'master')
            git('gh', 'workflow', 'run', 'coo-family.yml', '--ref', 'master')
            if 'site/yhwh/ios/yhwh-helth-unsigned.ipa' in changed:
                git('gh', 'workflow', 'run', 'helth-web.yml', '--ref', 'master')
            return
        time.sleep(attempt + 1)
    raise RuntimeError('Could not fast-forward the hub')


if __name__ == '__main__':
    os.umask(0o077)
    action = sys.argv[1]
    if action in ('check', 'stage'):
        with open(os.environ['GITHUB_OUTPUT'], 'a') as out:
            print('android=' + json.dumps(android(stage=action == 'stage')), file=out)
            if action == 'check':
                print('ios=' + json.dumps(bool(list(ios_candidates()))), file=out)
    elif action == 'android':
        publish_android()
    elif action == 'ios':
        publish_ios()
    else:
        raise SystemExit('Expected check, stage, android or ios')
