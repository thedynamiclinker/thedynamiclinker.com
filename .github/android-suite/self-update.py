"""Test the published Cloud launcher and the persistent welcome line on Android."""
import importlib.util
import json
from pathlib import Path
import time

spec = importlib.util.spec_from_file_location("suite", Path(__file__).with_name("cloud-upgrade.py"))
suite = importlib.util.module_from_spec(spec)
spec.loader.exec_module(suite)
adb, cloud, device, tmp = suite.adb, suite.CLOUD, suite.device, suite.TMP
proof = { "taps": device.report["taps"]}


def homepage():
    adb("shell","am","force-stop",cloud)
    started = adb("shell","am","start","-W","-n",cloud + "/com.thedynamiclinker.yhwh.cloud.BoxActivity")
    assert "Status: ok" in started, started
    edit = suite.find_control("Edit welcome line")
    return edit


def contains(text):
    def scan():
        nodes = suite.gui()
        return any(text in n.get(attr,"") for n in nodes if n.get("package")==cloud for attr in ("text","content-desc"))
    return scan


def check_home():
    edit = homepage()
    nodes = suite.gui()
    default = "I left a light on in the wilderness."
    assert contains(default)(), [device.name(n) for n in nodes]
    suite.tap(edit)
    entry = device.wait_for(lambda: device.match(suite.gui(), {cloud}, lambda n:n.get("class")=="android.widget.EditText"), "editable one-liner")
    suite.tap(entry)
    adb("shell", "input", "keycombination", "113", "29")
    adb("shell", "input", "keyevent", "KEYCODE_DEL")
    line = "The test light is on."
    adb("shell","input","text",line.replace(" ","%s"))
    suite.tap(suite.find_control("Save welcome line"))
    device.wait_for(contains(line),"saved one-liner")
    homepage()
    device.wait_for(contains(line),"one-liner after cold restart")
    suite.tap(suite.find_control("Browse files"))
    device.wait_for(contains("Horeb"),"opening the existing local notebook")
    proof["welcome"] = {"initial":default,"edited":line,"survivedColdRestart":True,"browseFiles":True}
    

def main():
    assert adb("shell", "getprop", "ro.kernel.qemu") == "1" or adb("shell", "getprop", "ro.boot.qemu") == "1"
    adb("root")
    adb("wait-for-device")
    assert adb("shell", "id", "-u") == "0"
    adb("shell", "wm", "size", "720x1280")
    adb("shell", "wm", "density", "230")
    assert cloud not in device.installed()
    path = tmp / "cloud-115.apk"
    adb("install", path)
    assert device.version(cloud) == 115
    suite.package_bytes(cloud, device.file_hash(path))
    proof.update(installed=device.version(cloud), sha256=device.file_hash(path),
                 device=adb("shell", "getprop", "ro.build.fingerprint"))
    check_home()


try:
    main()
finally:
    print(json.dumps(proof), flush=True)
    (tmp / "cloud-self-update-proof.json").write_text(json.dumps(proof, indent=2))
