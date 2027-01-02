"""Exercise the installed web edition's real service worker on loopback."""
import hashlib
import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

site = Path(__file__).resolve().parents[3] / 'site'
games = site / 'yhwh/ios/ancestral'
css = (games / 'abc-house.css').read_bytes() + b'\n/* next release */'
release = json.loads((games / 'coo-release.json').read_bytes())
release['webAssets']['abc-house.css'] = hashlib.sha256(css).hexdigest()


class Publisher(SimpleHTTPRequestHandler):
    edition = 'initial'
    final_asset = threading.Event()

    def __init__(self, *args):
        super().__init__(*args, directory=site)

    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.edition != 'initial' and self.path.endswith('/coo-release.json'):
            body, mime = json.dumps(release).encode(), 'application/json'
        elif self.edition == 'complete' and self.path.endswith('/abc-house.css'):
            self.final_asset.wait(15)
            body, mime = css, 'text/css'
        else:
            return super().do_GET()
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


with ThreadingHTTPServer(('127.0.0.1', 0), Publisher) as server, sync_playwright() as pw:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    home = f'http://127.0.0.1:{server.server_port}/abc-house/'
    with pw.chromium.launch(executable_path=os.getenv('CHROMIUM')) as browser:
        context = browser.new_context(viewport={'width': 320, 'height': 568}, has_touch=True)
        page = context.new_page()
        page.goto(home)
        yard = page.locator('#abc-yard')
        expect(yard).to_be_visible(timeout=30000)
        page.evaluate("FarmLife.set('updateTest', 42)")
        assert page.evaluate('handleBack()')
        update = page.get_by_role('button', name='Update ABC House')
        status = page.locator('#abc-update p')
        expect(update).to_be_in_viewport(ratio=1)
        expect(page.locator('#abc-update a')).to_be_hidden()
        update.tap()
        expect(status).to_contain_text('up to date')
        current = 'navigator.serviceWorker.controller.scriptURL'
        original = page.evaluate(current)

        # A broken release must never take over the working game.
        Publisher.edition = 'incomplete'
        update.tap()
        expect(status).to_contain_text('Couldn’t update', timeout=30000)
        assert page.evaluate(current) == original
        Publisher.edition = 'initial'
        other = context.new_page()
        other.goto(home)
        expect(other.locator('#abc-yard')).to_be_visible()
        Publisher.edition = 'complete'
        update.tap()
        expect(status).to_contain_text('Preparing games')
        page.tap('#resume')
        Publisher.final_asset.set()
        expect(status).to_contain_text('Update ready', timeout=30000)
        expect(yard).to_be_visible()
        assert page.evaluate('handleBack()')
        update.tap()
        expect(status).to_contain_text('Close other ABC House windows', timeout=30000)
        assert page.evaluate(current) == original == other.evaluate(current)
        other.close()
        with page.expect_navigation():
            update.tap()
        expect(yard).to_be_visible()
        assert page.evaluate(current) != original
        context.set_offline(True)
        page.reload()
        expect(yard).to_be_visible()
        assert page.evaluate("FarmLife.get('updateTest')") == 42
        assert page.evaluate('handleBack()')
        update.tap()
        expect(status).to_contain_text('Couldn’t update')
        page.tap('#resume')
        expect(yard).to_be_visible()
    server.shutdown()

print('PASS ABC House web update, incomplete release, other windows, offline play and saves')
