"""Validate source workflow metadata and the exact saved Docker image manifest."""
import hashlib
import json
import re
import sys
from pathlib import Path

SHA = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"[0-9a-f]{64}")


def verify_run(data, repository):
    revision = data.get("head_sha", "")
    if not (
        isinstance(revision, str) and SHA.fullmatch(revision)
        and data.get("path") == ".github/workflows/release-image.yml"
        and data.get("head_branch") == "main"
        and data.get("event") == "push"
        and data.get("status") == "completed"
        and data.get("conclusion") == "success"
        and data.get("head_repository", {}).get("full_name") == repository
    ):
        raise ValueError("Expected successful Release image workflow from this repository's main branch")
    return revision


def verify_artifact(folder, revision):
    if not SHA.fullmatch(revision):
        raise ValueError("Invalid release revision")
    lines = (folder / "release.txt").read_text().splitlines()
    if len(lines) != 3 or lines[0] != f"revision={revision}" or lines[1] != f"image=kelana-ria:{revision}":
        raise ValueError("Unexpected release manifest")
    if not re.fullmatch(r"image_id=sha256:[0-9a-f]{64}", lines[2]):
        raise ValueError("Invalid image ID")
    name = "kelana-ria-image.tar.gz"
    checksum = (folder / "SHA256SUMS").read_text().split()
    if len(checksum) != 2 or not DIGEST.fullmatch(checksum[0]) or checksum[1] != name:
        raise ValueError("Invalid archive checksum manifest")
    with (folder / name).open("rb") as archive:
        if hashlib.file_digest(archive, "sha256").hexdigest() != checksum[0]:
            raise ValueError("Archive checksum mismatch")
    return lines[2].removeprefix("image_id=")


def main():
    mode, source, expected = sys.argv[1:]
    if mode == "run":
        print(verify_run(json.loads(Path(source).read_text()), expected))
    elif mode == "artifact":
        print(verify_artifact(Path(source), expected))
    else:
        raise ValueError("Unknown verification mode")


if __name__ == "__main__":
    main()
