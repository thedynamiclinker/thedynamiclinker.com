"""BTS House uses its original offline signature. Keep raw packages out of Git."""
import base64
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
import time

APP = 'bts-house'
ROOT = 'thedynamiclinker/thedynamiclinker.com'
DIR = Path('releases/android') / APP
TRANSPORT = APP + '-transport'
HOSTS = ('https://ld0.org', 'https://thedynamiclinker.com')
ROUTE = '/yhwh/android/' + APP + '.apk'


def check(test, reason):
    if not test:
        raise ValueError(reason)


def transport(api, ns, folder):
    """Initialize only the independent delivery key. Never mint a new APK signer."""
    record = api['get'](ns, TRANSPORT)
    if record is None:
        listing = api['cf'](f'/{ns}/keys?prefix={APP}-')
        check(not DIR.exists() and listing['success'] and not listing['result'],
              'Restore original BTS House transport')
        scripts = Path(__file__).parent
        runpy.run_path(str(scripts / 'wobot-release.py'))['confirm_unclaimed'](APP)
        key, cert = folder / 'transport.pem', folder / 'cert.der'
        api['run']('openssl', 'req', '-new', '-newkey', 'rsa:3072', '-x509', '-nodes', '-days', '3650',
                   '-subj', '/CN=BTS House Package Transport', '-keyout', key, '-outform', 'DER',
                   '-out', cert, '-addext', 'keyUsage=critical,keyEncipherment', stderr=subprocess.DEVNULL)
        record = dict(key=key.read_text(), cert=base64.b64encode(cert.read_bytes()).decode())
        api['put'](ns, TRANSPORT, record)
        for _ in range(20):
            if api['get'](ns, TRANSPORT) == record:
                break
            time.sleep(5)
        else:
            raise RuntimeError('Could not confirm transport key persistence')
    return record


PACKAGE = 'org.rootenterprise.btshouse.offline'
SIGNER = 'c319c3c9bffa8814620406a02d516d5e8ad9726391cacd156d31dd941d6da1c3'
FIRST = '39e60a76724eccc98833c2ba3a2764930d48fe85d14d686b6ac4a1d7ea9759ac'
LIMIT = 128 * 1024**2


def validate(api, apk):
    package, code = api['metadata'](apk)
    check(package == PACKAGE and api['certificate'](apk) == SIGNER, 'Wrong BTS House identity')
    digest = api['sha'](apk)
    check(code > 2 or (code == 2 and digest == FIRST), 'Invalid release version')
    return code, digest


def live(api, folder, suffix=''):
    results = []
    for host in HOSTS:
        apk = folder / 'live.apk'
        status = api['output']('curl', '-sS', '--retry', '3', '--max-time', '90',
                               '--max-filesize', str(LIMIT), '-H', 'Cache-Control: no-cache',
                               '-o', apk, '-w', '%{http_code}', host + ROUTE + suffix)
        check(status in ('200', '404'), 'Cannot check BTS House downloads')
        results.append(None if status == '404' else validate(api, apk))
    check(results[0] == results[1], 'BTS House mirrors disagree')
    return results[0]


def unpack(api, record, folder):
    plan = json.loads((DIR / 'release.json').read_text())
    envelope, apk = folder / 'package.cms', folder / 'bts-house.apk'
    parts = sorted(DIR.glob('part-*.cms'))
    check(parts and sum(p.stat().st_size for p in parts) <= LIMIT, 'Invalid envelope size')
    with envelope.open('wb') as output:
        for i, part in enumerate(parts):
            check(not part.is_symlink() and part.name == f'part-{i:03d}.cms', 'Missing package part')
            output.write(part.read_bytes())
    check(api['sha'](envelope) == plan['envelope'], 'Corrupt package envelope')
    # The packaged app is already signed. Only the dedicated transport key
    # is needed here. Pass it via stdin and never execute release contents.
    api['run']('openssl', 'cms', '-decrypt', '-binary', '-inform', 'DER', '-in', envelope,
               '-inkey', '/dev/stdin', '-out', apk, input=record['key'].encode())
    check(api['sha'](apk) == plan['sha256'], 'Corrupt release')
    check(validate(api, apk) == (plan['code'], plan['sha256']), 'Unexpected version')
    api['run'](api['tools']('zipalign'), '-c', '4', apk)
    return apk, plan['code'], plan['sha256']


