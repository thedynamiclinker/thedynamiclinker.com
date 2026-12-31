"""Exercise the unlisted COO page on four viewports using only local test responses."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit, unquote
import re, shutil
root=Path('site')
slugs=[s for s in re.findall(r'data-app="([^"]+)"',(root/'yhwh/ios/index.html').read_text()) if s!='yhwh-journal']
paired={'yhwh-helth','yhwh-health','we-board'}
pending=set()
def intercept(route):
    u=urlsplit(route.request.url)
    if u.netloc!='ld0.org':return route.abort()
    if u.path.endswith('releases.json'):
        return route.fulfill(json={'apps':{s:{'build':'22-r1','expires':'2099-08-18T12:00:00Z'} for s in slugs if s not in pending}})
    p=root/u.path.lstrip('/')
    if p.is_dir():p=p/'index.html'
    if p.is_file():return route.fulfill(path=str(p))
    return route.abort()
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=shutil.which('google-chrome') or shutil.which('chromium'))
    for width in [320,393,720,1280]:
        c=b.new_context(viewport={'width':width,'height':900})
        c.route('**/*',intercept)
        page=c.new_page()
        errors=[]
        page.on('pageerror', lambda e:errors.append(str(e)))
        base='https://ld0.org/yhwh/ios/'
        page.goto(base)
        assert page.locator('a[href^="itms-services:"]').count()==0
        assert page.locator('a.family-install[href="todo/"]').count()==len(slugs)+1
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
        for slug in ('wobot', 'tabulate', 'touchris-2'):
            link=page.locator(f'a[data-app="{slug}"]')
            assert unquote(link.get_attribute('href')).endswith('/'+slug+'/22-r1/manifest.plist')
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
        assert not errors, errors
        print(width,'px, cloud controls and all private install URLs verified with test releases')
        c.close()
