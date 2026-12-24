"""Sign immutable project builds, stage the exact candidates for tests, and publish passed APKs."""
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import tempfile
import time
from urllib.parse import urljoin
from zipfile import ZipFile, ZIP_STORED

ROOT = Path(__file__).resolve().parent
TMP = Path(os.environ["RUNNER_TEMP"])
API = runpy.run_path(str(ROOT.parent / "scripts/android-previews.py"))
PREVIOUS = json.loads((ROOT / "previous.json").read_text())
PLAN = json.loads((ROOT / "sources.json").read_text())
STAGING = json.loads((ROOT/'candidate-runs.json').read_text())
APP = os.environ.get("APP_ID")
if APP:
    PLAN={APP:PLAN[APP]}
    PREVIOUS={APP:PREVIOUS[APP]}
KEY = {"board":"weboard", "cloud":"yhwh-cloud", "health":"yhwh-health-2", "weather":"yhwh-weather-2"}
WORKER = {"board":"weboard", "cloud":"cloud", "health":"health", "weather":"weather-current"}
HOSTS = ("https://ld0.org", "https://thedynamiclinker.com")
BASE = "/yhwh/android/"
SIGNED = TMP / "signed-updates"
SEALED = Path(os.environ.get("SEALED_PATH", TMP / "signed-and-pinned"))
RECEIPT = TMP / "mobile-update-receipt.json"
CERT_HASH = "8aef3db4854e221a0a300e5755e3fdbb667bb7b84a0a1b7cf6c87331c37da29a"


