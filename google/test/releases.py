"""Exercise the owner bootstrap without calling Google."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("setup", Path(__file__).resolve().parents[1] / "enable-releases.py")
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)


class SetupTest(unittest.TestCase):
    def setUp(self):
        self.cloud = self.enterContext(patch.object(setup, "cloud"))

    def test_project_guard(self):
        self.cloud.return_value = {"projectNumber": "1", "lifecycleState": "ACTIVE"}
        with patch.object(setup.sys, "argv", ["enable-releases.py"]), self.assertRaises(SystemExit):
            setup.main()
        self.cloud.assert_called_once_with("projects", "describe", setup.PROJECT)

    def test_new_pool_and_scoped_role(self):
        self.cloud.side_effect = [[], {}, [], {}, [], {}, {}, [], {}, [], {}, {}, {}]
        setup.ensure_federation()
        setup.ensure_account()
        calls = [c.args for c in self.cloud.call_args_list]
        oidc = calls[3]
        self.assertIn("--issuer-uri=https://token.actions.githubusercontent.com", oidc)
        self.assertIn("--attribute-condition=" + setup.CONDITION, oidc)
        self.assertIn("assertion.repository_id == '1503920097'", setup.CONDITION)
        self.assertIn("assertion.workflow_ref == '" + setup.WORKFLOW + "'", setup.CONDITION)
        self.assertNotIn("pull_request", setup.CONDITION)
        self.assertIn("--role=" + setup.ROLE, calls[-2])
        self.assertIn("--member=" + setup.MEMBER, calls[-1])
        self.assertIn("--role=roles/iam.workloadIdentityUser", calls[-1])
        self.assertEqual([p for p in setup.PERMISSIONS if not p.endswith((".get", ".list"))],
                         ["firebasehosting.sites.update", "serviceusage.services.use"])

    def test_reuse(self):
        pool = {"name": setup.POOL_PATH, "displayName": setup.DISPLAY, "state": "ACTIVE"}
        provider = {"name": setup.POOL_PATH + "/providers/github", "state": "ACTIVE",
                    "oidc": {"issuerUri": setup.ISSUER}, "attributeMapping": setup.MAPPING,
                    "attributeCondition": setup.CONDITION}
        self.cloud.side_effect = [
            [pool], [provider], [{"email": setup.EMAIL, "displayName": setup.DISPLAY}],
            {"bindings": [{"role": setup.TRUST, "members": [setup.MEMBER]}]}, [],
            {"bindings": [{"role": setup.ROLE, "members": ["serviceAccount:" + setup.EMAIL]}]},
            [{"name": setup.ROLE}], {"stage": "GA", "includedPermissions": setup.PERMISSIONS},
        ]
        setup.ensure_federation()
        setup.ensure_account()
        for call in self.cloud.call_args_list:
            self.assertTrue({"get-iam-policy", "list", "describe"}.intersection(call.args))
        self.cloud.side_effect = [[pool], [provider, {"name": "other"}]]
        with self.assertRaisesRegex(SystemExit, "Unexpected identity provider"):
            setup.ensure_federation()

    def test_refuse_elevated_account(self):
        self.cloud.side_effect = [
            [{"email": setup.EMAIL, "displayName": setup.DISPLAY}], {}, [],
            {"bindings": [{"role": "roles/editor", "members": ["serviceAccount:" + setup.EMAIL]}]},
        ]
        with self.assertRaisesRegex(SystemExit, "other project roles"):
            setup.ensure_account()


if __name__ == "__main__":
    unittest.main()
