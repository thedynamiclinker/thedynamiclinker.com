"""Check that only the correct journal bundle can reach the standalone host."""
import hashlib
import plistlib
import runpy
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

exporter = runpy.run_path('.github/scripts/helth-web.py')


class ExportTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.ipa = self.root / 'test.ipa'
        self.out = self.root / 'web'
        self.prefix = exporter['PREFIX']
        with ZipFile(self.ipa, 'w') as archive:
            archive.writestr(self.prefix + 'Info.plist', plistlib.dumps(dict(
                CFBundleIdentifier='org.ld0.yhwh.helth', CFBundleShortVersionString='1.0.1', CFBundleVersion='2')))
            archive.writestr(self.prefix + 'binary', b'device')
            for path in exporter['NEEDED']:
                data = '/*\n  Cache-Control: no-cache\n' if path == '_headers' else 'fixture'
                archive.writestr(self.prefix + 'web/' + path, data)

    def run_export(self, **overrides):
        record = dict(digest=hashlib.sha256(self.ipa.read_bytes()).hexdigest(), number=2, sha='fixture')
        exporter['export'](self.ipa, {**record, **overrides}, self.out)

    def test_only_static_files(self):
        self.run_export()
        self.assertFalse((self.out / 'binary').exists())
        self.assertIn('noindex', (self.out / '_headers').read_text())
        self.assertTrue((self.out / 'assets/icon-192.png').is_file())

    def test_bundled_food_assets(self):
        with ZipFile(self.ipa, 'a') as archive:
            archive.writestr(self.prefix + 'web/assets/food-icons.svg', '<svg/>')
            archive.writestr(self.prefix + 'web/assets/usda.json', '{"rows":[]}')
        self.run_export()
        self.assertEqual((self.out / 'assets/food-icons.svg').read_text(), '<svg/>')
        self.assertEqual((self.out / 'assets/usda.json').read_text(), '{"rows":[]}')

    def test_other_svg_and_json_stay_blocked(self):
        for name in ('assets/other.svg', 'assets/journal.json', 'assets/../usda.json'):
            self.assertIsNone(exporter['SAFE'].fullmatch(name))

    def test_mismatched_build_or_bytes(self):
        with self.assertRaises(ValueError):
            self.run_export(number=3)
        with self.assertRaises(ValueError):
            self.run_export(digest='bad')
        self.assertFalse(self.out.exists())

    def test_unexpected_resources(self):
        with ZipFile(self.ipa, 'a') as archive:
            archive.writestr(self.prefix + 'web/../private.js', 'fixture')
        with self.assertRaises(ValueError):
            self.run_export()
        self.assertFalse(self.out.exists())


if __name__ == '__main__':
    unittest.main()
