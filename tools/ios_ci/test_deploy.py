"""Cloudflare account metadata fixtures only. No account or network access."""
from contextlib import redirect_stdout
from io import StringIO
import json
import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import deploy


ACCOUNT = "a" * 32
STORE = "b" * 32
PRIVATE = "fixture-sensitive-data"
ITEMS = [{"name": key, "scopes": ["workers"], "status": "active", "comment": PRIVATE}
         for key in sorted(deploy.REQUIRED)]
SETTINGS = json.dumps({"result": {"bindings": [
    {"type": "r2_bucket", "name": "FAMILY_IOS", "bucket_name": "fixture-bucket"}]}})


def page(rows, **info):
    return json.dumps({"success": True, "result": rows, "result_info": info})


class Deploy(unittest.TestCase):
    def configure(self, *responses):
        log = StringIO()
        with patch.dict(os.environ, {"CLOUDFLARE_ACCOUNT_ID": ACCOUNT, "CLOUDFLARE_API_TOKEN": PRIVATE}, clear=True), \
                patch.object(deploy, "request", side_effect=[SETTINGS, *responses]) as request, \
                patch.object(deploy.Path, "write_text") as write, redirect_stdout(log):
            deploy.configure()
        for marker in (ACCOUNT, STORE, PRIVATE, "fixture-bucket"):
            self.assertNotIn(marker, log.getvalue())
        self.assertNotIn(PRIVATE, write.call_args.args[0])
        config = json.loads(write.call_args.args[0])
        self.assertEqual(config["r2_buckets"], [{"binding": "FAMILY_IOS", "bucket_name": "fixture-bucket"}])
        self.urls = [call.args[0] for call in request.call_args_list[1:]]
        return config.get("secrets_store_secrets"), log.getvalue()

    def test_both_lists_paginate_and_only_one_store_supplies_the_bindings(self):
        result, _ = self.configure(
            page([{"id": "c" * 32}], page=1, total_pages=2), page(ITEMS[1:]),
            page([{"id": STORE}], page=2, total_pages=2),
            page([ITEMS[0], {"name": PRIVATE, "scopes": None}], page=1, total_pages=2),
            page(ITEMS[1:], page=2, total_pages=2))
        self.assertEqual(result, [{"binding": k, "secret_name": k, "store_id": STORE}
                                  for k in sorted(deploy.REQUIRED)])
        path = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/secrets_store/stores"
        self.assertEqual(self.urls[2], path + "?page=2&per_page=100")
        self.assertEqual(self.urls[-1], path + f"/{STORE}/secrets?page=2&per_page=100")

    def test_full_page_without_total_and_confirmed_store_scope(self):
        result, _ = self.configure(page([{"id": STORE, "scopes": ["workers"]}]),
                                   page([dict(ITEMS[0], scopes=None)], per_page=1),
                                   page(ITEMS[1:]))
        self.assertEqual(len(result), 3)
        self.assertEqual(len(self.urls), 3)

    def test_explicit_empty_scope_or_inactive_binding_is_never_used(self):
        for change in [dict(scopes=[]), dict(scopes=None), dict(scopes="workers"),
                       dict(status="pending"), dict(status="deleted")]:
            with self.subTest(change=change):
                result, log = self.configure(page([{"id": STORE}]), page([*ITEMS[1:], dict(ITEMS[0], **change)]))
                self.assertIsNone(result)
                self.assertIn("inactive" if "status" in change else "Workers scope", log)

    def test_stores_cannot_supply_each_others_missing_bindings(self):
        result, log = self.configure(page([{"id": STORE}, {"id": "c" * 32}]), page(ITEMS[:2]), page(ITEMS[2:]))
        self.assertIsNone(result)
        self.assertIn("no complete", log)

    def test_metadata_lookup_has_a_shared_request_budget(self):
        with patch.object(deploy, "MAX_REQUESTS", 3):
            result, log = self.configure(page([{"id": STORE}]), page([], total_pages=99), page([], total_pages=99))
        self.assertIsNone(result)
        self.assertEqual(len(self.urls), 3)
        self.assertIn("pagination limit", log)

    def test_failures_report_categories_only_and_preserve_fallback(self):
        for error, expected in [
            (HTTPError(PRIVATE, 403, PRIVATE, {}, None), "HTTP 403, access denied"),
            (HTTPError(PRIVATE, 503, PRIVATE, {}, None), "HTTP 503, service unavailable"),
            (TimeoutError(PRIVATE), "network error"), (PRIVATE, "invalid response"),
            (page(ITEMS, page=99), "invalid response"), (RuntimeError(PRIVATE), "unexpected error")
        ]:
            with self.subTest(expected=expected):
                result, log = self.configure(page([{"id": STORE}]), error)
                self.assertIsNone(result)
                self.assertIn("listing secret metadata", log)
                self.assertIn(expected, log)
                self.assertIn("publisher's own secrets", log)
        self.assertIn("listing stores", self.configure(page([{"id": PRIVATE}]))[1])
        self.assertIn("no stores returned", self.configure(page([]))[1])
