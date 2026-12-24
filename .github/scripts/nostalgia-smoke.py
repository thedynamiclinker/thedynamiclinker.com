#!/usr/bin/env python3
"""Signed Nostalgia Maker offline smoke on a fresh English Android emulator.

Set NOSTALGIA_SHA256 and NOSTALGIA_SIGNER_SHA256 in both steps.
Run python3 nostalgia-smoke.py download, then python3 nostalgia-smoke.py device.
The device step re-verifies the APK. Do not run against a personal emulator.
"""
import base64
import zlib
import hashlib
import os
import pathlib
import re
import subprocess as sp
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile

APK = pathlib.Path("nostalgia.apk")
URL = "https://thedynamiclinker.com/yhwh/android/nostalgia.apk"
SHA = os.getenv("NOSTALGIA_SHA256", "REPLACE_WITH_APK_SHA256")
SIGNER = os.getenv("NOSTALGIA_SIGNER_SHA256", "REPLACE_WITH_SIGNER_SHA256")
VERSION = "1.2.6"
CODE = os.getenv("NOSTALGIA_CODE", "11")
PKG = "org.rootenterprise.nostalgia.maker"
MAIN = "org.rootenterprise.nostalgia.MainActivity"
SCREEN = "/data/local/tmp/nostalgia-ui.xml"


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
        check(not any(p.startswith("assets/") for p in z.namelist()), "Expected bare Maker")
        for suffix in ("index_html", "workshop_js", "native_agent_js", "base_css", "workshop_css", "start_js"):
            check(z.read("res/raw/agent_" + suffix + ".txt"), "Empty editor asset")
        js = z.read("res/raw/agent_workshop_js.txt")
        check(all(key in js for key in (b"Video shelf", b"folder-result", b"checkPlan")), "Wrong workshop")
        check(not any(b"SignInFixture" in z.read(f) for f in z.namelist() if f.endswith(".dex")),
              "Test account code packaged")
    print("PASS signed APK, launcher, version, offline workshop", PKG, VERSION, CODE, flush=True)


def adb(*args):
    return sp.check_output(["adb", "-e", *args], stderr=sp.STDOUT, timeout=35, text=True, errors="replace")


def snapshot():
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
    return " ".join((node.get("text") or node.get("content-desc") or "").lower().split())


def bounds(node):
    x, y, r, b = map(int, re.findall(r"-?\d+", node.get("bounds", "")))
    return max(x, 0), max(y, 0), min(r, width), min(b, height)


def target(rows, *names):
    for name in names:
        choices = []
        for row in rows:
            value = label(row)
            # Android WebView can merge the example title and description.
            example = name == "Video shelf" and value.startswith("video shelf")
            if (value != name.lower() and not example) or row.get("enabled") == "false":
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


def find(name, hit=True):
    for attempt in range(14):
        nodes = snapshot()
        app = [n for n in nodes if n.get("package") == PKG]
        if name == "Connect agent":
            permissions = [n for n in nodes if n.get("package", "").endswith(".permissioncontroller")]
            deny = target(permissions, "don't allow", "don’t allow", "deny")
            later = target(app, "later") if any("copy from old nostalgia?" in label(n) for n in app) else None
            if deny is not None or later is not None:
                tap(deny if deny is not None else later)
                continue
        if not hit and any(name.lower() in label(n) for n in app):
            return app
        node = target(app, name)
        if node is not None:
            x, y, r, b = bounds(node)
            if hit and attempt < 9 and (y + b) / 2 > height * .87:
                scroll()
                continue
            if hit:
                tap(node)
            return app
        if attempt in (2, 6, 10):
            print("Waiting for", name, "foreground packages", sorted({n.get("package", "") for n in nodes}), flush=True)
        if app and attempt >= 1:
            if name == "Agent workshop" and target(app, "Connect agent") is not None and attempt in (2, 6):
                tap(target(app, "Connect agent"))
            elif name not in ("Agent workshop", "Connect agent"):
                scroll(up=attempt in (7, 8, 9, 10))
    raise AssertionError("Missing " + name)


def choose_tree():
    entered = submitted = drawer = False
    for _ in range(25):
        nodes = snapshot()
        picker = [n for n in nodes if n.get("package", "").endswith(".documentsui")]
        if submitted:
            if any(n.get("package") == PKG and "choose folder" in label(n) for n in nodes):
                return
            dialog = picker + [n for n in nodes if n.get("package", "").endswith(".permissioncontroller")]
            allow = target(dialog, "allow")
            if allow is not None and any("clipsfixture" in label(n) for n in dialog):
                tap(allow)
                return
            continue
        if entered:
            # Never grant access outside the test folder.
            if any(label(n) == "within" for n in picker):
                use = target(picker, "use this folder", "select folder", "select")
                if use is not None:
                    tap(use)
                    submitted = True
            continue
        folder = target(picker, "ClipsFixture")
        if folder is not None:
            tap(folder)
            entered = True
            continue
        if drawer:
            downloads = target(picker, "Downloads", "Documents")
            if downloads is not None:
                tap(downloads)
                drawer = False
            continue
        open_drawer = target(picker, "Show roots", "Show navigation drawer", "Open navigation drawer", "Navigate up")
        if open_drawer is not None:
            tap(open_drawer)
            drawer = True
    raise AssertionError(f"DocumentsUI picker failed, entered={entered}, submitted={submitted}")


