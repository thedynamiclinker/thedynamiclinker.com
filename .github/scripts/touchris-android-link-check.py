#!/usr/bin/env python3
"""Drive the installed TouchRis 2 release through its visible Android accessibility tree."""
import argparse
import os
from pathlib import Path
import re
import subprocess
import time
from xml.etree import ElementTree as ET

PACKAGE = "org.ld0.lanternduel"
GAME = "https://ld0.org/yhwh/ios/touchris-2/"
CODE = re.compile(r"[A-HJ-NP-Z2-9]{8}")
EVIDENCE = Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "touchris-android-evidence"
EVIDENCE.mkdir(parents=True, exist_ok=True)


def adb(*args, timeout=20):
    return subprocess.check_output(["adb", *args], timeout=timeout)


def screen(all_packages=False):
    # Each dump starts an accessibility session and sees the WebView's actual virtual nodes.
    adb("shell", "uiautomator", "dump", "/sdcard/touchris-ui.xml", timeout=18)
    raw = adb("exec-out", "cat", "/sdcard/touchris-ui.xml")
    xml = ET.fromstring(raw)
    nodes = [n for n in xml.iter("node") if all_packages or n.get("package") == PACKAGE]
    EVIDENCE.joinpath("last-screen.xml").write_bytes(raw)
    return nodes


def labels(node):
    return [node.get(key, "").strip() for key in ("text", "content-desc")]


def find(nodes, pattern):
    regex = re.compile(pattern, re.I)
    return next((node for node in nodes if any(regex.search(x) for x in labels(node))), None)


def wait(find_value, description, seconds=95):
    deadline = time.monotonic() + seconds
    last = ""
    while time.monotonic() < deadline:
        try:
            nodes = screen()
            value = find_value(nodes)
            if value is not None:
                return value
            last = " | ".join(x for node in nodes for x in labels(node) if x)[:1100]
        except (subprocess.SubprocessError, OSError, ET.ParseError) as err:
            last = str(err)
            if subprocess.run(["adb", "get-state"], capture_output=True, timeout=5).returncode:
                raise RuntimeError("The Android emulator disconnected") from err
        time.sleep(.3)
    raise AssertionError(f"Timed out waiting for {description}. Last visible UI: {last}")


def center(node):
    coords = list(map(int, re.findall(r"-?\d+", node.attrib["bounds"])))
    x1, y1, x2, y2 = coords
    if x2 <= x1 or y2 <= y1:
        raise AssertionError(f"Invisible control: {labels(node)}")
    return str((x1+x2)//2), str((y1+y2)//2)


def tap(node):
    adb("shell", "input", "tap", *center(node))


def control(pattern):
    return wait(lambda nodes: find(nodes, pattern), pattern)


def capture(name):
    target = EVIDENCE / f"{time.time_ns()}-{name}.png"
    target.write_bytes(adb("exec-out", "screencap", "-p"))


def read_room(nodes):
    for node in nodes:
        for label in labels(node):
            if CODE.fullmatch(label):
                return label
            found = re.search(r"[?&]room=([A-HJ-NP-Z2-9]{8})(?:$|[^A-Z2-9])", label)
            if found:
                return found[1]
    return None


def host(output):
    tap(control(r"^Play with a friend"))
    code = wait(read_room, "a native invitation code")
    url = GAME + "?room=" + code
    wait(lambda nodes: True if any(url in text for node in nodes for text in labels(node))
         else None, "the canonical public invitation link")
    capture("host-invite")
    tap(control(r"^Share invite$"))
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        windows = adb("shell", "dumpsys", "activity", "activities").decode(errors="replace")
        if any(re.search(r"(?:mResumedActivity|topResumedActivity).*ChooserActivity", line)
               for line in windows.splitlines()):
            break
        time.sleep(.3)
    else:
        raise AssertionError("The room's Share invite button did not open the Android share sheet")
    capture("share-sheet")
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    wait(lambda nodes: code if read_room(nodes) == code else None, "the same room after sharing")
    output.write_text(code + "\n")


def reverify():
    # Offline Practice intentionally interrupted Android's post-install verifier. Retry
    # its real network check rather than setting a domain state or changing user choices.
    adb("shell", "cmd", "connectivity", "airplane-mode", "disable")
    adb("shell", "svc", "wifi", "enable")
    adb("shell", "svc", "data", "enable")
    adb("shell", "pm", "verify-app-links", "--re-verify", PACKAGE)
    deadline = time.monotonic() + 75
    while time.monotonic() < deadline:
        state = adb("shell", "pm", "get-app-links", "--user", "current", PACKAGE).decode(errors="replace")
        (EVIDENCE / "domain-check.txt").write_text(state)
        if re.search(r"ld0\.org:\s*verified", state):
            break
        time.sleep(2)
    print("Android domain check: " + " | ".join(x.strip() for x in state.splitlines()
          if ".com:" in x or "ld0.org:" in x), flush=True)


def direct_custom(code):
    uri = "touchris2://room/" + code
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW",
        "-c", "android.intent.category.BROWSABLE", "-d", uri)
    native = wait(lambda nodes: find(nodes, r"^Join room$") if any(
        code in label for node in nodes for label in labels(node)) else None,
        "unqualified touchris2 invitation and exact code", seconds=35)
    capture("custom-scheme-native")
    return native


