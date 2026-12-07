"""Loopback-only copy editor for website source files."""

import argparse
from dataclasses import dataclass
import fcntl
from hashlib import sha256
from html import escape, unescape
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import re
from secrets import compare_digest, token_urlsafe
from stat import S_IMODE
from tempfile import NamedTemporaryFile
from urllib.parse import quote, quote_plus, unquote, unquote_plus

EDITOR_DIR = Path(__file__).resolve().parent
EDITOR_FILES = {"changes.css", "changes.js", "notes.css"}
ASSET_TYPES = {
    ".avif", ".css", ".gif", ".ico", ".jpeg", ".jpg", ".js", ".mjs", ".mp4",
    ".ogg", ".otf", ".png", ".svg", ".ttf", ".webm", ".webp", ".woff", ".woff2",
}
SAVE_PATH = "/__changes/save"
MAX_SAVE_BYTES = 1_000_000
EMPTY_TEXT = "<!-- empty editable text -->"
HTML_SPACE = " \t\r\n\f"
VOID_TAGS = set("area base br col embed hr img input link meta param source track wbr".split())
ATTRIBUTE = re.compile(r"""([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?""")
ATTRIBUTE_LABELS = {
    "alt": "Image description",
    "aria-label": "Accessibility label",
    "placeholder": "Input placeholder",
    "title": "Tooltip",
}
TEXT_LABELS = {
    "a": "Link text",
    "blockquote": "Quotation",
    "button": "Button label",
    "cite": "Citation title",
    "em": "Italic text",
    "figcaption": "Caption",
    "p": "Paragraph",
    "strong": "Bold text",
}


@dataclass(frozen=True)
class Field:
    start: int
    end: int
    value: str
    label: str
    kind: str
    storage: str = "text"
    bare_attribute: bool = False

    def source_text(self, value):
        escaped = escape(value, quote=self.storage == "attribute")
        if self.storage == "text":
            if not value:
                return EMPTY_TEXT
            # Keep entered edge spaces distinct from the source's indentation.
            core = escaped.strip(HTML_SPACE)
            if not core:
                return "".join(f"&#{ord(char)};" for char in escaped)
            start = len(escaped) - len(escaped.lstrip(HTML_SPACE))
            end = len(escaped.rstrip(HTML_SPACE))
            return (
                "".join(f"&#{ord(char)};" for char in escaped[:start])
                + core
                + "".join(f"&#{ord(char)};" for char in escaped[end:])
            )
        return f'"{escaped}"' if self.bare_attribute else escaped


def replace_ranges(source, replacements):
    parts = []
    previous = 0
    for start, end, value in sorted(replacements):
        parts.extend((source[previous:start], value))
        previous = end
    parts.append(source[previous:])
    return "".join(parts)


def field_manifest(fields):
    return [
        {"id": str(index), "value": field.value, "label": field.label, "kind": field.kind}
        for index, field in enumerate(fields)
    ]


def editor_markup(page, revision, token, pages, fields):
    manifest = json.dumps({
        "page": page, "revision": revision, "token": token, "pages": pages,
        "fields": field_manifest(fields),
    }).replace("<", "\\u003c")
    return (
        '<link rel="stylesheet" href="/__changes/changes.css">\n'
        f'<script type="application/json" id="changes-data">{manifest}</script>\n'
        '<script src="/__changes/changes.js" defer></script>\n'
    )


def apply_edits(source, fields, values):
    replacements = []
    for key, value in values.items():
        if not re.fullmatch(r"0|[1-9][0-9]{0,5}", key) or int(key) >= len(fields):
            raise ValueError("This text field does not belong to the page.")
        if not isinstance(value, str) or "\x00" in value:
            raise ValueError("Changes must contain plain text.")
        value.encode("utf-8")
        field = fields[int(key)]
        if value != field.value:
            replacements.append((field.start, field.end, field.source_text(value)))
    return replace_ranges(source, replacements)


