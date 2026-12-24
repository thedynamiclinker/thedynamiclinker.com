#!/usr/bin/env python3
"""Run against a fresh disposable AOSP emulator only. No live accounts or data."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess as sp
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile

APP = os.environ["TEST_APP"]
SUFFIX, ACTIVITY, VERSION, CODE, SIGNER = {
    "cloud": ("preview", "BoxActivity", "2.5.0", "108",
              "e4a6f2322a08ee47fa791f3e9ed82a7b8e95deb29b7ff3c43517f08e34fec2d0"),
    "health": ("mobile", "MainActivity", "2.3.0", "16",
               "84d701e4a2c03b2dce1496a2733ba51f662e91d8601574cc72e4a9b8e1461467"),
}[APP]
NAME = "YHWH " + APP.title()
BASE = "com.thedynamiclinker.yhwh." + APP
PKG, LAUNCH = BASE + "." + SUFFIX, BASE + "." + ACTIVITY
SHA = os.environ[APP.upper() + "_SHA256"].lower()
APK = Path("yhwh-" + APP + ".apk")
SCREEN = "/data/local/tmp/cloud-tools.xml"
# Both proposals address an existing launcher control. Cloud has top-level UI
# rules while Health's native adapter accepts them in options.
UI = "ui:[{target:'agent',title:'Gauge'+state.n}]"
if APP == "health":
    UI = "options:{" + UI + "}"
CODE_BODY = (
    "if(event.id==='step')state.n+=7;return['Reading'+state.n,"
    "{type:'button',id:'step',label:'Advance'},"
    "{type:'change',label:'Rename',change:{title:'Badge',place:'home',blocks:[],"
    + UI + "}}]"
)
TOOL = {"title": "Measure", "place":"home", "blocks":[
    {"type":"plugin", "key":"tally", "init":{"n":4}, "code":CODE_BODY}
]}


def check(ok, reason):
    if not ok:
        raise AssertionError(reason)


def verify(path):
    tools = Path(os.environ["ANDROID_HOME"]) / "build-tools" / "35.0.0"
    check(re.fullmatch("[0-9a-f]{64}", SHA), "Missing expected digest")
    check(hashlib.sha256(path.read_bytes()).hexdigest() == SHA, "Unexpected download")
    details = sp.check_output([tools / "apksigner", "verify", "--print-certs", path], text=True)
    signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})$", details, re.M)
    check(signers == [SIGNER], "Unexpected signing certificate")
    meta = sp.check_output([tools / "aapt2", "dump", "badging", path], text=True)
    match = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", meta, re.M)
    check(match and match.groups() == (PKG, CODE, VERSION), "Wrong package or release version")
    check(f"launchable-activity: name='{LAUNCH}'" in meta, "Unexpected launcher")
    with zipfile.ZipFile(path) as archive:
        source = archive.read("assets/agent/workshop.js")
        check(all(k in source for k in (b"ws-apply-chat", b"Preview JSON", b"Plugins.bind", b"new Worker(", b"Plugins.guard")),
              "Missing plugin tools")
        check(b"worker-src blob:" in archive.read("assets/agent/index.html"), "Missing local worker policy")
    print("PASS verified signed release", PKG, VERSION, CODE, SHA, flush=True)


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
                return [n for n in root.iter("node") if n.get("package") == PKG]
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
        if node.get("class", "").endswith("EditText"):
            continue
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
                if attempt < 10 and center < .14 and name not in ("Connect agent", "Gauge11", "Done"):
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


def start(expected):
    shell("am", "force-stop", PKG)
    info = shell("am", "start", "-W", "-a", "android.intent.action.MAIN",
                 "-c", "android.intent.category.LAUNCHER", "-n", PKG + "/" + LAUNCH)
    check("Status: ok" in info, "Launcher failed")
    find(expected, hit=True)
    find("Agent workshop")


def home():
    # Android's back callback closes the modal while keeping the tool surface open.
    shell("input", "keyevent", "KEYCODE_BACK")
    find("My tools")


def run_tool():
    start("Connect agent")
    input_json(TOOL)
    find("Reading4")
    find("Add to " + NAME, hit=True)
    find("My tools")
    find("Reading4")
    find("Advance", hit=True)
    find("Reading11")
    print("PASS installed and executed plugin with persisted state", flush=True)
    start("Connect agent")
    home()
    find("Reading11")
    find("Review · Rename", hit=True)
    find("Gauge11")
    find("Add to " + NAME, hit=True)
    if APP == "health":
        find("My tools")
        find("Done", hit=True)
    # The actual native Health button or Cloud editor control must change.
    find("Gauge11")
    start("Gauge11")
    print("PASS computed change reviewed, applied and persisted across relaunch", flush=True)
    find("Undo", hit=True)
    find("Restored.", prefix=True)
    home()
    find("Reading11")
    find("Done", hit=True)
    find("Connect agent")
    start("Connect agent")
    home()
    find("Reading11")
    print("PASS Undo restored original launcher label and kept the running tool after restart", flush=True)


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
    try:
        run_tool()
    finally:
        shell("rm", "-f", SCREEN)


if __name__ == "__main__":
    if sys.argv[1:] == ["download"]:
        with tempfile.TemporaryDirectory(dir=".") as tmp:
            target = Path(tmp) / APK
            sp.check_call(["curl", "-fsS", "--retry", "3", "--max-time", "90",
                           "https://thedynamiclinker.com/yhwh/android/" + APK.name, "-o", str(target)])
            verify(target)
            target.replace(APK)
    elif sys.argv[1:] == ["device"]:
        verify(APK)
        device()
    else:
        raise SystemExit("Use download or device")
