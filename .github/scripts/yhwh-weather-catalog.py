"""Publish only the existing unlisted Android catalog, retaining all downloads."""
import json, os, re, subprocess, tempfile, time
from pathlib import Path
URL = "https://thedynamiclinker.com/yhwh/android/mobile/"
entry = Path(".github/scripts/yhwh-weather-entry.html").read_text()
def fetch():
    return subprocess.check_output(["curl","-fsSL","--max-time","45","--retry","3",URL], text=True)
def links(html):
    return set(re.findall(r'href=["\'](/yhwh/android/[^"\']+\.apk)["\']',html))
old = fetch()
canonical = '/yhwh/android/weather.apk'
old_weather = {'/yhwh/android/yhwh-weather-2.apk', '/yhwh/android/yhwh-weather.apk'}
weather = re.compile(r'^[ \t]*<a class="apk" href="/yhwh/android/(?:yhwh-weather-2|yhwh-weather|weather)\.apk"[^>]*>.*?</a>\s*?\n', re.M | re.S)
if old.count(entry) == 1 and not old_weather.intersection(links(old)):
    print('The unlisted catalog already has the maintained YHWH Weather entry.')
    raise SystemExit(0)
base = weather.sub('', old)
anchor = '      <a class="apk" href="/yhwh/android/yhwh-cloud.apk"'
if base.count(anchor) != 1 or len(links(base)) < 5 or any(url in links(base) for url in old_weather | {canonical}):
    raise SystemExit('Unfamiliar Android catalog. Preserve other apps.')
page = base.replace(anchor, entry + anchor)
if links(page) != (links(old) - old_weather) | {canonical} or page.count(entry) != 1:
    raise SystemExit("Unexpected change to the Android links.")
if fetch() != old:
    raise SystemExit("Catalog changed during release. Recheck the latest copy.")
with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"]) as directory:
    root = Path(directory)
    (root / "worker.mjs").write_text("const page="+json.dumps(page)+";\nexport default {async fetch(request){const url=new URL(request.url);if(url.pathname!=='/yhwh/android/mobile/')return new Response('Not found',{status:404});return new Response(request.method==='HEAD'?null:page,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}})}};\n")
    (root / "wrangler.json").write_text(json.dumps({"name":"yhwh-android-catalog","main":"worker.mjs","compatibility_date":"2026-12-07","workers_dev":False,"preview_urls":False,"routes":[{"pattern":"thedynamiclinker.com/yhwh/android/mobile/*","zone_name":"thedynamiclinker.com"}]}))
    subprocess.run([os.environ["ROOT_WRANGLER"],"deploy","--config",str(root / "wrangler.json")],check=True,cwd=root)
for _ in range(15):
    try:
        live = fetch()
        if links(page).issubset(links(live)) and live.count(entry) == 1 and not old_weather.intersection(links(live)):
            print("Verified the unlisted Android catalog lists YHWH Weather and retains the other downloads.")
            break
    except subprocess.CalledProcessError: pass
    time.sleep(5)
else: raise SystemExit("Catalog not yet verified")
