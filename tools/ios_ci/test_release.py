import base64
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
import gzip
import io
import json
import os
import plistlib
from pathlib import Path
import tempfile
import unittest
import zipfile
from unittest.mock import patch

import release as r
import sources
from test_sign import archive_for, device_app


class Store:
    def __init__(self):
        self.data = {}

    def read(self, key):
        return self.data.get(key)

    def write(self, key, data, previous=None):
        if previous != self.read(key):
            raise ValueError("concurrent update")
        self.data[key] = data

    def fetch(self, url, headers=None):
        if not url.startswith(r.LIVE):
            raise ValueError("wrong host")
        result = self.data[url.removeprefix(r.LIVE)]
        return result[:32] if headers else result


def manifest(slug, ipa, url, work):
    return {"items": [{"metadata": {"bundle-identifier": r.BUNDLES[slug]},
                       "assets": [{"kind": "software-package", "url": url}]}]}


def encode(value):
    return base64.b64encode(value).decode()


class DeviceCoverage(unittest.TestCase):
    def test_only_the_signed_main_profile_selects_the_family(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, "w") as z:
            z.writestr("Payload/F.app/embedded.mobileprovision", b"main")
            z.writestr("Payload/F.app/PlugIns/E.appex/embedded.mobileprovision", b"ext")
        with patch.object(r, "_decode_profile", return_value={"ProvisionedDevices": ["fixture"]}) as read:
            self.assertEqual(r.covered_devices(data.getvalue()), {"FIXTURE"})
            read.assert_called_once_with(b"main")
        with patch.object(r, "_decode_profile", return_value={"ProvisionedDevices": []}):
            with self.assertRaises(ValueError):
                r.covered_devices(data.getvalue())

    def test_flags_only_incomplete_downloads_and_never_logs_a_device_id(self):
        publisher = r.Publisher(Store(), "b"*32, "1-r1")
        output = io.StringIO()
        with redirect_stdout(output):
            publisher.coverage = dict(working=frozenset(["phone-A","phone-B"]), missing=frozenset(["phone-A"]))
            self.assertEqual(publisher.check_coverage(), ["missing"])
            publisher.coverage["missing"] = publisher.coverage["working"]
            self.assertFalse(publisher.check_coverage())
        self.assertNotIn("phone-", output.getvalue())


