"""Test the previous production Cloud initiating its own upgrade via the LD0 feed."""
import importlib.util
import json
from pathlib import Path
import time

spec = importlib.util.spec_from_file_location("suite", Path(__file__).with_name("cloud-upgrade.py"))
suite = importlib.util.module_from_spec(spec)
spec.loader.exec_module(suite)
adb, cloud, device, tmp = suite.adb, suite.CLOUD, suite.device, suite.TMP
proof = {"before": 113, "taps": device.report["taps"]}


def main():
    assert adb("shell", "getprop", "ro.kernel.qemu") == "1" or adb("shell", "getprop", "ro.boot.qemu") == "1"
    adb("root")
    adb("wait-for-device")
    assert adb("shell", "id", "-u") == "0"
    adb("shell", "wm", "size", "720x1280")
    adb("shell", "wm", "density", "230")
    assert cloud not in device.installed()
    adb("install", tmp / "cloud-113.apk")
    assert device.version(cloud) == 113
    suite.mark(cloud)
    proof["device"] = adb("shell", "getprop", "ro.build.fingerprint")
    due = time.monotonic()+900
    while True:
        suite.fetch(device.FEED, tmp / "live.json")
        release = next(r for r in json.loads((tmp / "live.json").read_text())["apps"] if r["packageName"] == cloud)
        if release["versionCode"] > 113:
            break
        assert time.monotonic() < due, "Release not yet in LD0 index"
        time.sleep(10)
    suite.launch()
    suite.tap(suite.find_control("Update All"))
    limit = time.monotonic()+220
    while device.version(cloud) != release["versionCode"]:
        assert time.monotonic() < limit, [device.name(n) for n in suite.gui()]
        nodes = suite.gui()
        source = device.match(nodes, device.SYSTEM_SETTINGS, lambda n: n.get("checkable") == "true")
        if source is not None:
            assert any("allow" in s.casefold() or "install unknown" in s.casefold() for s in device.known_labels(nodes, device.SYSTEM_SETTINGS))
            if source.get("checked") == "false":
                suite.tap(source)
                device.wait_for(lambda: device.match(suite.gui(), device.SYSTEM_SETTINGS, lambda n:n.get("checked")=="true") is not None, "source grant")
            adb("shell","input","keyevent","BACK")
            continue
        confirm = device.match(nodes, device.SYSTEM_INSTALLERS, lambda n: device.name(n).casefold() in {"update","install","continue","next","ok"})
        if confirm is not None:
            proof["session"] = suite.session_details({cloud:release["versionCode"]})
            suite.tap(confirm)
            continue
        finish = suite.control(nodes, "Finish update")
        if finish is not None:
            suite.tap(finish)
        time.sleep(1)
    assert device.installer(cloud) == cloud, device.installer(cloud)
    suite.check_marker(cloud)
    suite.package_bytes(cloud, release["sha256"])
    suite.launch()
    status = device.wait_for(lambda: device.match(suite.gui(),{cloud},lambda n: "no updates available" in device.name(n).casefold()), "new Cloud reporting no remaining updates")
    proof.update(after=device.version(cloud), installer=device.installer(cloud), retained="Horeb/Upgrade-proof.md", sha256=release["sha256"], status=device.name(status))


try:
    main()
finally:
    print(json.dumps(proof), flush=True)
    (tmp / "cloud-self-update-proof.json").write_text(json.dumps(proof, indent=2))
