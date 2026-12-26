"""Publish the canonical, already-signed YHWH Mobile APK to its existing Worker."""
import importlib
import json
from pathlib import Path
import os
import time
import urllib.request

android = importlib.import_module("android-previews")
config = json.loads(Path(".github/android-suite/baseline.json").read_text())["mobile"]
name = config["file"]
url = android.HOST + name
alias = url.replace("thedynamiclinker.com", "ld0.org")
apk = android.TEMP / name
previous = android.TEMP / "previous-mobile.apk"


def check(apk_path):
    package, code = android.metadata(apk_path)
    if package != config["package"] or android.certificate(apk_path) != config["signer"]:
        raise ValueError("APK does not match the original YHWH Mobile package and signer")
    return code


def retire_fork_route():
    # The hub now redirects the old download URL. Remove the more-specific binding.
    base = "https://api.cloudflare.com/client/v4"
    headers = {"Authorization": "Bearer " + os.environ["CLOUDFLARE_API_TOKEN"]}

    def api(path, method="GET"):
        request = urllib.request.Request(base + path, headers=headers, method=method)
        with urllib.request.urlopen(request, timeout=30) as response:
            data = json.load(response)
        if not data["success"]:
            raise RuntimeError("Could not update the legacy download route")
        return data["result"]

    zone, = api("/zones?name=thedynamiclinker.com")
    routes = "/zones/" + zone["id"] + "/workers/routes"
    for route in api(routes):
        if route["pattern"] == "thedynamiclinker.com/yhwh/android/yhwh-mobile-mix.apk*":
            if route.get("script") != "yhwh-apk-mobile-mix":
                raise ValueError("Another Worker owns the old download URL")
            api(routes + "/" + route["id"], "DELETE")


def publish():
    code = check(apk)
    android.run(android.tools("zipalign"), "-c", "4", apk)
    digest = android.sha(apk)
    for host_url in (alias, url):
        current = android.fetch(host_url, previous)
        old_code = check(previous)
        if code < old_code or (code == old_code and current != digest):
            raise ValueError("Refusing to replace a newer or different release")
    if current != digest:
        android.run("python3", "publisher/bin/publish-apk", "--name", "yhwh-apk-mobile", "--", apk, url)
    for attempt in range(18):
        if all(android.fetch(host + "?release=" + digest, previous) == digest for host in (url, alias)):
            break
        if attempt == 17:
            raise RuntimeError("Both downloads must match the tested APK")
        time.sleep(5)
    retire_fork_route()
    print(f"Verified {config['package']} version code {code}, SHA-256 {digest}")


if __name__ == "__main__":
    publish()
