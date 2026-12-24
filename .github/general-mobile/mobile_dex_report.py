"""Trace the release DEX through JavaScript registrations without exporting the APK."""
from collections import deque
import os
from pathlib import Path
import re
import subprocess
import tempfile
from zipfile import ZipFile
base=Path(os.environ['RUNNER_TEMP'])
apk=base/'signed-updates/yhwh-mobile.apk'
tool=Path(os.environ['ANDROID_HOME'])/'build-tools/35.0.0/dexdump'
reports=[]
with tempfile.TemporaryDirectory(dir=base) as tmp:
    with ZipFile(apk) as z:
        for name in z.namelist():
            if not re.fullmatch(r'classes\d*\.dex',name):continue
            data=z.read(name)
            if not any(k in data for k in (b'NativeCapabilities',b'yhwh-feature-port',b'Missing Android permission',b'No such published signature.')):continue
            path=Path(tmp)/name;path.write_bytes(data)
            print(name,'exact native DEX strings:',[k.decode() for k in (b'NativeCapabilities',b'yhwh-feature-port',b'Landroid/webkit/JavascriptInterface;',b'No such published signature.',b'Lorg/yhwh/runtime/NativeCapabilities;',b'Lapp/featurehost/FeaturePageActivity;') if k in data],flush=True)
            cls=method='';history=deque(maxlen=8);tracing=0;prior_class=None
            proc=subprocess.Popen([tool,'-d',str(path)],stdout=subprocess.PIPE,text=True,errors='replace')
            for line in proc.stdout:
                line=line.rstrip()
                if 'Class descriptor' in line: cls=line.split(':',1)[1].strip()
                if re.search(r'\bname\s+:',line): method=line.strip()
                if re.search(r'const-string.*"(NativeCapabilities|yhwh-feature-port)"',line):
                    print('REGISTRATION IN',cls,method,flush=True)
                    print('\n'.join(history),flush=True);tracing=12
                if tracing:
                    print(line[:560],flush=True);tracing-=1
                history.append(line[:560])
            if proc.wait()!=0:raise RuntimeError('dexdump failed')
