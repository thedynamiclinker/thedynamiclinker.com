import hashlib
import io
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import catalog


def fixture(app):
    return dict(packageName=app['package'], versionName='test', versionCode=app['code'],
                url=catalog.HOSTS[0] + catalog.BASE + app['file'], sha256=app['sha256'])


class CatalogTest(unittest.TestCase):
    def setUp(self):
        self.rows = [fixture(app) for app in catalog.CONFIG.values()]
        self.data = catalog.feed(self.rows[::-1])

    def test_upgrade_preserves_installed_clients(self):
        legacy = {'schema': 1, 'apps': self.data['apps']}
        self.assertEqual(len(catalog.previous_rows(legacy)), 8)
        for count in (4, 5, 6, 7):
            prior = dict(legacy, additionalApps=self.data['additionalApps'][:count])
            self.assertEqual(len(catalog.previous_rows(prior)), 8 + count)
        self.assertEqual(len(catalog.previous_rows(self.data)), 16)
        self.assertEqual({r['url'].split('/')[-1] for r in self.data['additionalApps']},
                         {'yhwh-journal.apk', 'tabulate.apk', 'touchris-2.apk', 'loom.apk',
                          'alarm.apk', 'yhwh-helth.apk', 'ytdl.apk', 'wobot.apk'})

    def test_new_apps_cannot_replace_an_existing_package(self):
        extras = self.data['additionalApps']
        self.assertEqual(extras[-3]['packageName'], 'org.ld0.yhwh.helth')
        self.assertEqual(extras[-2]['packageName'], 'org.rootenterprise.ytdl')
        self.assertEqual(extras[-1]['packageName'], 'org.ld0.wobot')
        for count in (4, 5, 6, 7):
            for missing in range(count):
                for newer in extras[count:]:
                    bad = extras[:missing] + extras[missing+1:count] + [newer]
                    with self.assertRaises(ValueError):
                        catalog.previous_rows({**self.data, 'additionalApps': bad})

    def test_missing_duplicate_and_swapped_packages(self):
        for group in ('apps', 'additionalApps'):
            rows = self.data[group]
            for bad in (rows[1:], rows[1:] + [rows[1]],
                        [dict(rows[0], url=rows[1]['url'])] + rows[1:]):
                with self.assertRaises(ValueError):
                    catalog.previous_rows({**self.data, group: bad})

    def test_website_and_feed_agree(self):
        self.rows[0]['versionName'] = 'v1 <test>'
        page = catalog.render_page(self.rows)
        self.assertIn('v1 &lt;test&gt;', page)
        self.assertEqual(page.count('data-sha256='), len(self.rows))
        for row in self.rows:
            link = page.split('href="' + row['url'].removeprefix(catalog.HOSTS[0]) + '"')[-1]
            self.assertIn('data-sha256="' + row['sha256'] + '"', link.split('</a>')[0])
        with self.assertRaises(ValueError):
            catalog.render_page(self.rows[:-1])

    def test_first_refresh_checks_new_signers_and_release_floors(self):
        apk = b'test APK'
        digest = hashlib.sha256(apk).hexdigest()
        for key in catalog.GROUPS['additionalApps']:
            app = catalog.CONFIG[key]
            signature = 'Signer #1 certificate SHA-256 digest: ' + app['signer']
            metadata = "package: name='{}' versionCode='{}' versionName='test'"
            for code, signer in ((app['code'], signature), (app['code'] + 1, 'unknown'),
                                 (app['code'] + 1, signature)):
                tools = [signer, metadata.format(app['package'], code)]
                with TemporaryDirectory() as tmp, patch.object(catalog, 'tool', str), \
                        patch.object(catalog, 'get', return_value=io.BytesIO(apk)), \
                        patch.object(catalog.subprocess, 'check_output', side_effect=tools):
                    if code == app['code'] or signer != signature:
                        with self.assertRaises(ValueError):
                            catalog.verify(app, digest, None, Path(tmp))
                    else:
                        self.assertEqual(catalog.verify(app, digest, None, Path(tmp))['versionCode'], code)

    def test_single_current_ancestral_download(self):
        page = catalog.render_page(self.rows)
        self.assertEqual(page.count('download="ancestral.apk"'), 1)
        self.assertNotIn('checkpoint', page.lower())
        self.assertNotIn('ancestral-history', page)
        self.assertNotRegex(page, r'ancestral-[^"/]+[.]apk')
        row = page.split('id="ancestral"', 1)[1].split('</a>', 1)[0]
        self.assertIn('href="/yhwh/android/ancestral.apk"', row)
        self.assertIn('Version test · Build ' + str(catalog.CONFIG['ancestral']['code']), row)

    def test_unchanged_refresh_never_downloads_binaries_or_history(self):
        prior = catalog.previous_rows(self.data)
        with patch.dict(catalog.os.environ, {}, clear=True), \
                patch.object(catalog.sys, 'argv', ['catalog.py', 'deploy']), \
                patch.object(catalog, 'existing', return_value=prior), \
                patch.object(catalog, 'hashes', side_effect=lambda app: app['sha256']), \
                patch.object(catalog, 'get') as request, \
                patch.object(catalog.subprocess, 'run') as command, patch('builtins.print'):
            catalog.main()
        request.assert_not_called()
        command.assert_not_called()
