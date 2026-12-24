"""Public import -> generated page -> native data -> durable state, on a disposable emulator."""
from collections import deque
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import tempfile
import time
import uuid
import xml.etree.ElementTree as ET
from zipfile import ZipFile
from import_visual import import_confirmation

FILES = {
    'mobile': ('yhwh-mobile.apk', 'YHWH Mobile'),
    'weather': ('weather.apk', 'YHWH Weather'),
    'health': ('yhwh-health.apk', 'YHWH Health'),
    'cloud': ('yhwh-cloud.apk', 'YHWH Cloud'),
    'board': ('weboard.apk', 'We Board'),
    'ancestral': ('ancestral.apk', 'Ancestral'),
    'optimal': ('optimal.apk', 'Optimal'),
    'nostalgia': ('nostalgia.apk', 'Nostalgia')
}
HTML = """<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<main><h1>Field instrument</h1><p id="host">Opening host</p><p id="result">Ready</p>
<button id="contacts">Read address book</button><button id="sensor">Measure movement</button>
<p id="saved"></p><button id="service">Check battery service</button><p id="battery"></p></main>
<script>
const $=id=>document.getElementById(id);
function paint(){ $('saved').textContent='Saved checks '+(localStorage.measurements || '0'); }
function result(s){ $('result').textContent=s; }
paint();
$('service').onclick=async()=>{const output=$('battery');try{
  const desc=await window.yhwh.describe();
  if(!desc.operations.includes('service'))throw Error('Service calls not published');
  const catalog=await window.yhwh.request({op:'serviceCatalog',service:'battery'});
  const signature=catalog.methods.find(s=>s==='isCharging():boolean');
  if(!signature)throw Error('No public battery method');
  const method=signature.slice(0,signature.indexOf('('));
  const res=await window.yhwh.request({op:'service',service:catalog.service,method,args:[]});
  if(res.service!==catalog.service||res.signature!==signature||typeof res.value!=='boolean')throw Error('Invalid native service response');
  output.textContent='Android battery charging '+String(res.value);
}catch(error){output.textContent='Service failed '+(error.code||error.message);}};
(async()=>{const d=await window.yhwh.describe(); $('host').textContent=
  d.operations.includes('sensor')&&d.operations.includes('query')?'Host reports sensor and query':'Missing capabilities';})();
$('contacts').onclick=async()=>{try{
  const r=await window.yhwh.request({op:'query',uri:'content://com.android.contacts/contacts',
     projection:['_id','display_name'],limit:5});
  if(!Array.isArray(r.rows)||r.columns.join(',')!=='_id,display_name'||typeof r.truncated!=='boolean')
    throw Error('Invalid provider result');
  result('Provider answered');
}catch(e){result('Query error '+(e.code||e.message));}};
$('sensor').onclick=async()=>{try{
  const r=await window.yhwh.request({op:'sensor',type:1,samples:1});
  if(r.type!==1||!Array.isArray(r.samples)||!r.samples[0]||
     r.samples[0].values.length!==3||!r.samples[0].values.every(Number.isFinite))throw Error('Invalid readings');
  localStorage.measurements=String(1+Number(localStorage.measurements || 0));paint();result('Movement measured');
}catch(e){result('Sensor error '+(e.code||e.message));}};
</script>"""

def run(*cmd, timeout=90):
    p=subprocess.run(cmd,capture_output=True,text=True,timeout=timeout)
    if p.returncode: raise RuntimeError(f'{cmd[:3]}: {(p.stderr or p.stdout)[-700:]}')
    return p.stdout.strip()

def adb(*args): return run('adb',*args)
def shell(*args): return adb('shell',shlex.join(args))
def digest(path): return hashlib.sha256(path.read_bytes()).hexdigest()

TRAIL=deque(maxlen=24)
def note(value):
    TRAIL.append(value)
    print(value,flush=True)

