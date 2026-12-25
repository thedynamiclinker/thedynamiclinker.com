"""Offline tests. No Apple account, network, or cloud SDK required."""
import io
import json
import os
from pathlib import Path
import plistlib
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from tools import family_publish as p

INVITE = "a" * 32  # Synthetic test fixture
CATALOG = INVITE + "/releases.json"
SLUG = "yhwh-health"
PREFIX = INVITE + "/" + SLUG + "/1-r1/"
BUNDLE = "org.ld0.yhwh-health"
EXPIRY = "2099-01-01T00:00:00Z"


class Storage:
    exceptions = SimpleNamespace(NoSuchKey=KeyError)

    def __init__(self):
        self.files = {}
        self.puts = []
        self.conflict = False

    def put_object(self, Key, Body, **kwargs):
        self.puts.append((Key, kwargs))
        if Key in self.files:
            if kwargs.get("IfMatch") != '"old"' or self.conflict:
                raise ValueError("Precondition failed: " + Key)
        elif kwargs.get("IfNoneMatch") != "*":
            raise ValueError("Missing create guard")
        self.files[Key] = Body.read() if hasattr(Body, "read") else Body

    def get_object(self, Key, **kwargs):
        return {"Body": io.BytesIO(self.files[Key]), "ETag": '"old"'}


class Connection:
    def __init__(self, case, host, timeout):
        self.case = case
        case.assertEqual(host, p.HOST)

    def request(self, verb, path, **kwargs):
        self.case.assertEqual(verb, "GET")
        self.key = path.removeprefix(p.BASE)
        self.case.gets.append(self.key)

    def getresponse(self):
        result = io.BytesIO(self.case.overrides.get(self.key, self.case.store.files[self.key]))
        result.status = self.case.status
        return result

    def close(self):
        pass


class PublishTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.ipa = Path(tmp.name) / "signed.ipa"
        self.ipa.write_bytes(b"offline IPA fixture")
        self.args = (SLUG, self.ipa, "1-r1", BUNDLE, "1", EXPIRY)
        self.store = Storage()
        self.gets, self.overrides, self.status = [], {}, 200
        self.enterContext(patch.dict(os.environ, FAMILY_INVITE=INVITE, CLOUDFLARE_ACCOUNT_ID="d"*32,
                                     FAMILY_R2_BUCKET="test-bucket", AWS_SECRET_ACCESS_KEY="fixture"))
        self.enterContext(patch.object(p, "resolve", return_value=("test-bucket", "test", "fixture")))
        self.enterContext(patch.object(p, "_client", return_value=self.store))
        self.enterContext(patch.object(p.http.client, "HTTPSConnection",
                                      side_effect=lambda *a, **k: Connection(self, *a, **k)))
        self.validator = self.enterContext(patch.object(p.subprocess, "run", side_effect=self.validate))

    def validate(self, argv, input, env, **kw):
        self.assertEqual(argv[-1], "-")
        self.assertNotIn(INVITE, str(argv))
        self.assertNotIn("FAMILY_INVITE", env)
        self.assertNotIn("AWS_SECRET_ACCESS_KEY", env)
        url = input.decode().strip()
        self.assertEqual(url, "https://ld0.org/yhwh/ios/family/" + PREFIX + "app.ipa")
        item = {"assets": [{"kind": "software-package", "url": url}],
                "metadata": {"kind": "software", "bundle-identifier": BUNDLE, "bundle-version": "1"}}
        return SimpleNamespace(stdout=plistlib.dumps({"items": [item]}))

    def test_first_publication(self):
        p.publish(*self.args)
        self.assertEqual(self.gets, [PREFIX+"manifest.plist", PREFIX+"app.ipa", CATALOG])
        self.assertEqual(json.loads(self.store.files[CATALOG]),
                         {"apps": {SLUG: {"build": "1-r1", "expires": EXPIRY}}})

    def test_update_preserves_others(self):
        self.store.files[CATALOG] = b'{"other":true,"apps":{"optimal":{"build":"1"}}}'
        p.publish(*self.args)
        result = json.loads(self.store.files[CATALOG])
        self.assertTrue(result["other"])
        self.assertEqual(result["apps"]["optimal"], {"build": "1"})
        self.assertEqual(self.store.puts[-1][1]["IfMatch"], '"old"')

    def test_conflict_redacts_and_preserves_catalog(self):
        self.store.files[CATALOG] = original = b'{"apps":{}}'
        self.store.conflict = True
        with self.assertRaises(p.PublishError) as exc:
            p.publish(*self.args)
        self.assertNotIn(INVITE, str(exc.exception))
        self.assertIsNone(exc.exception.__context__)
        self.assertEqual(self.store.files[CATALOG], original)

    def test_failed_signing_is_private(self):
        self.validator.side_effect = ValueError(INVITE)
        with self.assertRaises(p.PublishError) as exc:
            p.publish(*self.args)
        self.assertNotIn(INVITE, str(exc.exception))
        self.assertFalse(self.store.puts)

    def test_reject_wrong_bundle_or_version(self):
        for bundle, version in [("unrelated", "1"), (BUNDLE, "9")]:
            with self.assertRaises(p.PublishError):
                p.publish(*self.args[:3], bundle, version, EXPIRY)
        self.assertFalse(self.store.puts)

    def test_invalid_arguments(self):
        for index, val in [(0,"unknown"),(2,"../new"),(2,"x?y"),(5,"2019-01-01T00:00:00Z")]:
            args = list(self.args)
            args[index] = val
            with self.assertRaises(p.PublishError):
                p.publish(*args)
        self.assertFalse(self.validator.called)
        self.assertFalse(self.store.puts)

    def test_redirect_never_followed(self):
        self.status = 302
        with self.assertRaises(p.PublishError):
            p.publish(*self.args)
        self.assertEqual(len(self.gets), 1)
        self.assertNotIn(CATALOG, self.store.files)

    def test_remote_tampering_blocks_catalog(self):
        for name in ("manifest.plist","app.ipa"):
            self.overrides = {PREFIX + name: b"tampered"}
            self.store.files.clear()
            with self.assertRaises(p.PublishError):
                p.publish(*self.args)
            self.assertNotIn(CATALOG, self.store.files)

    def test_catalog_readback_mismatch(self):
        self.overrides[CATALOG] = b'{"apps":{}}'
        with self.assertRaisesRegex(p.PublishError, "readback"):
            p.publish(*self.args)

    def test_duplicate_directory(self):
        self.store.files[PREFIX+"app.ipa"] = b"already present"
        with self.assertRaises(p.PublishError):
            p.publish(*self.args)
        self.assertEqual(self.store.files[PREFIX+"app.ipa"], b"already present")
        self.assertNotIn(CATALOG, self.store.files)


if __name__ == "__main__":
    unittest.main()
