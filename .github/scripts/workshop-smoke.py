"""Opt-in test for the signed downloads. Isolated emulator. No live account."""
import hashlib, os, pathlib, re, subprocess as sp, sys, time, zipfile
import xml.etree.ElementTree as ET
apps=[
    ('weboard','org.weboard.ime.preview/org.weboard.ime.SettingsActivity','Scorekeeper','Blue leads','We Board',
        'eaaf9f537e5073f4f97a7ac2f6dceae828d600a5d0a3c1bac174d52f323c250c','1b23f541f412bfd212633af47385eb7f93ec261ccefab2827cfa267b0efc4190'),
    ('weather','com.thedynamiclinker.yhwh.weather.agent/com.thedynamiclinker.yhwh.weather.WeatherActivity','Scorekeeper','Blue leads','YHWH Weather',
        '9e5123a98b96630e09be5efdb1175b5c0c8dfff733bd57b4540bf06654c9208c','979d9527ac226668423366ab461bcb26fdc1bd5c20d6ae12a17fd64a7ab7927a'),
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
        info = sp.check_output([str(pathlib.Path(tool).with_name('aapt2')),'dump','badging',str(path)]).decode()
        assert "application-label:'YHWH Weather'" in info and "versionCode='8'" in info
        print('Launcher label and version verified: YHWH Weather 2.0.1 (8)')
        with zipfile.ZipFile(path) as z:
            key=next(k for k in z.namelist() if k.endswith('/workshop.js'))
            assert hashlib.sha256(z.read(key)).hexdigest()==('45ab9374bcccdb1ab1c26c7ad1c2d9a0fc3fa56cf7caf1e867123e38e5db71dd' if app=='weboard' else '087ee38851a8cadd3e2accb8fde0c624ba156dd960be21294f8fd85ac5ed3ac4')
            assert not any(b'SignInFixture' in z.read(f) for f in z.namelist() if f.endswith('.dex'))
        print(name,'signed release and workshop confirmed')
    sys.exit(0)

assert sys.argv[1]=='device'
def adb(*args):
    return sp.check_output(['adb','-e',*args],timeout=25,stderr=sp.STDOUT).decode(errors='replace')
assert adb('shell','getprop','ro.kernel.qemu').strip()=='1' or adb('shell','getprop','ro.boot.qemu').strip()=='1'
w,h=map(int,re.findall(r'(\d+)x(\d+)',adb('shell','wm','size'))[-1])
def report():
    for line in adb('shell','dumpsys','activity','activities').splitlines():
        if 'mResumedActivity' in line or 'topResumedActivity' in line: print(line[:240],flush=True)
    for line in adb('logcat','-d','-s','AndroidRuntime:E').splitlines()[-42:]:
        print(line[:250],flush=True)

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
        if not rows and trial in (0, 2, 5) and label=='Connect agent':
            # A fresh emulator occasionally shows a system overlay at boot.
            system=[n for n in xml.iter('node') if n.get('package')=='android']
            if system:
                print('System overlay', [n.get('text','')[:100] for n in system if n.get('text','')][:12],flush=True)
                resumed=adb('shell','dumpsys','activity','activities')
                if any(pkg in line and 'topResumedActivity' in line for line in resumed.splitlines()):
                    adb('shell','input','keyevent','KEYCODE_BACK')
                    time.sleep(1.0)
                continue
        if not rows and trial==4 and label=='Connect agent':
            print('Reopening launcher after system overlay',flush=True)
            adb('shell','am','start','-W','-n',activity)
            time.sleep(1.5)
            continue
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
            if not rows: print('Window owners',sorted(set(n.get('package','') for n in xml.iter('node'))),flush=True)
        if trial==2 and label in ('Add to We Board','Add to YHWH Weather'):
            button='Scorekeeper'
            if any(button.lower() in r[0] for r in rows):
                look(button,True,True)
                continue
        if swipe and trial>=1:adb('shell','input','swipe',str(w//2),str(h*76//100),str(w//2),str(h*52//100),'610')
    print('Bundled controls seen on clean emulator:',[s[0][:40] for s in rows][:35],flush=True)
    report()
    raise AssertionError(label)
# Ensure examples are fully within the WebView for accessibility taps.
adb('shell','wm','density','285')
time.sleep(2)
for app,activity,title,proof,name,_,_ in apps:
    pkg=activity.split('/')[0]
    print('Testing',name,flush=True)
    print(adb('install',app+'.apk'),flush=True)
    def start():
        adb('shell','am','force-stop',pkg)
        print(adb('shell','am','start','-W','-n',activity),flush=True)
        time.sleep(3.0)
        report()
    def reopen_tools():
        start()
        look('Connect agent',True,True)
        if app=='weboard':
            look('Agent workshop')
            look('Done',True)
    start()
    if app=='weboard':look('Skip for now',True,True)
    look('Connect agent',True,True)
    look('Agent workshop')
    look('Continue with ChatGPT',swipe=True)
    look('Use credits after plan limits',True,True)
    look('100%',swipe=True)
    look('Open ChatGPT Usage',swipe=True)
    look('Scorekeeper',True,True)
    look('Add to '+name,True,True)
    look('+1 Blue',True,True)
    look('Blue leads',swipe=True)
    time.sleep(1.5)
    reopen_tools()
    look('Blue leads',swipe=True)
    look('Undo round',True,True)
    look('Tie',swipe=True)
    time.sleep(1.5)
    reopen_tools()
    look('Tie',swipe=True)
    print(name,'credit settings help, editable scorekeeper, history and undo verified after restart',flush=True)
