"""Exercise the draft handoff locally, including offline use and narrow phones."""
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from os import environ
from pathlib import Path
from shutil import which
from threading import Thread
from urllib.parse import parse_qs, quote, urlsplit

from playwright.sync_api import sync_playwright


@contextmanager
def local_site():
    seen = []
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory='site', **kwargs)
        def log_message(self, *args):
            seen.append(self.path)
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/wobot/', seen
        finally:
            server.shutdown()
            worker.join()


with sync_playwright() as api, local_site() as (base, seen):
    browser = api.chromium.launch(executable_path=environ.get('CHROMIUM') or which('google-chrome') or which('chromium'))
    for width, user_agent in [(320, 'Android'), (390, 'iPhone'), (1024, 'desktop')]:
        context = browser.new_context(viewport={'width': width, 'height': 780}, user_agent=user_agent,
                                      permissions=['clipboard-read', 'clipboard-write'])
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        text = 'PrivateTest 10 + 2 & 4 #獅子 🌍'
        page.goto(base + '#prompt=' + quote(text))
        page.wait_for_function('!location.hash', timeout=5000)
        assert page.url == base and page.input_value('#draft') == text
        assert page.is_checked('#grug') and page.inner_text('h1') == 'What need doing?'
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert page.is_visible('#launch') == (user_agent != 'desktop')
        assert parse_qs(urlsplit(page.get_attribute('#launch', 'href')).query) == {'prompt': [text]}
        page.click('#show')
        assert page.is_visible('dialog') and page.evaluate("document.querySelector('#code').width > 100")
        if 'JSQR' in environ:
            page.add_script_tag(path=environ['JSQR'])
            url = page.evaluate("""() => {
                const c = document.getElementById('code');
                return jsQR(c.getContext('2d').getImageData(0,0,c.width,c.height).data,c.width,c.height).data;
            }""")
            assert parse_qs(urlsplit(url).fragment) == {'prompt': [text]}
        page.click('dialog button')
        page.click('#copy')
        link = page.evaluate('navigator.clipboard.readText()')
        assert link.startswith('https://ld0.org/wobot/#prompt=')
        assert parse_qs(urlsplit(link).fragment) == {'prompt': [text]}
        page.uncheck('#grug')
        assert 'would you like' in page.inner_text('h1')
        page.fill('#draft', '字' * 260)
        page.click('#show')
        assert 'too large' in page.inner_text('#status')
        page.click('#clear')
        assert page.is_disabled('#show') and page.get_attribute('#launch', 'href') == 'wobot://open'
        page.evaluate('navigator.serviceWorker.ready.then(() => true)')
        context.set_offline(True)
        page.reload()
        page.wait_for_function("!document.querySelector('#grug').checked", timeout=5000)
        page.fill('#draft', text)
        page.click('#show')
        assert page.is_visible('dialog')
        assert not errors, errors
        assert all('PrivateTest' not in path for path in seen)
        print(width, 'px', user_agent, 'draft, privacy, QR, clipboard, toggle and offline reload passed')
        context.close()
    browser.close()
