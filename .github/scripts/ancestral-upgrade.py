"""Check the signed release over its actual predecessor, on a disposable Android emulator."""
import csv
import hashlib
import io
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
        path = '/data/local/tmp/ancestral-upgrade-ui.xml'
        shell('rm', '-f', path)
        result = adb('shell', 'uiautomator', 'dump', path)
        if 'dumped to' not in result:
            return []
        doc = adb('exec-out', 'cat', path)
        nodes = list(ET.fromstring(doc).iter('node'))
        if any("Quickstep isn't responding" in node.get('text', '') for node in nodes):
            dismiss = next((node for node in nodes if node.get('text', '') == 'Close app'), None)
            if dismiss is not None:
                tap(dismiss)
                launch()
                return []
        return nodes
    except (ValueError, ET.ParseError, subprocess.SubprocessError):
        return []


def tap(node):
    x, y, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
    shell('input', 'tap', (x + right)//2, (y + bottom)//2)


def tap_farm_settings():
    # On some Android images a continuously drawn game Canvas prevents
    # UiAutomator from returning an idle tree. Use the visible Settings label.
    state = shell('dumpsys','activity','activities')
    if not any(APP+'/.MainActivity' in row and ('mResumedActivity' in row or 'topResumedActivity' in row)
               for row in state.splitlines()):
        return False
    shot = subprocess.check_output(['adb','exec-out','screencap','-p'],timeout=20)
    result = subprocess.run(['tesseract','stdin','stdout','--psm','11','tsv'],input=shot,
                            stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=True,timeout=40,
                            env={**os.environ,'OMP_THREAD_LIMIT':'1'})
    words = csv.DictReader(io.StringIO(result.stdout.decode()),delimiter='\t',quoting=csv.QUOTE_NONE)
    places = [w for w in words if w.get('level')=='5' and re.sub(r'[^a-z]','',w['text'].lower())=='settings']
    if len(places)!=1:
        return False
    w=places[0]
    shell('input','tap',int(w['left'])+int(w['width'])//2,int(w['top'])+int(w['height'])//2)
    return True


def find(label, tap_it=False):
    end = time.monotonic() + 80
    while time.monotonic() < end:
        nodes = ui()
        for node in nodes:
            if node.get('resource-id','').endswith(':id/permission_deny_button'):
                tap(node)
                break
            values = (node.get('text',''), node.get('content-desc',''))
            if any(label.casefold() == value.strip().casefold() or
                   label == PERSON and (value.strip().startswith(PERSON) or
                    value.strip() in {f'View {PERSON}’s profile', f"View {PERSON}'s profile"}) for value in values):
                if tap_it:
                    tap(node)
                return
        if label == 'Settings' and tap_it:
            try:
                if tap_farm_settings():
                    return
            except (ValueError, subprocess.SubprocessError):
                pass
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
        time.sleep(.4)
    raise RuntimeError(f'Old app did not expose its {label} field in the family form')


def settings_home(code):
    if code < 23:
        find('Welcome home, friend.')
        return
    # The WebView may still be completing its first layout when its Settings
    # label enters the accessibility tree. Verify the navigation, then retry a
    # visible button if the previous tap did not take effect.
    end = time.monotonic() + 105
    while time.monotonic() < end:
        nodes = ui()
        def labeled(node, label):
            return any(node.get(attr, '').strip() == label for attr in ('text', 'content-desc'))
        if any(labeled(n, 'Welcome home, friend.') for n in nodes):
            return
        permission = next((n for n in nodes if n.get('resource-id','').endswith(':id/permission_deny_button')), None)
        if permission is not None:
            tap(permission)
        else:
            settings = next((n for n in nodes if labeled(n, 'Settings') and n.get('enabled') == 'true'
                             and n.get('bounds') not in ('', '[0,0][0,0]')), None)
            if settings is not None:
                tap(settings)
            else:
                try:
                    tap_farm_settings()
                except (ValueError, subprocess.SubprocessError):
                    pass
        time.sleep(.8)
    raise RuntimeError('Could not open Settings from the signed farm')


def add_relative(code):
    settings_home(code)
    find('Family', tap_it=True)
    find('+ Add family', tap_it=True)
    fill_field('Name', 'Aunt Caroline', PERSON)
    fill_field('Phone number', '+1', PHONE)
    find('Save', tap_it=True)
    find(PERSON)
    shell('am', 'force-stop', APP)
    launch()
    settings_home(code)
    find('Family', tap_it=True)
    find(PERSON)


def main():
    if not adb('get-serialno').startswith('emulator-') or not any(
        shell('getprop', prop) == '1' for prop in ['ro.kernel.qemu','ro.boot.qemu']
    ):
        raise RuntimeError('Upgrade test requires a disposable Android emulator')
    shell('svc', 'power', 'stayon', 'true')
    shell('input', 'keyevent', 'KEYCODE_WAKEUP')
    shell('wm', 'dismiss-keyguard')
    shell('wm', 'size', '1080x2500')
    shell('wm', 'density', '200')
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
    launch()
    if before[2] >= 21:
        add_relative(before[2])
        print('Original signed app created the family member and retained it after a cold start.', flush=True)
    else:
        find('Welcome home, friend.')
    if 'Success' not in adb('install', '-r', new):
        raise RuntimeError('Android rejected the in-place update')
    after = info()
    if before[:2] != after[:2] or after[2] != CANDIDATE['version_code'] or before[2] >= after[2]:
        raise RuntimeError('Unexpected upgrade identity or version')
    launch()
    settings_home(after[2])
    find('Messages', tap_it=True)
    find('Set up my number')
    if before[2] >= 21:
        find(PERSON, tap_it=True)
        find('Carrier SMS')
        find('Write a message')
        print('Verified the preserved family profile with both messaging channels.', flush=True)
    base = shell('pm', 'path', APP).split('package:', 1)[1].splitlines()[0]
    installed = TEMP / 'ancestral-installed.apk'
    adb('pull', base, installed)
    with installed.open('rb') as data:
        digest = hashlib.file_digest(data, 'sha256').hexdigest()
    if digest != (TEMP / 'ancestral-digest').read_text().strip():
        raise RuntimeError('Installed bytes differ from the published signed package')
    print(f'Android verified in-place upgrade {before[2]} → {after[2]}, unchanged installation identity, '
          f'opened the new inbox. Installed SHA256 {digest}.')


if __name__ == '__main__':
    main()
