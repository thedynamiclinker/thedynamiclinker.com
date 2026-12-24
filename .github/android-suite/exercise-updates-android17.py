"""Exercise the shipping suite updater on a disposable Android emulator against the live catalog."""
import argparse
import hashlib
import json
import re
import subprocess
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

HUB = "org.rootenterprise.yhwhmobile"
ACT = HUB + "/org.yhwh.updates.SuiteUpdatesActivity"
OLD = {
    "health": ("com.thedynamiclinker.yhwh.health.mobile", 20, "239531b1c4e5bf613cfa441fa1a21708b1dfe136b6fa0e7e3389b63d66fe95c3"),
    "weather": ("com.thedynamiclinker.yhwh.weather.agent", 17, "0df75fac8281f332f9fde73a70b924bcdc7627c108ce4f8233eca9d4b4fc4781"),
}
FEED = "https://ld0.org/yhwh/android/mobile/updates.json"
SYSTEM_INSTALLERS = {"com.google.android.packageinstaller", "com.android.packageinstaller",
                     "com.google.android.permissioncontroller", "com.android.permissioncontroller"}
SYSTEM_SETTINGS = {"com.android.settings"}
report = {"systemReviewButtons": [], "visited": [], "taps": [], "catalogLaunches": []}


def adb(*args, check=True, timeout=90):
    cmd = subprocess.run(["adb", *map(str, args)], text=True, capture_output=True, timeout=timeout)
    if check and cmd.returncode:
        raise RuntimeError(f"adb {args[0]} failed: {cmd.stderr.strip()} {cmd.stdout.strip()}")
    return cmd.stdout.strip()


def gui():
    adb("shell", "uiautomator", "dump", "/sdcard/suite-update-proof.xml", check=False, timeout=20)
    raw = adb("exec-out", "cat", "/sdcard/suite-update-proof.xml", check=False)
    try:
        return list(ET.fromstring(raw).iter("node"))
    except ET.ParseError:
        return []


