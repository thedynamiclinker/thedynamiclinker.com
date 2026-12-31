"""Ephemeral transfer from the authorized archive to private Android signing storage."""
import base64, hashlib, json, os, re, runpy, subprocess, sys, time
from pathlib import Path

os.umask(0o077)
S = Path(__file__).resolve().parent
T = Path(os.environ["RUNNER_TEMP"])
helpers = S.parent / "scripts/android-previews.py"
assert hashlib.sha256(helpers.read_bytes()).hexdigest()=="d34c675d7b706e9572e668090f110f4e48450a4354c60abde42a7205a904520e"
api = runpy.run_path(str(helpers))
KEY = 'touchris-2-signing'
SIGNER = '397bd22286a2ea260a92654ef0144b17f7e7439c68e8480036aa082be643ce71'
PKG = 'org.ld0.lanternduel'
TERM = 1798692639
WORKER = 'ld-once-'+os.environ['GITHUB_RUN_ID']+'-'+os.environ['GITHUB_RUN_ATTEMPT']
URL = 'https://thedynamiclinker.com/api/'+WORKER+'/transfer'
cli = T/'cli/node_modules/.bin/wrangler'
def run(*args, data=None):
    env={k:os.environ[k] for k in ('PATH','HOME','LANG','JAVA_HOME') if k in os.environ}
    return subprocess.run(args,input=data,capture_output=True,env=env,timeout=20,check=True).stdout
def wrangler(*args):
    result=subprocess.run([cli,*args,'--config',T/'wrangler.json'],cwd=T,capture_output=True,timeout=95)
    if result.returncode:
        print('Deployment operation failed:',args[0],result.returncode)
        raise RuntimeError()
def setup():
    if time.time()>TERM-600: raise RuntimeError()
    signing=api['storage']()
    if api['get'](signing,KEY) is not None: raise RuntimeError('Already configured')
    run('openssl','req','-new','-newkey','rsa:3072','-nodes','-x509','-days','1','-subj','/CN='+WORKER,
        '-keyout',T/'unwrap.pem','-out',T/'recipient.pem')
    recipient=(T/'recipient.pem').read_bytes()
    # An empty, dedicated namespace lasts only until the final cleanup step.
    new=api['cf']('',{'title':WORKER},'POST')
    ns=new['result']['id']
    if not re.fullmatch('[a-f0-9]{32}',ns) or ns==signing: raise RuntimeError()
    (T/'stage').write_text(ns)
    config={'name':WORKER,'main':str(S/'receive.mjs'),'compatibility_date':'2026-12-07',
        'workers_dev':False,'preview_urls':False,'observability':{'enabled':False},
        'routes':[{'pattern':URL.split('://')[1],'zone_name':'thedynamiclinker.com'}],
        'kv_namespaces':[{'binding':'ONE','id':ns}],
        'vars':{'URL':URL,'CERT':base64.b64encode(recipient).decode(),
            'PROOF':'d7030198f5ae32b4d35b79ea26492c496c93e4c4e8b872c9b787525ec4cf2781',
            'UNTIL':str(int(time.time()+570)*1000)}}
    (T/'wrangler.json').write_text(json.dumps(config))
    wrangler('deploy')
    with open(os.environ['GITHUB_OUTPUT'],'a') as f:
        print('fingerprint='+hashlib.sha256(recipient).hexdigest(),file=f)
def receive():
    ns=(T/'stage').read_text()
    for i in range(108):
        result=api['get'](ns,'delivery')
        if result: break
        time.sleep(5)
    else: raise RuntimeError()
    sealed=base64.b64decode(result['payload'],validate=True)
    record=json.loads(run('openssl','cms','-decrypt','-binary','-inform','DER','-recip',T/'recipient.pem',
                          '-inkey',T/'unwrap.pem',data=sealed))
    if (set(record)!={'package','signer','password','p12'} or record['package']!=PKG or
            record['signer']!=SIGNER or not record['password'] or '\n' in record['password']): raise RuntimeError()
    # Resolve the actual certificate and verify the matching private key by signing a test build.
    store=T/'signer.p12'
    store.write_bytes(base64.b64decode(record['p12'],validate=True))
    password=T/'signing.pass'
    password.write_text(record['password'])
    cert=run('keytool','-exportcert','-keystore',store,'-alias','lantern','-storepass:file',password)
    if hashlib.sha256(cert).hexdigest()!=SIGNER: raise RuntimeError()
    apk=S.parents[1]/'releases/android/touchris-2.apk'
    if api['metadata'](apk)!=(PKG,9) or api['certificate'](apk)!=SIGNER: raise RuntimeError()
    # Keep the trial signature private and never publish this build.
    run(api['tools']('apksigner'),'sign','--ks',store,'--ks-key-alias','lantern','--ks-pass',
        'file:'+str(password),'--out',T/'test.apk',apk)
    if api['certificate'](T/'test.apk')!=SIGNER: raise RuntimeError()
    target=api['storage']()
    listed=api['cf'](f'/{target}/keys?prefix={KEY}')
    if not listed['success'] or listed['result'] or api['get'](target,KEY) is not None: raise RuntimeError()
    api['put'](target,KEY,record)
    for _ in range(18):
        saved=api['get'](target,KEY)
        if saved==record:
            print("The authorized signing identity was verified and saved in private storage.")
            return
        if saved is not None: break
        time.sleep(5)
    raise RuntimeError()
def cleanup():
    for name in ('signer.p12','signing.pass','unwrap.pem','test.apk','test.apk.idsig'):
        (T/name).unlink(missing_ok=True)
    try:
        if (T/'wrangler.json').exists(): wrangler('delete','--force')
    finally:
        if (T/'stage').exists():
            ns=(T/'stage').read_text()
            if not re.fullmatch('[a-f0-9]{32}',ns) or ns==api['storage'](): raise RuntimeError()
            if not api['cf']('/'+ns,method='DELETE')['success']: raise RuntimeError()
try:
    {'setup':setup,'receive':receive,'cleanup':cleanup}[sys.argv[1]]()
except Exception as exc:
    sys.exit('Transfer step failed: '+sys.argv[1]+' ('+type(exc).__name__+')')
