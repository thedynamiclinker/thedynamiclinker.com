"""Stage the two specified builds for in-place testing with the existing Android signatures."""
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
    'health': ('a5c36245443fd46f120e75642c24a5fdf6311ec2', 51493307958, 17729657870,
               'e18219bcc671b5133e60967e7558ece6c3caace13d410620cfa30634123466e9',
               'health-unsigned.apk', 'yhwh-health-2', 'com.thedynamiclinker.yhwh.health.mobile', 17,
               '84d701e4a2c03b2dce1496a2733ba51f662e91d8601574cc72e4a9b8e1461467'),
    'cloud': ('cc4f9ba3e729f9b7feb9d99f96d8b2e2d6d0ae18', 51493303795, 17731120401,
              'b4c0d085fcff17167d7a54a16690c626128cf845afd5ef4626dabe5061245285',
              'preview.apk', 'yhwh-cloud', 'com.thedynamiclinker.yhwh.cloud.preview', 109,
              'e4a6f2322a08ee47fa791f3e9ed82a7b8e95deb29b7ff3c43517f08e34fec2d0'),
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
