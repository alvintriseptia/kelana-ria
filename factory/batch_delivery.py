"""Opt-in batch delivery. Remote refs are reservations, never completion evidence."""
import hashlib
import json
import re
import subprocess
import uuid
from pathlib import Path
from urllib.parse import urlencode

import batch_plan
import delivery

PREFIX = "Factory batch reservation v1 "
ID = re.compile(r"[a-f0-9]{24}")
SHA = re.compile(r"[a-f0-9]{40}")


def names(batch_id):
    if not ID.fullmatch(batch_id):
        raise ValueError("Invalid batch identity")
    return f"agent/batch-{batch_id}", f"agent/batch-manifest-{batch_id}"


def digest(issue):
    return hashlib.sha256(json.dumps([issue.get("title"), issue.get("body")],
                                     ensure_ascii=False).encode()).hexdigest()


def remote_head(agent, branch):
    row = agent.api(f"git/ref/heads/{branch}")
    sha = row.get("object", {}).get("sha", "")
    if row.get("ref") != f"refs/heads/{branch}" or not SHA.fullmatch(sha):
        raise ValueError("Unexpected remote ref")
    return sha


def remote(agent):
    return f"https://github.com/{agent.REPO}.git"


def manifest_from_message(message, batch_id):
    names(batch_id)
    if not message.startswith(PREFIX):
        raise ValueError("Not a Factory reservation")
    data = json.loads(message[len(PREFIX):])
    if (data.get("id") != batch_id or data.get("version") != 1
            or not SHA.fullmatch(data.get("base", ""))):
        raise ValueError("Invalid batch manifest")
    members = data.get("members", [])
    numbers = [row["issue"] for row in members]
    if (not 2 <= len(numbers) <= batch_plan.MAX_MEMBERS or len(set(numbers)) != len(numbers)
            or any(type(n) is not int or n <= 0 for n in numbers)
            or any(not re.fullmatch(r"[a-f0-9]{64}", row.get("digest", "")) for row in members)):
        raise ValueError("Invalid member list")
    return data


def is_reservation(root, revision):
    return delivery.git_text(root, "show", "-s", "--format=%s", revision).startswith(PREFIX)


def assert_single(root, revision):
    if is_reservation(root, revision):
        raise ValueError("This issue is reserved by a batch. Use batch-prepare, not single prepare/publish.")


def create_refs(root, url, marker, branches):
    """One server-side atomic push, explicit absent-ref leases. No unsafe fallback."""
    refs = [f"refs/heads/{branch}" for branch in branches]
    delivery.git(root, "push", "--atomic", *[f"--force-with-lease={ref}:" for ref in refs],
                 url, *[f"{marker}:{ref}" for ref in refs])


def read_manifest(agent, batch_id):
    branch, anchor = names(batch_id)
    marker = remote_head(agent, anchor)
    commit = agent.api(f"git/commits/{marker}")
    data = manifest_from_message(commit["message"], batch_id)
    parent = agent.api(f"git/commits/{data['base']}")
    if ([p["sha"] for p in commit["parents"]] != [data["base"]]
            or commit["tree"]["sha"] != parent["tree"]["sha"]):
        raise ValueError("Reservation marker is not an empty commit on its declared base")
    return branch, marker, data


def issue_numbers(data):
    return [row["issue"] for row in data["members"]]


def verify_members(agent, marker, data, selected):
    selected = list(selected)
    all_members = issue_numbers(data)
    if not selected or selected != all_members[:len(selected)]:
        raise ValueError("Only a nonempty dependency-ordered prefix may be delivered")
    items = {row["issue"]: row for row in data["members"]}
    internal = set()
    for n in selected:
        item = agent.api(f"issues/{n}")
        tags = batch_plan.labels(item)
        if (item.get("state") != "open" or "pull_request" in item
                or "ready" not in tags or "blocked" in tags or data["priority"] not in tags):
            raise ValueError(f"#{n}: no longer ready in this batch")
        if digest(item) != items[n]["digest"]:
            raise ValueError(f"#{n}: requirements changed; stop and replan")
        if remote_head(agent, agent.branch(n)) != marker or agent.delivery.open_pull(agent.api, agent.REPO, n):
            raise ValueError(f"#{n}: reservation lost or individual PR exists")
        for dep in agent.dependencies(item["body"]):
            if dep not in internal and not agent.completed(agent.api(f"issues/{dep}")):
                raise ValueError(f"#{n}: incomplete dependency #{dep}")
        internal.add(n)