class Delivery(unittest.TestCase):
    def setUp(self):
        self.store = Store()
        self.invite = "b" * 32
        self.obj = r.Publisher(self.store, self.invite, "1-r1")
        self.expiry = (datetime.now(timezone.utc) + timedelta(days=45)).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.file = Path(self.tmp.name) / "test.ipa"
        self.file.write_bytes(b"fixture" * 80)
        self.fetch = patch.object(r, "request", side_effect=self.store.fetch).start()
        self.addCleanup(patch.stopall)
        patch.object(r, "covered_devices", return_value=frozenset(["example"])).start()
        patch.dict(r.MANIFEST, {"make_manifest": manifest}).start()

    def stage(self, slug="ancestral"):
        self.obj.stage(slug, self.file, self.expiry, "source", "profiles", self.tmp.name)

    def test_all_apps_and_extension_profile_decoding(self):
        for slug in r.APPS:
            ids = r.bundle_ids(slug)
            packed = encode(gzip.compress(json.dumps({i: encode(b"example") for i in ids}).encode()))
            self.assertEqual(r.profiles_for(slug, packed), dict.fromkeys(ids, b"example"))
            self.stage(slug)
        self.assertNotIn(self.obj.key, self.store.data)
        self.obj.commit()
        catalog = json.loads(self.store.read(self.obj.key))
        self.assertEqual(set(catalog["apps"]), set(r.APPS))
        self.assertIn("wobot", catalog["apps"])
        self.assertNotIn("yhwh-journal", catalog["apps"])
        self.assertNotIn(self.invite, str(catalog))
        self.assertTrue(r.current(catalog["apps"]["ancestral"], "source", "profiles"))
        self.assertFalse(r.current(catalog["apps"]["ancestral"], "changed", "profiles"))
        self.assertFalse(r.current(catalog["apps"]["ancestral"], "source", "new"))
        self.assertFalse(r.current(None, "", ""))

    def test_failed_byte_check_does_not_publish(self):
        for suffix in ("/app.ipa", "/manifest.plist"):
            self.fetch.side_effect = lambda url, **kw: b"wrong" if url.endswith(suffix) else self.store.fetch(url, **kw)
            with self.assertRaises(ValueError):
                self.stage()
            self.assertEqual(self.obj.catalog, {"apps": {}})
            self.store.data.clear()

    def test_recheck_compares_the_live_package_and_range_to_the_original(self):
        self.stage()
        entry = self.obj.catalog["apps"]["ancestral"]
        self.obj.recheck("ancestral", entry)
        with self.assertRaises(ValueError):
            self.obj.recheck("ancestral", dict(entry, sha256="0" * 64))
        self.fetch.side_effect = lambda url, **kw: b"bad" if kw.get("headers") else self.store.fetch(url)
        with self.assertRaises(ValueError):
            self.obj.recheck("ancestral", entry)

    def test_mac_only_accepts_preflight_inputs_and_never_refetches(self):
        with archive_for("optimal") as (folder, archive, _), patch.object(sources, "catalog"), \
                patch.object(sources, "fetch", side_effect=AssertionError("repeat download")):
            path = folder / "optimal.ipa"
            archive.rename(path)
            expected = {"optimal": r.digest(path.read_bytes())}
            self.assertEqual(sources.receive(folder, json.dumps(expected)), expected)
            for data in [{}, {"yhwh-journal": "x"}, {"optimal": "wrong"}, {"optimal": "x", "unknown": "x"}]:
                with self.assertRaises(ValueError):
                    sources.receive(folder, json.dumps(data))
            path.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                sources.receive(folder, json.dumps(expected))
            path.unlink()
            with self.assertRaises(ValueError):
                sources.receive(folder, json.dumps(expected))

    def test_remote_and_local_archives_including_extensions(self):
        root = Path(self.tmp.name) / "unsigned-inputs"
        root.mkdir()
        expected = {}
        for slug in r.APPS:
            with archive_for(slug) as (_, archive, _):
                data = archive.read_bytes()
                (root / (slug + ".ipa")).write_bytes(data)
                expected[slug] = r.digest(data)
        with patch.object(sources, "catalog"), patch.object(sources, "fetch") as fetch:
            self.assertEqual(sources.receive(root, json.dumps(expected)), expected)
            fetch.assert_not_called()
            (root / "other.ipa").touch()
            with self.assertRaises(ValueError):
                sources.receive(root, json.dumps(expected))

    def test_legacy_startup_cannot_ship_from_new_sdk(self):
        with archive_for("optimal") as (_, fixture, _), zipfile.ZipFile(fixture) as src:
            for sdk, valid in [("iphoneos26.5", True), ("iphoneos27.1", False)]:
                with zipfile.ZipFile(self.file, "w") as z:
                    for name in src.namelist():
                        data = src.read(name)
                        if name.endswith("Info.plist"):
                            data = plistlib.dumps(dict(plistlib.loads(data), DTSDKName=sdk))
                        z.writestr(name, data)
                if valid:
                    self.assertEqual(sources.inspect("optimal", self.file), 0)
                else:
                    with self.assertRaisesRegex(ValueError, "window scene"):
                        sources.inspect("optimal", self.file)

    def test_swiftui_owns_its_window_group(self):
        with archive_for("we-board") as (_, fixture, _), zipfile.ZipFile(fixture) as src:
            with zipfile.ZipFile(self.file, "w") as z:
                for name in src.namelist():
                    data = src.read(name)
                    if name.endswith("Info.plist"):
                        data = plistlib.dumps(dict(plistlib.loads(data), DTSDKName="iphoneos27.1"))
                    z.writestr(name, data)
            self.assertEqual(sources.inspect("we-board", self.file), 1)

    def test_mismatched_extension_version_is_rejected_before_signing(self):
        main, ext = r.bundle_ids("we-board")
        with zipfile.ZipFile(self.file, "w") as z:
            device_app(z, main)
            device_app(z, ext, "Payload/Example.app/PlugIns/Child.appex", version="18")
        with self.assertRaisesRegex(ValueError, "versions differ"):
            sources.inspect("we-board", self.file)

    def test_signing_and_full_catalog_coverage_are_distinct(self):
        output = Path(self.tmp.name) / "out"
        ready = [s for s in r.APPS if len(r.bundle_ids(s)) == 1]
        self.assertEqual(len(ready), 10)
        env = dict(COO_FAMILY_P12=encode(b"test"), COO_FAMILY_PASSWORD="fixture", COO_FAMILY_INVITE=self.invite,
                   GITHUB_RUN_ID="123", GITHUB_RUN_ATTEMPT="1", RUNNER_TEMP=self.tmp.name,
                   COO_INPUT_DIGESTS="{}", GITHUB_OUTPUT=str(output), COO_READY_APPS=",".join(ready))
        for s in ready:
            payload = json.dumps({r.BUNDLES[s]: encode(b"fixture")}).encode()
            env["COO_PROFILE_" + s.upper().replace("-", "_")] = encode(gzip.compress(payload))

        def sign(slug, source, target, *args):
            self.assertEqual(source.parent, Path(self.tmp.name) / "unsigned-inputs")
            target.write_bytes(self.file.read_bytes())
            return self.expiry

        with patch.object(r, "connect", side_effect=r.ProvisionError("absent")) as connect, \
                patch.object(r, "R2", return_value=self.store), patch.object(r, "sign", side_effect=sign), \
                patch.object(r, "receive", return_value=dict.fromkeys(r.APPS, "source")), \
                redirect_stdout(io.StringIO()):
            with patch.dict(os.environ, env, clear=True):
                self.assertTrue(r.run(Path(self.tmp.name)))
            self.assertEqual(output.read_text(), "current=10\n")
            current = json.loads(self.store.data[self.obj.key])
            del current["apps"]["optimal"]
            self.store.data[self.obj.key] = json.dumps(current).encode()
            env["COO_PROFILE_OPTIMAL"] = ""
            with patch.dict(os.environ, env, clear=True):
                self.assertFalse(r.run(Path(self.tmp.name)))
            self.assertEqual(output.read_text(), "current=10\ncurrent=9\n")

            connect.side_effect = None
            cloud = connect.return_value
            cloud.p12.return_value = b"renewed"
            cloud.profiles.side_effect = lambda slug, bundle, **kw: dict.fromkeys(r.bundle_ids(slug), b"fresh")
            env.update(GITHUB_RUN_ID="124", COO_REFRESH_ASSIGNMENTS="true")
            with patch.dict(os.environ, env, clear=True):
                self.assertTrue(r.run(Path(self.tmp.name)))
            self.assertEqual(output.read_text().splitlines()[-1], "current=13")
            self.assertEqual(cloud.profiles.call_count, 13)
            self.assertTrue(all(c.kwargs["refresh"] for c in cloud.profiles.call_args_list))
            # Losing Apple access must never roll back to the old list of devices.
            connect.side_effect = r.ProvisionError("temporary")
            with patch.dict(os.environ, env, clear=True):
                self.assertTrue(r.run(Path(self.tmp.name)))
            self.assertEqual(output.read_text().splitlines()[-1], "current=13")
            with patch.dict(os.environ, env, clear=True), patch.object(r, "receive", return_value=dict.fromkeys(r.APPS, "v2")):
                self.assertFalse(r.run(Path(self.tmp.name)))
            self.assertEqual(output.read_text().splitlines()[-1], "current=0")

    def test_preserve_previous_and_reject_race(self):
        self.stage()
        self.obj.commit()
        self.obj = r.Publisher(self.store, self.invite, "2-r1")
        self.stage("optimal")
        self.obj.commit()
        self.assertEqual(set(self.obj.catalog["apps"]), {"ancestral", "optimal"})
        self.store.data[self.obj.key] = b"changed"
        with self.assertRaises(ValueError):
            self.obj.commit()
        self.assertEqual(self.store.data[self.obj.key], b"changed")

    def test_bad_invites_personal_journal_and_expired_profiles(self):
        for invite in ("", self.invite + "/", self.invite.upper()):
            with self.assertRaises(ValueError):
                r.Publisher(self.store, invite, "1-r1")
        with self.assertRaises(ValueError):
            self.stage("yhwh-journal")
        self.expiry = "2001-01-01T00:00:00Z"
        with self.assertRaises(ValueError):
            self.stage()
        self.assertFalse(self.store.data)