class PageCopy(HTMLParser):
    """Find copy ranges without serializing or reformatting the rest of the page."""

    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.source = source
        self.lines = [0, *(match.end() for match in re.finditer("\n", source))]
        self.fields = []
        self.stack = []
        self.text_range = None
        self.title_start = None
        self.head_end = None
        self.feed(source)
        self.close()
        self.flush_text()

    def source_offset(self):
        line, column = self.getpos()
        return self.lines[line - 1] + column

    def handle_starttag(self, tag, attrs):
        self.start_tag(tag, attrs, tag not in VOID_TAGS)

    def handle_startendtag(self, tag, attrs):
        self.start_tag(tag, attrs, False)

    def start_tag(self, tag, attrs, push):
        self.flush_text()
        attrs = dict(attrs)
        offset = self.source_offset()
        raw = self.get_starttag_text()
        parent_mode = self.stack[-1][1] if self.stack else None
        mode = parent_mode
        if tag == "body":
            mode = "text"
        elif tag == "title":
            self.title_start = offset + len(raw)
            mode = None
        elif mode == "text" and (
            tag in {"option", "textarea"} or "sr-only" in (attrs.get("class") or "").split()
        ):
            mode = "attribute"
        elif tag in {"script", "style", "template", "svg"} or attrs.get("aria-hidden") == "true":
            mode = None
        tag_end = re.match(r"<[^\s/>]+", raw).end()
        metadata = {
            "description": "Page description",
            "og:title": "Social preview title",
            "og:description": "Social preview description",
        }.get(attrs.get("name") or attrs.get("property")) if tag == "meta" else None
        for match in ATTRIBUTE.finditer(raw, tag_end):
            name = match[1].lower()
            label = metadata if name == "content" else ATTRIBUTE_LABELS.get(name)
            group = next((i for i in (2, 3, 4) if match[i] is not None), None)
            if label and group is not None:
                if name == "alt" and attrs.get("src"):
                    label += f" ({attrs['src'].rsplit('/', 1)[-1]})"
                start, end = match.span(group)
                self.fields.append(Field(
                    offset + start, offset + end, unescape(match[group]), label, "attribute", "attribute", group == 4,
                ))
        if push:
            self.stack.append((tag, mode))

    def handle_endtag(self, tag):
        self.flush_text()
        if tag == "head":
            self.head_end = self.source_offset()
        elif tag == "title" and self.title_start is not None:
            start, end = self.title_start, self.source_offset()
            self.fields.append(Field(start, end, unescape(self.source[start:end]), "Page title", "attribute", "title"))
            self.title_start = None
        for index in range(len(self.stack) - 1, -1, -1):
            name, _ = self.stack[index]
            if name == tag:
                del self.stack[index:]
                break

    def handle_data(self, data):
        self.collect_text(len(data))

    def handle_entityref(self, name):
        self.collect_entity(len(name) + 1)

    def handle_charref(self, name):
        self.collect_entity(len(name) + 2)

    def collect_entity(self, length):
        if self.source.startswith(";", self.source_offset() + length):
            length += 1
        self.collect_text(length)

    def collect_text(self, length):
        if not self.stack or not self.stack[-1][1]:
            return
        start = self.source_offset()
        if self.text_range and self.text_range[1] == start:
            start = self.text_range[0]
        else:
            self.flush_text()
        self.text_range = (start, self.source_offset() + length)

    def flush_text(self):
        if self.text_range is None:
            return
        start, end = self.text_range
        self.text_range = None
        raw = self.source[start:end]
        value = raw.strip(HTML_SPACE)
        if value:
            start += len(raw) - len(raw.lstrip(HTML_SPACE))
            self.add_text(start, start + len(value), unescape(value))

    def handle_comment(self, data):
        self.flush_text()
        if self.stack and self.stack[-1][1] and f"<!--{data}-->" == EMPTY_TEXT:
            start = self.source_offset()
            self.add_text(start, start + len(EMPTY_TEXT), "")

    def add_text(self, start, end, value):
        tag, kind = self.stack[-1]
        if tag in {"option", "textarea"}:
            label = "Form text"
        elif kind == "attribute":
            label = "Screen reader label"
        elif tag in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            label = "Heading"
        else:
            label = TEXT_LABELS.get(tag, "Page text")
        self.fields.append(Field(start, end, value, label, kind))

    def preview(self, markup):
        replacements = []
        for id_, field in enumerate(self.fields):
            if field.kind == "text":
                replacements.append((
                    field.start,
                    field.end,
                    f'<span data-change-id="{id_}">{escape(field.value, quote=False)}</span>',
                ))
        offset = self.head_end if self.head_end is not None else 0
        replacements.append((offset, offset, markup))
        return replace_ranges(self.source, replacements)


