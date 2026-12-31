import unittest
from unittest.mock import patch

import provision as p


class Hosted(unittest.TestCase):
    def test_cloudflare_is_only_called_with_its_own_audience(self):
        endpoint = p.UPLOAD + "apple"
        with patch.object(p, "request", side_effect=[b"first", b"second"]) as request, \
                patch.object(p, "authorize", return_value={"Authorization": "fixture"}) as auth, \
                patch.object(p, "monotonic", side_effect=[10, 100, 240]):
            provider = p.CloudflareToken()
            self.assertEqual([provider() for _ in range(3)], ["first", "first", "second"])
            self.assertEqual(auth.call_count, 2)
            auth.assert_called_with(endpoint)
            request.assert_called_with(endpoint, "PUT", b"", {"Authorization": "fixture"}, limit=4096)

    def test_no_apple_key_does_not_attempt_to_create_new_identity(self):
        with patch.object(p, "request", return_value=b""), patch.object(p, "authorize"), \
                patch.object(p, "Apple") as apple:
            with self.assertRaisesRegex(p.ProvisionError, "Cloudflare.*todo/#apple"):
                p.connect(b"unused", "unused")
            apple.assert_not_called()
