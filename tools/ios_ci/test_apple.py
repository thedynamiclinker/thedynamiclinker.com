"""Apple provisioning tests. All responses and signing keys are local fixtures."""
from base64 import b64decode, b64encode
from datetime import datetime, timedelta, timezone
import io
import os
from pathlib import Path
import plistlib
import shutil
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs7, pkcs12

import family_apple as mod


def cert(key, days=100, team="TEAM"):
    now = datetime.now(timezone.utc)
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "Fixture only"),
                      x509.NameAttribute(x509.NameOID.ORGANIZATIONAL_UNIT_NAME, team)])
    value = (x509.CertificateBuilder().issuer_name(name).subject_name(name)
             .public_key(key.public_key()).serial_number(1234)
             .not_valid_before(now - timedelta(days=2)).not_valid_after(now + timedelta(days=days))
             .sign(key, hashes.SHA256()))
    der = value.public_bytes(ser.Encoding.DER)
    return {"id": "CERT", "attributes": {"certificateType": "DISTRIBUTION",
                                         "certificateContent": b64encode(der).decode()}}


def device(kind, index, enabled=True):
    return {"id": str(index), "attributes": {"udid": f"fixture-{index}", "deviceClass": kind,
            "platform": "IOS", "status": "ENABLED" if enabled else "DISABLED"}}


class AppleTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key = rsa.generate_private_key(65537, 2048)
        cls.identity = cert(cls.key)

    def setUp(self):
        self.apple = mod.Apple(lambda: "test", self.key, "TEAM")
        self.addCleanup(patch.stopall)
        self.client = patch.object(self.apple._client, "open", side_effect=AssertionError("No network")).start()
        self.rows = {"devices": [device("IPHONE", 1), device("IPAD", 2),
                                 device("IPHONE", 3, False), device("APPLE_WATCH", 4)],
                     "certificates": [self.identity]}
        patch.object(self.apple, "_list", side_effect=lambda path, **kw: iter(self.rows.get(path, ()))).start()
        patch.object(mod, "_decode_profile", side_effect=plistlib.loads).start()

    def profile(self, bundle, group=None, health=False, devices=None):
        ent = {"application-identifier": "TEST." + bundle}
        if group:
            ent[mod.GROUPS] = [group]
        if health:
            ent[mod.HEALTHKIT] = True
        data = plistlib.dumps({
            "Entitlements": ent, "ApplicationIdentifierPrefix": ["TEST"], "Platform": ["iOS"],
            "ExpirationDate": datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=30),
            "ProvisionedDevices": devices if devices is not None else sorted(self.apple.devices),
            "DeveloperCertificates": [self.apple.certificate]})
        return {"attributes": {"profileContent": b64encode(data).decode(), "profileType": mod.ADHOC,
                               "profileState": "ACTIVE"}}

    def test_unknown_team_or_key_prevents_all_writes(self):
        for candidate in (cert(self.key, team="UNKNOWN"), cert(rsa.generate_private_key(65537, 2048))):
            self.rows["certificates"] = [candidate]
            with patch.object(self.apple, "_create") as create, self.assertRaisesRegex(mod.ProvisionError, "team"):
                self.apple.prepare()
            create.assert_not_called()

    def test_existing_cert_and_matching_p12(self):
        self.apple.prepare()
        self.assertEqual(self.apple.devices, {"fixture-1", "fixture-2"})
        key, certificate, _ = pkcs12.load_key_and_certificates(self.apple.p12("example"), b"example")
        self.assertEqual(certificate.public_bytes(ser.Encoding.DER), self.apple.certificate)
        self.assertEqual(key.public_key().public_numbers(), self.key.public_key().public_numbers())

    def test_no_devices_no_writes(self):
        with patch.object(self.apple, "_create") as create:
            for selected in (set(), {"fixture-3"}, {"fixture-4"}, {"unknown"}):
                with self.assertRaises(mod.ProvisionError):
                    self.apple.prepare(selected)
            create.assert_not_called()
        self.apple.prepare({"FIXTURE-2"})
        self.assertEqual(self.apple.devices, {"fixture-2"})

    def test_wobot_reuses_only_approved_profiles_and_keeps_legacy_separate(self):
        self.apple.prepare()
        m = mod.MANIFEST
        ids = [m["WOBOT"], m["ROUTE"], m["CONTROLS"]]
        self.rows["bundleIds"] = [{"id": i, "attributes": {"identifier": i, "platform": "IOS"}} for i in ids]
        for identifier in ids:
            path = f"bundleIds/{identifier}/profiles"
            row = self.profile(identifier)
            attrs = row["attributes"]
            profile = plistlib.loads(b64decode(attrs["profileContent"]))
            profile["Entitlements"].update({m["NETWORK"]: ["packet-tunnel-provider"],
                                             m["MEMORY"]: True, m["INFERENCE"]: True,
                                             m["KEYCHAIN"]: ["TEST.*"]})
            attrs["profileContent"] = b64encode(plistlib.dumps(profile)).decode()
            self.rows[path] = [row]
        main = ids[0]
        key = f"bundleIds/{main}/profiles"
        self.rows[key].insert(0, self.profile(main))
        with patch.object(self.apple, "_create") as create:
            self.assertEqual(list(self.apple.profiles("wobot", main)), ids)
            self.rows[key].pop()
            with self.assertRaises(mod.MissingCapability):
                self.apple.profiles("wobot", main)
            self.assertEqual(list(self.apple.profiles("wobot", main, source_digest=m["WOBOT_LEGACY"])), [main])
            create.assert_not_called()

    def test_ytdl_provisions_share_without_manual_app_group_assignment(self):
        self.apple.prepare()
        ids = [mod.MANIFEST['YTDL'], mod.MANIFEST['YTDL_SHARE']]
        self.rows["bundleIds"] = [{"id": i, "attributes": {"identifier": i, "platform": "IOS"}} for i in ids]
        for i in ids:
            self.rows[f"bundleIds/{i}/profiles"] = [self.profile(i)]
        with patch.object(self.apple, "_create") as create:
            self.assertEqual(list(self.apple.profiles("ytdl", ids[0])), ids)
            create.assert_not_called()

    def test_create_matching_csr_only_if_needed(self):
        other = cert(rsa.generate_private_key(65537, 2048))
        self.rows["certificates"] = [other, cert(self.key, -1)]
        with patch.object(self.apple, "_create", return_value=self.identity) as create:
            self.apple.prepare()
            kind, attrs = create.call_args.args
            self.assertEqual(kind, "certificates")
            self.assertEqual(attrs["certificateType"], "DISTRIBUTION")
            request = x509.load_pem_x509_csr(attrs["csrContent"].encode())
            self.assertTrue(request.is_signature_valid)
            self.assertEqual(request.public_key().public_numbers(), self.key.public_key().public_numbers())
        with patch.object(self.apple, "_create", return_value=other):
            with self.assertRaises(mod.ProvisionError):
                self.apple.prepare()

    def test_group_and_health_capabilities_and_profiles(self):
        self.apple.prepare()
        for slug, bundle in [("we-board", "org.weboard.ime"), ("yhwh-health", "org.ld0.yhwh-health"),
                             ("yhwh-helth", "org.ld0.yhwh.helth")]:
            extension = bundle + "." + mod.EXTENSIONS[slug]
            group = "group." + bundle
            results = [{"id": "MAIN"}, {"id": "EXT"}, {}]
            if slug in mod.HEALTH:
                results.append({})
            results.extend([{}, self.profile(bundle, group, slug in mod.HEALTH), self.profile(extension, group)])
            with patch.object(self.apple, "_request", side_effect=[{"data": r} for r in results]) as calls:
                self.assertEqual(set(self.apple.profiles(slug, bundle)), {bundle, extension})
                posts = [call.args[1]["data"] for call in calls.call_args_list]
                capabilities = [(d["relationships"]["bundleId"]["data"]["id"], d["attributes"]["capabilityType"])
                                for d in posts if d["type"] == "bundleIdCapabilities"]
                self.assertIn(("MAIN", "APP_GROUPS"), capabilities)
                self.assertIn(("EXT", "APP_GROUPS"), capabilities)
                self.assertNotIn(("EXT", "HEALTHKIT"), capabilities)
                self.assertEqual(("MAIN", "HEALTHKIT") in capabilities, slug in mod.HEALTH)
                for data in posts[-2:]:
                    self.assertEqual(data["attributes"]["profileType"], "IOS_APP_ADHOC")
                    self.assertEqual([v["id"] for v in data["relationships"]["devices"]["data"]], ["1", "2"])
                    self.assertEqual(data["relationships"]["certificates"]["data"], [{"id": "CERT", "type": "certificates"}])

    def test_profile_reuse_device_changes_and_group_assignment(self):
        self.apple.prepare()
        bundle = "org.ld0.tabulate"
        self.rows["bundleIds"] = [{"id": "B", "attributes": {"identifier": bundle, "platform": "IOS"}}]
        self.rows["bundleIds/B/profiles"] = [self.profile(bundle)]
        with patch.object(self.apple, "_create", return_value=self.profile(bundle)) as create:
            self.assertIn(bundle, self.apple.profiles("tabulate", bundle))
            create.assert_not_called()
            self.rows["bundleIds/B/profiles"] = [self.profile(bundle, devices=["fixture-1", "fixture-2", "EXTRA"])]
            self.apple.profiles("tabulate", bundle)
            self.assertEqual(create.call_args.args[0], "profiles")
            self.rows["bundleIds/B/profiles"] = [self.profile(bundle)]
            with self.assertRaises(mod.MissingGroup):
                self.apple._profile(bundle, "B", "group." + bundle, False)
            with self.assertRaisesRegex(mod.ProvisionError, "HealthKit"):
                self.apple._profile(bundle, "B", None, True)
            create.assert_called_once()

    def test_unassigned_group_stops_reissue_until_apple_invalidates_profile(self):
        self.apple.prepare()
        bundle = "org.weboard.ime"
        group = "group." + bundle
        incomplete = self.profile(bundle)
        self.rows["bundleIds/B/profiles"] = [incomplete]
        with patch.object(self.apple, "_create", return_value=self.profile(bundle, group)) as create:
            for _ in range(2):
                with self.assertRaises(mod.MissingGroup):
                    self.apple._profile(bundle, "B", group, False)
            create.assert_not_called()
            incomplete["attributes"]["profileState"] = "INVALID"
            refreshed = self.apple._profile(bundle, "B", group, False)
            self.assertEqual(plistlib.loads(refreshed)["Entitlements"][mod.GROUPS], [group])
            self.rows["bundleIds/B/profiles"].append(create.return_value)
            self.assertEqual(self.apple._profile(bundle, "B", group, False), refreshed)
            create.assert_called_once()

    def test_relationships_omit_limit_and_follow_only_apple_pagination(self):
        path = "bundleIds/B/bundleIdCapabilities"
        second = mod.API + path + "?cursor=next"
        pages = [{"data": [1], "links": {"next": second}}, {"data": [2], "links": None},
                 {"data": []}, {"data": []}]
        with patch.object(self.apple, "_request", side_effect=pages) as get:
            self.assertEqual(list(mod.Apple._list(self.apple, path)), [1, 2])
            self.assertEqual(list(mod.Apple._list(self.apple, "bundleIds/B/profiles")), [])
            self.assertEqual(list(mod.Apple._list(self.apple, "devices")), [])
            self.assertEqual([call.args[0] for call in get.call_args_list],
                             [mod.API + path, second, mod.API + "bundleIds/B/profiles",
                              mod.API + "devices?limit=200"])
        with patch.object(self.apple, "_request", return_value={"data": None}):
            with self.assertRaisesRegex(mod.ProvisionError, "incomplete list"):
                list(mod.Apple._list(self.apple, path))

    def test_confirmed_capability_refresh_only_reissues_missing_entitlements(self):
        self.apple.prepare()
        bundle = "org.ld0.yhwh-health"
        group = "group." + bundle
        valid = self.profile(bundle, group, True)
        for old in [self.profile(bundle), self.profile(bundle, group)]:
            self.rows["bundleIds/B/profiles"] = [old]
            with patch.object(self.apple, "_create", return_value=valid) as create:
                with self.assertRaises(mod.MissingCapability):
                    self.apple._profile(bundle, "B", group, True)
                create.assert_not_called()
                result = self.apple._profile(bundle, "B", group, True, refresh=True)
                self.assertTrue(plistlib.loads(result)["Entitlements"][mod.HEALTHKIT])
                self.rows["bundleIds/B/profiles"].append(valid)
                self.assertEqual(self.apple._profile(bundle, "B", group, True, refresh=True), result)
                create.assert_called_once()
        self.rows["bundleIds/B/profiles"] = [self.profile(bundle)]
        with patch.object(self.apple, "_create", return_value=self.profile(bundle)) as create:
            with self.assertRaises(mod.MissingGroup):
                self.apple._profile(bundle, "B", group, True, refresh=True)
            create.assert_called_once()
        bad = self.profile(bundle)
        bad["attributes"]["profileContent"] = "!!!!"
        self.rows["bundleIds/B/profiles"] = [bad, self.profile(bundle)]
        with patch.object(self.apple, "_create") as create:
            with self.assertRaisesRegex(mod.ProvisionError, "Decoding"):
                self.apple._profile(bundle, "B", group, True, refresh=True)
            create.assert_not_called()

    def test_nested_error_names_the_lookup_without_apple_data(self):
        self.client.side_effect = HTTPError(mod.API, 400, "sensitive", {}, io.BytesIO(b"private"))
        with self.assertRaisesRegex(mod.ProvisionError, "read bundleIdCapabilities .*400") as raised:
            self.apple._request(mod.API + "bundleIds/hidden-id/bundleIdCapabilities")
        self.assertNotRegex(str(raised.exception), "sensitive|private|hidden-id|availability|App Groups")

    def test_sparse_profile_metadata_and_wrapped_download_can_be_reused(self):
        self.apple.prepare()
        bundle = "org.ld0.tabulate"
        detail = self.profile(bundle)
        encoded = detail["attributes"]["profileContent"]
        detail["attributes"]["profileContent"] = "\n" + encoded[:48] + "\r\n" + encoded[48:].rstrip("=")
        for attrs in (None, {"profileType": mod.ADHOC}, {"profileState": "ACTIVE"}):
            self.rows["bundleIds/B/profiles"] = [{"id": "P", "attributes": attrs}]
            with patch.object(self.apple, "_request", return_value={"data": detail}) as get:
                self.assertTrue(self.apple._profile(bundle, "B", None, False))
                get.assert_called_once_with(mod.API + "profiles/P")
        self.rows["bundleIds/B/profiles"] = []
        with patch.object(self.apple, "_create", return_value={"id": "P"}) as create, \
                patch.object(self.apple, "_request", return_value={"data": detail}) as get:
            self.assertTrue(self.apple._profile(bundle, "B", None, False))
            get.assert_called_once_with(mod.API + "profiles/P")
            create.assert_called_once()

    def test_bad_or_incomplete_profile_cannot_trigger_duplicate_or_leak_details(self):
        self.apple.prepare()
        bundle = "org.ld0.tabulate"
        self.rows["bundleIds"] = [{"id": "B", "attributes": {"identifier": bundle, "platform": "IOS"}}]
        self.rows["bundleIds/B/profiles"] = [self.profile(bundle)]
        with patch.object(self.apple, "_create") as create:
            for exc, message in [(KeyError("hidden"), "missing field"),
                                 (FileNotFoundError("private"), "program or file missing")]:
                with patch.object(mod, "_decode_profile", side_effect=exc):
                    with self.assertRaisesRegex(mod.ProvisionError, message) as raised:
                        self.apple.profiles("tabulate", bundle)
                    self.assertNotRegex(str(raised.exception), "hidden|private")
            with patch.object(mod, "_decode_profile", return_value={}):
                with self.assertRaisesRegex(mod.ProvisionError, "missing field Entitlements"):
                    self.apple.profiles("tabulate", bundle)
            self.rows["bundleIds/B/profiles"][0]["attributes"]["profileContent"] = "sensitive!!"
            with self.assertRaisesRegex(mod.ProvisionError, "Decoding") as raised:
                self.apple.profiles("tabulate", bundle)
            self.assertNotIn("sensitive", str(raised.exception))
            create.assert_not_called()

    def test_private_journal_is_excluded(self):
        self.apple.prepare()
        for slug in ("yhwh-journal", "tabulate", "unknown"):
            with self.assertRaises(mod.ProvisionError):
                self.apple.profiles(slug, "dev.rskottap.yhwhhealth")

    def test_no_credential_forwarding_and_safe_errors(self):
        with self.assertRaises(mod.ProvisionError):
            self.apple._request("https://example.org/other")
        self.client.assert_not_called()
        self.client.side_effect = HTTPError(mod.API, 409, "sensitive message", {}, io.BytesIO(b"private data"))
        with self.assertRaisesRegex(mod.ProvisionError, "certificate slots") as raised:
            self.apple._create("certificates", {})
        self.assertNotIn("sensitive", str(raised.exception))
        self.assertNotIn("private data", str(raised.exception))
        self.client.assert_called_once()


