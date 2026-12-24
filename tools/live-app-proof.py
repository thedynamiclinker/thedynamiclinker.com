#!/usr/bin/env python3
"""Verify one live after-install change per app on a connected Android runtime.

Run: python3 live-app-proof.py
Resume: run the same command again from the same directory.
Requires Python 3.9+, Android platform-tools, and a running Android emulator.
When multiple Android runtimes are attached, select one with ANDROID_SERIAL.
Each prompt goes to the account connected inside that app. Apply with ChatGPT
installs its generated standalone tool and leaves it available on the Android runtime.
The JSON journal records the app version, editor fingerprint, test label and progress.
"""
import argparse
import hashlib
import tempfile
import zipfile
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET

# Every proof uses only the generated tool's private state.
APPS = {
    "mobile": ("org.rootenterprise.yhwhmobile", "ParentPath", "home/notes", "home",
               "Start with home/notes. On the button strip the last path component."),
    "weather": ("com.thedynamiclinker.yhwh.weather.agent", "DegreesC", "20", "25",
                "Start at 68 F. Calculate Celsius. On the button add 9 F and recalculate."),
    "board": ("org.weboard.ime.preview", "WordCount", "2", "5",
              "Start with red blue. Count words. On the button append bright green east and recount."),
    "cloud": ("com.thedynamiclinker.yhwh.cloud.preview", "QueueMiB", "0.75", "1.25",
              "Start with 768 KiB. Display MiB. On the button add a 512 KiB transfer."),
    "health": ("com.thedynamiclinker.yhwh.health.mobile", "MilePace", "12", "9",
               "With 36 minutes and 3 miles calculate minutes per mile. On the button add one mile and recalculate."),
    "ancestral": ("org.rootenterprise.ancestral", "YearAge", "35", "45",
                  "Use an imaginary birth year of 1990. Show age in 2025. On the button advance ten years."),
    "optimal": ("com.thedynamiclinker.optimal", "WarpEnds", "28", "42",
                "A repeat is seven warp ends. Start with four repeats. On the button add two repeats and recalculate total ends."),
    "nostalgia": ("org.rootenterprise.nostalgia.maker", "VideoFrame", "60", "105",
                  "At 30 frames per second show the frame at 2 seconds. On the button advance 1.5 seconds and recalculate."),
}
JOURNAL = Path("mobile-proof-results.json")
# Identify the candidate by the bytes installed in the emulator, independent of signing.
CANDIDATE_EDITOR = {'ancestral': '949de025e33a8fcddb8b5beb415bf640025f75945ce303bafc8178fc9f10de98', 'board': '41a6e9dc9098cd1ce065990906b63f61e90e1e0ef864c831af37619eaa2a4d3c', 'cloud': '76d05752a1ef3a5ad5c7cef31dde25f8b5ad335246b719d49357455d2b646389', 'health': '329e3b17c4f99cab10aa6811df58372171b82f8dcbc9e7c240ccd56ca7288d91', 'mobile': '916dce79458aa6e780033cdcaacfa0426b6cbf5ad4becd29f085d829a492ed05', 'nostalgia': 'b41da19ec6c08cff84d8da0bc1f2f4e108f77d391ce0a7fbfbe0a8aec0e5a9dd', 'optimal': 'b51fafdb75f29490e9b12fd702ff72999f45246c6fe720d6e1551472893a7cd3', 'weather': 'd61f9251b4d26711a0e99784d3b8098a2e7d7d05a60f086a5bf07e1c127416c0'}
CANDIDATE_VERSION = {
    "mobile": ("1.10.2", "21"), "weather": ("2.3.1", "15"), "board": ("1.11.1", "115"),
    "cloud": ("2.5.1", "109"), "health": ("2.3.1", "17"), "ancestral": ("0.12.1", "17"),
    "optimal": ("1.8.1", "21"), "nostalgia": ("1.3.1", "15"),
}


def adb(*args, timeout=25):
    try:
        result = subprocess.run(["adb", *args], text=True, capture_output=True, timeout=timeout)
    except FileNotFoundError:
        raise RuntimeError("Install Android platform-tools and put adb on PATH.") from None
    if result.returncode:
        raise RuntimeError("ADB could not reach the Android runtime or complete the command. Check adb devices and ANDROID_SERIAL.")
    return result.stdout


