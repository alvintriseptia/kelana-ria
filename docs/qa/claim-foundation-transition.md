# Claim the City prototype transition

[E00a / #269](https://github.com/alvintriseptia/kelana-ria/issues/269) established the v1.0 baseline. [E00b / #272](https://github.com/alvintriseptia/kelana-ria/issues/272) aligns C25 documentation with [Foundation v1.1](../foundation/README.md). The [20 November PRD at the pre-Foundation revision](https://github.com/alvintriseptia/kelana-ria/blob/b9341eaa23b01c110a79c6c51580ffa0f36d9ed4/docs/Exploration_Game_MVP_PRD.md) and dated QA reports preserve prototype context. Use the [approved owner decisions](../foundation/05-decision-log.md#approved-owner-decisions) for incremental replacement. Build the MVP first and use it to validate community interest.

## Admission boundary

[E01-Pre / #278](https://github.com/alvintriseptia/kelana-ria/issues/278) limits shared checkout and room creation to supported editions. The [rulebook store](../../apps/api/src/rulebook-store.ts) checks eligibility before issuing a checkout, starting a free or owned room, opening a Studio playtest, or creating or opening a private field test. The room factory accepts Hide & Seek packs. Claim drafts can still be authored and validated. Persisted Claim sessions stay out of room restoration, so their old links and invites cannot reopen gameplay.

For a historical settled order, an authorized settlement retry returns its original receipt and pass. Existing payment and gameplay records stay in storage. New Claim fulfillment cannot create an entitlement, pass, room, or earnings record. The zero-outstanding cutover used [local store and deployment evidence](https://github.com/alvintriseptia/kelana-ria/issues/278#issuecomment-7269630575) and the [owner's confirmation that no Midtrans account was ever used for Kelana Ria checkout](https://github.com/alvintriseptia/kelana-ria/issues/278#issuecomment-7269802523). Recorded sandbox fixtures exercise the payment paths. Local expiry alone cannot establish payment status.

[E01a / #273](https://github.com/alvintriseptia/kelana-ria/issues/273) owns C01 zone-free team draft and room contracts, C02 captain authorization and the remaining C25 transition at that boundary. Later slices own playable Claim gameplay. Supported platform flows use Hide & Seek fixtures, and historical Claim field reporting can be exercised through its persisted event inputs.

### E01a team draft and lobby

Studio's existing JSON import validates a `claim-city-rulebook-v2` bundle. Its session config specifies team count, team size and duration. Geography contains landmarks and a frozen snapshot without zone definitions, assignments or polygons. A team draft can be inspected and exported in Studio. Submission and Claim gameplay admission stay unavailable. See the [synthetic bundle](../../apps/api/test/fixtures/claim-team-draft.mjs) for the wire format.

The draft owner or community owner can stage a private lobby for that version using an explicit team roster of authenticated account IDs. Read access belongs to the organizer and assigned members. Each team has one captain who can confirm team readiness and transfer authority to another member. Organizer recovery uses the same transfer. The transition changes the captain reference and preserves the team's readiness state.

The staging lobby is in memory, grants no pass or room access, and has no match start. Integration with player-facing invites, GPS, persisted recovery and competitive projections belongs to later slices. The existing publisher, checkout, field and runtime protections from #278 continue to gate gameplay. See the [E01a API scenarios](../../apps/api/test/claim-team-foundation.test.mjs).

### E02a challenge lifecycle

The server-only [team match](../../apps/api/src/claim-engine/claim-team-match.ts) uses the E01a roster and current captain authority. A draft can still omit challenges. A match requires a validated challenge at each landmark. Its team view exposes landmark previews before arrival, instructions during an accepted attempt, and learned answers and explanations after success. Use [C03–C07 and the C12 photo cases](../../apps/api/test/claim-team-challenge.test.mjs) for deterministic evidence.

Photo evidence uses the shared image sanitizer and a trusted transactional storage adapter. The adapter stages a whole submission. The match checks the captain, active attempt, GPS and deadline before the write commits and again after storage confirms it. A confirmed write that arrives too late is discarded. Known-invalid images, unclassified decoder errors and trusted storage failures leave eligible attempts open on their original timers. The HTTP admission boundary remains closed. E03a owns resolving conditional rights through Wait, Abandon and FIFO. E03b owns permanent lock and cancellation. E04a/b own full scheduling, restart recovery and evidence access. E06 owns tactical reward offers.

### E03a Claim Rights and queue

The server-only team view carries the Wait/Abandon decision or queue position alongside the board and discoveries. It includes a wait estimate when the known queue and presence allow one. Closing a panel or reading another view does not forfeit the right. A captain can give up the right explicitly without losing the discovery or reward entitlement.

A pending decision keeps its 30-second window, subject to cutoff. FIFO priority begins when the server accepts Wait with verified captain GPS. At each timestamp, decision and presence expirations take effect before ownership transfer and before incoming actions. An unverified head holds its place for the existing grace, and a scheduled event at cutoff cannot transfer ownership. These boundaries are exercised in [C08–C09 and the queue cutoff cases](../../apps/api/test/claim-team-queue.test.mjs). Re-verification after connection loss or a captain change requires a newer GPS sample. A fresh departure report supersedes older on-site proof. The engine accepts trusted connection-loss events and exposes clock advancement for its caller. Player transport and UI integration, restart recovery, and Shield are scheduled separately.

### E03b Permanent Lock Token

The current captain can spend the team's token at an owned landmark with valid on-site GPS before cutoff. The in-memory match commits the permanent lock, token use and cancellation of unfinished attempts and Claim Rights together. The private team view exposes token availability, the contextual lock action and cancellation outcomes for reconnect. Teams return to exploration with their earned discoveries and reward entitlements.

The [queue scenarios](../../apps/api/test/claim-team-queue.test.mjs) cover locking while an unverified head is in grace, scheduled FIFO precedence and the cutoff. The [challenge scenarios](../../apps/api/test/claim-team-challenge.test.mjs) cover late photo processing, provisional writes and already-confirmed submissions. These are synthetic checks. Live player integration, scoring, history, restart recovery and field verification follow in later slices.

### E04a Match cutoff and standings

One match clock reconciles attempt deadlines and the existing FIFO transitions in chronological order. The deadline closes remaining attempts and Claim Rights at its own timestamp. Earlier committed transitions and confirmed submission receipts survive finalization. The private team projection carries live standings and a frozen result with all shared winners. Each rank is one plus the number of teams ahead on ownership and unique discoveries.

Future reward offers and effects must join the same clock, expire at or before cutoff, and leave earned discoveries and confirmed results intact. E04b owns persistence and history. The [challenge and replay cases](../../apps/api/test/claim-team-challenge.test.mjs) and [standings and FIFO cases](../../apps/api/test/claim-team-queue.test.mjs) use synthetic games.

### E04b Private recovery and factual history

The existing signed-in Studio staging lobby persists its roster and frozen draft edition. The organizer starts the private match after all teams are ready. Team members receive their own challenge and queue state with the shared standings. An organizer outside the roster receives the board and standings. The private event stream sends committed revision IDs for refreshing authorized state. At cutoff, authorized team members and the organizer can read factual history filtered by team and activity.

The room transaction commits core state, action receipts, and technical photo storage together. Recovery starts a previously verified team's grace at the last durable clock check, preserves existing grace deadlines, and requires fresh captain GPS before transfer. The scheduler reconciles earlier due transitions through the original cutoff. History records confirmed photo outcomes. Private files are purged at cutoff and omitted from all projections. The owner-approved [photo policy follow-up](https://github.com/alvintriseptia/kelana-ria/issues/289) covers post-game file access and retention.

The [SQLite and authorization tests](../../apps/api/test/claim-team-recovery.test.mjs) and [browser stream journey](../../apps/web/qa/claim-team-reconnect.mjs) use synthetic matches and reopen the server against the same SQLite database. Rendered player polish, tactical effects and virtual inputs follow in their respective slices.

### E05a Competitive Tabletop setup

Studio can stage a private Competitive Tabletop roster from a validated Claim draft using the same signed-in organizer and captain rules. The room freezes the edition, submitted walking paths, server-calculated distances, simulation overrides and server seed. Draft edits still apply to future rooms. The fixed clock runs at 1×, 2× or 4× from the persisted start. Room and history responses identify Competitive Tabletop. A one-person representative is allowed in these private fixtures.

The [server and browser scenarios](../../apps/api/test/claim-team-recovery.test.mjs) cover synthetic setup, restart and isolation from real GPS, admission and photos. Movement and sampled outcomes are unavailable in this slice and follow in E05b.

### E05b Virtual walking and timed challenges

Competitive Tabletop walks reciprocal frozen paths at 4.5 km/h in game time. Rerouting uses the current simulated position and the shortest available route through the authored path network, including either end of the current segment. Stationary virtual presence is authoritative through reconnect. Field GPS verification continues through its existing path.

The server uses HMAC-SHA-256 to sample once and persists the outcome and accepted-start order with each active timed attempt. Virtual challenges use their configured durations. Earlier accepted starts resolve first when outcomes share a due timestamp. Existing FIFO scheduling precedes those outcomes, and cutoff wins. The same engine grants discoveries and Claim Rights or applies cooldown and lock cancellation. Virtual history follows the existing private-match lifecycle and carries zero photo proofs.

The [recovery suite](../../apps/api/test/claim-team-recovery.test.mjs) exercises synthetic routes, seed repeatability, parity and cutoff. These routes and trial probabilities have no provider integration or field verification.

### E06a Shared tactical inventory

The redesigned team match persists the compendium's 60 unique instances and a private, reproducible draw order. The instance locations cover the draw pile, a reservation, a team hand, an active slot and discard. Discard provenance distinguishes played instances from payments, replacements and unkept cards. Internal operations check current captain authority. Match projections show only the viewer's team hand and keep the lock token separate.

The [inventory tests](../../apps/api/test/claim-team-tactical-deck.test.mjs) and [room recovery tests](../../apps/api/test/claim-team-recovery.test.mjs) exercise the foundational parts of C06, C16 and C17. E06b owns reward offers, tiers, expiry and player choice. E07–E10 own effects and activation eligibility. Existing team matches gain an empty inventory and deck when restored, with the Tabletop challenge seed and sampling sequence preserved.

### E15a Versioned official seeder, private preview and dummy Claim removal

[E15a / #358](https://github.com/alvintriseptia/kelana-ria/issues/358) extends the canonical [official packs loader](../../apps/api/src/official-packs.ts) and [rulebook store](../../apps/api/src/rulebook-store.ts) with versioned official Claim bundles (`apps/api/packs/official/<edition>/v<version>/{pack.json,geo.json,manifest.json}`) and the explicit `npm run seed:official` CLI ([seed-official.mjs](../../apps/api/scripts/seed-official.mjs)). Official Hide & Seek seeding on startup is preserved, while startup never auto-publishes Claim candidates.

- **Preview vs release separation:** Local/test `--mode preview` requires a verified organizer account, refuses production environments and unsafe flags, validates all selected bundles atomically before writing private `draft` records, keeps official answer keys server-side (stripped from Studio HTTP responses), blocks mutating drafts with frozen Competitive Tabletop rooms, and never exposes preview editions in `/catalog`, templates, or checkout. `--mode release` fails closed absent exact `(packId, version, contentHash)` owner-approved release evidence and supported public Claim admission (#278).
- **Mandatory dummy Claim removal:** `official-jakarta-compact-claim` and `official-jakarta-wide-claim` (v1/v2 and `*.zones-v2.json`) are removed from canonical seed inputs, public catalog projections, and Studio template selectors. Existing SQLite databases are cleaned via allowlisted `--mode cleanup` (with `--dry-run` counts): disposable dummy rows with zero protected references are deleted, while dummy rows with protected references (orders, earnings, entitlements, passes, live rooms, pending orders, review audit, recaps, field tests, studio docs, or frozen team rooms) are safely withdrawn to `paused` (`obsolete-dummy-claim-withdrawn`) without cascade deletion.
- **Test & QA replacement:** Affected Claim API and Studio browser regression suites now use isolated synthetic fixtures ([legacy-claim-fixture.mjs](../../apps/api/test/fixtures/legacy-claim-fixture.mjs), [claim-team-draft.mjs](../../apps/api/test/fixtures/claim-team-draft.mjs)) and verify absence of dummy official Claim packs in canonical loaders, `/catalog`, and Studio templates. See [official-claim-seeder.test.mjs](../../apps/api/test/official-claim-seeder.test.mjs) (synthetic checks).

## Conflicting fixtures and replacement coverage

| Pre-cutover artifact or assertion | Foundation replacement to plan |
| --- | --- |
| Official Compact and Jakarta-wide Claim fixtures (`official-jakarta-{compact,wide}-claim` pack, geo and zone sidecar files), seeded catalog and demo paths. These exercised solo and player/seat modes, authored zone membership, lock/zone goals and prototype challenge settings. | **Removed in E15a (#358)** from canonical official packs, `/catalog`, and Studio templates; allowlisted SQLite cleanup handles existing local DBs. E01a–E11 replace those rules with zone-free team contracts and captain authorization (C01–C03, C24–C25). E15b/E15c and E13b supply versioned candidate bundles and field-reviewed Rediscover Blok M content (C27). |
| [Claim contracts](../../packages/contracts/src/rulebook-claim.ts), [engine and deck](../../apps/api/src/claim-engine/) and [player views](../../apps/web/src/claim/). Existing claims, retry/failure settings, seat-based state, zone score and optional rival `opponentTracking` describe prototype behavior. | E02a–E04b cover separate discovery/reward/ownership, 20-minute cooldown, FIFO, strict lock, deadline and owned/discovered scoring (C03–C13). Resolve presence, audience and data visibility under the applicable gates. E06–E11 cover team resources, card behavior and projections (C16–C25). |
| Dedicated [Claim API tests](../../apps/api/test/), including `claim-engine`, `claim-rulebook-validator`, `claim-zone-geometry`, `rulebook-claim-presence` and `claim-marketplace`. Shared release, invite, SSE, idempotency, persistence, room-payload, provider, recap, community and Studio tests also use Claim fixtures. | Replace assertions tied to obsolete rules in the associated slices. Retain valid regression intent for authorization, privacy, reconnect, duplicate requests, publishing, payment, provider fallback and community evidence. Move mixed coverage to supported fixtures before removing a dependency. |
| [Claim Playwright](../../apps/web/qa/rulebook-claim.mjs), [release Playwright](../../apps/web/qa/release.mjs) and the Claim paths in [Studio Playwright](../../apps/web/qa/rulebook-studio.mjs). They exercise solo/zone targets, two-board and six-configuration smoke, zone authoring and a prototype draft-playtest room. [Shell](../../apps/web/qa/browser.mjs) and [player error](../../apps/web/qa/player-errors.mjs) checks also depend on Claim fixtures. | Replace old Claim assertions with teams, ownership, authorized views, recovery and a zone-free Studio journey (C01–C13, C24–C25). Use C14–C15 and C28 for private test-mode isolation. Preserve Hide & Seek for both boards, shared browser budgets, map/list and error recovery, the Studio lifecycle, creator checkout and provider evidence. |
| Local stores such as `apps/api/.data/kelana.sqlite` or a configured database can mix seeded Claim packs and prototype sessions with accounts, commerce, communities and other formats. | Under O09, inspect affected records and dependencies before targeted cleanup in the replacement slice. Preserve unrelated records and useful shared infrastructure. |
| [Release matrix](release-readiness.md), [gameplay concept](gameplay-concept/README.md), [map evidence](gameplay-concept/map-evidence.md), [Studio concept](studio-concept/README.md) and [challenge research](../guides/claim-challenge-research.md). | Keep dated Claim screenshots, recorded/simulated runs and research for context. Reuse validated interaction patterns, access checks and field methods. Produce new Claim evidence under the relevant C-series scenarios. |

## Factory QA

[Factory CI](../../.github/workflows/factory.yml) runs `factory` and `workspace`, including Claim admission denial, supported release paths and Studio journeys. Separate Claim engine and authoring tests cover the remaining prototype internals. Continue replacing obsolete Claim assertions with meaningful C-series checks in the gated implementation PRs. Field readiness and balance require separate evidence.

The [Factory context packet](../../factory/context_packet.py) points Claim work to Foundation and referenced C-series rows. Source and test hints can still identify prototype implementations for inspection. Use the [PRD](../Exploration_Game_MVP_PRD.md) and A-series pointers for Hide & Seek and shared requirements.

## Backlog status

As of 30 November 2026, #7, #13, #14 and #15 remain open on GitHub. Their original Claim release scope is superseded and must not be picked up for Foundation delivery. Preserve useful shared or Hide & Seek evidence as listed below. E00b leaves their GitHub status unchanged.

| Existing issue | Scope and disposition |
| --- | --- |
| [#7 First-time player](https://github.com/alvintriseptia/kelana-ria/issues/7) | Supersede the Compact Solo and zone-counter tasks. Preserve the uncoached objective, denied-location retry, map/list fallback, outcome explanation and Hide & Seek observation. Use C24 for mobile usability and C26–C27 for appropriate human evidence. |
| [#13 Owner closure decisions](https://github.com/alvintriseptia/kelana-ria/issues/13) | Supersede the impossible solo goal and old Claim timing/tie proposals. Keep the Hide & Seek offline-rival closure and trial presets with PRD §11. The owner records redesigned Claim decisions in O01–O10, including O05 for cutoff and pending outcomes. |
| [#14 Field calibration](https://github.com/alvintriseptia/kelana-ria/issues/14) | Supersede the old Claim board routes and solo targets. Retain GPS, accessibility, answer validation, observed travel/wait time and Hide & Seek two-turn regrouping. Foundation field verification belongs to C27/O10 and is required for the official pack. |
| [#15 Six release configurations](https://github.com/alvintriseptia/kelana-ria/issues/15) | Split historical Claim configuration evidence from remaining Hide & Seek and shared release checks, including mobile QA, fallback, credits and sandbox reconciliation. Use C24, C25 and C27 and gated Foundation slices for future Claim evidence. |
| [#243 Founding Community Pilot](https://github.com/alvintriseptia/kelana-ria/issues/243) | Open validation work. Use the playable MVP to assess community interest, with founder-led outreach optional in parallel. Before revising dependencies, account for its current links to #7, #14 and #15 and retain their useful human evidence. Completion requires actual partner and field evidence. |
| [#224 Rive](https://github.com/alvintriseptia/kelana-ria/issues/224) | Remains deferred per the maintainer. |
| [#241 Field analytics](https://github.com/alvintriseptia/kelana-ria/issues/241) and [#242 iteration comparisons](https://github.com/alvintriseptia/kelana-ria/issues/242) | Both are completed. Reuse [authorized, versioned field reporting](community-experiences.md#private-field-playtests) when planning Playtest Lab metrics (C28), with virtual and field evidence distinct. |

O09 governs the transition. Confirm actual data targeted for removal, affected references and safeguards in each replacement slice.