def tap(node):
    x1, y1, x2, y2 = map(int, re.findall(r"-?\d+", node.attrib["bounds"]))
    action = {"package":node.get("package"),"label":name(node),"resource":node.get("resource-id")}
    report["taps"].append(action)
    print("Tap", json.dumps(action), flush=True)
    adb("shell", "input", "tap", (x1+x2)//2, (y1+y2)//2)


def name(node):
    return (node.get("text") or node.get("content-desc") or "").strip()


def match(nodes, packages, test):
    return next((n for n in nodes if n.get("package") in packages and n.get("enabled") == "true" and test(n)), None)


def wait_for(test, label, timeout=90):
    until = time.monotonic() + timeout
    while time.monotonic() < until:
        value = test()
        if value is not None and value is not False:
            return value
        time.sleep(.6)
    labels = [name(n) for n in gui() if name(n)]
    raise AssertionError(f"Timed out waiting for {label}. Visible: {labels}")


def button(nodes, label):
    return match(nodes, {HUB}, lambda n: name(n).casefold() == label.casefold())


def open_hub():
    args = ("-a","android.intent.action.VIEW","-c","android.intent.category.BROWSABLE",
            "-d","yhwh-updates://suite/","-p",HUB)
    resolved = adb("shell","cmd","package","resolve-activity","--brief",*args).splitlines()[-1]
    assert resolved == ACT, ("Catalog link resolved to the wrong component",resolved)
    launched = adb("shell","am","start","-W",*args)
    assert "Status: ok" in launched or "brought to the front" in launched, launched
    report["catalogLaunches"].append(resolved)


def version(pkg):
    m = re.search(r"\bversionCode=(\d+)", adb("shell", "dumpsys", "package", pkg))
    return int(m[1]) if m else None


def installed():
    return {x.removeprefix("package:") for x in adb("shell", "pm", "list", "packages").splitlines()}


def installer(pkg):
    s = adb("shell", "pm", "list", "packages", "-i", pkg)
    return s.partition("installer=")[2].strip()


def file_hash(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def known_labels(nodes, packages):
    return [name(n) for n in nodes if n.get("package") in packages and name(n)]


def main(args):
    release = json.loads(subprocess.check_output(["curl", "-fsSL", "--retry", "3", "--max-time", "25", FEED]))
    assert release["schema"] == 1 and len(release["apps"]) == 8
    apps = {r["packageName"]: r for r in release["apps"]}
    assert len(apps) == 8 and not (installed() & apps.keys()), "Use a clean emulator"
    assert file_hash(args.mobile) == apps[HUB]["sha256"], "Bootstrap must be exact current production APK"
    report["phone"] = adb("shell", "getprop", "ro.build.fingerprint")
    assert adb("shell", "getprop", "ro.kernel.qemu") == "1" or adb("shell", "getprop", "ro.boot.qemu") == "1", "Emulator required"
    report["androidSdk"] = adb("shell","getprop","ro.build.version.sdk")
    assert report["androidSdk"] == "37", report["androidSdk"]
    report["model"] = adb("shell","getprop","ro.product.model")
    report["image"] = "system-images;android-37.0;google_apis;x86_64"
    for action in ("android.content.pm.action.CONFIRM_INSTALL","android.intent.action.INSTALL_PACKAGE"):
        resolved = adb("shell","cmd","package","resolve-activity","--brief","-a",action,check=False).splitlines()
        if resolved and "/" in resolved[-1]:
            pkg = resolved[-1].split("/",1)[0]
            if "package:"+pkg in adb("shell","pm","list","packages","-s",pkg).splitlines():
                SYSTEM_INSTALLERS.add(pkg)
    adb("install", "-r", args.mobile)
    initial_installer = ["-i","com.android.chrome"] if "com.android.chrome" in installed() else []
    report["initialFixture"] = ("Existing releases installed by adb with Chrome as installer of record" if initial_installer
                                else "Existing releases installed by adb (Chrome unavailable)")
    for key, (pkg, code, digest) in OLD.items():
        path = getattr(args, key)
        assert file_hash(path) == digest
        adb("install", "-r", *initial_installer, path)
        assert version(pkg) == code < apps[pkg]["versionCode"]
    targets = {pkg: apps[pkg]["versionCode"] for pkg, _, _ in OLD.values()}
    report["before"] = {pkg: {"code": version(pkg), "installer": installer(pkg)} for pkg in targets}
    open_hub()
    def available():
        nodes = gui()
        labels = " ".join(known_labels(nodes, {HUB}))
        return "YHWH Health" in labels and "YHWH Weather" in labels and button(nodes, "Update all") is not None
    wait_for(available, "both older installed apps to be listed in YHWH Mobile")
    tap(wait_for(lambda: button(gui(), "Update all"), "Update all control"))
    def grant_source():
        nodes = gui()
        labels = known_labels(nodes, SYSTEM_SETTINGS)
        switch = match(nodes, SYSTEM_SETTINGS, lambda n: n.get("checkable") == "true" and n.get("checked") == "false")
        if switch is None or not any("allow" in s.casefold() or "install unknown" in s.casefold() for s in labels):
            return False
        report["sourceScreenLabels"] = labels
        tap(switch)
        wait_for(lambda: match(gui(), SYSTEM_SETTINGS, lambda n:n.get("checkable")=="true" and n.get("checked")=="true") is not None, "source approval")
        adb("shell", "input", "keyevent", "BACK")
        return True
    wait_for(grant_source, "one-time Android source permission screen")
    report["sourceGrantedInSettings"] = True
    report["sourceBackNavigation"] = 1
    deadline = time.monotonic() + 230
    last_tap = 0
    while time.monotonic() < deadline and any(version(p) != n for p,n in targets.items()):
        nodes = gui()
        packages = sorted({n.get("package", "") for n in nodes if n.get("package")})
        if not report["visited"] or report["visited"][-1] != packages:
            report["visited"].append(packages)
            visible = [name(n) for n in nodes if name(n)]
            print("Foreground", packages, "labels", visible[:24], flush=True)
        system = match(nodes, SYSTEM_INSTALLERS, lambda n: name(n).casefold() in {"update", "install", "continue", "ok", "done", "next"})
        if system is not None and time.monotonic()-last_tap > 2:
            report["systemReviewButtons"].append(name(system))
            print("Approved Android control", name(system), flush=True)
            tap(system)
            last_tap = time.monotonic()
            continue
        retry = next((n for n in nodes if n.get("package")==HUB and n.get("enabled")=="true" and
                     name(n).casefold() in {"update all", "finish update"}),None)
        if retry is not None and time.monotonic()-last_tap > 6:
            tap(retry)
            last_tap = time.monotonic()
        time.sleep(.5)
    assert all(version(p) == c for p,c in targets.items()), ("Actual versions after install", {p:version(p) for p in targets}, [name(n) for n in gui() if name(n)])
    assert installed() & apps.keys() == set(targets) | {HUB}, "Updater installed an app absent from this phone"
    report["after"] = {pkg: {"code":version(pkg), "installer":installer(pkg)} for pkg in targets}
    assert all(installer(p)==HUB for p in targets), report["after"]
    open_hub()
    def current():
        nodes=gui()
        if any("up to date" in x.casefold() for x in known_labels(nodes, {HUB})):
            return True
        check=button(nodes,"Check again")
        if check is not None:
            tap(check)
        return False
    wait_for(current, "up-to-date status")
    report["noRedownload"] = "Up-to-date status observed"
    switch=wait_for(lambda: match(gui(), {HUB}, lambda n: "automatically update" in name(n).casefold() and n.get("checkable")=="true"), "automatic updates switch")
    if switch.get("checked")=="false":
        tap(switch)
    nodes=gui()
    allow=match(nodes, SYSTEM_INSTALLERS, lambda n: name(n).casefold()=="allow")
    if allow is not None:
        tap(allow)
    # Restore old copies to simulate two future updates while preserving realistic installer ownership.
    adb("shell", "input", "keyevent", "KEYCODE_HOME")
    for key,(pkg,code,_) in OLD.items():
        adb("uninstall",pkg)
        adb("install","-i",HUB,getattr(args,key))
        assert version(pkg)==code and installer(pkg)==HUB
    # Normal runs are twelve hours apart; a same-minute fixture can hit Android's silent-update throttle.
    report["seedToJobDelaySeconds"] = 40
    time.sleep(report["seedToJobDelaySeconds"])
    pre_job_taps = len(report["taps"])
    scheduled=adb("shell","cmd","jobscheduler","run","-f",HUB,"1813207")
    assert "running job" in scheduled.lower(), scheduled
    report["scheduledFixture"] = "Two previous production APKs were installed with Mobile as installer of record"
    wait_for(lambda: all(version(p)==c for p,c in targets.items()), "unattended update with no screen interaction", 220)
    report["unattendedVerified"] = all(installer(p)==HUB for p in targets)
    report["unattendedTapCount"] = len(report["taps"])-pre_job_taps
    assert report["unattendedTapCount"] == 0
    assert report["unattendedVerified"]
    assert installed() & apps.keys() == set(targets) | {HUB}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for option in ("mobile","health","weather","report"):
        parser.add_argument("--"+option, required=True)
    args = parser.parse_args()
    try:
        main(args)
    except Exception:
        print("Foreground on failure", [name(n) for n in gui() if name(n)], flush=True)
        print(adb("logcat","-d","-s","YhwhSuiteUpdates","PackageInstallerSession","AndroidRuntime")[-5500:])
        raise
    finally:
        Path(args.report).write_text(json.dumps(report,indent=2)+"\n")
        print(json.dumps(report,indent=2))