def command(*args):
    return adb("shell", shlex.join(list(args)))


def read_ui(package):
    # The device streams its current view directly to stdout. It keeps no dump file.
    raw = adb("exec-out", "uiautomator", "dump", "/dev/tty")
    start = raw.find("<?xml")
    end = raw.rfind("</hierarchy>")
    if start < 0 or end < 0:
        return []
    return [n for n in ET.fromstring(raw[start:end+len("</hierarchy>")]).iter("node")
            if n.get("package") == package and n.get("enabled") == "true"]


def center(n):
    bounds = list(map(int, re.findall(r"-?\d+", n.get("bounds", ""))))
    if len(bounds) == 4 and bounds[2] > bounds[0] and bounds[3] > bounds[1]:
        return (bounds[0]+bounds[2])//2, (bounds[1]+bounds[3])//2


def find(nodes, text=None, suffix=None, widget=None):
    for n in nodes:
        if not center(n) or (widget and not n.get("class", "").endswith(widget)):
            continue
        fields = (n.get("text"), n.get("content-desc"), n.get("hint"))
        rid = n.get("resource-id", "").split("/")[-1]
        if suffix and rid != suffix:
            # Some WebViews expose only the HTML label, some expose the HTML id.
            # Permit the exact label and widget type as a fallback for a missing id.
            ask_label = (suffix == "ws-ask" and widget == "EditText"
                         and "What would you like to change?" in fields)
            if rid or not (ask_label or (text and widget and text in fields)):
                continue
        if text and text not in fields:
            continue
        if text or suffix:
            return n
    return None


def agent_entry(nodes, editor):
    # Enter a native agent screen. Once on its tools home, only open the
    # workshop when looking for the editor, so saved tools remain visible.
    if find(nodes, "Agent workshop") is not None:
        return None
    button = find(nodes, suffix="agent-connect")
    if button is not None:
        return button if editor else None
    for n in nodes:
        if center(n) and any(v.strip().splitlines()[0].casefold() in
                            ("connect agent", "agent connected", "talk to yhwh")
                            for v in (n.get("text", ""), n.get("content-desc", "")) if v.strip()):
            return n
    return None


def current_editor(name, package):
    paths = [s.removeprefix("package:") for s in command("pm", "path", package).splitlines()
             if s.startswith("package:") and s.endswith("/base.apk")]
    if len(paths) != 1:
        raise RuntimeError("Could not identify this app's installed base APK")
    path = "res/raw/agent_workshop_js.txt" if name == "nostalgia" else (
        "assets/workshop.js" if name in ("ancestral", "optimal") else "assets/agent/workshop.js")
    with tempfile.TemporaryDirectory() as tmp:
        apk = Path(tmp) / "base.apk"
        adb("pull", paths[0], str(apk), timeout=90)
        with zipfile.ZipFile(apk) as files:
            return hashlib.sha256(files.read(path)).hexdigest()


def tap(node):
    x, y = center(node)
    command("input", "tap", str(x), str(y))


def seek(package, label, msg, seconds, suffix=None, widget=None, allow_navigation=None):
    print(msg, flush=True)
    deadline = time.monotonic() + seconds
    opened_at = None
    while time.monotonic() < deadline:
        nodes = read_ui(package)
        n = find(nodes, label, suffix, widget)
        if n is not None:
            return n
        if allow_navigation and (opened_at is None or time.monotonic() - opened_at > 5):
            launch = agent_entry(nodes, allow_navigation == "editor")
            if launch is not None:
                tap(launch)
                opened_at = time.monotonic()
        time.sleep(.55)
    raise RuntimeError("Could not verify the visible control: " + (label or suffix))


def open_app(package):
    command("am", "start", "-W", "-a", "android.intent.action.MAIN",
            "-c", "android.intent.category.LAUNCHER", "-p", package)


def save(journal):
    tmp = JOURNAL.with_suffix(".tmp")
    tmp.write_text(json.dumps(journal, indent=2) + "\n")
    os.replace(tmp, JOURNAL)


