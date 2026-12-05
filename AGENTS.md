# Kelana Ria

One Codex session owns one GitHub issue at a time by default. The opt-in [Factory V3 pilot](docs/qa/factory-v3.md) permits one coherent reserved batch and only the bounded independent overlap described there; existing single-issue claims remain authoritative. [Foundation v1.1](docs/foundation/README.md) defines the product direction and Claim the City. The [PRD](docs/Exploration_Game_MVP_PRD.md) covers shared platform, Hide & Seek and marketplace requirements. Use the [acceptance ownership index](docs/acceptance.md) to find the applicable scenarios and issues. Label trial rules, simulated evidence, and field observations.

## Delivery

Use Python 3.11+, Git, and authenticated GitHub CLI with repository read/write and Actions read access. Start from a clean, current control checkout.

```sh
git switch main
git pull --ff-only origin main
python3 factory/agent.py pickup
python3 factory/agent.py context ISSUE_NUMBER
```

The [GitHub delivery skill](.agents/skills/github-delivery/SKILL.md) defines worktree preparation, verification, exact-head review and squash merge, and recovery. Never merge with failing or pending required checks. After a verified merge, clean up its completed worktree and continue the ready queue without pausing after each PR. When there is no unclaimed ready work left, report outstanding evidence and blockers together.

Use the full issue and the relevant guidance. Follow the packet's specification, source, test and dependency pointers to start reading. Widen the search when evidence warrants it. For a single claimed issue, [record the implementation plan](.agents/skills/github-delivery/SKILL.md#plan-before-editing) on the issue before editing. Run workspace checks with the Node version in `.nvmrc`, factory unit tests, and all applicable issue checks listed in the delivery skill.

| Affected work | Required guidance |
| --- | --- |
| Player or Studio screens, accessibility, cards, motion, maps, performance | [Mobile PWA](.agents/skills/mobile-pwa/SKILL.md) |
| Editions, session state, clocks, claims, clues, hidden information, scores | [Game rules](.agents/skills/game-rules/SKILL.md) |
| AI, routing, content providers, payments | [Integration evidence](.agents/skills/integration-evidence/SKILL.md) |

For substantial visual design, interaction motion, or visual UI review, use the
[local design system](.agents/skills/kelana-ria-design-system/SKILL.md) and only
the relevant design or motion skill selected by the issue context packet.
For affected gameplay UI, check the [reuse inventory](docs/design-system/reuse.md)
for existing frames, rolling numbers and clocks, and contextual sheets.
If the actual scope expands beyond the packet, follow its linked guidance.
Keep existing mobile-PWA constraints authoritative. Do not automatically load
third-party reference bodies or install external plugins.

For substantial user journeys, onboarding, navigation or usability changes,
define observable task and recovery behavior before visual design with
[product design and UX](.agents/skills/product-design-and-ux/SKILL.md) and
[usability foundations](.agents/skills/ux-usability-foundations/SKILL.md).
For UX audits and critical journey verification, use the
[UX journey audit](.agents/skills/ux-journey-audit/SKILL.md) with existing
acceptance IDs and browser QA. Load selectively; widen with `--domain ux` if needed.
Do not equate static inspection or synthetic QA with real participant evidence.

## Product and evidence rules

- Use [the work issue template](.github/ISSUE_TEMPLATE/work.yml) for approved plans. List dependencies alone under `## Dependencies` as `None` or comma-separated issue references. Set ready or blocked status through the delivery skill.
- For Claim, link relevant Foundation sections and stable C-series IDs. The product owner resolves applicable [open decisions](docs/foundation/05-decision-log.md#remaining-technical-and-field-questions). The [delivery gates](docs/foundation/07-engineering-roadmap.md#delivery-gates) govern MVP engineering and playtests. Use the playable MVP to assess community interest.
- Use the [Claim transition inventory](docs/qa/claim-foundation-transition.md) to identify superseded prototype rules, fixtures and QA evidence. Preserve meaningful regression coverage through the transition.
- Keep game engines generic. Author official data as validated `RulebookPack` and `GeoSnapshot` with the same schema and pre-publish validation as creator packs.
- Design player flows for phones first. Design Studio Kreator for desktop and tablet authoring with the complete workflow reachable on phones. Use the [Studio workspace concept](docs/qa/studio-concept/README.md) for step navigation, map tools, inspectors, saves, and validation.
- Keep player and Studio controls tactile and readable. Use existing art and shape plus color to signal state, keep touch targets usable, and test zero horizontal overflow at 390 × 844. Keep each MapLibre instance mounted and update its data in place.
- Remove replaced pre-release flows, code, tests and UI copy. Preserve data privacy, verified rule gates, and the normal entry points for supported behavior.
- Reuse the existing claim and PR when resuming a stopped session. Keep dirty, interrupted, or blocked work recoverable on its branch.
- Activate cards only from Kartu. Keep card details and play controls there, including Ganti Tantangan, Veto, and Randomize. Keep challenge and answer panels focused on the current task.

Record GitHub delivery evidence and separate optional efficiency telemetry with the [Factory baseline](docs/qa/factory-efficiency-baseline.md).

Use the [Factory V2 iteration guide](docs/qa/factory-v2-iteration.md) for execution profiles, checkpointing, repeated-failure recovery, and the end-of-iteration report.
