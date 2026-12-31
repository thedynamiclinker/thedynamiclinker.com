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

ARCHIVE_FIRST = 191
# The five releases kept at the December 2026 reset start at 0.180.1.
# This cutoff is fixed. Every subsequent point release stays in the log.
LIST_FROM = 227
VERSION = re.compile(r'[0-9]+\.[0-9]+\.[0-9]+')

def filename(version):
    if not VERSION.fullmatch(version):
        raise ValueError('Unexpected checkpoint version')
    return 'ancestral-' + version + '.apk'

def notes(apk, version):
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
    last = ARCHIVE_FIRST - 1
    for entry in entries:
        if len(entry) != 4:
            raise ValueError('Invalid CEO archive')
        code, version, sha, summary = entry
        filename(version)
        if code <= last or not re.fullmatch('[0-9a-f]{64}',sha) or not isinstance(summary,str):
            raise ValueError('Invalid CEO build')
        last = code
    return entries

def retained(entries):
    # Remove older listings only. No immutable APK routes are changed.
    return [record for record in entries if record[0] >= LIST_FROM]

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
    if code < LIST_FROM:
        return
    if records and records[-1][0] >= code:
        if records[-1][:3] != [code, version, sha]:
            raise ValueError('Refusing to reuse an archived version')
        return
    # If the archive is unreachable, do not silently truncate it.
    if not records and code > LIST_FROM:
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
    cards = []
    for _, version, _, summary in reversed(records):
        apk = filename(version)
        cards.append(f'<li><a href="/yhwh/android/mobile/{apk}" download="{apk}">'
                     '<img src="/yhwh/icons/android-ancestral.png?v=0632c54ae34e" width="36" height="36" alt="">'
                     f'<div><b>{escape(version)}</b><p>{escape(summary)}</p></div><span>↓ APK</span></a></li>')
    return ''.join(cards)
