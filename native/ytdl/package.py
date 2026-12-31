"""Assemble the Android executables and the pinned Python environment."""
from io import BytesIO
from pathlib import Path
import stat
import struct
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED, ZIP_STORED


def verify_arm64(name, data):
    if not data.startswith(b"\x7fELF"):
        return
    if data[4:6] != b"\x02\x01" or struct.unpack_from("<H", data, 18)[0] != 183:
        raise ValueError(f"Wrong architecture for {name}")
    table = struct.unpack_from("<Q", data, 32)[0]
    size, count = struct.unpack_from("<HH", data, 54)
    for i in range(count):
        offset = table + i * size
        if struct.unpack_from("<I", data, offset)[0] == 1:
            if struct.unpack_from("<Q", data, offset + 48)[0] < 16384:
                raise ValueError(f"Missing 16 KB page support for {name}")


def pack(archive, name, data, compression=ZIP_DEFLATED):
    if name in archive.NameToInfo or name.startswith("/") or ".." in Path(name).parts:
        raise ValueError(f"Duplicate or invalid package entry {name}")
    if isinstance(data, bytes):
        verify_arm64(name, data)
    # A fixed timestamp keeps the runtime independent of the checkout date.
    archive.writestr(ZipInfo(name), data, compress_type=compression)


tmp, cache = map(Path, sys.argv[1:])
abi = "arm64-v8a"
packages = "python/usr/lib/python3.12/site-packages/"
links = []
webp = tmp / "webp/data/data/com.termux/files/usr"
updated = {f"ffmpeg/usr/lib/{f.name}": f for f in (webp / "lib").glob("*.so")}
with ZipFile(tmp / "base.apk", "a", ZIP_DEFLATED) as apk:
    pack(apk, "classes.dex", (tmp / "dex/classes.dex").read_bytes())
    # Only Android's installer extracts the executable files. Keep the supporting
    # libraries and their relative symlinks in the same layout as the upstream AAR.
    with ZipFile(tmp / "runtime.zip", "w", ZIP_DEFLATED) as runtime:
        for name, folder, bins in [
            ("library", "python", ["python", "qjs"]),
            ("ffmpeg", "ffmpeg", ["ffmpeg", "ffprobe"]),
        ]:
            with ZipFile(cache / (name + ".aar")) as aar:
                for binary in bins:
                    item = f"{abi}/lib{binary}.so"
                    pack(apk, "lib/" + item, aar.read("jni/" + item))
                data = aar.read(f"jni/{abi}/lib{folder}.zip.so")
            with ZipFile(BytesIO(data)) as libs:
                for entry in libs.infolist():
                    if entry.is_dir():
                        continue
                    path = folder + "/" + entry.filename
                    if path in updated:
                        pack(runtime, path, updated.pop(path).read_bytes())
                    elif stat.S_ISLNK(entry.external_attr >> 16):
                        dest = libs.read(entry).decode()
                        if not dest or Path(dest).is_absolute() or ".." in Path(dest).parts:
                            raise ValueError(f"Unexpected runtime link {dest}")
                        links.append(f"{path}\t{dest}\n")
                    else:
                        pack(runtime, path, libs.read(entry))
        if updated:
            raise ValueError("Unmatched WebP libraries")
        pack(runtime, "notices/libwebp", (webp / "share/doc/libwebp/copyright").read_bytes())
        pack(runtime, "notices/GPL-3", Path("/usr/share/common-licenses/GPL-3").read_bytes())
        pack(runtime, "notices/README.md", Path("README.md").read_bytes())
        pack(runtime, "links", "".join(links))
        pack(runtime, "launcher.py", Path("launcher.py").read_bytes())
        for wheel in ["ytdlp", "ejs", "certifi"]:
            with ZipFile(cache / (wheel + ".whl")) as source:
                for entry in source.namelist():
                    if not entry.endswith("/"):
                        pack(runtime, packages + entry, source.read(entry))
        for required in ["yt_dlp/__main__.py", "yt_dlp_ejs/__init__.py", "certifi/cacert.pem"]:
            runtime.getinfo(packages + required)
    pack(apk, "assets/runtime.zip", (tmp / "runtime.zip").read_bytes(), ZIP_STORED)