def diagnostics(pkg,path):
    path.mkdir(parents=True,exist_ok=True)
    for name,args in [('activity',['shell','dumpsys','activity','activities']),('window',['shell','dumpsys','window','windows']),
                      ('crash',['logcat','-b','crash','-d','-t','250']),('logcat',['logcat','-d','-t','2500']),
                      ('last-ui',['exec-out','uiautomator','dump','/dev/tty'])]:
        try:
            value=adb(*args);(path/(name+'.txt')).write_text(value)
            if name=='activity':
                print('Focused activity:',[v.strip() for v in value.splitlines() if any(k in v for k in ('mResumedActivity','topResumedActivity','mCurrentFocus'))][:8],flush=True)
            elif name=='logcat':
                print('WebView/crash diagnostics:',[v for v in value.splitlines() if any(k in v.lower() for k in ('console(','uncaught','fatal exception','render process','has died','renderprocessgone','anr in'))][-30:],flush=True)
        except Exception as exc: print('Could not capture '+name+': '+str(exc))
    (path/'ui-history.txt').write_text('\n'.join(TRAIL))
    try:
        blob=subprocess.run(['adb','exec-out','screencap','-p'],capture_output=True,timeout=15,check=True).stdout
        (path/'screen.png').write_bytes(blob)
    except Exception as exc:print(str(exc))

