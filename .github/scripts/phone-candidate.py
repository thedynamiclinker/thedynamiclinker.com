"""Stage the specified Health build for in-place testing with the existing Android signatures."""
from pathlib import Path
import hashlib
import json
import os
import runpy
import subprocess
import sys
import zipfile

os.umask(0o077)
BASE = Path(os.environ['RUNNER_TEMP'])
APP = os.environ['TEST_APP']
CONFIG = {
    'health': ('0d159a8e2f4897f33646cf1db77d7206f6f08ab9', 51497070766, 17732395914,
               'ce958dbfd4218d2e98a99b6bf6fc3fe45d1d9147e2d6d5cdbff798fa5b5131a3',
               'health-unsigned.apk', 'yhwh-health-2', 'com.thedynamiclinker.yhwh.health.mobile', 18,
               '84d701e4a2c03b2dce1496a2733ba51f662e91d8601574cc72e4a9b8e1461467'),
}
sha, run_id, artifact, digest, member, key_name, package, code, cert = CONFIG[APP]
api = runpy.run_path('.github/scripts/android-previews.py')
unsigned, signed = BASE/'unsigned.apk', BASE/'signed.apk'


def require(test, error):
    if not test:
        raise SystemExit(error)


def fetch():
    repo = 'new-human-shell/yhwh-' + APP
    run = json.loads(subprocess.check_output(['gh','api',f'repos/{repo}/actions/runs/{run_id}']))
    require(run['head_sha'] == sha and run['head_repository']['full_name'] == repo
            and run['head_branch'] == 'master' and run['event'] == 'push'
            and run['conclusion'] == 'success', 'Unexpected source build.')
    bundle = BASE/'source.zip'
    with bundle.open('wb') as dest:
        subprocess.run(['gh','api',f'repos/{repo}/actions/artifacts/{artifact}/zip'],stdout=dest,check=True)
    require(hashlib.sha256(bundle.read_bytes()).hexdigest() == digest, 'Unexpected build archive.')
    with zipfile.ZipFile(bundle) as z:
        require(z.namelist().count(member) == 1, 'Unexpected Android artifact.')
        unsigned.write_bytes(z.read(member))


def seal():
    recipient = Path('.github/scripts/phone-recipient.pem')
    pem = subprocess.check_output(['openssl','x509','-in',recipient,'-outform','DER'])
    require(hashlib.sha256(pem).hexdigest() == '2f39426002ec224dfb8685e5c084f8e649dc03429f18852651b2b27510d6a3b2', 'Unexpected test recipient.')
    require(api['metadata'](unsigned) == (package, code), 'Unexpected unsigned package.')
    api['run'](api['tools']('zipalign'), '-c', '4', unsigned)
    api['sign'](api['storage'](), key_name, unsigned, signed)
    require(api['metadata'](signed) == (package, code) and api['certificate'](signed) == cert,
            'Unexpected signed package or certificate.')
    out = BASE/'sealed'
    out.mkdir()
    api['run']('openssl','cms','-encrypt','-binary','-aes-256-cbc','-outform','DER',
               '-in',signed,'-out',out/(APP+'.cms'),recipient)
    print('Signed candidate', APP, code, api['sha'](signed), flush=True)
    signed.unlink()
    unsigned.unlink()
    require(len(list(out.iterdir())) == 1, 'Unexpected output.')


if __name__ == '__main__':
    {'fetch':fetch, 'seal':seal}[sys.argv[1]]()