def reserve(root, agent, args):
    base = agent.current_main(root)
    preview = batch_plan.collect(agent, args.numbers, args.domain, args.rationale, base)
    batch_id = uuid.uuid4().hex[:24]
    branch, anchor = names(batch_id)
    data = {"version": 1, "id": batch_id, "base": base, "priority": preview["priority"],
            "domain": preview["domain"], "members": []}
    for row in preview["members"]:
        n = row["issue"]
        item = agent.api(f"issues/{n}")
        if item.get("updated_at") != row.get("updated_at"):
            raise ValueError(f"#{n}: issue changed since preview")
        if re.search(r"OWNER RELEASE GATE|HUMAN/FIELD GATE|OWNER /|HUMAN /|go/no-go|merchant eligibility",
                     item.get("title", "") + "\n" + item.get("body", ""), re.I):
            raise ValueError(f"#{n}: external/owner gate cannot be batched")
        data["members"].append({"issue": n, "digest": digest(item)})
    marker = delivery.git_text(root, "commit-tree", f"{base}^{{tree}}", "-p", base,
                               "-m", PREFIX + json.dumps(data, sort_keys=True, separators=(",", ":")))
    branches = [anchor, branch, *[agent.branch(n) for n in issue_numbers(data)]]
    # Print identity before the push so a lost response is recoverable via batch-status.
    print(json.dumps({"batch": batch_id, "marker": marker, "expected_refs": branches}), flush=True)
    if agent.api("git/ref/heads/main")["object"]["sha"] != base:
        raise ValueError("Main advanced before claim")
    create_refs(root, remote(agent), marker, branches)
    if any(remote_head(agent, ref) != marker for ref in branches):
        raise ValueError("Reservation uncertain; stop, inspect exact refs, never overwrite or delete another claim")
    verify_members(agent, marker, data, issue_numbers(data))
    return {"batch": batch_id, "status": "reserved", "members": issue_numbers(data)}


def prepare(root, agent, batch_id, through=None):
    base = agent.current_main(root)
    branch, marker, data = read_manifest(agent, batch_id)
    members = issue_numbers(data)
    if through is not None and through not in members:
        raise ValueError("Unknown prefix member")
    selected = members if through is None else members[:members.index(through) + 1]
    verify_members(agent, marker, data, selected)
    head = remote_head(agent, branch)
    delivery.git(root, "fetch", "--no-tags", remote(agent), f"refs/heads/{branch}")
    if (delivery.git_text(root, "rev-parse", "FETCH_HEAD") != head
            or remote_head(agent, branch) != head or not delivery.ancestry(root, marker, head)
            or agent.api("git/ref/heads/main")["object"]["sha"] != base):
        raise ValueError("Ref or base changed; stop and refresh")
    path = delivery.worktree_for(root, branch)
    local = delivery.git_text(root, "for-each-ref", "--format=%(objectname)", f"refs/heads/{branch}")
    if local and not (delivery.ancestry(root, local, head) or delivery.ancestry(root, head, local)):
        raise ValueError("Local/remote batch history diverged; retain both")
    if path is None:
        path = Path(root).parent / f"kelana-batch-{batch_id}"
        if path.exists() or path.is_symlink():
            raise ValueError("Expected worktree path already exists")
        argv = [str(path), branch] if local else ["--no-track", "-b", branch, str(path), head]
        delivery.git(root, "worktree", "add", "--quiet", *argv)
    if delivery.git(path, "status", "--porcelain"):
        raise ValueError("Dirty batch worktree; preserve it and resume explicitly")
    current = delivery.git_text(path, "rev-parse", "HEAD")
    if current != head and delivery.ancestry(root, current, head):
        delivery.git(path, "merge", "--ff-only", "--quiet", head)
        current = head
    return {"batch": batch_id, "worktree": str(path), "head": current, "base": base,
            "needs_base_update": not delivery.ancestry(root, base, current),
            "members": issue_numbers(data)}


