#!/usr/bin/env python3
"""Check signed Nostalgia Maker 1.3.0 on a fresh disposable AOSP emulator.

Set NOSTALGIA_SHA256 to the verified APK hash. Run download and then device
in the same working directory. The test makes one local project, two small
synthetic folders and a JS tool, without an account or private media.
"""
import base64
import zlib
import hashlib
import json
import secrets
import shlex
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
SHA = os.getenv("NOSTALGIA_SHA256", "")
SIGNER = "f6f8e84900f3f8277e8333a43759d835109f13284176e47737d324d82b3f09c8"
VERSION, CODE = "1.3.0", "14"
PROJECT = "FixtureAlbum"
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
        check(all(key in js for key in (b"Edit snippet JSON", b"Preview JSON", b"folder-result")), "Wrong workshop")
        adapter = z.read("res/raw/agent_native_agent_js.txt")
        check(b"worker-src blob:" in z.read("res/raw/agent_index_html.txt")
              and all(k in js for k in (b"new Worker(", b"Plugins.bind(", b"Plugins.guard(")),
              "Missing sandboxed JS plugin runtime")
        check(all(k in adapter for k in (b"mediaKind", b"pathContains", b"showRatings",
                                       b"Browse matching memories", b"Show a matching memory")),
              "Missing Maker settings and actions")
        check(not any(b"SignInFixture" in z.read(f) for f in z.namelist() if f.endswith(".dex")),
              "Test account code packaged")
    print("PASS signed APK, launcher, version, offline workshop", PKG, VERSION, CODE, flush=True)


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
    print("Tap", "editor" if node.get("class", "").endswith("EditText") else label(node), flush=True)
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
            x in s for x in (PKG, " FATAL EXCEPTION", "ANR in ", "Application Not Responding")
        )][-35:], flush=True)
    except sp.SubprocessError as error:
        print("Diagnostics failed", error, flush=True)


def system_prompt(nodes):
    system = [n for n in nodes if n.get("package") in ("android", "com.android.systemui")]
    message = " ".join(label(n) for n in system).replace("’", "'")
    if "keeps stopping" in message or "has stopped" in message:
        if "nostalgia" in message:
            raise AssertionError("Android reported a Nostalgia startup crash")
    if "isn't responding" in message or "not responding" in message:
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
        if target(app, "Copy from old Nostalgia?") is not None:
            later = target(app, "Later")
            if later is not None:
                tap(later)
                continue
        if target(app, "Choose a project") is not None:
            project = target(app, PROJECT)
            if project is not None:
                tap(project)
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
                if (y + b) / 2 < height * .15 and name not in ("Connect agent", "More options", "Back to project"):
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
                check(PKG not in adb("logcat", "-b", "crash", "-d"), "Nostalgia crashed")
        if name == "Agent workshop" and attempt in (3, 8):
            button = target(app, "Connect agent")
            if button is not None:
                tap(button)
                continue
        if app and attempt >= 1 and name != "Agent workshop":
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
    # Keep each adb input command short, even on a slow AVD. Split only
    # the compact synthetic string. Verify the whole field before preview.
    for offset in range(0, len(raw), 100):
        adb("shell", "input text " + shlex.quote(raw[offset:offset+100]))
    time.sleep(.5)
    field = json_field(snapshot())
    if field is not None and field.get("text", "").startswith("{"):
        check(raw in field.get("text"), "Android altered or truncated the JSON editor input")
    ime = adb("shell", "dumpsys", "input_method")
    if "mInputShown=true" in ime or "mIsInputViewShown=true" in ime:
        adb("shell", "input", "keyevent", "KEYCODE_BACK")
    find("Preview JSON")


def choose_tree(roots):
    entered = submitted = drawer = False
    names = [folder_title for name in roots for folder_title in (("Downloads", "Download") if name == "Download" else (name,))]
    for step in range(25):
        nodes = snapshot()
        picker = [n for n in nodes if n.get("package", "").endswith(".documentsui")]
        if step in (3, 8, 14):
            print("Picker", "entered" if entered else "finding folder", "submitted" if submitted else "",
                  [label(n)[:45] for n in picker if label(n)][:15], flush=True)
        if submitted:
            if any(n.get("package") == PKG and label(n) == "show a memory" for n in nodes):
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
        # A fresh picker may open at the volume root, in Downloads, or
        # with the navigation drawer open. Avoid tapping the toolbar title.
        dirs = [n for n in picker if drawer or bounds(n)[1] > height * .13]
        directory = target(dirs, *names)
        if directory is not None:
            tap(directory)
            drawer = False
            continue
        open_drawer = target(picker, "Show roots", "Show navigation drawer", "Open navigation drawer", "Navigate up")
        if open_drawer is not None:
            tap(open_drawer)
            drawer = True
    raise AssertionError(f"DocumentsUI picker failed, entered={entered}, submitted={submitted}")


