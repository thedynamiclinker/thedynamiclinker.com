"""Short install-over-upgrade proof using the published Cloud APK and Android's system UI."""
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import time
import xml.etree.ElementTree as ET

HERE = Path(__file__).parent
TMP = Path(os.environ["RUNNER_TEMP"])
CLOUD = "com.thedynamiclinker.yhwh.cloud.preview"
FIXTURES = json.loads((HERE / "baseline.json").read_text())
CLOUD_112 = "22b07369aed8467b30d6d322f32e744c3e870bda0be08d1a6c3c9740e47859d6"
# Reuse the exact ADB/UI helpers already exercised by this project's earlier suite check.
spec = importlib.util.spec_from_file_location("device", HERE / "exercise-updates-android17.py")
device = importlib.util.module_from_spec(spec)
spec.loader.exec_module(device)
device.HUB = CLOUD
adb, gui, tap = device.adb, device.gui, device.tap
report = {"phone": None, "checks": {}, "transactions": {}, "taps": device.report["taps"]}
markers = {}


def fetch(url, output):
    subprocess.run(["curl", "-fsSL", "--retry", "3", "--max-time", "90", url, "-o", output], check=True)



def uid(pkg):
    value = adb("shell", "stat", "-c", "%u", "/data/user/0/" + pkg)
    assert value.isdigit() and int(value) >= 10000
    return value


def mark(pkg):
    folder = "/data/user/0/" + pkg
    data = secrets.token_hex(16)
    user = uid(pkg)
    if pkg == CLOUD:
        notebook = folder + "/files/Boxes/Horeb"
        adb("shell", "am", "start", "-W", "-n", CLOUD + "/com.thedynamiclinker.yhwh.cloud.BoxActivity")
        device.wait_for(lambda: adb("shell", "ls", "-d", notebook, check=False) == notebook,
                        "Cloud 112 to create its real local notebook")
        path = notebook + "/Upgrade-proof.md"
    else:
        path = folder + "/.upgrade-test"
    adb("shell", f"echo {data} > {path} && chown {user}:{user} {path} && chmod 0600 {path}")
    markers[pkg] = (data, user, path)
    check_marker(pkg)


def check_marker(pkg):
    text, user, path = markers[pkg]
    assert uid(pkg) == user
    assert adb("shell", "cat", path) == text


def package_bytes(pkg, expected):
    installed_path = adb("shell", "pm", "path", pkg).splitlines()[0].removeprefix("package:")
    assert adb("shell", "sha256sum", installed_path).split()[0] == expected


def launch():
    intent = ["-a", "android.intent.action.VIEW", "-c", "android.intent.category.BROWSABLE",
              "-d", "yhwh-cloud-updates://suite/", "-p", CLOUD]
    resolved = adb("shell", "cmd", "package", "resolve-activity", "--brief", *intent)
    assert resolved.splitlines()[-1] == CLOUD + "/org.yhwh.updates.SuiteUpdatesActivity", resolved
    result = adb("shell", "am", "start", "-W", *intent)
    assert "Status: ok" in result or "brought to the front" in result, result


def control(nodes, label, packages=None):
    return device.match(nodes, packages or {CLOUD}, lambda n:
                        label.casefold() in {n.get("text", "").casefold(), n.get("content-desc", "").casefold()})


def find_control(label, scroll=0):
    def search():
        nodes = gui()
        n = control(nodes, label)
        if n is not None:
            return n
        if scroll and any(n.get("package") == CLOUD for n in nodes):
            # Move within the app list. The emulator is set to 720 x 1280.
            y1, y2 = (1040, 300) if scroll > 0 else (300, 1040)
            adb("shell", "input", "swipe", "340", str(y1), "340", str(y2), "240")
        return False
    return device.wait_for(search, label, timeout=100)


