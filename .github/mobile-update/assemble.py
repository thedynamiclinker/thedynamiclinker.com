"""Repackage only the pinned Android manifest version and explicit workshop assets."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import struct
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
PREVIOUS = json.loads((ROOT / "previous.json").read_text())


def need(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def new_version(old):
    major, minor, patch = old.split(".")
    return f"{major}.{minor}.{int(patch) + 1}"


def manifest(data, app):
    """Update Android's two typed version attributes in its compiled XML document."""
    out = bytearray(data)
    def val(fmt, offset):
        return struct.unpack_from("<" + fmt, out, offset)
    kind, head, size = val("HHI", 0)
    need((kind, head, size) == (3, 8, len(data)), "Unknown manifest format")
    pool, ids, version_done, code_done = None, [], False, False
    pos = head
    while pos < size:
        kind, header, length = val("HHI", pos)
        need(header >= 8 and length >= header and pos + length <= size, "Invalid Android XML chunk")
        if kind == 1:
            count, _, flags, start, _ = val("IIIII", pos + 8)
            need(not flags & 0x100, "Unexpected UTF-8 Android manifest string pool")
            pool = [pos + start + val("I", pos + header + 4 * i)[0] for i in range(count)]
        elif kind == 0x180:
            ids = list(val("I" * ((length - header) // 4), pos + header))
        elif kind == 0x102:
            start, stride, count = val("HHH", pos + header + 8)
            for i in range(count):
                attr = pos + header + start + i * stride
                _, name, raw, _, _, typ, value = val("IIIHBBI", attr)
                res = ids[name] if name < len(ids) else 0
                if res == 0x0101021b:
                    need(not code_done and typ in (16, 17) and value == app["code"] and raw == 0xffffffff, "Unexpected existing Android version code")
                    struct.pack_into("<I", out, attr + 16, value + 1)
                    code_done = True
                elif res == 0x0101021c:
                    need(not version_done and typ == 3 and raw in (0xffffffff, value), "Unexpected existing Android version name")
                    old = app["version"]
                    new = new_version(old)
                    begin = pool[value] + 2
                    end = begin + len(old) * 2
                    need(len(new) == len(old) and val("H", begin - 2)[0] == len(old) and data[begin:end].decode("utf-16le") == old, "Unrecognized version string")
                    out[begin:end] = new.encode("utf-16le")
                    version_done = True
        pos += length
    need(code_done and version_done, "Both native version fields are required")
    return bytes(out)


def assemble(app_id, source, destination, entries=None):
    app = PREVIOUS[app_id]
    need(sha(source.read_bytes()) == app["sha256"], f"{app_id}: unexpected base APK")
    changes = entries if entries is not None else json.loads((ROOT / "changes.json").read_text())[app_id]
    need(bool(changes), f"{app_id}: no changes")
    with ZipFile(source) as original, ZipFile(destination, "w") as output:
        names = original.namelist()
        need(len(names) == len(set(names)) and changes.keys() <= set(names), "Unexpected base archive contents")
        for info in original.infolist():
            path = info.filename
            if re.fullmatch(r"META-INF/(?:MANIFEST\.MF|[^/]+\.(?:SF|RSA|DSA|EC))", path, re.I):
                continue
            raw = original.read(info)
            if path == "AndroidManifest.xml":
                raw = manifest(raw, app)
            elif path in changes:
                record = changes[path]
                need(sha(raw) == record["before"], f"{app_id}: changed base asset {path}")
                need(re.fullmatch(r"[0-9a-f]{64}", record["after"]), "Invalid blob hash")
                raw = (ROOT / "blobs" / record["after"]).read_bytes()
                need(sha(raw) == record["after"], "Replacement digest changed")
            entry = ZipInfo(path, info.date_time)
            entry.compress_type = info.compress_type
            entry.external_attr = info.external_attr
            entry.create_system = info.create_system
            output.writestr(entry, raw, compresslevel=6)

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("app", choices=PREVIOUS)
    ap.add_argument("base", type=Path)
    ap.add_argument("output", type=Path)
    args = ap.parse_args()
    assemble(args.app, args.base, args.output)
