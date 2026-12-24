"""Prepare the eight signed upgrades, then publish only the QA-tested bytes."""
import base64
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import time
from urllib.parse import urljoin
from html.parser import HTMLParser
from zipfile import ZipFile

from assemble import ROOT, PREVIOUS, assemble, need, new_version, sha

API = runpy.run_path(str(ROOT.parent / "scripts/android-previews.py"))
TMP = Path(os.environ["RUNNER_TEMP"])
SIGNED = TMP / "signed-updates"
RECORD = TMP / "mobile-update-receipt.json"
CAMPAIGN = "mobile-workshop-20261224-01"
SITES = ("https://ld0.org", "https://thedynamiclinker.com")
ANDROID = "/yhwh/android/"
KEY = {"board":"weboard", "cloud":"yhwh-cloud", "health":"yhwh-health-2", "weather":"yhwh-weather-2"}
WORKER = {"board":"weboard", "cloud":"cloud", "health":"health", "weather":"weather-current"}
EXPO_SHA = "ace5f0dcf4ac572fc207296b3d8fffa5de7c76f73b096374f720a3163fa8d0b7"
TRANSPORT_SHA = "8aef3db4854e221a0a300e5755e3fdbb667bb7b84a0a1b7cf6c87331c37da29a"


def run(*args, **opts):
    return subprocess.run(args, check=True, **opts)


def get_url(url, path):
    run('curl','--fail','--silent','--show-error','--location','--retry','2','--connect-timeout','12','--max-time','120',url,'--output',path)
    return sha(path.read_bytes())


