"""Advisory one-extra-batch overlap check; never claims, pushes or merges."""
import json
import re

import batch_delivery
import batch_plan
import ci_impact
import delivery


def proposed_diff(paths):
    if not paths or len(set(paths)) != len(paths):
        raise ValueError("Declare distinct expected changed paths")
    return b"".join(b":100644 100644 0000000 1111111 M\0" + path.encode() + b"\0" for path in paths)


def independence(waiting_raw, proposed_paths):
    left, _, _ = ci_impact.classify(waiting_raw)
    right, _, _ = ci_impact.classify(proposed_diff(proposed_paths))
    # All UI/domain allowlist entries share Studio; do not infer independence
    # from two different filenames in the same subsystem.
    if "full" in (left, right) or (left != "docs" and right != "docs"):
        raise ValueError("Unknown or overlapping runtime risk; finish the first PR")
    left_paths = set(waiting_raw.split(b"\0")[1:-1:2])
    if left_paths & {p.encode() for p in proposed_paths}:
        raise ValueError("Overlapping changed paths; finish the first PR")
    return {"waiting_tier": left, "prospective_tier": right,
            "advisory": "Reassess actual second diff and scope before publishing; one extra worktree only"}


def pending_run(agent, pull, base, head):
    runs = [r for r in agent.pages(f"actions/runs?head_sha={head}&event=pull_request", "workflow_runs")
            if r.get("path") == agent.FLOW and r.get("head_branch") == pull["head"]["ref"]
            and (r.get("head_repository") or {}).get("full_name") == agent.REPO
            and agent.tested_revision(r, pull["number"], head, base)]
    if not runs:
        raise ValueError("No exact-base/head CI run")
    run = max(runs, key=lambda r: (r["id"], r["run_attempt"]))
    if run.get("status") not in {"queued", "in_progress", "requested", "waiting", "pending"}:
        raise ValueError("CI finished; handle the result before starting another batch")
    return run["id"]


def assess(root, agent, args):
    base = agent.current_main(root)
    pull = agent.api(f"pulls/{args.waiting_pr}")
    branch = pull["head"]["ref"]
    if (pull["state"] != "open" or pull.get("draft") or pull["base"]["ref"] != "main"
            or pull["base"]["sha"] != base or pull["head"]["repo"]["full_name"] != agent.REPO
            or pull["head"]["sha"] != args.waiting_head
            or not re.fullmatch(r"agent/(?:issue-[1-9]\d*|batch-[a-f0-9]{24})", branch)):
        raise ValueError("Expected current same-repository Factory PR")
    if batch_delivery.remote_head(agent, branch) != args.waiting_head:
        raise ValueError("Waiting branch changed")
    if branch.startswith("agent/batch-"):
        _, marker, manifest = batch_delivery.read_manifest(agent, branch.removeprefix("agent/batch-"))
        selected = [n for n in batch_delivery.issue_numbers(manifest)
                    if re.search(rf"(?m)^Closes #{n}[ \t]*$", pull["body"] or "")]
        batch_delivery.verify_members(agent, marker, manifest, selected)
        batch_delivery.validate_body(pull["body"], selected)
    else:
        selected = [int(branch.rsplit("-", 1)[1])]
        delivery.require_ready(agent.api, selected[0], agent.dependencies)
        delivery.validate_pr_body(pull["body"], selected[0])
    if not batch_delivery.exact_links(agent.closing_issues(pull["number"]), selected, agent.REPO):
        raise ValueError("Waiting PR member links changed")
    # Conservative global PR guard; existing other agent PRs mean no overlap.
    others = [p["number"] for p in agent.pages("pulls?state=open&base=main")
              if p["number"] != pull["number"] and p["head"]["ref"].startswith("agent/")]
    if others:
        raise ValueError("Other Factory PRs open; keep sequential delivery")
    run = pending_run(agent, pull, base, args.waiting_head)
    delivery.git(root, "fetch", "--no-tags", batch_delivery.remote(agent), f"refs/heads/{branch}")
    if (delivery.git_text(root, "rev-parse", "FETCH_HEAD") != args.waiting_head
            or not delivery.ancestry(root, base, args.waiting_head)):
        raise ValueError("Waiting branch is stale")
    raw = delivery.git(root, "diff", "--raw", "--no-renames", "-z", base, args.waiting_head)
    preview = batch_plan.collect(agent, args.numbers, args.domain, args.rationale, base)
    if set(args.numbers) & set(selected):
        raise ValueError("Waiting batch members cannot be selected")
    result = independence(raw, args.path)
    if (agent.api("git/ref/heads/main")["object"]["sha"] != base
            or batch_delivery.remote_head(agent, branch) != args.waiting_head):
        raise ValueError("Main or waiting head changed")
    pending_run(agent, pull, base, args.waiting_head)
    return {**result, "kind": "advisory-only", "waiting_pr": pull["number"], "run": run,
            "waiting_head": args.waiting_head, "next": preview,
            "required": "Keep second work private until first resolved. Reconcile current main and rerun exact-head/base CI; never reuse stale CI."}


def register(commands):
    sub = commands.add_parser("overlap-plan", help="Assess one optional independent batch while CI waits")
    sub.add_argument("numbers", type=int, nargs="+")
    sub.add_argument("--waiting-pr", type=int, required=True)
    sub.add_argument("--waiting-head", required=True)
    sub.add_argument("--domain", required=True)
    sub.add_argument("--rationale", required=True)
    sub.add_argument("--path", action="append", required=True)
    sub.add_argument("--confirm-single-coordinator", action="store_true", required=True)


def dispatch(args, root, agent):
    if args.command != "overlap-plan":
        return False
    print(json.dumps(assess(root, agent, args), indent=2))
    return True