def fixtures():
    with tempfile.TemporaryDirectory() as tmp:
        clip = pathlib.Path(tmp) / "sample.mp4"
        # 0.5 seconds of synthetic solid blue MPEG-4, no audio.
        clip.write_bytes(zlib.decompress(base64.b64decode(
            "eJyNUztv1EAQHt+DRDzEoVyBhAsjXZEiBAxREN2hNFcgIR6JhKCIc7vOWfHGlndjCRpOVFBQ8QegpEEIhClzRf4"
            "ALZGSk9IgOiQKCqTwrc9HfDYgRp6b3W9nvpmd2SMi01UPQ08GgqhC2kIvi3DBJqJpN+Ic9o1gjiIy3lNjCiZpDA"
            "7qS/5pShZ3f+wGB2L7MdHLT09eJVP9++fET/HxW7K/TTQoQ8MyZCS3huv7INhDBHS4p7HbgzJ25w9+d0t+1Z4Ig"
            "hhV+yLuMZqQ6hfEfCeD9HckxqRXcd+mf0oF3wsVORtYP1Abac5qmQ15i/I/edu/C2hxpiSsyX2pjiIy3jS2ckIw"
            "z8HCEqx491lok5Z30s2FHvOj8UnsMZ73XME+6DibzOfax0iEt+nq6FikpPkyW2x0ZrKIu7lrnNyKfCsrMJZqzcf"
            "6q1SS5Xw+45nFf2mFvnSbOrCdscfMDSfuLtrz9rV5+5JtiZCvL0xEnD08xO8ql0y3iar9fv8miGuw160zKXQKrT"
            "y+WgdyEYxvdXUfns2M0hsW7Tx/SsuV2nRzCdt3E/mOIcbAqKkROjLMKtbaXFPRaBwZu65EqnRU45vViWp63UQH8"
            "rhWE1i3gNUzO4uzR7kbanxF8xRVqm6Q45iDOltM6adwT/DUajmfHzueSuSEoZ9v4Zw3elut1yrQhCb++M54POiH"
            "i35cRTuu/AK+qr86"
        )))
        for root in ("/sdcard", "/sdcard/Download", "/sdcard/Documents"):
            fixture = root + "/ClipsFixture"
            adb("shell", "mkdir", "-p", root)
            adb("shell", "mkdir", fixture)
            adb("shell", "mkdir", fixture + "/Within")
            for name in ("Ocean.mp4", "Within/River.mp4", "Within/Ignore.txt"):
                path = fixture + "/" + name
                if name.endswith(".txt"):
                    adb("shell", "touch", path)
                else:
                    adb("push", str(clip), path)
                adb("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE",
                    "-d", "file://" + path)


def start():
    adb("shell", "am", "force-stop", PKG)
    result = adb("shell", "am", "start", "-W", "-a", "android.intent.action.MAIN",
                 "-c", "android.intent.category.LAUNCHER", "-n", PKG + "/" + MAIN)
    check("Status: ok" in result, "Failed to launch Maker")
    find("Connect agent")


def device():
    global width, height
    check(any(adb("shell", "getprop", key).strip() == "1" for key in ("ro.kernel.qemu", "ro.boot.qemu")),
          "Use a fresh Android emulator only")
    check("package:" + PKG not in adb("shell", "pm", "list", "packages", PKG), "Expected fresh emulator")
    width, height = map(int, re.findall(r"(\d+)x(\d+)", adb("shell", "wm", "size"))[-1])
    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
    adb("shell", "wm", "dismiss-keyguard")
    adb("shell", "wm", "density", "285")
    fixtures()
    check("Success" in adb("install", str(APK)), "Install failed")
    start()
    find("Agent workshop", False)
    find("Video shelf")
    find("Add to Nostalgia")
    find("Choose folder")
    choose_tree()
    find("Done · 2 files", False)
    results = set()
    for name in ("Ocean.mp4", "River.mp4"):
        app = find(name, False)
        results.update(label(n) for n in app)
    check(any("within/river.mp4" in text for text in results), "No nested path")
    check(not any("ignore.txt" in text for text in results), "Text file leaked into results")
    print("PASS Android folder grant, two MP4 files, nested path and text exclusion", flush=True)
    start()
    app = find("Choose folder", False)
    check(not any(".mp4" in label(n).replace("*.mp4", "") for n in app), "Retained file rows after restart")
    find("Choose a folder to list its files here.", False)
    print("PASS tool survives restart, file list does not", flush=True)


if __name__ == "__main__":
    if sys.argv[1:] == ["download"]:
        with tempfile.TemporaryDirectory(dir=".") as tmp:
            path = pathlib.Path(tmp) / APK
            sp.check_call(["curl", "-fsS", "--retry", "3", "--max-time", "90", URL, "-o", str(path)])
            verify(path)
            path.replace(APK)
    elif sys.argv[1:] == ["device"]:
        verify(APK)
        device()
    else:
        raise SystemExit("Use download or device")
