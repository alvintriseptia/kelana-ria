# Factory V3 — opt-in pilot

Issues #380–382. The V2 single-issue path remains the default. This pilot does
not approve a wider rollout or promise measured savings.

## Batch delivery
One coordinator per batch. Read every selected issue, full acceptance and
applicable skills first. Select 2–4 related engineering issues of the same
priority. Do not batch external, field, merchant, release or owner gates,
unresolved decisions, unrelated scopes or another worker's claims. Inspect risk
and shared dependencies yourself.

From a clean, current main:
```sh
python3 factory/agent.py batch-plan N M --domain studio --rationale 'Shared Studio flow'
python3 factory/agent.py batch-claim N M --domain studio --rationale 'Shared Studio flow' --confirm-engineering
python3 factory/agent.py batch-prepare BATCH_ID
```

The returned batch identity and immutable empty marker commit reserve the
numbered issue refs plus batch and manifest refs. Reservation uses one Git
atomic push with explicit absent-ref leases; if unsupported or rejected, do
not fall back to sequential writes. A lost response requires inspecting the
reported identity with batch-status and comparing each exact ref before doing
work. Never overwrite or delete an unknown claim. The local bare-Git fixture
is not proof that the actual GitHub remote accepts atomic push. Pilot only
after confirming it does.

Read each member context at the current base; reuse common guidance but do
not omit individual requirements. In the batch worktree, implement each in
dependency order, run focused checks, and commit exactly one checkpoint per
member with a standalone trailer `Factory-Issue: #N`. Keep private logs and
evidence. Do not put product secrets or private data in the manifest or PR.
If main advances, merge the new main into the batch branch, preserve marker
and checkpoint ancestry, inspect the diff and rerun required checks. Do not
rebase/squash away marker ancestry.

A blocked member stops that member and all successors. Preserve dirty or
unfinished work; never publish it. If a clean completed prefix exists, use
`batch-prepare ID --through LAST_COMPLETED` to resume only that prefix,
and publish exactly the committed prefix. Retain all original reservations
until the prefix is verified merged. If there is no deliverable prefix,
keep the batch and report the blocker for explicit maintainer recovery;
do not force-delete claims or discard work.

Push the exact batch branch. Use the full PR template and one standalone
`Closes #N` line plus a `### #N` acceptance evidence heading per completed
member. No additional closing references. From the batch worktree:
```sh
python3 factory/agent.py batch-publish ID --title TITLE --body-file BODY
```
From current clean main:
```sh
python3 factory/agent.py batch-check ID --reviewed-sha SHA
```
This is a read-only preflight, not a merge. Review the full diff independently,
check actual per-member evidence, exact closing refs, current base and head,
all required CI and review decisions again immediately before manual squash
merge pinned to reviewed head. Do not bypass repository protection. Then
refresh main, confirm all delivered issues closed as completed, and run
`batch-cleanup ID --pr PR`. An untouched suffix after verified prefix merge
may be released with `batch-release-suffix ID --pr PR --confirm-stopped`;
only unchanged marker refs with no worktrees/local branches/individual PRs
are eligible, with atomic exact-SHA leases. Dirty or divergent work remains
recoverable. No automatic release of uncertain or active reservations.

## Change-aware CI
The two required checks remain factory and workspace. Every PR runs both.
The workspace runner records base/head/checkout, diff digest, policy digest,
classification reasons, suggested and required suites, and observed exit codes.
It runs each mandatory command and fails closed on missing or failed evidence.

| Changed scope | Shadow suggestion |
| --- | --- |
| Regular top-level docs/qa or docs/guides Markdown add/modify | Factory checks only |
| Explicit Studio presentation CSS allowlist | Build, Chromium, PWA, Studio, player errors |
| Explicit Studio template source allowlist | Build, API, provider, Chromium, PWA, Studio |
| Shared, unknown, security, tests, fixtures, locks, workflow, deletion, executable, rename or other paths | Full workspace regression |

Suggestions combine across batch diffs; any unknown/protected path forces full.
The workflow uses policy from the PR base where available; the initial tooling
PR runs full. Policy/workflow edits must run full and receive maintainer review.
Do not enable repository variable FACTORY_REDUCED_CI=1 until shadow evidence
and owner review support a limited rollout. Even then only the narrowly
allowlisted documentation case reduces suites; UI and domain remain shadow
until reviewed policy changes. Remove the variable to restore full CI.
Critical/release work continues full. No branch protection changes.

## Overlap
Sequential merge is the default. Only one extra independent batch may be
worked by the same coordinator while an exact-current PR CI is pending.
Use `overlap-plan N M --waiting-pr PR --waiting-head SHA --domain DOMAIN
--rationale REASON --path PATH --confirm-single-coordinator` (repeat --path).
This advisory uses actual first diff and declared prospective second paths,
checks exact pending run and other open Factory PRs, and refuses unknown
or shared runtime risk. It does not claim or start a worker. Scope declarations
are not proof of independence; verify actual second diff before pushing.
Handle the first PR's completed/failed CI first. Do not publish the second
while the first is outstanding. After the first merges, reconcile main and
rerun exact-head/base checks. Never reuse stale CI.

## Evidence and rollout
Run the Factory unit suite, full workspace regression and exact-head required
jobs on the tooling PR. The local fixture cases are engineering rehearsal,
not real delivery evidence. Collect comparable V2 versus opt-in V3 deliveries:
completed issue acceptance, PR count, runner/wait/wall seconds, retries,
rebases, regressions, selected/required/observed suites, context bytes and
token/allowance counters if available (otherwise null). Start with one small
coherent product batch, observe actual atomic claim and recovery, then shadow
classification of real diffs and only then consider reduced docs CI. Overlap
remains optional and conservative. If pilot cannot be performed, record
pending evidence; do not claim speedup or widen adoption. Keep the V2 path.
