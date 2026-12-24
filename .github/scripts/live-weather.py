"""Exercise the published Weather APK on a fresh Android emulator with internet access."""
import importlib.util
from pathlib import Path
import re
import time

spec = importlib.util.spec_from_file_location("auto_weather", Path(__file__).with_name("auto-weather.py"))
avd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(avd)


def dismiss_stuck_launcher(read_nodes):
    def read():
        nodes = read_nodes()
        for _ in range(3):
            system = [n for n in nodes if n.get("package") == "android"]
            if not any("quickstep" in n.get("text", "").casefold() and
                       "responding" in n.get("text", "").casefold() for n in system):
                break
            button = avd.lookup(system, "Close app")
            if button is None:
                break
            print("Dismissing the fresh emulator's stalled launcher", flush=True)
            avd.tap(button)
            time.sleep(1)
            nodes = read_nodes()
        return nodes
    return read


def forecast(city):
    deadline = time.monotonic() + 70
    retried = False
    while time.monotonic() < deadline:
        rows = avd.snapshot()
        for node in rows:
            text = node.get("text", "")
            if re.fullmatch(r"-?\d+°", text):
                print(f"PASS current forecast for {city}: {text}", flush=True)
                return
        retry = avd.lookup(rows, "Try again")
        if retry is not None:
            if retried:
                break
            time.sleep(3)
            avd.tap(retry)
            retried = True
        time.sleep(1)
    avd.overview(rows)
    raise AssertionError(f"No current temperature was displayed for {city}")


def select_city():
    avd.find("Change city", hit=True)
    rows = avd.find("Choose a city")
    field = next(n for n in rows if n.get("class", "").endswith("EditText"))
    avd.tap(field)
    avd.shell("input", "text", "Auckland")
    if re.search("m(InputShown|IsInputViewShown)=true", avd.shell("dumpsys", "input_method")):
        avd.shell("input", "keyevent", "KEYCODE_BACK")
    avd.find("Search", hit=True)
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        rows = avd.snapshot()
        option = next((n for n in rows if n.get("class", "").endswith("Button")
                       and n.get("text", "").split("\n")[0].casefold() == "auckland"
                       and "new zealand" in n.get("text", "").casefold()), None)
        if option is not None:
            avd.tap(option)
            avd.find("Auckland")
            print("PASS live city search returned and selected Auckland, New Zealand", flush=True)
            return
        if avd.lookup(rows, "Search unavailable. Try again.") is not None:
            break
    avd.overview(rows)
    raise AssertionError("The live geocoder did not return Auckland, New Zealand")


def main():
    avd.verify()
    avd.check(any(avd.shell("getprop", key) == "1" for key in ("ro.kernel.qemu", "ro.boot.qemu")),
              "A disposable emulator is required")
    packages = avd.shell("pm", "list", "packages").splitlines()
    avd.check("package:" + avd.PKG not in packages, "A fresh Weather install is required")
    avd.wake()
    avd.shell("settings", "put", "system", "screen_off_timeout", "900000")
    avd.width, avd.height = map(int, re.findall(r"(\d+)x(\d+)", avd.shell("wm", "size"))[-1])
    avd.dump_all = dismiss_stuck_launcher(avd.dump_all)
    avd.check("Success" in avd.adb("install", str(avd.APK)), "APK installation failed")
    time.sleep(3)
    try:
        avd.prepare_location()
        avd.start()
        avd.automatic()
        forecast("the simulated San Francisco location")
        select_city()
        avd.manual()
        forecast("Auckland, New Zealand")
        avd.start()
        avd.find("Auckland")
        avd.manual()
        forecast("the restored Auckland selection")
        avd.find("Use my location", hit=True)
        avd.automatic()
        forecast("the restored San Francisco location")
    except Exception:
        avd.diagnostics()
        raise
    finally:
        avd.shell("am", "force-stop", avd.PKG)
        for provider in reversed(avd.PROVIDERS):
            avd.provider("remove-test-provider", provider)


if __name__ == "__main__":
    main()
