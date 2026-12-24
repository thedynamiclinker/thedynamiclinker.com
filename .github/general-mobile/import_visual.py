"""Locate a visible import confirmation when Android's WebView accessibility tree is stale."""
import csv
import io
import re
import shutil
import struct
import subprocess
from collections import defaultdict


def _words(png,mode):
    completed=subprocess.run(['tesseract','stdin','stdout','-l','eng','--psm',mode,'tsv'],
                             input=png,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=12,check=True)
    groups=defaultdict(list)
    for word in csv.DictReader(io.StringIO(completed.stdout.decode()),delimiter='\t'):
        if word['level']!='5' or not word['text'] or float(word['conf'])<55: continue
        rect=tuple(int(word[k]) for k in ('left','top','width','height'))
        key=tuple(word[k] for k in ('page_num','block_num','par_num','line_num'))
        groups[key].append((word['text'].strip().casefold(),rect))
    return list(groups.values())


def visible_replace(png):
    """Require the actual two-word label and its on-screen Cancel peer, not fixed coordinates."""
    for mode in ('11','6'):
        lines=_words(png,mode)
        cancel=[r for words in lines for word,r in words if word=='cancel']
        possible=[]
        for words in lines:
            for (first,a),(second,b) in zip(words,words[1:]):
                if first!='replace' or second!='all':continue
                x,y=(a[0]+b[0]+b[2])//2,(a[1]+b[1]+max(a[3],b[3]))//2
                if any(peer[0]>x and abs(peer[1]+peer[3]/2-y)<2*max(a[3],peer[3]) for peer in cancel):
                    possible.append((x,y))
        if len(possible)==1:return possible[0]
    return None


def import_confirmation(rows):
    """Return Android input coordinates, only inside the identified workshop's import screen."""
    labels={n.casefold() for names,*_ in rows for n in names if n}
    if not {'agent workshop','import'}.issubset(labels):return None
    if not shutil.which('tesseract'):
        raise RuntimeError('Install tesseract-ocr in this Android QA runner for visual fallback')
    png=subprocess.check_output(['adb','exec-out','screencap','-p'],timeout=15)
    point=visible_replace(png)
    if not point:return None
    sw,sh=struct.unpack('>II',png[16:24])
    target=subprocess.check_output(['adb','shell','wm','size'],text=True,timeout=10)
    dims=re.findall(r'(?:Physical|Override) size:\s*(\d+)x(\d+)',target)
    if not dims:return None
    width,height=map(int,dims[-1])
    if (sw>sh)!=(width>height):width,height=height,width
    return str(round(point[0]*width/sw)),str(round(point[1]*height/sh))
