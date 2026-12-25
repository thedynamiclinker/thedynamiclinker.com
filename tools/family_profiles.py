"""Prepare ad hoc profiles on the existing Apple team. No destructive operations."""
import base64
from datetime import datetime, timezone
import logging
import os
import plistlib
import re
import subprocess
import tempfile
import time
import uuid

import jwt
import requests
from cryptography import x509
from cryptography.x509.oid import NameOID

API = "https://api.appstoreconnect.apple.com/v1/"
GROUPS = {
    "org.ld0.yhwh-health": "group.org.ld0.yhwh-health",
    "org.ld0.yhwh-health.widget": "group.org.ld0.yhwh-health",
    "org.weboard.ime": "group.org.weboard.ime",
    "org.weboard.ime.keyboard": "group.org.weboard.ime",
}


class ProfileError(RuntimeError):
    """An error safe to show in a job log."""


def _require(value, message):
    if not value:
        raise ProfileError(message)


def _decode(value):
    return base64.b64decode("".join(value.split()), validate=True)


def _request(session, url, payload=None):
    # Only follow pagination links on the original endpoint. Never follow redirects.
    _require(url.startswith(API), "Unexpected Apple API URL.")
    now = int(time.time())
    token = jwt.encode(
        {"iss": os.environ["ASC_ISSUER_ID"], "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1"},
        _decode(os.environ["ASC_KEY_P8_BASE64"]), algorithm="ES256",
        headers={"kid": os.environ["ASC_KEY_ID"], "typ": "JWT"},
    )
    method = "GET" if payload is None else "POST"
    with session.request(method, url, headers={"Authorization": "Bearer " + token},
                         json=payload, timeout=(10, 60), allow_redirects=False) as response:
        _require(response.status_code == (200 if method == "GET" else 201),
                 f"Apple API {method} failed (HTTP {response.status_code}).")
        return response.json()


def _list(session, resource, filters=""):
    endpoint = API + resource + "?"
    url = endpoint + "limit=200" + filters
    seen = set()
    while url:
        _require(url.startswith(endpoint) and url not in seen, "Invalid Apple pagination.")
        seen.add(url)
        page = _request(session, url)
        yield from page["data"]
        url = page["links"].get("next")


def _content(session, record, field):
    content = record["attributes"].get(field)
    if content is None:
        url = API + record["type"] + "/" + record["id"]
        content = _request(session, url)["data"]["attributes"][field]
    return _decode(content)


def _certificate(session, der, team):
    cert = x509.load_der_x509_certificate(der)
    units = cert.subject.get_attributes_for_oid(NameOID.ORGANIZATIONAL_UNIT_NAME)
    _require(len(units) == 1 and units[0].value == team, "Signing certificate team mismatch.")
    _require(cert.not_valid_before_utc <= datetime.now(timezone.utc) < cert.not_valid_after_utc,
             "Signing certificate outside validity period.")
    for item in _list(session, "certificates"):
        attrs = item["attributes"]
        if (attrs["certificateType"] in {"DISTRIBUTION", "IOS_DISTRIBUTION"}
                and attrs.get("activated") is not False
                and _content(session, item, "certificateContent") == der):
            return item["id"]
    raise ProfileError("Distribution certificate missing from the Apple API team.")


def _phones(session):
    expected = os.environ.get("FAMILY_PHONE_COUNT", "").strip()
    phones = [(d["id"], d["attributes"]["udid"]) for d in _list(session, "devices")
              if d["attributes"]["deviceClass"] == "IPHONE" and d["attributes"]["status"] == "ENABLED"]
    _require(1 <= len(phones) <= 100 and (not expected or str(len(phones)) == expected)
             and len(phones) == len(dict(phones))
             and all(key and udid for key, udid in phones)
             and len({udid for _, udid in phones}) == len(phones),
             "Review enabled iPhones in Apple Devices and FAMILY_PHONE_COUNT.")
    return dict(phones)


def _read_profile(blob):
    # Give macOS a seekable input. Use a private temporary file, never an artifact.
    with tempfile.NamedTemporaryFile(suffix=".mobileprovision") as source:
        source.write(blob)
        source.flush()
        result = subprocess.run(["/usr/bin/security", "cms", "-D", "-i", source.name],
                                capture_output=True, timeout=30, check=True,
                                env={"PATH": "/usr/bin:/bin", "HOME": os.environ.get("HOME", "")})
    return plistlib.loads(result.stdout)


