"""Publish only a verified export. Do not print the family link in CI."""
import json
import os
from pathlib import Path
import secrets
import sys
from urllib.parse import quote
from tools.family_targets import APPS
from tools.family_publish import publish, PublishError


def verify_button(slug, build, invite):
    from playwright.sync_api import sync_playwright
    base = "https://ld0.org/yhwh/ios/"
    index = f"{base}family/{invite}/releases.json"
    manifest = f"{base}family/{invite}/{slug}/{build}/manifest.plist"
    expected = "itms-services://?action=download-manifest&url=" + quote(manifest, safe="")
    # Avoid history, screenshots, traces, and third-party network requests.
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(service_workers="block")
        def restrict(route):
            addr = route.request.url.split("#", 1)[0]
            if route.request.method == "GET" and (addr == index or
                    addr in (base, base+"index.html") or addr.split("?", 1)[0] == base+"family-install.js"):
                route.continue_()
            else:
                route.abort()
        context.route("**/*", restrict)
        page = context.new_page()
        response = page.goto(base+"#family="+invite, wait_until="domcontentloaded")
        if not response or not response.ok:
            raise ValueError("Install page unavailable")
        button = page.locator(f'.family-install[data-app="{slug}"]')
        button.wait_for(state="visible")
        page.wait_for_function("""([slug, expected]) => {
          const link = document.querySelector('.family-install[data-app="' + slug + '"]');
          return link && link.getAttribute('href') === expected;
        }""", arg=[slug, expected], timeout=20000)
        context.close()
        browser.close()


def main():
    stage = "reading local release"
    try:
        os.umask(0o077)
        if (os.environ["GITHUB_REPOSITORY"] != "thedynamiclinker/thedynamiclinker.com"
                or os.environ["GITHUB_REF"] != "refs/heads/master"
                or os.environ["LD_RUNNER_TYPE"] != "github-hosted"
                or os.environ["GITHUB_EVENT_NAME"] != "workflow_dispatch"):
            return 1
        out = Path(os.environ["RUNNER_TEMP"]) / "ld-release"
        info = json.loads((out/"release.json").read_text())
        slug = sys.argv[1]
        if info["slug"] != slug:
            return 1
        build = "ios-" + secrets.token_hex(12)
        stage = "private delivery"
        publish(slug, out/"app.ipa", build, APPS[slug].bundle, info["version"], info["expiry"])
        stage = "live Install button check after catalog write"
        invite = os.environ.pop("FAMILY_INVITE")
        for env in ("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "FAMILY_R2_BUCKET",
                    "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
            os.environ.pop(env, None)
        verify_button(slug, build, invite)
        print("Verified live signed package, manifest, catalog and Install URL. Phone launch still needs testing.")
        return 0
    except PublishError as e:
        print(str(e), file=sys.stderr)
    except Exception:
        print(f"Stopped during {stage}. Check the catalog before retrying.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
