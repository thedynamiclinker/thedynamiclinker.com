"""Verify an installed Safari bundle relaunches after Cloudflare's directory redirect."""
import functools
import os
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright


class Hub(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/ancestral/index.html':
            self.send_response(307)
            self.send_header('Location', '/ancestral/')
            self.end_headers()
        else:
            super().do_GET()

    def log_message(self, *args):
        pass


handler = functools.partial(Hub, directory=Path(sys.argv[1]).resolve())
with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/ancestral/'
    browser = pw.chromium.launch(executable_path=os.environ['CHROMIUM'])
    context = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    page = context.new_page()
    page.goto(url)
    # A first visit must stop at the invitation screen, including offline.
    page.locator('.invite-entry').wait_for()
    assert not page.locator('#farm-settings').is_visible()
    assert not page.evaluate("FarmFamilyKeys.authorized()")
    page.evaluate("""async () => {
        await navigator.serviceWorker.ready;
        if (!navigator.serviceWorker.controller) {
            await new Promise(done => navigator.serviceWorker.addEventListener('controllerchange', done, {once:true}));
        }
    }""")
    context.set_offline(True)
    page.reload(wait_until='load')
    page.locator('.invite-entry').wait_for()
    assert not page.locator('#farm-settings').is_visible()
    # Restore the saved local fixture of a previously invited tablet. No
    # invitation or account is created at the production service.
    page.evaluate("""() => {
        localStorage.setItem('ancestral.joined-world.v1', JSON.stringify({
            group:'home', key:'a'.repeat(64), role:'luna'
        }));
        localStorage.setItem('ancestral.story-player.v1','file:luna');
        localStorage.setItem('ancestral.chosen.v1','1');
    }""")
    page.reload(wait_until='load')
    page.locator('#farm-right').wait_for()
    page.locator('#abc-shortcut').wait_for()
    assert page.evaluate("FarmFamilyKeys.authorized() && FarmLife.role === 'luna'")
    print('Unpaired browser stayed on Enter code. Paired tablet reopened as Luna.')
    page.locator('#farm-settings').click()
    page.locator('#kit-family').click()
    page.locator('nav [data-tab=messages]').wait_for()
    print('The installed farm opened and accepted input while offline.')
    browser.close()
    server.shutdown()