@dataclass(frozen=True)
class Page:
    path: Path
    checkout: Path
    url: str
    label: str

    @property
    def key(self):
        return self.path.relative_to(self.checkout).as_posix()

    def copy(self, data):
        source = data.decode("utf-8")
        if self.path.suffix == ".md":
            from notes import NoteCopy

            return NoteCopy(source, self.label)
        return PageCopy(source)


class Site:
    def __init__(self, root, html_dir, notes_home, html_fallback):
        self.root = root.resolve()
        self.html_root = (self.root / html_dir).resolve()
        if not self.html_root.is_relative_to(self.root):
            raise ValueError("The HTML directory must be within the checkout.")
        self.html_checkout = self.root
        if html_fallback and not (self.html_root / "index.html").is_file():
            fallback = (self.root / html_fallback).resolve()
            if (fallback / "index.html").is_file():
                self.html_root = self.html_checkout = fallback
        self.notes_home = notes_home

    def pages(self):
        pages = {}
        for path in sorted(self.html_root.glob("*.html")):
            if not path.is_file() or path.is_symlink():
                continue
            label = "Home" if path.stem == "index" else path.stem.replace("-", " ")
            page = Page(path, self.html_checkout, "/" + quote(path.name), label)
            pages[page.key] = page
        if self.notes_home:
            for path in sorted(self.root.glob("*.md")):
                if not path.is_file() or path.is_symlink():
                    continue
                pages[path.name] = Page(path, self.root, "/" + quote_plus(path.stem), path.stem)
        return pages

    def get_page(self, request, pages):
        if request == "/":
            index = self.html_root.relative_to(self.html_checkout) / "index.html"
            return pages.get(index.as_posix()) or pages.get(self.notes_home)
        for page in pages.values():
            if page.path.suffix == ".md":
                if unquote_plus(request) in ("/" + page.path.stem, "/" + page.path.name):
                    return page
            elif unquote(request) in ("/" + page.path.name, "/" + page.path.stem):
                return page
        return None

    def asset(self, request):
        name = unquote(request).removeprefix("/")
        if name.startswith("__changes/") and name.removeprefix("__changes/") in EDITOR_FILES:
            return EDITOR_DIR / name.removeprefix("__changes/")
        relative = Path(name)
        if relative.suffix.lower() not in ASSET_TYPES or any(part.startswith(".") for part in relative.parts):
            return None
        for directory in (self.html_root, self.root):
            path = (directory / relative).resolve()
            if path.is_relative_to(directory) and path.is_file():
                return path
        return None


class Conflict(Exception):
    pass


