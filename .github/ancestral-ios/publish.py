"""Publish the tested iOS binaries and the matching Safari build to the COO page."""
import hashlib
import html
import json
import plistlib
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import time
from html.parser import HTMLParser
from urllib.parse import urlsplit
from zipfile import ZipFile

SITE = Path("site/yhwh/ios")
ROUTE = "/yhwh/ios/ancestral/"
IPA = "Ancestral-unsigned.ipa"
PROJECT = "Ancestral-Xcode.zip"
RECEIPT = "coo-release.json"
BEGIN = "    <!-- Ancestral iOS entry -->"
END = "    <!-- End Ancestral iOS entry -->"


class Links(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.links = []
        self.feed(source)

    def handle_starttag(self, tag, pairs):
        if tag == "link":
            self.links.append(dict(pairs))


def check_files(folder):
    for path in folder.rglob("*"):
        if path.is_symlink() or not (path.is_dir() or path.is_file()) or any(
            part.startswith(".") for part in path.relative_to(folder).parts
        ):
            raise ValueError(f"Unexpected release entry: {path}")


def web_icon(web):
    links = Links((web / "index.html").read_text()).links
    selected = [link.get("href", "") for link in links if "apple-touch-icon" in link.get("rel", "").split()]
    if not selected:
        raise ValueError("The Safari app needs its Home Screen icon")
    icon = urlsplit(selected[0])
    path = icon.path.removeprefix(ROUTE) if icon.path.startswith(ROUTE) else icon.path
    rel = PurePosixPath(path)
    if icon.netloc or icon.scheme or rel.is_absolute() or ".." in rel.parts or not (web / rel).is_file():
        raise ValueError("Home Screen icon is outside the release")
    return ROUTE + rel.as_posix()


def hash_file(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def validate(bundle, source, native):
    if not all(re.fullmatch(r"[a-f0-9]{40}", revision) for revision in (source, native)):
        raise ValueError("Invalid release revision")
    check_files(bundle)
    downloads = bundle / "downloads"
    if set(p.name for p in downloads.iterdir()) != {IPA, PROJECT, "SHA256SUMS"}:
        raise ValueError("Unexpected personal-signing archive set")
    sums = {}
    for row in (downloads / "SHA256SUMS").read_text().splitlines():
        digest, name = row.split()
        if name not in (IPA, PROJECT) or name in sums or hash_file(downloads / name) != digest:
            raise ValueError("Archive checksums differ")
        sums[name] = digest
    if len(sums) != 2:
        raise ValueError("Both archive checksums are required")
    with ZipFile(downloads / IPA) as zip_:
        info = plistlib.loads(zip_.read("Payload/Ancestral.app/Info.plist"))
        if info["CFBundleIdentifier"] != "org.rootenterprise.ancestral" or zip_.testzip():
            raise ValueError("Unexpected or damaged iOS application")
        if "Payload/Ancestral.app/" + info["CFBundleExecutable"] not in zip_.namelist():
            raise ValueError("Device executable missing")
    with ZipFile(downloads / PROJECT) as zip_:
        if not any(p.endswith("Ancestral.xcodeproj/project.pbxproj") for p in zip_.namelist()) or zip_.testzip():
            raise ValueError("Xcode project missing or damaged")
    web = bundle / "ancestral"
    icon = web_icon(web)
    if not any(link.get("rel") == "manifest" for link in Links((web / "index.html").read_text()).links):
        raise ValueError("Web app manifest missing")
    # Fingerprint the Safari install separately from the native downloads.
    assets = {p.relative_to(web).as_posix(): hash_file(p) for p in sorted(web.rglob("*")) if p.is_file()}
    return {"source": source, "webSource": source, "nativeSource": native,
            "version": info["CFBundleShortVersionString"], "sha256": sums,
            "webAssets": assets, "icon": icon}


def card(icon):
    return f"""
{BEGIN}
    <article aria-labelledby="ancestral-title">
      <a class="app" href="{ROUTE}">
        <img src="{html.escape(icon, quote=True)}" alt="" width="64" height="64">
        <h2 id="ancestral-title">Ancestral</h2>
        <span class="action">Open <span aria-hidden="true">→</span></span>
      </a>
      <p class="install">Open your family farm in Safari. Choose <strong>Share → Add to Home Screen</strong> to keep it on your iPhone or iPad.</p>
      <p><a class="project" href="/yhwh/ios/{IPA}" download>Native iPhone and iPad build (.ipa)</a> · Requires personal signing.</p>
      <p><a class="project" href="/yhwh/ios/{PROJECT}" download>Download the Xcode project</a></p>
    </article>
{END}
"""


def update_catalog(page, icon):
    if page.count(BEGIN) == page.count(END) == 1:
        lo = page.index(BEGIN)
        hi = page.index(END, lo) + len(END)
        # The hub owns the family installation, source and setup links. Updating
        # the files behind these stable URLs preserves its current card.
        entry = page[lo:hi]
        if all('href="' + path + '"' in entry for path in (ROUTE, "/yhwh/ios/" + IPA, "/yhwh/ios/" + PROJECT)):
            return page
        raise ValueError("The Ancestral download links on the COO page changed")
    if BEGIN in page or END in page or 'id="ancestral-title"' in page or page.count("  </main>") != 1:
        raise ValueError("COO catalog structure changed")
    return page.replace("  </main>", card(icon) + "  </main>", 1)


def stage_files(bundle, hub, source, native):
    release = validate(bundle, source, native)
    coo = hub / SITE
    page = coo / "index.html"
    rendered = update_catalog(page.read_text(), release["icon"])
    target = coo / "ancestral"
    if source != native:
        previous = json.loads((target / RECEIPT).read_text())
        if (previous.get("nativeSource", previous["source"]) != native or
                previous["sha256"] != release["sha256"] or
                any(hash_file(coo / name) != digest for name, digest in release["sha256"].items())):
            raise ValueError("Web-only update does not match the existing native release")
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree(bundle / "ancestral", target)
    (target / RECEIPT).write_text(json.dumps(release, indent=2) + "\n")
    if source == native:
        for name in (IPA, PROJECT):
            shutil.copyfile(bundle / "downloads" / name, coo / name)
    page.write_text(rendered)


def promote(bundle, hub, source, native):
    def git(*args, **options):
        return subprocess.run(["git", "-C", str(hub), *args], text=True, **options)
    git("config", "user.name", "github-actions[bot]", check=True)
    git("config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com", check=True)
    # This is a disposable publisher checkout. On a race, rebuild the catalog
    # against the new tip so another application's simultaneous entry survives.
    for _ in range(5):
        git("fetch", "--no-tags", "--depth=1", "origin", "master", check=True)
        git("checkout", "-B", "master", "FETCH_HEAD", check=True)
        stage_files(bundle, hub, source, native)
        git("add", "--", *[str(SITE / item) for item in ("index.html", "ancestral", IPA, PROJECT)], check=True)
        if git("diff", "--cached", "--quiet").returncode == 0:
            return
        git("commit", "-m", "Publish Ancestral for iPhone and iPad (" + source[:12] + ")", check=True)
        if git("push", "origin", "HEAD:master").returncode == 0:
            return
        time.sleep(2)
    raise RuntimeError("Could not update the shared COO catalog")


if __name__ == "__main__":
    mode, bundle, *args = sys.argv[1:]
    if mode == "verify":
        print(json.dumps(validate(Path(bundle), *args)))
    elif mode == "promote":
        promote(Path(bundle), Path(args[0]), *args[1:])
    else:
        raise SystemExit("expected verify or promote")
