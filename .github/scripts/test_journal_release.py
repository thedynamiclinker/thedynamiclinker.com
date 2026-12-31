"""Offline checks for the scheduled LD0 journal publisher."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('journal', Path(__file__).with_name('journal-release.py'))
j = importlib.util.module_from_spec(spec)
with patch.dict(os.environ, RUNNER_TEMP=tempfile.gettempdir()):
    spec.loader.exec_module(j)


class JournalReleaseTest(unittest.TestCase):
    def setUp(self):
        signed = 'a'*64
        self.item = dict(android_code=42, ios_build=8, android_sha256='b'*64,
                         ios_sha256='c'*64, revision='d'*40)
        self.row = dict(packageName=j.PACKAGE, versionCode=42, sha256=signed,
                        url='https://ld0.org'+j.APK)
        self.live = {}
        for host in j.HOSTS:
            self.live[host+j.APK] = {'x-journal-build':'42', 'etag':f'"sha256-{signed}"'}
            self.live[host+j.IPA] = {'x-journal-build':'8', 'etag':f'"sha256-{self.item["ios_sha256"]}"'}
            self.live[host+j.APK+'?build=42'] = self.live[host+j.APK].copy()
            self.live[host+j.IPA+'?build=8'] = self.live[host+j.IPA].copy()
            self.live[host+j.COO] = (f'<article id="yhwh-journal"><a href="{j.ORIGIN}"></a>'
                                     f'<a href="{j.IPA}"></a></article>').encode()
            self.live[host+j.CEO] = (f'<a id="yhwh-journal" href="{j.APK}">'
                                     f'<small data-sha256="{signed}">Build 42</small></a>').encode()
            self.live[host+j.CEO+'updates.json'] = json.dumps(dict(schema=1, additionalApps=[self.row]))
        self.enterContext(patch.dict(os.environ, GITHUB_EVENT_NAME='schedule'))
        self.enterContext(patch.object(j, 'release', return_value=self.item))
        self.enterContext(patch.object(j, 'fetch', lambda url, head=False: self.live[url]))
        self.output = self.enterContext(patch.object(j, 'output'))

    def test_current_is_a_noop(self):
        j.check()
        j.check_coo()
        self.output.assert_not_called()

    def test_stale_feed_on_one_domain_only_refreshes_index(self):
        for rows in ([], [self.row, self.row], [dict(self.row, versionCode=41)],
                     [dict(self.row, sha256=self.item['android_sha256'])]):
            self.live[j.HOSTS[1]+j.CEO+'updates.json'] = json.dumps(dict(schema=1, additionalApps=rows))
            j.check()
            self.output.assert_called_once_with('refresh')
            self.output.reset_mock()

    def test_wait_for_actual_listing(self):
        url = j.HOSTS[0]+j.CEO
        current = self.live.pop(url)
        self.live[url] = current.replace(b'Build 42', b'Build 41')
        j.check()
        self.output.assert_called_once_with('refresh')
        with patch.object(j.time, 'sleep', side_effect=lambda seconds: self.live.update({url: current})):
            j.verify()

    def test_stale_public_download_requires_publication(self):
        for path, field in [(j.APK, 'x-journal-build'), (j.IPA, 'etag'), (j.APK, 'etag')]:
            with patch.dict(self.live[j.HOSTS[1]+path], {field:'stale'}):
                j.check()
                self.output.assert_called_once_with('publish')
                self.output.reset_mock()

    def test_stale_query_download_requires_publication(self):
        for path in (j.APK+'?build=42', j.IPA+'?build=8'):
            for field in ('x-journal-build', 'etag'):
                with patch.dict(self.live[j.HOSTS[0]+path], {field:'stale'}):
                    j.check()
                    self.output.assert_called_once_with('publish')
                    self.output.reset_mock()

    def test_broken_coo_link_is_reported(self):
        self.live[j.HOSTS[0]+j.COO] = b''
        with self.assertRaisesRegex(ValueError, 'COO'):
            j.check_coo()


if __name__ == '__main__':
    unittest.main()
