#!/usr/bin/env python3
"""Run against a fresh disposable AOSP emulator only. No live accounts or data."""
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess as sp
import sys
import time
import xml.etree.ElementTree as ET
import zipfile

APP = "weather"
NAME, VERSION, HOME = "YHWH Weather", "2.3.1", "Weather tools"
BASE = "com.thedynamiclinker.yhwh.weather"
PKG, LAUNCH = BASE + ".agent", BASE + ".WeatherActivity"
APK = Path(os.environ.get("RUNNER_TEMP", ".")) / "weather.apk"
SCREEN = "/data/local/tmp/auto-weather.xml"
COARSE = "android.permission.ACCESS_COARSE_LOCATION"
PROVIDERS = []


def check(ok, reason):
    if not ok:
        raise AssertionError(reason)


def verify():
    tools = Path(os.environ["ANDROID_HOME"]) / "build-tools" / "35.0.0"
    digest, cert = [os.environ[APP.upper() + suffix].lower()
                    for suffix in ("_SHA256", "_SIGNER_SHA256")]
    check(all(re.fullmatch("[0-9a-f]{64}", x) for x in (digest, cert)), "Fill both release pins")
    check(hashlib.sha256(APK.read_bytes()).hexdigest() == digest, "Unexpected download")
    details = sp.check_output([tools / "apksigner", "verify", "--print-certs", APK], text=True)
    signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})$", details, re.M)
    check(signers == [cert], "Unexpected signing certificate")
    meta = sp.check_output([tools / "aapt2", "dump", "badging", APK], text=True)
    check(f"package: name='{PKG}' versionCode='15' versionName='{VERSION}'" in meta,
          "Wrong package or release version")
    check(f"launchable-activity: name='{LAUNCH}'" in meta, "Unexpected launcher")
    check(COARSE in meta and "ACCESS_FINE_LOCATION" not in meta and "ACCESS_BACKGROUND_LOCATION" not in meta,
          "Expected only foreground approximate location")
    with zipfile.ZipFile(APK) as archive:
        check(b"locationMode" in archive.read("assets/agent/native-agent.js"), "Missing location option")
        source = archive.read("assets/agent/workshop.js")
        check(all(k in source for k in (b"ws-apply-chat", b"Preview JSON", b"folder-result")),
              "Missing tool capabilities")
        check(not any(k in source for k in (b"Video shelf", b"Test a feature", b"Trail planner")),
              "Unexpected demo in the signed release")
    print("PASS verified signed release", PKG, VERSION, flush=True)


def adb(*args):
    return sp.check_output(["adb", "-e", *args], timeout=35, text=True, errors="replace").strip()


def shell(*args):
    return adb("shell", *map(str, args))


def overview(nodes):
    packages = sorted({n.get("package", "") for n in nodes})
    visible = [(n.get("package", ""), next((x[:75] for x in labels(n) if x), ""))
               for n in nodes if any(labels(n)) and not n.get("class", "").endswith("EditText")]
    print("Visible packages", packages, "UI", visible[:32])


def focus():
    for key, pat in (("window", "mCurrentFocus|mFocusedApp|mShowingLockscreen|isKeyguardShowing"),
                     ("activity activities", "topResumedActivity|mResumedActivity")):
        lines = shell("dumpsys", *key.split()).splitlines()
        print("Foreground", [s.strip()[:200] for s in lines if re.search(pat, s)][:8])


def dump_all():
    for _ in range(5):
        time.sleep(.5)
        try:
            if "dumped" in shell("uiautomator", "dump", SCREEN).lower():
                root = ET.fromstring(adb("exec-out", "cat", SCREEN))
                return list(root.iter("node"))
        except (ET.ParseError, sp.SubprocessError):
            continue
    raise AssertionError("Cannot inspect emulator UI")


