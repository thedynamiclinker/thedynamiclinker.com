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


def app_archive(path, token, version="0.243.0", code="341", slug="ancestral"):
    with zipfile.ZipFile(path, "w") as package:
        root = "Payload/Example.app/"
        package.writestr(root + "Info.plist", plistlib.dumps({
            "CFBundleIdentifier": r.BUNDLES[slug],
            "CFBundleVersion": code, "CFBundleShortVersionString": version,
        }))
        if token:
            package.writestr(root + r.UPDATE_FILES[slug], token.encode("ascii"))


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

    def test_ancestral_feed_is_private_and_matches_the_signed_family_build(self):
        feed = r.AppUpdates(self.obj, "ancestral")
        self.assertRegex(feed.token, "^[a-f0-9]{32}$")
        self.assertNotEqual(feed.token, self.invite)
        self.assertNotEqual(feed.token, r.AppUpdates(r.Publisher(self.store, "a"*32, "1-r1"), "ancestral").token)
        self.stage("optimal")
        app_archive(self.file, feed.token)
        with self.assertRaises(ValueError):
            feed.stage("optimal", self.file, self.expiry, "source", "profiles", self.tmp.name)
        feed.stage("ancestral", self.file, self.expiry, "source", "profiles", self.tmp.name)
        self.stage()
        self.assertIsNone(self.store.read(feed.key))
        self.obj.commit()
        feed.commit()
        entry = self.obj.catalog["apps"]["ancestral"]
        self.assertNotIn("version", entry)
        self.assertNotIn("code", entry)
        self.assertEqual(json.loads(self.store.read(feed.key)), {
            "apps": {"ancestral": dict(entry, version="0.243.0", code="341")}})
        path = "ancestral/1-r1/"
        for publisher in (self.obj, feed):
            root = publisher.prefix + path
            item, = plistlib.loads(self.store.read(root + "manifest.plist"))["items"]
            self.assertEqual(item["assets"][0]["url"], r.LIVE + root + "app.ipa")
            self.assertEqual(self.store.read(root + "app.ipa"), self.file.read_bytes())
        for key, data in self.store.data.items():
            if key.startswith(feed.prefix):
                self.assertNotIn(self.invite.encode(), data)
        again = r.AppUpdates(r.Publisher(self.store, self.invite, "2-r1"), "ancestral")
        self.assertEqual(again.token, feed.token)
        again.recheck("ancestral", entry)
        again.catalog["apps"]["ancestral"]["code"] = "342"
        with self.assertRaises(ValueError):
            again.recheck("ancestral", entry)
        self.store.data[feed.key] = self.store.read(self.obj.key)
        with self.assertRaises(ValueError):
            r.AppUpdates(self.obj, "ancestral")

    def test_bts_house_has_its_own_feed_and_migrates_from_the_two_part_version(self):
        slug = "bts-house"
        app_archive(self.file, None, "1.1", "3", slug)
        self.stage(slug)
        self.obj.commit()
        family = r.Publisher(self.store, self.invite, "2-r1")
        feed = r.AppUpdates(family, slug)
        other = r.AppUpdates(family, "ancestral")
        self.assertNotIn(feed.token, {self.invite, other.token})
        with self.assertRaises(ValueError):
            r.AppUpdates(family, "wobot")
        with self.assertRaises(ValueError):
            feed.stage("ancestral", self.file, self.expiry, "new", "profiles", self.tmp.name)
        app_archive(self.file, other.token, "1.1", "4", slug)
        with self.assertRaisesRegex(ValueError, "configuration"):
            feed.stage(slug, self.file, self.expiry, "new", "profiles", self.tmp.name)
        for version, code in [("1.0.9", "4"), ("1.2", "2"), ("1.1", "3"), ("1.1.0.1", "4")]:
            app_archive(self.file, feed.token, version, code, slug)
            with self.assertRaises(ValueError):
                feed.stage(slug, self.file, self.expiry, "new", "profiles", self.tmp.name)
        app_archive(self.file, feed.token, "1.1.1", "4", slug)
        for target in (feed, family):
            target.stage(slug, self.file, self.expiry, "new", "profiles", self.tmp.name)
        family.commit()
        feed.commit()
        feed.recheck(slug, family.catalog["apps"][slug])
        self.assertEqual(set(feed.catalog["apps"]), {slug})
        self.assertIsNone(self.store.read(other.key))
        self.assertNotIn(self.invite.encode(), self.file.read_bytes())
        self.assertNotIn(other.token.encode(), self.file.read_bytes())

    def test_ancestral_migration_rejects_rollback_and_bad_delivery(self):
        app_archive(self.file, None)
        self.stage()
        self.obj.commit()
        self.obj = r.Publisher(self.store, self.invite, "2-r1")
        feed = r.AppUpdates(self.obj, "ancestral")
        with self.assertRaises(ValueError):
            feed.recheck("ancestral", self.obj.catalog["apps"]["ancestral"])
        for version, code in [("0.242.9", "342"), ("0.243.1", "340"), ("0.243.1", "341")]:
            app_archive(self.file, feed.token, version, code)
            with self.assertRaisesRegex(ValueError, "roll back"):
                feed.stage("ancestral", self.file, self.expiry, "new", "profiles", self.tmp.name)
        app_archive(self.file, "a"*32)
        with self.assertRaisesRegex(ValueError, "configuration"):
            feed.stage("ancestral", self.file, self.expiry, "source", "profiles", self.tmp.name)
        app_archive(self.file, feed.token)
        self.fetch.side_effect = lambda url, **kw: (b"bad" if feed.prefix in url and kw.get("headers")
                                                    else self.store.fetch(url, **kw))
        with self.assertRaisesRegex(ValueError, "byte ranges"):
            feed.stage("ancestral", self.file, self.expiry, "source", "profiles", self.tmp.name)
        self.assertIsNone(self.store.read(feed.key))
        self.assertEqual(feed.catalog["apps"], {})
        self.assertEqual(self.store.read(self.obj.key), self.obj.initial)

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

    def test_legacy_wobot_upgrade_preserves_devices_and_rechecks_delivery(self):
        main = r.BUNDLES["wobot"]
        legacy = r.MANIFEST["WOBOT_LEGACY"]
        profiles = dict.fromkeys(r.bundle_ids("wobot"), b"new")
        old_pack = encode(gzip.compress(json.dumps({main: encode(b"old")}).encode()))
        self.assertEqual(r.profiles_for("wobot", old_pack, legacy), {main: b"old"})
        with self.assertRaises(r.SigningError):
            r.profiles_for("wobot", old_pack, "new")
        with zipfile.ZipFile(self.file, "w") as ipa:
            ipa.writestr("Payload/Wobot.app/Info.plist", plistlib.dumps({
                "CFBundleIdentifier": main, "CFBundleShortVersionString": "0.2.2", "CFBundleVersion": "4"}))
            ipa.writestr("Payload/Wobot.app/embedded.mobileprovision", b"old")
        self.obj.stage("wobot", self.file, self.expiry, legacy, r.digest(b"old"), self.tmp.name)
        self.obj.commit()
        previous = self.obj.catalog["apps"]["wobot"]
        app = {"Entitlements": {"application-identifier": "PREFIX." + main}}
        other = {"Entitlements": {"application-identifier": "OTHER." + main}}
        with patch.object(r, "_decode_profile", return_value=app) as decode:
            self.assertEqual(r.wobot_upgrade_devices(self.obj, previous, profiles), {"example"})
            with self.assertRaises(r.SigningError):
                r.wobot_upgrade_devices(self.obj, dict(previous, source="later"), profiles)
            with self.assertRaises(r.SigningError):
                r.wobot_upgrade_devices(self.obj, dict(previous, profiles="wrong"), profiles)
            with self.assertRaises(r.SigningError):
                r.wobot_upgrade_devices(self.obj, previous, {main: b"old"})
            with self.assertRaises(ValueError):
                r.wobot_upgrade_devices(self.obj, dict(previous, sha256="wrong"), profiles)
            decode.side_effect = [app, other]
            with self.assertRaises(r.SigningError):
                r.wobot_upgrade_devices(self.obj, previous, profiles)
            decode.side_effect = None
            output = Path(self.tmp.name) / "output"
            pack = encode(gzip.compress(json.dumps(dict.fromkeys(profiles, encode(b"new"))).encode()))
            env = dict(COO_FAMILY_P12=encode(b"test"), COO_FAMILY_PASSWORD="test", COO_FAMILY_INVITE=self.invite,
                       GITHUB_RUN_ID="2", GITHUB_RUN_ATTEMPT="1", RUNNER_TEMP=self.tmp.name,
                       COO_INPUT_DIGESTS="{}", GITHUB_OUTPUT=str(output), COO_READY_APPS="wobot",
                       COO_PROFILE_WOBOT=pack)
            def sign(slug, source, target, identity, password, selected, devices, *, update_token):
                self.assertEqual(devices, {"example"})
                self.assertEqual(selected, profiles)
                target.write_bytes(b"new package" * 10)
                return self.expiry
            with patch.object(r, "connect", side_effect=r.ProvisionError("absent")), \
                    patch.object(r, "R2", return_value=self.store), patch.object(r, "sign", side_effect=sign), \
                    patch.object(r, "receive", return_value={"wobot": "new"}), patch.dict(os.environ, env, clear=True), \
                    redirect_stdout(io.StringIO()):
                self.assertTrue(r.run(Path(self.tmp.name)))
            entry = json.loads(self.store.read(self.obj.key))["apps"]["wobot"]
            self.assertEqual(entry["profiles"], r.digest(b"new" * 3))
            self.assertEqual(entry["source"], "new")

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
        for slug, extensions in [("we-board", 1), ("bts-house", 0), ("bts-ideas", 0), ("go-stroke-yourself", 0)]:
            with self.subTest(slug=slug), archive_for(slug) as (_, fixture, _), zipfile.ZipFile(fixture) as src:
                with zipfile.ZipFile(self.file, "w") as z:
                    for name in src.namelist():
                        data = src.read(name)
                        if name.endswith("Info.plist"):
                            data = plistlib.dumps(dict(plistlib.loads(data), DTSDKName="iphoneos27.1"))
                        z.writestr(name, data)
                self.assertEqual(sources.inspect(slug, self.file), extensions)

    def test_bts_house_consumes_the_promoted_device_archive(self):
        with archive_for("bts-house") as (folder, fixture, _), patch.object(sources, "CATALOG", folder):
            source = fixture.rename(folder / "BTSHouse-unsigned.ipa")
            expected = r.digest(source.read_bytes())
            self.assertEqual(sources.fetch("bts-house", self.file), expected)
            self.assertEqual(sources.inspect("bts-house", self.file), 0)
            with self.assertRaisesRegex(ValueError, "Wrong bundle"):
                sources.inspect("ancestral", self.file)

    def test_mismatched_extension_version_is_rejected_before_signing(self):
        main, ext = r.bundle_ids("we-board")
        with zipfile.ZipFile(self.file, "w") as z:
            device_app(z, main)
            device_app(z, ext, "Payload/Example.app/PlugIns/Child.appex", version="18")
        with self.assertRaisesRegex(ValueError, "versions differ"):
            sources.inspect("we-board", self.file)

    def test_signing_and_full_catalog_coverage_are_distinct(self):
        output = Path(self.tmp.name) / "out"
        # Bootstrap an already current Ancestral installation issued before
        # the dedicated update feed. Its public archive has not changed.
        legacy = Path(self.tmp.name) / "legacy.ipa"
        app_archive(legacy, None)
        self.obj.stage("ancestral", legacy, self.expiry, "source", r.digest(b"fixture"), self.tmp.name)
        self.obj.commit()
        # Existing installations can renew before the first BTS House profile arrives.
        ready = [s for s in r.APPS if s not in {"bts-house", "bts-ideas", "go-stroke-yourself"} and (len(r.bundle_ids(s)) == 1 or s == "wobot")]
        self.assertEqual(len(ready), 10)
        env = dict(COO_FAMILY_P12=encode(b"test"), COO_FAMILY_PASSWORD="fixture", COO_FAMILY_INVITE=self.invite,
                   GITHUB_RUN_ID="123", GITHUB_RUN_ATTEMPT="1", RUNNER_TEMP=self.tmp.name,
                   COO_INPUT_DIGESTS="{}", GITHUB_OUTPUT=str(output), COO_READY_APPS=",".join(ready))
        for s in ready:
            payload = json.dumps(dict.fromkeys(r.bundle_ids(s), encode(b"fixture"))).encode()
            env["COO_PROFILE_" + s.upper().replace("-", "_")] = encode(gzip.compress(payload))

        def sign(slug, source, target, *args, update_token):
            self.assertEqual(source.parent, Path(self.tmp.name) / "unsigned-inputs")
            if slug == "ancestral":
                self.assertNotEqual(update_token, self.invite)
                app_archive(target, update_token)
            elif slug in ("bts-ideas", "go-stroke-yourself"):
                self.assertNotEqual(update_token, self.invite)
                app_archive(target, update_token, "1.0.0", "1", slug)
            elif slug == "bts-house":
                self.assertNotEqual(update_token, self.invite)
                app_archive(target, update_token, "1.1", "4", slug)
            else:
                self.assertIsNone(update_token)
                target.write_bytes(self.file.read_bytes())
            return self.expiry

        with patch.object(r, "connect", side_effect=r.ProvisionError("absent")) as connect, \
                patch.object(r, "R2", return_value=self.store), patch.object(r, "sign", side_effect=sign), \
                patch.object(r, "receive", return_value=dict.fromkeys(r.APPS, "source")), \
                redirect_stdout(io.StringIO()) as log:
            with patch.dict(os.environ, env, clear=True):
                self.assertTrue(r.run(Path(self.tmp.name)))
            self.assertEqual(output.read_text(), "current=10\n")
            current = json.loads(self.store.data[self.obj.key])
            self.assertNotIn("bts-house", current["apps"])
            self.assertNotIn("bts-ideas", current["apps"])
            self.assertNotIn("go-stroke-yourself", current["apps"])
            updates = r.AppUpdates(self.obj, "ancestral")
            self.assertEqual(current["apps"]["ancestral"]["build"], "123-r1")
            updates.recheck("ancestral", current["apps"]["ancestral"])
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
            self.assertEqual(output.read_text().splitlines()[-1], "current=17")
            self.assertEqual(cloud.profiles.call_count, 17)
            published = r.Publisher(self.store, self.invite, "125-r1")
            for slug in ("bts-ideas", "bts-house", "ancestral", "go-stroke-yourself"):
                feed = r.AppUpdates(published, slug)
                feed.recheck(slug, published.catalog["apps"][slug])
                self.assertNotIn(feed.token, log.getvalue())
            self.assertTrue(all(c.kwargs["refresh"] for c in cloud.profiles.call_args_list))
            # Losing Apple access must never roll back to the old list of devices.
            connect.side_effect = r.ProvisionError("temporary")
            with patch.dict(os.environ, env, clear=True):
                self.assertTrue(r.run(Path(self.tmp.name)))
            self.assertEqual(output.read_text().splitlines()[-1], "current=17")
            with patch.dict(os.environ, env, clear=True), patch.object(r, "receive", return_value=dict.fromkeys(r.APPS, "v2")):
                self.assertFalse(r.run(Path(self.tmp.name)))
            self.assertEqual(output.read_text().splitlines()[-1], "current=0")
            self.assertNotIn(self.invite, log.getvalue())
            self.assertNotIn(r.AppUpdates(self.obj, "ancestral").token, log.getvalue())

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
