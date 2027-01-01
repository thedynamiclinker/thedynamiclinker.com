"""Index only production APKs with the expected package, signature, and increasing version."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
from html import escape
import json
import os
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = '/yhwh/android/'
PAGE = BASE + 'mobile/'
HOSTS = ('https://ld0.org', 'https://thedynamiclinker.com')
CONFIG = json.loads((HERE / 'baseline.json').read_text())
# Installed clients require exactly these packages in schema 1's apps array.
# Keep it available for their own upgrades. New clients also read additionalApps.
LEGACY = ('mobile', 'weather', 'board', 'cloud', 'health', 'ancestral', 'optimal', 'nostalgia')
GROUPS = {'apps': LEGACY, 'additionalApps': tuple(k for k in CONFIG if k not in LEGACY)}


def feed(rows):
    indexed = {row['packageName']: row for row in rows}
    if (len(indexed) != len(CONFIG) or len(rows) != len(indexed)
            or indexed.keys() != {app['package'] for app in CONFIG.values()}):
        raise ValueError('Incomplete, unexpected or duplicate releases')
    return {'schema': 1, **{
        group: [indexed[CONFIG[key]['package']] for key in keys]
        for group, keys in GROUPS.items()
    }}


def previous_rows(data):
    if data['schema'] != 1:
        raise ValueError('Unknown release index schema')
    rows = {}
    for group, keys in GROUPS.items():
        if group == 'additionalApps' and group not in data:
            continue  # First refresh of the original eight-app index.
        entries = data[group]
        # The extension launched with four apps. Append new ones to baseline.json
        # in release order so every previous publication is an exact prefix.
        minimum = 4 if group == 'additionalApps' else len(keys)
        if not isinstance(entries, list) or not minimum <= len(entries) <= len(keys):
            raise ValueError('Incomplete or unexpected packages in ' + group)
        for key, row in zip(keys, entries):
            app = CONFIG[key]
            pkg = row['packageName']
            if pkg != app['package'] or pkg in rows:
                raise ValueError('Unexpected package in ' + group)
            if row['url'] != HOSTS[0] + BASE + app['file']:
                raise ValueError('Incorrect download URL for ' + pkg)
            rows[pkg] = row
    return rows


def get(url, method='GET'):
    request = urllib.request.Request(url, method=method, headers={'User-Agent': 'YHWH Android release index', 'Cache-Control': 'no-cache'})
    return urllib.request.urlopen(request, timeout=90)


def existing():
    try:
        with get(HOSTS[1] + PAGE + 'updates.json') as result:
            if 'application/json' not in result.headers.get('Content-Type', ''):
                raise ValueError('Incorrect feed type')
            data = json.load(result)
    except urllib.error.HTTPError as err:
        if err.code != 404:
            raise
        return {}
    return previous_rows(data)


def hashes(app):
    # The alias and canonical host can briefly disagree just after upload.
    for delay in (1, 2, 4, 8, None):
        digest = mirror_digest(app)
        if digest is not None:
            return digest
        if delay is None:
            raise ValueError('Mirrors have different APKs: ' + app['file'])
        time.sleep(delay)


def mirror_digest(app):
    digests = set()
    for host in HOSTS:
        with get(host + BASE + app['file'], 'HEAD') as result:
            match = re.fullmatch(r'"sha256-([0-9a-f]{64})"', result.headers['ETag'] or '')
            if not match:
                raise ValueError('Missing digest for ' + app['file'])
            digests.add(match[1])
    return digests.pop() if len(digests) == 1 else None


def tool(name):
    versions = [d for d in (Path(os.environ['ANDROID_HOME']) / 'build-tools').iterdir() if re.fullmatch(r'\d+\.\d+\.\d+', d.name) and (d / name).is_file()]
    return max(versions, key=lambda d: tuple(map(int, d.name.split('.')))) / name


def verify(app, digest, previous, tmp):
    # Backfill compatibility once from the verified APK, including unchanged builds.
    if previous and previous['sha256'] == digest and 'minSdk' in previous and 'abis' in previous:
        return previous
    apk = tmp / app['file']
    with get(HOSTS[1] + BASE + app['file']) as source, apk.open('wb') as target:
        shutil.copyfileobj(source, target)
    with apk.open('rb') as data:
        if hashlib.file_digest(data, 'sha256').hexdigest() != digest:
            raise ValueError('Publication changed during download: ' + app['file'])
    details = subprocess.check_output([tool('apksigner'), 'verify', '--print-certs', apk], text=True)
    if re.findall(r'certificate SHA-256 digest: ([0-9a-f]{64})', details) != [app['signer']]:
        raise ValueError('Signer changed: ' + app['file'])
    result = subprocess.check_output([tool('aapt2'), 'dump', 'badging', apk], text=True)
    package = re.match(r"package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", result)
    if not package or package[1] != app['package']:
        raise ValueError('Wrong package: ' + app['file'])
    code = int(package[2])
    minimum = previous['versionCode'] if previous else app['code']
    old_digest = previous['sha256'] if previous else app['sha256']
    if code < minimum or code == minimum and digest != old_digest:
        raise ValueError('Refusing release with reused or older version: ' + app['file'])
    # Build tools have used both sdkVersion and minSdkVersion for this line.
    sdk = re.search(r"^(?:minSdkVersion|sdkVersion): *'([1-9]\d*)' *$", result, re.M)
    native = re.search(r'^native-code:(.*)$', result, re.M)
    if not sdk or (native and not re.fullmatch(r"(?:\s*'[A-Za-z0-9_-]+')+\s*", native[1])):
        raise ValueError('Invalid device compatibility metadata: ' + app['file'])
    abis = re.findall(r"'([^']+)'", native[1]) if native else []
    return dict(packageName=package[1], versionCode=code, versionName=package[3],
                url=HOSTS[0]+BASE+app['file'], sha256=digest, minSdk=int(sdk[1]), abis=abis)


def render_page(rows):
    page = (ROOT/'site/yhwh/android/mobile/index.html').read_text()
    builds = {r['url'].removeprefix(HOSTS[0]): r for r in rows}

    def label(match):
        path, filename = match.groups()
        if path != BASE + filename or path not in builds:
            raise ValueError('Unknown or duplicated CEO download: ' + path)
        row = builds.pop(path)
        release = (f'<small data-sha256="{row["sha256"]}">'
                   f'Version {escape(row["versionName"])} · Build {row["versionCode"]}</small>')
        if match[0].count('<!-- release -->') != 1:
            raise ValueError('Missing version label for ' + path)
        return match[0].replace('<!-- release -->', release)

    page = re.sub(r'<a class="apk"[^>]* href="([^"]+)" download="([^"]+)">.*?</a>',
                  label, page, flags=re.S)
    if builds:
        raise ValueError('Missing CEO download links: ' + ', '.join(builds))
    return page


def log_versions(rows):
    for row in rows:
        print(f'{row["packageName"]} {row["versionName"]} ({row["versionCode"]}) '
              f'SHA-256 {row["sha256"]} {row["url"]}')


def main(attempt=0):
    prior = existing()
    with tempfile.TemporaryDirectory() as work:
        stage = Path(work)
        apps = list(CONFIG.values())
        # A suite publication may have moved some APK routes before a retry. Keep
        # serving the previous complete index until all eight intended digests match.
        batch = None
        if os.environ.get('CLOUDFLARE_API_TOKEN'):
            api = runpy.run_path(str(HERE.parent/'scripts/android-previews.py'))
            namespace = api['storage']()
            batch = api['get'](namespace, 'suite-update-batch')
        with ThreadPoolExecutor(max_workers=6) as pool:
            digests = list(pool.map(hashes, apps))
            suite = {k: digest for k, digest in zip(CONFIG, digests) if k in LEGACY}
            if batch and batch['state'] == 'publishing' and suite != batch['digests']:
                if '--redeploy' in sys.argv:
                    raise ValueError('Waiting for all eight members of the pending release')
                print('Keeping the previous complete feed while a release is pending.')
                return
            rows = list(pool.map(lambda pair: verify(pair[0], pair[1], prior.get(pair[0]['package']), stage), zip(apps, digests)))
            if list(pool.map(hashes, apps)) != digests:
                if attempt >= 3:
                    raise ValueError('Production changed repeatedly while updating the catalog')
                print('Another app just shipped. Refreshing the complete catalog.')
                time.sleep(2)
                return main(attempt + 1)
        desired = feed(rows)
        page = render_page(rows)
        if sys.argv[1] == 'check':
            print(json.dumps(desired, indent=2))
            return
        if prior == {r['packageName']: r for r in rows} and '--redeploy' not in sys.argv:
            print(f'Index already describes all {len(rows)} live packages.')
            log_versions(rows)
            return
        (stage/'updates.json').write_text(json.dumps(desired, separators=(',', ':'))+'\n')
        # The setup link requires the first Cloud build with its own installer.
        cloud = next(row for row in rows if row['packageName'] == CONFIG['cloud']['package'])
        if cloud['versionCode'] < 113:
            page = re.sub(r'<!-- suite-setup -->.*?<!-- /suite-setup -->', '', page, flags=re.S)
        # An old page can have the right APK versions but a different updater shortcut.
        actions = re.search(r'<div class="suite-setup">.*?</div>', page, re.S)
        (stage/'index.html').write_text(page)
        shutil.copyfile(HERE/'catalog.mjs', stage/'catalog.mjs')
        (stage/'wrangler.json').write_text(json.dumps({
            'name':'yhwh-android-catalog','main':'catalog.mjs','compatibility_date':'2026-12-07',
            'workers_dev':False,'preview_urls':False,
            'rules':[{'type':'Text','globs':['**/*.html'],'fallthrough':True}],
            'routes':[{'pattern':'thedynamiclinker.com'+PAGE+'*','zone_name':'thedynamiclinker.com'}],
        }))
        # Only this small, independent catalog Worker is deployed. ld0 proxies the live hub.
        cli = os.environ.get('ROOT_WRANGLER') or shutil.which('wrangler')
        argv = [cli] if cli else ['npx','--yes','wrangler@4.174.0']
        subprocess.run([*argv,'deploy','--config','wrangler.json'], cwd=stage, check=True)
        for attempt in range(20):
            try:
                for host in HOSTS:
                    with get(host+PAGE+'updates.json') as response:
                        if 'no-store' not in response.headers['Cache-Control'] or json.load(response) != desired:
                            raise ValueError('Index mismatch on '+host)
                    with get(host+PAGE) as response:
                        content = response.read().decode()
                        if 'YHWH for Android' not in content or ('scheme=yhwh-cloud-updates;' in content) != ('scheme=yhwh-cloud-updates;' in page):
                            raise ValueError('Catalog mismatch on '+host)
                        if actions and actions[0] not in content:
                            raise ValueError('Incorrect updater links on '+host)
                        if content.count('download="ancestral.apk"') != 1 or 'ancestral-history' in content:
                            raise ValueError('Expected one current Ancestral download on '+host)
                        if not all(f'data-sha256="{r["sha256"]}"' in content for r in rows):
                            raise ValueError('Incorrect download versions on '+host)
                    print(f'Verified catalog and all {len(rows)} release rows on',host)
                if batch and batch['state'] == 'publishing':
                    api['put'](namespace, 'suite-update-batch', dict(batch, state='complete'))
                log_versions(rows)
                return
            except (OSError, ValueError, KeyError):
                if attempt == 19:
                    raise
                time.sleep(5)


if __name__ == '__main__':
    main()
