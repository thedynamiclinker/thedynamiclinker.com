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

PKG = "org.weboard.ime.preview"
LAUNCH = "org.weboard.ime.SettingsActivity"
VERSION, CODE = "1.11.1", "115"
APK = Path(os.environ.get("RUNNER_TEMP", ".")) / "weboard.apk"
SCREEN = "/data/local/tmp/board-tool.xml"


def check(ok, reason):
    if not ok:
        raise AssertionError(reason)


def verify():
    tools = Path(os.environ["ANDROID_HOME"]) / "build-tools" / "35.0.0"
    digest, cert = [os.environ["WEBOARD" + suffix].lower()
                    for suffix in ("_SHA256", "_SIGNER_SHA256")]
    check(all(re.fullmatch("[0-9a-f]{64}", x) for x in (digest, cert)), "Fill both release pins")
    check(hashlib.sha256(APK.read_bytes()).hexdigest() == digest, "Unexpected download")
    details = sp.check_output([tools / "apksigner", "verify", "--print-certs", APK], text=True)
    signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})$", details, re.M)
    check(signers == [cert], "Unexpected signing certificate")
    meta = sp.check_output([tools / "aapt2", "dump", "badging", APK], text=True)
    check(f"package: name='{PKG}'" in meta and f"versionCode='{CODE}' versionName='{VERSION}'" in meta,
          "Wrong package or release version")
    check(f"launchable-activity: name='{LAUNCH}'" in meta, "Unexpected launcher")
    with zipfile.ZipFile(APK) as archive:
        source = archive.read("assets/agent/workshop.js")
        check(all(k in source for k in (b"ws-apply-chat", b"Preview JSON", b"folder-result")),
              "Missing tool capabilities")
        check(not any(k in source for k in (b"Video shelf", b"Test a feature", b"Trail planner")),
              "Unexpected demo in the signed release")
    print("PASS verified signed release", PKG, VERSION, CODE, flush=True)


def adb(*args):
    return sp.check_output(["adb", "-e", *args], timeout=35, text=True, errors="replace").strip()


def shell(*args):
    return adb("shell", *map(str, args))


def snapshot():
    for _ in range(5):
        time.sleep(.5)
        try:
            if "dumped" in shell("uiautomator", "dump", SCREEN).lower():
                root = ET.fromstring(adb("exec-out", "cat", SCREEN))
                nodes = list(root.iter("node"))
                system = [n for n in nodes if n.get("package") == "android"]
                if any("quickstep" in v and "responding" in v for n in system for v in labels(n)):
                    button = lookup(system, "Close app")
                    if button is not None:
                        tap(button)
                        continue
                return [n for n in nodes if n.get("package") == PKG]
        except (ET.ParseError, sp.SubprocessError):
            continue
    raise AssertionError("Cannot inspect emulator UI")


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
    shell("input", "tap", (x + r) // 2, (y + b) // 2)


def scroll(up=False):
    a, b = (43, 72) if up else (72, 43)
    shell("input", "swipe", width // 2, height * a // 100, width // 2, height * b // 100, 540)


def find(name, hit=False, prefix=False):
    print("Tap" if hit else "Expect", name, flush=True)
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
                if attempt < 10 and center < .14 and name != "Connect agent":
                    scroll(up=True)
                    continue
                tap(node)
            return rows
        if rows and attempt >= 1 and name != "Agent workshop":
            scroll(up=6 <= attempt < 11)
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


def start(label, first=False):
    shell("am", "force-stop", PKG)
    info = shell("am", "start", "-W", "-a", "android.intent.action.MAIN",
                 "-c", "android.intent.category.LAUNCHER", "-n", PKG + "/" + LAUNCH)
    check("Status: ok" in info, "Launcher failed")
    if first:
        find("Skip for now", hit=True)
    # Check a native settings label before entering the packaged WebView.
    find(label)
    find("Connect agent", hit=True)
    find("Agent workshop")


def home():
    # Dismiss the workshop dialog while leaving the installed tools visible.
    shell("input", "keyevent", "KEYCODE_BACK")
    return find("My tools")


def run_tool():
    marker = "saved" + secrets.token_hex(4) + "v"
    label = "Layout" + secrets.token_hex(3)
    tool = {
        "title": "Session" + secrets.token_hex(3), "place": "home",
        "options": {"ui": [{"target": "preferences", "title": label}]},
        "blocks": [
            {"type": "stepper", "key": "count", "label": "Round", "start": 2},
            {"type": "text", "text": marker + "{count}"},
            {"type":"plugin","key":"cursor","init":{"n":6},"code":"if(event.id)state.n+=2;return['Mark'+state.n,{type:'button',id:'go',label:'Advance'}]"},
        ],
    }
    start("Preferences", first=True)
    input_json(tool)
    # Exact text comes from a running widget, never the JSON field.
    find(marker + "2")
    find("Add to We Board", hit=True)
    find("My tools")
    find(marker + "2")
    find("Advance", hit=True)
    find("Mark8")
    find("Increase Round", hit=True)
    find(marker + "3")
    print("PASS entered JSON, previewed, installed and changed the tool", flush=True)
    start(label)
    home()
    find(marker + "3")
    find("Mark8")
    print("PASS worker, native settings label, installed tool and value survived force-stop", flush=True)
    find("Connect agent", hit=True)
    find("Agent workshop")
    find("Undo", hit=True)
    find("Restored.", prefix=True)
    rows = home()
    check(lookup(rows, "Connect agent") is not None, "Missing tools home")
    check(not any(marker in s or tool["title"].lower() in s for n in rows for s in labels(n)),
          "Undo left a live tool behind")
    start("Preferences")
    find("No snippets yet", prefix=True)
    print("PASS Undo removed the tool and restored the native label after another restart", flush=True)


def device():
    global width, height
    check(any(shell("getprop", key) == "1" for key in ("ro.kernel.qemu", "ro.boot.qemu")),
          "Disposable emulator required")
    packages = shell("pm", "list", "packages").splitlines()
    check("package:" + PKG not in packages and "package:com.google.android.gms" not in packages,
          "Fresh AOSP image required")
    width, height = map(int, re.findall(r"(\d+)x(\d+)", shell("wm", "size"))[-1])
    shell("input", "keyevent", "KEYCODE_WAKEUP")
    shell("wm", "dismiss-keyguard")
    shell("wm", "density", 285)
    shell("cmd", "connectivity", "airplane-mode", "enable")
    shell("svc", "wifi", "disable")
    shell("svc", "data", "disable")
    check(shell("settings", "get", "global", "airplane_mode_on") == "1", "Offline mode failed")
    check("Success" in adb("install", str(APK)), "APK install failed")
    keyboard = shell("settings", "get", "secure", "default_input_method")
    try:
        run_tool()
        check(shell("settings", "get", "secure", "default_input_method") == keyboard,
              "The active keyboard changed")
    finally:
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
