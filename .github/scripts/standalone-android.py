"""Keep the two standalone downloads independent of the active app catalog."""
import importlib
import os
import sys
import time

android = importlib.import_module('android-previews')
apps = {
    'Adam': ('yhwhs-sacred-landfill/yhwh-adam', 'com.thedynamiclinker.yhwh', 'yhwh-android.apk'),
    'Files': ('new-human-shell/yhwh-files', 'com.thedynamiclinker.yhwh.files', 'yhwh-files.apk'),
}


def check(name, ns, publish):
    repo, package, filename = apps[name]
    key = name.lower()
    url = android.HOST + filename
    previous = android.TEMP / filename
    status = android.output('curl', '-sS', '--retry', '2', '--max-time', '60', '-w', '%{http_code}', '-o', previous, url)
    available = bool(android.get(ns, key + '-signing'))
    if status not in ('200', '404'):
        raise RuntimeError(f'{name} download returned HTTP {status}')
    live = status == '200' and previous.read_bytes()[:4] == b'PK\x03\x04'
    info = f'{name} signing record {"present" if available else "absent"}, APK {"present" if live else "absent"}'
    if live:
        old_package, code = android.metadata(previous)
        signer = android.certificate(previous)
        info += f', {old_package} version code {code}, signer {signer}'
    print(info, flush=True)
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as summary:
        print('- ' + info, file=summary)
    if live and old_package != package:
        print(f'::warning::{filename} contains {old_package}, expected {package}. Leaving the download untouched.')
    if not available:
        print(f'::warning::{name} needs the original signing record before in-place updates can resume.')
    if not publish:
        return
    if not live or not available or old_package != package:
        raise RuntimeError(f'{name} needs its existing download and matching Cloudflare signing record')
    source = android.TEMP / 'unsigned/release.apk'
    revision = (source.parent / 'revision.txt').read_text().strip()
    if android.output('gh', 'api', f'repos/{repo}/branches/master', '--jq', '.commit.sha') != revision:
        raise RuntimeError('The source changed. Retry from master.')
    app_id, version = android.metadata(source)
    if app_id != package or version <= code:
        raise RuntimeError(f'Expected {package} with a version code above {code}')
    signed = android.TEMP / 'signed.apk'
    android.sign(ns, key, source, signed)
    if android.certificate(signed) != signer or android.metadata(signed) != (package, version):
        raise RuntimeError('Signing certificate or APK identity changed')
    digest = android.sha(signed)
    android.run('python3', 'publisher/bin/publish-apk', '--name', 'yhwh-apk-' + key, '--', signed, url)
    for _ in range(12):
        if all(android.fetch(host, previous) == digest for host in (url, url.replace('thedynamiclinker.com', 'ld0.org'))):
            print(f'Published {name} {version} from {revision} on both domains')
            return
        time.sleep(5)
    raise RuntimeError('Download mirrors did not converge')


if __name__ == '__main__':
    os.umask(0o077)
    namespace = android.storage()
    action = sys.argv[1]
    for app in apps if action == 'check' else [action]:
        check(app, namespace, action != 'check')