def checkpoint_order(root, marker, head, base):
    """One checkpoint commit per issue, plus explicit merges of current main."""
    if not delivery.ancestry(root, marker, head) or not delivery.ancestry(root, base, head):
        raise ValueError("Keep marker ancestry and merge current main; do not rebase or squash batch checkpoints")
    result = []
    for sha in delivery.git_text(root, "rev-list", "--first-parent", "--reverse", f"{marker}..{head}").splitlines():
        parents = delivery.git_text(root, "show", "-s", "--format=%P", sha).split()
        if len(parents) == 2 and delivery.ancestry(root, parents[1], base):
            continue
        message = delivery.git_text(root, "show", "-s", "--format=%B", sha)
        matches = re.findall(r"(?m)^Factory-Issue: #([1-9]\d*)$", message)
        if len(parents) != 1 or len(matches) != 1:
            raise ValueError("Every implementation commit must be one explicit Factory-Issue checkpoint")
        result.append(int(matches[0]))
    if not result or len(result) != len(set(result)):
        raise ValueError("Expected one checkpoint per delivered issue")
    return result


def validate_body(body, selected):
    close_lines = re.findall(r"(?im)^\s*(?:close[sd]?|fix(?:e[sd]?)?|resolve[sd]?)\s+(\S+)[ \t]*$", body)
    if (len(close_lines) != len(selected) or set(close_lines) != {f"#{n}" for n in selected}
            or any(not re.search(rf"(?m)^Closes #{n}[ \t]*$", body) for n in selected)
            or any(not re.search(rf"(?m)^### #{n}(?:\s|$)", body) for n in selected)
            or any(not re.search(rf"(?m)^## {heading}[ \t]*$", body)
                   for heading in ("Outcome", "Verification", "Review"))):
        raise ValueError("Use exact Closes set, per-member evidence headings and full PR template")


def find_pull(agent, branch):
    query = urlencode({"state": "open", "head": f"{agent.REPO.split('/')[0]}:{branch}", "per_page": 2})
    rows = agent.api(f"pulls?{query}")
    if len(rows) > 1:
        raise ValueError("Multiple open batch PRs")
    if not rows:
        return None
    pull = rows[0]
    if (pull["head"]["ref"] != branch or pull["head"]["repo"]["full_name"] != agent.REPO
            or pull["base"]["ref"] != "main"):
        raise ValueError("Unexpected batch pull request")
    return pull


def publish(root, agent, args):
    branch, marker, data = read_manifest(agent, args.batch)
    if (delivery.git_text(root, "symbolic-ref", "--short", "HEAD") != branch
            or delivery.git(root, "status", "--porcelain")):
        raise ValueError("Publish from clean committed batch worktree")
    head = delivery.git_text(root, "rev-parse", "HEAD")
    base = agent.api("git/ref/heads/main")["object"]["sha"]
    selected = checkpoint_order(root, marker, head, base)
    verify_members(agent, marker, data, selected)
    body = args.body_file.read_text(encoding="utf-8")
    validate_body(body, selected)
    if remote_head(agent, branch) != head:
        raise ValueError("Push the exact local batch head first")
    pull = find_pull(agent, branch)
    if pull and pull["head"]["sha"] != head:
        raise ValueError("PR head changed; refresh")
    fields = {"title": args.title, "body": body}
    if pull:
        pull = agent.api(f"pulls/{pull['number']}", method="PATCH", **fields)
    else:
        pull = agent.api("pulls", method="POST", head=branch, base="main", **fields)
    if pull["head"]["sha"] != head:
        raise ValueError("Published head changed")
    return {"batch": args.batch, "pr": pull["number"], "head": head, "members": selected}


def exact_links(links, selected, repo):
    nodes = links["nodes"]
    return (links["totalCount"] == len(selected) == len(nodes)
            and all(x["repository"]["nameWithOwner"] == repo for x in nodes)
            and {x["number"] for x in nodes} == set(selected))


