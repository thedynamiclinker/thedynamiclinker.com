"""Public metadata from the verify job must pass the same archive checks as the API."""
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import sources


class ReleaseMetadataTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.out = self.root / "optimal.ipa"
        self.metadata = self.root / "optimal.json"
        self.data = b"fixture"
        self.url = "https://github.com/new-human-shell/optimal/releases/download/ios-build/optimal-unsigned.ipa"
        self.asset = dict(name="optimal-unsigned.ipa", browser_download_url=self.url,
                          uploader={"login": "github-actions[bot]"}, state="uploaded",
                          size=len(self.data), digest="sha256:" + hashlib.sha256(self.data).hexdigest())
        self.release = dict(tag_name="ios-build", draft=False, assets=[self.asset])
        self.enterContext(patch.dict(os.environ, COO_RELEASE_METADATA=str(self.root)))
        self.open = self.enterContext(patch.object(sources.urllib.request, "urlopen"))

    def test_metadata_avoids_anonymous_api(self):
        self.metadata.write_text(json.dumps(self.release))
        self.open.return_value = BytesIO(self.data)
        sources.fetch("optimal", self.out)
        self.open.assert_called_once_with(self.url, timeout=120)
        self.assertEqual(self.out.read_bytes(), self.data)

    def test_missing_metadata_uses_public_api(self):
        self.open.side_effect = [BytesIO(json.dumps(self.release).encode()), BytesIO(self.data)]
        sources.fetch("optimal", self.out)
        self.assertEqual(self.open.call_count, 2)
        self.assertEqual(self.out.read_bytes(), self.data)

    def test_untrusted_metadata_and_changed_bytes_are_rejected(self):
        for update in ({"uploader": {"login": "other"}}, {"browser_download_url": "wrong"},
                       {"digest": "sha256:incorrect"}):
            with self.subTest(update=update):
                self.release["assets"] = [dict(self.asset, **update)]
                self.metadata.write_text(json.dumps(self.release))
                self.open.return_value = BytesIO(self.data)
                with self.assertRaises(ValueError):
                    sources.fetch("optimal", self.out)
                self.assertFalse(self.out.exists())