def diagnostics():
    try:
        overview(dump_all())
    except Exception as error:
        print("UI dump failed", error)
    try:
        focus()
        print("Density", shell("wm", "density"))
        print("Crash log", adb("logcat", "-b", "crash", "-d", "-t", "70")[-5000:])
        print("Location diagnostics", [s.strip()[:175] for s in shell("dumpsys", "location").splitlines()
                                      if any(key in s.lower() for key in ("mock", "last location", "weather.", "enabled:"))][:24])
        print("Weather events", [s[:240] for s in adb("logcat", "-d", "-t", "600").splitlines()
                                 if BASE in s or "FATAL EXCEPTION" in s][-25:])
    except sp.SubprocessError as error:
        print("Diagnostic command failed", error)


def wake():
    shell("input", "keyevent", "KEYCODE_WAKEUP")
    shell("wm", "dismiss-keyguard")


def snapshot():
    for attempt in range(5):
        nodes = dump_all()
        app = [n for n in nodes if n.get("package") in (PKG, BASE)]
        system = [n for n in nodes if n.get("package") in ("android", "com.android.systemui")]
        permissions = [n for n in nodes if n.get("package", "").endswith(".permissioncontroller")]
        action = None
        if permissions and any("location" in v for n in permissions for v in labels(n)):
            action = lookup(permissions, "While using the app", True)
            if action is None:
                action=next((n for n in permissions if n.get("resource-id","").endswith("permission_allow_foreground_only_button")), None)
        if any("internal problem" in v or "system ui isn't responding" in v or
               "system ui isn’t responding" in v for n in system for v in labels(n)):
            action = lookup(system, "Wait")
            if action is None:
                action = lookup(system, "OK")
        if any("quickstep" in v and "responding" in v for n in system for v in labels(n)):
            action = lookup(system, "Close app")
        if action is not None:
            print("Handling emulator prompt", labels(action))
            tap(action)
            continue
        if app:
            return app
        if attempt in (0, 3):
            overview(nodes)
            focus()
            wake()
    return []


def labels(node):
    return [" ".join(node.get(key, "").lower().split()) for key in ("text", "content-desc", "hint")]


def rect(node):
    x, y, r, b = map(int, re.findall(r"-?\d+", node.get("bounds", "")))
    return max(x, 0), max(y, 0), min(r, width), min(b, height)


def lookup(nodes, name, prefix=False):
    needle = name.lower()
    matches = []
    for node in nodes:
        if node.get("enabled") == "false" or not any(
                s == needle or prefix and s.startswith(needle) for s in labels(node)):
            continue
        x, y, r, b = rect(node)
        if x < r and y < b:
            matches.append(node)
    return min(matches, key=lambda n: n.get("clickable") != "true", default=None)


