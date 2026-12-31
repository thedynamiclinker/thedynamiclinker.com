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
        for count in (4, 5):
            prior = dict(legacy, additionalApps=self.data['additionalApps'][:count])
            self.assertEqual(len(catalog.previous_rows(prior)), 8 + count)
        self.assertEqual(len(catalog.previous_rows(self.data)), 14)
        self.assertEqual({r['url'].split('/')[-1] for r in self.data['additionalApps']},
                         {'yhwh-journal.apk', 'tabulate.apk', 'touchris-2.apk', 'loom.apk',
                          'alarm.apk', 'yhwh-helth.apk'})

    def test_helth_cannot_replace_an_existing_package(self):
        extras = self.data['additionalApps']
        self.assertEqual(extras[-1]['packageName'], 'org.ld0.yhwh.helth')
        for count in (4, 5):
            for missing in range(count):
                bad = extras[:missing] + extras[missing+1:count] + [extras[-1]]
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


class CEOCheckpoints(unittest.TestCase):
    def test_history_reset_preserves_five_then_keeps_new_releases(self):
        import checkpoints
        versions = ['0.180.0', '0.180.1', '0.181.0', '0.181.1', '0.182.0', '0.183.0']
        records = [[code, v, 'a'*64, 'Description'] for code, v in enumerate(versions, 226)]
        kept = checkpoints.retained(records)
        self.assertEqual(kept, records[-5:])
        kept.append([232, '0.183.1', 'b'*64, 'New faces'])
        self.assertEqual(checkpoints.retained(kept), kept)
        page = checkpoints.render(kept, catalog.escape)
        self.assertEqual(page.count('download='), 6)
        self.assertNotIn('0.180.0', page)
        self.assertNotIn('Before the archive', page)
        self.assertLess(page.index('0.183.1'), page.index('0.183.0'))

    def test_only_historical_apks_have_versioned_links(self):
        import checkpoints
        records = [[227, '0.180.1', '1'*64, 'Escaped <script>'],
                   [228, '0.181.0', '2'*64, 'Next song']]
        page = checkpoints.render(records, catalog.escape)
        self.assertLess(page.index('0.181.0'),page.index('0.180.1'))
        self.assertIn('Escaped &lt;script&gt;',page)
        self.assertEqual(page.count('download='),2)
        self.assertNotIn('ancestral.apk',page)
        self.assertIn('ancestral-0.180.1.apk',page)
        with self.assertRaises(ValueError):
            checkpoints.filename('../foo.apk')

    def test_existing_release_is_immutable(self):
        import checkpoints
        row = dict(versionCode=227,versionName='0.180.1',sha256='a'*64)
        prior=[[227, '0.180.1', 'a'*64, 'First']]
        checkpoints.append(None,None,None,row,prior)
        self.assertEqual(len(prior),1)
        with self.assertRaises(ValueError):
            checkpoints.append(None,None,None,dict(row,sha256='b'*64),prior)
