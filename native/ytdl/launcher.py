"""Ensure cancel or app termination also stops FFmpeg and any extractor children."""
import os
import signal
import threading

os.setsid()


def watch_parent():
    os.read(0, 1)  # A cancel byte, or EOF if Android stopped our service.
    os.killpg(os.getpgrp(), signal.SIGKILL)


threading.Thread(target=watch_parent, daemon=True).start()
from yt_dlp import main
main()
