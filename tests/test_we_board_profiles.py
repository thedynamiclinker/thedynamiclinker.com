"""Offline browser checks for the We Board profile packer, using synthetic files only.

Run with Python, Playwright, cryptography and an optional CHROMIUM executable path.
"""
from datetime import datetime
from hashlib import shake_256
import os
from pathlib import Path
import plistlib
import sys
import unittest

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools/ios_ci"))
from release import profiles_for

SITE = ROOT / "site/yhwh/ios/todo/we-board"
URL = "https://127.0.0.1/yhwh/ios/todo/we-board/"
APP = "org.weboard.ime"
KEYBOARD = APP + ".keyboard"
GROUP = "group." + APP
DEVICES = ["A" * 40, "B" * 40]


def fixture(identifier, *, team="FIXTURE001", group=GROUP, year=2099,
            development=False, devices=DEVICES, cert=b"test certificate only", platform="iOS"):
    """Binary frame around an XML plist, deliberately not a signed Apple profile."""
    xml = plistlib.dumps({
        "Platform": [platform],
        "TeamIdentifier": [team],
        "ApplicationIdentifierPrefix": [team],
        "ExpirationDate": datetime(year, 1, 1),
        "ProvisionedDevices": devices,
        "DeveloperCertificates": [cert],
        "Entitlements": {
            "application-identifier": team + "." + identifier,
            "com.apple.developer.team-identifier": team,
            "com.apple.security.application-groups": [group],
            "get-task-allow": development,
        },
    })
    return b"\x30\x82\x00\xffTEST\x00" + xml + b"\x00\xfe\x80END"


def select(page, field, data):
    page.locator("#" + field).set_input_files({
        "name": field + ".mobileprovision", "mimeType": "application/octet-stream", "buffer": data,
    })


class WeBoardProfiles(unittest.TestCase):
    def test_local_only(self):
        files = {
            URL: ("text/html; charset=utf-8", (SITE / "index.html").read_bytes()),
            URL + "profiles.js": ("text/javascript; charset=utf-8", (SITE / "profiles.js").read_bytes()),
        }
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM") or None)
            for width in (320, 768):
                with self.subTest(width=width):
                    context = browser.new_context(viewport={"width": width, "height": 800},
                                                  service_workers="block")
                    requests, errors = [], []

                    def serve(route):
                        req = route.request
                        requests.append((req.method, req.url))
                        if req.method == "GET" and req.url in files:
                            mime, body = files[req.url]
                            route.fulfill(content_type=mime, body=body)
                        else:
                            route.abort()

                    context.route("**/*", serve)
                    context.add_init_script("""
                        window.writes = [];
                        Object.defineProperty(navigator, 'clipboard', {
                          value: {writeText: async text => { window.writes.push(text); }}
                        });
                    """)
                    page = context.new_page()
                    page.on("pageerror", lambda err: errors.append(str(err)))
                    try:
                        page.goto(URL)
                        self.check_pair(page)
                    finally:
                        context.close()
                        self.assertEqual(requests, [("GET", url) for url in files])
                        self.assertEqual(errors, [])
            browser.close()

    def check_pair(self, page):
        button, status = page.locator("#copy"), page.locator("#status")
        app = fixture(APP)
        keyboard = fixture(KEYBOARD)
        expect(button).to_be_disabled()
        select(page, "app", app)
        expect(status).to_have_attribute("data-state", "waiting")
        expect(button).to_be_disabled()
        select(page, "keyboard", keyboard)
        expect(status).to_have_attribute("data-state", "ready")
        expect(button).to_be_enabled()
        button.click()
        expect(status).to_have_attribute("data-state", "copied")
        packed, = page.evaluate("window.writes")
        self.assertEqual(profiles_for("we-board", packed), {APP: app, KEYBOARD: keyboard})
        expect(button).to_be_disabled()
        for selector in ("#app", "#keyboard"):
            expect(page.locator(selector)).to_have_value("")
        self.assertFalse(page.evaluate("document.body.textContent.includes(window.writes[0])"))
        self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"))

        # Every invalid selection replaces a previously valid one. A stale copy must be disabled.
        select(page, "app", app)
        select(page, "keyboard", keyboard)
        expect(status).to_have_attribute("data-state", "ready")
        for label, field, bad in [
            ("keyboard in app slot", "app", keyboard),
            ("app in keyboard slot", "keyboard", app),
            ("wrong app group", "app", fixture(APP, group=GROUP + ".wrong")),
            ("wrong keyboard group", "keyboard", fixture(KEYBOARD, group=GROUP + ".wrong")),
            ("different team", "keyboard", fixture(KEYBOARD, team="FIXTURE002")),
            ("different certificate", "keyboard", fixture(KEYBOARD, cert=b"other")),
            ("other platform", "app", fixture(APP, platform="tvOS")),
            ("expired", "app", fixture(APP, year=2001)),
            ("development", "keyboard", fixture(KEYBOARD, development=True)),
            ("no devices", "app", fixture(APP, devices=[])),
            ("different devices", "keyboard", fixture(KEYBOARD, devices=[DEVICES[0]])),
            ("malformed", "app", b"not a profile"),
            ("oversize", "keyboard", keyboard.ljust(128 * 1024 + 1, b"\0")),
            ("packed pair too large", "app", app + shake_256(b"fixture").digest(50 * 1024)),
        ]:
            with self.subTest(reason=label):
                select(page, field, bad)
                expect(status).to_have_attribute("data-state", "invalid")
                expect(button).to_be_disabled()
                self.assertEqual(page.evaluate("window.writes.length"), 1)
                select(page, field, app if field == "app" else keyboard)
                expect(status).to_have_attribute("data-state", "ready")
                expect(button).to_be_enabled()


if __name__ == "__main__":
    unittest.main()