def join(code, standalone=False):
    if not CODE.fullmatch(code):
        raise ValueError("Invalid room invitation code")
    url = GAME + "?room=" + code
    intent = ["-a", "android.intent.action.VIEW", "-c", "android.intent.category.BROWSABLE", "-d", url]
    resolve = ["shell", "cmd", "package", "resolve-activity", "--brief"]
    system_handler = adb(*resolve, *intent).decode().strip()
    native_handler = adb(*resolve, *intent, "-p", PACKAGE).decode().strip()
    if PACKAGE + "/" not in native_handler:
        raise AssertionError("Installed APK did not resolve the HTTPS room intent: " + native_handler)
    association = adb("shell", "pm", "get-app-links", "--user", "current", PACKAGE).decode(errors="replace")

    def acceptance(nodes):
        owned = [n for n in nodes if n.get("package") == PACKAGE]
        return find(owned, r"^Join room$") if any(
            code in label for n in owned for label in labels(n)) else None

    # Launch the ordinary public URL first, exactly as another app would.
    adb("shell", "am", "start", "-W", *intent)
    route = "system HTTPS handler"
    deadline = time.monotonic() + 90
    control_now = None
    selected = False
    last_external = None
    while time.monotonic() < deadline:
        try:
            nodes = screen(all_packages=True)
        except (subprocess.SubprocessError, OSError, ET.ParseError):
            time.sleep(.5)
            continue
        control_now = acceptance(nodes)
        if control_now is not None:
            break
        packages = sorted(set(n.get("package", "") for n in nodes))
        external = " | ".join(x for n in nodes for x in labels(n) if x)[:900]
        if external != last_external:
            last_external = external
            with (EVIDENCE / "ordinary-url-navigation.txt").open("a") as trace:
                trace.write(str(packages) + ": " + external + "\n")
            capture("ordinary-url")
            (EVIDENCE / "ordinary-url.xml").write_bytes((EVIDENCE / "last-screen.xml").read_bytes())
        system = [n for n in nodes if n.get("package") in
                  {"android", "com.android.intentresolver", "com.google.android.intentresolver",
                   "com.android.permissioncontroller", "com.google.android.permissioncontroller"}]
        choice = find(system, r"^TouchRis 2$")
        once = find(system, r"^Just once$|^Only once$|^Just this once$|^Open$")
        if selected and once is not None and once.get("enabled") != "false":
            tap(once)
        elif choice is not None:
            capture("android-open-with")
            tap(choice)
            selected = True
            route = "TouchRis 2 selected in the Android system chooser"
        else:
            # If fresh Android gives the link to a browser, use the same visible
            # in-app link and onboarding buttons a player sees on that profile.
            browser_choice = find(system, r"^Chrome$|^WebView Browser Tester$|^WebView Shell$|^Browser$")
            browser = [n for n in nodes if n.get("package") != PACKAGE]
            handoff = find(browser, r"^Open in TouchRis 2$")
            onboarding = find(browser, r"^Use without an account$|^Continue without an account$|^Accept (?:&|and) continue$|^No thanks$|^Not now$|^Got it$")
            if handoff is not None:
                tap(handoff)
                selected = True
                route = "public web invitation opened the installed app"
            elif browser_choice is not None:
                tap(browser_choice)
                selected = True
            elif onboarding is not None:
                tap(onboarding)
        time.sleep(.4)
    if control_now is None:
        # This is the live web invitation's native handoff URI, dispatched through
        # Android's normal resolver. It has no package or activity override.
        route = "unqualified touchris2:// handoff after ordinary HTTPS"
        control_now = direct_custom(code)
    print("Android invitation reached the native game via " + route + ".", flush=True)
    (EVIDENCE / "android-app-links.txt").write_text(
        f"Successful route: {route}\nSystem handler: {system_handler}\nPackage handler: {native_handler}\n{association}")
    capture("incoming-invite")
    if standalone:
        second = "J2345678" if code != "J2345678" else "ABCD2345"
        direct_custom(second)
        print("A second unqualified native URI brought the new exact invitation into the running app.", flush=True)
    else:
        tap(control_now)


