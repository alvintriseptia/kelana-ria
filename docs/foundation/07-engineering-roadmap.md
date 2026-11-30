# Engineering roadmap — Foundation Redesign v1.1

Follow [epic #268](https://github.com/alvintriseptia/kelana-ria/issues/268) for planning. The table defines delivery order and relative sizes. The original technical audit used revision `36c967c`.

## M0 — Source of truth
E00a ([#269](https://github.com/alvintriseptia/kelana-ria/issues/269)) attached Foundation v1.0, aligned the [agent guide](../../AGENTS.md), [PRD](../Exploration_Game_MVP_PRD.md), [acceptance ownership](../acceptance.md) and Factory navigation, and recorded the [transition inventory](../qa/claim-foundation-transition.md). E00b ([#272](https://github.com/alvintriseptia/kelana-ria/issues/272)) incorporates O01–O10 into v1.1. E01a ([#273](https://github.com/alvintriseptia/kelana-ria/issues/273)) starts from the merged v1.1 specification.

## M1–M4 — Vertical slices
| Slice | Depends on | Scope / user value | Acceptance IDs | Size |
|---|---|---|---|---|
| E00a | none | Establish the source of truth, align PRD and acceptance, inventory the prototype and document open gates | C25 | S |
| E00b | E00a | Incorporate approved owner decisions and authorize MVP-first delivery | C25 | S |
| E01-Pre | E00b | Isolate prototype admission from shared room and checkout flows ([#278](https://github.com/alvintriseptia/kelana-ria/issues/278)) | C25 | M |
| E01a | E01-Pre | Team-only contracts, captain permission and manual transfer, zone-free validators and rejection of unsupported modes | C01–C02,C25 | M |
| E02a | E01a | Team challenge, discovery, cooldown, first ownership and reward entitlement | C03–C07 | M |
| E03a | E02a | Claim Right, Wait/Abandon and FIFO with presence | C08–C09 | M |
| E03b | E03a | Permanent Lock Token; strict cancellation and retained earned outcomes | C10 | S/M |
| E04a | E03b | Deadline, scoring, shared winners | C11–C12 | S/M |
| E04b | E04a | Persistence, organizer recovery and queue reconciliation, private evidence/history, state projection, SSE and idempotency | C02,C12–C13 | M |
| E05a | E04b | Private frozen virtual room, isolated test mode | C14 | M |
| E05b | E05a | Virtual movement and timed sampled outcomes | C14–C15 | M |
| E05c | E05b | Human two-team core tabletop journey | C15 | M |
| E06 | E02a,E04b | Shared team deck, reward offers, replacement, active pool and sacrifices | C06,C16–C17 | M |
| E07 | E03b,E06 | Defense; split Shield first, Counter/Safe Passage verified with Curse | C18–C19,C23 | M |
| E08 | E06,E07 (Shield/core prerequisites) | Curse target window and effects; split into protection and effect slices | C19–C20,C23 | L |
| E09 | E06,E02a | Power-ups, including cooldown reset, filtering and provenance | C21,C23 | M |
| E10 | E06,E08 | Espionage effects and server projections | C22–C23 | L |
| E11 | incremental alongside E01a–E10 | Studio + player UX, final integration | C24–C25 | L |
| E12 | E05c for guided core; E07–E11 for card exercises and full deck | Human guided then full tabletop, observe decisions | C26 | M |
| E13 | field verification, E12 | Authentic Rediscover Blok M official gamepack and release validation | C27 | L |
| E14 | E05c | P1 Sandbox facilitator tools and test analytics; align existing field reports | C28 | M |

M1 exits with core gameplay playable, M2 with private virtual core, M3 with complete tactical tabletop, M4 with validated official content. Core-only rewards may be recorded as entitlement before real deck integration; disclose unavailable mechanics and do not present fake cards as working. Split L issues before pickup. All except E14 are proposed P0 to first official full experience; analytics polish P1; automated bots and arbitrary scripting P2/deferred.

## Verified reuse and redesign pointers
Static audit found seat-based hands/attempts and required zones in contracts and claim-engine; existing shared draw/discard, SQLite codec, room store, SSE, field-test snapshots/invites and dry-run UI. Reuse verified capabilities, not obsolete rules. Key paths: packages/contracts/src/rulebook-claim.ts; apps/api/src/claim-engine/{claim-engine,tactical-deck,claim-rulebook-validator}.ts; apps/api/src/{rulebook-session-codec,rulebook-store,rulebook-http,rulebook-recaps,community-field-store}.ts; apps/web/src/claim/*; apps/web/src/{studio-claim-builder,studio-dry-run,studio-field-playtests}.ts; API tests and .github/workflows/factory.yml. Inspect current code when implementing; historical gap audit v2 is evidence only, not requirements.

## Clean transition (D09)
Remove unused Claim dummy packs, obsolete zone/solo/FFA rules, stale UI, tests and disposable Claim prototype data incrementally as each slice replaces them. No legacy compatibility or archive/migration solely for old prototypes. No blanket deletion of shared database/accounts/community/payment/Hide & Seek records; check dependencies and use targeted cleanup. Git history is historical source reference, not a validated rollback release. Preserve reusable platform, marketplace and other formats. Replace obsolete CI checks rather than disabling meaningful checks.

## Existing backlog alignment
See the [backlog inventory](../qa/claim-foundation-transition.md#backlog-status) for the status of #7, #13, #14 and #15 and the relationship to #243, #224, #241 and #242.

## Delivery gates
Use the approved [O01–O10 decisions](05-decision-log.md#approved-owner-decisions). Resolve remaining scoped details in the affected slices. Once applicable engineering gates pass, build the MVP and conduct internal playtests. Prepare field content where it supports the MVP. Use a playable MVP to validate community interest in [#243](https://github.com/alvintriseptia/kelana-ria/issues/243), with optional outreach in parallel. Prioritize playable core, private tabletop, tactical gameplay and then the field-reviewed official pack. Defer platform polish outside those milestones. Each approved task records the objective, scope, dependencies, targeted specification links, stable acceptance IDs, relevant files, relative effort and verification. Factory starts with the issue, linked sections, tests and dependency evidence. Require exact-head tests, applicable UI QA and regression coverage, including permissions, idempotency and edge cases where relevant. Record observed results and unresolved limits in the PR. Official release requires verified routes, access, safety, answers, permissions, human evidence and owner sign-off. Synthetic results and field hypotheses cannot satisfy those gates.
