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
import sources


def profile(identifier, main, health=False, group=True):
    claims = {signer.TEAM: 'TESTTEAM00', signer.APP_ID: 'PREFIX0000.' + identifier,
              'unrelated-capability': True, 'keychain-access-groups': ['PREFIX0000.*']}
    if group:
        claims[signer.GROUPS] = ['group.' + main]
    if health:
        claims[signer.HEALTH] = True
    if main == 'org.ld0.wobot':
        claims['com.apple.developer.networking.networkextension'] = ['packet-tunnel-provider', 'app-proxy-provider']
        claims['com.apple.developer.background-tasks.continued-processing.inference'] = True
        claims['com.apple.developer.kernel.increased-memory-limit'] = True
    return {'Entitlements': claims, 'ExpirationDate': datetime.now(timezone.utc) + timedelta(days=20),
            'TeamIdentifier': ['TESTTEAM00'], 'ApplicationIdentifierPrefix': ['PREFIX0000'],
            'Platform': ['iOS'], 'ProvisionedDevices': ['Device1', 'Device2'],
            'DeveloperCertificates': [b'cert']}


def device_app(archive, identifier, path='Payload/Example.app', platform='iPhoneOS', version='19'):
    props = dict(CFBundleIdentifier=identifier, CFBundleExecutable='Example',
                 CFBundleSupportedPlatforms=[platform], CFBundleVersion=version,
                 CFBundleName='Example', CFBundleShortVersionString='2.4',
                 CFBundlePackageType='XPC!' if path.endswith('.appex') else 'APPL')
    if identifier == signer.MANIFEST['YTDL_SHARE']:
        props['NSExtension'] = dict(NSExtensionPointIdentifier='com.apple.share-services')
    if identifier in signer.MANIFEST['WOBOT_EXTENSIONS']:
        props['NSExtension'] = dict(NSExtensionPointIdentifier=signer.MANIFEST['WOBOT_EXTENSIONS'][identifier])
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
            if extension:
                for index, identifier in enumerate(reversed(ids[1:])):
                    name = 'Child' if not index else 'Other'
                    device_app(archive, identifier, 'Payload/Example.app/PlugIns/' + name + '.appex')
            if extra:
                archive.writestr(extra, b'extra')
        yield root, ipa, ids