def check(root, agent, args):
    """Read-only merge preflight; independent review and pinned merge remain manual."""
    base = agent.current_main(root)
    branch, marker, data = read_manifest(agent, args.batch)
    pull = find_pull(agent, branch)
    if not pull or pull.get("draft") or pull["head"]["sha"] != args.reviewed_sha:
        raise ValueError("Expected non-draft PR at the independently reviewed head")
    head = args.reviewed_sha
    if pull["base"]["sha"] != base or remote_head(agent, branch) != head:
        raise ValueError("Stale batch head or main")
    delivery.git(root, "fetch", "--no-tags", remote(agent), f"refs/heads/{branch}")
    if delivery.git_text(root, "rev-parse", "FETCH_HEAD") != head:
        raise ValueError("Head changed during fetch")
    selected = checkpoint_order(root, marker, head, base)
    verify_members(agent, marker, data, selected)
    validate_body(pull["body"], selected)
    if not exact_links(agent.closing_issues(pull["number"]), selected, agent.REPO):
        raise ValueError("GitHub closing references differ from reviewed member set")
    runs = [r for r in agent.pages(f"actions/runs?head_sha={head}&event=pull_request", "workflow_runs")
            if r.get("path") == agent.FLOW and r.get("head_branch") == branch
            and agent.tested_revision(r, pull["number"], head, base)]
    if not runs:
        raise ValueError("Missing exact-base/head CI")
    run = max(runs, key=lambda r: (r["id"], r["run_attempt"]))
    jobs = list(agent.pages(f"actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs", "jobs"))
    if not agent.green(run, head, branch, jobs):
        raise ValueError("Required CI has not passed")
    review = json.loads(subprocess.check_output(["gh", "pr", "view", str(pull["number"]), "--repo", agent.REPO,
                         "--json", "reviewDecision,latestReviews,statusCheckRollup"], text=True))
    if (review["reviewDecision"] in {"CHANGES_REQUESTED", "REVIEW_REQUIRED"}
            or any(r["state"] == "CHANGES_REQUESTED" for r in review["latestReviews"])
            or not review["statusCheckRollup"]
            or any((c.get("conclusion") or c.get("state")) != "SUCCESS" for c in review["statusCheckRollup"])):
        raise ValueError("Review/checks outstanding")
    verify_members(agent, marker, data, selected)
    if (agent.api("git/ref/heads/main")["object"]["sha"] != base
            or remote_head(agent, branch) != head):
        raise ValueError("Revision advanced during preflight")
    return {"status": "preflight-passed-not-merged", "pr": pull["number"], "members": selected,
            "base": base, "head": head, "run": run["id"],
            "next": "Maintainer rechecks full diff, current base and exact links; manually squash-merge with --match-head-commit. No bypass."}


def cleanup(root, agent, args):
    agent.current_main(root)
    branch, marker, data = read_manifest(agent, args.batch)
    pull = agent.api(f"pulls/{args.pr}")
    if (not pull.get("merged") or pull["state"] != "closed" or pull["head"]["ref"] != branch
            or pull["head"]["repo"]["full_name"] != agent.REPO or pull["base"]["ref"] != "main"):
        raise ValueError("Expected merged same-repository batch PR")
    selected = [n for n in issue_numbers(data) if re.search(rf"(?m)^Closes #{n}[ \t]*$", pull["body"])]
    validate_body(pull["body"], selected)
    if not selected or selected != issue_numbers(data)[:len(selected)]:
        raise ValueError("Invalid delivered prefix")
    if not all(agent.completed(agent.api(f"issues/{n}")) for n in selected):
        raise ValueError("Linked issues are not all completed")
    path = delivery.worktree_for(root, branch)
    if path:
        if (delivery.git(path, "status", "--porcelain")
                or delivery.git_text(path, "rev-parse", "HEAD") != pull["head"]["sha"]):
            raise ValueError("Preserve dirty or different-head batch worktree")
        delivery.git(root, "worktree", "remove", str(path))
    return {"status": "removed" if path else "already-removed", "members": selected,
            "reserved_suffix": issue_numbers(data)[len(selected):]}


