"""Rebuild local instrument packs from the manifest and upstream audio.

Pass a directory containing one checkout per source (vsco, vcsl, fluid).
Requires ffmpeg with libmp3lame, scipy and numpy. No network at runtime.
"""
import base64
import concurrent.futures
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
import numpy as np
from scipy.ndimage import uniform_filter1d

HERE = Path(__file__).resolve().parent
WEB = HERE.parents[2] / 'site/yhwh/ios/tabulate'
RATE = 32000


def read_audio(path):
    cmd = ['ffmpeg','-loglevel','error','-i',str(path),'-ac','2','-ar',str(RATE),'-t','6','-f','f32le','-']
    return np.frombuffer(subprocess.check_output(cmd), '<f4').reshape(-1,2).astype('float64')


def tuning(x, midi):
    # Locate the harmonic series near the indicated concert pitch. Keep
    # the attack's natural slide, correcting only the center of the note.
    freq = 440 * 2**((midi-69)/12)
    x = x[:int(RATE*.32)]
    spectrum = abs(np.fft.rfft(x*np.hanning(len(x)), RATE*4))
    keys = midi + np.arange(-65,66)/100
    hz = freq * 2**((keys-midi)/12)
    harmonics = hz[:,None]*np.arange(1,9)
    bins = np.minimum(len(spectrum)-1,np.round(4*harmonics).astype(int))
    scores = (spectrum[bins]**1.1).sum(axis=1)
    peak = np.argmax(scores)
    return round(float(keys[peak]),2) if 0 < peak < len(keys)-1 else midi


def compress(row, path, cache):
    name, kind, key = row['name'],row['type'],row['key']
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != row['sha256']:
        raise ValueError('Unexpected source '+str(path))
    token = cache / (digest+'-'+kind+'-'+str(key)+'.json')
    if token.exists():
        return json.loads(token.read_text())
    x = read_audio(path)
    env = np.sqrt(np.maximum(0,uniform_filter1d(np.mean(x*x,axis=1),320)))
    if env.max() < 1e-6:
        raise ValueError('Empty audio '+str(path))
    onset = np.nonzero(env >= .045*env.max())[0][0]
    end = np.nonzero(env >= .008*env.max())[0][-1]+int(.05*RATE)
    start = max(0,onset-int(.032*RATE))
    cap = {'short':.64,'sustain':1.58,'pluck':2.05,'drum':1.45}[kind]
    x = x[start:min(end,start+int(cap*RATE))]
    if kind not in ('drum','pluck') and row['source'] != 'fluid':
        body = x[onset-start+int(.025*RATE):].mean(axis=1)
        if len(body) > .08*RATE:
            key = tuning(body,key)
    # Preserve the stereo microphone pair, with the direct sound centered.
    stereo = row['source']=='vsco'
    if stereo:
        x /= np.maximum(1e-6,np.sqrt(np.mean(x*x,axis=0)))
        x = .69*x+.31*x.mean(axis=1,keepdims=True)
    else:
        x = x.mean(axis=1)
    fade = min(len(x)//3, int(.024*RATE))
    x[-fade:] *= np.linspace(1,0,fade).reshape((-1,)+(1,)*(x.ndim-1))
    x *= .87/np.max(abs(x))
    bitrate = '112k' if stereo else '64k'
    cmd = ['ffmpeg','-loglevel','error','-f','f32le','-ar',str(RATE),'-ac',str(2 if stereo else 1),
           '-i','-','-c:a','libmp3lame','-b:a',bitrate,'-map_metadata','-1','-f','mp3','-']
    mp3 = subprocess.check_output(cmd,input=x.astype('<f4').tobytes())
    result = dict(key=key, type=kind, level=row['level'], audio=base64.b64encode(mp3).decode())
    token.write_text(json.dumps(result))
    return result


def build(rows, paths, cache):
    packs = WEB/'samples'
    packs.mkdir(exist_ok=True)
    cache.mkdir(exist_ok=True)
    groups = {}
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        for row, path in zip(rows, paths):
            groups.setdefault(row['name'],[]).append(pool.submit(compress,row,path,cache))
    catalog = {}
    for name in sorted(groups):
        slug = re.sub('[^a-z0-9]+','-',name.lower()).strip('-')
        files = [job.result() for job in groups[name]]
        label = next(row['source'] for row in rows if row['name']==name)
        catalog[name] = dict(file=slug, source=label, drum=files[0]['type']=='drum')
        # WebViews deny fetch(file://). A bundled script works there and
        # remains lazy, unlike embedding every instrument in index.html.
        data = json.dumps(files,separators=(',',':'))
        (packs/(slug+'.js')).write_text('Instruments.register('+json.dumps(name)+','+data+');\n')
    (WEB/'banks.js').write_text('var SampleBanks = '+json.dumps(catalog,indent=2)+';\n')


if __name__ == '__main__':
    root = Path(sys.argv[1])
    manifest = json.loads((HERE/'sources.json').read_text())
    build(manifest,[root/r['source']/r['path'] for r in manifest], root/'.encoded')
