"""Build targets for the LD hub, pinned to reviewed iOS workflow revisions."""
from pathlib import Path
from dataclasses import dataclass
import shutil
import os
import re
import subprocess

@dataclass(frozen=True)
class Target:
    repo: str
    revision: str
    bundle: str
    scheme: str
    extension: str = ""
    group: str = ""

    @property
    def ids(self):
        return [self.bundle] + ([self.extension] if self.extension else [])


APPS = {
    "yhwh-mobile": Target("new-human-shell/yhwh-mobile", "4691e066ac806eae16d29df7bddb8c4cd0eda974", "org.rootenterprise.yhwhmobile", ""),
    "yhwh-health": Target("new-human-shell/yhwh-health", "90c0ae0186f88ddf18c003d92d4c540214e70836", "org.ld0.yhwh-health", "YHWHHealth", "org.ld0.yhwh-health.widget", "group.org.ld0.yhwh-health"),
    "yhwh-weather": Target("new-human-shell/yhwh-weather", "e8ea61136fd4dabf13a0352842d980ded84cdbb0", "org.ld0.yhwh-weather", "YHWHWeather"),
    "yhwh-cloud": Target("new-human-shell/yhwh-cloud", "25c6eea860e8c359bbfb73ce703caafa5f266e8d", "com.thedynamiclinker.yhwh.cloud", "YHWHCloud"),
    "we-board": Target("new-human-shell/the-we-board", "0e2df22ce388f360e89bbee774ff69532b5581f5", "org.weboard.ime", "WeBoard", "org.weboard.ime.keyboard", "group.org.weboard.ime"),
    "nostalgia": Target("notarealdeveloper/nostalgia", "", "org.rootenterprise.nostalgia", ""),
    "optimal": Target("new-human-shell/optimal", "575f1f8d70891647d59172759defdcb04f02ae71", "com.thedynamiclinker.optimal", "Optimal"),
    "touchris-2": Target("thedynamiclinker/thedynamiclinker.com", "8b8e9ecf1d7e68d686c097ba7f4f0e25bc5344d8", "org.ld0.lanternduel", "TouchRis2"),
    "ancestral": Target("new-human-shell/ancestral", "f2c995f6843a8e411e8f3faa4974c7734e3dbbf2", "org.rootenterprise.ancestral", "Ancestral"),
    "dos-loom": Target("notarealdeveloper/loom", "", "org.ld0.dos", "DOS"),
}


def one(items):
    item, = items
    return item


def run(*args, cwd=None, data=None, timeout=3600):
    # Never echo commands, output, arguments or paths from a private build.
    allowed = ("HOME", "PATH", "TMPDIR", "RUNNER_TEMP", "DEVELOPER_DIR", "LANG",
               "LC_ALL", "CI", "EXPO_NO_TELEMETRY", "USER", "SHELL", "LOGNAME")
    env = {k: os.environ[k] for k in allowed if k in os.environ}
    return subprocess.run(args, cwd=cwd, input=data, env=env, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, check=True, timeout=timeout).stdout


def generate(slug, src):
    target = APPS[slug]
    if not re.fullmatch('[a-f0-9]{40}', target.revision):
        raise ValueError("Source and build instructions need review")
    actual = run("git", "rev-parse", "HEAD", cwd=src).decode().strip()
    if actual != target.revision:
        raise ValueError("Check pinned source")
    work = src / "ios"
    scheme = target.scheme
    if slug == "touchris-2":
        run("ditto", "-x", "-k", src/"site/yhwh/ios/TouchRis2-Xcode.zip", src/"unpacked")
        work = src/"unpacked/TouchRis2"
    elif slug == "ancestral":
        run("python3", "ios-web/build.py", src/"ancestral-web", cwd=src)
    elif slug == "yhwh-mobile":
        run("npm", "ci", "--include=dev", "--no-audit", "--no-fund", cwd=src)
        run("npx", "--no-install", "expo", "prebuild", "--platform", "ios", cwd=src)
        workspace = one(work.glob("*.xcworkspace"))
        scheme = workspace.stem
        return workspace, work/(scheme+".xcodeproj"), scheme
    elif slug in ("yhwh-health", "yhwh-cloud", "yhwh-weather", "optimal", "we-board"):
        if slug == "yhwh-cloud":
            run("npm", "ci", "--include=dev", "--no-audit", "--no-fund", cwd=src)
            run("make", "test-box", cwd=src)
        elif slug == "yhwh-weather":
            run("python3", "ios/tools/prepare.py", "ios/Forecast", cwd=src)
        elif slug == "optimal":
            run("python3", "ios/prepare.py", cwd=src)
        if not shutil.which("xcodegen"):
            run("brew", "install", "xcodegen")
        run("xcodegen", "generate", cwd=work)
    else:
        raise ValueError("Missing private project generation steps")
    project = work/(scheme+".xcodeproj")
    if not (project/"project.pbxproj").is_file():
        raise ValueError("Project missing")
    return project, project, scheme