def need(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def digest(path):
    with Path(path).open('rb') as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def call(*args, **kw):
    return subprocess.run(args, check=True, **kw)


def fetch(url, out):
    call('curl','-fsSL','--retry','3','--max-time','120','--connect-timeout','12',url,'-o',out)
    return digest(out)


def urls(ident):
    app = PREVIOUS[ident]
    items = [(app['file'], 'yhwh-apk-'+WORKER.get(ident, ident))]
    if ident == 'weather':
        items.append(('yhwh-weather-2.apk', 'yhwh-apk-weather-2'))
    return items


def decrypt(input_path, out_path, ns):
    record = API['get'](ns, 'nostalgia-transport')
    need(record and hashlib.sha256(base64.b64decode(record['cert'])).hexdigest()==CERT_HASH, "Unexpected transport identity")
    with tempfile.TemporaryDirectory(dir=TMP) as loc:
        key=Path(loc)/'transport.pem'
        key.write_text(record['key'])
        call('openssl','cms','-decrypt','-binary','-inform','DER','-in',input_path,'-inkey',key,'-out',out_path)


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.hrefs = []
    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.hrefs.append(dict(attrs).get('href',''))


def catalogs():
    for host in HOSTS:
        link = host + BASE + "mobile/"
        out=TMP/'catalog.html'
        fetch(link, out)
        links=Links()
        links.feed(out.read_text())
        full={urljoin(link, u) for u in links.hrefs}
        for p in PREVIOUS.values():
            need(host+BASE+p['file'] in full, "Missing catalog entry: "+p['file'])


def version(ident):
    p=PREVIOUS[ident]
    parts = p['version'].split('.')
    return '.'.join(parts[:-1]+[str(int(parts[-1])+2)]), p['code']+2


def validate_plan():
    need(set(PLAN)==set(PREVIOUS), "Missing app source")
    include = []
    cache_file=ROOT / "completed-builds.json"
    completed=json.loads(cache_file.read_text()) if cache_file.exists() else {}
    for ident,p in PLAN.items():
        need(bool(re.fullmatch(r"[0-9a-f]{40}",p['source'])), "Pin source for "+ident)
        v,code=version(ident)
        previous=completed.get(ident,{})
        run=previous.get("run") if previous.get("source")==p["source"] else None
        if ident!="nostalgia":
            need(p["repo"].startswith("new-human-shell/") and isinstance(run,int) and run>0, "An immutable source build is required for "+ident)
        stage=STAGING[ident]
        need(stage["source"]==p["source"] and re.fullmatch(r"[0-9a-f]{40}",stage["commit"]), "Candidate source changed: "+ident)
        include.append(dict(app=ident,stage=stage["run"],proof=stage.get("proof",0)))
    with open(os.environ['GITHUB_OUTPUT'],'a') as f:
        print("matrix="+json.dumps({'include':include},separators=(',',':')),file=f)


def sign():
    catalogs()
    ns=API['storage']()
    SIGNED.mkdir(exist_ok=True)
    SEALED.mkdir(exist_ok=True)
    def one(ident):
        p=PLAN[ident]
        old=PREVIOUS[ident]
        v,code=version(ident)
        # The private project supplies the exact same sealed format as the seven public source builds.
        envelopes=ROOT/'private' if ident=='nostalgia' else TMP/'unsigned'
        meta=json.loads((envelopes/(ident+'.json')).read_text())
        need(meta['app']==ident and meta['source']==p['source'], "Source revision differs for "+ident)
        unsigned=TMP/(ident+'-candidate.apk')
        decrypt(envelopes/(ident+'.cms'), unsigned, ns)
        need(digest(unsigned)==meta['sha256'], "Unsigned build digest changed for "+ident)
        signed=SIGNED/old['file']
        if ident=='mobile':
            # Normal full Expo build already signs with its original release certificate.
            need(API['certificate'](unsigned)==old['signer'], "Expo release signer changed")
            unsigned.rename(signed)
        else:
            API['sign'](ns,KEY.get(ident,ident),unsigned,signed)
        need(API['certificate'](signed)==old['signer'], "Release signer changed for "+ident)
        call(API['tools']('zipalign'),'-c','4',signed)
        badging=API['output'](API['tools']('aapt2'),'dump','badging',signed)
        need(f"name='{old['package']}' versionCode='{code}' versionName='{v}'" in badging.splitlines()[0], "Incorrect package/version "+ident)
        source_acts=API['output'](API['tools']('aapt2'),'dump','xmltree','--file','AndroidManifest.xml',signed)
        need('app.featurehost.FeaturePageActivity' in source_acts, "Missing native feature Activity for "+ident)
        for grant in ('android.permission.CAMERA','android.permission.RECORD_AUDIO','android.permission.ACTIVITY_RECOGNITION'):
            need(grant in badging, "Missing feature permission "+grant+" in "+ident)
        call(sys.executable,ROOT/'check_android_permissions.py',ROOT/'permission-contracts'/(ident+'.xml'),signed,'--aapt2',API['tools']('aapt2'))
        with ZipFile(signed) as z:
            expected=p['workshop_sha256']
            hits=[k for k in z.namelist() if k.endswith(('/workshop.js','/agent_workshop_js.txt'))]
            need(len(hits)==1 and hashlib.sha256(z.read(hits[0])).hexdigest()==expected, "Wrong workshop bytes: "+ident)
        # The previous production APK is also preserved so a failed deploy can rerun only
        # its publish job without losing evidence of a real Android in-place upgrade.
        before=TMP/(ident+'-base.apk')
        need(fetch(HOSTS[0]+BASE+old['file'],before)==old['sha256'] and API['certificate'](before)==old['signer'], ident+" live predecessor changed")
        d=digest(signed)
        print("Signed", ident, old['package'], v, code, d,flush=True)
        return ident,d
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures={ident:pool.submit(one,ident) for ident in PREVIOUS}
        hashes={}
        errors=[]
        for ident,future in futures.items():
            try:
                _,hashes[ident]=future.result()
            except Exception as exc:
                print(f"::error::{ident} package gate: {exc}", flush=True)
                errors.append(ident)
        need(not errors, "Package gates failed: "+", ".join(errors))
    ledger={'commit':os.environ['GITHUB_SHA'],'digests':hashes,'sources':{k:v['source'] for k,v in PLAN.items()}}
    RECEIPT.write_text(json.dumps(ledger,indent=2)+'\n')
    (SEALED/'receipt.json').write_bytes(RECEIPT.read_bytes())
    with tempfile.TemporaryDirectory(dir=TMP) as private:
        archive=Path(private)/'release.zip'
        with ZipFile(archive,'w',compression=ZIP_STORED) as z:
            z.write(RECEIPT,"receipt.json")
            for ident,app in PREVIOUS.items():
                z.write(TMP/(ident+'-base.apk'),ident+'-base.apk')
                z.write(SIGNED/app['file'],'signed/'+app['file'])
        call('openssl','cms','-encrypt','-binary','-aes256','-in',archive,'-outform','DER','-out',SEALED/'release.cms','-recip',ROOT/'transport.crt','-keyopt','rsa_padding_mode:oaep','-keyopt','rsa_oaep_md:sha256')


def restore():
    ns=API['storage']()
    SIGNED.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=TMP) as private:
        archive=Path(private)/'release.zip'
        decrypt(SEALED/'release.cms', archive, ns)
        with ZipFile(archive) as z:
            need(z.read('receipt.json')==(SEALED/'receipt.json').read_bytes(), "Staged manifest changed")
            RECEIPT.write_bytes(z.read('receipt.json'))
            ledger=json.loads(RECEIPT.read_text())
            expected={os.environ["GITHUB_SHA"]}
            if APP and STAGING[APP]["source"]==PLAN[APP]["source"]:
                expected.add(STAGING[APP]["commit"])
            need(ledger["commit"] in expected, "Unexpected signing workflow revision")
            if APP:
                need(ledger["sources"]=={APP:PLAN[APP]["source"]}, "Unexpected candidate source")
            for ident,app in PREVIOUS.items():
                old=TMP/(ident+'-base.apk')
                old.write_bytes(z.read(ident+'-base.apk'))
                target=SIGNED/app['file']
                target.write_bytes(z.read('signed/'+app['file']))
                need(digest(old)==app['sha256'] and digest(target)==ledger['digests'][ident], "Staged APK digest mismatch")
                need(API['certificate'](target)==app['signer'], "Restored signer changed")


