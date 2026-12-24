#!/usr/bin/env python3
"""Run one live after-install change per connected Android app over USB.

Run: python3 live-app-proof.py
Resume: run the same command again from the same directory.
Requires Python 3.9+, Android platform-tools on PATH, and one unlocked phone.
No app installation, account access outside the app, settings changes or uploads.
The JSON journal contains package version, test label and pass/fail stages only.
"""
import argparse
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET

# Each example requires freshly generated behavior and a persisted calculation.
APPS = {
    "mobile": ("org.rootenterprise.yhwhmobile", "Bookmarks", 3),
    "weather": ("com.thedynamiclinker.yhwh.weather.agent", "RainDays", 2),
    "board": ("org.weboard.ime.preview", "WordSets", 5),
    "cloud": ("com.thedynamiclinker.yhwh.cloud.preview", "Transfers", 4),
    "health": ("com.thedynamiclinker.yhwh.health.mobile", "WalkMinutes", 7),
    "ancestral": ("org.rootenterprise.ancestral", "FamilyVisits", 2),
    "optimal": ("com.thedynamiclinker.optimal", "WeaveRows", 6),
    "nostalgia": ("org.rootenterprise.nostalgia.maker", "Memories", 3),
}
JOURNAL = Path("mobile-proof-results.json")


def adb(*args, timeout=25):
    try:
        result = subprocess.run(["adb", "-d", *args], text=True, capture_output=True, timeout=timeout)
    except FileNotFoundError:
        raise RuntimeError("Install Android platform-tools and put adb on PATH.") from None
    if result.returncode:
        raise RuntimeError("ADB needs one unlocked, USB-authorized Android phone.")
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


def find(nodes, text=None, suffix=None):
    for n in nodes:
        if center(n) and ((suffix and n.get("resource-id", "").split("/")[-1] == suffix)
                          or (text and text in (n.get("text"), n.get("content-desc")))):
            return n
    return None


def tap(node):
    x, y = center(node)
    command("input", "tap", str(x), str(y))


def seek(package, label, msg, seconds, suffix=None):
    print(msg, flush=True)
    deadline = time.monotonic() + seconds
    opened_at = None
    while time.monotonic() < deadline:
        nodes = read_ui(package)
        n = find(nodes, label, suffix)
        if n is not None:
            return n
        if suffix == "ws-ask" and (opened_at is None or time.monotonic() - opened_at > 6):
            launch = find(nodes, "Connect agent")
            if launch is not None:
                tap(launch)
                opened_at = time.monotonic()
        time.sleep(.55)
    raise RuntimeError("Could not verify the visible control: " + label)


def open_app(package):
    command("am", "start", "-W", "-a", "android.intent.action.MAIN",
            "-c", "android.intent.category.LAUNCHER", "-p", package)


def save(journal):
    tmp = JOURNAL.with_suffix(".tmp")
    tmp.write_text(json.dumps(journal, indent=2) + "\n")
    os.replace(tmp, JOURNAL)


def execute(name, journal, manual):
    package, unit, step = APPS[name]
    version_info = adb("shell", "dumpsys package " + package + " | grep -m1 '^[[:space:]]*versionName=' || true")
    match = re.search(r"^\s*versionName=([^\s]+)", version_info, re.M)
    if not match:
        raise RuntimeError("App is missing for the connected phone user.")
    entry = journal.setdefault(name, {"label": unit + secrets.token_hex(2).upper(), "stage": "new"})
    version, label = match[1], entry["label"]
    if entry.get("version", version) != version:
        raise RuntimeError("App version changed. Keep this journal and use a fresh directory for the new version.")
    entry["version"] = version
    save(journal)
    stage = entry["stage"]
    if stage == "persisted":
        print(name, version, stage)
        return
    action = "Add" + label
    initial = label + "=11"
    result = label + "=" + str(11 + step)
    prompt = (f"Add a home plugin titled {label}. Show exactly {initial} initially. "
              f"Button {action} adds {step} to the saved number. Keep the label and equals sign.")
    open_app(package)
    if stage == "new":
        print(f"\n{name} {version}. Open Connect agent on your phone. Connect your usual account if asked.")
        field = seek(package, "Change request", "Waiting for the app's empty request box.", 150, "ws-ask")
        showing_hint = field.get("showing-hint") == "true"
        if not showing_hint and field.get("text", "").strip() not in ("", field.get("hint", "")):
            # Some Android WebViews expose their placeholder as the field text.
            # Verify empty on the phone before we type into an ambiguous field.
            if input("Check your phone. Is the request box empty and ready for a NEW tool? [y/N] ").lower() != "y":
                raise RuntimeError("Kept the current draft")
        if find(read_ui(package), suffix="ws-new") is not None:
            raise RuntimeError("An existing snippet is open for editing. Tap New first")
        if manual:
            print(prompt)
            input("Enter that prompt on the phone, then press Return here before tapping Apply: ")
        else:
            tap(field)
            command("input", "text", prompt.replace(" ", "%s"))
        nodes = read_ui(package)
        field = find(nodes, suffix="ws-ask")
        if field is None or field.get("text") != prompt:
            raise RuntimeError("The request field did not contain the exact proof. No request was sent.")
        if re.search(r"m(InputShown|IsInputViewShown)=true", command("dumpsys", "input_method")):
            command("input", "keyevent", "KEYCODE_BACK")
        button = seek(package, "Apply with ChatGPT", "Scroll to Apply with ChatGPT if needed.", 90)
        if find(read_ui(package), suffix="ws-new") is not None:
            raise RuntimeError("An existing snippet is open for editing. Tap New first")
        # Journal before tapping. An interrupted run must never repeat a paid request.
        entry["stage"] = stage = "submitted"
        save(journal)
        tap(button)
    if stage == "submitted":
        button = seek(package, action, f"Waiting for the new {action} button. Open My tools if needed.", 150)
        if find(read_ui(package), initial) is None:
            raise RuntimeError("The generated button exists, but the initial value was not verified.")
        entry["stage"] = stage = "tapping"
        save(journal)
        tap(button)
    if stage == "tapping":
        seek(package, result, "Checking that the generated button actually did the calculation.", 60)
        entry["stage"] = stage = "worked"
        save(journal)
    if stage == "worked":
        command("am", "force-stop", package)
        open_app(package)
        seek(package, result, f"Open the saved tool in {name} to confirm its value after restart.", 120)
        entry["stage"] = "persisted"
        save(journal)
        print(f"PASS {name} {version} · {result} survived restart. Undo is available in My snippets.")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("apps", nargs="*", help="Subset: " + ", ".join(APPS))
    parser.add_argument("--type-manually", action="store_true", help="Type or paste each displayed prompt yourself")
    args = parser.parse_args()
    names = list(dict.fromkeys(args.apps or APPS))
    if any(n not in APPS for n in names):
        parser.error("Unknown app")
    if adb("get-state").strip() != "device":
        raise SystemExit("Connect one USB-authorized device.")
    journal = json.loads(JOURNAL.read_text()) if JOURNAL.exists() else {}
    for n in names:
        try:
            execute(n, journal, args.type_manually)
        except (RuntimeError, subprocess.TimeoutExpired, ET.ParseError, EOFError) as exc:
            print(f"{n}: {exc}. Moving on. Existing requests will not be sent again.", flush=True)
    print("Results in", JOURNAL.resolve())


if __name__ == "__main__":
    main()
