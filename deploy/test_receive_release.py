"""Exercise the actual receiver with a temporary host config and fake Docker/HTTP.

These are orchestration tests; no real deployment, volume or network is touched.
"""
import hashlib
import json
import os
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest


REV = "a" * 40
IMAGE = "sha256:" + "b" * 64
OLD = "sha256:" + "c" * 64
ARCHIVE = b"synthetic artifact"
HEALTH_HOST = "kelana.example.org"
OPT_IN = "KELANA_ALLOW_STAGING_DEPLOY_WITHOUT_BACKUP"
RECEIVER = Path(__file__).with_name("receive-release.sh")

FAKE_DOCKER = """#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys
a = sys.argv[1:]
state = Path(os.environ["TEST_STATE"])
with open(os.environ["TEST_LOG"], "a") as f:
    f.write(json.dumps(a) + "\\n")
if a[0] == "compose":
    if "config" in a:
        print(json.dumps({"services": {"kelana": {"image": os.environ["KELANA_IMAGE"]}}}))
    elif "ps" in a:
        print("new-container" if state.exists() else "old-container")
    elif "up" in a:
        state.touch()
    else:
        sys.exit(9)
elif a[0] == "inspect":
    print(os.environ["TEST_IMAGE"] if a[-1] == "new-container" else os.environ["TEST_OLD"])
elif a[:2] == ["image", "inspect"]:
    if a[3] == "{{.Id}}":
        print(os.environ["TEST_IMAGE"])
    elif "revision" in a[3]:
        print(os.environ["TEST_REV"])
    elif "Architecture" in a[3]:
        print("linux/amd64")
    else:
        sys.exit(9)
elif a[0] != "load":
    sys.exit(9)
"""

FAKE_CURL = """#!/usr/bin/env python3
import json
import os
import sys

with open(os.environ["TEST_HEALTH_LOG"], "w") as log:
    json.dump(sys.argv[1:], log)
if os.environ.get("TEST_HEALTH_FAIL"):
    sys.exit(7)
print('{"ok":true,"staticWeb":true}')
"""


