"""Offline first setup, recovery, drift, and least-privilege tests."""
from argparse import Namespace
from base64 import b64decode
from contextlib import redirect_stdout, redirect_stderr
import gzip
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import provision as p


ISSUER = '01d57be7-133b-4722-8e93-d4f40259da4f'
READY = p.ENV + '/variables/COO_READY_APPS'


class ProvisionTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        home = Path(temp.name)
        self.start(patch.object(Path, 'home', return_value=home))
        self.path = p.private_dir() / 'state.json'
        self.key = home / 'Downloads' / 'AuthKey_ABCD123456.p8'
        self.key.parent.mkdir()
        self.key.write_bytes(b'APPLE_API_P8_LOCAL_ONLY')
        self.args = Namespace(key=None, issuer=None, udid=None)
        self.apple = self.start(patch.object(p, 'Apple')).return_value
        self.apple._list.side_effect = lambda *a, **kw: iter([{}])
        self.apple.devices = {'Example'}
        self.apple.p12.return_value = b'fixture certificate'
        self.apple.profiles.side_effect = self.mock_profiles
        self.prompt = Mock(return_value=ISSUER)
        self.start(patch.object(p, 'api', side_effect=self.api))
        self.cli = self.start(patch.object(p, 'gh'))
        self.env = None
        self.rules = []
        self.variables = {}
        self.failed = set()
        self.output = io.StringIO()

    def start(self, patcher):
        value = patcher.start()
        self.addCleanup(patcher.stop)
        return value

    def mock_profiles(self, slug, bundle):
        if slug in self.failed:
            raise p.ProvisionError('Missing capability.')
        items = {bundle: b'test main'}
        if slug in p.EXTENSIONS:
            items[bundle + '.' + p.EXTENSIONS[slug]] = b'test extension'
        return items

    def api(self, path, method='GET', body=None, *, missing=False):
        if not path:
            return {'id': 1483459560, 'full_name': p.REPO, 'default_branch': 'master',
                    'permissions': {'admin': True}}
        if path == 'actions/workflows/coo-family.yml':
            return {'state': 'active'}
        if path == p.ENV:
            if method == 'PUT':
                self.assertIsNone(self.env)
                self.env = body
            return self.env
        if path == p.ENV + '/deployment-branch-policies':
            if method == 'POST':
                self.rules.append(dict(body, id=100))
                return self.rules[-1]
            return {'total_count': len(self.rules), 'branch_policies': self.rules}
        if method == 'POST':
            path += '/' + body['name']
            self.assertNotIn(path, self.variables)
        if method in ('POST', 'PATCH'):
            self.variables[path] = body
        if path.endswith(('/secrets', '/variables')):
            return {'total_count': 0}
        return self.variables.get(path)

    def execute(self):
        with redirect_stdout(self.output), redirect_stderr(self.output):
            return p.run(self.args, self.path, self.prompt)

    def test_first_setup_and_renewal(self):
        self.args.udid = ['Example']
        invite = self.execute()
        self.assertRegex(invite, '^[a-f0-9]{32}$')
        self.assertNotIn(invite, self.output.getvalue())
        self.assertNotIn('APPLE_API_P8_LOCAL_ONLY', self.path.read_text())
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.path.parent.stat().st_mode & 0o777, 0o700)
        self.assertEqual(self.key.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.rules, [{'name': 'master', 'type': 'branch', 'id': 100}])
        self.assertEqual(self.variables[p.SWITCH]['value'], 'true')
        self.assertEqual(set(self.variables[READY]['value'].split(',')), set(p.APPS))
        calls = self.cli.call_args_list
        self.assertNotIn('APPLE_API_P8_LOCAL_ONLY', str(calls))
        values = {}
        for call in calls:
            if call.args[0] == 'secret':
                self.assertEqual(call.args[3:], ('--repo', p.REPO, '--env', 'coo-ios'))
                self.assertNotIn(invite, str(call.args))
                values[call.args[2]] = call.kwargs['data']
        self.assertEqual(len(values), 15)
        self.assertEqual(values['COO_FAMILY_INVITE'], invite.encode())
        self.assertNotIn('COO_PROFILE_YHWH_JOURNAL', values)
        profiles = json.loads(gzip.decompress(b64decode(values['COO_PROFILE_WE_BOARD'])))
        self.assertEqual(b64decode(profiles['org.weboard.ime.keyboard']), b'test extension')
        self.assertEqual(calls[-1].args, ('workflow', 'run', 'coo-family.yml', '--repo', p.REPO, '--ref', 'master'))
        prior = self.path.read_bytes()
        self.args.udid = None
        self.assertEqual(self.execute(), invite)
        self.assertEqual(self.path.read_bytes(), prior)
        self.apple.prepare.assert_called_with({'Example'})
        self.prompt.assert_called_once()

    def test_legacy_branch_response_requires_exact_created_policy_id(self):
        self.execute()
        self.rules[0].pop('type')
        self.execute()
        self.rules[0]['id'] = 101
        with self.assertRaisesRegex(p.ProvisionError, 'master'):
            self.execute()

    def test_partial_failure_skips_stale_profiles(self):
        self.execute()
        self.failed = {'yhwh-health', 'we-board'}
        self.execute()
        self.assertEqual(set(self.variables[READY]['value'].split(',')), set(p.APPS) - self.failed)
        self.assertNotIn('group.org.weboard.ime', self.output.getvalue())

    def test_only_confirmed_group_failure_requests_an_apple_edit(self):
        def profiles(slug, bundle):
            if slug == 'we-board':
                raise p.MissingGroup('Verified profile missing group.')
            return self.mock_profiles(slug, bundle)
        self.apple.profiles.side_effect = profiles
        self.execute()
        self.assertIn('Assign group.org.weboard.ime to both org.weboard.ime and org.weboard.ime.keyboard',
                      self.output.getvalue())
        self.assertEqual(len(self.variables[READY]['value'].split(',')), 11)

    def test_all_failed_does_not_enable_or_dispatch(self):
        self.failed = set(p.APPS)
        with self.assertRaises(p.ProvisionError):
            self.execute()
        self.assertNotIn(p.SWITCH, self.variables)
        self.assertFalse(any(c.args[0] == 'workflow' for c in self.cli.call_args_list))

    def test_repair_detects_all_three_then_retries_only_after_confirmation(self):
        self.failed = set(p.EXTENSIONS)
        invite = self.execute()
        self.assertEqual(len(self.variables[READY]['value'].split(',')), 9)
        self.failed.clear()
        retried = []
        def incomplete(slug, bundle, refresh=False):
            if refresh:
                retried.append(slug)
            elif slug in p.EXTENSIONS:
                raise p.MissingGroup('Check assignments.')
            return self.mock_profiles(slug, bundle)
        self.apple.profiles.side_effect = incomplete
        self.args.repair_extensions = True
        self.cli.reset_mock()
        self.prompt.return_value = ''
        with self.assertRaisesRegex(p.ProvisionError, 'No additional'):
            self.execute()
        self.assertFalse(retried)
        self.assertFalse(any(c.args[0] in ('workflow', 'secret') for c in self.cli.call_args_list))
        self.prompt.return_value = 'yes'
        self.assertEqual(self.execute(), invite)
        self.assertCountEqual(retried, p.EXTENSIONS)
        self.assertEqual(set(self.variables[READY]['value'].split(',')), set(p.APPS))

    def test_repair_will_not_replace_setup_or_drop_previously_ready_apps(self):
        self.args.repair_extensions = True
        with self.assertRaisesRegex(p.ProvisionError, 'original COO'):
            self.execute()
        self.args.repair_extensions = False
        self.execute()
        self.args.repair_extensions = True
        self.cli.reset_mock()
        self.failed = {'tabulate'}
        with self.assertRaisesRegex(p.ProvisionError, 'previously ready'):
            self.execute()
        self.assertFalse(any(c.args[0] in ('workflow', 'secret') for c in self.cli.call_args_list))

    def test_fresh_machine_and_branch_drift(self):
        self.execute()
        self.cli.reset_mock()
        self.rules[0]['type'] = 'tag'
        with self.assertRaisesRegex(p.ProvisionError, 'master'):
            self.execute()
        self.rules[0]['type'] = 'branch'
        self.variables[p.MARKER]['value'] = 'foreign'
        with self.assertRaisesRegex(p.ProvisionError, 'Restore'):
            self.execute()
        self.path.unlink()
        with self.assertRaisesRegex(p.ProvisionError, 'Restore'):
            self.execute()
        self.assertFalse(any(c.args[0] == 'secret' for c in self.cli.call_args_list))
        self.apple.prepare.assert_called_once()

    def test_cannot_switch_issuer_or_swap_key_file(self):
        self.execute()
        self.args.issuer = '02d57be7-133b-4722-8e93-d4f40259da4f'
        with self.assertRaises(p.ProvisionError):
            self.execute()
        self.args.issuer = None
        self.key.write_bytes(b'a different API key')
        with self.assertRaises(p.ProvisionError):
            self.execute()
        self.apple.prepare.assert_called_once()

    def test_auth_failure_freezes_nothing(self):
        self.apple._list.side_effect = p.ProvisionError('Unauthorized')
        with self.assertRaises(p.ProvisionError):
            self.execute()
        self.assertFalse(self.path.exists())
        self.assertIsNone(self.env)

    def test_secret_failure_leaves_scheduler_off(self):
        def fail(*args, **kwargs):
            if args[0] == 'secret':
                raise p.ProvisionError('No permission')
        self.cli.side_effect = fail
        with self.assertRaises(p.ProvisionError):
            self.execute()
        self.assertEqual(self.variables[p.SWITCH]['value'], 'false')
        self.assertNotIn('workflow', str(self.cli.call_args_list))


if __name__ == '__main__':
    unittest.main()
