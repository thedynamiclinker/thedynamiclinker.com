"""Publish only the existing unlisted Android catalog, retaining all downloads."""
import json, os, re, subprocess, tempfile, time
from pathlib import Path
URL = "https://thedynamiclinker.com/yhwh/android/mobile/"
def fetch():
    return subprocess.check_output(["curl","-fsSL","--max-time","45","--retry","3",URL], text=True)
def links(html):
    return set(re.findall(r'href=["\'](/yhwh/android/[^"\']+\.apk)["\']',html))
old = fetch()
previous = '/yhwh/android/yhwh-health-2.apk'
canonical = '/yhwh/android/yhwh-health.apk'
def current(html):
    return (html.count('href="' + canonical + '"') == 1 and previous not in links(html)
            and '<strong>YHWH Health<small>' in html and 'download="yhwh-health.apk"' in html)
if current(old):
    print('Verified the canonical YHWH Health link on the live catalog.')
    raise SystemExit(0)
# Change only this href. Other APKs may have been published since checkout.
page = old.replace('href="' + previous + '"', 'href="' + canonical + '"')
if not current(page) or links(page) != (links(old) - {previous}) | {canonical}:
    raise SystemExit('Unexpected catalog change.')
if fetch() != old:
    raise SystemExit('Catalog changed during deployment. Read the current copy again.')
with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"]) as directory:
    root = Path(directory)
    (root / "worker.mjs").write_text("const page="+json.dumps(page)+";\nexport default {async fetch(request){const url=new URL(request.url);if(url.pathname!=='/yhwh/android/mobile/')return new Response('Not found',{status:404});return new Response(request.method==='HEAD'?null:page,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}})}};\n")
    (root / "wrangler.json").write_text(json.dumps({"name":"yhwh-android-catalog","main":"worker.mjs","compatibility_date":"2026-12-07","workers_dev":False,"preview_urls":False,"routes":[{"pattern":"thedynamiclinker.com/yhwh/android/mobile/*","zone_name":"thedynamiclinker.com"}]}))
    subprocess.run([os.environ["ROOT_WRANGLER"],"deploy","--config",str(root / "wrangler.json")],check=True,cwd=root)
for _ in range(15):
    try:
        live = fetch()
        if links(page).issubset(links(live)) and current(live):
            print("Verified the CEO catalog points to yhwh-health.apk and retains every other download.")
            break
    except subprocess.CalledProcessError: pass
    time.sleep(5)
else: raise SystemExit("Catalog not yet verified")
