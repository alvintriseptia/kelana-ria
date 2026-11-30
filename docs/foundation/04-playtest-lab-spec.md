# Studio Kreator — Playtest Lab v1.0

Status: D07 mode design approved; detailed controls and implementation [gate O08](05-decision-log.md#outstanding-semantic-gates-not-approved-by-this-document) remain open.

## Purpose and architecture
Reuse the authoritative Claim the City engine for both live and virtual sessions. Simulate the environment, not ownership/scoring/card rules. Private draft snapshots, room membership and invitations may reuse existing infrastructure. Test mode is server-owned and immutable; no fake GPS or client-forced challenge success in live rooms. Clearly label simulated evidence. Virtual and real field outcomes cannot be pooled as equivalent exploration evidence.

## Modes
| Mode | Inputs | Permissions / scope |
|---|---|---|
| Competitive Tabletop (P0) | Destination-based timed movement; timed probability-based challenge outcomes; normal server game clock | Human captains compete, no teleport, forced success, card injection or time skipping |
| Sandbox (P1 controls; approved concept) | Facilitator-controlled success/failure, positions, cards and clock for scenario testing | Authorized facilitator only, separate test-only session; audit control actions; never affect competitive/field rooms |
| Field Test | Real captain GPS, real challenges and normal engine | Reuse private field testing where practical; actual field evidence separately labeled |

Virtual digital mini-games, bot opponents, automated AI balancing and replay debugger deferred. Field testing remains required for release.

## Competitive P0 journey
Authorized creator starts private room against frozen draft; invite team representatives; pick destinations and wait server-enforced travel; begin challenge and wait configured duration; server samples success/failure; same engine applies discovery, claim, FIFO, protection, strict lock, retry cooldown and score. Once cards implemented, use the same tactical deck. No separate game engine. A core-only slice must clearly label unavailable tactical mechanics rather than simulate their effects as live. Two independent teams sufficient for technical smoke test; full human test uses 4–6 team representatives or actual teams. A one-person representative is a lab fixture, not public FFA.

Working configuration: 120m reference duration, 85% synthetic success probability (not observed difficulty); shorter sessions and per-landmark probability are proposals. Travel estimates must be labeled synthetic until verified. Persist sampled outcomes so reconnect/retry cannot reroll. Exact travel matrix source, RNG/seed policy, movement cancellation, outcome schedule, Sandbox clock policy, roles and retention need specification before the affected slices.

## Acceptance and isolation
- Authorized private join without purchase/publishing; immutable snapshot and test mode. Test data excluded from public catalog/live rankings/payment records; virtual analytics clearly separated from field metrics.
- Server enforces travel, challenge delay and outcome; virtual participants need no GPS permission. All core state transitions match equivalent trusted live input.
- No client mutation of virtual position, forced outcome or clock in competitive mode; no test-only action can mutate field/live sessions. Captain-only authority applies; no leak of other teams' private hand or hidden activity.
- Reconnect preserves valid state, travel timer, pending outcome and queue; finish/cancel creates labeled isolated recap. Validate against actual device multiplayer and engine fixtures.

## Human validation
Guided (~45m): concurrent challenges, FIFO, strict lock interruption, retry cooldown and deadline. Exercise Shield, Curse protection and Undercover/Decoy once the relevant card slices are available. Full (~120m): real human tactical decisions, record comprehension, agency, perceived fairness, waiting, card use, frustration and desire to replay. Earlier synthetic tests suggested 8 discoveries/team and 12m average waiting as diagnostic targets, not release gates or promises; strict lock and 20m cooldown invalidate earlier discovery assumptions. Observe high-wait teams and missed-opportunity recovery. Community interest before implementation/field work remains a separate gate.
