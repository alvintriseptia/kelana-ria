import posixpath
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import agent
import context_packet as cp

ROOT = Path(__file__).resolve().parent.parent


def sample(**fields):
    return {"number": 8, "state": "open", "title": "Studio map editor",
            "body": "## Outcome\n\nAdd Studio MapLibre editing.\n\n## Dependencies\n\n#233\n\n## Verification\n\nRun browser tests.",
            "updated_at": "2026-01-02T00:00:00Z", **fields}


class ContextTests(unittest.TestCase):
    def test_deterministic_multi_domain_packet_preserves_constraints(self):
        index = cp.Index(ROOT, "HEAD")
        issue = sample()
        evidence = [{"number": 233, "status": "closed", "state_reason": "completed"}]
        args = (index, issue, [233], evidence, index.sha, index.sha)
        first = cp.build_packet(*args, limit=4)
        self.assertEqual(first, cp.build_packet(*args, limit=4))
        self.assertEqual(first["issue"]["body"], issue["body"])
        self.assertEqual(first["dependencies"], [233])
        self.assertEqual(first["dependency_evidence"], evidence)
        self.assertEqual(first["domains"], ["map", "studio"])
        self.assertIn("AGENTS.md", first["required_guidance"])
        self.assertIn(".agents/skills/mobile-pwa/SKILL.md", first["required_guidance"])
        self.assertEqual({item["domain"] for item in first["source_and_test_hints"]}, {"map", "studio"})
        self.assertEqual(len(first["source_and_test_hints"]), 4)
        self.assertGreater(first["additional_index_matches"], 0)
        self.assertIn("8.1", {item.get("section") for item in first["prd_pointers"]})
        self.assertIn("A28", {item.get("scenario") for item in first["prd_pointers"]})
        self.assertIn(8, {item.get("issue") for item in first["prd_pointers"]})
        self.assertEqual(cp.build_packet(*args, limit=0)["source_and_test_hints"], [])

    def test_design_skills_are_selective_and_revision_pinned(self):
        index = cp.Index(ROOT, "HEAD")
        cases = (
            ("Studio UI redesign", "Improve visual hierarchy and layout.",
             {cp.DESIGN, cp.VISUAL}),
            ("Card reveal animation", "Choreograph gameplay reward feedback.",
             {cp.DESIGN, cp.INTERACTION, cp.CHOREOGRAPHY}),
            ("Game UI visual review", "Audit HUD and screenshots.",
             {cp.DESIGN, cp.VISUAL}),
            ("Studio sheet animation", "Polish drawer motion.",
             {cp.DESIGN, cp.INTERACTION}),
            ("Fix Studio copy", "Correct one button label.", set()),
            ("API contract validation", "Validate provider response.",
             set()),
        )
        candidates = {cp.DESIGN, cp.VISUAL, cp.INTERACTION, cp.CHOREOGRAPHY}
        for title, outcome, expected in cases:
            with self.subTest(title=title):
                issue = sample(title=title, body=f"## Outcome\n{outcome}\n\n"
                               "## Dependencies\nNone\n\n## Requirements\n"
                               "Preserve card animation and visual design regressions.")
                args = (index, issue, [], [], index.sha, index.sha)
                packet = cp.build_packet(*args, limit=0)
                self.assertEqual(packet, cp.build_packet(*args, limit=0))
                actual = {s for s in candidates if cp.SKILLS + s in packet["required_guidance"]}
                self.assertEqual(actual, expected)
                pointers = packet["design_pointers"]
                reuse_path = "docs/design-system/reuse.md"
                self.assertEqual(reuse_path in pointers, cp.DESIGN in expected)
                for pointer in pointers:
                    self.assertIn(pointer.partition("#")[0], index.paths)
                sections = [p.partition("#")[2] for p in pointers if "#" in p]
                if title == "Card reveal animation":
                    self.assertEqual(sections, ["gameplay", "motion-and-feedback"])
                elif title == "Studio UI redesign":
                    self.assertEqual(sections, ["foundations"])
                elif title == "API contract validation":
                    self.assertEqual(sections, [])

                self.assertEqual(packet["issue"]["body"], issue["body"])
                for skill in expected:
                    self.assertIn(cp.SKILLS + skill, index.paths)
                    self.assertTrue(index.lines(cp.SKILLS + skill)[0].startswith("---"))
                if expected:
                    self.assertIn(cp.SKILLS + cp.MOBILE[0], packet["required_guidance"])
                else:
                    self.assertFalse(any(cp.SKILLS + s in packet["required_guidance"] for s in candidates))

    def test_design_skill_explicit_motion_domain(self):
        index = cp.Index(ROOT, "HEAD")
        issue = sample(title="Fix behavior", body="## Outcome\nFix behavior.\n## Dependencies\nNone")
        packet = cp.build_packet(index, issue, [], [], index.sha, index.sha,
                                 explicit=("motion",), limit=0)
        self.assertIn(cp.SKILLS + cp.INTERACTION, packet["required_guidance"])
        self.assertNotIn(cp.SKILLS + cp.VISUAL, packet["required_guidance"])

    def test_reuse_pointer_is_omitted_when_revision_lacks_inventory(self):
        index = cp.Index(ROOT, "HEAD")
        index.paths = tuple(path for path in index.paths if path != "docs/design-system/reuse.md")
        issue = sample(title="Game UI visual review", body="## Outcome\nAudit HUD screenshots.")
        packet = cp.build_packet(index, issue, [], [], index.sha, index.sha, limit=0)
        self.assertIn(cp.SKILLS + cp.DESIGN, packet["required_guidance"])
        self.assertEqual(packet["design_pointers"], ["docs/design-system/README.md#foundations"])

    def test_ux_skills_route_only_for_relevant_outcomes(self):
        index = cp.Index(ROOT, "HEAD")
        cases = (
            ("Studio workflow redesign", "Simplify creator navigation.",
             {cp.UX_PLANNING, cp.UX_FOUNDATIONS}),
            ("Gameplay onboarding", "Make the first player task discoverable.",
             {cp.UX_PLANNING, cp.UX_FOUNDATIONS}),
            ("UX audit of Studio", "Review usability.",
             {cp.UX_FOUNDATIONS, cp.UX_AUDIT}),
            ("Verify critical user journeys", "Replay the creator flow.",
             {cp.UX_FOUNDATIONS, cp.UX_AUDIT}),
            ("Card reveal animation", "Polish spring motion.", set()),
            ("Fix Studio copy", "Correct a button label.", set()),
            ("API contract validation", "Validate provider response.", set()),
            ("Game UI visual review", "Audit HUD screenshots.", set()),
        )
        candidates = {cp.UX_PLANNING, cp.UX_FOUNDATIONS, cp.UX_AUDIT}
        for title, outcome, expected in cases:
            with self.subTest(title=title):
                issue = sample(title=title, body=f"## Outcome\n{outcome}\n\n"
                               "## Dependencies\nNone\n\n## Requirements\n"
                               "Preserve usability, navigation and user journey verification.")
                args = (index, issue, [], [], index.sha, index.sha)
                packet = cp.build_packet(*args, limit=0)
                self.assertEqual(packet, cp.build_packet(*args, limit=0))
                actual = {s for s in candidates if cp.SKILLS + s in packet["required_guidance"]}
                self.assertEqual(actual, expected)
                self.assertEqual(packet["issue"]["body"], issue["body"])
                if expected:
                    self.assertIn(cp.SKILLS + cp.MOBILE[0], packet["required_guidance"])
                for skill in expected:
                    self.assertIn(cp.SKILLS + skill, index.paths)
                    self.assertEqual(index.lines(cp.SKILLS + skill)[0], "---")

    def test_ux_skill_metadata_licenses_and_local_links(self):
        index = cp.Index(ROOT, "HEAD")
        paths = [cp.SKILLS + skill for skill in
                 (cp.UX_PLANNING, cp.UX_FOUNDATIONS, cp.UX_AUDIT)]
        for path in paths:
            with self.subTest(path=path):
                lines = index.lines(path)
                self.assertEqual(lines[0], "---")
                self.assertEqual(lines[1], "name: " + posixpath.basename(posixpath.dirname(path)))
                self.assertTrue(lines[2].startswith("description: "))
                self.assertIn("---", lines[3:])
                license_path = posixpath.join(posixpath.dirname(path), "LICENSE.txt")
                self.assertIn("MIT License", index.lines(license_path))
                self.assertTrue(any("Copyright (c)" in line for line in index.lines(license_path)))
        paths.append(cp.SKILLS + "kelana-ria-design-system/ux-upstream.md")
        for path in paths:
            for link in re.findall(r"\]\(([^)]+)\)", "\n".join(index.lines(path))):
                if link.startswith(("https://", "http://", "#")):
                    continue
                target = posixpath.normpath(posixpath.join(posixpath.dirname(path), link.split("#")[0]))
                self.assertIn(target, index.paths, f"{path}: {link}")

    def test_ux_explicit_widening(self):
        index = cp.Index(ROOT, "HEAD")
        issue = sample(title="Fix behavior", body="## Outcome\nFix behavior.\n## Dependencies\nNone")
        packet = cp.build_packet(index, issue, [], [], index.sha, index.sha,
                                 explicit=("ux",), limit=0)
        for skill in (cp.UX_PLANNING, cp.UX_FOUNDATIONS, cp.UX_AUDIT):
            self.assertIn(cp.SKILLS + skill, packet["required_guidance"])

    def test_claim_packet_points_to_foundation_without_prototype_scenarios(self):
        index = cp.Index(ROOT, "HEAD")
        body = ("See [ownership](docs/foundation/02-claim-the-city-rulebook.md"
                "#4-ownership-and-claim-right) for C08 and C09.")
        issue = sample(title="Claim the City queue", body=body)
        report = cp.build_packet(index, issue, [], [], index.sha, index.sha, limit=0)
        pointers = report["foundation_pointers"]
        self.assertIn("4. Ownership and Claim Right", {item.get("section") for item in pointers})
        self.assertEqual({"C08", "C09"}, {item["scenario"] for item in pointers if "scenario" in item})
        for pointer in pointers:
            self.assertLessEqual(pointer["line"], len(index.lines(pointer["path"])))
        self.assertFalse({"A08", "A09", "A10"} & {item.get("scenario") for item in report["prd_pointers"]})

    def test_strict_dependencies_before_indexing_and_unavailable_evidence(self):
        fake = {"issues/8": sample(), "git/ref/heads/main": {"object": {"sha": "a" * 40}}}
        def request(path):
            if path == "issues/233":
                raise agent.ApiError("HTTP 404")
            return fake[path]
        report = cp.collect_packet(ROOT, 8, "HEAD", [], 0, request, agent.dependencies)
        self.assertEqual(report["dependency_evidence"][0]["status"], "unavailable")
        fake["issues/8"] = sample(body="## Dependencies\n\nPending.")
        with self.assertRaisesRegex(ValueError, "Dependencies"):
            cp.collect_packet(ROOT, 8, "HEAD", [], 0, request, agent.dependencies)

    def test_long_issue_body_survives_optional_limit_and_controls_are_removed(self):
        body = sample()["body"] + "\nLong requirement. " * 1600 + "\x1b[31m\u202E"
        index = cp.Index(ROOT, "HEAD")
        report = cp.build_packet(index, sample(body=body), [233], [], index.sha, index.sha, limit=0)
        self.assertIn("Long requirement.", report["issue"]["body"])
        self.assertEqual(report["issue"]["removed_control_characters"], 2)
        self.assertGreater(len(report["issue"]["body"]), 12800)
        self.assertNotIn("\x1b", report["issue"]["body"])
        self.assertNotIn("\u202E", report["issue"]["body"])

    def test_index_follows_pinned_commit_after_tracking_changes(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            def git(*args):
                return subprocess.check_output(["git", "-C", temp, "-c", "user.name=Factory Test",
                                                "-c", "user.email=factory@example.invalid", *args])
            git("init", "-q")
            git("commit", "--allow-empty", "-qm", "baseline")
            old = cp.Index(root, "HEAD")
            path = root / "apps/web/src/board-map.ts"
            path.parent.mkdir(parents=True)
            path.write_text("export function mountBoard() {}\n")
            git("add", "apps")
            git("commit", "-qm", "map symbol")
            new = cp.Index(root, "HEAD")
            self.assertNotEqual(old.sha, new.sha)
            self.assertIsNone(cp.local_base(root, new.sha, "a" * 40))
            self.assertEqual(cp.local_base(root, new.sha, old.sha), old.sha)
            self.assertEqual(cp.Index(root, old.sha).candidates("map"), [])
            self.assertEqual(new.candidates("map"), ["apps/web/src/board-map.ts"])
            self.assertEqual(new.symbols("apps/web/src/board-map.ts"), [{"name": "mountBoard", "line": 1}])
            report = cp.handoff(root, 234, "interrupted", new.sha, old.sha, ["Keep agent/issue-234"],
                                ["Check by user@example.invalid"], ["Bearer ghp_testcredential"], ["map"])
            self.assertEqual(report["head_sha"], new.sha)
            self.assertEqual(report["changed_paths"], ["apps/web/src/board-map.ts"])
            self.assertNotIn("user@example.invalid", str(report))
            self.assertNotIn("ghp_testcredential", str(report))
            self.assertIn("[redacted]", str(report))
            with self.assertRaises(ValueError):
                cp.short_notes(["x" * 181])


if __name__ == "__main__":
    unittest.main()
