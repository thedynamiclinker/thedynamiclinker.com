"""Read final signed APK bytes and check the actual editor and app adapter before publication."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from zipfile import ZipFile
from dex_bridge import verify as verify_bridge

FILES={'mobile':'yhwh-mobile.apk','weather':'weather.apk','health':'yhwh-health.apk','cloud':'yhwh-cloud.apk',
       'board':'weboard.apk','ancestral':'ancestral.apk','optimal':'optimal.apk','nostalgia':'nostalgia.apk'}
OLD=['ws-examples','ws-local','Try offline','Preview on this device','localAppearance(', 'function localLabel(',
     '.localAdd(', 'cfg.examples','Mini.example','Give the app a soft sage palette','Build a two-player scoreboard.',
     'Make NAME look slightly less old','/mnt/sinai','Talk to YHWH','Use this even if the user also says']
def agent_asset(path):
    return path.startswith('assets/') and path.rsplit('/',1)[-1] in {
        'workshop.js','native-agent.js','family-changes.js','family-agent.js','family-controls.js',
        'loom-agent.js','loom-changes.js','loom-controls.js','workshop.css','index.html'
    } or path.startswith('res/raw/agent_') and path.endswith('.txt')

def check(apk,app,dir):
    with ZipFile(apk) as archive:
        assets={n:archive.read(n) for n in archive.namelist() if agent_asset(n)}
        editors=[(n,b) for n,b in assets.items() if n.endswith(('/workshop.js','/agent_workshop_js.txt'))]
        assert len(editors)==1 and len(assets)>=2, (app,sorted(assets))
        name,editor=editors[0]
        for n,b in assets.items():
            for old in OLD:
                if old.encode() in b: raise AssertionError(f'{app}: obsolete workshop control or built-in request in {n}: {old}')
        for marker in (b'const FeaturePages=',b"op:'page'",b'new Worker(',b'NativeCapabilities',b'replaceHtml'):
            assert marker in editor,(app,marker)
        # The trusted app uses its CSP; page preflight must work without dynamic eval.
        page=editor.split(b'const FeaturePages=',1)[1].split(b'return {valid,capabilities,request,mount,preflight}',1)[0]
        assert b'new Function(' not in page,(app,'preflight incompatible with deployed CSP')
        dex=[archive.read(n) for n in archive.namelist() if re.fullmatch(r'classes\d*\.dex',n)]
        bridge=verify_bridge(dex)
        for marker in (b'Lapp/featurehost/FeaturePageActivity;',b'yhwh-feature-port',b'Content-Security-Policy',b'worker-src'):
            assert any(marker in d for d in dex) or any(marker in h for h in assets.values()), (app,marker)
        if app=='mobile':
            hermes=archive.read('assets/index.android.bundle')
            for s in (b'/mnt/sinai',b'Talk to YHWH'):
                assert s not in hermes,(app,'hardcoded connected label in compiled React Native app')
        location=dir/app
        location.mkdir()
        for name,blob in assets.items():
            leaf=name.rsplit('/',1)[-1]
            if leaf.startswith('agent_') and leaf.endswith('_js.txt'):
                leaf=leaf[len('agent_'):-len('_js.txt')].replace('_','-')+'.js'
            if leaf.endswith('.js'): (location/leaf).write_bytes(blob)
        if app in ('ancestral','optimal'):
            core='avatar.js' if app=='ancestral' else 'engine.js'
            (location/core).write_bytes(archive.read('assets/'+core))
        (dir/(app+'.js')).write_bytes(editor)
        return {'file':apk.name,'apkSha256':sha256(apk.read_bytes()).hexdigest(),'editorSha256':sha256(editor).hexdigest(),
                'agentAssetsInspected':len(assets),'androidJavascriptInterface':bridge}
def main():
    p=argparse.ArgumentParser();p.add_argument('apk_dir',type=Path);p.add_argument('--receipt',type=Path)
    p.add_argument('--harness',type=Path,default=Path(__file__).resolve().parent.parent/'qa-dec24/verify_replies.cjs')
    p.add_argument('--chrome',help='Run generated page syntax checks in this real Chromium executable')
    args=p.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        result={app:check(args.apk_dir/f,app,Path(tmp)) for app,f in FILES.items()}
        subprocess.run(['node',str(Path(__file__).with_name('no_demos.cjs')),tmp],check=True,
                       env={**os.environ,'REPLY_HARNESS':str(args.harness.resolve())})
        subprocess.run(['node',str(Path(__file__).with_name('planner_contracts.cjs')),tmp],check=True)
        preflight=['node',str(Path(__file__).with_name('preflight.cjs')),tmp]
        if args.chrome:
            subprocess.run([*preflight,'--chrome'],check=True,env={**os.environ,'CHROME_BIN':args.chrome})
        else:
            subprocess.run(preflight,check=True)
    if args.receipt:args.receipt.write_text(json.dumps(result,indent=2)+'\n')
    print('All eight signed packages passed the no-demo checks.',flush=True)
if __name__=='__main__':main()
