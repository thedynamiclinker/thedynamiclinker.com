"""Generate a private publisher deployment using only the hub's existing binding."""
import json
import os
from pathlib import Path
import re
import sys
from storage import request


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
    required = {"COO_APPLE_ISSUER_ID", "COO_APPLE_KEY_ID", "COO_APPLE_P8"}
    try:
        url = base + "/secrets_store/stores"
        for store in json.loads(request(url, headers=headers))["result"]:
            store_id = store["id"]
            if not re.fullmatch("[0-9a-f]{32}", store_id):
                continue
            records = json.loads(request(url + "/" + store_id + "/secrets?per_page=100", headers=headers))["result"]
            names = {v["name"] for v in records if "workers" in v.get("scopes", [])}
            if required <= names:
                config["secrets_store_secrets"] = [
                    dict(binding=name, store_id=store_id, secret_name=name) for name in sorted(required)]
                print("Using the shared Apple team bindings in Secrets Store.")
                break
        else:
            print("Looking for the Apple team key in the publisher's own secrets.")
    except Exception:
        print("Account Secrets Store unavailable. Using the publisher's own secrets.")
    Path("wrangler.json").write_text(json.dumps(config))


if __name__ == "__main__":
    try:
        configure()
    except Exception as exc:
        sys.exit(f"Cannot resolve the private hub binding ({type(exc).__name__}).")
