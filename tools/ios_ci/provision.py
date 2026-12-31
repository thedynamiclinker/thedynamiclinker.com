"""Refresh family profiles on a hosted Mac with the existing distribution identity."""
from time import monotonic

from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509 import NameOID

from family_apple import Apple, ProvisionError
from storage import UPLOAD, authorize, request


class CloudflareToken:
    """Exchange GitHub's workflow identity without putting the Apple P8 on a runner."""
    def __init__(self):
        self.until = 0
        self.value = None

    def __call__(self):
        now = monotonic()
        if now >= self.until:
            endpoint = UPLOAD + "apple"
            raw = request(endpoint, "PUT", b"", authorize(endpoint), limit=4096)
            self.value = raw.decode("ascii") or None
            self.until = now + 220
        if not self.value:
            raise ProvisionError("Add the team key to ld-coo-publisher in Cloudflare. See https://ld0.org/yhwh/ios/todo/#setup")
        return self.value


def connect(p12, password):
    token = CloudflareToken()
    token()
    key, certificate, _ = pkcs12.load_key_and_certificates(p12, password.encode())
    team, = certificate.subject.get_attributes_for_oid(NameOID.ORGANIZATIONAL_UNIT_NAME)
    client = Apple(token, key, team.value)
    client.prepare()
    return client
