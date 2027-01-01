"""BTS House uses its original offline signature. Keep raw packages out of Git."""
import base64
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


def main():
    check(os.environ['GITHUB_REPOSITORY'] == ROOT and os.environ['GITHUB_REF'] == 'refs/heads/master'
          and os.environ['GITHUB_EVENT_NAME'] in ('push', 'workflow_dispatch'), 'Expected a master release')
    os.umask(0o077)
    api = runpy.run_path(str(Path(__file__).with_name('android-previews.py')))
    with tempfile.TemporaryDirectory(dir=api['TEMP']) as tmp:
        ns = api['storage']()
        record = transport(api, ns, Path(tmp))
        print('Transport public DER:', record['cert'])


if __name__ == '__main__':
    main()