class SignTests(unittest.TestCase):
    def test_private_update_files_are_separate_and_sealed_at_export(self):
        token = 'abcd' * 8
        for slug in ('ancestral', 'bts-house', 'bts-ideas', 'go-stroke-yourself'):
            with archive_for(slug) as (work, source, ids):
                app = signer.unpack(source, work / 'payload')
                signer.targets(app, ids)
                config = app / signer.UPDATE_FILES[slug]
                for invalid in (None, '', token.upper(), token + '\n'):
                    with self.assertRaises(signer.SigningError):
                        signer.update_file(app, slug, invalid)
                with self.assertRaises(signer.SigningError):
                    signer.update_file(app, 'optimal', token)
                signer.update_file(app, 'optimal', None)
                self.assertFalse(config.exists())
                signer.update_file(app, slug, token)
                self.assertEqual(config.read_bytes(), token.encode('ascii'))
                signer.update_file(app, slug, token, exported=True)
                with zipfile.ZipFile(source) as original:
                    self.assertNotIn('Payload/Example.app/' + signer.UPDATE_FILES[slug], original.namelist())
                with self.assertRaises(signer.SigningError):
                    signer.update_file(app, slug, token)
                config.write_text('0' * 32)
                with self.assertRaises(signer.SigningError):
                    signer.update_file(app, slug, token, exported=True)
                config.unlink()
                with self.assertRaises(signer.SigningError):
                    signer.update_file(app, slug, token, exported=True)

    def test_family_only(self):
        for slug in ['yhwh-journal', 'not-an-app']:
            with self.assertRaises(signer.SigningError):
                signer.bundle_ids(slug)
        self.assertEqual(17, len(set(signer.MANIFEST['BUNDLE_IDS']) - {'yhwh-journal'}))
        self.assertEqual(signer.bundle_ids('bts-ideas'), ['org.rootenterprise.btsideas'])
        self.assertEqual(signer.bundle_ids('go-stroke-yourself'), ['org.rootenterprise.gostrokeyourself'])
        self.assertEqual(signer.bundle_ids('bts-house'), ['org.rootenterprise.btshouse'])

    def test_ytdl_share_inbox_is_limited_to_its_two_ids(self):
        m = signer.MANIFEST
        with archive_for('ytdl') as (work, source, ids):
            self.assertEqual(ids, ['org.rootenterprise.ytdl', 'org.rootenterprise.ytdl.share'])
            self.assertEqual(sources.inspect('ytdl', source), 1)
            signer.targets(signer.unpack(source, work / 'app'), ids)
            main, child = ids
            for identifier in ids:
                p = profile(identifier, main, group=False)
                groups = signer.claims('ytdl', identifier, p, b'cert', 'TESTTEAM00',
                                       {'device1','device2'})[m['KEYCHAIN']]
                self.assertEqual(groups, ['PREFIX0000.' + i for i in (ids if identifier == main else [child])])
                p['Entitlements'][m['KEYCHAIN']] = ['PREFIX0000.unrelated']
                with self.assertRaises(m['InvalidBuild']):
                    m['ytdl_groups'](identifier, p)
        with archive_for('ytdl', extension=False) as (_, source, _):
            with self.assertRaises(ValueError):
                sources.inspect('ytdl', source)

    def test_minimal_claims_for_every_target(self):
        for slug in set(signer.MANIFEST['BUNDLE_IDS']) - {'yhwh-journal'}:
            with self.subTest(slug=slug):
                ids = signer.bundle_ids(slug)
                for identifier in ids:
                    p = profile(identifier, ids[0], health=True)
                    ent = signer.claims(slug, identifier, p, b'cert', 'TESTTEAM00', {'device1', 'device2'})
                    self.assertEqual(ent[signer.APP_ID], 'PREFIX0000.' + identifier)
                    self.assertEqual(slug in signer.EXTENSIONS, signer.GROUPS in ent)
                    self.assertEqual(identifier == ids[0] and slug in ('yhwh-helth', 'yhwh-health'),
                                     signer.HEALTH in ent)
                    self.assertNotIn('unrelated-capability', ent)
                    self.assertEqual(slug == 'ytdl' or (slug == 'wobot' and not identifier.endswith('.route')),
                                     'keychain-access-groups' in ent)
                    self.assertFalse(ent['get-task-allow'])

    def test_wobot_local_targets_claims_and_export(self):
        m = signer.MANIFEST
        with archive_for('wobot') as (work, source, ids):
            self.assertEqual(ids, ['org.ld0.wobot', 'org.ld0.wobot.route', 'org.ld0.wobot.Controls'])
            self.assertEqual(sources.inspect('wobot', source), 2)
            app = signer.unpack(source, work / 'payload')
            bundles = signer.targets(app, ids)
            main, route, controls = ids
            self.assertEqual(bundles[controls].name, 'Child.appex')
            profiles = {i: profile(i, main) for i in ids}
            claims = {i: signer.claims('wobot', i, profiles[i], b'cert', 'TESTTEAM00',
                                       {'device1', 'device2'}) for i in ids}
            group = 'PREFIX0000.org.ld0.wobot.Controls'
            self.assertEqual(claims[main][m['KEYCHAIN']], ['PREFIX0000.org.ld0.wobot', group])
            self.assertEqual(claims[controls][m['KEYCHAIN']], [group])
            for identifier in ids:
                self.assertEqual(claims[identifier].get(m['NETWORK']),
                                 None if identifier == controls else ['packet-tunnel-provider'])
                for key in (m['INFERENCE'], m['MEMORY']):
                    self.assertEqual(claims[identifier].get(key), True if identifier == main else None)
            signer.configure_controls(bundles, claims)
            for identifier in ids:
                info = plistlib.loads((bundles[identifier] / 'Info.plist').read_bytes())
                verify = m['verify_wobot']
                verify(identifier, profiles[identifier], claims[identifier], info, group)
                altered = dict(claims[identifier], **{m['NETWORK']: ['app-proxy-provider']})
                with self.assertRaises(m['InvalidBuild']):
                    verify(identifier, profiles[identifier], altered, info, group)
            claims[controls][m['KEYCHAIN']] = ['OTHER.' + controls]
            with self.assertRaises(signer.SigningError):
                signer.configure_controls(bundles, claims)

    def test_wobot_requires_exact_profile_capabilities_and_targets(self):
        m = signer.MANIFEST
        main, route, controls = signer.bundle_ids('wobot')
        for identifier, key in [(main, m['MEMORY']), (main, m['INFERENCE']), (main, m['NETWORK']),
                                (route, m['NETWORK']), (main, m['KEYCHAIN']), (controls, m['KEYCHAIN'])]:
            p = profile(identifier, main)
            del p['Entitlements'][key]
            with self.assertRaises(signer.SigningError):
                signer.claims('wobot', identifier, p, b'cert', 'TESTTEAM00', {'device1', 'device2'})
        with archive_for('wobot', extension=False) as (work, source, ids):
            with self.assertRaises(ValueError):
                sources.inspect('wobot', source)
            with patch.dict(sources.MANIFEST, WOBOT_LEGACY=signer.sha256(source.read_bytes()).hexdigest()):
                self.assertEqual(sources.inspect('wobot', source), 0)
            self.assertEqual(signer.bundle_ids('wobot', m['WOBOT_LEGACY']), [main])
        with archive_for('wobot') as (work, source, ids):
            app = signer.unpack(source, work / 'payload')
            paths = list(app.glob('PlugIns/*.appex/Info.plist'))
            paths[0].write_bytes(paths[1].read_bytes())
            with self.assertRaises(signer.SigningError):
                signer.targets(app, ids)

    def test_wobot_manifest_checks_the_exported_widget_and_tunnel(self):
        make_manifest = signer.MANIFEST['make_manifest']
        with archive_for('wobot') as (work, source, ids):
            profiles = {i: profile(i, ids[0]) for i in ids}
            claims = {i: signer.claims('wobot', i, profiles[i], b'cert', 'TESTTEAM00',
                                       {'device1', 'device2'}) for i in ids}
            def check(omit=None):
                def run(message, executable, *args):
                    if executable == '/usr/bin/tar':
                        app = signer.unpack(source, args[-1] / 'Payload')
                        bundles = signer.targets(app, ids)
                        signer.configure_controls(bundles, claims)
                        if omit:
                            bundles[omit].rename(app / 'omitted')

                def signed_profile(bundle, identifier, prefix):
                    return profiles[identifier], claims[identifier]

                with TemporaryDirectory(dir=work) as tmp, patch.dict(
                        make_manifest.__globals__, run=run, signed_profile=signed_profile):
                    return make_manifest('wobot', source, 'https://example.org/app.ipa', Path(tmp).resolve())

            self.assertEqual(check()['items'][0]['metadata']['bundle-identifier'], ids[0])
            for identifier in ids[1:]:
                with self.assertRaises(signer.MANIFEST['InvalidBuild']):
                    check(omit=identifier)
            del claims[ids[1]][signer.MANIFEST['NETWORK']]
            with self.assertRaises(signer.MANIFEST['InvalidBuild']):
                check()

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