def fixtures():
    # Write in the same shell/storage namespace that created the directories.
    # A fresh Android 15 emulator may not have its shared storage mounted at
    # boot_completed, and adbd sync writes can fail even after mkdir succeeds.
    # Seed only public, user-selectable subdirectories, never the storage root.
    clip = zlib.decompress(base64.b64decode(
        "eJyNUztv1EAQHt+DRDzEoVyBhAsjXZEiBAxREN2hNFcgIR6JhKCIc7vOWfHGlndjCRpOVFBQ8QegpEEIhClzRf4"
        "ALZGSk9IgOiQKCqTwrc9HfDYgRp6b3W9nvpmd2SMi01UPQ08GgqhC2kIvi3DBJqJpN+Ic9o1gjiIy3lNjCiZpDA"
        "7qS/5pShZ3f+wGB2L7MdHLT09eJVP9++fET/HxW7K/TTQoQ8MyZCS3huv7INhDBHS4p7HbgzJ25w9+d0t+1Z4Ig"
        "hhV+yLuMZqQ6hfEfCeD9HckxqRXcd+mf0oF3wsVORtYP1Abac5qmQ15i/I/edu/C2hxpiSsyX2pjiIy3jS2ckIw"
        "z8HCEqx491lok5Z30s2FHvOj8UnsMZ73XME+6DibzOfax0iEt+nq6FikpPkyW2x0ZrKIu7lrnNyKfCsrMJZqzcf"
        "6q1SS5Xw+45nFf2mFvnSbOrCdscfMDSfuLtrz9rV5+5JtiZCvL0xEnD08xO8ql0y3iar9fv8miGuw160zKXQKrT"
        "y+WgdyEYxvdXUfns2M0hsW7Tx/SsuV2nRzCdt3E/mOIcbAqKkROjLMKtbaXFPRaBwZu65EqnRU45vViWp63UQH8"
        "rhWE1i3gNUzO4uzR7kbanxF8xRVqm6Q45iDOltM6adwT/DUajmfHzueSuSEoZ9v4Zw3elut1yrQhCb++M54POiH"
        "i35cRTuu/AK+qr86"
    ))
    encoded = base64.b64encode(clip).decode("ascii")
    expected = hashlib.sha256(clip).hexdigest()
    # A valid one-pixel PNG. Its duplicate lets path and media type
    # select a strict subset of the folder independently.
    png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    image_hash = hashlib.sha256(base64.b64decode(png)).hexdigest()
    ready = []
    for attempt in range(10):
        for root in ("Download", "Documents"):
            folder = "/sdcard/" + root + "/ClipsFixture"
            # No host paths or external text are interpolated. The base64
            # payload is a half-second of solid blue video without audio.
            command = (
                f"set -e; mkdir -p {folder}/Within; cd {folder}; "
                f"printf '%s' '{encoded}' | base64 -d > Ocean.mp4; "
                "cat Ocean.mp4 > Within/River.mp4; "
                f"printf '%s' '{png}' | base64 -d > Cabin.png; "
                "cat Cabin.png > Within/Stone.png; "
                "echo ignore > Within/Ignore.txt; "
                "test -s Within/Ignore.txt; sha256sum Ocean.mp4 Within/River.mp4 Cabin.png Within/Stone.png"
            )
            try:
                report = adb("shell", command)
            except sp.SubprocessError:
                continue
            if [line.split()[0] for line in report.splitlines() if line.strip()] != [expected, expected, image_hash, image_hash]:
                print("Could not verify fixture", root, flush=True)
                continue
            ready.append(root)
            for name in ("Ocean.mp4", "Within/River.mp4", "Cabin.png", "Within/Stone.png", "Within/Ignore.txt"):
                try:
                    adb("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE",
                        "-d", "file://" + folder + "/" + name)
                except sp.SubprocessError:
                    # ExternalStorageProvider can enumerate the files directly.
                    print("Media scan unavailable for", root, flush=True)
                    break
        if ready:
            print("PASS verified synthetic files on Android in", ready, flush=True)
            return ready
        print("Waiting for Android shared storage, attempt", attempt + 1, flush=True)
        time.sleep(2)
    raise AssertionError("Could not create verified files in Download or Documents")