def session_details(targets):
    prefs = adb("shell", "cat", "/data/user/0/" + CLOUD +
                "/shared_prefs/yhwh-suite-updates-v1.xml")
    root = ET.fromstring(prefs)
    parent = int(root.find("./int[@name='session']").get("value"))
    members = sorted(int(n.text) for n in root.findall("./set[@name='members']/string"))
    expected = json.loads(root.find("./string[@name='expected']").text)
    assert expected == targets, (expected, targets)
    assert len(members) == len(targets)
    if len(members) > 1:
        assert parent not in members
    # On Android 15 the active session headings use "Active Session" or "Active Child Session".
    raw = adb("shell", "dumpsys", "package", "installs")
    heads = list(re.finditer(r"(?m)^[ \t]*(?:Active (?:Child )?)?Session (\d+):", raw))
    sections = {int(h[1]): raw[h.end():(heads[i+1].start() if i+1 < len(heads) else len(raw))]
                for i, h in enumerate(heads)}
    ids = {parent, *members}
    facts = {"parent": parent, "children": members, "expected": expected}
    # Record compact raw PM data before approving, even if a future dump changes format.
    dump_lines = raw.splitlines()
    evidence = []
    for i, line in enumerate(dump_lines):
        if any(re.search(r"\b" + str(sid) + r"\b", line) for sid in ids):
            window = dump_lines[max(0,i-1):i+9]
            for item in window:
                if item.strip() and item not in evidence:
                    evidence.append(item)
    facts["androidDump"] = "\n".join(evidence)[:12500]
    if parent in sections and all(m in sections for m in members):
        observed = sections[parent]
        multi = "isMultiPackage=true" in observed
        linked = all("mParentSessionId=" + str(parent) in sections[m] for m in members if m != parent)
        facts["systemMultiPackage"] = multi
        facts["systemConfirmedSession"] = "installerPackageName=" + CLOUD in observed and (
            len(members) == 1 or multi and linked)
    else:
        # The package manager also persists session IDs to a typed XML ledger.
        try:
            data = adb("shell", "abx2xml", "/data/system/install_sessions.xml", "-", check=False)
            if not data.lstrip().startswith("<"):
                data = adb("shell", "cat", "/data/system/install_sessions.xml")
            sessions = {int(n.get("sessionId")): n for n in ET.fromstring(data).findall("session")}
            row = sessions[parent]
            multi = row.get("multiPackage") == "true"
            facts["systemMultiPackage"] = multi
            facts["androidLedger"] = {str(k): {key: sessions[k].get(key) for key in (
                "installerPackageName", "multiPackage", "sessionId", "parentSessionId")} for k in ids}
            children = sorted(int(n.get("sessionId")) for n in row.findall("childSession"))
            facts["systemConfirmedSession"] = row.get("installerPackageName") == CLOUD and (len(members) == 1 or
                multi and children == members and all(int(sessions[c].get("parentSessionId")) == parent for c in members))
        except (OSError, ValueError, KeyError, ET.ParseError, UnicodeError) as error:
            facts["systemParseError"] = str(error)
    return facts


def finish_transaction(key, targets, require_source=False):
    record = report["transactions"][key] = {"confirmations": []}
    until = time.monotonic() + 230
    finished_prompt = 0
    while time.monotonic() < until:
        if all(device.version(pkg) == version for pkg, version in targets.items()):
            break
        nodes = gui()
        settings = device.match(nodes, device.SYSTEM_SETTINGS, lambda n: n.get("checkable") == "true")
        if settings is not None:
            assert require_source and any("allow" in s.casefold() or "install unknown" in s.casefold()
                for s in device.known_labels(nodes, device.SYSTEM_SETTINGS))
            if settings.get("checked") == "false":
                tap(settings)
                device.wait_for(lambda: device.match(gui(), device.SYSTEM_SETTINGS, lambda n:
                                n.get("checkable") == "true" and n.get("checked") == "true") is not None,
                                "Android's source approval")
            record["sourceGrantedInSettings"] = True
            adb("shell", "input", "keyevent", "BACK")
            continue
        confirm = device.match(nodes, device.SYSTEM_INSTALLERS, lambda n:
                               device.name(n).casefold() in {"update", "install", "continue", "next", "ok"})
        if confirm is not None:
            if "sessions" not in record:
                record["sessions"] = session_details(targets)
            record["confirmations"].append({"package": confirm.get("package"), "label": device.name(confirm)})
            tap(confirm)
            time.sleep(1)
            continue
        finish = control(nodes, "Finish update")
        if finish is not None and time.monotonic() - finished_prompt > 4:
            tap(finish)
            finished_prompt = time.monotonic()
            continue
        time.sleep(.4)
    assert all(device.version(p) == n and device.installer(p) == CLOUD for p, n in targets.items()), record
    assert record["confirmations"] and record["sessions"], record
    if require_source:
        assert record["sourceGrantedInSettings"]
    for pkg in targets:
        check_marker(pkg)
    record["retainedData"] = list(targets)