def execute(name, journal, manual, installed):
    package, unit, before, after, rule = APPS[name]
    version_info = command("dumpsys", "package", package)
    match = re.search(r"^\s*versionName=([^\s]+)", version_info, re.M)
    code_match = re.search(r"^\s*versionCode=(\d+)", version_info, re.M)
    if not match or not code_match:
        raise RuntimeError("App is missing for the current Android user.")
    entry = journal.setdefault(name, {"label": unit + secrets.token_hex(2).upper(), "stage": "new"})
    version, label = match[1], entry["label"]
    editor_hash = current_editor(name, package)
    candidate = ((version, code_match[1]) == CANDIDATE_VERSION[name] and editor_hash == CANDIDATE_EDITOR[name])
    if not candidate and not installed:
        raise RuntimeError("The installed editor differs from this candidate. Use --installed to test that installed version separately")
    if entry.get("editor_sha256", editor_hash) != editor_hash:
        raise RuntimeError("Installed editor changed since this test began")
    if entry["stage"] != "new" and "editor_sha256" not in entry:
        raise RuntimeError("This older journal lacks the editor fingerprint needed to resume safely")
    entry.update(editor_sha256=editor_hash, candidate_editor=candidate, version_code=code_match[1])
    if entry.get("version", version) != version:
        raise RuntimeError("App version changed. Keep this journal and use a fresh directory for the new version.")
    entry["version"] = version
    save(journal)
    stage = entry["stage"]
    if stage == "persisted":
        print(name, version, stage)
        return
    action = "Try" + label
    initial = label + "=" + before
    result = label + "=" + after
    prompt = (f"Create a home tool titled {label} using one plugin block, no native actions or options. "
              f"{rule} Name its button {action}. Display {label}= followed by the answer, no spaces or units. Persist state.")
    open_app(package)
    if stage == "new":
        print(f"\n{name} {version}. Open Connect agent in the emulator. Connect your usual account if asked.")
        field = seek(package, None, "Waiting for the app's empty request box.", 150, "ws-ask", "EditText", "editor")
        if find(read_ui(package), "What would you like to change?") is None:
            raise RuntimeError("Open the new-tool editor. An existing tool may be selected")
        showing_hint = field.get("showing-hint") == "true"
        if not showing_hint and field.get("text", "").strip() not in ("", field.get("hint", "")):
            # Some Android WebViews expose their placeholder as the field text.
            # Verify empty in the emulator before we type into an ambiguous field.
            if input("Check the request field. Is the request box empty and ready for a NEW tool? [y/N] ").lower() != "y":
                raise RuntimeError("Kept the current draft")
        if find(read_ui(package), suffix="ws-new") is not None:
            raise RuntimeError("An existing snippet is open for editing. Tap New first")
        if manual:
            print(prompt)
            input("Enter that prompt in the emulator, then press Return here before submitting: ")
        else:
            tap(field)
            focused = find(read_ui(package), suffix="ws-ask", widget="EditText")
            if focused is None or focused.get("focused") != "true":
                raise RuntimeError("Could not confirm the focused request field")
            command("input", "text", prompt.replace(" ", "%s"))
        nodes = read_ui(package)
        field = find(nodes, suffix="ws-ask", widget="EditText")
        if field is None or field.get("text") != prompt:
            raise RuntimeError("The request field did not contain the exact proof. No request was sent.")
        if re.search(r"m(InputShown|IsInputViewShown)=true", command("dumpsys", "input_method")):
            command("input", "keyevent", "KEYCODE_BACK")
        button = seek(package, "Apply with ChatGPT", "Scroll to Apply with ChatGPT if needed.", 90, "ws-apply-chat", "Button")
        if find(read_ui(package), suffix="ws-new") is not None:
            raise RuntimeError("An existing snippet is open for editing. Tap New first")
        # Journal before tapping. An interrupted run must never repeat a paid request.
        entry["stage"] = stage = "submitted"
        save(journal)
        tap(button)
    if stage == "submitted":
        button = seek(package, action, f"Waiting for the installed {action} button. Open its tools home if necessary.", 90, widget="Button", allow_navigation="home")
        rows = read_ui(package)
        if (find(rows, "Agent workshop") is not None or find(rows, suffix="ws-install") is not None
                or find(rows, "Preview first", widget="Button") is not None):
            raise RuntimeError("The generated tool is still in a preview. Review it in the emulator before continuing")
        if find(rows, initial) is None:
            raise RuntimeError("The generated button exists, but the initial value was not verified.")
        entry["stage"] = stage = "tapping"
        save(journal)
        verified = find(rows, action, widget="Button")
        if verified is None:
            raise RuntimeError("The installed action is no longer visible")
        tap(verified)
    if stage == "tapping":
        seek(package, result, "Checking that the generated button actually did the calculation.", 60)
        entry["stage"] = stage = "worked"
        save(journal)
    if stage == "worked":
        command("am", "force-stop", package)
        open_app(package)
        seek(package, result, f"Open the saved tool in {name} to confirm its value after restart.", 120, allow_navigation="home")
        entry["stage"] = "persisted"
        save(journal)
        print(f"PASS {name} {version} · {result} survived restart. Undo is available in My snippets.")


