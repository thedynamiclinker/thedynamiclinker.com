"""Inspect the Android WebView bridge ABI in release DEX, including an R8-renamed implementation."""
from pathlib import Path
import os
import re
import shutil
import subprocess
import tempfile

ABI = {'describe':'()Ljava/lang/String;', 'request':'(Ljava/lang/String;Ljava/lang/String;)V',
       'setSurfaceRules':'(Ljava/lang/String;)Z', 'surfaceCatalog':'()Ljava/lang/String;'}
CLASS = re.compile(rb'^Class #(\d+)')
HEADER = re.compile(rb'^\S[^\n]*\|\[[\da-f]+\] ([^\n]+)',re.M)
INSN = re.compile(rb'\|[0-9a-f]+: (.*)')


def class_groups(stream):
    number=None
    group=[]
    for line in stream:
        if line.startswith(b'Class #'):
            index=CLASS.match(line).group(1)
            if index!=number:
                if group:yield b''.join(group)
                group=[]
                number=index
        group.append(line)
    if group:yield b''.join(group)


def exports(unit):
    if not all(name.encode() in unit for name in ABI):return None
    klass=re.search(rb"Class descriptor\s+: '([^']+)'",unit)
    if not klass:return None
    annotations=re.findall(rb"^Annotations on method #\d+ '([^']+)'\n((?:  [^\n]*\n)+)",unit,re.M)
    exposed={k.decode() for k,v in annotations if b'VISIBILITY_RUNTIME Landroid/webkit/JavascriptInterface;' in v}
    for method,signature in ABI.items():
        if method not in exposed:return None
        proto=(rb"name\s+: '"+method.encode()+rb"'\s+type\s+: '"+re.escape(signature.encode())+
               rb"'\s+access\s+: 0x\w+ \([^)]*\bPUBLIC\b")
        if not re.search(proto,unit):return None
    return klass.group(1).decode()


def registrations(unit):
    if b'"NativeCapabilities"' not in unit or b';.addJavascriptInterface:' not in unit:return
    sections=HEADER.split(unit)
    for method,body in zip(sections[1::2],sections[2::2]):
        if b'"NativeCapabilities"' not in body or b';.addJavascriptInterface:' not in body:continue
        registers={}
        for line in body.splitlines():
            match=INSN.search(line)
            if not match:continue
            op=match.group(1)
            new=re.match(rb'new-instance (v\d+), (L[^;]+;)',op)
            field=re.match(rb'[is]get-object (v\d+), .*?:(L[^;]+;)\s',op)
            string=re.match(rb'const-string(?:/jumbo)? (v\d+), "([^"]*)"',op)
            move=re.match(rb'move-object(?:/\w+)? (v\d+), (v\d+)',op)
            if new or field or string:
                register,value=(new or field or string).groups();registers[register]=value
            elif move:
                target,source=move.groups();registers[target]=registers.get(source)
            elif b'Landroid/webkit/WebView;.addJavascriptInterface:(Ljava/lang/Object;Ljava/lang/String;)V' in op:
                args=re.search(rb'\{([^}]+)\}',op).group(1)
                if b'..' in args:
                    ends=[int(i) for i in re.findall(rb'v(\d+)',args)]
                    args=[f'v{i}'.encode() for i in range(ends[0],ends[-1]+1)]
                else:args=args.split(b', ')
                if len(args)==3 and registers.get(args[2])==b'NativeCapabilities':
                    impl=registers.get(args[1])
                    if impl:yield impl.decode(),method.split(b':',1)[0].decode()


def verify(dex):
    exe=shutil.which('dexdump')
    if not exe:
        home=os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or ''
        path=Path(home)/'build-tools'/'35.0.0'/'dexdump'
        if not path.is_file():raise RuntimeError('Android SDK build-tools 35.0.0 dexdump is required')
        exe=str(path)
    implementations=set();bound=set()
    with tempfile.TemporaryDirectory(prefix='signed-bridge-') as tmp:
        for i,blob in enumerate(dex):
            # Each matching dex contains either the interface spelling(s) or its exported registration.
            if b'NativeCapabilities' not in blob and b'setSurfaceRules' not in blob:continue
            path=Path(tmp)/f'classes{i}.dex';path.write_bytes(blob)
            with subprocess.Popen([exe,'-a','-d','-n',str(path)],stdout=subprocess.PIPE) as proc:
                for unit in class_groups(proc.stdout):
                    implementation=exports(unit)
                    if implementation:implementations.add(implementation)
                    bound.update(registrations(unit))
                if proc.wait():raise RuntimeError('Android SDK could not decode the signed release DEX')
    verified=sorted((cls,loc) for cls,loc in bound if cls in implementations)
    if not verified:raise AssertionError(f'Signed DEX WebView registration missing: public annotated implementations {sorted(implementations)}, observed registration {sorted(bound)}')
    cls,location=verified[0]
    return {'implementation':cls, 'registration':location, 'javascriptName':'NativeCapabilities', 'annotatedMethods':ABI}
