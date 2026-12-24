"""Compare feature-host permission declarations with the actual merged production APK."""
import argparse
from pathlib import Path
import re
import subprocess
import xml.etree.ElementTree as ET
KEY='{http://schemas.android.com/apk/res/android}'
def permissions(xmltree):
    result={}; current=None
    for line in xmltree.splitlines():
        if 'E: ' in line:current={} if re.search(r'E: uses-permission(?:-sdk-23)? \(',line) else None
        elif current is not None and (m:=re.search(r':name\(0x[\da-f]+\)="([^"]+)"',line)):
            current['name']=m[1];result[m[1]]=current
        elif current is not None and (m:=re.search(r':maxSdkVersion\(0x[\da-f]+\)=(0x[\da-f]+|\d+)',line)):
            current['maximum']=int(m[1],0)
    return result
def require(source,actual):
    missing=[];reduced=[]
    for node in ET.parse(source).getroot().findall('uses-permission'):
        name=node.get(KEY+'name');limit=node.get(KEY+'maxSdkVersion')
        found=actual.get(name)
        if not found:missing.append(name);continue
        if 'maximum' in found and (not limit or found['maximum']<int(limit)):
            reduced.append((name,limit,found['maximum']))
    if missing or reduced:raise RuntimeError(f'Missing permissions: {missing}; narrowed maxSdkVersion: {reduced}')
    return len(ET.parse(source).getroot().findall('uses-permission'))
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('manifest',type=Path);p.add_argument('apk',type=Path);p.add_argument('--aapt2',required=True)
    args=p.parse_args()
    xml=subprocess.check_output([args.aapt2,'dump','xmltree','--file','AndroidManifest.xml',str(args.apk)],text=True)
    n=require(args.manifest,permissions(xml))
    print(f'{n} source permission declarations present with requested Android API coverage in {args.apk.name}.')
