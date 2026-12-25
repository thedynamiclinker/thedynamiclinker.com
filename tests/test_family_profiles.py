"""Run from the project root with unittest. All Apple traffic is mocked."""
from datetime import datetime, timezone
from types import SimpleNamespace
import base64
import os
import plistlib
import unittest
from unittest.mock import patch, MagicMock

from tools import family_profiles as f

TEAM, APP = "EXAMPLETEA", "org.example.form"
DER, PHONES = b"fake-certificate", ["dummy-one", "dummy-two"]


def record(kind, key, **attrs):
    return {"type": kind, "id": key, "attributes": attrs}


def encoded(b):
    return base64.b64encode(b).decode()


def profile(bid=APP, devices=None, **entitlements):
    p = {"Entitlements": {"application-identifier": TEAM + "." + bid,
                         "com.apple.developer.team-identifier": TEAM,
                         "get-task-allow": False, **entitlements},
         "TeamIdentifier": [TEAM], "ApplicationIdentifierPrefix": [TEAM],
         "Platform": ["iOS"], "DeveloperCertificates": [DER],
         "ProvisionedDevices": PHONES if devices is None else devices, "ExpirationDate": datetime(2099, 1, 1)}
    return record("profiles", "P", profileType="IOS_APP_ADHOC", profileState="ACTIVE",
                  profileContent=encoded(plistlib.dumps(p)), expirationDate="2099-01-01T00:00:00Z")


