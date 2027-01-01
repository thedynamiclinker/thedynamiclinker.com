"""Offline check of Android's arguments, the session pipe and the pinned yt-dlp parser."""
import io
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
os.environ['YTDLP_NO_PLUGINS'] = '1'
from launcher import read_session, signed_download
from yt_dlp import YoutubeDL, parse_options
from yt_dlp.utils import DownloadError

URL = 'https://www.youtube.com/watch?v=AbCdEf_-123'
FFMPEG = shutil.which('ffmpeg') or '/unused/ffmpeg'
SESSION = (b'# Netscape HTTP Cookie File\n'
           b'.youtube.com\tTRUE\t/\tTRUE\t0\tLOGIN_INFO\tfixture-login\n'
           b'.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tfixture-id\n')


@patch.object(YoutubeDL, 'download', autospec=True)
class SessionTest(unittest.TestCase):
    def test_presets(self, download):
        with tempfile.TemporaryDirectory() as classes:
            subprocess.run(['java', '-m', 'jdk.compiler/com.sun.tools.javac.Main', '-d', classes,
                            'src/Options.java', 'src/YouTube.java', 'tests/Command.java'], cwd=root, check=True)
            for mode, fmt in [('VIDEO', None), ('MP3', 'bestaudio/best'), ('BEST', 'bv*+ba/b')]:
                with self.subTest(mode=mode):
                    args = subprocess.check_output([
                        'java', '-cp', classes, 'org.rootenterprise.ytdl.Command',
                        'https://youtu.be/AbCdEf_-123?list=PL&si=drop', mode,
                        FFMPEG, '/unused/qjs'], text=True).splitlines()
                    self.assertEqual(args[-2:], ['--', URL])
                    guest = parse_options(args).ydl_opts
                    terminal = parse_options(['--ignore-config', '--', URL]).ydl_opts
                    for key in ('http_headers', 'extractor_args', 'source_address', 'cookiefile'):
                        self.assertEqual(guest.get(key), terminal.get(key))
                    self.assertEqual(guest['sleep_interval_requests'], 0.75)
                    pipe = io.BytesIO(SESSION + b'!')  # Leave the cancel byte for the watcher.
                    with read_session(pipe, len(SESSION)) as session:
                        self.assertEqual(pipe.read(), b'!')
                        download.side_effect = lambda ydl, urls: self.check_request(ydl, urls, session, mode, fmt)
                        self.assertEqual(signed_download(args, session), 0)
                        download.assert_called_once()
                        download.reset_mock()

    def check_request(self, ydl, urls, session, mode, fmt):
        self.assertEqual(urls, [URL])
        self.assertEqual(list(ydl._ies), ['Youtube'])
        self.assertTrue(ydl.get_info_extractor('Youtube').is_authenticated)
        for origin in ('http://www.youtube.com', 'https://youtube.com.invalid', 'https://google.com'):
            self.assertFalse(ydl.cookiejar.get_cookie_header(origin))
        opts = ydl.params
        self.assertIs(opts['cookiefile'], session)
        self.assertTrue(opts['noplaylist'])
        self.assertFalse(opts['simulate'] or opts['cachedir'] or opts['remote_components'])
        self.assertEqual(opts['ffmpeg_location'], FFMPEG)
        self.assertEqual(opts['js_runtimes'], {'quickjs': {'path': '/unused/qjs'}})
        self.assertEqual(opts['format'], fmt)
        self.assertEqual(opts['outtmpl']['default'], 'media.%(ext)s')
        self.assertEqual(opts['forceprint']['after_move'], ['complete=%(ext)s'])
        audio = [p['preferredcodec'] for p in opts['postprocessors'] if p['key'] == 'FFmpegExtractAudio']
        self.assertEqual(audio, ['mp3'] if mode == 'MP3' else [])
        return 0

    def test_rejects_unscoped_requests(self, download):
        for urls in ([], [URL, URL], [URL + '&list=PL'], [URL[:-1]], [URL.replace('https:', 'http:')],
                     [URL.replace('youtube.com', 'youtube.com.invalid')]):
            with self.subTest(urls=urls), self.assertRaises(ValueError):
                signed_download(['--ignore-config', '--', *urls], io.StringIO())
        download.assert_not_called()

    def test_bad_frames(self, download):
        for size, error in ((-1, ValueError), (0, ValueError), (262145, ValueError),
                            (len(SESSION) + 1, EOFError)):
            with self.subTest(size=size), self.assertRaises(error):
                read_session(io.BytesIO(SESSION), size)

    def test_extractor_failure(self, download):
        download.side_effect = DownloadError('synthetic failure')
        with read_session(io.BytesIO(SESSION), len(SESSION)) as session:
            self.assertEqual(signed_download(['--ignore-config', '--', URL], session), 1)


if __name__ == '__main__':
    unittest.main()