def select_local_folder():
    docs = {"com.google.android.documentsui", "com.android.documentsui"}
    # Create the SAF folder at the top of internal storage's alphabetical file list.
    folder = "AA-LD-updates"
    shared = "/sdcard/" + folder
    adb("shell", "mkdir", "-p", shared)
    adb("push", TMP / "signed-updates/weboard.apk", shared + "/keyboard-release.apk")
    tap(find_control("Choose local folder", 1))
    opened = False
    previous_labels = []
    deadline = time.monotonic() + 70
    while time.monotonic() < deadline:
        nodes = gui()
        visible = device.known_labels(nodes, docs)
        if visible != previous_labels:
            print("Folder picker", visible, flush=True)
            previous_labels = visible
        consent = control(nodes, "Allow", docs | device.SYSTEM_INSTALLERS | {"android"})
        if consent is not None:
            tap(consent)
            return
        if opened:
            use = control(nodes, "Use this folder", docs)
            if use is not None:
                tap(use)
            elif any(n.get("package") == CLOUD for n in nodes):
                return
        else:
            target = control(nodes, folder, docs)
            if target is not None:
                tap(target)
                opened = True
                continue
            # On images that start in Downloads, use the navigation drawer.
            storage = device.match(nodes, docs, lambda n: "sdk_gphone" in device.name(n) or
                                   device.name(n).casefold() in {"internal storage", "internal shared storage"})
            drawer = control(nodes, "Show roots", docs)
            if drawer is None:
                drawer = control(nodes, "Show navigation drawer", docs)
            if storage is not None and n_in_drawer(nodes):
                tap(storage)
            elif drawer is not None:
                tap(drawer)
        time.sleep(.5)
    raise RuntimeError("Folder picker did not open the QA folder: " + str([device.name(n) for n in gui()]))


def n_in_drawer(nodes):
    return any("roots_list" in n.get("resource-id", "") or "roots_drawer" in n.get("resource-id", "") for n in nodes)


