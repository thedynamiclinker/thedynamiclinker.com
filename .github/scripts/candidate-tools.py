"""Exercise a candidate through the installed app's UI on a disposable emulator."""
import importlib.util
import os
from pathlib import Path

app = os.environ["TEST_APP"]
os.environ[app.upper() + "_SHA256"] = ""  # The workflow verifies its own candidate.
source = Path(__file__).with_name("agent-tools.py")
spec = importlib.util.spec_from_file_location("installed_tools", source)
ui = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ui)


def absent(label):
    rows = ui.snapshot()
    ui.check(rows and ui.target(rows, label) is None, "Still present after undo: " + label)


def add_and_restore_susie():
    ui.enter({"changes": [{"op": "addPerson", "name": "Susie"}]})
    ui.find("Add Susie to Family")
    ui.find("Susie", False)
    ui.start()
    ui.find("Susie", False)
    ui.find("Connect agent")
    ui.find("Undo last family edit")
    ui.start()
    absent("Susie")
    print("PASS Ancestral created Susie, restarted, undid the family edit and restarted", flush=True)


ui.family = add_and_restore_susie
ui.TOOL["title"] = "WarpGauge" if app == "optimal" else "KinGauge"
ui.device()
ui.find("Connect agent")
ui.find("Undo")
# Wait for the workshop's own acknowledgement before stopping its process.
# A tap coordinate alone does not establish the WebView handled the click.
try:
    ui.find("Restored. Tap Undo again to switch back.", False, True)
except AssertionError:
    print("Workshop accessibility after tapping Undo:", [(ui.label(n), n.get("resource-id"), n.get("bounds")) for n in ui.snapshot() if ui.label(n)], flush=True)
    raise
ui.find("Done")
absent("Advance")
ui.start()
absent("Advance")
absent("Reading11")
print("PASS candidate plugin persisted, changed its own state, and was removed by Undo", flush=True)
