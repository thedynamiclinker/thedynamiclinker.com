#!/usr/bin/env python3
"""Drive the simulator build through native HID and read the visible WebKit board counters."""
import argparse
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import time

ROOT = Path(os.environ["RUNNER_TEMP"])
WORK = ROOT / "touchris-smoke"
EVIDENCE = ROOT / "touchris-ios-evidence"
EVIDENCE.mkdir(exist_ok=True)
DEVICE = (WORK / "device-id").read_text().strip()
AXE = str(WORK / "AXe-Final-20250601-143647" / "axe")
OCR = str(WORK / "read-screen")
BUNDLE = "org.ld0.lanternduel"
BASE = "https://ld0.org/yhwh/ios/touchris-2/"
CODE = re.compile(r"[A-HJ-NP-Z2-9]{8}")


def call(*args, timeout=35):
    return subprocess.run(args, capture_output=True, text=True, check=True, timeout=timeout).stdout.strip()


def sim(*args):
    return call("xcrun", "simctl", *args)


def capture(name):
    path = EVIDENCE / (name + ".png")
    sim("io", DEVICE, "screenshot", str(path))
    return path


def tap(x, y):
    call(AXE, "tap", "-x", str(x), "-y", str(y), "--udid", DEVICE)


def locate(image, label):
    result = subprocess.run([OCR, str(image), label], text=True, capture_output=True, timeout=20)
    if result.returncode == 0:
        coordinates = result.stdout.strip().split()
        if len(coordinates) == 2 and all(v.isdecimal() for v in coordinates):
            return coordinates
    return None


def word(label, name, *, click=False, seconds=60, allow_dialogs=()):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        image = capture(name)
        coordinates = locate(image, label)
        if coordinates:
            if click:
                tap(*coordinates)
            return
        # Handle the simulator's first Safari launch and the OS app-link confirmation.
        for dialog in allow_dialogs:
            button = locate(image, "=" + dialog)
            if button:
                tap(*button)
                break
        time.sleep(1)
    raise AssertionError(f"Timed out waiting for {label!r} in {name}")


def accessibility():
    tree = call(AXE, "describe-ui", "--udid", DEVICE, timeout=20)
    # AXe uses JSON for the accessibility tree; log lines can precede it on some releases.
    for match in re.finditer(r"(?m)^\s*[\[{]", tree):
        try:
            data, _ = json.JSONDecoder().raw_decode(tree, match.end() - 1)
            return data
        except ValueError:
            pass
    raise ValueError("No simulator accessibility tree")


def display():
    global display_file
    if display_file is None:
        container = Path(sim("get_app_container", DEVICE, BUNDLE, "data"))
        display_file = container / "tmp" / "touchris-display.json"
    try:
        state = json.loads(display_file.read_text())
        if 0 <= time.time() - state["time"] <= 3:
            return state
    except (FileNotFoundError, ValueError, KeyError):
        pass
    return {}


display_file = None


def board_counts(state):
    labels = [state.get(key, "") for key in ("mine", "rival")]
    values = [re.match(name + r" playfield,\s*(\d+) pairs? placed", label, re.I)
              for name, label in zip(("Your", "Rival"), labels)]
    if all(values):
        return tuple(int(v.group(1)) for v in values)


def hit(state, point):
    x, y = (round(n + offset) for n, offset in zip(point, state["origin"]))
    tap(x, y)


def press(action):
    state = display()
    point = state.get("controls", {}).get(action)
    if not point:
        raise AssertionError(f"No visible {action} control in foreground")
    hit(state, point)


def navigation(action, name, *, click=False, seconds=45):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        state = display()
        point = state.get("navigation", {}).get(action)
        if state.get("gameLoaded") and point:
            capture(name)
            if click:
                hit(state, point)
            return True
        time.sleep(.4)
    capture(name + "-missing")
    print(f"Missing {action} in {name}: {display()}", flush=True)
    return False


def home():
    # Simulator services can report boot complete before the first WebKit page paints.
    # A new app process retries the ordinary bundled entry. Reboot only during preflight.
    for attempt in range(3):
        if navigation("solo", f"home-{attempt}", seconds=25):
            return
        if attempt == 0:
            sim("terminate", DEVICE, BUNDLE)
            sim("launch", DEVICE, BUNDLE)
        if attempt == 1:
            call("xcrun", "simctl", "shutdown", DEVICE, timeout=80)
            call("xcrun", "simctl", "bootstatus", DEVICE, "-b", timeout=280)
            sim("launch", DEVICE, BUNDLE)
    raise AssertionError("No playable native home screen after relaunch and simulator restart")


def wait_counts(fn, description, timeout):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        try:
            last = board_counts(display())
            if last is not None and fn(*last):
                return last
        except (subprocess.SubprocessError, ValueError) as exc:
            last = str(exc)
        time.sleep(.5)
    raise AssertionError(f"{description}; last board state {last}")


def host(path):
    assert navigation("human", "versus-human", click=True), "No versus-human menu"
    assert navigation("create", "create", click=True), "No native Create control"
    assert navigation("copy", "copy-invite", click=True), "No native copyable invitation"
    for _ in range(8):
        url = sim("pbpaste", DEVICE)
        if url.startswith(BASE + "?room="):
            code = url.removeprefix(BASE + "?room=")
            if CODE.fullmatch(code):
                path.write_text(code + "\n")
                return
        time.sleep(1)
    raise AssertionError("Native clipboard did not contain a valid shared room link")


