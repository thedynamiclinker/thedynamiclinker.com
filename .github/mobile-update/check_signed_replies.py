"""Replay UI regressions on the actual eight APK JS assets before publishing."""
from pathlib import Path
from html.parser import HTMLParser
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import zipfile

APP_FILES = {
    "mobile": ("yhwh-mobile.apk", "YHWH Mobile"),
    "weather": ("weather.apk", "YHWH Weather"),
    "health": ("yhwh-health.apk", "YHWH Health"),
    "cloud": ("yhwh-cloud.apk", "YHWH Cloud"),
    "board": ("weboard.apk", "We Board"),
    "ancestral": ("ancestral.apk", "Ancestral"),
    "optimal": ("optimal.apk", "Optimal"),
    "nostalgia": ("nostalgia.apk", "Nostalgia Maker"),
}


class Result(HTMLParser):
    def __init__(self):
        super().__init__()
        self.receipt = None

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "output" and values.get("id") == "result":
            self.receipt = json.loads(values["data-receipt"])


def run(apk_dir, suite_dir, chrome, receipts, runtime_checks=None):
    ledger = {}
    with tempfile.TemporaryDirectory(prefix="mutable-signed-") as temp:
        root = Path(temp)
        extracted = root / "assets"
        extracted.mkdir()
        driver = (suite_dir / "sparse_reply_cases.cjs").read_text() + "\n" + (suite_dir / "chrome_replies.js").read_text()
        for app, (filename, title) in APP_FILES.items():
            apk = apk_dir / filename
            with zipfile.ZipFile(apk) as archive:
                matches = [s for s in archive.namelist() if s.endswith("/workshop.js") or s.endswith("/agent_workshop_js.txt")]
                if len(matches) != 1:
                    raise RuntimeError(f"{filename}: expected one workshop editor, found {matches}")
                source = archive.read(matches[0])
            (extracted / (app + ".js")).write_bytes(source)
            args = json.dumps([source.decode(), app, title]).replace("<", "\\u003c")
            page = root / (app + ".html")
            html = "<!doctype html><meta charset=utf-8><body><output id=result></output><script>\n" + driver + """
const result=document.getElementById('result');
try{result.dataset.receipt=JSON.stringify({pass:true,checked:checkInChrome(...ARGUMENTS)})}
catch(e){result.dataset.receipt=JSON.stringify({pass:false,error:e.stack})}
</script>"""
            page.write_text(html.replace("...ARGUMENTS", "..." + args))
            browser = subprocess.run([chrome, "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
                                      "--allow-file-access-from-files", "--user-data-dir=" + str(root / ("profile-"+app)),
                                      "--dump-dom", page.as_uri()], capture_output=True, text=True, timeout=45)
            if browser.returncode:
                raise RuntimeError(f"{filename}: Chromium exited {browser.returncode}: {browser.stderr[-600:]}")
            parsed = Result()
            parsed.feed(browser.stdout)
            proof = parsed.receipt
            if not proof or not proof.get("pass"):
                raise RuntimeError(f"{filename}: editor UI regression: {proof}")
            ledger[app] = {"file": filename, "sha256": hashlib.sha256(apk.read_bytes()).hexdigest(),
                           "editor_sha256": hashlib.sha256(source).hexdigest(), "browser": proof["checked"]}
            print(f"{filename}: exact packaged editor, button, mutation, reopen, and rollback passed", flush=True)
        subprocess.run(["node",str(suite_dir / "verify_replies.cjs"),str(extracted),"--sparse"],check=True)
        if runtime_checks:
            subprocess.run(["node",str(runtime_checks),"--chrome",*map(str,sorted(extracted.glob("*.js")))],check=True,
                           env={**os.environ,"CHROME_BIN":chrome})
    if receipts:
        receipts.write_text(json.dumps(ledger,indent=2)+"\n")
    return ledger


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--apk-dir",type=Path,default=os.environ.get("SIGNED_APK_DIR"))
    parser.add_argument("--receipt",type=Path)
    parser.add_argument("--runtime-check",type=Path)
    args=parser.parse_args()
    if not args.apk_dir:
        parser.error("Set SIGNED_APK_DIR or --apk-dir.")
    bin=os.environ.get("CHROME_BIN") or shutil.which("google-chrome") or shutil.which("chromium")
    if not bin:
        parser.error("Install Google Chrome or set CHROME_BIN.")
    run(args.apk_dir,Path(__file__).resolve().parent,bin,args.receipt,args.runtime_check)
