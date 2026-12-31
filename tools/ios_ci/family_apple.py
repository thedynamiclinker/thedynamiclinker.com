"""Provision the COO apps locally with an App Store Connect team key.

No certificate or profile is ever revoked. Keep the distribution RSA key stable
across runs. Never log Apple's response body, which can contain device IDs.
"""
from base64 import b64decode, urlsafe_b64encode
from contextlib import contextmanager
from datetime import datetime, timezone
from functools import cache
from hashlib import sha256
import json
from pathlib import Path
import plistlib
import runpy
import secrets
import shutil
import ssl
import subprocess
import sys
from tempfile import NamedTemporaryFile
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.serialization import pkcs12


API = "https://api.appstoreconnect.apple.com/v1/"
BUNDLES = runpy.run_path(str(Path(__file__).resolve().parents[1] / "ios-family-manifest.py"))["BUNDLE_IDS"]
EXTENSIONS = {"we-board": "keyboard", "yhwh-health": "widget", "yhwh-helth": "share"}
HEALTH = {"yhwh-health", "yhwh-helth"}
GROUPS = "com.apple.security.application-groups"
HEALTHKIT = "com.apple.developer.healthkit"
ADHOC = "IOS_APP_ADHOC"


class ProvisionError(Exception):
    """Message safe for a public build log."""


class MissingCapability(ProvisionError):
    """A verified profile predates the intended capability assignment."""


class MissingGroup(MissingCapability):
    """Only a verified profile can establish missing group membership."""


@contextmanager
def _step(label):
    """Name the operation without echoing exception text, paths or Apple data."""
    try:
        yield
    except ProvisionError:
        raise
    except Exception as exc:
        reason = {
            KeyError: "missing field", TypeError: "unexpected field type",
            AttributeError: "unexpected format", ValueError: "invalid value",
            FileNotFoundError: "program or file missing", PermissionError: "access denied",
            subprocess.TimeoutExpired: "timed out", plistlib.InvalidFileException: "invalid plist",
        }.get(type(exc), "unexpected response")
        if type(exc) is KeyError and exc.args and exc.args[0] in (
                "data", "id", "attributes", "identifier", "platform", "capabilityType",
                "profileType", "profileState", "profileContent", "Entitlements",
                "ExpirationDate", "DeveloperCertificates", "Platform", "ApplicationIdentifierPrefix"):
            reason += " " + exc.args[0]
        raise ProvisionError(f"{label} failed ({reason}).") from None


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _b64(data):
    return urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


@cache
def _apple_roots():
    # https://www.apple.com/certificateauthority/ and https://support.apple.com/en-us/126047
    pins = {
        "appleca/AppleIncRootCertificate.cer": "b0b1730ecbc7ff4505142c49f1295e6eda6bcaed7e2c68c5be91b5a11001f024",
        "certificateauthority/AppleRootCA-G2.cer": "c2b9b042dd57830e7d117dac55ac8ae19407d38e41d88f3215bc3a890444a050",
        "certificateauthority/AppleRootCA-G3.cer": "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179",
    }
    client = build_opener(_NoRedirect)
    roots = []
    for path, fingerprint in pins.items():
        try:
            with client.open("https://www.apple.com/" + path, timeout=20) as response:
                der = response.read(16384)
            if sha256(der).hexdigest() == fingerprint:
                roots.append(ssl.DER_cert_to_PEM_cert(der).encode("ascii"))
        except OSError:
            continue
    if not roots:
        raise ProvisionError("Could not load Apple PKI roots. Check HTTPS access to www.apple.com.")
    return b"".join(roots)


def _decode_profile(content):
    # Apple TN3125. Use the CMS payload only to select profiles. Xcode and
    # codesign independently validate the final binaries on the signing Mac.
    options = dict(capture_output=True, timeout=30, env={"PATH": "/usr/bin:/bin"})
    if sys.platform == "darwin":
        with NamedTemporaryFile(suffix=".mobileprovision") as profile:
            profile.write(content)
            profile.flush()
            result = subprocess.run(["/usr/bin/security", "cms", "-D", "-i", profile.name], **options)
    else:
        # Match setup.sh on Linux installations that do not use /usr/bin.
        openssl = shutil.which("openssl")
        if not openssl:
            raise ProvisionError("OpenSSL 3 is missing from PATH.")
        with NamedTemporaryFile(suffix=".pem") as roots:
            with _step("Loading pinned Apple certificate authorities"):
                roots.write(_apple_roots())
            roots.flush()
            result = subprocess.run([openssl, "cms", "-verify", "-inform", "DER",
                                     "-binary", "-purpose", "any", "-CAfile", roots.name,
                                     "-no-CApath", "-no-CAstore"], input=content, **options)
    if result.returncode:
        # Only fixed categories. OpenSSL diagnostics may include subject names.
        categories = {
            b"unable to get local issuer certificate": "incomplete Apple certificate chain",
            b"certificate has expired": "expired certificate",
            b"certificate is not yet valid": "certificate not yet valid",
            b"unknown option": "unsupported OpenSSL option",
            b"content verify error": "signature mismatch",
        }
        reason = next((label for marker, label in categories.items() if marker in result.stderr.lower()),
                      "check OpenSSL 3 or macOS security")
        raise ProvisionError(f"Could not verify Apple provisioning profile CMS ({reason}).")
    with _step("Reading the verified profile plist"):
        payload = result.stdout
        if payload.lstrip().startswith(b"<"):
            payload = payload.lstrip().rstrip(b" \t\r\n\0")
        return plistlib.loads(payload)


