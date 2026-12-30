"""Use narrowly scoped GitHub OIDC grants for private COO package uploads."""
import json
import os
import re
import sys
import time
from hashlib import sha256
from urllib.parse import quote
import urllib.request
from urllib.error import HTTPError


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request(url, method="GET", data=None, headers=None, limit=110 * 1024**2):
    req = urllib.request.Request(url, method=method, data=data, headers={"User-Agent": "LD-COO-iOS/1.0", **(headers or {})})
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=120) as reply:
        result = reply.read(limit + 1)
        if len(result) > limit:
            raise ValueError("Oversized response")
        return result


LIVE = "https://ld0.org/yhwh/ios/family/"
UPLOAD = "https://thedynamiclinker.com/api/coo-publish/"


def authorize(audience):
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
    url += ("&" if "?" in url else "?") + "audience=" + quote(audience, safe="")
    headers = {"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]}
    token = json.loads(request(url, headers=headers))["value"]
    return {"Authorization": "Bearer " + token}


class R2:
    def read(self, key):
        try:
            return request(LIVE + key)
        except HTTPError as exc:
            if exc.code == 404:
                return None
            raise

    def write(self, key, data, previous=None):
        endpoint = UPLOAD + "item"
        old = "new" if previous is None else sha256(previous).hexdigest()
        digest = sha256(data).hexdigest()
        aud = ":".join([endpoint, sha256(key.encode()).hexdigest(), digest, old])
        headers = {**authorize(aud), "Content-Type": "application/octet-stream",
                   "X-Object-Key": key, "X-Content-Sha256": digest, "X-Previous-Sha256": old}
        request(endpoint, method="PUT", data=data, headers=headers)


def probe():
    endpoint = UPLOAD + "probe"
    for attempt in range(6):
        try:
            headers = authorize(endpoint)
            print("Obtained the GitHub test identity.")
            request(endpoint, method="PUT", data=b"", headers=headers)
            break
        except HTTPError as err:
            if err.code in (403, 500):
                print("Denied at", "publisher" if err.url == endpoint else "identity service",
                      "reason", err.headers.get("X-COO-Check", "outside the Worker"))
            if attempt >= 5 or err.code not in (404, 405, 502, 503):
                raise
            time.sleep(4)
    sample = sha256(headers["Authorization"][7:].encode()).hexdigest()[:32] + "/releases.json"
    print("Checking test catalog through the live alias.")
    try:
        if request(LIVE + sample) != b'{"apps":{}}':
            raise ValueError("Probe readback mismatch")
    finally:
        request(endpoint, method="PUT", data=b"", headers={**headers, "X-Probe": "finish"})
    if R2().read(sample) is not None:
        raise ValueError("Probe cleanup not reflected on ld0.org")
    try:
        request(endpoint, method="PUT", data=b"")
    except HTTPError as err:
        if err.code == 401:
            return
        raise
    raise RuntimeError("Unauthenticated request accepted")


if __name__ == "__main__":
    try:
        probe()
        print("Verified GitHub OIDC, temporary R2 write, live ld0.org read, cleanup and unauthenticated denial.")
    except HTTPError as error:
        sys.exit(f"Private delivery check failed (HTTP {error.code}).")
    except Exception as error:
        sys.exit(f"Private delivery check failed ({type(error).__name__}).")
