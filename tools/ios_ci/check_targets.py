"""Exercise the exact signer input path without signing credentials."""
from pathlib import Path
import sys
import tempfile

import family_sign
from sources import APPS


def validate(folder):
    for slug in APPS:
        source = folder / (slug + ".ipa")
        if not source.exists():
            continue  # already reported by the source check
        with tempfile.TemporaryDirectory() as tmp:
            app = family_sign.unpack(source, Path(tmp))
            targets = family_sign.targets(app, family_sign.archive_ids(slug, source))
            print(f"{slug} checked {len(targets)} target(s), {len(list(app.rglob('*.framework')))} frameworks")


if __name__ == "__main__":
    validate(Path(sys.argv[1]))
