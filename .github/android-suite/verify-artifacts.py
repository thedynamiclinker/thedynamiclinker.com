"""Download only the signed build artifacts from the exact successful candidate workflows."""
import json
import os
from pathlib import Path
import subprocess
import time

root = Path(__file__).resolve().parent
temp = Path(os.environ['RUNNER_TEMP'])
repo = os.environ['GITHUB_REPOSITORY']
plan = json.loads((root/'sources.json').read_text())


def api(path):
    return json.loads(subprocess.check_output(['gh', 'api', f'repos/{repo}/actions/{path}']))


for app, rec in plan.items():
    run = rec['run']
    for attempt in range(180):
        details = api(f'runs/{run}')
        if (details['event'] != 'push' or details['head_sha'] != rec['candidateCommit']
                or details['head_branch'] != 'build/android-suite-'+app
                or details['head_repository']['full_name'] != repo or details['path'] != '.github/workflows/suite-candidate.yml'):
            raise ValueError('Unexpected candidate provenance: '+app)
        if details['status'] == 'completed':
            if details['conclusion'] != 'success':
                raise ValueError(f'{app} signing run {run} did not pass.')
            break
        time.sleep(10)
    else:
        raise RuntimeError(f'{app} candidate still pending.')
    subprocess.run(['gh','run','download',str(run),'--repo',repo,'--name','native-candidate-'+app,
                    '--dir',temp/'signed-release-sets'/app], check=True)
    print('Verified candidate run',app,run,flush=True)
