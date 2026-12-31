"""Run both standalone launchers with local published or Ancestral mobile assets."""
import hashlib
import json
import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

site = Path(__file__).resolve().parents[1] / 'site'
assets = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else site / 'yhwh/ios/ancestral'


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def fixture(root):
    for house in ('abc-house', 'bts-house'):
        (root / house).symlink_to(site / house)
    base = root / 'yhwh/ios/ancestral'
    base.mkdir(parents=True)
    catalog = {}
    for pattern in ('abc-*', 'art/abc-*', 'art/pup-*', 'fonts/*', 'farm-art.js', 'farm-age.js', 'avatar.js'):
        for source in assets.glob(pattern):
            name = source.relative_to(assets)
            (base / name).parent.mkdir(exist_ok=True)
            (base / name).symlink_to(source)
            catalog[str(name)] = hashlib.sha256(source.read_bytes()).hexdigest()
    (base / 'coo-release.json').write_text(json.dumps({'webAssets': catalog}))
    (base / 'index.html').write_text('<h1>Ancestral</h1>')


def exercise(browser, root, origin, house):
    context = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    p = context.new_page()
    errors = []
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.set_default_timeout(12000)
    path = '/' + house + '/'
    p.goto(origin + path)
    yard = p.locator('#abc-yard')
    expect(yard).to_be_visible(timeout=30000)
    p.wait_for_function('!!navigator.serviceWorker.controller')
    for w, h in ((320, 480), (568, 320), (390, 844), (1024, 768)):
        p.set_viewport_size({'width': w, 'height': h})
        for selector in ('#abc-exit', '#abc-hello', 'button[data-age="3"]', 'button[data-age="4"]', '#abc-shop-open'):
            assert p.locator(selector).evaluate("""b=>{
              const r=b.getBoundingClientRect();
              return r.width>=39 && r.height>=39 && r.top>=0 && r.right<=innerWidth &&
                b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            }"""), (w, h, selector)
    p.tap('button[data-age="4"]')
    start = p.evaluate('history.length')
    p.tap('#abc-shop-open')
    p.tap('[data-item=bunny]')
    assert p.evaluate('history.length') == start + 1
    p.go_back()
    expect(p.locator('[data-item=bunny]')).to_be_visible()
    p.keyboard.press('Escape')
    p.wait_for_function('!history.state?.houseMenu')
    if house == 'bts-house' and (assets / 'abc-angry.js').exists():
        if (assets / 'abc-sudoku.js').exists() and 'Adults' in (assets / 'abc-porch.js').read_text():
            expect(p.locator('[data-abc-page="1"]')).to_have_text('Kids')
            p.get_by_role('button', name='Adults').tap()
            p.tap('[data-visit=sudoku]')
            expect(p.locator('#abc-sudoku [data-cell]')).to_have_count(81)
            p.go_back()
            expect(p.locator('#abc-sudoku')).to_have_count(0)
            expect(p.locator('[data-visit=angry]')).to_be_visible()
            p.get_by_role('button', name='Kids', exact=True).tap()
        p.tap('[data-visit=angry]')
        expect(p.locator('.ab-team button')).to_have_count(7)
        p.tap('[data-ab=levels]')
        p.go_back()
        expect(p.locator('.ab-panel')).to_be_hidden()
        p.go_back()
        expect(yard).to_be_visible()
    else:
        expect(p.locator('[data-visit=angry]')).to_have_count(0)
    p.tap('[data-visit=trace]')
    p.tap('#abc-cards')
    p.go_back()
    expect(p.locator('#abc-ink')).to_be_visible()
    p.go_back()
    expect(yard).to_be_visible()
    p.tap('[data-visit=count]')
    expect(p.locator('#abc-math')).to_be_visible()
    p.go_back()
    expect(p.locator('#abc-math')).to_have_count(0)
    expect(yard).to_be_visible()
    p.tap('#abc-together')
    p.tap('[data-race=Everly]')
    p.go_back()
    p.tap('[data-race=back]')
    p.wait_for_function('!history.state?.houseMenu')
    p.tap('[data-visit=cats]')
    p.tap('[data-cat=settings]')
    p.go_back()
    expect(p.locator('[data-cat=settings]')).to_be_visible()
    p.go_back()
    expect(p.locator('#abc-cats')).to_have_count(0)
    p.tap('[data-visit=trace]')
    p.tap('#abc-exit')
    expect(yard).to_be_visible()
    p.wait_for_function('!history.state?.houseMenu')
    p.tap('#abc-exit')
    expect(p.locator('#resume')).to_be_focused()
    p.tap('#resume')
    expect(p.locator('button[data-age="4"]')).to_have_attribute('aria-pressed', 'true')
    p.keyboard.press('Escape')
    p.tap('#ancestral')
    home = origin + '/yhwh/ios/ancestral/'
    p.wait_for_url(home)
    p.goto(origin + path)
    p.tap('#abc-exit')
    p.wait_for_url(home)
    p.goto(origin + path)
    p.tap('[data-visit=trace]')
    p.go_back()
    expect(yard).to_be_visible()
    p.go_back()
    p.wait_for_url(home)
    assert not errors, errors

    offline = context.new_page()
    context.set_offline(True)
    offline.goto(origin + path)
    offline.tap('#abc-exit')
    offline.tap('#resume')
    expect(offline.locator('#abc-yard')).to_be_visible()
    if house == 'bts-house' and (assets / 'abc-angry.js').exists():
        if (assets / 'abc-sudoku.js').exists() and 'Adults' in (assets / 'abc-porch.js').read_text():
            offline.tap('[data-abc-page="2"]')
            offline.tap('[data-visit=sudoku]')
            expect(offline.locator('#abc-sudoku [data-color]')).to_have_count(9)
            offline.tap('[data-sud=back]')
        offline.tap('[data-visit=angry]')
        expect(offline.locator('.ab-canvas')).to_be_visible()
    context.close()

    native = browser.new_page()
    native.route('**/*', lambda route: route.fulfill(path=root / urlsplit(route.request.url).path[1:]))
    native.goto('https://appassets.androidplatform.net' + path + 'index.html')
    expect(native.locator('#abc-yard')).to_be_visible()
    assert native.evaluate('handleBack()')
    expect(native.locator('#resume')).to_be_visible()
    expect(native.locator('#ancestral')).to_be_hidden()
    assert not native.evaluate('handleBack()')
    native.close()


if __name__ == '__main__':
    with TemporaryDirectory() as directory, sync_playwright() as pw:
        root = Path(directory)
        fixture(root)
        with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=root)) as server, \
                pw.chromium.launch(executable_path=os.getenv('CHROMIUM')) as browser:
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                for edition in ('abc-house', 'bts-house'):
                    exercise(browser, root, f'http://127.0.0.1:{server.server_port}', edition)
            finally:
                server.shutdown()
    print('PASS ABC and BTS yard exits, nested Back, offline resume, site return and Android Back')
