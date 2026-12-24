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
        if label == 'Save':
            shell('input','swipe','540','2000','540','1050','420')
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


def fill_field(label, placeholder, value):
    end = time.monotonic() + 30
    while time.monotonic() < end:
        nodes = ui()
        for i, node in enumerate(nodes):
            if node.get('class') != 'android.widget.EditText':
                continue
            annotations = ' '.join([node.get('text',''),node.get('content-desc',''),node.get('hint','')]).casefold()
            previous = nodes[i-1] if i else node
            previous_label = (previous.get('text','') or previous.get('content-desc','')).strip().casefold()
            if label.casefold() not in annotations and placeholder.casefold() not in annotations and previous_label != label.casefold():
                continue
            tap(node)
            shell('input','text',value.replace(' ', '%s'))
            if 'mInputShown=true' in shell('dumpsys','input_method'):
                shell('input','keyevent','KEYCODE_BACK')
            return
        if label == 'Phone number':
            shell('input','swipe','540','2000','540','1050','420')
        time.sleep(.4)
    labels = [n.get('text') or n.get('content-desc') for n in nodes]
    raise RuntimeError(f'Old app did not expose its {label} field in the family form: {labels!r}')


def add_relative():
    find('Welcome home, friend.')
    find('Family', tap_it=True)
    find('+ Add family', tap_it=True)
    fill_field('Name', 'Aunt Caroline', PERSON)
    fill_field('Phone number', '+1', PHONE)
    find('Save', tap_it=True)
    find(PERSON)
    xml = shell('cat', '/data/user/0/' + APP + '/shared_prefs/homestead.xml')
    prefs = ET.fromstring(xml)
    state = json.loads(prefs.find("string[@name='state']").text)
    matching = [item for item in state['members'] if item['name'] == PERSON]
    if len(matching) != 1 or re.sub(r'\D', '', matching[0]['phone']) != re.sub(r'\D', '', PHONE):
        raise RuntimeError('The predecessor did not write the complete test member to its family preferences')
    print('Confirmed the member and phone number in the old application’s stored family document.', flush=True)


def main():
    if not adb('get-serialno').startswith('emulator-') or not any(
        shell('getprop', prop) == '1' for prop in ['ro.kernel.qemu','ro.boot.qemu']
    ):
        raise RuntimeError('Upgrade test requires a disposable Android emulator')
    adb('root')
    adb('wait-for-device')
    shell('wm', 'size', '1080x2500')
    shell('wm', 'density', '200')
    new = TEMP / 'ancestral-live.apk'
    archived = TEMP / 'signed-updates/ancestral.apk'
    old_versions = [archived]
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
    launch()
    add_relative()
    print('Original signed app created the family member through its family form.', flush=True)
    if 'Success' not in adb('install', '-r', new):
        raise RuntimeError('Android rejected the in-place update')
    after = info()
    if before[:2] != after[:2] or after[2] != CANDIDATE['version_code'] or before[2] >= after[2]:
        raise RuntimeError('Unexpected upgrade identity or version')
    launch()
    find('Welcome home, friend.')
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