def _ref(kind, identifier):
    return {"type": kind, "id": identifier}


def _problem(code, kind, write):
    if code == 401:
        return "Check the App Store Connect team issuer, key ID and P8."
    if code == 403:
        return "Check team key provisioning permissions, membership and pending agreements."
    if code in (400, 409, 422):
        if not write:
            return "Apple rejected the lookup. Check the API request before changing App IDs."
        return {
            "bundleIds": "Check identifier availability on the selected Apple team.",
            "certificates": "Check distribution certificate slots and the persistent RSA key. No certificates were revoked.",
            "bundleIdCapabilities": "Check App Groups and HealthKit in Apple Developer > Identifiers.",
            "profiles": "Check the App ID capabilities, distribution certificate and registered devices.",
        }.get(kind, "Check the Apple account configuration.")
    return "Retry after checking App Store Connect availability."


class Apple:
    def __init__(self, issuer_id: str, key_id: str, p8: bytes, distribution_key: bytes):
        try:
            self._api_key = serialization.load_pem_private_key(p8, password=None)
            self._key = serialization.load_pem_private_key(distribution_key, password=None)
            if (not issuer_id or not key_id
                    or not isinstance(self._api_key, ec.EllipticCurvePrivateKey)
                    or not isinstance(self._api_key.curve, ec.SECP256R1)
                    or not isinstance(self._key, rsa.RSAPrivateKey)
                    or self._key.key_size < 2048):
                raise ValueError()
        except Exception:
            raise ProvisionError("Expected a team API P8 and a dedicated RSA-2048 PEM signing key.") from None
        self._issuer = issuer_id
        self._kid = key_id
        self._client = build_opener(_NoRedirect)
        self.devices = set()
        self.certificate = None

    def _jwt(self):
        now = int(time.time())
        header = {"alg": "ES256", "kid": self._kid, "typ": "JWT"}
        payload = {"iss": self._issuer, "aud": "appstoreconnect-v1", "iat": now - 5, "exp": now + 300}
        message = ".".join(_b64(json.dumps(part, separators=(",", ":")).encode())
                           for part in (header, payload))
        signature = self._api_key.sign(message.encode("ascii"), ec.ECDSA(hashes.SHA256()))
        r, s = decode_dss_signature(signature)
        return message + "." + _b64(r.to_bytes(32, "big") + s.to_bytes(32, "big"))

    def _request(self, url, body=None):
        if not url.startswith(API):
            raise ProvisionError("Refused a non-Apple pagination link.")
        parts = url[len(API):].partition("?")[0].split("/")
        kind = parts[0]
        if kind not in {"certificates", "devices", "bundleIds", "bundleIdCapabilities", "profiles"}:
            raise ProvisionError("Unexpected Apple resource.")
        if kind == "bundleIds" and len(parts) == 3 and parts[2] in {"bundleIdCapabilities", "profiles"}:
            kind = parts[2]
        operation = ("create " if body else "read ") + kind
        for attempt in range(3):
            req = Request(url, data=json.dumps(body).encode() if body else None,
                          headers={"Authorization": "Bearer " + self._jwt(),
                                   "Content-Type": "application/json", "Accept": "application/json"})
            try:
                with self._client.open(req, timeout=45) as response:
                    return json.load(response)
            except HTTPError as error:
                code = error.code
                error.close()
                if body or attempt == 2 or code not in (429, 500, 502, 503, 504):
                    raise ProvisionError(f"Apple {operation} (HTTP {code}). {_problem(code, kind, bool(body))}") from None
            except (ValueError, OSError):
                if body or attempt == 2:
                    raise ProvisionError(f"Apple {operation} request was interrupted. Retry the run.") from None
            # Only repeat reads. Reconcile an uncertain POST on a subsequent run.
            time.sleep(2 ** (attempt + 1))

    def _list(self, path, **params):
        # The live capabilities relationship rejects limit (FB25354273).
        # Follow Apple's next links for relationships using their default size.
        query = urlencode(params if "/" in path else {"limit": 200, **params})
        url = API + path + ("?" + query if query else "")
        while url:
            page = self._request(url)
            if not isinstance(page.get("data"), list):
                raise ProvisionError("Apple returned an incomplete list. No new resource requested for this lookup.")
            yield from page["data"]
            url = (page.get("links") or {}).get("next")

    def _create(self, kind, attributes, relationships=None):
        data = {"type": kind, "attributes": attributes}
        if relationships:
            data["relationships"] = {k: {"data": v} for k, v in relationships.items()}
        return self._request(API + kind, {"data": data})["data"]

    def prepare(self, udids: set[str] | None = None):
        """Use enabled iPhones/iPads, optionally restricted to an explicit set."""
        self.certificate = None
        self.devices = set()
        try:
            enabled = {}
            for device in self._list("devices", **{"filter[platform]": "IOS", "filter[status]": "ENABLED"}):
                attrs = device["attributes"]
                if (attrs["status"] == "ENABLED" and attrs["platform"] == "IOS"
                        and attrs["deviceClass"] in ("IPHONE", "IPAD") and attrs.get("udid")):
                    enabled[attrs["udid"]] = device["id"]
            if udids is not None:
                if set(map(str.upper, udids)) - set(map(str.upper, enabled)):
                    raise ProvisionError("Some selected iPhones or iPads are missing or disabled in Apple Developer.")
                allowed = set(map(str.upper, udids))
                enabled = {k: v for k, v in enabled.items() if k.upper() in allowed}
            if not enabled:
                raise ProvisionError("Register the intended iPhones or iPads in Apple Developer > Devices.")
            self.devices = set(enabled)
            self._device_ids = sorted(enabled.values())
            self._identity()
        except ProvisionError:
            raise
        except Exception:
            raise ProvisionError("Could not validate Apple's device or distribution certificate response.") from None

    def _identity(self):
        public_key = self._key.public_key().public_numbers()
        now = datetime.now(timezone.utc)

        def matching(record):
            attrs = record["attributes"]
            if attrs["certificateType"] != "DISTRIBUTION" or attrs.get("activated") is False:
                return None
            if not attrs.get("certificateContent"):
                attrs = self._request(API + "certificates/" + record["id"])["data"]["attributes"]
            cert = x509.load_der_x509_certificate(b64decode(attrs["certificateContent"]))
            if (cert.public_key().public_numbers() == public_key
                    and cert.not_valid_before_utc <= now < cert.not_valid_after_utc):
                return cert
            return None

        candidates = [(cert.not_valid_after_utc, record["id"], cert)
                      for record in self._list("certificates", **{"filter[certificateType]": "DISTRIBUTION"})
                      if (cert := matching(record))]
        if candidates:
            _, self._cert_id, self._cert = max(candidates)
        else:
            subject = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "LD COO Family Distribution")])
            csr = x509.CertificateSigningRequestBuilder().subject_name(subject).sign(self._key, hashes.SHA256())
            record = self._create("certificates", {
                "certificateType": "DISTRIBUTION",
                "csrContent": csr.public_bytes(serialization.Encoding.PEM).decode("ascii")})
            self._cert = matching(record)
            if self._cert is None:
                raise ProvisionError("The new certificate does not match the requested signing key or validity period.")
            self._cert_id = record["id"]
        self.certificate = self._cert.public_bytes(serialization.Encoding.DER)

    def p12(self, password: str) -> bytes:
        if not self.certificate:
            raise ProvisionError("Prepare a distribution identity before signing.")
        return pkcs12.serialize_key_and_certificates(
            b"LD COO Family Distribution", self._key, self._cert, None,
            serialization.BestAvailableEncryption(password.encode()))

    def _bundle(self, identifier):
        records = [record for record in self._list("bundleIds", **{"filter[identifier]": identifier})
                   if record["attributes"]["identifier"] == identifier and
                   record["attributes"]["platform"] in ("IOS", "UNIVERSAL")]
        if len(records) > 1:
            raise ProvisionError("Ambiguous Apple App ID. Check the team in Apple Developer.")
        if records:
            return records[0]["id"]
        return self._create("bundleIds", {
            "identifier": identifier, "platform": "IOS",
            "name": "LD COO " + identifier.replace(".", " ").replace("-", " ")})["id"]

    def _enable(self, resource_id, needed):
        if not needed:
            return
        existing = {record["attributes"]["capabilityType"] for record in
                    self._list(f"bundleIds/{resource_id}/bundleIdCapabilities")}
        for capability in sorted(needed - existing):
            self._create("bundleIdCapabilities", {"capabilityType": capability},
                         {"bundleId": _ref("bundleIds", resource_id)})

    def _profile(self, identifier, resource_id, group, health, *, refresh=False):
        def check(record):
            with _step("Downloading the provisioning profile"):
                attrs = record.get("attributes") or {}
                if (attrs.get("profileType") and attrs["profileType"] != ADHOC) or attrs.get("profileState") == "INVALID":
                    return None
                # A relationship entry or POST can be a sparse resource. Read
                # the same profile by ID before deciding whether it is usable.
                if not all(attrs.get(k) for k in ("profileType", "profileState", "profileContent")):
                    attrs = self._request(API + "profiles/" + record["id"])["data"]["attributes"]
                if not attrs["profileType"] or not attrs["profileState"]:
                    raise ProvisionError("Apple omitted the profile type or state. Retry the lookup.")
                if attrs["profileType"] != ADHOC or attrs["profileState"] != "ACTIVE":
                    return None
            with _step("Decoding the Apple profile download"):
                encoded = "".join(attrs["profileContent"].split())
                if not encoded:
                    raise ProvisionError("Apple returned an empty profile download.")
                content = b64decode(encoded + "=" * (-len(encoded) % 4), validate=True)
            with _step("Verifying the Apple profile signature"):
                profile = _decode_profile(content)
            with _step("Checking the verified profile fields"):
                return validate(profile, content)

        def validate(profile, content):
            ent = profile["Entitlements"]
            expiry = profile["ExpirationDate"].replace(tzinfo=timezone.utc)
            if (expiry <= datetime.now(timezone.utc) or self.certificate not in profile["DeveloperCertificates"]
                    or profile.get("ProvisionsAllDevices") or ent.get("get-task-allow")
                    or "iOS" not in profile["Platform"]
                    or set(map(str.upper, profile.get("ProvisionedDevices", []))) != set(map(str.upper, self.devices))
                    or ent.get("application-identifier") not in {
                        f"{prefix}.{identifier}" for prefix in profile["ApplicationIdentifierPrefix"]}):
                return None
            if group and group not in (ent.get(GROUPS) or []):
                raise MissingGroup(f"The verified profile for {identifier} lacks {group}.")
            if health and ent.get(HEALTHKIT) is not True:
                raise MissingCapability(f"Enable HealthKit for {identifier} in Apple Developer.")
            return content

        # Discard profiles with a stale device list or identity. Apple invalidates
        # existing profiles when an App ID's capability assignments are changed.
        missing = failure = None
        with _step("Listing profiles for the App ID"):
            records = list(self._list(f"bundleIds/{resource_id}/profiles"))
        for record in records:
            try:
                content = check(record)
            except MissingCapability as error:
                missing = error
                continue
            except ProvisionError as error:
                failure = error
                continue
            if content:
                return content
        # An unreadable profile is never evidence that a new one is needed.
        # After a confirmed portal edit an old profile can still appear active.
        if failure:
            raise failure
        if missing and not refresh:
            raise missing
        with _step("Creating the ad hoc profile"):
            item = self._create("profiles", {
                "profileType": ADHOC, "name": f"LD COO {identifier} {secrets.token_hex(5)}"}, {
                "bundleId": _ref("bundleIds", resource_id),
                "certificates": [_ref("certificates", self._cert_id)],
                "devices": [_ref("devices", did) for did in self._device_ids]})
        content = check(item)
        if not content:
            raise ProvisionError("Apple did not return an active ad hoc profile covering the selected devices and identity.")
        return content

    def profiles(self, slug: str, bundle_id: str, *, refresh=False) -> dict[str, bytes]:
        """Register both targets first so configuration can be completed in one visit."""
        if not self.certificate:
            raise ProvisionError("Prepare the Apple team first.")
        if slug == "yhwh-journal" or slug not in BUNDLES or BUNDLES[slug] != bundle_id:
            raise ProvisionError("Only approved LD family bundle IDs can be provisioned.")
        targets = [bundle_id]
        group = None
        if slug in EXTENSIONS:
            group = "group." + bundle_id
            targets.append(bundle_id + "." + EXTENSIONS[slug])
        with _step("Looking up or registering App IDs"):
            ids = {name: self._bundle(name) for name in targets}
        with _step("Checking App ID capabilities"):
            for name, resource_id in ids.items():
                needed = {"APP_GROUPS"} if group else set()
                if slug in HEALTH and name == bundle_id:
                    needed.add("HEALTHKIT")
                self._enable(resource_id, needed)
        with _step("Preparing profiles"):
            return {name: self._profile(name, rid, group, slug in HEALTH and name == bundle_id,
                                        refresh=refresh and slug in EXTENSIONS)
                    for name, rid in ids.items()}
