import base64
from datetime import datetime, timedelta, timezone
import gzip
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import release as r


class Store:
    def __init__(self):
        self.data = {}

    def read(self, key):
        return self.data.get(key)

    def write(self, key, data, previous=None):
        if previous != self.read(key):
            raise ValueError("concurrent update")
        self.data[key] = data

    def fetch(self, url, headers=None):
        if not url.startswith(r.LIVE):
            raise ValueError("wrong host")
        result = self.data[url.removeprefix(r.LIVE)]
        return result[:32] if headers else result


def manifest(slug, ipa, url, work):
    return {"items": [{"metadata": {"bundle-identifier": r.BUNDLES[slug]},
                       "assets": [{"kind": "software-package", "url": url}]}]}


def encode(value):
    return base64.b64encode(value).decode()


class Delivery(unittest.TestCase):
    def setUp(self):
        self.store = Store()
        self.invite = "b" * 32
        self.obj = r.Publisher(self.store, self.invite, "1-r1")
        self.expiry = (datetime.now(timezone.utc) + timedelta(days=45)).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.file = Path(self.tmp.name) / "test.ipa"
        self.file.write_bytes(b"fixture" * 80)
        self.fetch = patch.object(r, "request", side_effect=self.store.fetch).start()
        self.addCleanup(patch.stopall)
        patch.dict(r.MANIFEST, {"make_manifest": manifest}).start()

    def stage(self, slug="ancestral"):
        self.obj.stage(slug, self.file, self.expiry, "source", "profiles", self.tmp.name)

    def test_all_twelve_and_extension_profile_decoding(self):
        for slug in r.APPS:
            ids = r.bundle_ids(slug)
            packed = encode(gzip.compress(json.dumps({i: encode(b"example") for i in ids}).encode()))
            self.assertEqual(r.profiles_for(slug, packed), dict.fromkeys(ids, b"example"))
            self.stage(slug)
        self.assertNotIn(self.obj.key, self.store.data)
        self.obj.commit()
        catalog = json.loads(self.store.read(self.obj.key))
        self.assertEqual(len(catalog["apps"]), 12)
        self.assertNotIn("yhwh-journal", catalog["apps"])
        self.assertNotIn(self.invite, str(catalog))
        self.assertTrue(r.current(catalog["apps"]["ancestral"], "source", "profiles"))
        self.assertFalse(r.current(catalog["apps"]["ancestral"], "changed", "profiles"))
        self.assertFalse(r.current(catalog["apps"]["ancestral"], "source", "new"))
        self.assertFalse(r.current(None, "", ""))

    def test_failed_byte_check_does_not_publish(self):
        for suffix in ("/app.ipa", "/manifest.plist"):
            self.fetch.side_effect = lambda url, **kw: b"wrong" if url.endswith(suffix) else self.store.fetch(url, **kw)
            with self.assertRaises(ValueError):
                self.stage()
            self.assertEqual(self.obj.catalog, {"apps": {}})
            self.store.data.clear()

    def test_preserve_previous_and_reject_race(self):
        self.stage()
        self.obj.commit()
        self.obj = r.Publisher(self.store, self.invite, "2-r1")
        self.stage("optimal")
        self.obj.commit()
        self.assertEqual(set(self.obj.catalog["apps"]), {"ancestral", "optimal"})
        self.store.data[self.obj.key] = b"changed"
        with self.assertRaises(ValueError):
            self.obj.commit()
        self.assertEqual(self.store.data[self.obj.key], b"changed")

    def test_bad_invites_personal_journal_and_expired_profiles(self):
        for invite in ("", self.invite + "/", self.invite.upper()):
            with self.assertRaises(ValueError):
                r.Publisher(self.store, invite, "1-r1")
        with self.assertRaises(ValueError):
            self.stage("yhwh-journal")
        self.expiry = "2001-01-01T00:00:00Z"
        with self.assertRaises(ValueError):
            self.stage()
        self.assertFalse(self.store.data)
