"""Publish one already signed family app from an isolated macOS release job."""
import hashlib
import http.client
import json
import logging
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
from datetime import datetime, timezone

HOST = "ld0.org"
BASE = "/yhwh/ios/family/"
LIMIT = 256 * 1024
VALIDATOR = Path(__file__).resolve().with_name("ios-family-manifest.py")
SLUGS = frozenset(("yhwh-mobile", "yhwh-health", "yhwh-weather", "yhwh-cloud",
                   "we-board", "nostalgia", "optimal", "ancestral", "touchris-2", "dos-loom"))


class PublishError(RuntimeError):
    """Safe to display to the job operator."""


def _check(condition):
    if not condition:
        raise ValueError("Unexpected release data")


def _client(account):
    import boto3
    from botocore.config import Config
    return boto3.session.Session().client(
        "s3", endpoint_url=f"https://{account}.r2.cloudflarestorage.com", region_name="auto",
        aws_access_key_id=os.environ["AWS_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["AWS_SECRET_ACCESS_KEY"],
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"},
                      retries={"total_max_attempts": 1}, request_checksum_calculation="when_required",
                      response_checksum_validation="when_required", proxies={}),
    )


def _small(source):
    data = source.read(LIMIT + 1)
    _check(0 < len(data) <= LIMIT)
    return data


def _live(key, digest=False):
    # An HTTPSConnection sends exactly one request. Never forward the invite to a redirect.
    con = http.client.HTTPSConnection(HOST, timeout=90)
    try:
        con.request("GET", BASE + key, headers={"Cache-Control": "no-cache", "Accept-Encoding": "identity"})
        with con.getresponse() as response:
            _check(response.status == 200)
            return hashlib.file_digest(response, "sha256").digest() if digest else _small(response)
    finally:
        con.close()


def _manifest(slug, path, url):
    # Limit the child process to the signing environment. No R2 credentials or invite in argv.
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "TMPDIR", "DEVELOPER_DIR") if k in os.environ}
    return subprocess.run(
        [sys.executable, str(VALIDATOR), slug, str(path), "-"], env=env,
        input=(url + "\n").encode(), capture_output=True, check=True, timeout=600,
    ).stdout


def _validate(data, url, bundle, version):
    _check(0 < len(data) <= LIMIT)
    item, = plistlib.loads(data)["items"]
    meta = item["metadata"]
    _check(meta["kind"] == "software" and meta["bundle-identifier"] == bundle
           and meta["bundle-version"] == str(version))
    package, = [a for a in item["assets"] if a["kind"] == "software-package"]
    _check(package["url"] == url)


def _update(client, bucket, key, slug, entry):
    try:
        obj = client.get_object(Bucket=bucket, Key=key)
    except client.exceptions.NoSuchKey:
        catalog = {"apps": {}}
        condition = {"IfNoneMatch": "*"}
    else:
        with obj["Body"] as source:
            catalog = json.loads(_small(source))
        _check(isinstance(catalog["apps"], dict) and obj["ETag"] and obj["ETag"] != "*")
        condition = {"IfMatch": obj["ETag"]}
    catalog["apps"][slug] = entry
    payload = json.dumps(catalog, separators=(",", ":"), allow_nan=False).encode()
    _check(len(payload) <= LIMIT)
    # On a race, fail instead of replacing a concurrent release. Jobs should be serialized.
    client.put_object(Bucket=bucket, Key=key, Body=payload, ContentType="application/json",
                      CacheControl="private, no-store", **condition)
    _check(json.loads(_live(key)) == catalog)


def publish(slug, ipa_path, build_key, bundle_id, bundle_version, expiry):
    """Use a fresh directory name as build_key. Raise PublishError on any failed verification."""
    level = logging.root.manager.disable
    stage = "configuration"
    try:
        # The SDK can log signed URLs in debug mode. This is a single-process CLI job.
        logging.disable(logging.CRITICAL)
        account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
        invite = os.environ["FAMILY_INVITE"]
        bucket = os.environ["FAMILY_R2_BUCKET"]
        _check(all(re.fullmatch(r"[a-f0-9]{32}", s) for s in (account, invite)))
        _check(re.fullmatch(r"[a-z0-9][a-z0-9-]{1,61}[a-z0-9]", bucket))
        _check(slug in SLUGS and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}", build_key)
               and ".." not in build_key)
        dt = datetime.strptime(expiry, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        _check(dt > datetime.now(timezone.utc) and dt.strftime("%Y-%m-%dT%H:%M:%SZ") == expiry)
        path = Path(ipa_path).resolve(strict=True)
        _check(path.is_file() and path.stat().st_size > 0)
        prefix = f"{invite}/{slug}/{build_key}/"
        ipa_key, manifest_key = prefix + "app.ipa", prefix + "manifest.plist"
        url = f"https://{HOST}{BASE}{ipa_key}"
        stage = "signature and manifest validation"
        manifest = _manifest(slug, path, url)
        _validate(manifest, url, bundle_id, bundle_version)
        stage = "private package upload"
        client = _client(account)
        opts = dict(Bucket=bucket, IfNoneMatch="*", CacheControl="private, no-store")
        with path.open("rb") as ipa:
            expected = hashlib.file_digest(ipa, "sha256").digest()
            ipa.seek(0)
            client.put_object(**opts, Key=ipa_key, Body=ipa, ContentType="application/octet-stream")
        client.put_object(**opts, Key=manifest_key, Body=manifest, ContentType="text/xml")
        stage = "live manifest and package verification"
        live = _live(manifest_key)
        _check(live == manifest)
        _validate(live, url, bundle_id, bundle_version)
        _check(_live(ipa_key, digest=True) == expected)
        stage = "catalog update or readback (check status before retrying)"
        _update(client, bucket, invite + "/releases.json", slug, {"build": build_key, "expires": expiry})
        return
    except Exception:
        pass  # Never propagate SDK diagnostics, object paths, signing output or URLs.
    finally:
        logging.disable(level)
    raise PublishError(f"Family release stopped during {stage}.")
