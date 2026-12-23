"""Opt-in test for the signed downloads. Isolated emulator. No live account."""
import hashlib, os, pathlib, re, subprocess as sp, sys, time, zipfile
import xml.etree.ElementTree as ET
apps=[
    ('ancestral','org.rootenterprise.ancestral/.MainActivity','Task board','Overdue','Ancestral',
        '332d27738660a7a373f8d7fbf1945888ad2b2da62dcf4cdf49446a5a707f97ef','e48dd44809dbb89185f923e283a41052b1b0f845094620c1c003a215538ba511'),
    ('optimal','com.thedynamiclinker.optimal/.MainActivity','Sample budget','Price per m²','Optimal',
        '8f3d361987615d0d31c393557470db52635c973d49e35c0069ba96dc4368d47b','c996ea1145eca5e907f031ac751b6d77ef44c9d04476cfcfe2ff9e94009743d1'),
    ('weboard','org.weboard.ime.preview/org.weboard.ime.SettingsActivity','Math keys','extra row','We Board',
        '2e13276670c1823c1f58c0d9fc1cc4af26547d19ea528158acb0c123000535bf','1b23f541f412bfd212633af47385eb7f93ec261ccefab2827cfa267b0efc4190')
]
if os.getenv('ONLY_APP'):
    apps=[a for a in apps if a[0]==os.environ['ONLY_APP']]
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
            assert hashlib.sha256(z.read(key)).hexdigest()==('943e93a58648c3c37bc866a540de14d74cfb69487b901bcbf1ff6fd90ccfc15f' if app=='ancestral' else 'ed97420b8b3dfaeae595c260d4cfcea399b632faeb38e1f35db2f463d8c7f7db')
            assert not any(b'SignInFixture' in z.read(f) for f in z.namelist() if f.endswith('.dex'))
        print(name,'signed release and workshop confirmed')
    sys.exit(0)

assert sys.argv[1]=='device'
def adb(*args):
    return sp.check_output(['adb','-e',*args],timeout=25,stderr=sp.STDOUT).decode(errors='replace')
assert adb('shell','getprop','ro.kernel.qemu').strip()=='1' or adb('shell','getprop','ro.boot.qemu').strip()=='1'
w,h=map(int,re.findall(r'(\d+)x(\d+)',adb('shell','wm','size'))[-1])
def look(label,hit=False,swipe=False):
    for trial in range(8):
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
        matches.sort(key=lambda s:(not s[1].endswith('Button'),len(s[0])))
        if matches:
            line,_,x,y,r,b=matches[0]
            if hit:adb('shell','input','tap',str((x+r)//2),str((y+b)//2))
            print('Tapped' if hit else 'Found',label,flush=True)
            return
        if swipe and trial>=1:adb('shell','input','swipe',str(w//2),str(h*76//100),str(w//2),str(h*44//100),'450')
    print('Bundled controls seen on clean emulator:',[s[0][:40] for s in rows][:35],flush=True)
    raise AssertionError(label)
for app,activity,title,proof,name,_,_ in apps:
    pkg=activity.split('/')[0]
    print('Testing',name,flush=True)
    adb('install',app+'.apk')
    if app=='ancestral':
        sp.check_call([sys.executable,str(pathlib.Path(__file__).with_name('records.py'))])
        continue
    adb('shell','am','start','-W','-n',activity)
    if app=='weboard':look('Skip for now',True)
    look('Connect agent',True,True)
    look('Continue with ChatGPT')
    look(title,True,True)
    look('Add to '+name,True,True)
    look(proof,swipe=True)
    time.sleep(1.5)
    adb('shell','am','force-stop',pkg)
    adb('shell','am','start','-W','-n',activity)
    if app=='weboard':
        look('Connect agent',True,True)
        look('Enable Math keys',swipe=True)
        look('Done',True)
    look(proof,swipe=True)
    print(name,'offline tool survived process restart',flush=True)