def start():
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
        check(PKG not in adb("logcat", "-b", "crash", "-d"), "Nostalgia crashed on launch")
        if not attempt:
            print("Allowing emulator launcher to settle before relaunch", flush=True)
            time.sleep(3)
    find("New project", False, exact=True)


def create_project(roots):
    find("New project")
    rows = find("Project title", False)
    fields = [n for n in rows if n.get("class", "").endswith("EditText")]
    check(len(fields) == 1, "Expected just the project title field")
    tap(fields[0])
    adb("shell", "input", "text", PROJECT)
    ime = adb("shell", "dumpsys", "input_method")
    if "mInputShown=true" in ime or "mIsInputViewShown=true" in ime:
        adb("shell", "input", "keyevent", "KEYCODE_BACK")
    find("Save")
    find(PROJECT, False, exact=True)
    find("Choose phone folder")
    choose_tree(roots)
    find("Show a memory", False, exact=True)
    print("PASS native Maker project and user-selected test folder", flush=True)


def tool(seed):
    # The worker creates both native action buttons and a computed label.
    code = ("if(event.id==='step')state.n+=7;return['score'+state.n,"
            "{type:'button',id:'step',label:'Compute'},"
            "{type:'action',action:'browse'},{type:'action',action:'play'}]")
    return {"title": "Selection", "place": "home",
            "options": {"mediaKind": "photo", "pathContains": "within/",
                        "hasComment": False, "showRatings": True, "showPath": True, "memoryOrder": "name"},
            "blocks": [{"type": "plugin", "key": "math", "init": {"n": seed}, "code": code}]}


def filtered():
    rows = find("1–1 of 1", False, exact=True)
    check(not any(label(n) in ("ocean.mp4", "river.mp4", "cabin.png") for n in rows),
          "A non-matching file appeared")
    find("Stone.png", False, exact=True)


def unfiltered():
    find("1–4 of 4", False, exact=True)
    for name in ("Cabin.png", "Ocean.mp4", "River.mp4", "Stone.png"):
        find(name, False, exact=True)


def exercise():
    roots = fixtures()
    start()
    create_project(roots)
    find("Connect agent")
    find("Agent workshop", False)
    seed = 100000 + secrets.randbelow(900000)
    initial, updated = "score" + str(seed), "score" + str(seed + 7)
    enter_json(tool(seed))
    find(initial, False, exact=True)
    find("Add to Nostalgia")
    find("Memory tools", False, exact=True)
    find(initial, False, exact=True)
    find("Compute")
    find(updated, False, exact=True)
    print("PASS JS worker rendered both preview and installed tool, handled a tap and calculated a new value", flush=True)

    find("Browse matching memories")
    filtered()
    find("Pause memory filters and order")
    unfiltered()
    find("Resume memory filters and order")
    filtered()
    print("PASS native album action, nested path, media filter, pause and resume", flush=True)

    # Return to the same project. The tool should now appear directly, without the editor.
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    find("Connect agent")
    find(updated, False, exact=True)
    find("Show a matching memory")
    find("Within/Stone.png", False, exact=True)
    find("Another memory", False, exact=True)
    find("More options")
    find("Rate memory")
    find("5 stars")
    find("5 ★", False)
    print("PASS worker opened a matching native memory and user assigned a private rating", flush=True)
    time.sleep(2)

    # Launch from home to test the native project chooser, too.
    start()
    find("Connect agent")
    find(updated, False, exact=True)
    find("Browse matching memories")
    filtered()
    find("5 ★", False)
    print("PASS folder access, worker state, active filters, project choice and rating survived restart", flush=True)

    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    find("Connect agent")
    find(updated, False, exact=True)
    find("Connect agent")
    find("Agent workshop", False)
    find("Undo")
    find("Restored. Tap Undo again", False)
    time.sleep(2)
    start()
    find("Open project")
    find("Browse memories")
    unfiltered()
    print("PASS Undo persisted across restart and restored all four media items", flush=True)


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
    try:
        exercise()
    except Exception:
        diagnostics()
        raise
    finally:
        adb("shell", "am", "force-stop", PKG)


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