class Profiles(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {}, clear=True))
        self.enterContext(patch.object(f.requests.Session, "request", side_effect=AssertionError("No HTTP")))
        cert = self.enterContext(patch.object(f.x509, "load_der_x509_certificate")).return_value
        cert.subject.get_attributes_for_oid.return_value = [SimpleNamespace(value=TEAM)]
        cert.not_valid_before_utc = datetime(2010, 1, 1, tzinfo=timezone.utc)
        cert.not_valid_after_utc = datetime(2099, 1, 1, tzinfo=timezone.utc)
        self.enterContext(patch.object(f, "_read_profile", side_effect=plistlib.loads))
        self.enterContext(patch.object(f, "_request", side_effect=self.api))
        self.posts = []
        self.tables = {
            "certificates": [record("certificates", "C", certificateType="DISTRIBUTION",
                                    certificateContent=encoded(DER))],
            "bundleIds": [record("bundleIds", "B", identifier=APP, platform="IOS")],
            "devices": [record("devices", "D1", udid=PHONES[0], deviceClass="IPHONE", status="ENABLED"),
                        record("devices", "XX", udid="skip", deviceClass="IPAD", status="ENABLED"),
                        record("devices", "YY", udid="skip", deviceClass="IPHONE", status="DISABLED")],
            "profiles": [profile()],
        }
        self.next_url = f.API + "devices?cursor=next"
        self.more = [record("devices", "D2", udid=PHONES[1], deviceClass="IPHONE", status="ENABLED")]
        self.created = profile()

    def api(self, session, url, payload=None):
        resource = url.removeprefix(f.API).split("?")[0]
        if payload is not None:
            self.posts.append(payload["data"])
            if resource == "profiles":
                return {"data": self.created}
            return {"data": record("bundleIds", "NEW", **payload["data"]["attributes"])}
        if url == f.API + "devices?cursor=next":
            return {"links": {}, "data": self.more}
        return {"data": self.tables[resource], "links": {"next": self.next_url if resource == "devices" else None}}

    def test_exact_reuse_with_pagination_and_optional_count(self):
        for count in ("", "2"):
            os.environ["FAMILY_PHONE_COUNT"] = count
            profiles, udids = f.prepare([APP], DER, TEAM, create=True)
            self.assertEqual(set(profiles), {APP})
            self.assertEqual(udids, set(PHONES))
            self.assertEqual(self.posts, [])

    def test_read_only_omits_unusable(self):
        for bad in (profile(devices=PHONES[:1]), profile(devices=PHONES + ["extra"]),
                    profile(**{"get-task-allow": True}), profile(bid=APP + ".other")):
            self.tables["profiles"] = [bad]
            self.assertEqual(f.prepare([APP], DER, TEAM)[0], {})
            self.assertEqual(self.posts, [])

    def test_new_id_and_profile(self):
        self.tables["bundleIds"].clear()
        self.tables["profiles"].clear()
        self.assertIn(APP, f.prepare([APP], DER, TEAM, create=True)[0])
        self.assertEqual([p["type"] for p in self.posts], ["bundleIds", "profiles"])
        rel = self.posts[1]["relationships"]
        self.assertEqual(rel["bundleId"]["data"]["id"], "NEW")
        self.assertEqual([d["id"] for d in rel["devices"]["data"]], ["D1", "D2"])
        self.assertEqual(rel["certificates"]["data"][0]["id"], "C")

    def test_refresh_incomplete_device_set(self):
        self.tables["profiles"] = [profile(devices=PHONES[:1])]
        self.assertIn(APP, f.prepare([APP], DER, TEAM, create=True)[0])
        self.assertEqual([p["type"] for p in self.posts], ["profiles"])
        self.created = profile(devices=PHONES[:1])
        with self.assertRaisesRegex(f.ProfileError, "profile mismatch"):
            f.prepare([APP], DER, TEAM, create=True)

    def test_manual_capabilities(self):
        for bid, group in f.GROUPS.items():
            with self.assertRaisesRegex(f.ProfileError, "Register"):
                f.prepare([bid], DER, TEAM, create=True)
            self.tables["bundleIds"].append(record("bundleIds", "MANUAL", identifier=bid, platform="IOS"))
            self.tables["profiles"] = [profile(bid)]
            self.assertEqual(f.prepare([bid], DER, TEAM)[0], {})
            ent = {"com.apple.security.application-groups": [group]}
            if bid == "org.ld0.yhwh-health":
                self.tables["profiles"] = [profile(bid, **ent)]
                self.assertEqual(f.prepare([bid], DER, TEAM)[0], {})
                ent["com.apple.developer.healthkit"] = True
            self.tables["profiles"] = [profile(bid, **ent)]
            self.assertIn(bid, f.prepare([bid], DER, TEAM, create=True)[0])
        self.assertEqual(self.posts, [])

    def test_wrong_team_cert_or_count_never_writes(self):
        for der, team, count in [(DER, "OTHER", "2"), (b"other", TEAM, "2"), (DER, TEAM, "1")]:
            os.environ["FAMILY_PHONE_COUNT"] = count
            with self.assertRaises(f.ProfileError):
                f.prepare([APP], der, team, create=True)
        self.assertEqual(self.posts, [])

    def test_reject_external_pagination(self):
        self.next_url = "https://example.invalid/other"
        with self.assertRaisesRegex(f.ProfileError, "pagination"):
            f.prepare([APP], DER, TEAM, create=True)

    def test_zero_and_duplicate_phones(self):
        self.more[0]["attributes"]["udid"] = PHONES[0]
        with self.assertRaises(f.ProfileError):
            f.prepare([APP], DER, TEAM, create=True)
        self.more.clear()
        self.tables["devices"].clear()
        with self.assertRaises(f.ProfileError):
            f.prepare([APP], DER, TEAM, create=True)

    def test_sensitive_failures_hidden(self):
        with patch.object(f, "_request", side_effect=RuntimeError("do-not-render")):
            with self.assertRaises(f.ProfileError) as caught:
                f.prepare([APP], DER, TEAM)
            self.assertNotIn("do-not-render", str(caught.exception))
            self.assertIsNone(caught.exception.__context__)


class HTTP(unittest.TestCase):
    def test_no_redirect_or_body_disclosure(self):
        session = MagicMock()
        response = session.request.return_value.__enter__.return_value
        response.status_code = 302
        with patch.dict(os.environ, {"ASC_KEY_ID": "fake", "ASC_ISSUER_ID": "fake", "ASC_KEY_P8_BASE64": "Zg=="}):
            with patch.object(f.jwt, "encode", return_value="synthetic"):
                with self.assertRaisesRegex(f.ProfileError, "HTTP 302"):
                    f._request(session, f.API + "certificates")
        self.assertFalse(session.request.call_args.kwargs["allow_redirects"])
        response.json.assert_not_called()


if __name__ == "__main__":
    unittest.main()