class ReceiverPolicy(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.config = self.root / "deploy.conf"
        self.compose = self.root / "compose.yml"
        self.compose.touch()
        self.env_file = self.root / "app.env"
        self.env_file.touch()
        self.deploy = self.root / "state"
        self.log = self.root / "docker.log"
        self.hook_log = self.root / "hook.log"
        self.health_log = self.root / "health.json"
        self.script = self.root / "receiver.sh"
        source = RECEIVER.read_text()
        original = "source /etc/kelana-deploy.conf"
        self.assertEqual(source.count(original), 1)
        self.script.write_text(source.replace(original, "source " + shlex.quote(str(self.config)), 1))
        self.stub("docker", FAKE_DOCKER)
        self.stub("curl", FAKE_CURL)

    def stub(self, name, content):
        path = self.root / name
        path.write_text(content)
        path.chmod(0o700)
        return path

    def run_receiver(self, *, project="kelana-staging", service="kelana",
                     opt_in=None, hook=None, extra_env=None, bad_checksum=False,
                     health_host=HEALTH_HOST):
        settings = {
            "KELANA_PROJECT": project, "KELANA_SERVICE": service,
            "KELANA_COMPOSE_FILE": str(self.compose),
            "KELANA_DEPLOY_DIR": str(self.deploy),
            "KELANA_ENV_FILE": str(self.env_file),
            "KELANA_BIND_PORT": "8787",
        }
        if health_host is not None:
            settings["KELANA_HEALTH_HOST"] = health_host
        if opt_in is not None:
            settings[OPT_IN] = opt_in
        if hook is not None:
            settings["KELANA_PRE_DEPLOY_HOOK"] = str(hook)
        self.config.write_text("".join(f"{k}={shlex.quote(v)}\n" for k, v in settings.items()))
        env = {k: v for k, v in os.environ.items() if not k.startswith("KELANA_")}
        digest = "0" * 64 if bad_checksum else hashlib.sha256(ARCHIVE).hexdigest()
        env.update({
            "PATH": str(self.root) + ":" + env["PATH"],
            "SSH_ORIGINAL_COMMAND": f"kelana-release {REV} {IMAGE} {digest}",
            "TEST_IMAGE": IMAGE, "TEST_OLD": OLD, "TEST_REV": REV,
            "TEST_LOG": str(self.log), "TEST_HOOK_LOG": str(self.hook_log),
            "TEST_STATE": str(self.root / "container-up"),
            "TEST_HEALTH_LOG": str(self.health_log),
        })
        env.update(extra_env or {})
        return subprocess.run(["bash", str(self.script)], input=ARCHIVE, env=env,
                              capture_output=True, timeout=10)

    def assert_not_promoted(self):
        self.assertFalse((self.root / "container-up").exists())
        self.assertFalse((self.deploy / "last-release").exists())

    def test_missing_hook_default_refuses_before_docker(self):
        result = self.run_receiver()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"backup and compatibility check", result.stderr)
        self.assertFalse(self.log.exists())
        self.assert_not_promoted()

    def test_inherited_opt_in_does_not_override_host_config(self):
        result = self.run_receiver(extra_env={OPT_IN: "true"})
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.log.exists())
        self.assert_not_promoted()

    def test_opt_in_other_project_refused(self):
        result = self.run_receiver(project="kelana-public", opt_in="true")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.log.exists())
        self.assert_not_promoted()

    def test_opt_in_other_service_refused(self):
        result = self.run_receiver(service="other", opt_in="true")
        self.assertNotEqual(result.returncode, 0)
        self.assert_not_promoted()

    def test_opt_in_staging_passes_all_other_gates(self):
        result = self.run_receiver(opt_in="true")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(b"WARNING: operator opted out", result.stderr)
        self.assertIn("next=" + IMAGE, (self.deploy / "last-release").read_text())
        self.assertIn("previous=" + OLD, (self.deploy / "last-release").read_text())
        self.assertFalse((self.deploy / "pending-release").exists())
        self.assertFalse(self.hook_log.exists())
        self.assertEqual(json.loads(self.health_log.read_text()), [
            "--disable", "--fail", "--silent", "--show-error", "--max-time", "15",
            "--noproxy", "*", "--resolve", f"{HEALTH_HOST}:443:127.0.0.1",
            f"https://{HEALTH_HOST}/api/health",
        ])

    def test_missing_health_host_cannot_be_supplied_by_environment(self):
        result = self.run_receiver(opt_in="true", health_host=None,
                                   extra_env={"KELANA_HEALTH_HOST": HEALTH_HOST})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"KELANA_HEALTH_HOST", result.stderr)
        self.assertFalse(self.deploy.exists())
        self.assertFalse(self.log.exists())

    def test_invalid_health_host_refused_before_receiving_archive(self):
        for host in ("https://kelana.example.org", "kelana.example.org:443", "kelana.example.org/path"):
            with self.subTest(host=host):
                result = self.run_receiver(opt_in="true", health_host=host)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(b"KELANA_HEALTH_HOST", result.stderr)
                self.assertFalse(self.deploy.exists())
                self.assertFalse(self.log.exists())

    def test_configured_hook_runs_even_with_opt_in(self):
        hook = self.stub("hook", '#!/bin/bash\nprintf "%s\\n" "$@" > "$TEST_HOOK_LOG"\n')
        result = self.run_receiver(opt_in="true", hook=hook)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.hook_log.read_text().splitlines(), ["old-container", OLD, IMAGE])
        self.assertNotIn(b"opted out", result.stderr)

    def test_configured_hook_failure_never_waived(self):
        hook = self.stub("hook", '#!/bin/bash\nexit 42\n')
        result = self.run_receiver(opt_in="true", hook=hook)
        self.assertEqual(result.returncode, 42)
        self.assert_not_promoted()

    def test_missing_configured_hook_never_waived(self):
        result = self.run_receiver(opt_in="true", hook=self.root / "missing")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.log.exists())
        self.assert_not_promoted()

    def test_bad_checksum_rejected_even_with_opt_in(self):
        result = self.run_receiver(opt_in="true", bad_checksum=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.log.exists())
        self.assert_not_promoted()

    def test_failed_health_does_not_claim_verified_release(self):
        result = self.run_receiver(opt_in="true", extra_env={"TEST_HEALTH_FAIL": "1"})
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.deploy / "last-release").exists())
        self.assertTrue((self.deploy / "pending-release").exists())


if __name__ == "__main__":
    unittest.main()
