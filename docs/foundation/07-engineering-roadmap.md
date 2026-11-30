# Engineering roadmap — Foundation Redesign v1.0

Status: proposed work breakdown, not GitHub issues or authorization to code. Relative sizes only; no hours or dates committed. Latest reviewed audit snapshot 36c967c12aa2d159c80b2c45e01ec1b3c7859f0f; AGENTS/release-readiness reviewed at b9341eaa23b01c110a79c6c51580ffa0f36d9ed4. Recheck main and issue status when planning actual work.

## M0 — Source of truth
Current repository AGENTS.md points to docs/Exploration_Game_MVP_PRD.md and docs/acceptance.md. First issue must reconcile these pointers and Claim-specific acceptance with Foundation v1.0 without removing unrelated requirements. Keep a compact index so agents read only relevant specs, acceptance IDs, dependency evidence and source files. Use existing work issue template, dependency conventions and factory delivery gates. Do not enable implementation issues before owner approval and community-interest gate.

## M1–M4 — Vertical slices
| Slice | Depends on | Scope / user value | Acceptance IDs | Size |
|---|---|---|---|---|
| E00a | none | Commit approved source-of-truth docs, reconcile old PRD/acceptance and prototype inventory, retain other formats; resolve applicable O gates | C25 | S |
| E01a | E00a | Team-only contracts, captain permission, zone-free validators; reject unsupported modes | C01–C02,C25 | M |
| E02a | E01a | Team challenge, discovery, cooldown, first ownership and reward entitlement | C03–C07 | M |
| E03a | E02a | Claim Right, Wait/Abandon and FIFO with presence | C08–C09 | M |
| E03b | E03a | Permanent Lock Token; strict cancellation and retained earned outcomes | C10 | S/M |
| E04a | E03b | Deadline, scoring, shared winners | C11–C12 | S/M |
| E04b | E04a | Persistence, captain recovery, state projection, SSE and idempotency | C02,C12–C13 | M |
| E05a | E04b | Private frozen virtual room, isolated test mode | C14 | M |
| E05b | E05a | Virtual movement and timed sampled outcomes | C14–C15 | M |
| E05c | E05b | Human two-team core tabletop journey | C15 | M |
| E06 | E02a,E04b | Shared team deck, reward offers, replacement, active pool and sacrifices | C06,C16–C17 | M |
| E07 | E03b,E06 | Defense; split Shield first, Counter/Safe Passage verified with Curse | C18–C19,C23 | M |
| E08 | E06,E07 (Shield/core prerequisites) | Curse target window and effects; split into protection and effect slices | C19–C20,C23 | L |
| E09 | E06,E02a | Power-ups, including cooldown reset, filtering and provenance | C21,C23 | M |
| E10 | E06,E08 | Espionage effects and server projections | C22–C23 | L |
| E11 | incremental alongside E01a–E10 | Studio + player UX, final integration | C24–C25 | L |
| E12 | E05c for guided core; E07–E11 for full deck | Human guided then full tabletop, observe decisions | C26 | M |
| E13 | community interest, field verification, E12 | Authentic Rediscover Blok M official gamepack and release validation | C27 | L |
| E14 | E05c | P1 Sandbox facilitator tools and test analytics; align existing field reports | C28 | M |

M1 exits with core gameplay playable, M2 with private virtual core, M3 with complete tactical tabletop, M4 with validated official content. Core-only rewards may be recorded as entitlement before real deck integration; disclose unavailable mechanics and do not present fake cards as working. Split L issues before pickup. All except E14 are proposed P0 to first official full experience; analytics polish P1; automated bots and arbitrary scripting P2/deferred.

## Verified reuse and redesign pointers
Static audit found seat-based hands/attempts and required zones in contracts and claim-engine; existing shared draw/discard, SQLite codec, room store, SSE, field-test snapshots/invites and dry-run UI. Reuse verified capabilities, not obsolete rules. Key paths: packages/contracts/src/rulebook-claim.ts; apps/api/src/claim-engine/{claim-engine,tactical-deck,claim-rulebook-validator}.ts; apps/api/src/{rulebook-session-codec,rulebook-store,rulebook-http,rulebook-recaps,community-field-store}.ts; apps/web/src/claim/*; apps/web/src/{studio-claim-builder,studio-dry-run,studio-field-playtests}.ts; API tests and .github/workflows/factory.yml. Inspect current code when implementing; historical gap audit v2 is evidence only, not requirements.

## Clean transition (D09)
Delete unused Claim dummy packs, obsolete zone/solo/FFA rules, stale UI, tests and disposable Claim prototype data. No legacy compatibility or archive/migration solely for old prototypes. No blanket deletion of shared database/accounts/community/payment/Hide & Seek records; check dependencies and use targeted cleanup. Git history is historical source reference, not a validated rollback release. Preserve reusable platform, marketplace and other formats. Replace obsolete CI checks rather than disabling meaningful checks.

## Existing backlog alignment (historical audit)
#243 founding community pilot stays; outreach may begin now. Align #241/#242 analytics and iteration comparison, don't duplicate. #224 Rive deferred. Recheck #7/#13/#14/#15 and supersede obsolete Claim scope while retaining useful first-time UX, field and Hide & Seek coverage. No issue changes performed.

## Delivery gates
Owner resolves applicable O gates in 05-decision-log.md; community-interest gate stays unless explicitly revised. Each task carries objective, scope/non-goals, dependencies, acceptance IDs, relevant files, relative effort and DoD. Factory context: issue + linked relevant sections + tests + dependency evidence; broaden only when needed. DoD: exact-head tests and applicable UI QA pass, permissions/idempotency/edge cases tested, no unrelated regressions, compact PR evidence, unresolved limits stated. No field-validation or production-readiness claims from synthetic tests.
