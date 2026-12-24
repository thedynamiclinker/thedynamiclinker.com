"""Install each signed production predecessor, launch, upgrade in place, and launch again."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
TMP = Path(os.environ["RUNNER_TEMP"])
PREVIOUS = json.loads((ROOT/"previous.json").read_text())
PLAN = json.loads((ROOT/"sources.json").read_text())
SIGNED = json.loads((TMP/"mobile-update-receipt.json").read_text())["digests"]


def run(*cmd, timeout=90):
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError(f"{cmd[0]} {cmd[1]} failed: {(result.stderr or result.stdout)[-900:]}")
    return result.stdout


def adb(*args):
    return run("adb", *args).strip()


def shell(*args):
    return adb("shell", shlex.join(args))


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def inspect(package, code, name):
    info = shell("dumpsys", "package", package)
    assert re.search(r"\bversionCode="+str(code)+r"(?:\s|$)", info), f"{package} versionCode did not advance to {code}"
    assert re.search(r"\bversionName="+re.escape(name)+r"(?:\s|$)", info), f"{package} versionName mismatch"
    created = re.search(r"\bfirstInstallTime=([^\n]+)", info)
    uid = re.search(r"\b(?:userId|appId)=(\d+)", info)
    assert created and uid, f"Android did not identify installation for {package}"
    return created[1].strip(), uid[1]


def deny_startup_dialog():
    # On a fresh test emulator an Android runtime permission can own the top
    # Activity, including while an in-place upgrade stops its requesting app.
    raw=adb("exec-out","uiautomator","dump","/dev/tty")
    a,b=raw.find("<hierarchy"),raw.rfind("</hierarchy>")
    if a<0 or b<0:
        return False
    for node in ET.fromstring(raw[a:b+12]).iter("node"):
        if not node.get("package","").endswith(".permissioncontroller"):
            continue
        if node.get("resource-id","").split("/")[-1]!="permission_deny_button":
            continue
        pts=[int(x) for x in re.findall(r"-?\d+",node.get("bounds",""))]
        if len(pts)!=4:
            continue
        shell("input","tap",str((pts[0]+pts[2])//2),str((pts[1]+pts[3])//2))
        print("Dismissed Android's optional first-run permission on the test emulator.",flush=True)
        return True
    return False


def enable_file_manager_storage(package, activities):
    if package!="org.rootenterprise.yhwhmobile" or "AppManageExternalStorageActivity" not in activities:
        return False
    text=adb("exec-out","uiautomator","dump","/dev/tty")
    a,b=text.find("<hierarchy"),text.rfind("</hierarchy>")
    if a<0 or b<0:return False
    nodes=[n for n in ET.fromstring(text[a:b+12]).iter("node") if n.get("package")=="com.android.settings"]
    labels=" ".join(n.get("text","")+" "+n.get("content-desc","") for n in nodes).casefold()
    if not any(t in labels for t in ("all files access","manage all files","allow access to manage all files")):return False
    switches=[n for n in nodes if n.get("checkable")=="true" and ("switch" in n.get("class","").lower() or "switch" in n.get("resource-id","").lower())]
    if not switches:switches=[n for n in nodes if n.get("checkable")=="true"]
    if len(switches)!=1:
        shell("input","keyevent","4")
        print("Dismissed the file manager's optional all-files access page on the test emulator.",flush=True)
        return True
    control=switches[0]
    if control.get("checked")!="true":
        pts=[int(x) for x in re.findall(r"-?\d+",control.get("bounds",""))]
        if len(pts)!=4:return False
        shell("input","tap",str((pts[0]+pts[2])//2),str((pts[1]+pts[3])//2))
        time.sleep(.5)
    shell("input","keyevent","4")
    print("Returned from Android's per-app all-files switch for the file manager on the empty test emulator.",flush=True)
    return True


def launch(package):
    shell("am", "force-stop", package)
    reply = shell("cmd", "package", "resolve-activity", "--brief",
                  "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", package)
    components = [v.strip() for v in reply.splitlines() if v.strip().startswith(package+"/")]
    assert len(components) == 1, f"No single launcher in {package}: {reply}"
    adb("logcat", "-c")
    reply = shell("am", "start", "-W", "-a", "android.intent.action.MAIN", "-c",
                  "android.intent.category.LAUNCHER", "-n", components[0])
    assert "Status: ok" in reply and "Error:" not in reply, f"Launch failed for {package}: {reply}"
    deadline = time.monotonic() + 32
    denied=0
    retried=False
    stable_pid = None
    observed = 0
    while time.monotonic() < deadline:
        time.sleep(.5)
        # Android ps NAME presentation can truncate or pad long package names.
        # pidof queries the whole process name. Require a stable live PID and an
        # actual app Activity in Android's foreground stack across several samples.
        pid = subprocess.run(["adb","shell","pidof",package], capture_output=True, text=True).stdout.strip()
        activities = shell("dumpsys","activity","activities")
        owners = [line.strip() for line in activities.splitlines()
                  if re.search(r"(?:topResumedActivity|mResumedActivity|ResumedActivity|mLastPausedActivity|mLastPausedHistoryRecord)",line)]
        visible = any(package + "/" in line and "Paused" not in line for line in owners)
        consent = any(("permissioncontroller/" in line or "packageinstaller/" in line) and "Paused" not in line for line in owners)
        if denied<3 and any("com.android.settings/" in line and "Paused" not in line for line in owners) and enable_file_manager_storage(package,activities):
            denied+=1
            observed=0
            time.sleep(.7)
            continue
        if consent and denied<3 and deny_startup_dialog():
            denied+=1
            observed=0
            time.sleep(.6)
            continue
        if denied and not pid and not consent and not retried:
            # A stale dialog may have belonged to the previous process version.
            again=shell("am","start","-W","-n",components[0])
            assert "Status: ok" in again and "Error:" not in again, f"Launcher did not resume: {again}"
            retried=True
            continue
        if pid and visible:
            observed = observed + 1 if stable_pid == pid else 1
            stable_pid = pid
            if observed >= 3:
                break
        else:
            observed = 0
    crash = adb("logcat","-d","-b","crash","-t","150")
    if observed < 3 or re.search(r"(?:Process: |>>> )"+re.escape(package)+r"(?=[,: ]|$)",crash,re.M):
        print("Launch result",package,reply,"process",pid,"foreground",owners,"crash buffer:",crash[-10000:],flush=True)
        details = shell("dumpsys","activity","exit-info",package)
        print("Recent process exits:",details[:3500],flush=True)
        raise AssertionError("App failed to remain alive in foreground: "+package)
    return components[0]


def verify_app(ident, app):
    old, new = TMP/(ident+"-base.apk"), TMP/"signed-updates"/app["file"]
    assert digest(old) == app["sha256"] and digest(new) == SIGNED[ident], f"{ident} APK hash changed"
    assert "Success" in adb("install", str(old)), ident+" predecessor install failed"
    before=inspect(app["package"], app["code"], app["version"])
    launcher=launch(app["package"])
    # A normal upgrade can follow an active permission dialog. Close the old
    # task first, just as Android's installer does when replacing its process.
    shell("am","force-stop",app["package"])
    assert "Success" in adb("install", "-r", str(new)), ident+" in-place update failed"
    prefix, patch = app["version"].rsplit(".", 1)
    version = f"{prefix}.{int(patch)+2}"
    after=inspect(app["package"], app["code"]+2, version)
    assert after == before, f"{ident} lost installation identity during update"
    assert launch(app["package"]) == launcher, f"{ident} launcher changed unexpectedly"
    paths = shell("pm", "path", app["package"]).splitlines()
    bases = [line[len("package:"):] for line in paths if line.startswith("package:") and line.endswith("/base.apk")]
    assert len(bases) == 1, ident+" installed base APK missing"
    pulled=TMP/(ident+"-device-readback.apk")
    adb("pull", bases[0], str(pulled))
    assert digest(pulled) == SIGNED[ident], ident+" installed file differs from signed APK"
    with ZipFile(pulled) as apk:
        matches=[p for p in apk.namelist() if p.endswith(("/workshop.js","/agent_workshop_js.txt"))]
        assert len(matches)==1 and hashlib.sha256(apk.read(matches[0])).hexdigest()==PLAN[ident]["workshop_sha256"], ident+" installed editor differs"
    pulled.unlink()
    return {"package":app["package"], "code":app["code"]+2,"version":version,"launcher":launcher,
            "upgradedInPlace":True,"runningAfterRestart":True,"deviceApkSha256":SIGNED[ident]}


if __name__=="__main__":
    for key in ["window_animation_scale","transition_animation_scale","animator_duration_scale"]:
        shell("settings","put","global",key,"0")
    shell("input","keyevent","82")
    passed={}
    selection = [os.environ["APP_ID"]] if os.environ.get("APP_ID") else list(PREVIOUS)
    for ident in selection:
        app = PREVIOUS[ident]
        passed[ident]=verify_app(ident,app)
        print(ident,json.dumps(passed[ident]),flush=True)
        (TMP/"mobile-update-android.json").write_text(json.dumps(passed,indent=2)+"\n")
    assert set(passed)==set(selection)
