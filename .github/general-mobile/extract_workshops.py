"""Extract precisely the tested JS from every signed native APK."""
import hashlib, json, os, sys
from pathlib import Path
from zipfile import ZipFile
root=Path(__file__).resolve().parent
plan=json.loads((root/'sources.json').read_text())
files=json.loads((root/'previous.json').read_text())
dest=Path(sys.argv[1])
dest.mkdir(exist_ok=True)
for app,p in files.items():
    file=Path(os.environ['RUNNER_TEMP'])/'signed-updates'/p['file']
    with ZipFile(file) as z:
        matches=[n for n in z.namelist() if n.endswith(('/workshop.js','/agent_workshop_js.txt'))]
        if len(matches)!=1: raise ValueError(app+' workshop count differs')
        raw=z.read(matches[0])
    if hashlib.sha256(raw).hexdigest()!=plan[app]['workshop_sha256']:
        raise ValueError(app+' signed workshop digest differs')
    (dest/(app+'.js')).write_bytes(raw)
