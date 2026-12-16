import hashlib
import tempfile
import unittest
from pathlib import Path
from verify_release import verify_artifact, verify_run

REV = "a" * 40
ID = "sha256:" + "b" * 64
REPO = "alvintriseptia/kelana-ria"


class VerifyRelease(unittest.TestCase):
    def test_workflow_provenance(self):
        valid = dict(head_sha=REV, path=".github/workflows/release-image.yml",
                     head_branch="main", event="push", status="completed",
                     conclusion="success", head_repository={"full_name": REPO})
        self.assertEqual(verify_run(valid, REPO), REV)
        for invalid in [
            {"event": "pull_request"}, {"conclusion": "failure"},
            {"head_branch": "feature"}, {"path": ".github/workflows/other.yml"},
            {"head_repository": {"full_name": "other/repo"}}, {"status": "in_progress"},
            {"head_sha": "bad"},
        ]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                verify_run({**valid, **invalid}, REPO)

    def test_artifact(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            archive = d / "kelana-ria-image.tar.gz"
            archive.write_bytes(b"synthetic")
            manifest = d / "release.txt"
            manifest.write_text(f"revision={REV}\nimage=kelana-ria:{REV}\nimage_id={ID}\n")
            checksum = d / "SHA256SUMS"
            checksum.write_text(hashlib.sha256(archive.read_bytes()).hexdigest() + "  " + archive.name + "\n")
            self.assertEqual(verify_artifact(d, REV), ID)
            with self.assertRaises(ValueError):
                verify_artifact(d, "c" * 40)
            archive.write_bytes(b"tampered")
            with self.assertRaises(ValueError):
                verify_artifact(d, REV)
            archive.write_bytes(b"synthetic")
            checksum.write_text("0" * 64 + "  ../../bad\n")
            with self.assertRaises(ValueError):
                verify_artifact(d, REV)


if __name__ == "__main__":
    unittest.main()
