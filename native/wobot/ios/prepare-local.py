"""Adapt Mobile Dive 1.0 (45) to the existing Wobot identity, then audit the device build."""
from pathlib import Path
import plistlib
import re
import sys

BUNDLE = "org.ld0.wobot"
# Public Apple App ID prefix. The unsigned Xcode job cannot infer it from signing.
GROUP = "BZA6CQQ28U." + BUNDLE + ".Controls"
VERSION, BUILD = "1.0.1", "46"
ORIGIN = "io.github.pallavag.skydive.live"


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def adapt(repo):
    ios = repo / "iOS"
    project = ios / "project.yml"
    yml = project.read_text()
    require(yml.count("PRODUCT_BUNDLE_IDENTIFIER: " + ORIGIN) == 3 and
            yml.count("DiveControlGroup:") == 2 and
            'CURRENT_PROJECT_VERSION: "45"' in yml, "Unexpected Mobile Dive project")
    yml = yml.replace(ORIGIN, BUNDLE).replace("Mobile Dive", "Wobot")
    yml = yml.replace('CURRENT_PROJECT_VERSION: "45"', f'CURRENT_PROJECT_VERSION: "{BUILD}"')
    yml = yml.replace("UIUserInterfaceStyle: Light", "UIUserInterfaceStyle: Dark")
    # SpeechAnalyzer and LiveVoice consume microphone samples locally. The
    # upstream WebRTC client, Objective-C shim and its SDK are unnecessary.
    yml = yml.replace("      - framework: WebRTC.xcframework\n        embed: true\n        codeSign: true\n", "")
    require("WebRTC.xcframework" not in yml, "Unexpected WebRTC reference")
    for file in ("SoloAudio.h", "SoloAudio.m"):
        (ios / "App" / file).unlink()
    bridge = ios / "App/Bridge.h"
    bridge.write_text("// Modified by LD for local audio.\n" + bridge.read_text().replace('#include "SoloAudio.h"\n', ""))
    prepare = repo / "Tools/prepare.sh"
    script = prepare.read_text().replace("bash Tools/prepare-media.sh", 'mkdir -p "$repo/build/SDK"')
    script = script.replace('ln -sfn "$repo/build/SDK/WebRTC.xcframework" "$src/WebRTC.xcframework"\n', "")
    require("WebRTC" not in script and "prepare-media.sh" not in script, "Unexpected media build")
    prepare.write_text(script)
    yml = re.sub(r"(?m)^        NSCameraUsageDescription: .*\n", "", yml)
    yml = yml.replace("MARKETING_VERSION: '1.0'", "MARKETING_VERSION: '" + VERSION + "'")
    yml = re.sub(r"(?m)^        DiveControlGroup: .+$", "        DiveControlGroup: " + GROUP, yml)
    strings = {
        "NSLocalNetworkUsageDescription": "Pair Wobot with this iPhone for on-device taps and typing.",
        "NSMicrophoneUsageDescription": "Wobot listens for spoken instructions on this iPhone while a session is active.",
        "NSSpeechRecognitionUsageDescription": "Turn spoken instructions into text on this iPhone.",
        "NSScreenCaptureUsageDescription": "Wobot processes the shared screen on this iPhone so it can find and use controls.",
    }
    for key in strings:
        yml = re.sub(r"(?m)^        " + key + r": .*\n", "", yml)
    anchor = "        NSSupportsLiveActivities: true\n"
    require(yml.count(anchor) == 1, "Unexpected Wobot application properties")
    yml = yml.replace(anchor, anchor + "".join(
        f"        {key}: {value}\n" for key, value in strings.items()) +
        "        CFBundleURLTypes:\n"
        "          - CFBundleURLName: org.ld0.wobot\n"
        "            CFBundleURLSchemes: [wobot]\n")
    project.write_text(yml)

    for folder in ("App", "Controls", "Route", "Native"):
        for path in (ios / folder).rglob("*"):
            if path.suffix not in {".swift", ".rs", ".m"}:
                continue
            source = path.read_text()
            branded = source.replace(ORIGIN, BUNDLE).replace("Mobile Dive", "Wobot")
            if branded != source:
                path.write_text("// Modified for Wobot by LD. Original credits in Wobot-NOTICE.txt.\n" + branded)
    # Keep all original resource licenses and include the complete upstream notices.
    (ios / "App/Wobot-NOTICE.txt").write_text(
        "Wobot for iPhone by LD. Adapted from Mobile Dive 1.0 (45).\n"
        "https://github.com/PallavAg/mobile-dive/tree/bef38f141ced1b81f2e3dc215d571140e64e5d50\n"
        "Changes include local-only setup, privacy controls, identity and distribution.\n\n"
        + (repo / "NOTICE").read_text() + "\n" + (repo / "LICENSE").read_text())


def verify(app):
    def info(bundle):
        data = plistlib.loads((bundle / "Info.plist").read_bytes())
        require(data["CFBundleShortVersionString"] == VERSION and data["CFBundleVersion"] == BUILD
                and data["CFBundleSupportedPlatforms"] == ["iPhoneOS"]
                and (bundle / data["CFBundleExecutable"]).is_file(), "Unexpected device target")
        return data

    main = info(app)
    require(not any(app.rglob("WebRTC.framework")) and "NSCameraUsageDescription" not in main,
            "Unexpected call framework or camera permission")
    require(main["CFBundleIdentifier"] == BUNDLE and main["CFBundleDisplayName"] == "Wobot"
            and main["DiveControlGroup"] == GROUP and {"screen-capture", "audio"} <= set(main["UIBackgroundModes"]),
            "Check Wobot identity, screen capture and keychain")
    plugins = list((app / "PlugIns").glob("*.appex"))
    extensions = {item["CFBundleIdentifier"]: item for item in map(info, plugins)}
    require(len(plugins) == 2 and set(extensions) == {BUNDLE + ".Controls", BUNDLE + ".route"}
            and extensions[BUNDLE + ".Controls"]["DiveControlGroup"] == GROUP, "Check Wobot extensions")
    require((app / "Wobot-NOTICE.txt").is_file() and (app / "Assets.car").is_file(),
            "Missing Wobot resources")
    require(not any(app.rglob("*.mobileprovision")), "Unexpected provisioning profile in unsigned app")
    print(f"Verified Wobot {VERSION} ({BUILD}), local tunnel and Control Center extension.")


if __name__ == "__main__":
    if sys.argv[1:] and sys.argv[1] == "--verify" and len(sys.argv) == 3:
        verify(Path(sys.argv[2]))
    elif len(sys.argv) == 2:
        adapt(Path(sys.argv[1]))
    else:
        raise SystemExit("Use prepare-local.py UPSTREAM or prepare-local.py --verify WOBOT_APP")
