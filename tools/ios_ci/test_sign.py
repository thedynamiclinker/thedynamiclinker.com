"""Exercise the family signing policy without Apple credentials or a registered device."""

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import plistlib
import stat
import unittest
import zipfile

from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import rsa

import family_sign as signer


def profile(identifier, main, health=False, group=True):
    claims = {signer.TEAM: 'TESTTEAM00', signer.APP_ID: 'PREFIX0000.' + identifier,
              'unrelated-capability': True, 'keychain-access-groups': ['PREFIX0000.*']}
    if group:
        claims[signer.GROUPS] = ['group.' + main]
    if health:
        claims[signer.HEALTH] = True
    return {'Entitlements': claims, 'ExpirationDate': datetime.now(timezone.utc) + timedelta(days=20),
            'TeamIdentifier': ['TESTTEAM00'], 'ApplicationIdentifierPrefix': ['PREFIX0000'],
            'Platform': ['iOS'], 'ProvisionedDevices': ['Device1', 'Device2'],
            'DeveloperCertificates': [b'cert']}


def device_app(archive, identifier, path='Payload/Example.app', platform='iPhoneOS', version='19'):
    props = dict(CFBundleIdentifier=identifier, CFBundleExecutable='Example',
                 CFBundleSupportedPlatforms=[platform], CFBundleVersion=version,
                 CFBundleName='Example', CFBundleShortVersionString='2.4',
                 CFBundlePackageType='XPC!' if path.endswith('.appex') else 'APPL')
    archive.writestr(path + '/Info.plist', plistlib.dumps(props))
    archive.writestr(path + '/Example', b'device')


@contextmanager
def archive_for(slug, *, extension=True, platform='iPhoneOS', extra=None):
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        ipa = root / 'unsigned.ipa'
        ids = signer.bundle_ids(slug)
        with zipfile.ZipFile(ipa, 'w') as archive:
            device_app(archive, ids[0], platform=platform)
            if len(ids) == 2 and extension:
                device_app(archive, ids[1], 'Payload/Example.app/PlugIns/Child.appex')
            if extra:
                archive.writestr(extra, b'extra')
        yield root, ipa, ids


