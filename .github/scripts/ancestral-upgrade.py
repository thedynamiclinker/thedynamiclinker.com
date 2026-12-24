"""Check the signed release over its actual predecessor, on a disposable Android emulator."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET

APP = 'org.rootenterprise.ancestral'
PERSON = 'Upgrade Test Family'
PHONE = '+12025550184'
TEMP = Path(os.environ['RUNNER_TEMP'])
CANDIDATE = json.loads(Path('.github/ancestral/candidate.json').read_text())


def adb(*args):
    return subprocess.check_output(['adb', *map(str, args)], text=True, timeout=70).strip()


def shell(*args):
    return adb('shell', shlex.join([str(s) for s in args]))


def launch():
    result = shell('am', 'start', '-W', '-n', APP + '/.MainActivity')
    if 'Status: ok' not in result or 'Error:' in result:
        raise RuntimeError('Cannot launch Ancestral')


def ui():
    try:
        result = adb('exec-out', 'uiautomator', 'dump', '/dev/tty')
        doc = result[result.index('<hierarchy'):result.rindex('</hierarchy>')+12]
        return list(ET.fromstring(doc).iter('node'))
    except (ValueError, ET.ParseError, subprocess.SubprocessError):
        return []


def tap(node):
    x, y, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
    shell('input', 'tap', (x + right)//2, (y + bottom)//2)


def find(label, tap_it=False):
    end = time.monotonic() + 45
    while time.monotonic() < end:
        nodes = ui()
        for node in nodes:
            if node.get('resource-id','').endswith(':id/permission_deny_button'):
                tap(node)
                break
            values = (node.get('text',''), node.get('content-desc',''))
            if any(label.casefold() == value.strip().casefold() or
                   label == PERSON and value.strip().startswith(PERSON) for value in values):
                if tap_it:
                    tap(node)
                return
        time.sleep(.4)
    labels = [n.get('text') or n.get('content-desc') for n in nodes]
    raise RuntimeError(f'Could not find {label!r} in the test UI: {labels!r}')


def info():
    raw = shell('dumpsys', 'package', APP)
    first = re.search(r'\bfirstInstallTime=([^\n]+)', raw)
    uid = re.search(r'\b(?:userId|appId)=(\d+)', raw)
    version = re.search(r'\bversionCode=(\d+)', raw)
    if not first or not uid or not version:
        raise RuntimeError('Android did not report package identity')
    return first[1].strip(), uid[1], int(version[1])


def seed():
    fixture = {'version':1, 'profile':{'name':'Upgrade Tester'}, 'projects':[],
               'members':[{'id':'upgrade-member','name':PERSON,'phone':PHONE,'likes':'Seed catalogues'}]}
    pref = ET.Element('map')
    ET.SubElement(pref, 'string', name='state').text = json.dumps(fixture)
    prefs = TEMP / 'ancestral-upgrade-prefs.xml'
    ET.ElementTree(pref).write(prefs, encoding='utf-8', xml_declaration=True)
    base = '/data/user/0/' + APP
    owner = shell('stat', '-c', '%u:%g', base)
    directory = base + '/shared_prefs'
    shell('mkdir', '-p', directory)
    shell('chown', owner, directory)
    target = directory + '/homestead.xml'
    adb('push', prefs, target)
    shell('chown', owner, target)
    shell('chmod', '600', target)
    shell('restorecon', '-RF', directory)


def main():
    if not adb('get-serialno').startswith('emulator-') or not any(
        shell('getprop', prop) == '1' for prop in ['ro.kernel.qemu','ro.boot.qemu']
    ):
        raise RuntimeError('Upgrade test requires a disposable Android emulator')
    adb('root')
    adb('wait-for-device')
    if shell('id', '-u') != '0':
        raise RuntimeError('AOSP emulator root is required to seed the old synthetic family')
    shell('wm', 'size', '1080x2160')
    shell('wm', 'density', '280')
    new = TEMP / 'ancestral-live.apk'
    live = TEMP / 'ancestral-predecessor.apk'
    archived = TEMP / 'signed-updates/ancestral.apk'
    old_versions = [live]
    if archived.exists() and archived.read_bytes() != live.read_bytes():
        old_versions.append(archived)
    for old in old_versions:
        if old.read_bytes() == new.read_bytes():
            print('This exact signed version is already live.')
            continue
        verify_upgrade(old, new)
        adb('uninstall', APP)


def verify_upgrade(old, new):
    if 'Success' not in adb('install', old):
        raise RuntimeError('Could not install predecessor')
    before = info()
    seed()
    launch()
    find('Welcome home, Upgrade Tester.')
    find('Family', tap_it=True)
    find(PERSON)
    print('Original signed app opened the saved family member.', flush=True)
    if 'Success' not in adb('install', '-r', new):
        raise RuntimeError('Android rejected the in-place update')
    after = info()
    if before[:2] != after[:2] or after[2] != CANDIDATE['version_code'] or before[2] >= after[2]:
        raise RuntimeError('Unexpected upgrade identity or version')
    launch()
    find('Welcome home, Upgrade Tester.')
    find('Messages', tap_it=True)
    find('Set up my number')
    find(PERSON, tap_it=True)
    find('Carrier SMS')
    find('Write a message')
    base = shell('pm', 'path', APP).split('package:', 1)[1].splitlines()[0]
    installed = TEMP / 'ancestral-installed.apk'
    adb('pull', base, installed)
    with installed.open('rb') as data:
        digest = hashlib.file_digest(data, 'sha256').hexdigest()
    if digest != (TEMP / 'ancestral-digest').read_text().strip():
        raise RuntimeError('Installed bytes differ from the published signed package')
    print(f'Android verified in-place upgrade {before[2]} → {after[2]}, unchanged installation identity, '
          f'retained family profile in Messages with both delivery options. Installed SHA256 {digest}.')


if __name__ == '__main__':
    main()