def edit_page(page, revision, values):
    path = page.path
    # The checkout lock also serializes editors started on different ports.
    lock = os.open(page.checkout, os.O_RDONLY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        data = path.read_bytes()
        if sha256(data).hexdigest() != revision:
            raise Conflict
        copy = page.copy(data)
        updated = apply_edits(copy.source, copy.fields, values).encode("utf-8")
        if updated != data:
            write_page(path, data, updated)
        return sha256(updated).hexdigest()
    finally:
        os.close(lock)


def write_page(path, original, updated):
    draft = None
    try:
        with NamedTemporaryFile(dir=path.parent, prefix=f".{path.name}.", delete=False) as handle:
            draft = Path(handle.name)
            handle.write(updated)
            os.fchmod(handle.fileno(), S_IMODE(path.stat().st_mode))
            handle.flush()
            os.fsync(handle.fileno())
        if path.read_bytes() != original:
            raise Conflict
        draft.replace(path)
    finally:
        if draft:
            draft.unlink(missing_ok=True)


class ChangesHandler(BaseHTTPRequestHandler):
    timeout = 15

    def send_body(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", (
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; "
            "base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
        ))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_json(self, status, **values):
        self.send_body(status, json.dumps(values).encode(), "application/json; charset=utf-8")

    def local_host(self):
        port = self.server.server_port
        return self.headers.get("Host") in {f"127.0.0.1:{port}", f"localhost:{port}"}

    def do_GET(self):
        if not self.local_host():
            self.send_json(403, error="Open the editor at its local address.")
            return
        request = self.path.partition("?")[0]
        site = self.server.site
        try:
            pages = site.pages()
            page = site.get_page(request, pages)
            if page:
                data = page.path.read_bytes()
                copy = page.copy(data)
                navigation = [{"key": key, "url": item.url, "label": item.label} for key, item in pages.items()]
                markup = editor_markup(page.key, sha256(data).hexdigest(), self.server.token, navigation, copy.fields)
                html = copy.preview(markup)
                self.send_body(200, html.encode("utf-8"), "text/html; charset=utf-8")
                return
            asset = site.asset(request)
            if asset:
                content_type = mimetypes.guess_type(asset.name)[0] or "application/octet-stream"
                self.send_body(200, asset.read_bytes(), content_type)
                return
        except (FileNotFoundError, IsADirectoryError, ValueError):
            pass
        except RuntimeError as error:
            self.send_json(500, error=str(error))
            return
        self.send_json(404, error="Page or asset not found.")

    do_HEAD = do_GET

    def do_POST(self):
        if not self.local_host() or self.headers.get("Origin") != f"http://{self.headers.get('Host')}":
            self.send_json(403, error="Save must come from the local editor.")
            return
        if self.path != SAVE_PATH:
            self.send_json(404, error="Unknown editor action.")
            return
        supplied_token = self.headers.get("X-Changes-Token", "").encode("utf-8")
        if not compare_digest(supplied_token, self.server.token.encode()):
            self.send_json(403, error="This editor session ended. Reload the page to reconnect.")
            return
        if self.headers.get_content_type() != "application/json":
            self.send_json(415, error="Expected JSON from the editor.")
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if not 0 < length <= MAX_SAVE_BYTES:
            self.send_json(413, error="The save is empty or too large.")
            return
        try:
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError
            key, revision, values = (payload.get(field) for field in ("page", "revision", "changes"))
            site = self.server.site
            page = site.pages().get(key) if isinstance(key, str) else None
            if not page:
                raise ValueError("Choose a page from this website.")
            if not isinstance(revision, str) or not isinstance(values, dict):
                raise ValueError("The change did not include a page revision and text fields.")
            saved = edit_page(page, revision, values)
        except Conflict:
            self.send_json(409, error="This page changed on disk. Your edits are still here. Reload to get the latest source before saving again.")
        except (ValueError, RecursionError):
            self.send_json(400, error="The editor sent an invalid text change.")
        except RuntimeError as error:
            self.send_json(500, error=str(error))
        except OSError:
            self.send_json(500, error="Could not write the page. Check the checkout and try again.")
        else:
            self.send_json(200, revision=saved)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8001, help="loopback HTTP port")
    parser.add_argument("--root", type=Path, required=True, help="checkout being edited")
    parser.add_argument("--html-dir", default=".", help="directory of HTML pages within the checkout")
    parser.add_argument("--html-fallback", help="another local checkout to serve when the HTML directory has no homepage")
    parser.add_argument("--notes-home", help="Markdown home page when there is no HTML index")
    args = parser.parse_args()
    site = Site(args.root, args.html_dir, args.notes_home, args.html_fallback)
    with ThreadingHTTPServer(("127.0.0.1", args.port), ChangesHandler) as server:
        server.token = token_urlsafe()
        server.site = site
        print(f"Website editor is open at http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
