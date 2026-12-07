"""Render local Obsidian notes and map visible copy back to Markdown."""

from dataclasses import dataclass
from html import escape
import json
import re
import subprocess
from urllib.parse import quote_plus


MARKDOWN = "commonmark_x+sourcepos+wikilinks_title_after_pipe-smart-raw_html"
POSITION = re.compile(r"(\d+):(\d+)-(\d+):(\d+)")
EMPTY_TEXT = "\u200b"


def pandoc(source, input_format, output_format):
    try:
        result = subprocess.run(
            ["pandoc", "--from", input_format, "--to", output_format, "--wrap=none"],
            input=source, text=True, capture_output=True, check=True, timeout=10,
        )
    except FileNotFoundError as error:
        raise RuntimeError("Install Pandoc to preview and edit Obsidian notes.") from error
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
        raise RuntimeError("Pandoc could not render this Obsidian note.") from error
    return result.stdout


@dataclass(frozen=True)
class NoteField:
    start: int
    end: int
    value: str
    label: str
    kind: str
    prefix: str = ""

    def source_text(self, value):
        value = value.replace("\r\n", "\n").replace("\r", "\n")
        if not value:
            return self.prefix + "&#8203;"
        # Entities preserve literal Markdown punctuation, including pipes inside
        # table cells and Obsidian link aliases.
        encoded = re.sub(r"[&\\`*_{}\[\]<>#|~!=+\-]", lambda match: f"&#{ord(match[0])};", value)
        encoded = re.sub(r"^(\d+)([.)])", lambda match: f"{match[1]}&#{ord(match[2])};", encoded)
        encoded = encoded.replace("\n", "&#10;")
        leading = len(encoded) - len(encoded.lstrip(" \t"))
        body = encoded[leading:]
        trailing = len(body) - len(body.rstrip(" \t"))
        end = len(body) - trailing
        edges = lambda text: "".join(f"&#{ord(char)};" for char in text)
        return self.prefix + edges(encoded[:leading]) + body[:end] + edges(body[end:])


class NoteCopy:
    def __init__(self, source, title):
        self.source = source
        self.title = title
        self.line_offsets = [0, *(match.end() for match in re.finditer("\n", source))]
        self.fields = []
        self.document = json.loads(pandoc(source, MARKDOWN, "json"))
        self.document["blocks"] = self.rewrite(self.document["blocks"], "Page text")

    def position(self, attributes):
        for key, value in attributes[2]:
            match = POSITION.fullmatch(value) if key == "data-pos" else None
            if match:
                a, b, c, d = map(int, match.groups())
                if a <= len(self.line_offsets) and c <= len(self.line_offsets):
                    return self.line_offsets[a - 1] + b - 1, self.line_offsets[c - 1] + d - 1
        return None

    def marker(self, start, end, text, label, prefix=""):
        value = "" if text == EMPTY_TEXT else text
        index = len(self.fields)
        self.fields.append(NoteField(start, end, value, label, "text", prefix))
        return {
            "t": "Span",
            "c": [["", [], [["change-id", str(index)]]], [{"t": "Str", "c": value}]],
        }

    def plain_span(self, node):
        if not isinstance(node, dict) or node.get("t") != "Span":
            return None
        attributes, content = node["c"]
        if not any(key == "wrapper" for key, value in attributes[2]):
            return None
        if any(part["t"] not in {"Str", "Space", "SoftBreak"} for part in content):
            return None
        text = "".join(part["c"] if part["t"] == "Str" else " " for part in content)
        return self.position(attributes), text

    def rewrite_list(self, items, label):
        result = []
        run = []

        def flush():
            first = next((i for i, (_, span, value) in enumerate(run) if span and value.strip()), None)
            if first is None:
                result.extend(node for node, _, _ in run)
            else:
                last = max(i for i, (_, span, value) in enumerate(run) if span and value.strip())
                start, _ = run[first][1]
                _, end = run[last][1]
                value = "".join(text for _, _, text in run[first:last + 1])
                result.extend(node for node, _, _ in run[:first])
                result.append(self.marker(start, end, value, label))
                result.extend(node for node, _, _ in run[last + 1:])
            run.clear()

        last_end = None
        for node in items:
            plain = self.plain_span(node)
            if plain is None:
                flush()
                last_end = None
                result.append(self.rewrite(node, label))
                continue
            span, value = plain
            if span:
                start, end = span
                if last_end is not None and (start < last_end or self.source[last_end:start].strip()):
                    flush()
                last_end = end
            run.append((node, span, value))
        flush()
        return result

    def rewrite(self, node, label):
        if isinstance(node, list):
            return self.rewrite_list(node, label)
        if not isinstance(node, dict) or "c" not in node:
            return node
        kind, content = node["t"], node["c"]
        if kind == "Header":
            level, attrs, inlines = content
            return {**node, "c": [level, attrs, self.rewrite_list(inlines, "Heading")]}
        if kind == "Link":
            return self.link(node)
        if kind == "Image":
            return self.image(node)
        label = {"Emph": "Italic text", "Strong": "Bold text", "BlockQuote": "Quotation"}.get(kind, label)
        return {**node, "c": self.rewrite(content, label)}

    def link(self, node):
        attrs, inlines, destination = node["c"]
        span = self.position(attrs)
        if "wikilink" not in attrs[1] or not span:
            return {**node, "c": [attrs, self.rewrite_list(inlines, "Link text"), destination]}
        start, end = span
        raw = self.source[start + 2:end - 2]
        target, separator, _ = raw.partition("|")
        title = "".join(item["c"] if item["t"] == "Str" else " " for item in inlines)
        prefix = "" if separator else target + "|"
        alias_start = start + 2 + (len(target) + 1 if separator else 0)
        marker = self.marker(alias_start, end - 2, title, "Link text", prefix)
        href = "/" + quote_plus(destination[0].removesuffix(".md"))
        return {**node, "c": [attrs, [marker], [href, destination[1]]]}

    def image(self, node):
        attrs, inlines, destination = node["c"]
        span = self.position(attrs)
        if not span:
            return node
        start, end = span
        match = re.match(r"!\[((?:\\.|[^\]\\])*)\]", self.source[start:end])
        if not match or any(item["t"] not in {"Str", "Space"} for item in inlines):
            return node
        raw_alt = match[1]
        text = "".join(item["c"] if item["t"] == "Str" else " " for item in inlines)
        size = re.search(r"\|(\d+)$", raw_alt)
        if size:
            text = text.removesuffix(size[0])
            raw_alt = raw_alt.removesuffix(size[0])
            attrs[2].append(["width", size[1]])
        self.fields.append(NoteField(start + 2, start + 2 + len(raw_alt), text, "Image description", "attribute"))
        return {**node, "c": [attrs, [{"t": "Str", "c": text}], destination]}

    def preview(self, markup):
        body = pandoc(json.dumps(self.document), "json", "html")
        return (
            '<!doctype html><html lang="en"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width, initial-scale=1">'
            f'<title>{escape(self.title)}</title><link rel="stylesheet" href="/publish.css">'
            f'<link rel="stylesheet" href="/__changes/notes.css">{markup}</head>'
            '<body class="theme-light"><main class="published-container">'
            f'<article class="markdown-preview-view">{body}</article></main></body></html>'
        )