def combine():
    hashes={}
    for ident,source in PLAN.items():
        path=TMP/"signed-release-sets"/("native-candidate-"+ident)
        env=dict(os.environ, APP_ID=ident, SEALED_PATH=str(path))
        call(sys.executable,__file__,"restore",env=env)
        part=json.loads(RECEIPT.read_text())
        need(part["sources"]=={ident:source["source"]} and set(part["digests"])=={ident}, "Candidate source mismatch: "+ident)
        hashes.update(part["digests"])
    ledger={"commit":os.environ["GITHUB_SHA"],"digests":hashes,"sources":{k:v["source"] for k,v in PLAN.items()}}
    RECEIPT.write_text(json.dumps(ledger,indent=2)+"\n")


def publish():
    ns=API['storage']()
    hashes=json.loads(RECEIPT.read_text())['digests']
    catalogs()
    def check(ident,host,name):
        path=TMP/('check-'+ident+'.apk')
        observed=fetch(host+BASE+name,path)
        need(observed in {hashes[ident],PREVIOUS[ident]['sha256']}, "Channel superseded: "+ident)
        return observed
    for ident,p in PREVIOUS.items():
        need(digest(SIGNED/p['file'])==hashes[ident], "Approved build bytes changed: "+ident)
        for filename,_ in urls(ident):
            for host in HOSTS:
                check(ident,host,filename)
    for ident,p in PREVIOUS.items():
        source=SIGNED/p['file']; expected=hashes[ident]; v,code=version(ident)
        key=KEY.get(ident,ident)+'-published'
        if ident!='mobile':
            old=API['get'](ns,key)
            need(not old or old.get('code',0)<code or old.get('code')==code and old.get('sha256')==expected, "Another release was published: "+ident)
        for filename,worker in urls(ident):
            if check(ident,HOSTS[1],filename)!=expected:
                call('python3',TMP/'publisher/bin/publish-apk','--name',worker,'--',source,HOSTS[1]+BASE+filename)
        for attempt in range(24):
            try:
                if all(fetch(h+BASE+name,TMP/'verify.apk')==expected for name,_ in urls(ident) for h in HOSTS): break
            except subprocess.CalledProcessError: pass
            time.sleep(5)
        else: raise RuntimeError("Publication not confirmed: "+ident)
        if ident!='mobile':
            API['put'](ns,key,dict(code=code,sha256=expected,signer=p['signer'],sha=PLAN[ident]['source']))
        print('Live on both hosts:',ident,v,code,expected,flush=True)
    catalogs()
    for ident in PLAN:
        for name,_ in urls(ident):
            for host in HOSTS:
                need(fetch(host+BASE+name,TMP/'final.apk')==hashes[ident],"Final download mismatch "+name)
    print('VERIFIED: both live catalogs, all 16 linked APKs and the Weather alias.')


if __name__ == '__main__':
    os.umask(0o077)
    {'plan':validate_plan,'sign':sign,'restore':restore,'combine':combine,'publish':publish}[sys.argv[1]]()