def tap(node):
    x, y, r, b = rect(node)
    print("Tap", labels(node)[0][:55] or labels(node)[1][:55])
    shell("input", "tap", (x + r) // 2, (y + b) // 2)


def scroll(up=False):
    a, b = (43, 72) if up else (72, 43)
    shell("input", "swipe", width // 2, height * a // 100, width // 2, height * b // 100, 540)


def find(name, hit=False, prefix=False):
    for attempt in range(15):
        rows = snapshot()
        node = lookup(rows, name, prefix)
        if node is not None:
            if hit:
                _, y, _, b = rect(node)
                center = (y + b) / (2 * height)
                if attempt < 10 and center > .88:
                    scroll()
                    continue
                if attempt < 10 and center < .14 and name not in ("Connect agent", "Forecast", "Cancel"):
                    scroll(up=True)
                    continue
                tap(node)
            return rows
        if not rows:
            raise AssertionError("No foreground Weather window while looking for " + name)
        if attempt in (3, 9):
            overview(rows)
        if rows and attempt >= 1 and name != "Agent workshop":
            scroll(up=6 <= attempt < 11)
    print("Visible on test emulator", [labels(n)[0][:50] for n in rows if labels(n)[0]][:22],flush=True)
    raise AssertionError("Missing " + name)


def input_json(tool):
    find("Edit snippet JSON", hit=True, prefix=True)
    for i in range(12):
        rows = snapshot()
        inputs = [n for n in rows if n.get("class", "").endswith("EditText")]
        fields = [n for n in inputs if n.get("resource-id", "").endswith("ws-json")
                  or any("snippet json" in s for s in labels(n))]
        top = lookup(rows, "Edit snippet JSON", True)
        bottom = lookup(rows, "Preview JSON")
        if not fields and top is not None and bottom is not None:
            fields = [n for n in inputs if rect(top)[3] <= rect(n)[1] < rect(bottom)[1]]
        if len(fields) == 1:
            x, y, r, b = rect(fields[0])
            if x < r and b - y >= 35 and .16 < (y + b) / (2 * height) < .85:
                tap(fields[0])
                focused = [n for n in snapshot() if n.get("class", "").endswith("EditText")
                           and n.get("focused") == "true"]
                if len(focused) == 1 and not focused[0].get("resource-id", "").endswith("ws-ask"):
                    break
            scroll(up=y < height * .16)
        else:
            scroll(up=6 <= i < 10)
    else:
        raise AssertionError("Cannot focus Snippet JSON")
    raw = json.dumps(tool, separators=(",", ":"))
    check(raw.isascii() and not re.search(r"[%\s]", raw), "Unexpected fixture")
    shell("input text " + shlex.quote(raw))
    time.sleep(.5)
    if re.search("m(InputShown|IsInputViewShown)=true", shell("dumpsys", "input_method")):
        shell("input", "keyevent", "KEYCODE_BACK")
    find("Preview JSON", hit=True)


def provider(*args):
    shell("cmd", "location", "providers", *args)


def inject():
    for source in PROVIDERS:
        provider("set-test-provider-location", source, "--location", "37.7749,-122.4194", "--accuracy", "100")


def prepare_location():
    shell("cmd", "location", "set-location-enabled", "true")
    check(shell("cmd", "location", "is-location-enabled") == "true", "Android location master switch disabled")
    shell("appops", "set", "2000", "android:mock_location", "allow")
    # Install framework providers on this disposable AVD. Only the shell
    # injects synthetic coordinates. Weather receives the coarse result.
    for source in ("network", "fused"):
        try:
            provider("add-test-provider", source, "--accuracy", "2")
            PROVIDERS.append(source)
            provider("set-test-provider-enabled", source, "true")
        except sp.SubprocessError as error:
            print("Optional provider unavailable", source, error)
            if source in PROVIDERS:
                PROVIDERS.remove(source)
                provider("remove-test-provider", source)
    check(PROVIDERS, "No test provider available")
    inject()
    print("Prepared approximate location providers", PROVIDERS)


def start():
    shell("am", "force-stop", PKG)
    wake()
    inject()
    for attempt in range(2):
        info = shell("am", "start", "-W", "-a", "android.intent.action.MAIN",
                     "-c", "android.intent.category.LAUNCHER", "-n", PKG + "/" + LAUNCH)
        print("Launch", info[:550])
        check("Status: ok" in info, "Launcher failed")
        inject()
        rows = snapshot()
        if rows:
            overview(rows)
            return
        check(PKG not in adb("logcat", "-b", "crash", "-d"), "Weather crashed on launch")
        print("Waiting for the fresh emulator launcher to settle")
        wake()
        time.sleep(2)
    raise AssertionError("Weather is not the active window")


def automatic():
    rows = find("Using approximate location", prefix=True)
    check(lookup(rows, "Change city") is not None, "No place selected")
    check(lookup(rows, "Keep this city") is not None, "No manual pin action")
    print("PASS approximate fix selected a place without typing a city or ZIP")


def manual():
    rows = find("Use my location")
    check(lookup(rows, "Change city") is not None and lookup(rows, "Keep this city") is None,
          "Expected pinned city with automatic location disabled")
    check(lookup(rows, "Using approximate location", True) is None, "Automatic mode still active")


def exercise():
    start()
    automatic()
    check(COARSE + ": granted=true" in shell("dumpsys", "package", PKG), "Coarse permission not granted")
    print("PASS Weather requested and obtained approximate location on first use")
    find("Keep this city", hit=True)
    manual()
    find("Change city", hit=True)
    rows = find("Choose a city")
    check(any(n.get("class", "").endswith("EditText") for n in rows), "No city or postal-code editor")
    find("Cancel", hit=True)
    start()
    manual()
    print("PASS city entry available offline and manual selection survived restart")

    marker = "saved" + secrets.token_hex(4) + "v"
    title = "weather" + secrets.token_hex(3)
    tool = {"title": "session", "place": "home", "options": {"locationMode": "auto", "title": title},
            "blocks": [{"type": "stepper", "key": "count", "label": "round", "start": 2},
                       {"type": "text", "text": marker + "{count}"},
                       {"type":"plugin","key":"run","init":{"n":6},"code":"if(event.id)state.n+=3;return['Hill'+state.n,{type:'button',id:'go',label:'Climb'}]"}]}
    find("Connect agent", hit=True, prefix=True)
    find("Agent workshop")
    input_json(tool)
    find("Use approximate location")
    find(marker + "2")
    find("Add to YHWH Weather", hit=True)
    find(HOME)
    find("Climb", hit=True)
    find("Hill9")
    find("Increase round", hit=True)
    find(marker + "3")
    inject()
    find("Forecast", hit=True)
    automatic()
    find(title)
    print("PASS generated locationMode rule re-enabled automatic mode after manual pin")

    start()
    automatic()
    find(title)
    find("Connect agent", hit=True, prefix=True)
    find(marker + "3")
    find("Hill9")
    print("PASS worker, tool value, automatic mode and native title survived restart")

    find("Connect agent", hit=True)
    find("Agent workshop")
    find("Undo", hit=True)
    find("Restored.", prefix=True)
    shell("input", "keyevent", "KEYCODE_BACK")
    find(HOME)
    find("Forecast", hit=True)
    manual()
    start()
    manual()
    find("Connect agent", hit=True, prefix=True)
    find("Agent workshop")
    find("No snippets yet", prefix=True)
    print("PASS Undo restored pinned mode and removed the tool across restart")


def device():
    global width, height
    check(any(shell("getprop", key) == "1" for key in ("ro.kernel.qemu", "ro.boot.qemu")),
          "Disposable emulator required")
    packages = shell("pm", "list", "packages").splitlines()
    check("package:" + PKG not in packages and "package:com.google.android.gms" not in packages,
          "Fresh AOSP image required")
    wake()
    shell("settings", "put", "system", "screen_off_timeout", 900000)
    shell("cmd", "connectivity", "airplane-mode", "enable")
    shell("svc", "wifi", "disable")
    shell("svc", "data", "disable")
    check(shell("settings", "get", "global", "airplane_mode_on") == "1", "Offline mode failed")
    # Preserve the AVD's initial density. Changing it immediately after boot
    # can recreate the launcher and system windows while Weather starts.
    width, height = map(int, re.findall(r"(\d+)x(\d+)", shell("wm", "size"))[-1])
    print("Display", width, height, shell("wm", "density"))
    time.sleep(3)
    check("Success" in adb("install", str(APK)), "APK install failed")
    previous = shell("cmd", "location", "is-location-enabled")
    try:
        check(COARSE + ": granted=true" not in shell("dumpsys","package",PKG), "Expected a fresh permission request")
        prepare_location()
        exercise()
    except Exception:
        diagnostics()
        raise
    finally:
        shell("am", "force-stop", PKG)
        for name in reversed(PROVIDERS):
            provider("remove-test-provider", name)
        shell("appops", "set", "2000", "android:mock_location", "default")
        shell("cmd", "location", "set-location-enabled", previous)
        shell("pm", "revoke", PKG, COARSE)
        shell("rm", "-f", SCREEN)


if __name__ == "__main__":
    if sys.argv[1:] == ["download"]:
        sp.check_call(["curl", "-fsS", "--retry", "3", "--max-time", "90",
                       "https://ld0.org/yhwh/android/" + APK.name, "-o", str(APK)])
        verify()
    elif sys.argv[1:] == ["device"]:
        verify()
        device()
    else:
        raise SystemExit("Use download or device")
