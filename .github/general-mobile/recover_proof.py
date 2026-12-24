"""Verify a prior successful Android test used precisely the signed source artifact being shipped."""
import json
import os
from pathlib import Path
import shutil
app=os.environ["APP_ID"]
base=Path(os.environ["RUNNER_TEMP"])
stage=json.loads((base/"mobile-update-receipt.json").read_text())
digest=stage["digests"][app]
for name,key,required in (
    ("mobile-update-android.json","deviceApkSha256",("upgradedInPlace","runningAfterRestart")),
    ("feature-proof-android.json","sha256",("publicImport","featureActivity","contactsPermissionDenied","contactsPermissionGranted","queriedContactsProvider","accelerometerRead","coldRestartPersisted")),
):
    files=list((base/"device-receipt").rglob(name))
    if len(files)!=1:raise RuntimeError("Required device receipt missing: "+name)
    entry=json.loads(files[0].read_text())[app]
    if entry[key]!=digest or any(entry[k] is not True for k in required):raise RuntimeError("Different or incomplete device receipt: "+app)
    if name.startswith("feature-"):
        if not isinstance(entry["batteryCharging"],bool):raise RuntimeError("SDK service missing from device proof")
        if app in ("ancestral","optimal","weather") and not entry["surfaceChange"]:raise RuntimeError("Surface mutation proof missing")
    shutil.copyfile(files[0],base/name)
print("Verified prior real Android install and feature receipts for "+app)
