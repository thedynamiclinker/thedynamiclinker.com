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
    Path("wrangler.json").write_text(json.dumps(config))


if __name__ == "__main__":
    try:
        configure()
    except Exception as exc:
        sys.exit(f"Cannot resolve the private hub binding ({type(exc).__name__}).")