def confirm_safari_open(image):
    # Vision can return the two inline UIKit actions together as "Cancel Open".
    # Cancel fixes the action row. The trailing action on this iPhone Pro is Open.
    cancel = locate(image, "Cancel")
    if not cancel or not locate(image, "Open in"):
        return False
    with image.open("rb") as png:
        png.seek(16)
        width = struct.unpack(">I", png.read(4))[0]
    tap(round(.85 * width / 3), int(cancel[1]))
    return True


def join(code):
    if not CODE.fullmatch(code):
        raise ValueError("Invalid room code")
    # Shared links open in Safari; the link in the web invitation opens the installed app.
    sim("openurl", DEVICE, BASE + "?room=" + code)
    word("Open in TouchRis 2", "safari-invitation", click=True, seconds=85,
         allow_dialogs=("Continue", "Not Now", "Start Browsing", "Use Safari"))
    # Only the foreground native app writes this state, taken from its visible join field.
    deadline = time.monotonic() + 65
    while time.monotonic() < deadline:
        if display().get("invite") == code:
            capture("native-prefilled-invitation")
            break
        image = capture("native-confirmation")
        confirm_safari_open(image)
        time.sleep(.4)
    else:
        raise AssertionError("The native app did not display the exact shared code from Safari")
    assert navigation("accept", "accept-invite", click=True), "No native Join room control"


def local_modes():
    home()
    assert navigation("solo", "single-player-menu", click=True), "No single-player control"
    deadline = time.monotonic() + 20
    dropped = False
    while time.monotonic() < deadline:
        state = display()
        if state.get("mine") and not state.get("rival"):
            point = state.get("controls", {}).get("drop")
            if point and not dropped:
                hit(state, point)
                dropped = True
            elif dropped and re.search(r"playfield, [1-9]\d* pairs? placed", state["mine"], re.I):
                capture("single-player")
                break
        time.sleep(.15)
    else:
        raise AssertionError("Expected a single visible playfield that accepts drops")
    leave()
    for attempt in range(1, 5):
        home()
        assert navigation("computer", "computer-menu", click=True), "No versus-computer control"
        deadline = time.monotonic() + 10
        own = None
        while time.monotonic() < deadline:
            state = display()
            point = state.get("controls", {}).get("drop")
            counts = board_counts(state)
            if point and counts:
                own = counts[0]
                # The click must precede screenshots: Fox can win in a few seconds.
                hit(state, point)
                break
            if "main-menu" in state.get("navigation", {}):
                break
            time.sleep(.06)
        if own is not None:
            try:
                mine, theirs = wait_counts(lambda a, b: a > own and b >= 1,
                                           "Player drop and computer turn", 17)
                print(f"iOS versus-computer board {own} -> {mine}; opponent placed {theirs}.", flush=True)
                capture("practice-boards")
                break
            except AssertionError as error:
                print(f"Computer match attempt {attempt}: {error}", flush=True)
        if "main-menu" not in display().get("navigation", {}):
            raise AssertionError(f"The running computer round did not accept the hard drop: {display()}")
        capture(f"early-practice-finish-{attempt}")
        print(f"Computer match attempt {attempt} ended before the controls were tested; starting fresh.", flush=True)
        sim("terminate", DEVICE, BUNDLE)
        sim("launch", DEVICE, BUNDLE)
    else:
        raise AssertionError("Computer matches ended before the user and Fox could both act in four attempts")
    sim("terminate", DEVICE, BUNDLE)
    sim("launch", DEVICE, BUNDLE)
    home()


def play():
    own, rival = wait_counts(lambda *_: True, "Expected two native playfields", 120)
    # Tap the visible controls at their rendered locations, distributing the three pairs.
    for action in ("left", "drop", "right", "drop", "right", "drop"):
        press(action)
    placed, replicated = wait_counts(lambda a, b: a >= own + 3 and b >= 3,
                                      "Hard drops or rival snapshots did not arrive", 60)
    print(f"iOS board {own} -> {placed} pairs; rival {rival} -> {replicated}.")
    capture("mixed-match-" + str(time.time_ns()))


def leave():
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        state = display()
        options = state.get("navigation", {})
        if "human" in options:
            capture("returned-home")
            return
        for action in ("main-menu", "leave", "pause"):
            if action in options:
                hit(state, options[action])
                break
        time.sleep(.5)
    raise AssertionError("Could not return to the game menu after a mixed match")


parser = argparse.ArgumentParser()
sub = parser.add_subparsers(dest="command", required=True)
sub.add_parser("host").add_argument("path", type=Path)
sub.add_parser("join").add_argument("code")
sub.add_parser("play")
sub.add_parser("local")
sub.add_parser("leave")
args = parser.parse_args()
try:
    if args.command == "host":
        host(args.path)
    elif args.command == "join":
        join(args.code)
    elif args.command == "local":
        local_modes()
    elif args.command == "play":
        play()
    else:
        leave()
except Exception:
    try:
        capture("failure")
        (EVIDENCE / "failure-display.json").write_text(json.dumps(display(), ensure_ascii=False))
        (EVIDENCE / "failure-accessibility.json").write_text(json.dumps(accessibility(), ensure_ascii=False))
    except Exception as evidence_error:
        print(f"Could not save all simulator diagnostics: {evidence_error}", file=sys.stderr)
    raise
