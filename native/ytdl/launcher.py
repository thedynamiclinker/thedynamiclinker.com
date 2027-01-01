"""Run the pinned yt-dlp CLI. The same pipe delivers an optional session then watches for EOF."""
import io
import os
import re
import signal
import sys
import threading


def watch_parent():
    os.read(0, 1)  # A cancel byte, or EOF if Android stopped our service.
    os.killpg(os.getpgrp(), signal.SIGKILL)


def read_session(pipe, length):
    if not 0 < length <= 262144:
        raise ValueError('Invalid session size')
    data = pipe.read(length)
    if len(data) != length:
        raise EOFError('Session interrupted')
    return io.StringIO(data.decode('ascii'))


def signed_download(args, session):
    # Use yt-dlp's own CLI parser for all presets. A text stream keeps the
    # cookie jar (including any server updates on close) entirely in memory.
    from yt_dlp import YoutubeDL, parse_options
    from yt_dlp.utils import DownloadError

    parsed = parse_options(args)
    if len(parsed.urls) != 1 or not re.fullmatch(
            r'https://www\.youtube\.com/watch\?v=[a-zA-Z0-9_-]{11}', parsed.urls[0]):
        raise ValueError('Expected one YouTube video')
    opts = parsed.ydl_opts
    opts.update(cookiefile=session, allowed_extractors=['youtube'], cachedir=False)
    try:
        with YoutubeDL(opts) as ydl:
            return ydl.download(parsed.urls)
    except DownloadError:
        return 1  # yt-dlp already emitted the extractor error.


def run():
    os.setsid()
    os.environ['YTDLP_NO_PLUGINS'] = '1'
    length = os.environ.pop('YTDL_SESSION_LENGTH', None)
    session = read_session(sys.stdin.buffer, int(length)) if length is not None else None
    threading.Thread(target=watch_parent, daemon=True).start()
    from yt_dlp.version import __version__
    print(f'version={__version__}', flush=True)
    if session is not None:
        with session:
            return signed_download(sys.argv[1:], session)
    from yt_dlp import main
    main()


if __name__ == '__main__':
    sys.exit(run())
