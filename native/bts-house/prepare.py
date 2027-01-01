"""Prepare an already signed Android release for the hosted BTS House publisher."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SCRIPTS = ROOT / '.github/scripts'
CHUNK = 3_072_000


def prepare(apk):
    with tempfile.TemporaryDirectory() as tmp:
        os.environ.setdefault('RUNNER_TEMP', tmp)
        api = runpy.run_path(str(SCRIPTS / 'android-previews.py'))
        release = runpy.run_path(str(SCRIPTS / 'bts-house-release.py'))
        dest = ROOT / release['DIR']
        plan = dest / 'release.json'
        current = json.loads(plan.read_text())
        code, digest = release['validate'](api, apk)
        api['run'](api['tools']('zipalign'), '-c', '4', apk)
        if current['sha256'] == digest:
            print(f'Build {code} is already prepared.')
            return
        if code <= current['code']:
            raise ValueError('Increase the Android versionCode first')
        out = Path(tmp) / 'package.cms'
        subprocess.run(['openssl', 'cms', '-encrypt', '-binary', '-aes256', '-in', apk,
                        '-outform', 'DER', '-out', out, '-recip', HERE / 'transport.pem',
                        '-keyopt', 'rsa_padding_mode:oaep', '-keyopt', 'rsa_oaep_md:sha256'], check=True)
        if out.stat().st_size > release['LIMIT']:
            raise ValueError('Package exceeds the publishing limit')
        data = out.read_bytes()
        stale = set(dest.glob('part-*.cms'))
        for i, start in enumerate(range(0, len(data), CHUNK)):
            part = dest / f'part-{i:03d}.cms'
            part.write_bytes(data[start:start+CHUNK])
            stale.discard(part)
        for part in stale:
            part.unlink()
        info = dict(code=code, sha256=digest, envelope=hashlib.sha256(data).hexdigest())
        plan.write_text(json.dumps(info, indent=2) + '\n')
        print(f'Prepared BTS House {code}. Commit the complete releases/android/bts-house directory.')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('Usage: python3 native/bts-house/prepare.py SIGNED.apk')
    prepare(Path(sys.argv[1]))