def board_count(nodes, name):
    regex = re.compile(name + r" playfield,\s*(\d+) pairs? placed", re.I)
    for node in nodes:
        for label in labels(node):
            m = regex.search(label)
            if m:
                return int(m[1])
    return None


def play(solo=False):
    def state(nodes):
        me = board_count(nodes, "Your")
        rival = board_count(nodes, "Rival")
        drop = find(nodes, r"hard drop|^drop pair$")
        return (me, rival, drop) if me is not None and rival is not None and drop is not None else None

    before, rival_before, drop = wait(state, "two native boards and hard-drop control", seconds=95 if solo else 240)
    x, y = center(drop)
    # Real touch input, with time for each pointerup to reach the game.
    adb("shell", f"input tap {x} {y}; sleep .15; input tap {x} {y}; sleep .15; input tap {x} {y}")
    mine, theirs = wait(lambda nodes: (
        (board_count(nodes, "Your"), board_count(nodes, "Rival"))
        if (board_count(nodes, "Your") or 0) >= before + 3
        and (solo or (board_count(nodes, "Rival") or 0) >= 3) else None
    ), "three placed pairs and a synchronized rival board", seconds=75)
    print(f"Android board advanced from {before} to {mine} pairs; rival from {rival_before} to {theirs}.")
    capture("practice" if solo else "mixed-match")


def leave():
    def location(nodes):
        for page, pattern in (("home", r"^Play with a friend"), ("exit", r"^Main menu$|^Back to menu$"), ("pause", r"^Match menu$|^Start.*pause game$")):
            node = find(nodes, pattern)
            if node is not None:
                return page, node
        return None

    page, button = wait(location, "match controls or Main menu")
    if page == "home":
        return
    tap(button)
    if page == "pause":
        tap(control(r"^Main menu$"))
    control(r"^Play with a friend")


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="cmd", required=True)
    for cmd in ("play", "practice", "leave"):
        commands.add_parser(cmd)
    commands.add_parser("host").add_argument("output", type=Path)
    commands.add_parser("join").add_argument("code")
    commands.add_parser("link").add_argument("code")
    args = parser.parse_args()
    if args.cmd == "host":
        host(args.output)
    elif args.cmd == "join":
        join(args.code)
    elif args.cmd == "link":
        reverify()
        join(args.code, standalone=True)
    elif args.cmd == "play":
        play()
    elif args.cmd == "leave":
        leave()
    else:
        # Cold-launch while disconnected, after both multiplayer rooms have ended.
        adb("shell", "cmd", "connectivity", "airplane-mode", "enable")
        try:
            adb("shell", "svc", "wifi", "disable")
            adb("shell", "svc", "data", "disable")
            adb("shell", "am", "force-stop", PACKAGE)
            adb("shell", "am", "start", "-W", "-n", PACKAGE + "/.LanternActivity")
            practice_button = control(r"^Practice")
            print("TouchRis home opened offline. Practice control: " + str(labels(practice_button)), flush=True)
            capture("offline-home")
            tap(practice_button)
            play(solo=True)
            leave()
            print("Returned to the native home screen after offline Practice.", flush=True)
        finally:
            if subprocess.run(["adb", "get-state"], capture_output=True, timeout=5).returncode == 0:
                adb("shell", "cmd", "connectivity", "airplane-mode", "disable")
                adb("shell", "svc", "wifi", "enable")
                adb("shell", "svc", "data", "enable")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        if subprocess.run(["adb", "get-state"], capture_output=True, timeout=5).returncode == 0:
            capture("failure")
            (EVIDENCE / "logcat.txt").write_bytes(adb("logcat", "-d", "-t", "700"))
        raise
