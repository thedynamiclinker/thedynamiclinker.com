"""Read-only release check on an isolated emulator. No sign-in or real records."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import struct
import subprocess as sp
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile

APP = os.environ['TEST_APP']
PKG, VERSION, CODE, SIGNER, EDIT = {
    'ancestral': ('org.rootenterprise.ancestral', '0.12.0', '16',
                  'e48dd44809dbb89185f923e283a41052b1b0f845094620c1c003a215538ba511', 'Edit JSON'),
    'optimal': ('com.thedynamiclinker.optimal', '1.8.0', '20',
                'c996ea1145eca5e907f031ac751b6d77ef44c9d04476cfcfe2ff9e94009743d1', 'Edit snippet JSON'),
}[APP]
SHA = os.environ[APP.upper() + '_SHA256'].lower()
APK = Path(APP + '.apk')
URL = 'https://thedynamiclinker.com/yhwh/android/' + APK.name
SCREEN = '/data/local/tmp/agent-tools.xml'
SUSIE = {'changes':[{'op':'addPerson','name':'Susie','birthday':'1950-11-19','appearance':{'visualAge':75}}]}
YOUNGER = {'changes':[{'op':'updateAppearance','person':'Susie','ageDelta':-5}]}
# The result strings never appear in this definition. Matching them requires
# actual execution, a button event, and restoration after process restart.
TOOL = {'title':'Gauge','place':'home','blocks':[
    {'type':'plugin','key':'counter','init':{'n':4},
     'code':"if(event.id==='step')state.n+=7;return['Reading'+state.n,{type:'button',id:'step',label:'Advance'}]"}
]}


def check(ok, message):
    if not ok:
        raise AssertionError(message)


def verify(path):
    check(re.fullmatch('[0-9a-f]{64}', SHA), 'Missing expected digest')
    check(hashlib.sha256(path.read_bytes()).hexdigest() == SHA, 'Wrong APK digest')
    tools = Path(os.environ['ANDROID_HOME']) / 'build-tools' / '35.0.0'
    report = sp.check_output([tools / 'apksigner', 'verify', '--print-certs', path], text=True)
    certs = re.findall(r'^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})$', report, re.M)
    check(certs == [SIGNER], 'Unexpected release certificate')
    info = sp.check_output([tools / 'aapt2', 'dump', 'badging', path], text=True)
    match = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", info, re.M)
    check(match and match.groups() == (PKG, CODE, VERSION), 'Incorrect Android package or version')
    check("launchable-activity: name='" + PKG + ".MainActivity'" in info, 'Unexpected launcher')
    with zipfile.ZipFile(path) as z:
        workshop = z.read('assets/workshop.js')
        check(all(marker in workshop for marker in (b'ws-json', b'Preview JSON', b'Plugins.bind', b'new Worker(')),
              'Missing editable plugin tools')
        if APP == 'ancestral':
            check(b'updateAppearance' in z.read('assets/family-changes.js')
                  and b'visualAge' in z.read('assets/avatar.js') and b'heartStart' in z.read('assets/app.js'),
                  'Missing character and discovery changes')
    print('PASS signed release', PKG, VERSION, CODE, SHA, flush=True)


def adb(*args):
    return sp.check_output(['adb','-e',*args], text=True, errors='replace', timeout=35).strip()


def snapshot():
    for _ in range(5):
        time.sleep(.45)
        try:
            if 'dumped' not in adb('shell', 'uiautomator', 'dump', SCREEN).lower():
                continue
            doc = ET.fromstring(adb('exec-out','cat',SCREEN))
            return [n for n in doc.iter('node') if n.get('package') == PKG]
        except (sp.SubprocessError, ET.ParseError):
            continue
    raise AssertionError('Could not read the Android accessibility tree')


def label(row):
    return ' '.join((row.get('text') or row.get('content-desc') or '').lower().split())


def bounds(row):
    x,y,r,b = map(int,re.findall(r'-?\d+',row.get('bounds')))
    return max(0,x), max(0,y), min(width,r), min(height,b)


def tap(node):
    x,y,r,b = bounds(node)
    adb('shell','input','tap',str((x+r)//2),str((y+b)//2))


def scroll(up=False):
    a,b = (47,74) if up else (74,47)
    adb('shell','input','swipe',str(width//2),str(height*a//100),str(width//2),str(height*b//100),'500')


def target(rows, name, contains=False):
    hits=[]
    for row in rows:
        if row.get('enabled') == 'false' or row.get('class','').endswith('EditText'):
            continue
        value=label(row)
        match = name.lower() in value if contains else value == name.lower()
        if not match and not (name==EDIT and value.startswith(name.lower())):
            continue
        x,y,r,b = bounds(row)
        if x<r and y<b:
            hits.append(row)
    return min(hits,key=lambda n:(n.get('clickable')!='true',not n.get('class','').endswith('Button')),default=None)


def find(name, hit=True, contains=False):
    print('Tap' if hit else 'Expect',name,flush=True)
    for attempt in range(16):
        rows=snapshot()
        node=target(rows,name,contains)
        if node is not None:
            if hit:
                x,y,r,b=bounds(node)
                if name!='Connect agent' and attempt<10 and (y+b)/2 > height*.91:
                    scroll()
                    continue
                tap(node)
            return node
        if rows and name!='Connect agent' and attempt>=1:
            scroll(up=attempt in (5,6,7,8,9,10))
    raise AssertionError('Missing '+name)


def json_input(rows):
    editors=[n for n in rows if n.get('class','').endswith('EditText')]
    for field in editors:
        if field.get('resource-id','').endswith('ws-json') or any(
                'snippet json' in field.get(k,'').lower() for k in ('text','content-desc','hint')):
            return field
    top, bottom = target(rows, EDIT), target(rows, 'Preview JSON')
    if top is not None and bottom is not None:
        fields=[n for n in editors if bounds(top)[3]<=bounds(n)[1]<bounds(bottom)[1]]
        if len(fields)==1:
            return fields[0]
    return None


def enter(payload):
    find('Connect agent')
    find(EDIT)
    for attempt in range(14):
        field=json_input(snapshot())
        if field is not None:
            x,y,r,b=bounds(field)
            if r>x and b-y>=35 and height*.15<(y+b)/2<height*.86:
                tap(field)
                focus=[n for n in snapshot() if n.get('class','').endswith('EditText') and n.get('focused')=='true']
                if len(focus)==1 and not focus[0].get('resource-id','').endswith('ws-ask'):
                    break
            scroll(up=y<height*.15)
        else:
            scroll(up=attempt in (6,7,8,9))
    else:
        raise AssertionError('Could not focus the JSON editor')
    raw=json.dumps(payload,separators=(',',':'),ensure_ascii=True)
    check(raw.isascii() and not re.search(r'[%\s]',raw), 'Unsafe fixture text')
    adb('shell','input text '+shlex.quote(raw))
    time.sleep(.5)
    ime=adb('shell','dumpsys','input_method')
    if 'mInputShown=true' in ime or 'mIsInputViewShown=true' in ime:
        adb('shell','input','keyevent','KEYCODE_BACK')
    find('Preview JSON')


def start():
    adb('shell','am','force-stop',PKG)
    status=adb('shell','am','start','-W','-a','android.intent.action.MAIN',
               '-c','android.intent.category.LAUNCHER','-n',PKG+'/.MainActivity')
    check('Status: ok' in status,'Launch failed')
    find('Connect agent',False)


def portrait():
    # The full sprite sits to the left of the profile heading. Compare only
    # that crop in memory, never the status bar, title, toast or a screenshot file.
    find('1950',False,True)
    rows=snapshot()
    seen=' '.join(label(n) for n in rows)
    check(any(t in seen for t in ('0/8', '0 of 8 hearts', 'start at zero.')), 'Expected zero hearts on Susie')
    print('PASS Susie birthday and zero hearts',flush=True)
    heading=find('Susie',False)
    x,y,_,_=bounds(heading)
    raw=sp.check_output(['adb','-e','exec-out','screencap'],timeout=20)
    w,h,fmt=struct.unpack_from('<III',raw)
    check((w,h)==(width,height) and fmt in (1,2),'Unexpected screenshot format')
    start=len(raw)-4*w*h
    check(start in (12,16),'Unexpected raw screen buffer')
    density=285/160
    left=max(0,x-round(88*density))
    right=x-round(13*density)
    check(right-left>60,'Missing avatar crop')
    return b''.join(raw[start+4*(row*w+left):start+4*(row*w+right)]
                    for row in range(y+5,y+round(98*density)))


def family():
    enter(SUSIE)
    find('Add Susie to Family')
    before=portrait()
    enter(YOUNGER)
    find('visual age',False,True)
    find('Apply change')
    after=portrait()
    check(len(before)==len(after) and before!=after,'Visual age did not change the actual character')
    start()
    find('Susie')
    check(portrait()==after,'Character or birthday changed on restart')
    find('Connect agent')
    find('Undo last family edit')
    find('Susie')
    check(portrait()==before,'Undo did not restore the original character')
    print('PASS reviewed Susie update, same birthday, changed avatar pixels, restart and undo',flush=True)
    start()


def device():
    global width,height
    check(any(adb('shell','getprop',key)=='1' for key in ('ro.kernel.qemu','ro.boot.qemu')),
          'Use an SDK emulator only')
    check('package:'+PKG not in adb('shell','pm','list','packages',PKG),'Use a fresh emulator')
    width,height=map(int,re.findall(r'(\d+)x(\d+)',adb('shell','wm','size'))[-1])
    adb('shell','input','keyevent','KEYCODE_WAKEUP')
    adb('shell','wm','dismiss-keyguard')
    adb('shell','wm','density','285')
    check('Success' in adb('install',str(APK)),'Install failed')
    start()
    if APP=='ancestral':
        family()
    enter(TOOL)
    find('Reading4',False)
    find('Add to '+APP.capitalize())
    find('Advance')
    find('Reading11',False)
    start()
    find('Reading11',False)
    print('PASS plugin preview, installation, button computation and persisted state after restart',flush=True)


if __name__=='__main__':
    if sys.argv[1:]==['download']:
        with tempfile.TemporaryDirectory(dir='.') as tmp:
            path=Path(tmp)/APK
            sp.check_call(['curl','-fsS','--retry','3','--max-time','90',URL,'-o',str(path)])
            verify(path)
            path.replace(APK)
    elif sys.argv[1:]==['device']:
        verify(APK)
        device()
    else:
        raise SystemExit('Use download or device')
