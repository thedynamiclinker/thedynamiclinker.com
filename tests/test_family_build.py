"""Offline release tests using only synthetic data."""
import ast
from datetime import datetime, timezone
from pathlib import Path
import io
import plistlib
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from tools.family_build import configure, check_export
from tools.family_plan import selection
from tools.family_targets import APPS
from tools.family_publish import SLUGS
from tools.family_profiles import GROUPS


class BuildTests(unittest.TestCase):
    def test_targets_match_hub(self):
        tree = ast.parse(Path("tools/ios-family-manifest.py").read_text())
        ids = next(ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign) and n.targets[0].id == "BUNDLE_IDS")
        self.assertEqual(ids, {s: target.bundle for s, target in APPS.items()})
        self.assertEqual(SLUGS, set(APPS))
        self.assertEqual(12, len({bid for t in APPS.values() for bid in t.ids}))
        self.assertEqual(GROUPS, {b: t.group for t in APPS.values() if t.group for b in t.ids})

    def test_pin_and_isolation(self):
        rows = selection("all")
        self.assertEqual({r["slug"] for r in rows}, {s for s,t in APPS.items() if t.revision})
        for r in rows:
            self.assertRegex(r["sha"], "^[a-f0-9]{40}$")
            self.assertEqual(selection(r["slug"]), [r])
        with self.assertRaises(KeyError):
            selection("../other")

    def test_application_and_extension_have_separate_profiles(self):
        target = APPS["we-board"]
        objects = {}
        for index, product in enumerate(("application", "app-extension", "bundle.unit-test")):
            prefix = str(index)
            objects[prefix] = dict(isa="PBXNativeTarget", productType="com.apple.product-type."+product,
                                   buildConfigurationList=prefix+"-cfg")
            objects[prefix+"-cfg"] = dict(buildConfigurations=[prefix+"-release"])
            objects[prefix+"-release"] = dict(name="Release", buildSettings={"CODE_SIGN_IDENTITY[sdk=iphoneos*]": "old"})
        configure({"objects": objects}, target, "example", dict(zip(target.ids, ["a", "b"])))
        for i, spec in enumerate(["a", "b"]):
            settings = objects[str(i)+"-release"]["buildSettings"]
            self.assertEqual(settings["PROVISIONING_PROFILE_SPECIFIER"], spec)
            self.assertNotIn("CODE_SIGN_IDENTITY[sdk=iphoneos*]", settings)
        self.assertNotIn("DEVELOPMENT_TEAM", objects["2-release"]["buildSettings"])

    def fake_ipa(self, extension=True):
        buf = io.BytesIO()
        target = APPS["yhwh-health"]
        with ZipFile(buf, "w") as z:
            folders = ["Payload/App.app/", "Payload/App.app/PlugIns/Widget.appex/"]
            for folder, bid in zip(folders, target.ids if extension else [target.bundle]):
                z.writestr(folder+"Info.plist", plistlib.dumps({"CFBundleVersion":"17",
                    "CFBundleIdentifier":bid, "CFBundleSupportedPlatforms":["iPhoneOS"]}))
                z.writestr(folder+"embedded.mobileprovision", bid.encode())
        return buf

    def test_export_uses_earliest_expiry(self):
        def read(blob):
            return {"ExpirationDate": datetime(2040, 1, 1 if blob.endswith(b".widget") else 2)}
        with patch("tools.family_build.profiles._matching_id", side_effect=lambda b,*args: b.decode()), \
             patch("tools.family_build.profiles._read_profile", side_effect=read):
            result = check_export(self.fake_ipa(), APPS["yhwh-health"], "T", b"cert",
                                  {"example"}, datetime(2040, 2, 1, tzinfo=timezone.utc))
            self.assertEqual(result, ("17", "2040-01-01T00:00:00Z"))

    def test_reject_missing_health_widget(self):
        with self.assertRaises(ValueError):
            check_export(self.fake_ipa(False), APPS["yhwh-health"], "T", b"cert",
                         {"example"}, datetime(2040, 2, 1, tzinfo=timezone.utc))
