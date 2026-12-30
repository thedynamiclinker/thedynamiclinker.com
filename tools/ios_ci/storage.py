"""Resolve the R2 bucket already bound to the production hub. Never log API responses."""
import json
import os
import re
import sys
import urllib.request
from urllib.error import HTTPError


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request(url, method="GET", data=None, headers=None, limit=110 * 1024**2):
    req = urllib.request.Request(url, method=method, data=data, headers=headers or {})
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=120) as reply:
        result = reply.read(limit + 1)
        if len(result) > limit:
            raise ValueError("Oversized response")
        return result


class R2:
    def __init__(self):
        account = os.environ.pop("CLOUDFLARE_ACCOUNT_ID").strip()
        if not re.fullmatch("[a-f0-9]{32}", account):
            raise ValueError("Missing Cloudflare account")
        self.headers = {"Authorization": "Bearer " + os.environ.pop("CLOUDFLARE_API_TOKEN").strip()}
        base = "https://api.cloudflare.com/client/v4/accounts/" + account
        settings = json.loads(request(base + "/workers/scripts/the-root-enterprise-site/settings",
                                      headers=self.headers))["result"]
        binding, = [item for item in settings["bindings"] if item["name"] == "FAMILY_IOS"
                    and item["type"] == "r2_bucket"]
        bucket = binding["bucket_name"]
        if not re.fullmatch("[a-z0-9-]+", bucket):
            raise ValueError("Unexpected R2 bucket")
        self.base = base + "/r2/buckets/" + bucket
        # Confirm bucket access without listing private objects.
        if not json.loads(request(self.base, headers=self.headers))["success"]:
            raise ValueError("Missing R2 access")


if __name__ == "__main__":
    try:
        R2()
        print("Found the private FAMILY_IOS binding and verified bucket metadata access.")
    except HTTPError as error:
        sys.exit(f"Cloudflare did not allow the storage check (HTTP {error.code}).")
    except Exception as error:
        sys.exit(f"Could not resolve FAMILY_IOS ({type(error).__name__}).")
