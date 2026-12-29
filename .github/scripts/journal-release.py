"""Publish the journal independently of Walk and the eight-app Android suite.
Read only the journal's fixed production origin. Never execute package contents.
"""
from email.utils import formatdate
from hashlib import sha256
import json
import os
from pathlib import Path
import plistlib
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

HERE = Path(__file__).parent
ROOT = Path(os.environ['RUNNER_TEMP'])
SOURCE = 'https://yhwh-health.rskottap.workers.dev/native/'
HOSTS = ('https://thedynamiclinker.com', 'https://ld0.org')
APK = '/yhwh/android/yhwh-journal.apk'
IPA = '/yhwh/ios/yhwh-journal-unsigned.ipa'
PACKAGE = 'dev.rskottap.yhwhhealth.journal'
SIGNER = 'e1ccc516e740be28a6cac10feaae2d0d570071ccf4e9b399a34e876578d53465'
LEGACY = '18eb98888b53a0c0e92019c7210a67240b7d758f10ab1953f1c9df87bc3517d5'
API = runpy.run_path(str(HERE / 'android-previews.py'))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fetch(url, head=False):
    data = subprocess.check_output(['curl','-fsS','--retry','2','--max-time','30',
             '--max-filesize','12582912','-H','Cache-Control: no-cache',
             *(['--head'] if head else []),url])
    if head:
        return {k.lower():v.strip() for line in data.decode().splitlines() if ':' in line
                for k,v in [line.split(':',1)]}
    return data


def release():
    item = json.loads(fetch(SOURCE+'release.json'))
    require(item['schema'] == 1 and re.fullmatch('[0-9a-f]{40}', item['revision']), 'Unknown release')
    for field in ['android_sha256','envelope_sha256','ios_sha256']:
        require(re.fullmatch('[0-9a-f]{64}',item[field]),'Malformed file digest')
    for field in ['android_code','ios_build']:
        require(type(item[field]) is int and 0 < item[field] <= 2100000000, 'Invalid build')
    return item


def check():
    item = release()
    for path, key in [(APK,'android_code'),(IPA,'ios_build')]:
        for host in HOSTS:
            header = fetch(host+path,head=True)
            if header.get('x-journal-build') != str(item[key]) or os.environ['GITHUB_EVENT_NAME'] != 'schedule':
                with open(os.environ['GITHUB_OUTPUT'],'a') as f:
                    print('publish=true',file=f)
                return
    print('CEO and COO already serve the current native builds.')


def verified(data, digest):
    require(sha256(data).hexdigest() == digest,'Package digest mismatch')
    return data


def verify_ios(ipa, build):
    root = 'Payload/YHWHHealth.app/'
    with zipfile.ZipFile(ipa) as z:
        require(sum(x.file_size for x in z.infolist()) < 40_000_000, 'Oversized app')
        require(not any('_CodeSignature/' in n or n.endswith('.mobileprovision') for n in z.namelist()),
                'Signed packages cannot appear in the public downloads')
        for suffix, expected in [('', 'dev.rskottap.yhwhhealth'), ('PlugIns/RecipeShare.appex/', 'dev.rskottap.yhwhhealth.share')]:
            info = plistlib.loads(z.read(root+suffix+'Info.plist'))
            require(info['CFBundleIdentifier'] == expected and info['CFBundleSupportedPlatforms'] == ['iPhoneOS']
                    and int(info['CFBundleVersion']) == build, 'Unexpected iOS bundle')
            if not suffix:
                require(info['YHWHHealthHost'] == 'yhwh-health.rskottap.workers.dev','Unexpected host')
        require(z.testzip() is None, 'Damaged IPA')


def sign(stage, ns, item):
    envelope = verified(fetch(SOURCE+'android.cms'),item['envelope_sha256'])
    source = stage/'input.apk'
    destination = stage/'journal.apk'
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        saved = API['get'](ns,'yhwh-journal-signing')
        require(saved,'Restore the original journal signing record')
        (d/'cert').write_text(saved['public'])
        (d/'key').write_text(saved['transport'])
        subprocess.run(['openssl','cms','-decrypt','-binary','-inform','DER','-inkey',d/'key',
            '-recip',d/'cert','-out',source],input=envelope,check=True,stderr=subprocess.DEVNULL)
    verified(source.read_bytes(),item['android_sha256'])
    require(API['metadata'](source) == (PACKAGE,item['android_code']),'Wrong Android application or version')
    subprocess.run([API['tools']('zipalign'),'-c','4',source],check=True)
    API['sign'](ns,'yhwh-journal',source,destination)
    require(API['certificate'](destination) == SIGNER,'Journal signing identity changed')
    source.unlink()
    return destination.read_bytes()


