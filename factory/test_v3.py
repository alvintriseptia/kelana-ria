"""Factory V3 local Git rehearsals and deterministic policy fixtures."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import agent
import batch_delivery as batch
import ci_impact as impact
import delivery
import overlap


class GitFixture(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "control"
        self.remote = Path(tmp.name) / "remote.git"
        self.root.mkdir()
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.name", "Factory Test")
        self.git("config", "user.email", "factory@example.invalid")
        self.write("README.md", "base")
        self.base = self.commit("Initial")
        self.git("clone", "--bare", "-q", str(self.root), str(self.remote))

    def git(self, *args):
        return delivery.git_text(self.root, *args)

    def write(self, path, value):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(value)

    def commit(self, message):
        self.git("add", ".")
        self.git("commit", "-qm", message)
        return self.git("rev-parse", "HEAD")

    def marker(self):
        manifest = {"version": 1, "id": "a" * 24, "base": self.base,
                    "priority": "priority:1", "domain": "studio",
                    "members": [{"issue": n, "digest": "b" * 64} for n in (2, 3, 4)]}
        marker = self.git("commit-tree", self.base + "^{tree}", "-p", self.base,
                          "-m", batch.PREFIX + json.dumps(manifest))
        return manifest, marker

    def test_atomic_claim_and_collision(self):
        data, marker = self.marker()
        branch, anchor = batch.names(data["id"])
        names = [branch, anchor, "agent/issue-2", "agent/issue-3"]
        self.git("push", str(self.remote), self.base + ":refs/heads/agent/issue-3")
        with self.assertRaises(subprocess.CalledProcessError):
            batch.create_refs(self.root, str(self.remote), marker, names)
        self.assertEqual(delivery.git_text(self.remote, "for-each-ref", "--format=%(refname)", "refs/heads/agent/"),
                         "refs/heads/agent/issue-3")
        self.git("push", str(self.remote), ":refs/heads/agent/issue-3")
        batch.create_refs(self.root, str(self.remote), marker, names)
        for name in names:
            self.assertEqual(delivery.git_text(self.remote, "rev-parse", name), marker)
        self.assertTrue(batch.is_reservation(self.root, marker))
        with self.assertRaises(ValueError):
            batch.assert_single(self.root, marker)

    def test_checkpoint_prefix_and_unassigned_commit(self):
        _, marker = self.marker()
        self.git("switch", "-qc", "pilot", marker)
        self.write("first.txt", "done")
        first = self.commit("First issue\n\nFactory-Issue: #2")
        self.assertEqual(batch.checkpoint_order(self.root, marker, first, self.base), [2])
        self.write("next.txt", "done")
        head = self.commit("Next issue\n\nFactory-Issue: #3")
        self.assertEqual(batch.checkpoint_order(self.root, marker, head, self.base), [2, 3])
        self.write("unassigned.txt", "wrong")
        bad = self.commit("Unassigned")
        with self.assertRaisesRegex(ValueError, "checkpoint"):
            batch.checkpoint_order(self.root, marker, bad, self.base)

    def test_new_main_requires_reconciliation(self):
        _, marker = self.marker()
        self.git("switch", "-qc", "pilot", marker)
        self.write("first.txt", "done")
        head = self.commit("First\n\nFactory-Issue: #2")
        self.git("switch", "main")
        self.write("main.txt", "new")
        new_base = self.commit("New main")
        with self.assertRaisesRegex(ValueError, "current main"):
            batch.checkpoint_order(self.root, marker, head, new_base)
        self.git("switch", "pilot")
        self.git("merge", "--no-edit", new_base)
        self.assertEqual(batch.checkpoint_order(self.root, marker, self.git("rev-parse", "HEAD"), new_base), [2])

    def test_actual_doc_diff_only_reduces_with_trusted_opt_in(self):
        self.write("docs/qa/example.md", "Evidence")
        head = self.commit("Docs")
        for mode, trusted, expected in (("shadow", True, list(impact.SUITES)),
                                        ("reduced", False, list(impact.SUITES)),
                                        ("reduced", True, [])):
            plan = impact.make_plan(self.root, self.base, head, mode, trusted)
            self.assertEqual(plan["required"], expected)
            self.assertEqual(plan["tier"], "docs")

    def test_mode_or_removal_forces_full(self):
        self.write("docs/qa/example.md", "Evidence")
        prior = self.commit("Docs")
        (self.root / "docs/qa/example.md").chmod(0o755)
        head = self.commit("Executable")
        self.assertEqual(impact.make_plan(self.root, prior, head, "reduced", True)["required"],
                         list(impact.SUITES))
        self.git("rm", "docs/qa/example.md")
        head = self.commit("Remove")
        self.assertEqual(impact.make_plan(self.root, prior, head, "reduced", True)["tier"], "full")


def item(n, deps=(), blocked=False):
    return {"number": n, "state": "open", "title": f"Issue {n}",
            "body": "## Dependencies\n" + (", ".join(f"#{d}" for d in deps) or "None"),
            "labels": [{"name": x} for x in ("ready", "priority:1", *(("blocked",) if blocked else ()))]}


class MemberTests(unittest.TestCase):
    def setup_members(self):
        items = {2: item(2), 3: item(3, (2,)), 4: item(4, (3,))}
        marker = "a" * 40
        data = {"priority": "priority:1", "members": [{"issue": n, "digest": batch.digest(i)}
                                                    for n, i in items.items()]}
        refs = {f"git/ref/heads/agent/issue-{n}": {"ref": f"refs/heads/agent/issue-{n}",
                                                    "object": {"sha": marker}} for n in items}

        def request(path):
            if path.startswith("issues/"):
                return items[int(path.rsplit("/", 1)[1])]
            return refs[path]

        fake = SimpleNamespace(api=request, branch=agent.branch, completed=agent.completed,
                               dependencies=agent.dependencies, REPO=agent.REPO,
                               delivery=SimpleNamespace(open_pull=Mock(return_value=None)))
        return fake, data, items, refs, marker

    def test_internal_dependency_prefix_and_blocked_suffix(self):
        fake, data, items, _, marker = self.setup_members()
        batch.verify_members(fake, marker, data, [2, 3, 4])
        items[3] = item(3, (2,), blocked=True)
        batch.verify_members(fake, marker, data, [2])
        for selected in ([2, 3], [2, 4], [3], []):
            with self.assertRaises(ValueError):
                batch.verify_members(fake, marker, data, selected)

    def test_changed_requirement_lost_claim_and_individual_pr(self):
        fake, data, items, refs, marker = self.setup_members()
        items[2]["body"] += "\n\n## Requirements\nNew policy"
        with self.assertRaisesRegex(ValueError, "requirements changed"):
            batch.verify_members(fake, marker, data, [2])
        items[2] = item(2)
        refs["git/ref/heads/agent/issue-2"]["object"]["sha"] = "b" * 40
        with self.assertRaisesRegex(ValueError, "reservation lost"):
            batch.verify_members(fake, marker, data, [2])
        refs["git/ref/heads/agent/issue-2"]["object"]["sha"] = marker
        fake.delivery.open_pull.return_value = {"number": 42}
        with self.assertRaises(ValueError):
            batch.verify_members(fake, marker, data, [2])

    def test_exact_closing_set_and_per_member_evidence(self):
        body = "## Outcome\nDelivered\n## Verification\n### #2\nPass\n### #3\nPass\n## Review\nReviewed\nCloses #2\nCloses #3\n"
        batch.validate_body(body, [2, 3])
        for bad in (body + "Closes #4\n", body.replace("### #3", "### #9"), body + "Fixes #2\n"):
            with self.assertRaises(ValueError):
                batch.validate_body(bad, [2, 3])
        links = {"totalCount": 2, "nodes": [{"number": n, "repository": {"nameWithOwner": agent.REPO}} for n in (2, 3)]}
        self.assertTrue(batch.exact_links(links, [2, 3], agent.REPO))
        self.assertFalse(batch.exact_links(links, [2, 4], agent.REPO))
        links["nodes"][1]["repository"]["nameWithOwner"] = "other/repo"
        self.assertFalse(batch.exact_links(links, [2, 3], agent.REPO))


class ImpactTests(unittest.TestCase):
    def raw(self, *paths):
        return overlap.proposed_diff(list(paths))

    def test_mixed_ui_domain_union_but_full_for_unknown(self):
        tier, checks, _ = impact.classify(self.raw("apps/web/src/studio-ai-chat.css", impact.STUDIO_TEMPLATE))
        self.assertEqual(tier, "domain")
        self.assertIn("api", checks)
        self.assertIn("player-errors", checks)
        for path in ("package-lock.json", "factory/ci_impact.py", ".github/workflows/factory.yml",
                     "packages/contracts/src/rulebook-claim.ts", "apps/api/test/fixture.mjs",
                     "apps/api/src/auth-http.ts", "apps/api/src/midtrans-adapter.ts",
                     "apps/api/src/claim-engine/claim-team-match.ts", "unknown.generated"):
            with self.subTest(path=path):
                self.assertEqual(impact.classify(self.raw("docs/qa/test.md", path))[1], list(impact.SUITES))

    def test_renames_and_malformed_diff_fail_closed(self):
        for raw in (b"", b"garbage", b":100644 000000 123 456 D\0docs/qa/x.md\0",
                    b":100644 100644 123 456 R100\0docs/qa/x.md\0docs/qa/y.md\0"):
            self.assertEqual(impact.classify(raw)[0], "full")

    def test_ledger_fails_on_missing_failed_skipped_or_stale(self):
        plan = {"head": "a", "required": ["install", "build"]}
        good = {"plan": plan, "checks": [{"name": n, "exit_code": 0} for n in plan["required"]]}
        impact.validate_ledger(plan, good)
        for ledger in ({"plan": plan, "checks": good["checks"][:1]},
                       {"plan": plan, "checks": [{"name": "install", "exit_code": 0}, {"name": "build"}]},
                       {"plan": plan, "checks": [{"name": "install", "exit_code": 1}, {"name": "build", "exit_code": 0}]},
                       {**good, "plan": {**plan, "head": "old"}}):
            with self.assertRaises(ValueError):
                impact.validate_ledger(plan, ledger)

    def test_overlap_only_known_disjoint_scopes(self):
        self.assertEqual(overlap.independence(self.raw("docs/qa/test.md"), ["apps/web/src/studio-ai-chat.css"])["waiting_tier"], "docs")
        for raw, proposed in ((self.raw("docs/qa/test.md"), ["docs/qa/test.md"]),
                              (self.raw("apps/web/src/studio-ai-chat.css"), ["apps/web/src/studio-workspace.css"]),
                              (self.raw("apps/api/src/auth-http.ts"), ["docs/qa/test.md"]),
                              (self.raw("docs/qa/test.md"), ["factory/agent.py"])):
            with self.assertRaises(ValueError):
                overlap.independence(raw, proposed)

    def test_waiting_run_must_be_current_and_pending(self):
        pull = {"number": 12, "head": {"ref": "agent/issue-5"}}
        run = {"id": 1, "run_attempt": 1, "path": agent.FLOW, "head_branch": "agent/issue-5",
               "head_repository": {"full_name": agent.REPO}, "status": "in_progress",
               "pull_requests": [{"number": 12, "base": {"sha": "b"}, "head": {"sha": "h"}}]}
        fake = SimpleNamespace(pages=lambda *_: [run], FLOW=agent.FLOW, REPO=agent.REPO,
                               tested_revision=agent.tested_revision)
        self.assertEqual(overlap.pending_run(fake, pull, "b", "h"), 1)
        with self.assertRaises(ValueError):
            overlap.pending_run(fake, pull, "new", "h")
        run["status"] = "completed"
        with self.assertRaises(ValueError):
            overlap.pending_run(fake, pull, "b", "h")


if __name__ == "__main__":
    unittest.main()
