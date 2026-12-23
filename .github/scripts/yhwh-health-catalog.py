"""Publish only the existing unlisted Android catalog, retaining all downloads."""
import json, os, re, subprocess, tempfile, time
from pathlib import Path
URL = "https://thedynamiclinker.com/yhwh/android/mobile/"
page = Path("site/yhwh/android/mobile/index.html").read_text()
def fetch():
    return subprocess.check_output(["curl","-fsSL","--max-time","45","--retry","3",URL], text=True)
def links(html):
    return set(re.findall(r'href=["\'](/yhwh/android/[^"\']+\.apk)["\']',html))
old = fetch()
def current(html):
    return "/yhwh/android/yhwh-health-2.apk" in links(html) and '<strong>YHWH Health<small>' in html and 'download="yhwh-health.apk"' in html
if current(old):
    print("YHWH Health is already listed on the live catalog.")
    raise SystemExit(0)
if not links(old) or not links(old).issubset(links(page)):
    raise SystemExit("Existing live entries differ from source; refusing to replace them.")
with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"]) as directory:
    root = Path(directory)
    (root / "worker.mjs").write_text("const page="+json.dumps(page)+";\nexport default {async fetch(request){const url=new URL(request.url);if(url.pathname!=='/yhwh/android/mobile/')return new Response('Not found',{status:404});return new Response(request.method==='HEAD'?null:page,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}})}};\n")
    (root / "wrangler.json").write_text(json.dumps({"name":"yhwh-android-catalog","main":"worker.mjs","compatibility_date":"2026-12-07","workers_dev":False,"preview_urls":False,"routes":[{"pattern":"thedynamiclinker.com/yhwh/android/mobile/*","zone_name":"thedynamiclinker.com"}]}))
    subprocess.run([os.environ["ROOT_WRANGLER"],"deploy","--config",str(root / "wrangler.json")],check=True,cwd=root)
for _ in range(15):
    try:
        live = fetch()
        if links(page).issubset(links(live)) and current(live):
            print("Verified the unlisted Android catalog lists YHWH Health and retains the other downloads.")
            break
    except subprocess.CalledProcessError: pass
    time.sleep(5)
else: raise SystemExit("Catalog not yet verified")