def reuse_android(prior, item, old_code, old_digest):
    # A retry or an iOS-only release must keep the exact Android download.
    if not prior or prior['android']['version'] != item['android_code']:
        return False
    android = prior['android']
    require(old_code == android['version'] and old_digest == android['sha256'],
            'Current APK differs from the last verified release')
    if 'source_sha256' not in android:
        return False
    require(android['source_sha256'] == item['android_sha256'],
            'Refusing a new Android source for an existing version')
    return True


def publish():
    item = release()
    ns = API['storage']()
    prior = API['get'](ns,'yhwh-journal-published')
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        stage = Path(tmp)
        old = fetch(HOSTS[0]+APK)
        old_digest = sha256(old).hexdigest()
        old_code = None
        if old_digest != LEGACY:
            prev = stage/'old.apk'
            prev.write_bytes(old)
            old_id, old_code = API['metadata'](prev)
            require(old_id == PACKAGE and API['certificate'](prev) == SIGNER,'Unrecognized current package')
            require(old_code <= item['android_code'],'Refusing an Android downgrade')
            prev.unlink()
        if prior:
            require(prior['android']['version'] <= item['android_code'] and
                    prior['ios']['version'] <= item['ios_build'],'Refusing a downgrade')
        ios = verified(fetch(SOURCE+IPA.split('/')[-1]),item['ios_sha256'])
        (stage/'unsigned.ipa').write_bytes(ios)
        verify_ios(stage/'unsigned.ipa', item['ios_build'])
        if reuse_android(prior, item, old_code, old_digest):
            android = old
            (stage/'journal.apk').write_bytes(android)
        else:
            android = sign(stage, ns, item)
        if old_code == item['android_code']:
            require(old == android, 'Refusing a different APK for an already-installed version')
        info = {}
        now = formatdate(usegmt=True)
        for platform, version, data in [('android',item['android_code'],android),('ios',item['ios_build'],ios)]:
            row = dict(version=version,time=now,sha256=sha256(data).hexdigest())
            if prior and prior[platform]['version'] == version:
                require(row['sha256'] == prior[platform]['sha256'],'Refusing a reused version number')
                row['time'] = prior[platform]['time']
            info[platform] = row
        (stage/'public.json').write_text(json.dumps(info))
        shutil.copyfile(HERE/'journal-download.mjs',stage/'download.mjs')
        config = dict(name='yhwh-journal-downloads',main='download.mjs',compatibility_date='2026-12-07',
            workers_dev=False,preview_urls=False,
            routes=[dict(pattern='thedynamiclinker.com'+path,zone_name='thedynamiclinker.com') for path in (APK,IPA)],
            rules=[dict(type='Data',globs=['**/*.apk','**/*.ipa'],fallthrough=True)])
        (stage/'wrangler.json').write_text(json.dumps(config))
        require(release() == item, 'A newer build arrived during publication')
        subprocess.run([ROOT/'cli/node_modules/.bin/wrangler','deploy','--config','wrangler.json'],
                       cwd=stage,check=True)
        for attempt in range(15):
            try:
                for host in HOSTS:
                    for path, data, platform in [(APK,android,'android'),(IPA,ios,'ios')]:
                        header = fetch(host+path,head=True)
                        require(header.get('x-journal-build') == str(info[platform]['version'])
                                and header.get('last-modified') and fetch(host+path) == data,
                                'Waiting for '+host+path)
                break
            except (ValueError, subprocess.CalledProcessError):
                if attempt == 14:
                    raise
                time.sleep(4)
        info['android']['source_sha256'] = item['android_sha256']
        API['put'](ns,'yhwh-journal-published',info)
        for platform, row in info.items():
            print('Verified both domains:',platform,row['version'],row['sha256'])


if __name__ == '__main__':
    os.umask(0o077)
    {'check':check, 'publish':publish}[sys.argv[1]]()