def publish_score(api, record, folder):
    """Serve the recordings from one static Worker, separate from both APKs."""
    vault = DIR / 'score-v1'
    plan = json.loads((vault / 'score.json').read_text())
    tracks = plan['tracks']
    check(len(tracks) == 6 and all(1_000_000 < row['size'] < 20_000_000 for row in tracks),
          'Expected six complete tracks')
    envelope = folder / 'score.cms'
    with envelope.open('wb') as output:
        for i, part in enumerate(sorted(vault.glob('part-*.cms'))):
            check(not part.is_symlink() and part.name == f'part-{i:03d}.cms', 'Missing audio part')
            output.write(part.read_bytes())
    check(api['sha'](envelope) == plan['envelope'], 'Bad soundtrack envelope')
    plain = folder / 'tracks'
    api['run']('openssl', 'cms', '-decrypt', '-binary', '-inform', 'DER', '-in', envelope,
               '-inkey', '/dev/stdin', '-out', plain, input=record['key'].encode())
    # No release or transport files belong in the public asset directory.
    route = '/bts-house/score/v1/'
    public = folder / 'public'
    target = public / route.lstrip('/')
    target.mkdir(parents=True)
    with plain.open('rb') as source:
        for i, row in enumerate(tracks):
            path = target / f'{i}.mp3'
            path.write_bytes(source.read(row['size']))
            check(api['sha'](path) == row['sha256'], 'Unexpected BTS House recording')
        check(not source.read(1), 'Trailing soundtrack material')
    (public / '_headers').write_text(route + '*\n  X-Robots-Tag: noindex, nofollow\n'
        '  Cache-Control: public, max-age=31536000, immutable\n  X-Content-Type-Options: nosniff\n')
    config = folder / 'wrangler.json'
    config.write_text(json.dumps({
        'name': 'ld0-bts-house-score-v1', 'compatibility_date': '2026-12-07',
        'workers_dev': False, 'preview_urls': False, 'assets': {'directory': './public'},
        'routes': [{'pattern': 'thedynamiclinker.com' + route + '*', 'zone_name': 'thedynamiclinker.com'}],
    }))
    # Only deploy when a track is missing or different. Do not depend on an
    # installed application, a running laptop or a repo file at playback time.
    def verify(host):
        for i, row in enumerate(tracks):
            tmp = folder / 'check.mp3'
            status = api['output']('curl', '-sS', '--max-time', '40', '--max-filesize', str(row['size']),
                                   '-o', tmp, '-w', '%{http_code}', host + route + f'{i}.mp3')
            if status != '200' or api['sha'](tmp) != row['sha256']:
                return False
        return True

    env = {k: os.environ[k] for k in ('PATH', 'HOME', 'RUNNER_TEMP', 'CLOUDFLARE_API_TOKEN',
                                     'CLOUDFLARE_ACCOUNT_ID', 'WRANGLER_SEND_METRICS', 'WRANGLER_HIDE_BANNER')}
    try:
        current = verify(HOSTS[1])
    except subprocess.CalledProcessError:
        current = False
    if not current:
        api['run'](os.environ['ROOT_WRANGLER'], 'deploy', '--config', config, cwd=folder, env=env)
    for host in reversed(HOSTS):
        for _ in range(10):
            try:
                if verify(host):
                    break
            except subprocess.CalledProcessError:
                pass
            time.sleep(4)
        else:
            raise RuntimeError('Missing or incorrect BTS House audio on ' + host)
    print('All six recordings verified on both Cloudflare domains.', flush=True)


def publish(api, ns, record, folder):
    apk, code, digest = unpack(api, record, folder)
    prior = api['get'](ns, APP + '-published')
    current = live(api, folder)
    if prior:
        check(current and (current[0] > prior['code'] or current == (prior['code'], prior['sha256'])),
              'Live version differs from publisher record')
    if current is None:
        runpy.run_path(str(Path(__file__).with_name('wobot-release.py')))['confirm_unclaimed'](APP)
    if current != (code, digest):
        check(not current or current[0] < code, 'Increase versionCode before publishing changes')
        env = {key: os.environ[key] for key in ('PATH', 'HOME', 'GH_TOKEN')}
        master = api['run']('gh', 'api', f'repos/{ROOT}/contents/{DIR}/release.json?ref=master',
                            '--jq', '.content', env=env, stdout=subprocess.PIPE, timeout=45).stdout
        if base64.b64decode(master) != (DIR / 'release.json').read_bytes():
            print('Skipping superseded BTS House build')
            return
        env = {k: os.environ[k] for k in ('PATH', 'HOME', 'RUNNER_TEMP', 'ROOT_WRANGLER',
                                         'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID',
                                         'WRANGLER_SEND_METRICS', 'WRANGLER_HIDE_BANNER')}
        api['run']('python3', 'publisher/bin/publish-apk', '--name', 'yhwh-apk-' + APP,
                   '--', apk, HOSTS[1] + ROUTE, env=env)
        for _ in range(18):
            try:
                if live(api, folder, '?release=' + digest) == (code, digest):
                    break
            except (ValueError, subprocess.CalledProcessError):
                pass
            time.sleep(5)
        else:
            raise RuntimeError('BTS House has not reached both mirrors')
    api['put'](ns, APP + '-published', dict(code=code, signer=SIGNER, sha256=digest, sha=os.environ['GITHUB_SHA']))
    print(f'Verified BTS House build {code} on both domains, SHA256 {digest}, signer {SIGNER}.')


def main():
    check(os.environ['GITHUB_REPOSITORY'] == ROOT and os.environ['GITHUB_REF'] == 'refs/heads/master'
          and os.environ['GITHUB_EVENT_NAME'] in ('push', 'workflow_dispatch'), 'Expected a master release')
    os.umask(0o077)
    api = runpy.run_path(str(Path(__file__).with_name('android-previews.py')))
    with tempfile.TemporaryDirectory(dir=api['TEMP']) as tmp:
        ns = api['storage']()
        record = transport(api, ns, Path(tmp))
        if DIR.is_dir():
            publish_score(api, record, Path(tmp))
            publish(api, ns, record, Path(tmp))
        else:
            print('Transport public DER:', record['cert'])


if __name__ == '__main__':
    main()