def ui():
    data=adb('exec-out','uiautomator','dump','/dev/tty')
    start,end=data.find('<hierarchy'),data.rfind('</hierarchy>')
    if start<0 or end<0: return []
    nodes=[]
    for n in ET.fromstring(data[start:end+12]).iter('node'):
        xy=list(map(int,re.findall(r'-?\d+',n.get('bounds',''))))
        if len(xy)!=4 or xy[0]>=xy[2] or xy[1]>=xy[3]: continue
        labels=[n.get(k,'').strip() for k in ('text','content-desc','hint')]
        rid=n.get('resource-id','').split('/')[-1]
        nodes.append((labels,rid,(xy[0]+xy[2])//2,(xy[1]+xy[3])//2,n.get('package','')))
    return nodes

def find(nodes,labels=(),rids=(),owner=None):
    accepted={s.casefold() for s in labels}
    for names,rid,x,y,pkg in nodes:
        if owner and owner not in pkg: continue
        if rid in rids or any(s.casefold() in accepted for s in names):
            return (str(x),str(y))

def agent_action(rows):
    labels=['Connect agent','▣ Connect agent','Agent tools','Talk to agent','Agent connected','Open agent workshop']
    # Some Android Buttons combine the human-readable title and subtitle in a single SpannableString.
    for names,rid,x,y,pkg in rows:
        titles=[s.splitlines()[0].strip() for s in names if s and s.splitlines()]
        point=find([(titles,rid,x,y,pkg)],labels,['agent-connect','loom-agent','health_agent'])
        if point:return point

def wait_for(labels=(),rids=(),seconds=28,scroll=False,owner=None,tap=False):
    end=time.monotonic()+seconds
    tries=0
    while time.monotonic()<end:
        rows=ui()
        point=find(rows,labels,rids,owner)
        if point:
            if tap: shell('input','tap',*point)
            return
        tries+=1
        if scroll and tries>1: shell('input','swipe','400','1450','400','500','250')
        time.sleep(.2)
    raise RuntimeError(f'Waiting for {labels or rids}. Visible '+str([(r[1],r[0][:2]) for r in rows][:45]))

def tap(*labels,**kwargs): wait_for(labels,**kwargs,tap=True)
def see(*labels,**kwargs): wait_for(labels,**kwargs)

def confirm_file_import():
    deadline=time.monotonic()+42
    while time.monotonic()<deadline:
        rows=ui()
        point=find(rows,['Replace all'],['ws-replace']) or import_confirmation(rows)
        if point:
            shell('input','tap',*point)
            return
        time.sleep(.4)
    raise RuntimeError('File import confirmation was not found in the workshop or on the screen')

def open_launcher(pkg):
    comp=shell('cmd','package','resolve-activity','--brief','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER',pkg)
    line=next(c.strip() for c in comp.splitlines() if c.strip().startswith(pkg+'/'))
    shell('am','force-stop',pkg)
    response=shell('am','start','-W','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER','-n',line)
    if 'Status: ok' not in response:raise RuntimeError(response)

def navigate(pkg,app,feature,importing,launch=True):
    """Every launch uses the regular launcher and the app's visible buttons."""
    if launch: open_launcher(pkg)
    note(app+': finding '+('workshop import' if importing else feature)+(' after launch' if launch else ' on current screen'))
    end=time.monotonic()+65
    last=''
    reached_tools=not importing and (not launch or app in ('ancestral','optimal'))
    logged=None
    while time.monotonic()<end:
        rows=ui()
        signature=', '.join((r[0][0] or r[0][1] or r[1])[:70] for r in rows if any(r[0]) or r[1])
        if signature!=logged:
            note('Visible '+app+': '+signature[:900]);logged=signature
        if app=='mobile':
            if find(rows,['Review permissions?']):
                later=find(rows,['Later'])
                if later:shell('input','tap',*later);time.sleep(.4);continue
            special=find(rows,['Allow access to manage all files','Allow managing all files'],owner='com.android.settings')
            own=find(rows,['YHWH Mobile','YHWH'],owner='com.android.settings')
            if own and special:
                # The file-manager predecessor already requested this on the same QA emulator.
                # Verify the real system app-op before using Back to return to its normal launcher.
                if 'allow' not in shell('cmd','appops','get',pkg,'MANAGE_EXTERNAL_STORAGE').casefold():
                    shell('input','tap',*special);time.sleep(.4)
                shell('input','keyevent','4');time.sleep(.4);continue
        if importing:
            point=find(rows,['Import'],['ws-import'])
            if point: shell('input','tap',*point);return
        else:
            point=find(rows,[feature])
            if point: shell('input','tap',*point);return
            if find(rows,['Agent workshop'],['ws-dialog','ws-ask','ws-send']):
                p=find(rows,['Done'],['ws-done'])
                if p: shell('input','tap',*p);reached_tools=True;time.sleep(.5);continue
        if find(rows,['Agent workshop'],['ws-dialog','ws-ask','ws-send','ws-export']):
            shell('input','swipe','400','1450','400','360','250')
            continue
        if app=='board' and find(rows,['Import keyboard settings']):
            skip=find(rows,['Skip for now'])
            if skip:
                shell('input','tap',*skip);time.sleep(.4);continue
        # Health/Weather can present first-run permissions independent of the feature.
        p=find(rows,["Don’t allow","Don't allow"],['permission_deny_button'],'permissioncontroller')
        if p: shell('input','tap',*p);time.sleep(.4);continue
        p=agent_action(rows)
        if p and not reached_tools:
            shell('input','tap',*p);time.sleep(.6);continue
        state=str([(r[0],r[1]) for r in rows])
        if state==last: shell('input','swipe','430','1450','430','380','280')
        last=state
        time.sleep(.25)
    raise RuntimeError(f'{app}: cannot reach {"Import" if importing else feature}: {last[-2300:]}')

def check(app,apk,pkg,title,temp,surfaces,services):
    name='Field instrument '+uuid.uuid4().hex[:7]
    # Generate the document and its unique ID after build. None of its code ships in the APK.
    filename='field-'+app+'.json'
    path=temp/filename
    source=HTML.replace('Field instrument',name)
    with ZipFile(apk) as z:
        assert all(b'Host reports sensor and query' not in z.read(n) for n in z.namelist() if n.endswith(('.js','.txt','.bundle','.dex')))
    bundle={'format':'agent-snippets','version':1,'app':title,'items':[{'id':uuid.uuid4().hex,'enabled':True,'states':{},
        'tool':{'title':name,'place':'home','blocks':[{'type':'page','key':'instrument','label':'Launch '+name,'html':source}]}}]}
    surface_label='Registered interface '+name
    visible_label='Studio '+bundle['items'][0]['id'][:6]
    surface=None
    if surfaces and app in ('ancestral','optimal'):
        surface={'kind':'dom','selector':'#brand','set':{'description':surface_label}}
    elif surfaces and app=='weather':
        surface={'kind':'native','selector':{'activity':'WeatherActivity','type':'Button','text':'Connect agent\nPersonalize your forecast'},'set':{'description':surface_label}}
    if surface:
        bundle['items'][0]['tool']['surface']=[surface]
        if app in ('ancestral','optimal'):
            selector='.hero-copy p' if app=='ancestral' else '#modes button[data-mode="art"]'
            bundle['items'][0]['tool']['surface'].append({'kind':'dom','selector':selector,'set':{'text':visible_label}})
    path.write_text(json.dumps(bundle))
    basename=shell('pm','path',pkg)
    route=next((p[len('package:'):] for p in basename.splitlines() if p.endswith('/base.apk')),None)
    if not route: raise RuntimeError(f'{pkg} is not installed')
    installed=temp/(app+'-installed.apk')
    adb('pull',route,str(installed))
    assert digest(installed)==digest(apk),f'{pkg} installed APK differs from final APK'
    installed.unlink()
    # Fixture data and permission resets affect this CI emulator only. Repeated runs start fresh.
    shell('pm','clear-permission-flags',pkg,'android.permission.READ_CONTACTS','user-set','user-fixed')
    if 'android.permission.READ_CONTACTS: granted=true' in shell('dumpsys','package',pkg):
        shell('pm','revoke',pkg,'android.permission.READ_CONTACTS')
    shell('pm','clear-permission-flags',pkg,'android.permission.READ_CONTACTS','user-set','user-fixed')
    remote='/sdcard/Download/'+filename
    adb('push',str(path),remote)
    shell('am','broadcast','-a','android.intent.action.MEDIA_SCANNER_SCAN_FILE','-d','file://'+remote)
    navigate(pkg,app,'Launch '+name,True)
    try:tap(filename,seconds=6)
    except RuntimeError:
        tap('Show roots','Open navigation drawer','Show navigation drawer',rids=['drawer_handle'])
        tap('Downloads')
        tap(filename)
    confirm_file_import()
    see('Snippet set replaced.',seconds=35)
    note(app+': installed bundle acknowledged by the workshop')
    # Close the workshop, then test the installed button while still in the same process.
    shell('input','keyevent','4')
    time.sleep(.5)
    navigate(pkg,app,'Launch '+name,False,launch=False)
    see('Host reports sensor and query')
    see('Saved checks 0')
    assert 'FeaturePageActivity' in shell('dumpsys','activity','activities')
    tap('Read address book')
    tap('Don’t allow',"Don't allow",rids=['permission_deny_button'],owner='permissioncontroller')
    see('Query error denied')
    tap('Read address book')
    tap('Allow',rids=['permission_allow_button','permission_allow_foreground_only_button'],owner='permissioncontroller')
    see('Provider answered')
    service_value=None
    if services:
        tap('Check battery service')
        end=time.monotonic()+32
        while time.monotonic()<end:
            rows=ui()
            if find(rows,['Android battery charging true']):service_value=True;break
            if find(rows,['Android battery charging false']):service_value=False;break
            error=next((v for names,*_ in rows for v in names if v.startswith('Service failed')),None)
            if error:raise AssertionError(error)
            # Authorized only if the capability provider explicitly asks for this app request.
            if find(rows,['Allow this feature?']) and find(rows,['Continue'],['button1']):
                shell('input','tap',*find(rows,['Continue'],['button1']))
        assert service_value is not None,'Battery service did not report its real state'
    tap('Measure movement');tap('Continue',rids=['button1'])
    see('Movement measured')
    see('Saved checks 1')
    navigate(pkg,app,'Launch '+name,False)
    see('Host reports sensor and query')
    see('Saved checks 1')
    if surface:
        open_launcher(pkg)
        see(surface_label,seconds=45)
        if app in ('ancestral','optimal'):
            see(visible_label,seconds=30)
    return {'batteryCharging':service_value,'surfaceChange':surface['kind'] if surface else None,'sha256':digest(apk),'featureId':bundle['items'][0]['id'],'publicImport':True,'featureActivity':True,
            'contactsPermissionDenied':True,'contactsPermissionGranted':True,'queriedContactsProvider':True,
            'accelerometerRead':True,'coldRestartPersisted':True,'modelRequests':0}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('apk_dir',type=Path)
    parser.add_argument('--apps',nargs='+',choices=FILES,default=list(FILES))
    parser.add_argument('--services',action='store_true',help='Also discover and invoke the real published battery service method')
    parser.add_argument('--surfaces',action='store_true',help='Also assert native/DOM UI changes on supported main screens')
    parser.add_argument('--receipt',type=Path,required=True)
    args=parser.parse_args()
    if shell('getprop','ro.kernel.qemu')!='1' and shell('getprop','ro.boot.qemu')!='1':
        raise RuntimeError('Requires a disposable Android emulator')
    bt=Path(os.environ['ANDROID_HOME'])/'build-tools'/'35.0.0'/'aapt2'
    rows={}
    shell('wm','size','900x2000');shell('wm','density','160')
    try:
        with tempfile.TemporaryDirectory(prefix='general-app-e2e-') as tmp:
            for app in args.apps:
                file,title=FILES[app]
                apk=args.apk_dir/file
                pkg=re.search(r"package: name='([^']+)'",run(str(bt),'dump','badging',str(apk))).group(1)
                try:
                    rows[app]=check(app,apk,pkg,title,Path(tmp),args.surfaces,args.services)
                except Exception:
                    diagnostics(pkg,args.receipt.parent/('feature-gate-diagnostics-'+app))
                    raise
                print(app+': Android import, permission denial and grant, provider, accelerometer, saved state and cold restart passed.',flush=True)
                args.receipt.write_text(json.dumps(rows,indent=2)+'\n')
    finally:
        shell('wm','size','reset');shell('wm','density','reset')

if __name__=='__main__':main()
