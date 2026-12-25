"""Resolve the hub's private iOS binding. Return no storage data to job logs."""
import hashlib
import http.client
import json
import os
import re


class StorageError(Exception):
    pass


def _get(path, token):
    conn = http.client.HTTPSConnection("api.cloudflare.com", timeout=25)
    try:
        conn.request("GET", "/client/v4" + path, headers={"Authorization": "Bearer " + token})
        with conn.getresponse() as result:
            if result.status != 200:
                raise StorageError("Cloudflare did not authorize the requested metadata.")
            body = json.load(result)
            if body.get("success") is not True:
                raise StorageError("Cloudflare did not confirm the metadata.")
            return body["result"]
    finally:
        conn.close()


def _bucket(base, token):
    settings = _get(base + "/workers/scripts/the-root-enterprise-site/settings", token)
    binding, = [item for item in settings["bindings"]
                if item.get("type") == "r2_bucket" and item.get("name") == "FAMILY_IOS"]
    bucket = binding["bucket_name"]
    if (not re.fullmatch("[a-z0-9][a-z0-9-]{1,61}[a-z0-9]", bucket)
            or binding.get("jurisdiction") not in (None, "", "default")):
        raise StorageError("Verify bucket jurisdiction and name.")
    domains = base + "/r2/buckets/" + bucket + "/domains/"
    if _get(domains + "managed", token).get("enabled") is not False:
        raise StorageError("Managed public access must be disabled.")
    custom = _get(domains + "custom", token)["domains"]
    if not isinstance(custom, list) or any(d.get("enabled") is not False for d in custom):
        raise StorageError("Unexpected direct bucket domain.")
    return bucket


def resolve(account):
    if not re.fullmatch("[a-f0-9]{32}", account):
        raise StorageError("Verify Cloudflare account configuration.")
    base = "/accounts/" + account
    token = os.environ["CLOUDFLARE_API_TOKEN"]
    if not token:
        raise StorageError("Cloudflare token missing.")
    bucket = _bucket(base, token)
    if os.environ.get("FAMILY_R2_BUCKET") and os.environ["FAMILY_R2_BUCKET"] != bucket:
        raise StorageError("Bucket does not match the deployed binding.")
    access = os.environ.get("AWS_ACCESS_KEY_ID")
    secret = os.environ.get("AWS_SECRET_ACCESS_KEY")
    if access or secret:
        if not access or not secret:
            raise StorageError("Incomplete R2 credentials.")
        return bucket, access, secret
    # Cloudflare's documented R2 API token mapping. Keep derived values in memory only.
    # https://developers.cloudflare.com/r2/api/tokens/
    try:
        result = _get("/user/tokens/verify", token)
    except StorageError:
        result = _get(base + "/tokens/verify", token)
    if result["status"] != "active" or not re.fullmatch("[a-f0-9]{32}", result["id"]):
        raise StorageError("Verify the Cloudflare token.")
    return bucket, result["id"], hashlib.sha256(token.encode()).hexdigest()
