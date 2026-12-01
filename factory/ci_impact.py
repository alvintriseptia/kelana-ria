"""Conservative CI impact plan and exact execution ledger.

The default remains shadow/full. Opt-in reduction only uses a trusted base
policy and a narrowly allowlisted diff. Unknown paths always run full.
"""
import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

SUITES = ("install", "build", "api", "provider", "chromium", "pwa", "seek",
          "seek-mode", "claim", "player-errors", "studio", "release")
COMMANDS = {
    "install": ["npm", "ci"],
    "build": ["npm", "run", "build"],
    "api": ["npm", "test", "--workspace", "@kelana-ria/api"],
    "provider": ["npm", "run", "capture:integration", "--workspace", "@kelana-ria/api"],
    "chromium": ["npx", "--no-install", "playwright", "install", "--with-deps", "--no-shell", "chromium"],
    **{key: ["npm", "run", script, "--workspace", "@kelana-ria/web"]
       for key, script in zip(SUITES[5:], ("qa", "qa:rulebook-seek", "qa:seek-mode", "qa:rulebook-claim",
                                         "qa:player-errors", "qa:rulebook-studio", "qa:release"))},
}
DOC = re.compile(r"docs/(?:qa|guides)/[a-z0-9][a-z0-9-]*\.md")
# Explicitly scoped surfaces only. Shared CSS, arbitrary TypeScript, security,
# provider adapters, manifests, tests, tooling and fixtures are not allowlisted.
STUDIO_CSS = {"apps/web/src/studio-ai-chat.css", "apps/web/src/studio-workspace.css"}
STUDIO_TEMPLATE = "apps/api/src/studio-ai-templates.ts"
SHA = re.compile(r"[0-9a-f]{40}")


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args])


def classify(raw):
    entries = raw.split(b"\0")
    if not raw or entries[-1] != b"" or (len(entries) - 1) % 2:
        return "full", list(SUITES), ["empty or invalid diff"]
    checks = set()
    kinds = set()
    reasons = []
    for meta, path in zip(entries[0:-1:2], entries[1:-1:2]):
        try:
            old, new, _, _, status = meta.decode("ascii").lstrip(":").split()
            name = path.decode("utf-8")
        except (UnicodeError, ValueError):
            return "full", list(SUITES), ["unrecognized diff entry"]
        if old not in ("000000", "100644") or new != "100644" or status not in ("A", "M"):
            return "full", list(SUITES), ["nonregular file, removal or unsupported status"]
        if DOC.fullmatch(name):
            kinds.add("docs")
        elif name in STUDIO_CSS and status == "M":
            kinds.add("ui")
            checks.update(("install", "build", "chromium", "pwa", "studio", "player-errors"))
        elif name == STUDIO_TEMPLATE and status == "M":
            kinds.add("domain")
            checks.update(("install", "build", "api", "provider", "chromium", "pwa", "studio"))
        else:
            return "full", list(SUITES), [f"unclassified or protected path: {name}"]
        reasons.append(f"{name}: {status}")
    # Only narrowly scoped documentation reduction is initially eligible.
    # Other suggestions are shadow evidence until an explicit policy revision.
    tier = "domain" if "domain" in kinds else "ui" if "ui" in kinds else "docs"
    return tier, [name for name in SUITES if name in checks], reasons


def make_plan(root, base, head, mode, trusted):
    if not SHA.fullmatch(base) or not SHA.fullmatch(head):
        raise ValueError("Invalid exact revision")
    # Diff the actual PR base and head, not untrusted descriptions or labels.
    raw = git(root, "diff", "--raw", "--no-renames", "-z", base, head)
    tier, suggested, reasons = classify(raw)
    checkout = git(root, "rev-parse", "HEAD").decode().strip()
    parents = git(root, "show", "-s", "--format=%P", checkout).decode().split()
    if checkout != head and parents != [base, head]:
        raise ValueError("Checkout is neither exact head nor expected PR merge revision")
    enabled = mode == "reduced" and trusted and tier == "docs"
    return {"base": base, "head": head, "checkout": checkout,
            "diff_sha256": hashlib.sha256(raw).hexdigest(),
            "policy_sha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            "mode": "reduced" if enabled else "shadow-full", "tier": tier,
            "reasons": reasons, "suggested": suggested,
            "required": suggested if enabled else list(SUITES)}


def validate_ledger(plan, ledger):
    if (ledger.get("plan") != plan
            or not isinstance(ledger.get("checks"), list)
            or [row.get("name") for row in ledger["checks"]] != plan["required"]
            or any(row.get("exit_code") != 0 for row in ledger["checks"])):
        raise ValueError("Missing, failed, stale or unexpected required suite evidence")


def run(root, plan, output):
    ledger = {"plan": plan, "checks": []}
    output.write_text(json.dumps(ledger, indent=2))
    for name in plan["required"]:
        print(f"::group::Required suite: {name}", flush=True)
        result = subprocess.run(COMMANDS[name], cwd=root)
        ledger["checks"].append({"name": name, "exit_code": result.returncode})
        output.write_text(json.dumps(ledger, indent=2))
        print("::endgroup::", flush=True)
        if result.returncode:
            raise ValueError(f"Required suite {name} failed")
    validate_ledger(plan, ledger)
    if git(root, "rev-parse", "HEAD").decode().strip() != plan["checkout"]:
        raise ValueError("Checkout changed while verifying")
    print(json.dumps(ledger, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--base", required=True)
    parser.add_argument("--head", required=True)
    parser.add_argument("--mode", choices=("shadow", "reduced"), default="shadow")
    parser.add_argument("--trusted-base-policy", action="store_true")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    plan = make_plan(args.root, args.base, args.head, args.mode, args.trusted_base_policy)
    print(json.dumps(plan, indent=2), flush=True)
    run(args.root, plan, args.output)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        sys.exit(str(exc))