@unittest.skipUnless(sys.platform == "linux", "OpenSSL 3 Linux integration")
class CMSDecodeTest(unittest.TestCase):
    def test_openssl_on_nonstandard_path_and_signed_xml_padding(self):
        key = rsa.generate_private_key(65537, 2048)
        leaf = x509.load_der_x509_certificate(b64decode(cert(key)["attributes"]["certificateContent"]))
        plist = {"UUID": "local-fixture"}
        data = b" \n" + plistlib.dumps(plist) + b"\0"
        content = (pkcs7.PKCS7SignatureBuilder().set_data(data)
                   .add_signer(leaf, key, hashes.SHA256())
                   .sign(ser.Encoding.DER, [pkcs7.PKCS7Options.Binary]))
        with TemporaryDirectory() as folder:
            executable = Path(folder) / "openssl"
            executable.symlink_to(shutil.which("openssl"))
            with patch.dict(os.environ, PATH=folder), \
                    patch.object(mod, "_apple_roots", return_value=leaf.public_bytes(ser.Encoding.PEM)), \
                    patch.object(mod.subprocess, "run", wraps=mod.subprocess.run) as run:
                self.assertEqual(mod._decode_profile(content), plist)
                self.assertEqual(run.call_args.args[0][0], str(executable))

    def test_signed_plist_accepted_only_with_valid_signature_and_trust(self):
        key = rsa.generate_private_key(65537, 2048)
        leaf = x509.load_der_x509_certificate(b64decode(cert(key)["attributes"]["certificateContent"]))
        plist = {"UUID": "local-fixture"}
        content = (pkcs7.PKCS7SignatureBuilder().set_data(plistlib.dumps(plist))
                   .add_signer(leaf, key, hashes.SHA256())
                   .sign(ser.Encoding.DER, [pkcs7.PKCS7Options.Binary]))
        with patch.object(mod, "_apple_roots", return_value=leaf.public_bytes(ser.Encoding.PEM)):
            self.assertEqual(mod._decode_profile(content), plist)
            with self.assertRaisesRegex(mod.ProvisionError, "CMS"):
                mod._decode_profile(content.replace(b"local-fixture", b"other-fixture"))
        other = cert(rsa.generate_private_key(65537, 2048))
        wrong = x509.load_der_x509_certificate(b64decode(other["attributes"]["certificateContent"]))
        with patch.object(mod, "_apple_roots", return_value=wrong.public_bytes(ser.Encoding.PEM)):
            with self.assertRaisesRegex(mod.ProvisionError, "CMS"):
                mod._decode_profile(content)


if __name__ == "__main__":
    unittest.main()