def install_candidates(names):
    base = Path(__file__).resolve().parent
    manifest = json.loads((base / "candidates.json").read_text())
    candidates = {}
    for name in names:
        entry = manifest[name]
        filename = entry["file"]
        if not re.fullmatch(r"[a-z0-9-]+[.]apk", filename):
            raise RuntimeError("Unexpected APK filename in the local kit")
        version, code = CANDIDATE_VERSION[name]
        if (entry["version"], str(entry["code"]), entry["package"]) != (version, code, APPS[name][0]):
            raise RuntimeError("Kit metadata does not match this test")
        path = base / "apks" / filename
        if hashlib.sha256(path.read_bytes()).hexdigest() != entry["sha256"]:
            raise RuntimeError("Damaged or incomplete APK: " + filename)
        candidates[name] = path
    for name, path in candidates.items():
        package = APPS[name][0]
        current = command("dumpsys", "package", package)
        match = re.search(r"^\s*versionCode=(\d+)", current, re.M)
        target = int(CANDIDATE_VERSION[name][1])
        if match and int(match[1]) > target:
            raise RuntimeError(name + " has a newer build. Kept the newer version.")
        if match and int(match[1]) == target and current_editor(name, package) == CANDIDATE_EDITOR[name]:
            print("Already installed:", name)
            continue
        print("Installing", name, CANDIDATE_VERSION[name][0], flush=True)
        reply = adb("install", "-r", str(path), timeout=180)
        if "Success" not in reply.splitlines():
            raise RuntimeError("Android did not confirm installation of " + name)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("apps", nargs="*", help="Subset: " + ", ".join(APPS))
    parser.add_argument("--installed", action="store_true", help="Also permit an older installed editor; the journal distinguishes it from the candidate")
    parser.add_argument("--type-manually", action="store_true", help="Type or paste each displayed prompt yourself")
    parser.add_argument("--install-candidates", action="store_true",
                        help="Install the eight signed APK updates from this kit before testing")
    args = parser.parse_args()
    if args.install_candidates and args.installed:
        parser.error("Choose the kit builds or existing builds")
    names = list(dict.fromkeys(args.apps or APPS))
    if any(n not in APPS for n in names):
        parser.error("Unknown app")
    if adb("get-state").strip() != "device":
        raise SystemExit("Select a running emulator with ANDROID_SERIAL.")
    if args.install_candidates:
        install_candidates(names)
    journal = json.loads(JOURNAL.read_text()) if JOURNAL.exists() else {}
    failures = []
    for n in names:
        try:
            execute(n, journal, args.type_manually, args.installed)
        except (RuntimeError, subprocess.TimeoutExpired, ET.ParseError, EOFError, KeyError, zipfile.BadZipFile) as exc:
            failures.append(n)
            print(f"{n}: {exc}. Moving on. Existing requests will not be sent again.", flush=True)
    print("Results in", JOURNAL.resolve())
    return 0 if not failures and all(journal.get(n, {}).get("stage") == "persisted" for n in names) else 1


if __name__ == "__main__":
    raise SystemExit(main())
