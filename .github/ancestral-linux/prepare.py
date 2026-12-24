import hashlib
import json
import shutil
import sys
from pathlib import Path

source, target = map(Path, sys.argv[1:])
chunks = target / "public/chunks"
chunks.mkdir(parents=True)
manifest = {}
for kind, pattern in (("gui", "Ancestral-*-linux-x64.AppImage"), ("tty", "Ancestral-*-tty-linux-x64.tar.gz")):
    file, = source.glob(pattern)
    chunk_size = 8 * 1024 * 1024
    digest = hashlib.sha256()
    size = file.stat().st_size
    if not 0 < size < 240 * 1024 * 1024:
        raise ValueError("Invalid package size")
    with file.open("rb") as package:
        for index, part in enumerate(iter(lambda: package.read(chunk_size), b"")):
            digest.update(part)
            (chunks / f"{kind}-{index}.bin").write_bytes(part)
    manifest[kind] = dict(name=file.name, sha=digest.hexdigest(), size=size, type=kind, chunkSize=chunk_size)
(target / "manifest.json").write_text(json.dumps(manifest))
shutil.copy(Path(__file__).with_name("download.mjs"), target)
shutil.copy(Path(__file__).with_name("wrangler.jsonc"), target)