def release_suffix(root, agent, args):
    """Release only untouched members after prefix merge, with exact marker leases."""
    agent.current_main(root)
    branch, marker, data = read_manifest(agent, args.batch)
    pull = agent.api(f"pulls/{args.pr}")
    if (not pull.get("merged") or pull.get("state") != "closed" or pull["head"]["ref"] != branch
            or pull["head"]["repo"]["full_name"] != agent.REPO or pull["base"]["ref"] != "main"):
        raise ValueError("Expected merged batch prefix")
    selected = [n for n in issue_numbers(data) if re.search(rf"(?m)^Closes #{n}[ \t]*$", pull["body"])]
    validate_body(pull["body"], selected)
    suffix = issue_numbers(data)[len(selected):]
    if not selected or selected != issue_numbers(data)[:len(selected)] or not suffix:
        raise ValueError("Expected delivered prefix and untouched suffix")
    if not all(agent.completed(agent.api(f"issues/{n}")) for n in selected):
        raise ValueError("Prefix not completed")
    if (find_pull(agent, branch) or delivery.worktree_for(root, branch)
            or remote_head(agent, branch) != pull["head"]["sha"]):
        raise ValueError("Keep batch: active PR/worktree or later commits")
    delivery.git(root, "fetch", "--no-tags", remote(agent), f"refs/heads/{branch}")
    if delivery.git_text(root, "rev-parse", "FETCH_HEAD") != pull["head"]["sha"]:
        raise ValueError("Merged batch branch changed")
    if checkpoint_order(root, marker, pull["head"]["sha"], pull["base"]["sha"]) != selected:
        raise ValueError("Cannot prove suffix was untouched")
    refs = []
    for n in suffix:
        name = agent.branch(n)
        if (remote_head(agent, name) != marker or delivery.worktree_for(root, name)
                or delivery.git_text(root, "for-each-ref", "--format=%(objectname)", f"refs/heads/{name}")
                or agent.delivery.open_pull(agent.api, agent.REPO, n)):
            raise ValueError(f"#{n}: reservation changed or work exists")
        refs.append(f"refs/heads/{name}")
    delivery.git(root, "push", "--atomic", *[f"--force-with-lease={ref}:{marker}" for ref in refs],
                 remote(agent), *[f":{ref}" for ref in refs])
    return {"released": suffix, "preserved": selected, "batch": args.batch}


def register(commands):
    sub = commands.add_parser("batch-claim", help="Explicit engineering-only batch reservation")
    sub.add_argument("numbers", type=int, nargs="+")
    sub.add_argument("--domain", required=True)
    sub.add_argument("--rationale", required=True)
    sub.add_argument("--confirm-engineering", action="store_true", required=True)
    for name in ("batch-status", "batch-prepare", "batch-publish", "batch-check", "batch-cleanup", "batch-release-suffix"):
        sub = commands.add_parser(name)
        sub.add_argument("batch")
        if name == "batch-prepare":
            sub.add_argument("--through", type=int)
        elif name == "batch-publish":
            sub.add_argument("--title", required=True)
            sub.add_argument("--body-file", type=Path, required=True)
        elif name == "batch-check":
            sub.add_argument("--reviewed-sha", required=True)
        elif name in ("batch-cleanup", "batch-release-suffix"):
            sub.add_argument("--pr", type=int, required=True)
            if name == "batch-release-suffix":
                sub.add_argument("--confirm-stopped", action="store_true", required=True)


def dispatch(args, root, agent):
    handlers = {"batch-claim": lambda: reserve(root, agent, args),
                "batch-prepare": lambda: prepare(root, agent, args.batch, args.through),
                "batch-publish": lambda: publish(root, agent, args),
                "batch-check": lambda: check(root, agent, args),
                "batch-cleanup": lambda: cleanup(root, agent, args),
                "batch-release-suffix": lambda: release_suffix(root, agent, args)}
    if args.command == "batch-status":
        branch, marker, data = read_manifest(agent, args.batch)
        print(json.dumps({"batch": args.batch, "marker": marker, "manifest": data,
                          "head": remote_head(agent, branch),
                          "refs": {n: remote_head(agent, agent.branch(n)) for n in issue_numbers(data)}}))
        return True
    if args.command not in handlers:
        return False
    print(json.dumps(handlers[args.command](), indent=2))
    return True