def _matching_id(blob, targets, team, der, udids):
    p = _read_profile(blob)
    ent = p["Entitlements"]
    prefix, _, bid = ent["application-identifier"].partition(".")
    if (bid in targets and prefix in p["ApplicationIdentifierPrefix"]
            and p["TeamIdentifier"] == [team] and ent.get("com.apple.developer.team-identifier") == team
            and "iOS" in p["Platform"] and not p.get("ProvisionsAllDevices")
            and ent.get("get-task-allow") is False and p["DeveloperCertificates"] == [der]
            and set(p.get("ProvisionedDevices", [])) == udids
            and p["ExpirationDate"].replace(tzinfo=timezone.utc) > datetime.now(timezone.utc)
            and (bid not in GROUPS or GROUPS[bid] in ent.get("com.apple.security.application-groups", []))
            and (bid != "org.ld0.yhwh-health" or ent.get("com.apple.developer.healthkit") is True)):
        return bid
    return None


def _create(session, resource, attrs, relationships=None):
    data = {"type": resource, "attributes": attrs}
    if relationships:
        data["relationships"] = relationships
    return _request(session, API + resource, {"data": data})["data"]


def _prepare(session, bids, der, team, create):
    _require(bids and len(set(bids)) == len(bids)
             and all(re.fullmatch(r"[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+", b) for b in bids),
             "Invalid or duplicate bundle identifiers.")
    cert_id = _certificate(session, der, team)
    phones = _phones(session)
    udids = set(phones.values())
    ids = {b["attributes"]["identifier"]: b["id"] for b in _list(session, "bundleIds")
           if b["attributes"]["platform"] in ("IOS", "UNIVERSAL")
           and b["attributes"]["identifier"] in bids}
    if create:
        _require(not ((set(bids) & GROUPS.keys()) - ids.keys()),
                 "Register the exact Health or We Board IDs and capabilities in Apple Developer first.")
    found = {}
    for item in _list(session, "profiles", "&filter[profileType]=IOS_APP_ADHOC&filter[profileState]=ACTIVE"):
        a = item["attributes"]
        if a["profileType"] == "IOS_APP_ADHOC" and a["profileState"] == "ACTIVE":
            blob = _content(session, item, "profileContent")
            bid = _matching_id(blob, ids, team, der, udids)
            if bid and (bid not in found or a["expirationDate"] > found[bid][0]):
                found[bid] = (a["expirationDate"], blob)
    profiles = {bid: value[1] for bid, value in found.items()}
    if create:
        for bid in bids:
            if bid in profiles:
                continue
            name = "Family " + re.sub(r"[.-]", " ", bid)
            if bid not in ids:
                app = _create(session, "bundleIds", {"identifier": bid, "name": name, "platform": "IOS"})
                _require(app["attributes"]["identifier"] == bid, "Unexpected Apple App ID.")
                ids[bid] = app["id"]
            item = _create(session, "profiles",
                           {"profileType": "IOS_APP_ADHOC", "name": name + " " + uuid.uuid4().hex[:12]}, {
                               "bundleId": {"data": {"type": "bundleIds", "id": ids[bid]}},
                               "certificates": {"data": [{"type": "certificates", "id": cert_id}]},
                               "devices": {"data": [{"type": "devices", "id": key} for key in phones]},
                           })
            blob = _content(session, item, "profileContent")
            _require(item["attributes"]["profileState"] == "ACTIVE"
                     and item["attributes"]["profileType"] == "IOS_APP_ADHOC"
                     and _matching_id(blob, {bid}, team, der, udids) == bid,
                     "New profile mismatch. Check App ID capabilities and device status in Apple Developer.")
            profiles[bid] = blob
    return profiles, udids


def prepare(bundle_ids, certificate_der, team_id, *, create=False):
    """Return (matching profile bytes keyed by bundle ID, enabled iPhone UDIDs).

    Without create=True, missing profiles are omitted and no records are changed.
    Never print the returned data. Use a team API key with provisioning access.
    """
    level = logging.root.manager.disable
    try:
        logging.disable(logging.CRITICAL)
        _require(type(create) is bool, "Use a boolean create flag.")
        with requests.Session() as session:
            session.trust_env = False
            return _prepare(session, bundle_ids, certificate_der, team_id, create)
    except ProfileError:
        raise
    except Exception:
        pass  # Never expose responses, credentials, device records or subprocess output.
    finally:
        logging.disable(level)
    raise ProfileError("Apple provisioning failed. Check API key, connectivity, certificate and profile data.")