def main():
    assert adb("shell", "getprop", "ro.kernel.qemu") == "1" or adb("shell", "getprop", "ro.boot.qemu") == "1"
    report["phone"] = adb("shell", "getprop", "ro.build.fingerprint")
    adb("root")
    adb("wait-for-device")
    assert adb("shell", "id", "-u") == "0", "Data retention check needs the userdebug emulator"
    adb("shell", "wm", "size", "720x1280")
    adb("shell", "wm", "density", "230")
    deadline = time.monotonic() + 720
    while True:
        fetch(device.FEED, TMP / "production.json")
        feed = json.loads((TMP / "production.json").read_text())
        if any(r["packageName"] == CLOUD and r["versionCode"] >= 113 for r in feed["apps"]):
            break
        if time.monotonic() >= deadline:
            raise TimeoutError("Cloud 113 or later was not on the production channel")
        print("Waiting for the release manifest to include the new Cloud APK.", flush=True)
        time.sleep(15)
    assert feed["schema"] == 1 and len(feed["apps"]) == 8
    releases = {a["packageName"]: a for a in feed["apps"]}
    assert not device.installed() & releases.keys()
    release = releases[CLOUD]
    assert release["versionCode"] >= 113 and release["url"] == "https://ld0.org/yhwh/android/yhwh-cloud.apk", release
    candidate = TMP / "cloud-production.apk"
    fetch(release["url"], candidate)
    assert device.file_hash(candidate) == release["sha256"]
    prior = TMP / "signed-updates/yhwh-cloud.apk"
    assert device.file_hash(prior) == CLOUD_112
    adb("install", prior)
    assert device.version(CLOUD) == 112
    mark(CLOUD)
    adb("install", "-r", candidate)
    assert device.version(CLOUD) == release["versionCode"]
    check_marker(CLOUD)
    package_bytes(CLOUD, release["sha256"])
    report["checks"]["Cloud in-place upgrade"] = {"from": 112, "to": release["versionCode"],
                                               "retainedNote": "Horeb/Upgrade-proof.md", "sha256": release["sha256"]}
    targets = {}
    for key in ("health", "weather"):
        old = FIXTURES[key]
        pkg = old["package"]
        path = TMP / (key + "-base.apk")
        assert device.file_hash(path) == old["sha256"]
        adb("install", path)
        assert device.version(pkg) == old["code"] < releases[pkg]["versionCode"]
        mark(pkg)
        targets[pkg] = releases[pkg]["versionCode"]
    launch()
    find_control("Update All")
    toggle = find_control("Automatically check and download", 1)
    assert toggle.get("checked") == "false"
    tap(toggle)
    adb("shell", "input", "keyevent", "KEYCODE_HOME")
    scheduled = adb("shell", "cmd", "jobscheduler", "run", "-f", CLOUD, "1813207")
    assert "running job" in scheduled.casefold(), scheduled
    for pkg in targets:
        current = releases[pkg]
        filename = current["url"].split("/")[-1]
        path = "/data/user/0/" + CLOUD + "/cache/suite-" + filename
        device.wait_for(lambda: adb("shell", "sha256sum", path, check=False).split()[:1] ==
                        [current["sha256"]], "background download " + filename, timeout=120)
        assert device.version(pkg) < current["versionCode"]
    report["checks"]["Background download"] = {"cached": list(targets), "installedByJob": False}
    launch()
    tap(find_control("Update All", -1))
    finish_transaction("LD0", targets, require_source=True)
    for pkg in targets:
        package_bytes(pkg, releases[pkg]["sha256"])
    assert (device.installed() & releases.keys()) == {CLOUD, *targets}
    key = "board"
    old = FIXTURES[key]
    pkg = old["package"]
    assert device.file_hash(TMP / "board-base.apk") == old["sha256"]
    assert device.file_hash(TMP / "signed-updates/weboard.apk") == releases[pkg]["sha256"]
    adb("install", TMP / "board-base.apk")
    assert device.version(pkg) == old["code"]
    mark(pkg)
    launch()
    adb("shell", "svc", "wifi", "disable")
    adb("shell", "svc", "data", "disable")
    select_local_folder()
    tap(find_control("Update We Board", -1))
    finish_transaction("local SAF folder", {pkg: releases[pkg]["versionCode"]})
    package_bytes(pkg, releases[pkg]["sha256"])
    check_marker(CLOUD)
    for tx in report["transactions"].values():
        assert tx["sessions"].get("systemConfirmedSession"), tx["sessions"]


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("Foreground", [device.name(n) for n in gui() if device.name(n)], flush=True)
        print(adb("logcat", "-d", "-s", "YhwhSuiteUpdates", "PackageInstallerSession", "AndroidRuntime")[-5000:])
        raise
    finally:
        (TMP / "cloud-upgrade-proof.json").write_text(json.dumps(report, indent=2) + "\n")
        print(json.dumps(report), flush=True)
