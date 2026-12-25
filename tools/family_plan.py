"""List eligible sources. A missing private project never blocks a ready app."""
import json
import os
from tools.family_targets import APPS


def selection(choice):
    choices = list(APPS) if choice == "all" else [choice]
    return [{"slug": s, "repo": APPS[s].repo, "sha": APPS[s].revision,
             "runner": "macos-26" if s in {"yhwh-mobile", "yhwh-cloud", "optimal"} else "macos-15"}
            for s in choices if APPS[s].revision]


if __name__ == "__main__":
    choice = os.environ.get("APP") or "all"
    if choice != "all" and choice not in APPS:
        raise SystemExit("Unknown project")
    rows = selection(choice)
    for slug, target in APPS.items():
        if not target.revision and choice in ("all", slug):
            print(f"::warning::{slug} requires access to its source and build instructions.")
    if not rows:
        raise SystemExit("No eligible projects")
    with open(os.environ["GITHUB_OUTPUT"], "a") as handle:
        print("matrix=" + json.dumps({"include": rows}, separators=(",", ":")), file=handle)
