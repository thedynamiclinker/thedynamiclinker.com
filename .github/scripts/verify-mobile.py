"""Verify the unlisted Android downloads without publishing or using credentials."""
import collections
import hashlib
import html.parser
import json
import os
from pathlib import Path
import re
import subprocess as sp
import tempfile
from urllib.parse import urljoin, urlparse
import zipfile

APPS = json.loads(Path(__file__).with_suffix(".json").read_text())
NAMES = {"yhwh-mobile": "mobile", "yhwh-health": "health", "yhwh-cloud": "cloud", "weboard": "board"}
HOSTS = ("thedynamiclinker.com", "ld0.org")
BASE = "/yhwh/android/"


def check(ok, message):
    if not ok:
        raise ValueError(message)


class Links(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        href = dict(attrs).get("href")
        if tag == "a" and href:
            self.links.append(href)


def fetch(url, target):
    effective = sp.check_output([
        "curl", "--fail", "--silent", "--show-error", "--location", "--max-redirs", "4",
        "--proto", "=https", "--retry", "3", "--max-time", "100", "--output", target,
        "--write-out", "%{url_effective}", url
    ], text=True)
    check(urlparse(effective).netloc in HOSTS, "Unexpected redirect on " + url)
    return effective


def catalog(host, tmp):
    page = tmp / (host + ".html")
    url = fetch("https://" + host + BASE + "mobile/", page)
    links = Links()
    links.feed(page.read_text())
    paths = collections.Counter()
    for link in links.links:
        parsed = urlparse(urljoin(url, link))
        if parsed.path.endswith(".apk"):
            check(parsed.netloc in HOSTS and parsed.scheme == "https", "Off-site download")
            paths[parsed.path] += 1
    for app in APPS:
        check(paths[BASE + app + ".apk"] == 1, f"{host} missing or duplicate {app}")
    for old in ("yhwh-health-2", "yhwh-weather", "yhwh-weather-2"):
        check(not paths[BASE + old + ".apk"], f"{host} stale {old} link")
    print("PASS", host, "eight download links", flush=True)


def verify(apk, app, expected, tools, output):
    report = sp.check_output([tools / "apksigner", "verify", "--print-certs", apk], text=True)
    signers = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})$", report, re.M)
    check(signers == [expected["signer"]], "Wrong signer")
    info = sp.check_output([tools / "aapt2", "dump", "badging", apk], text=True)
    match = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", info, re.M)
    check(match and match.groups() == (expected["pkg"], str(expected["code"]), expected["version"]),
          "Wrong Android package or version")
    permissions = sp.check_output([tools / "aapt2", "dump", "permissions", apk], text=True)
    check("android.permission.ACCESS_COARSE_LOCATION" in permissions, "Missing location capability")
    with zipfile.ZipFile(apk) as archive:
        if app == "nostalgia":
            js = archive.read("res/raw/agent_workshop_js.txt")
            html = archive.read("res/raw/agent_index_html.txt")
        else:
            prefix = "assets/" if app in ("optimal", "ancestral") else "assets/agent/"
            js = archive.read(prefix + "workshop.js")
            html = archive.read(prefix + "index.html")
        check(hashlib.sha256(js).hexdigest() == expected["workshop"], "Editor differs from release source")
        check(all(key in js for key in (b"Plugins.bind", b"new Worker(", b"DeviceTools", b"ws-apply-chat")),
              "Missing plugin or chat support")
        check(b"Video shelf" not in js, "Hardcoded example still present")
        dest = output / NAMES.get(app, app)
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "workshop.js").write_bytes(js)
        (dest / "index.html").write_bytes(html)


def main():
    tools = Path(os.environ["ANDROID_HOME"]) / "build-tools" / "35.0.0"
    output = Path(os.environ["RUNNER_TEMP"]) / "workshops"
    check(len(APPS) == 8, "Expected eight releases")
    errors = []
    with tempfile.TemporaryDirectory() as root:
        tmp = Path(root)
        for host in HOSTS:
            try:
                catalog(host, tmp)
            except Exception as error:
                errors.append(f"{host}: {error}")
        for app, expected in APPS.items():
            try:
                apk = tmp / (app + ".apk")
                for host in HOSTS:
                    fetch("https://" + host + BASE + apk.name, apk)
                    with apk.open("rb") as stream:
                        actual = hashlib.file_digest(stream, "sha256").hexdigest()
                    check(actual == expected["apk"], f"{host} unexpected SHA256 {actual}")
                # Both files are byte identical, so inspect only the second copy.
                verify(apk, app, expected, tools, output)
                print("PASS both hosts", app, expected["version"], actual, flush=True)
                apk.unlink()
            except Exception as error:
                errors.append(f"{app}: {error}")
    if errors:
        raise SystemExit("\n".join(errors))
    print("PASS all eight releases and both catalogs")


if __name__ == "__main__":
    main()