class Catalog(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.links.append(dict(attrs).get('href', ''))


def catalogs():
    for site in SITES:
        page = TMP / "catalog.html"
        url = site + ANDROID + "mobile/"
        get_url(url, page)
        html = Catalog()
        html.feed(page.read_text())
        actual = {urljoin(url, a) for a in html.links}
        for app in PREVIOUS.values():
            need(site + ANDROID + app["file"] in actual, "Missing catalog entry " + app["file"])


def open_assets(ns):
    data = API['get'](ns, "nostalgia-transport")
    need(data and sha(base64.b64decode(data["cert"])) == TRANSPORT_SHA, "Restore original project transport record")
    with tempfile.TemporaryDirectory(dir=TMP) as folder:
        key = Path(folder) / "key.pem"
        out = Path(folder) / "assets.zip"
        key.write_text(data['key'])
        run("openssl","cms","-decrypt","-binary","-inform","DER","-in",ROOT / "assets.cms","-inkey",key,"-out",out)
        key.unlink()
        plan = json.loads((ROOT / "changes.json").read_text())
        allowed = {r['after'] for files in plan.values() for r in files.values()}
        (ROOT / 'blobs').mkdir(exist_ok=True)
        with ZipFile(out) as bundle:
            need(set(bundle.namelist()) == allowed and len(allowed) == len(bundle.namelist()), "Unexpected assets")
            for name in allowed:
                content = bundle.read(name)
                need(sha(content)==name, "Unexpected workshop asset")
                (ROOT / "blobs" / name).write_bytes(content)


def sign_mobile(unsigned, signed):
    import tarfile
    import io
    with tempfile.TemporaryDirectory(dir=TMP) as folder:
        root = Path(folder)
        package, store = root / 'expo.tgz', root / 'expo-template.keystore'
        need(get_url("https://registry.npmjs.org/expo/-/expo-58.1.2.tgz", package)==EXPO_SHA, "Unexpected Expo package")
        with tarfile.open(package) as outer:
            tgz = io.BytesIO(outer.extractfile('package/template.tgz').read())
        with tarfile.open(fileobj=tgz, mode='r:gz') as inner:
            store.write_bytes(inner.extractfile('package/android/app/debug.keystore').read())
        run(API['tools']('apksigner'),'sign','--ks',store,'--ks-pass','pass:android','--out',signed,unsigned)


def urls(ident, app):
    files = [app['file']]
    if ident == 'weather':
        files.append('yhwh-weather-2.apk')
    return [site + ANDROID + f for f in files for site in SITES]


def stage():
    catalogs()
    SIGNED.mkdir(exist_ok=True)
    ns = API['storage']()
    prior = API['get'](ns, CAMPAIGN)
    if prior:
        need(prior["git"] == os.environ["GITHUB_SHA"], "Campaign source changed")
    open_assets(ns)
    plan = json.loads((ROOT / "changes.json").read_text())
    results = {}
    from concurrent.futures import ThreadPoolExecutor
    def one(item):
        ident, app = item
        old = TMP / (ident+"-base.apk")
        signed = SIGNED / app['file']
        current = get_url(SITES[0] + ANDROID + app['file'], old)
        if prior and prior['digests'][ident] == current:
            signed.write_bytes(old.read_bytes())
        else:
            need(current==app['sha256'] and API['certificate'](old)==app['signer'], ident + " base changed; rebase required")
            bare, aligned = TMP / (ident+"-bare.apk"), TMP / (ident+"-aligned.apk")
            assemble(ident, old, bare, plan[ident])
            run(API['tools']('zipalign'),'-f','-P','16','4',bare,aligned)
            if ident == 'mobile':
                sign_mobile(aligned, signed)
            else:
                API['sign'](ns,KEY.get(ident,ident),aligned,signed)
        need(API['certificate'](signed)==app['signer'], ident+" signing certificate mismatch")
        run(API['tools']('zipalign'),'-c','-P','16','4',signed)
        badging = API['output'](API['tools']('aapt2'),'dump','badging',signed).splitlines()[0]
        need(f"name='{app['package']}' versionCode='{app['code']+1}' versionName='{new_version(app['version'])}'" in badging, "Unexpected version "+badging)
        with ZipFile(signed) as apk:
            for entry, rec in plan[ident].items():
                need(sha(apk.read(entry)) == rec['after'], ident+" asset changed after signing")
        digest=API['sha'](signed)
        if prior:
            need(prior['digests'][ident] == digest, ident+" differs from staged candidate")
        print(ident, app['package'], new_version(app['version']), app['code']+1, digest, flush=True)
        return ident, digest
    with ThreadPoolExecutor(max_workers=3) as pool:
        results=dict(pool.map(one, PREVIOUS.items()))
    RECORD.write_text(json.dumps({"git":os.environ["GITHUB_SHA"],"digests":results},indent=2)+"\n")


def publish():
    ns = API['storage']()
    report = json.loads(RECORD.read_text())
    need(report['git']==os.environ['GITHUB_SHA'], "Mismatch in release revision")
    staged = API['get'](ns, CAMPAIGN)
    if staged:
        need(staged == report, "A different campaign has been staged")
    else:
        API['put'](ns,CAMPAIGN,report)
    def check_current(ident, url):
        target = TMP / ('current-'+ident+'.apk')
        result = get_url(url, target)
        need(result in {PREVIOUS[ident]['sha256'], report['digests'][ident]}, f"{url}: superseded by a different release")
        return result
    # Validate all download channels before changing the first one. Keep the old weather alias alive.
    for ident, app in PREVIOUS.items():
        for url in urls(ident, app):
            check_current(ident, url)
        need(API['sha'](SIGNED/app['file'])==report['digests'][ident], "Signed artifact changed")
    for ident,app in PREVIOUS.items():
        file=SIGNED/app['file']
        digest=report['digests'][ident]
        entries=[(app['file'], 'yhwh-apk-'+WORKER.get(ident,ident))]
        if ident=='weather':
            entries.append(('yhwh-weather-2.apk','yhwh-apk-weather-2'))
        for filename,worker in entries:
            url=SITES[1]+ANDROID+filename
            if check_current(ident,url)!=digest:
                run('python3',TMP/'publisher/bin/publish-apk','--name',worker,'--',file,url)
        for attempt in range(20):
            try:
                if all(get_url(u,TMP/'checked.apk')==digest for u in urls(ident,app)):
                    break
            except subprocess.CalledProcessError:
                pass
            time.sleep(4)
        else:
            raise ValueError("Could not verify both hostnames for "+ident)
        if ident!='mobile':
            record=KEY.get(ident,ident)+'-published'
            latest=API['get'](ns,record)
            need(not latest or latest.get('code',0)<=app['code']+1, "A later release exists")
            API['put'](ns,record,dict(code=app['code']+1,sha256=digest,signer=app['signer'],sha=report['git']))
        print("Live on both domains:",ident,digest,flush=True)
    catalogs()
    for ident,app in PREVIOUS.items():
        for url in urls(ident,app):
            need(get_url(url,TMP/'final.apk')==report['digests'][ident], "Final download differs: "+url)
    print("BOTH CATALOGS AND ALL 16 LINKED APKS VERIFIED; WEATHER ALIAS ALSO VERIFIED")

if __name__=="__main__":
    os.umask(0o077)
    {"stage":stage,"publish":publish}[sys.argv[1]]()
