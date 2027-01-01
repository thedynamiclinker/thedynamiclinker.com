import hashlib
import io
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import catalog


def fixture(app):
    return dict(packageName=app['package'], versionName='test', versionCode=app['code'],
                url=catalog.HOSTS[0] + catalog.BASE + app['file'], sha256=app['sha256'],
                minSdk=26, abis=[])


class CatalogTest(unittest.TestCase):
    def setUp(self):
        self.rows = [fixture(app) for app in catalog.CONFIG.values()]
        self.data = catalog.feed(self.rows[::-1])

    def test_upgrade_preserves_installed_clients(self):
        legacy = {'schema': 1, 'apps': self.data['apps']}
        self.assertEqual(len(catalog.previous_rows(legacy)), 8)
        extras = self.data['additionalApps']
        for count in range(4):
            with self.assertRaises(ValueError):
                catalog.previous_rows(dict(legacy, additionalApps=extras[:count]))
        for count in range(4, len(extras) + 1):
            prior = dict(legacy, additionalApps=extras[:count])
            self.assertEqual(len(catalog.previous_rows(prior)), 8 + count)
        self.assertEqual(len(catalog.previous_rows(self.data)), len(catalog.CONFIG))
        self.assertEqual([r['url'].split('/')[-1] for r in extras[:10]],
                         ['yhwh-journal.apk', 'tabulate.apk', 'touchris-2.apk', 'loom.apk',
                          'alarm.apk', 'yhwh-helth.apk', 'ytdl.apk', 'wobot.apk',
                          'abc-house.apk', 'bts-house.apk'])

    def test_append_future_apps_without_changing_schema_or_dropping_prior_rows(self):
        future = {name: dict(catalog.CONFIG['wobot'], file=name + '.apk', package='org.ld0.' + name)
                  for name in ('futureone', 'futuretwo')}
        keys = catalog.GROUPS['additionalApps'] + tuple(future)
        with patch.dict(catalog.CONFIG, future), patch.dict(catalog.GROUPS, additionalApps=keys):
            new_rows = [fixture(app) for app in future.values()]
            data = catalog.feed((self.rows + new_rows)[::-1])
            self.assertEqual(data['schema'], 1)
            self.assertEqual(data['apps'], self.data['apps'])
            for count in range(len(new_rows) + 1):
                prior = self.data['additionalApps'] + new_rows[:count]
                self.assertEqual(data['additionalApps'][:len(prior)], prior)
                self.assertEqual(catalog.previous_rows(dict(data, additionalApps=prior)),
                                 {r['packageName']: r for r in data['apps'] + prior})
            with self.assertRaises(ValueError):
                missing_first = self.data['additionalApps'] + new_rows[1:]
                catalog.previous_rows(dict(data, additionalApps=missing_first))

    def test_new_apps_cannot_replace_an_existing_package(self):
        extras = self.data['additionalApps']
        self.assertEqual(extras[5]['packageName'], 'org.ld0.yhwh.helth')
        self.assertEqual(extras[6]['packageName'], 'org.rootenterprise.ytdl')
        self.assertEqual(extras[7]['packageName'], 'org.ld0.wobot')
        for count in range(4, len(extras)):
            for missing in range(count):
                for newer in extras[count:]:
                    bad = extras[:missing] + extras[missing+1:count] + [newer]
                    with self.assertRaises(ValueError):
                        catalog.previous_rows({**self.data, 'additionalApps': bad})

    def test_missing_duplicate_and_swapped_packages(self):
        for group in ('apps', 'additionalApps'):
            rows = self.data[group]
            for bad in (rows[1:], rows[1:] + [rows[1]],
                        rows + [rows[0]], [rows[1], rows[0]] + rows[2:],
                        [dict(rows[0], packageName='org.ld0.unknown')] + rows[1:],
                        [dict(rows[0], url=rows[1]['url'])] + rows[1:]):
                with self.assertRaises(ValueError):
                    catalog.previous_rows({**self.data, group: bad})
        with self.assertRaises(ValueError):
            catalog.feed(self.rows[:-1] + [dict(self.rows[-1], packageName='org.ld0.unknown')])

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
            metadata = "package: name='{}' versionCode='{}' versionName='test'\nsdkVersion:'26'"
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

    def test_backfill_compatibility_once_from_verified_apk(self):
        apk = b'test APK'
        digest = hashlib.sha256(apk).hexdigest()
        app = catalog.CONFIG['wobot']
        prior = dict(fixture(app), sha256=digest)
        del prior['minSdk'], prior['abis']
        signature = 'Signer #1 certificate SHA-256 digest: ' + app['signer']
        package = "package: name='{}' versionCode='{}' versionName='test'\n".format(
            app['package'], app['code'])
        for badging, sdk, abis in (
                ("sdkVersion:'26'\ntargetSdkVersion:'36'", 26, []),
                ("minSdkVersion:'29'\nnative-code: 'arm64-v8a'", 29, ['arm64-v8a']),
                ("minSdkVersion:'24'\nnative-code: 'arm64-v8a' 'x86_64'", 24, ['arm64-v8a', 'x86_64'])):
            with TemporaryDirectory() as tmp, patch.object(catalog, 'tool', str), \
                    patch.object(catalog, 'get', return_value=io.BytesIO(apk)) as download, \
                    patch.object(catalog.subprocess, 'check_output', side_effect=[signature, package + badging]):
                row = catalog.verify(app, digest, prior, Path(tmp))
                self.assertEqual(row, dict(prior, minSdk=sdk, abis=abis))
                self.assertIs(catalog.verify(app, digest, row, Path(tmp)), row)
                download.assert_called_once()

    def test_standalone_house_downloads(self):
        page = catalog.render_page(self.rows)
        for key, label, package in (('abc-house', 'ABC House', 'org.ld0.abchouse'),
                                    ('bts-house', 'BTS House', 'org.rootenterprise.btshouse.offline')):
            with self.subTest(key=key):
                app = catalog.CONFIG[key]
                self.assertEqual(app['label'], label)
                self.assertEqual(app['package'], package)
                self.assertEqual(app['file'], key + '.apk')
                self.assertRegex(app['signer'], r'^[0-9a-f]{64}$')
                self.assertIn(fixture(app), self.data['additionalApps'])
                self.assertEqual(page.count(f'download="{key}.apk"'), 1)
                tile = page.split(f'id="{key}"', 1)[1].split('</a>', 1)[0]
                self.assertIn(f'href="/yhwh/android/{key}.apk"', tile)
                self.assertIn(f'src="/{key}/icon-192.png"', tile)
                self.assertIn(f'<strong>{label}<', tile)
                self.assertIn(app['sha256'], tile)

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
