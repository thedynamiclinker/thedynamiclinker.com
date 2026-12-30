"""The temporary CEO history. Never put historical packages in the update feed."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import urllib.error
from zipfile import ZipFile

FIRST = 191
# These builds predate the archive. Show their notes without a misleading APK link.
EARLIER = [
    ['0.144.0', 'Plant with Y, store tools in bins, expand the belt and zoom in on Flat Eric.'],
    ['0.145.0', 'See patrols on the map. Meet Dante and dodge the Knights and Vikings.'],
    ['0.146.0', 'Find the algebra trailer at Roland Grise and face the cloud at Hoggard.'],
    ['0.147.0', 'Recruit Judy and Mandi. Follow the first four college timelines.'],
    ['0.148.0', 'Switch targets in Miss Trainer’s fight. Test a scene without moving your save. Check the photo at Christmas.'],
]
START = ['0.149.0', 'Finish seven college routes and choose the eighth. Collect ten books, open The Nameless and hear Yahweh’s answer.']
VERSION = re.compile(r'[0-9]+\.[0-9]+\.[0-9]+')

def filename(version):
    if not VERSION.fullmatch(version):
        raise ValueError('Unexpected checkpoint version')
    return 'ancestral-' + version + '.apk'

def notes(apk, version):
    if version == START[0]:
        return START[1]
    with ZipFile(apk) as z:
        name = 'assets/ancestral-checkpoint.json'
        if name not in z.namelist() or z.getinfo(name).file_size > 2048:
            return ''
        record = json.loads(z.read(name))
    if record.get('version') != version:
        return ''
    return str(record['summary']).strip()[:280]

def history(get, base):
    try:
        with get(base + 'checkpoints.json') as response:
            entries = json.loads(response.read(2**20))
    except urllib.error.HTTPError as e:
        if e.code != 404:
            raise
        return []
    # Only immutable release IDs and plain text go into the next deployment.
    last = FIRST - 1
    for entry in entries:
        if len(entry) != 4:
            raise ValueError('Invalid CEO archive')
        code, version, sha, summary = entry
        filename(version)
        if code <= last or not re.fullmatch('[0-9a-f]{64}',sha) or not isinstance(summary,str):
            raise ValueError('Invalid CEO build')
        last = code
    return entries

def publish(stage, apk, url):
    # Same pinned APK download implementation as the regular Android publisher.
    # The route sits under the unlisted CEO page, separate from the rolling APK.
    helpers = run_publisher()
    dest = stage/'checkpoint-publisher'
    for path, checksum in helpers['WORKER'].items():
        helpers['fetch_script']('the-third-mountain', helpers['WORKER_REF'], path, dest/path, checksum)
    env = dict(os.environ)
    if not env.get('ROOT_WRANGLER') and not shutil.which('wrangler'):
        exe = stage/'wrangler-cli'
        exe.write_text('#!/bin/sh\nexec npx --yes wrangler@4.174.0 "$@"\n')
        exe.chmod(0o700)
        env['ROOT_WRANGLER'] = str(exe)
    subprocess.run([sys.executable, dest/'bin/publish-apk', '--', apk, url], check=True, env=env)

def run_publisher():
    import runpy
    return runpy.run_path(str(Path(__file__).resolve().parents[1]/'scripts/public-android.py'))

def append(get, stage, base, entry, records):
    code, version, sha = entry['versionCode'], entry['versionName'], entry['sha256']
    if code < FIRST:
        return
    if records and records[-1][0] >= code:
        if records[-1][:3] != [code, version, sha]:
            raise ValueError('Refusing to reuse an archived version')
        return
    # If the archive is unreachable, do not silently truncate it.
    if not records and code > FIRST:
        raise ValueError('Missing earlier CEO records')
    apk = stage/'ancestral.apk'
    if not apk.is_file():
        with get(entry['url']) as src, apk.open('wb') as dst:
            shutil.copyfileobj(src,dst)
    with apk.open('rb') as data:
        if hashlib.file_digest(data,'sha256').hexdigest() != sha:
            raise ValueError('Live APK changed before archiving')
    summary = notes(apk,version)
    if not summary:
        raise ValueError('Missing Android checkpoint description')
    url = base + filename(version)
    def ready():
        try:
            with get(url,'HEAD') as res:
                if res.headers.get('ETag') != '"sha256-'+sha+'"':
                    raise ValueError('Checkpoint already has different bytes')
                return True
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return False
            raise
    if not ready():
        publish(stage,apk,url)
        import time
        for wait in (1,2,4,6,8):
            time.sleep(wait)
            if ready():
                break
        else:
            raise ValueError('Archived APK not yet visible')
    records.append([code,version,sha,summary])
    print('Archived Ancestral',version,sha,url)

def render(records, escape):
    cards=[]; earlier=[]
    for v, summary, link in reversed([(v,s,False) for v,s in EARLIER]+[(v,s,True) for _,v,_,s in records]):
        tag = 'a' if link else 'div'
        attr = f' href="/yhwh/android/mobile/{filename(v)}" download="{filename(v)}"' if link else ''
        action = '<span>↓ APK</span>' if link else ''
        (cards if link else earlier).append(f'<li><{tag}{attr}><img src="/yhwh/icons/android-ancestral.png?v=0632c54ae34e" width="36" height="36" alt="">'
                     f'<div><b>{escape(v)}</b><p>{escape(summary)}</p></div>{action}</{tag}></li>')
    if earlier:
        cards.append('<li><details><summary>Before the archive · 0.144.0–0.148.0</summary><ol>'+
                     ''.join(earlier)+'</ol></details></li>')
    return ''.join(cards)
