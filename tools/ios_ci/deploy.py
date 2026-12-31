"""Generate a private publisher deployment using only the hub's existing binding."""
import json
import os
from pathlib import Path
import re
import sys
from urllib.error import HTTPError
from storage import request


REQUIRED = {"COO_APPLE_ISSUER_ID", "COO_APPLE_KEY_ID", "COO_APPLE_P8"}
PAGE_SIZE = 100
MAX_REQUESTS = 32  # Shared by both lists, including all stores.


def _failure(error):
    """Only fixed categories and HTTP status codes belong in public logs."""
    if isinstance(error, HTTPError) and type(error.code) is int and 100 <= error.code <= 599:
        code = error.code
        reason = {401: "authentication failed", 403: "access denied", 404: "resource unavailable",
                  429: "rate limited"}.get(code, "service unavailable" if code >= 500 else "request rejected")
        return f"HTTP {code}, {reason}"
    if isinstance(error, OSError):
        return "network error"
    if isinstance(error, (ValueError, TypeError, KeyError)):
        return "invalid response"
    return "unexpected error"


def apple_store(base, headers):
    """Use metadata only. Never combine credentials from different stores."""
    budget = MAX_REQUESTS
    stage = "listing stores"

    def records(url, label):
        nonlocal stage, budget
        for page in range(1, MAX_REQUESTS + 1):
            stage = label
            if not budget:
                break
            budget -= 1
            raw = request(f"{url}?page={page}&per_page={PAGE_SIZE}", headers=headers)
            body = json.loads(raw)
            if not isinstance(body, dict) or body.get("success") is not True:
                raise ValueError()
            rows, info = body["result"], body.get("result_info") or {}
            if (not isinstance(rows, list) or not isinstance(info, dict)
                    or info.get("page", page) != page or not all(isinstance(row, dict) for row in rows)):
                raise ValueError()
            pages, size = info.get("total_pages"), info.get("per_page", PAGE_SIZE)
            if type(size) is not int or size < 1 or (pages is not None and (type(pages) is not int or pages < 0)):
                raise ValueError()
            yield from rows
            # Cloudflare permits result_info and its individual fields to be absent.
            last = page >= pages if pages is not None else len(rows) < size
            if last:
                return
        raise OverflowError()

    url = base + "/secrets_store/stores"
    reason = "no stores returned"
    try:
        for store in records(url, "listing stores"):
            store_id = store["id"]
            if not re.fullmatch("[0-9a-f]{32}", store_id):
                raise ValueError()
            names = set()
            reason = "no complete Apple binding set in one store"
            for item in records(f"{url}/{store_id}/secrets", "listing secret metadata"):
                if item.get("name") not in REQUIRED:
                    continue
                # Null scopes inherit from the store. Never assume Worker access.
                scopes = item.get("scopes")
                if scopes is None:
                    scopes = store.get("scopes")
                if not isinstance(scopes, list) or "workers" not in scopes:
                    reason = "Apple binding lacks confirmed Workers scope"
                elif item.get("status", "active") != "active":
                    reason = "Apple binding is inactive"
                else:
                    names.add(item["name"])
                    if names == REQUIRED:
                        return store_id
    except OverflowError:
        reason = "pagination limit reached"
    except Exception as error:
        reason = f"{stage} failed ({_failure(error)})"
    print(f"Using the publisher's own secrets. Account Secrets Store lookup ended with {reason}.")
    return None


def configure():
    account = os.environ.pop("CLOUDFLARE_ACCOUNT_ID").strip()
    if not re.fullmatch("[a-f0-9]{32}", account):
        raise ValueError("Missing Cloudflare account")
    headers = {"Authorization": "Bearer " + os.environ.pop("CLOUDFLARE_API_TOKEN").strip()}
    base = "https://api.cloudflare.com/client/v4/accounts/" + account
    settings = json.loads(request(base + "/workers/scripts/the-root-enterprise-site/settings",
                                  headers=headers))["result"]
    binding, = [item for item in settings["bindings"] if item["name"] == "FAMILY_IOS"
                and item["type"] == "r2_bucket"]
    bucket = binding["bucket_name"]
    if not re.fullmatch("[a-z0-9-]+", bucket):
        raise ValueError("Unexpected R2 bucket")
    config = {
        "name": "ld-coo-publisher", "main": "worker.mjs", "compatibility_date": "2026-12-07",
        "workers_dev": False, "preview_urls": False, "observability": {"enabled": False},
        "routes": [{"pattern": "thedynamiclinker.com/api/coo-publish/*", "zone_name": "thedynamiclinker.com"}],
        "r2_buckets": [{"binding": "FAMILY_IOS", "bucket_name": bucket}],
    }
    # Use the shared account's existing Workers secrets when present. The
    # normal per-Worker secrets also work with a token scoped to Workers.
    store_id = apple_store(base, headers)
    if store_id:
        config["secrets_store_secrets"] = [
            dict(binding=name, store_id=store_id, secret_name=name) for name in sorted(REQUIRED)]
        print("Using the shared Apple team bindings in Secrets Store.")
    Path("wrangler.json").write_text(json.dumps(config))


if __name__ == "__main__":
    try:
        configure()
    except Exception as exc:
        sys.exit(f"Cannot resolve the private hub binding ({type(exc).__name__}).")
