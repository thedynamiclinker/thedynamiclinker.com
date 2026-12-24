#!/usr/bin/env python3
"""Signed YHWH Mobile 1.10.0. Disposable English x86_64 API 35 AVD only.

Export MOBILE_SHA256 from the verified release build. Run this script with
download and then device in the same directory. No account, model, shared
files, login or network calls from the editor are needed. The test temporarily
enables the Android storage app-op required by the file manager at first launch.
"""
import hashlib
import json
import os
import pathlib
import re
import secrets
import shlex
import subprocess as sp
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile

APK = pathlib.Path("yhwh-mobile.apk")
URL = "https://thedynamiclinker.com/yhwh/android/yhwh-mobile.apk"
SHA = os.getenv("MOBILE_SHA256", "")
SIGNER = "fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c"
VERSION = "1.10.0"
CODE = "19"
PKG = "org.rootenterprise.yhwhmobile"
MAIN = PKG + ".MainActivity"
SCREEN = "/data/local/tmp/mobile-check.xml"
ORIGINAL = "Welcome to We."


def check(ok, message):
    if not ok:
        raise AssertionError(message)


def verify(apk):
    tools = pathlib.Path(os.environ["ANDROID_HOME"]) / "build-tools" / "35.0.0"
    for label, value in (("APK", SHA), ("signer", SIGNER)):
        check(re.fullmatch("[a-fA-F0-9]{64}", value), f"Missing {label} digest")
    check(hashlib.sha256(apk.read_bytes()).hexdigest() == SHA.lower(), "APK digest mismatch")
    report = sp.check_output([tools / "apksigner", "verify", "--print-certs", apk], text=True)
    certs = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([a-fA-F0-9]{64})$", report, re.M)
    check([c.lower() for c in certs] == [SIGNER.lower()], "Unexpected signing certificate")
    meta = sp.check_output([tools / "aapt2", "dump", "badging", apk], text=True)
    match = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", meta, re.M)
    check(match and match.groups() == (PKG, CODE, VERSION), "Incorrect package or version")
    check("launchable-activity: name='" + MAIN + "'" in meta, "Wrong launcher")
    with zipfile.ZipFile(apk) as z:
        check(any(name.startswith("lib/x86_64/") for name in z.namelist()), "Missing emulator ABI")
        for name in ("index.html", "workshop.js", "native-agent.js", "base.css", "workshop.css", "start.js"):
            check(z.read("assets/agent/" + name), "Empty editor asset")
        js = z.read("assets/agent/workshop.js")
        check(all(term in js for term in (b"Edit snippet JSON", b"Preview JSON", b"ws-undo", b"previewRule", b"new Worker(", b"Plugins.guard")),
              "Missing editing or undo controls")
        check(not any(b"SignInFixture" in z.read(f) for f in z.namelist() if f.endswith(".dex")),
              "Unexpected account test fixture")
    print("PASS verified signed APK, launcher, ABI, and packaged workshop", PKG, VERSION, CODE, flush=True)


def adb(*args):
    try:
        return sp.check_output(["adb", "-e", *args], stderr=sp.STDOUT, timeout=120 if args[0] == "install" else 35, text=True, errors="replace")
    except sp.CalledProcessError as error:
        # Keep the device error visible. check_output otherwise hides stderr.
        print("ADB", args[0], "failed:", error.output.strip()[-400:], flush=True)
        raise


def dump_ui():
    for _ in range(5):
        time.sleep(.65)
        try:
            out = adb("shell", "uiautomator", "dump", SCREEN)
            if "dumped" not in out.lower():
                continue
            doc = ET.fromstring(adb("exec-out", "cat", SCREEN))
            return list(doc.iter("node"))
        except (ET.ParseError, sp.SubprocessError):
            continue
    raise AssertionError("Could not read UI hierarchy")


def label(node):
    raw = node.get("text") or node.get("content-desc") or ""
    return " ".join(raw.lower().split()).removeprefix("▣ ").strip()


def bounds(node):
    x, y, r, b = map(int, re.findall(r"-?\d+", node.get("bounds", "")))
    return max(x, 0), max(y, 0), min(r, width), min(b, height)


