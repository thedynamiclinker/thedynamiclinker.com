import hashlib
import os
import unittest
from unittest.mock import patch
from tools import family_storage as store


class StorageTests(unittest.TestCase):
    def setUp(self):
        self.account = "c" * 32
        self.bucket = {"type":"r2_bucket", "name":"FAMILY_IOS", "bucket_name":"test-storage"}
        self.results = {
            "settings":{"bindings":[self.bucket]},
            "managed":{"enabled":False}, "custom":{"domains":[]},
            "verify":{"status":"active", "id":"f"*32}
        }
        self.enterContext(patch.dict(os.environ, {"CLOUDFLARE_API_TOKEN":"sample"}, clear=True))
        self.mock = self.enterContext(patch.object(store, "_get",
            side_effect=lambda path,token:self.results[path.split("/")[-1]]))

    def test_token_mapping(self):
        self.assertEqual(store.resolve(self.account),
            ("test-storage", "f"*32, hashlib.sha256(b"sample").hexdigest()))

    def test_account_token(self):
        self.mock.side_effect = [self.results[k] for k in ["settings", "managed", "custom"]] + [
            store.StorageError(), self.results["verify"]]
        self.assertEqual(store.resolve(self.account)[1], "f"*32)
        self.assertEqual(self.mock.call_args[0][0], "/accounts/"+self.account+"/tokens/verify")

    def test_direct_domain(self):
        self.results["custom"]["domains"].append({"enabled":True})
        with self.assertRaises(store.StorageError):
            store.resolve(self.account)

    def test_public_read(self):
        self.results["managed"]["enabled"] = True
        with self.assertRaises(store.StorageError):
            store.resolve(self.account)

    def test_inactive(self):
        self.results["verify"]["status"] = "disabled"
        with self.assertRaises(store.StorageError):
            store.resolve(self.account)

    def test_reject_wrong_bucket(self):
        os.environ["FAMILY_R2_BUCKET"] = "wrong"
        with self.assertRaises(store.StorageError):
            store.resolve(self.account)

    def test_existing_keys(self):
        os.environ.update(AWS_ACCESS_KEY_ID="fixture", AWS_SECRET_ACCESS_KEY="sample2")
        self.assertEqual(store.resolve(self.account), ("test-storage", "fixture", "sample2"))
        self.assertEqual(self.mock.call_count, 3)
