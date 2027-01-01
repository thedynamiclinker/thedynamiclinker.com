"""Exercise the APK's exact downloader, options and title/progress protocol with local media."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import io
import os
import shutil
import signal
import ssl
import subprocess
import sys
import tempfile
import threading
import zipfile

root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as folder, zipfile.ZipFile(sys.argv[1]) as apk:
    base = Path(folder)
    for exe in ("python", "ffmpeg", "ffprobe", "qjs"):
        assert apk.read("lib/arm64-v8a/lib" + exe + ".so").startswith(b"\x7fELF")
    packages = "python/usr/lib/python3.12/site-packages/"
    with zipfile.ZipFile(io.BytesIO(apk.read("assets/runtime.zip"))) as runtime:
        assert len(runtime.namelist()) == len(set(runtime.namelist()))
        runtime.extract("launcher.py", base)
        for entry in runtime.namelist():
            if entry.startswith(packages + "yt_dlp") or entry.startswith(packages + "certifi"):
                runtime.extract(entry, base)
        links = dict(item.split("\t") for item in runtime.read("links").decode().splitlines())
        for name, destination in links.items():
            assert (Path(name).parent / destination).as_posix() in set(runtime.namelist()).union(links)

    def run(*args):
        subprocess.run(args, cwd=base, check=True)

    run("java", "-m", "jdk.compiler/com.sun.tools.javac.Main", "-d", base,
        root / "src/Options.java", root / "src/YouTube.java", root / "tests/Command.java")
    run("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
        "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost",
        "-keyout", "key.pem", "-out", "cert.pem")
    ca = base / packages / "certifi/cacert.pem"
    ca.write_bytes(ca.read_bytes() + b"\n" + (base / "cert.pem").read_bytes())
    public = base / "web"
    public.mkdir()
    run("ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "color=size=160x90:rate=12",
        "-f", "lavfi", "-i", "sine=frequency=440", "-t", "1", "-c:v", "mpeg4", "-c:a", "aac",
        public / "sample.mp4")
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(base / "cert.pem", base / "key.pem")
    waiting = threading.Event()
    release = threading.Event()

    class Handler(SimpleHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/cancel.mp4":
                waiting.set()
                release.wait(10)
                return
            super().do_GET()

    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=public)) as server:
        server.socket = context.wrap_socket(server.socket, server_side=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"https://localhost:{server.server_port}/sample.mp4"
        for mode in ("VIDEO", "MP3", "BEST"):
            work = base / mode
            work.mkdir()
            cmd = subprocess.check_output(["java", "-cp", base, "org.rootenterprise.ytdl.Command",
                url, mode, shutil.which("ffmpeg"), "/nonexistent/qjs"], text=True).splitlines()
            with subprocess.Popen([sys.executable, "-S", "-B", "-u", base / "launcher.py", *cmd],
                env={**os.environ, "PYTHONPATH": str(base / packages), "SSL_CERT_FILE": str(ca),
                     "NO_PROXY": "localhost", "no_proxy": "localhost"}, cwd=work, text=True, stdin=subprocess.PIPE,
                stderr=subprocess.STDOUT, stdout=subprocess.PIPE) as process:
                try:
                    status = process.wait(timeout=60)
                except subprocess.TimeoutExpired:
                    process.stdin.close()
                    raise
                output = process.stdout.read()
                print(mode, output)
                assert status == 0
            ext = "mp3" if mode == "MP3" else "mp4"
            assert 'title="sample"' in output and "percent=" in output and "complete=" + ext in output
            streams = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type",
                "-of", "csv=p=0", work / ("media." + ext)], text=True).splitlines()
            assert sorted(streams) == (["audio"] if mode == "MP3" else ["audio", "video"])
        cmd[-1] = url.replace("sample.mp4", "cancel.mp4")
        with subprocess.Popen([sys.executable, "-S", "-B", "-u", base / "launcher.py", *cmd],
                env={**os.environ, "PYTHONPATH": str(base / packages), "SSL_CERT_FILE": str(ca),
                     "NO_PROXY": "localhost", "no_proxy": "localhost"}, cwd=base, stdin=subprocess.PIPE) as process:
            try:
                assert waiting.wait(15), "The cancellation fixture did not connect"
                process.stdin.close()
                assert process.wait(timeout=5) == -signal.SIGKILL
                assert not (base / "media.mp4").exists()
                print("Cancellation passed")
            finally:
                release.set()
        server.shutdown()