def target(rows, *names):
    for name in names:
        choices = []
        for row in rows:
            value = label(row)
            # Chromium sometimes adds the disclosure state to a summary.
            disclosure = name == "Edit snippet JSON" and value.startswith("edit snippet json")
            if (value != name.lower() and not disclosure) or row.get("enabled") == "false":
                continue
            x, y, r, b = bounds(row)
            if x < r and y < b:
                choices.append(row)
        if choices:
            return min(choices, key=lambda row: (row.get("clickable") != "true", not row.get("class", "").endswith("Button")))
    return None


def tap(node):
    x, y, r, b = bounds(node)
    print("Tap", label(node), flush=True)
    adb("shell", "input", "tap", str((x + r) // 2), str((y + b) // 2))


def scroll(up=False):
    y1, y2 = (48, 74) if up else (74, 48)
    adb("shell", "input", "swipe", str(width // 2), str(height * y1 // 100),
        str(width // 2), str(height * y2 // 100), "530")


def wake():
    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
    adb("shell", "wm", "dismiss-keyguard")


def overview(nodes):
    packages = sorted({n.get("package", "") for n in nodes})
    visible = [(n.get("package"), label(n)[:90], n.get("resource-id", "")[-58:]) for n in nodes
               if label(n) and not n.get("class", "").endswith("EditText")]
    print("Visible packages", packages, "UI", visible[:30], flush=True)


def foreground():
    for command, pattern in ((("window",), "mCurrentFocus|mFocusedApp|mShowingLockscreen|isKeyguardShowing"),
                             (("activity", "activities"), "topResumedActivity|mResumedActivity")):
        lines = adb("shell", "dumpsys", *command).splitlines()
        print("Foreground", [s.strip()[:200] for s in lines if re.search(pattern, s)][:9], flush=True)


def diagnostics():
    # Test AVD only. Do not dump editor text fields or log unrelated app data.
    try:
        overview(dump_ui())
    except Exception as error:
        print("UI dump failed", error, flush=True)
    try:
        foreground()
        print("Density", adb("shell", "wm", "density").strip(), flush=True)
        print("Crash buffer", adb("logcat", "-d", "-b", "crash", "-t", "80")[-5500:], flush=True)
        events = adb("logcat", "-d", "-t", "1200").splitlines()
        print("Startup and system events", [s[:320] for s in events if any(
            x in s for x in (PKG, " FATAL EXCEPTION", "ReactNativeJS", "ANR in ", "Application Not Responding")
        )][-35:], flush=True)
    except sp.SubprocessError as error:
        print("Diagnostics failed", error, flush=True)


def system_prompt(nodes):
    system = [n for n in nodes if n.get("package") in ("android", "com.android.systemui")]
    message = " ".join(label(n) for n in system).replace("’", "'")
    if "keeps stopping" in message or "has stopped" in message:
        if "yhwh" in message:
            raise AssertionError("Android reported a YHWH startup crash")
    if "isn't responding" in message or "not responding" in message:
        # Quickstep on fresh AOSP sometimes hangs during boot and steals
        # keystrokes from the editor. Only dismiss the test launcher.
        if "quickstep" in message:
            return target(system, "Close app")
        if "yhwh" in message:
            raise AssertionError("Android reported YHWH was not responding")
        return target(system, "Wait")
    if any(msg in message for msg in ("internal problem", "problem was detected", "older version of android",
                                     "api compatibility", "page size compatibility", "16 kb page")):
        return target(system, "OK", "Got it")
    return None


def snapshot():
    for _ in range(4):
        nodes = dump_ui()
        prompt = system_prompt(nodes)
        if prompt is None:
            return nodes
        overview(nodes)
        print("Handling known AOSP prompt", flush=True)
        tap(prompt)
        time.sleep(1)
    raise AssertionError("Android system prompt persisted")


def find(name, hit=True, *, exact=False):
    for attempt in range(16):
        nodes = snapshot()
        app = [n for n in nodes if n.get("package") == PKG]
        permissions = [n for n in nodes if n.get("package", "").endswith(".permissioncontroller")]
        deny = target(permissions, "don’t allow", "don't allow", "deny")
        if deny is not None:
            tap(deny)
            continue
        if not hit and not exact and any(name.lower() in label(n) for n in app):
            return app
        node = target(app, name)
        if node is not None:
            x, y, r, b = bounds(node)
            if hit and attempt < 9:
                if (y + b) / 2 > height * .89:
                    scroll()
                    continue
                if (y + b) / 2 < height * .15 and name != "Connect agent":
                    scroll(up=True)
                    continue
            if hit:
                tap(node)
            return app
        if attempt in (2, 6, 10):
            print("Waiting for", name, flush=True)
            overview(nodes)
            if not app:
                foreground()
                wake()
                check(PKG not in adb("logcat", "-b", "crash", "-d"), "YHWH crashed")
        if name == "Agent workshop" and attempt in (3, 8):
            button = target(app, "Connect agent")
            if button is not None:
                tap(button)
                continue
        if name == ORIGINAL and attempt in (3, 7):
            retry = target(app, "Retry")
            if retry is not None:
                tap(retry)
                continue
        if app and attempt >= 1 and name not in ("Agent workshop", ORIGINAL):
            scroll(up=attempt in (7, 8, 9, 10, 11))
    raise AssertionError("Missing " + name)


def json_field(rows):
    inputs = [n for n in rows if n.get("package") == PKG and n.get("class", "").endswith("EditText")]
    for n in inputs:
        if n.get("resource-id", "").endswith("ws-json") or any(
            "snippet json" in n.get(k, "").lower() for k in ("text", "content-desc", "hint")
        ):
            return n
    # A WebView may omit HTML IDs and accessible names on an empty textarea.
    # Only choose the input directly between the JSON disclosure and Preview.
    top = target(rows, "Edit snippet JSON")
    bottom = target(rows, "Preview JSON")
    if top is not None and bottom is not None:
        between = [n for n in inputs if bounds(top)[3] <= bounds(n)[1] < bounds(bottom)[1]]
        if len(between) == 1:
            return between[0]
    return None


def enter_json(payload):
    find("Edit snippet JSON")
    for attempt in range(12):
        rows = [n for n in snapshot() if n.get("package") == PKG]
        field = json_field(rows)
        if field is not None:
            x, y, r, b = bounds(field)
            if x < r and b - y >= 35 and height * .16 < (y + b) / 2 < height * .85:
                tap(field)
                focused = [n for n in snapshot() if n.get("package") == PKG and
                           n.get("class", "").endswith("EditText") and n.get("focused") == "true"]
                if len(focused) == 1 and not focused[0].get("resource-id", "").endswith("ws-ask"):
                    break
            scroll(up=y < height * .16)
        else:
            scroll(up=attempt in (6, 7, 8, 9))
    else:
        raise AssertionError("Could not focus the Snippet JSON textarea")

    # Only the generated ASCII payload crosses the shell. Compact JSON has
    # no spaces and shlex.quote keeps quotes, brackets and the glob literal.
    raw = json.dumps(payload, separators=(",", ":"), ensure_ascii=True)
    check(raw.isascii() and not re.search(r"[%\s]", raw), "Unexpected test input")
    for attempt in range(3):
        if attempt:
            field = json_field(snapshot())
            check(field is not None, "Missing fixture field")
            tap(field)
            adb("shell", "input", "keycombination", "KEYCODE_CTRL_LEFT", "KEYCODE_A")
            adb("shell", "input", "keyevent", "KEYCODE_DEL")
        adb("shell", "input text " + shlex.quote(raw))
        time.sleep(.5)
        rows = snapshot()
        written = [row.get("text", "") for row in rows if row.get("package") == PKG
                   and row.get("class", "").endswith("EditText")]
        if raw in written:
            break
        print("Fixture length expected", len(raw), "read", list(map(len, written)), flush=True)
    else:
        raise AssertionError("Android failed to enter the JSON test data verbatim")
    ime = adb("shell", "dumpsys", "input_method")
    if "mInputShown=true" in ime or "mIsInputViewShown=true" in ime:
        adb("shell", "input", "keyevent", "KEYCODE_BACK")
    find("Preview JSON")


def start(expected):
    adb("shell", "am", "force-stop", PKG)
    for attempt in range(2):
        wake()
        out = adb("shell", "am", "start", "-W", "-a", "android.intent.action.MAIN",
                  "-c", "android.intent.category.LAUNCHER", "-n", PKG + "/" + MAIN)
        print("Launch", out.strip()[:580], flush=True)
        check("Status: ok" in out, "Launcher failed")
        nodes = snapshot()
        overview(nodes)
        if any(n.get("package") == PKG or n.get("package", "").endswith(".permissioncontroller") for n in nodes):
            break
        foreground()
        check(PKG not in adb("logcat", "-b", "crash", "-d"), "YHWH crashed on launch")
        if not attempt:
            print("Allowing emulator launcher to settle before relaunch", flush=True)
            time.sleep(3)
    # The React Native Welcome heading is visible before opening the WebView.
    find(expected, False, exact=True)
    find("Connect agent")
    find("Agent workshop", False)


def dismiss_editor():
    # AgentActivity opens its editor dialog on every launch. One Back closes
    # only the dialog, unveiling the saved cards in the underlying WebView.
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    find("My tools", False, exact=True)


def exercise():
    serial = str(100000 + secrets.randbelow(900000))
    heading = "welcome" + serial
    message = "total" + serial
    initial, changed = message + "x4", message + "x18"
    code = ("if(event.id==='count')state.n+=14;"
            "return['" + message + "x'+state.n,{type:'button',label:'Count',id:'count'}]")
    tool = {"title": "card" + serial, "place": "home",
            "ui": [{"target": "title", "title": heading}],
            "blocks": [{"type": "plugin", "key": "total", "init": {"n": 4},
                        "code": code}]}
    start(ORIGINAL)
    enter_json(tool)
    # A separate view must display the text. The raw JSON must not count.
    find(initial, False, exact=True)
    find("Add to YHWH Mobile")
    find("My tools", False, exact=True)
    find(initial, False, exact=True)
    find("Count")
    find(changed, False, exact=True)
    print("PASS preview, install and run a new JS tool on Android, sum changed from 4 to 18", flush=True)

    start(heading)
    dismiss_editor()
    find(changed, False, exact=True)
    print("PASS new native heading and calculated total both survived restart", flush=True)
    find("Connect agent")
    find("Agent workshop", False)
    find("Undo")
    find("Restored. Tap Undo again", False)
    dismiss_editor()
    rows = find("Connect agent", False, exact=True)
    check(not any(label(n) in (initial, changed, "count", tool["title"], "edit") for n in rows), "Tool still present after Undo")
    start(ORIGINAL)
    find("No snippets yet", False)
    dismiss_editor()
    rows = find("Connect agent", False, exact=True)
    check(not any(label(n) in (initial, changed, "count", tool["title"], "edit") for n in rows), "Undo did not persist")
    print("PASS Undo restored the original Welcome heading and empty tools after another restart", flush=True)


def device():
    global width, height
    check(any(adb("shell", "getprop", key).strip() == "1" for key in ("ro.kernel.qemu", "ro.boot.qemu")),
          "Use a disposable emulator only")
    check("package:" + PKG not in adb("shell", "pm", "list", "packages", PKG), "Expected fresh emulator")
    width, height = map(int, re.findall(r"(\d+)x(\d+)", adb("shell", "wm", "size"))[-1])
    wake()
    # Avoid recreating System UI and the launcher by changing density just after boot.
    print("Display", width, height, adb("shell", "wm", "density").strip(), flush=True)
    adb("shell", "settings", "put", "system", "screen_off_timeout", "900000")
    time.sleep(3)
    check("Success" in adb("install", str(APK)), "Install failed")
    # The release asks for shared storage on first boot, before the Welcome
    # screen. Only the newly installed signed package gets this test grant.
    op = ("shell", "appops", "set", "--uid", PKG, "MANAGE_EXTERNAL_STORAGE")
    try:
        adb(*op, "allow")
        report = adb("shell", "appops", "get", "--uid", PKG, "MANAGE_EXTERNAL_STORAGE")
        check("allow" in report.lower(), "Emulator did not apply the file manager startup grant")
        exercise()
    except Exception:
        diagnostics()
        raise
    finally:
        adb("shell", "am", "force-stop", PKG)
        adb(*op, "default")


if __name__ == "__main__":
    if sys.argv[1:] == ["download"]:
        with tempfile.TemporaryDirectory(dir=".") as tmp:
            path = pathlib.Path(tmp) / APK
            sp.check_call(["curl", "-fsS", "--retry", "3", "--max-time", "180", URL, "-o", str(path)])
            verify(path)
            path.replace(APK)
    elif sys.argv[1:] == ["device"]:
        verify(APK)
        device()
    else:
        raise SystemExit("Use download or device")
