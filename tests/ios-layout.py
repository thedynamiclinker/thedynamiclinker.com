"""Exercise the unlisted COO page on four viewports using only local test responses."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit, unquote
import re, shutil
root=Path('site')
slugs=[s for s in re.findall(r'data-app="([^"]+)"',(root/'yhwh/ios/index.html').read_text()) if s!='yhwh-journal']
paired={'yhwh-helth','yhwh-health','we-board'}
pending=set()
builds={}
expired=set()
def intercept(route):
    u=urlsplit(route.request.url)
    if u.netloc=='yhwh-health-ios.rskottap.workers.dev' and u.path.endswith('/releases.json'):
        return route.fulfill(headers={'Access-Control-Allow-Origin':'https://ld0.org'},
          json={'apps':{'yhwh-journal':{'build':'5-r2','expires':'2099-08-18T12:00:00Z'}}})
    if u.netloc!='ld0.org':return route.abort()
    if u.path.endswith('releases.json'):
        return route.fulfill(json={'apps':{s:{'build':builds.get(s,'22-r1'),
            'expires':'2000-01-01T00:00:00Z' if s in expired else '2099-08-18T12:00:00Z'} for s in slugs if s not in pending}})
    p=root/u.path.lstrip('/')
    if p.is_dir():p=p/'index.html'
    if p.is_file():return route.fulfill(path=str(p))
    return route.abort()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=shutil.which('google-chrome') or shutil.which('chromium'))
    for width in [320,393,720,1280]:
        c=b.new_context(viewport={'width':width,'height':900})
        c.route('**/*',intercept)
        c.grant_permissions(['clipboard-read','clipboard-write'], origin='https://ld0.org')
        page=c.new_page()
        errors=[]
        page.on('pageerror', lambda e:errors.append(str(e)))
        base='https://ld0.org/yhwh/ios/'
        page.goto(base)
        assert page.locator('a[href^="itms-services:"]').count()==0
        assert page.locator('#update-all').is_hidden()
        assert page.locator('#get-wobot').is_hidden() and page.locator('#invite-copy').is_hidden()
        assert page.locator('#open-wobot').get_attribute('href')=='wobot://updates'
        assert page.locator('a.family-install[href="todo/"]').count()==len(slugs)+1
        abc=page.locator('#abc-house a.app')
        assert abc.is_visible() and abc.get_attribute('href')=='/abc-house/'
        assert 'ABC House' in abc.inner_text()
        house=page.locator('#bts-house a.app')
        native_house=page.locator('#bts-house .family-install')
        assert house.is_visible() and house.get_attribute('href')=='/bts-house/'
        assert native_house.is_hidden()
        assert 'BTS House' in house.inner_text()
        download='/yhwh/ios/BTSHouse-unsigned.ipa'
        assert page.locator('#bts-house a[download]').get_attribute('href')==download
        for scheme in ('sidestore', 'altstore-classic'):
            link=page.locator(f'#bts-house a[href^="{scheme}:"]').get_attribute('href')
            assert unquote(link)==scheme+'://install?url=https://ld0.org'+download
        assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth"),width
        page.goto(base+'todo/')
        assert page.locator('#run').get_attribute('href').endswith('/actions/workflows/coo-family.yml')
        page.goto(base+'todo/#apple')
        page.locator('#apple[open]').wait_for()
        assert 'COO_APPLE_P8' in page.locator('#apple').inner_text()
        assert page.locator('pre,form,input,textarea').count()==0
        assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth"),width
        pending.update(paired)
        page.goto(base+'#family='+'abcdef12'*4)
        page.locator('a[href^="itms-services:"]').first.wait_for()
        assert page.url==base
        assert page.locator('a[href^="itms-services:"]').count()==len(slugs)-len(paired)
        assert f'{len(slugs)-len(paired)} of {len(slugs)}' in page.locator('#family-status').inner_text()
        for slug in paired:
            link=page.locator(f'a[data-app="{slug}"]')
            assert link.inner_text()=='Signing help'
            assert link.get_attribute('href')=='todo/#extensions'
        assert native_house.is_visible() and native_house.inner_text()=='Install BTS House'
        for slug in ('wobot', 'ytdl', 'tabulate', 'touchris-2', 'bts-house'):
            link=page.locator(f'a[data-app="{slug}"]')
            assert unquote(link.get_attribute('href')).endswith('/'+slug+'/22-r1/manifest.plist')
        assert page.locator('#ytdl .family-install').inner_text()=='Install YTDL'
        assert page.locator('#ytdl a[href*="unsigned"]').count()==0
        # Capture the original installer handoff without invoking a real device installer.
        page.evaluate("""() => {
          window.requests = [];
          document.addEventListener('click', event => {
            const link = event.target.closest('a.family-install');
            if (link) { event.preventDefault(); window.requests.push(link.href); }
          });
        }""")
        # Setup never sends an invite through an app URL or copies it on page load.
        page.goto(base+'#setup-updates')
        page.locator('#update-guide[open]').wait_for()
        assert page.locator('#copy-family').is_visible() and page.locator('#copy-journal').is_hidden()
        assert page.locator('#open-wobot').get_attribute('href')=='wobot://updates'
        assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth"),width
        page.evaluate("navigator.clipboard.writeText('untouched')")
        page.evaluate("document.querySelector('#copy-family').click()")
        assert page.evaluate("navigator.clipboard.readText()")=='untouched'
        page.locator('#copy-family').click()
        assert page.evaluate("navigator.clipboard.readText()")==base+'#family='+'abcdef12'*4
        assert page.evaluate('window.requests')==[]
        page.locator('#update-guide summary').click()
        toggle=page.locator('#update-all')
        toggle.click()
        # Both web games update on launch, outside the signed app queue.
        page.locator('#update-queue a[href="#abc-house"]').click()
        assert page.url==base+'#abc-house'
        assert abc.get_attribute('href')=='/abc-house/'
        page.locator('#update-queue a[href="#bts-house"]').click()
        assert page.url==base+'#bts-house'
        assert house.get_attribute('href')=='/bts-house/'
        available=[s for s in slugs if s not in paired]
        for i,slug in enumerate(available,1):
            assert page.locator('#update-progress').inner_text()==f'App {i} of {len(available)}'
            assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth"),width
            if slug in ('wobot','bts-house'):
                assert page.locator('#update-name').inner_text()==('Wobot' if slug=='wobot' else 'BTS House')
                page.locator('#update-next').click()
                page.locator('#update-back').click()
                assert page.locator('#update-next').inner_text()=='Retry'
            page.locator('#update-skip').click()
        assert page.evaluate('window.requests')==[
            page.locator(f'a[data-app="{slug}"]').get_attribute('href') for slug in ('wobot','bts-house')]
        assert page.locator('#update-next').is_hidden()
        toggle.click()
        pending.clear()
        page.locator('#recheck').click()
        page.locator('a[data-app="we-board"][href^="itms-services:"]').wait_for()
        assert f'{len(slugs)} of {len(slugs)}' in page.locator('#family-status').inner_text()
        for slug in slugs:
            link=page.locator(f'a[data-app="{slug}"]')
            assert unquote(link.get_attribute('href')).endswith('/'+slug+'/22-r1/manifest.plist')
            assert link.inner_text().startswith('Install ')
        assert page.evaluate("document.documentElement.scrollWidth<=window.innerWidth"),width
        page.reload()
        page.locator('a[href^="itms-services:"]').first.wait_for()
        assert page.locator('a[href^="itms-services:"]').count()==len(slugs)
        toggle.click()
        assert page.locator('#update-progress').inner_text()==f'App 1 of {len(slugs)-2}'
        page.locator('#update-review').click()
        assert page.locator('#update-progress').inner_text()==f'App 1 of {len(slugs)}'
        builds['wobot']='23-r1'
        expired.update(s for s in slugs if s!='wobot')
        page.locator('#recheck').click()
        page.locator('a[data-app="wobot"][href*="23-r1"]').wait_for()
        assert page.locator('#update-progress').inner_text()=='App 1 of 1'
        assert page.locator('#update-name').inner_text()=='Wobot'
        assert page.locator('#update-next').inner_text()=='Install'
        assert native_house.is_hidden() and house.is_visible()
        # A new signed build should rejoin the queue even after the last
        # requested version expired. Removing it must leave web play available.
        expired.remove('bts-house')
        builds['bts-house']='24-r1'
        page.locator('#recheck').click()
        page.locator('a[data-app="bts-house"][href*="24-r1"]').wait_for()
        assert native_house.inner_text()=='Update BTS House'
        page.locator('#update-skip').click()
        assert page.locator('#update-name').inner_text()=='BTS House'
        assert page.locator('#update-next').inner_text()=='Install'
        pending.add('bts-house')
        page.locator('#recheck').click()
        native_house.wait_for(state='hidden')
        assert page.locator('#update-progress').inner_text()=='App 1 of 1'
        assert house.is_visible() and house.get_attribute('href')=='/bts-house/'
        pending.clear()
        builds.clear()
        expired.clear()
        page.evaluate('document.addEventListener("click", event => { if (event.target.closest("a.family-install")) {event.preventDefault(); window.requestedWobot = event.target.href;} })')
        page.locator('#get-wobot').click()
        assert page.evaluate('window.requestedWobot')==page.locator('a[data-app="wobot"]').get_attribute('href')
        page.goto(base+'#journal='+'abcdef45'*4)
        page.locator('a[data-app="yhwh-journal"][href^="itms-services:"]').wait_for()
        page.goto(base+'#setup-updates')
        page.locator('#copy-journal').click()
        assert page.evaluate("navigator.clipboard.readText()")==base+'#journal='+'abcdef45'*4
        assert 'abcdef45' not in page.locator('#setup-updates').inner_html()
        assert page.locator('#open-wobot').get_attribute('href')=='wobot://updates'
        assert not errors, errors
        print(width,'px, cloud controls and all private install URLs verified with test releases')
        c.close()
