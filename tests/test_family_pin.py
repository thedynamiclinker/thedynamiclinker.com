from pathlib import Path
import unittest

from tools.family_pin import changed_pin
from tools.family_targets import APPS


class PinTests(unittest.TestCase):
    def test_each_single_pin(self):
        current = Path("tools/family_targets.py").read_text()
        for slug, app in APPS.items():
            if app.revision:
                with self.subTest(slug=slug):
                    old = current.replace(app.revision, "a" * 40, 1)
                    self.assertEqual(changed_pin(old, current), slug)

    def test_other_edits_keep_all(self):
        current = Path("tools/family_targets.py").read_text()
        old = current.replace(APPS["ancestral"].revision, "a" * 40, 1)
        for previous in (current, "", old + "# another change\n",
                         old.replace(APPS["optimal"].revision, "b" * 40, 1),
                         old.replace("a" * 40, ""), old.replace("Ancestral", "Other")):
            self.assertEqual(changed_pin(previous, current), "all")