class SignTests(unittest.TestCase):
    def test_private_update_file_is_ancestral_only_and_sealed_at_export(self):
        token = 'abcd' * 8
        with archive_for('ancestral') as (work, source, ids):
            app = signer.unpack(source, work / 'payload')
            signer.targets(app, ids)
            config = app / signer.UPDATE_FILE
            for invalid in (None, '', token.upper(), token + '\n'):
                with self.assertRaises(signer.SigningError):
                    signer.update_file(app, 'ancestral', invalid)
            with self.assertRaises(signer.SigningError):
                signer.update_file(app, 'optimal', token)
            signer.update_file(app, 'optimal', None)
            self.assertFalse(config.exists())
            signer.update_file(app, 'ancestral', token)
            self.assertEqual(config.read_bytes(), token.encode('ascii'))
            signer.update_file(app, 'ancestral', token, exported=True)
            with zipfile.ZipFile(source) as original:
                self.assertNotIn('Payload/Example.app/' + signer.UPDATE_FILE, original.namelist())
            with self.assertRaises(signer.SigningError):
                signer.update_file(app, 'ancestral', token)
            config.write_text('0' * 32)
            with self.assertRaises(signer.SigningError):
                signer.update_file(app, 'ancestral', token, exported=True)
            config.unlink()
            with self.assertRaises(signer.SigningError):
                signer.update_file(app, 'ancestral', token, exported=True)

    def test_family_only(self):
        for slug in ['yhwh-journal', 'not-an-app']:
            with self.assertRaises(signer.SigningError):
                signer.bundle_ids(slug)
        self.assertEqual(13, len(set(signer.MANIFEST['BUNDLE_IDS']) - {'yhwh-journal'}))

    def test_minimal_claims_for_every_target(self):
        for slug in set(signer.MANIFEST['BUNDLE_IDS']) - {'yhwh-journal'}:
            with self.subTest(slug=slug):
                ids = signer.bundle_ids(slug)
                for identifier in ids:
                    p = profile(identifier, ids[0], health=True)
                    ent = signer.claims(slug, identifier, p, b'cert', 'TESTTEAM00', {'device1', 'device2'})
                    self.assertEqual(ent[signer.APP_ID], 'PREFIX0000.' + identifier)
                    self.assertEqual(len(ids) > 1, signer.GROUPS in ent)
                    self.assertEqual(identifier == ids[0] and slug in ('yhwh-helth', 'yhwh-health'),
                                     signer.HEALTH in ent)
                    self.assertNotIn('unrelated-capability', ent)
                    self.assertNotIn('keychain-access-groups', ent)
                    self.assertFalse(ent['get-task-allow'])

    def test_mismatched_profiles(self):
        main = signer.bundle_ids('yhwh-health')[0]
        for p, leaf, team, devices in [
            (profile(main, main), b'cert', 'TESTTEAM00', {'Device1', 'Device2'}),
            (profile(main, main, True, False), b'cert', 'TESTTEAM00', {'Device1', 'Device2'}),
            (profile(main, main, True), b'cert', 'TESTTEAM00', {'Device1'}),
            (profile(main, main, True), b'wrong', 'TESTTEAM00', {'Device1', 'Device2'}),
            (profile(main, main, True), b'cert', 'WRONG', {'Device1', 'Device2'}),
            (profile(main + '.widget', main, True), b'cert', 'TESTTEAM00', {'Device1', 'Device2'}),
        ]:
            with self.assertRaises((signer.SigningError, signer.MANIFEST['InvalidBuild'])):
                signer.claims('yhwh-health', main, p, leaf, team, devices)

    def test_archive_rejects_extra_paths_and_links(self):
        symlink = zipfile.ZipInfo('Payload/Example.app/link')
        symlink.external_attr = (stat.S_IFLNK | 0o777) << 16
        for extra in ['Payload/Example.app/../../foo', '/absolute', 'Payload/Example.app/embedded.mobileprovision',
                      'Payload/Other.app/Info.plist', 'Payload/Example.app/More.app/Binary', symlink]:
            with archive_for('optimal', extra=extra) as (work, source, _):
                with self.assertRaises(signer.SigningError):
                    signer.unpack(source, work / 'payload')

    def test_required_extensions_and_platform(self):
        for opt in [{'extension': False}, {'platform': 'iPhoneSimulator'}]:
            with archive_for('we-board', **opt) as (work, source, ids):
                app = signer.unpack(source, work / 'payload')
                with self.assertRaises(signer.SigningError):
                    signer.targets(app, ids)

    def test_prepare_and_export_order_and_cleanup(self):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, 'Test')])
        now = datetime.now(timezone.utc)
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
                .serial_number(1).not_valid_before(now).not_valid_after(now + timedelta(days=1))
                .sign(key, hashes.SHA256()))
        with archive_for('we-board', extra='Payload/Example.app/Frameworks/One.framework/One') as data:
            work, source, ids = data
            archive = work / 'Family.xcarchive'
            app = signer.unpack(source, archive / 'Products/Applications')
            bundles = signer.targets(app, ids)
            with patch.object(signer, 'run', return_value=b'') as cmd:
                with signer.keychain(work, key, cert) as identity:
                    signer.prepare_archive(work, archive, bundles, identity, dict.fromkeys(ids, {}),
                                           cert, 'TESTTEAM00')
                    (work / 'export').mkdir()
                    (work / 'export/Test.ipa').touch()
                    signer.export(work, archive, identity, 'TESTTEAM00', dict.fromkeys(ids, 'test'))
            self.assertEqual([c.args[-1].name for c in cmd.call_args_list
                              if c.args[1] == signer.CODESIGN],
                             ['One.framework', 'Child.appex', 'Example.app'])
            self.assertIn('delete-keychain', cmd.call_args_list[-1].args)
            self.assertFalse((work / 'distribution.p12').exists())
            options = plistlib.loads((work / 'ExportOptions.plist').read_bytes())
            self.assertEqual(options['method'], 'release-testing')
            self.assertEqual(options['signingCertificate'], identity)
            self.assertEqual(set(options['provisioningProfiles']), set(ids))

    def test_secret_errors_are_sanitized(self):
        with patch.object(signer.subprocess, 'run', side_effect=OSError('sensitive')):
            with self.assertRaisesRegex(signer.SigningError, '^import failed$'):
                signer.run('import failed', 'security', 'secret')


if __name__ == '__main__':
    unittest.main()
