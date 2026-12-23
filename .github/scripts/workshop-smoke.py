"""Opt-in test for the signed downloads. Isolated emulator. No live account."""
import hashlib, os, pathlib, re, subprocess as sp, sys, time, zipfile
import xml.etree.ElementTree as ET
apps=[
    ('ancestral','org.rootenterprise.ancestral/.MainActivity','Task board','Overdue','Ancestral',
        'c17023a208846ddfbb139a999a511f49ec0118f6c9693efd825f55704f359c6e','e48dd44809dbb89185f923e283a41052b1b0f845094620c1c003a215538ba511'),
    ('optimal','com.thedynamiclinker.optimal/.MainActivity','Sample budget','Price per m²','Optimal',
        'b474f6fc2e8c41bad4c535bd3384d894a5792a80bb27df39928a7f199e67ad95','c996ea1145eca5e907f031ac751b6d77ef44c9d04476cfcfe2ff9e94009743d1'),
]
apps=[entry for entry in apps if entry[0]==os.environ['TEST_APP']]
assert len(apps)==1
if sys.argv[1]=='download':
    tool=os.environ['ANDROID_HOME']+'/build-tools/35.0.0/apksigner'
    for app,activity,title,proof,name,sha,signer in apps:
        path=pathlib.Path(app+'.apk')
        sp.check_call(['curl','-fsS','--retry','3','--max-time','90','https://thedynamiclinker.com/yhwh/android/'+path.name,'-o',str(path)])
        assert hashlib.sha256(path.read_bytes()).hexdigest()==sha
        assert signer in sp.check_output([tool,'verify','--print-certs',str(path)]).decode()
        with zipfile.ZipFile(path) as z:
            key=next(k for k in z.namelist() if k.endswith('/workshop.js'))
            assert hashlib.sha256(z.read(key)).hexdigest()==('ed8ac7a2e8c6ee6da8bc0270b8fe5ac7b89d21754d279912306412cb61254678' if app=='ancestral' else 'cc15bc40728abac413bb8f3403746081855360109080000efb2c55212de20365')
            assert not any(b'SignInFixture' in z.read(f) for f in z.namelist() if f.endswith('.dex'))
        print(name,'signed release and workshop confirmed')
    sys.exit(0)

assert sys.argv[1]=='device'
def adb(*args):
    return sp.check_output(['adb','-e',*args],timeout=25,stderr=sp.STDOUT).decode(errors='replace')
assert adb('shell','getprop','ro.kernel.qemu').strip()=='1' or adb('shell','getprop','ro.boot.qemu').strip()=='1'
w,h=map(int,re.findall(r'(\d+)x(\d+)',adb('shell','wm','size'))[-1])
def look(label,hit=False,swipe=False):
    for trial in range(12):
        time.sleep(.8)
        try:
            adb('shell','uiautomator','dump','/data/local/tmp/check.xml')
            xml=ET.fromstring(adb('exec-out','cat','/data/local/tmp/check.xml'))
        except (sp.SubprocessError,ET.ParseError):continue
        rows=[]
        for node in xml.iter('node'):
            if node.get('package')!=pkg:continue
            line=' '.join((node.get('text','')+' '+node.get('content-desc','')).split()).lower()
            x,y,r,b=map(int,re.findall(r'-?\d+',node.get('bounds')))
            if line and x<r and y<b and b>0 and y<h:rows.append((line,node.get('class',''),x,y,r,b))
        matches=[s for s in rows if label.lower() in s[0]]
        if not matches and label=='Connect agent': matches=[s for s in rows if s[0] in ('agent','connectagent')]
        matches.sort(key=lambda s:(not s[1].endswith('Button'),len(s[0])))
        if matches:
            line,_,x,y,r,b=matches[0]
            print('Bounds',label,x,y,r,b,h,flush=True)
            if swipe and hit and label!='Connect agent' and trial<9 and ((y+b)/2>h*.79 or (y+b)/2<h*.19):
                end=.37 if (y+b)/2>h*.79 else .81
                adb('shell','input','swipe',str(w//2),str(h*59//100),str(w//2),str(int(h*end)),'580')
                time.sleep(.45)
                continue
            if hit:adb('shell','input','tap',str((x+r)//2),str((y+b)//2))
            print('Tapped' if hit else 'Found',label,flush=True)
            return
        if label=='Agent workshop' and trial in (1,4,7) and any(r[0] in ('connect agent','agent','connectagent') for r in rows):
            print('Waiting for WebView input',flush=True)
            look('Connect agent',True)
        if trial in (0,1,3,6):
            print('Looking for',label,[r[0][:30] for r in rows][:22],flush=True)
        if trial==2 and label in ('to family','Apply to project','Add to Ancestral','Add to Optimal'):
            button={'to family':'Add someone','Apply to project':'Pine scarf','Add to Ancestral':'Orchard','Add to Optimal':'My studio controls'}[label]
            if any(button.lower() in r[0] for r in rows):
                look(button,True,True)
                continue
        if swipe and trial>=1:adb('shell','input','swipe',str(w//2),str(h*76//100),str(w//2),str(h*52//100),'610')
    print('Bundled controls seen on clean emulator:',[s[0][:40] for s in rows][:35],flush=True)
    raise AssertionError(label)
# Ensure examples are fully within the WebView for accessibility taps.
adb('shell','wm','density','285')
time.sleep(2)
for app,activity,title,proof,name,_,_ in apps:
    pkg=activity.split('/')[0]
    print('Testing',name,flush=True)
    adb('install',app+'.apk')
    def start():
        adb('shell','am','force-stop',pkg)
        adb('shell','am','start','-W','-n',activity)
        time.sleep(3.0)
    def open_editor():
        look('Connect agent',True,True)
        look('Agent workshop')
    start()
    # Let the emulator finish WebView setup and verify a first tap before testing.
    time.sleep(3)
    open_editor()
    look('Done', True)
    if app=='ancestral':
        open_editor()
        look('Add someone',True,True)
        look('to family',True,True)
        look('All family')
        start()
        look('1 family')
        open_editor()
        look('Undo last family edit',True,True)
        start()
        look('0 family')
        print('Built-in example updated actual household count and undo survived restart',flush=True)
    start()
    open_editor()
    look('Continue with ChatGPT')
    if app=='ancestral':
        look('Orchard',True,True)
        check='Orchard'
    else:
        look('Pine scarf',True,True)
        look('Apply to project',True,True)
        look('Scarf',swipe=True)
        look('35 × 180',swipe=True)
        open_editor()
        look('My studio controls',True,True)
        check='Sketch'
    look('Add to '+name,True,True)
    look(check)
    start()
    look(check)
    print(name,'built-in workshop example survived Android restart',flush=True)




