# Claim the City — Jakarta Edition supplement v0.3

The owner-agreed baseline is the Jakarta blueprint dated 1 December 2026. This is an edition of Claim the City. Foundation v1.1 and the shared platform PRD apply where the supplement gives no edition-specific rule. Implementation and release progress are tracked separately. [Blueprint #303](https://github.com/alvintriseptia/kelana-ria/issues/303) · [Foundation redesign #268](https://github.com/alvintriseptia/kelana-ria/issues/268) · [Platform PRD](../Exploration_Game_MVP_PRD.md)

## Approved edition rules

- Teams play a self-service session with an eight-hour relative default and a player-chosen start time. Use validated supported team sizes and counts. The suggested 08:00–17:00 window and four teams of three were examples. Daylight, opening hours, transit fares, voluntary rest and prayer belong in the briefing. Players choose their own meeting or finish arrangements.
- The first valid server-confirmed challenge success permanently claims its landmark and earns one point of ownership. Jakarta uses no stealing, temporary protection, Claim Right queue or Permanent Lock Token. Districts (kecamatan) organize the map and discovery. They carry no claim, score, route or access rules.
- Travel uses walking, MRT, KRL and Transjakarta. Candidate sites and links need verification for hours, access, safety, fares and transfers. Team and captain rules, objective challenge answers and technical photo acceptance follow the shared rulebook. Author location-specific prompts and reveal them only at eligible arrival. Show the authored effort and reward preview where the applicable card projection permits it.
- Vary missions among Urban Detective, Scavenger Hunt, Creative Mission, Team Synchronization, Transit Master and Local Experience. Account for walking and evidence effort. Longer missions need a reason grounded in the place. The GBK candidate asks players to observe Gates B, F and H, take the first two digits of the number indicated to the right at each gate, and concatenate in B–F–H order. Signage, the answer, permission, route and expected duration are unverified. The desk-stage proposal covers seven districts and 37 candidates, including a possible claim at Bundaran HI. Verify and deduplicate the board before publication; the proposed count is a research input. [Candidate board and field checks](../qa/jakarta-candidate-board.md) · [Mission drafts](../qa/jakarta-mission-drafts.md) · [Desk curation #305](https://github.com/alvintriseptia/kelana-ria/issues/305)
- The initial preset has 49 instances and 19 types. Start from the Foundation deck and remove Fog (3), Fragile Shield (2), and Shield (6). Keep the other copies, effects, costs, shared deck, five-card hand cap, immunity and authorized projections. Early Access and passport are deferred. Scouting Report and Transit Dilemma were dropped. [Card compendium](03-tactical-card-compendium.md)

Rediscover Blok M retains the contestable ownership rules, protection, FIFO, locks and 60-card deck. Use a validated edition policy pinned to the room snapshot and the existing Claim engine, persistence and authorization paths. Keep Hide & Seek and marketplace contracts shared under the PRD. [Claim rulebook](02-claim-the-city-rulebook.md) · [Claim acceptance](06-acceptance.md)

### First-claim ordering and final result

- The first valid success committed by the server strictly before the cutoff permanently awards ownership, discovery and a single reward. The commit cancels all rival attempts at that landmark without cooldown, discovery or reward. An in-flight photo has to pass the same final authority, presence and attempt checks as any other submission. A losing retry or late photo cannot add evidence or change the award. A retry of the accepted action can recover its receipt.
- The cutoff wins at the exact deadline. Simultaneous virtual successes before it resolve in earlier-accepted-start order. The match ends at its scheduled cutoff even if every landmark has an owner. Score one point per owned landmark and share victory among all teams tied for the highest score.
- The match uses the available sites in the frozen room snapshot. Organizers omit unavailable sites while preparing the board before freezing the room. Live changes to site availability require a separate approved contract.

The edition's authored session selects `ownershipPolicy: "first-claim"`. Existing packs without the field use contestable ownership. [Owner decision #306](https://github.com/alvintriseptia/kelana-ria/issues/306#issuecomment-7368662075)

## Private candidate decisions

- The authored session selects `tacticalDeckPreset: "no-fog-or-shields"` for the 49-card deck. Packs without a preset use the standard 60-card deck. [Deck delivery #307](https://github.com/alvintriseptia/kelana-ria/issues/307)
- The private candidate may author whole-minute effort from 3 through 30. The draw/keep tiers are 1/1 for 3–4 minutes, 2/1 for 5–6, 3/2 for 7–8 and 4/2 for 9–30. Extra Draw adds one draw up to four. Empty Pocket limits keep to the least of the tier's keep, one and the actual draw. Both apply independently and finish when the next qualifying discovery's offer is issued, including a short or empty draw. The five-draw, three-keep proposal remains deferred. [Delegated reward decision and delivery #426](https://github.com/alvintriseptia/kelana-ria/issues/426)
- The private candidate uses a 480-minute continuous server clock from accepted Start, 2–4 teams and 2–3 players per team. Authorized hosts choose when to start through the private room flow. Duration overrides and public admission remain outside the private candidate contract. [Delegated room decision and delivery #308](https://github.com/alvintriseptia/kelana-ria/issues/308)

## Open implementation gates

| Gate | Exact owner decision needed | Work |
| --- | --- | --- |
| Multi-point presence | Approve the presence and evidence model for GBK B/F/H, sample freshness, sequence and technical failure behavior. Field work must verify signage and a safe public route. Keep the existing single-point Blok M checks. | J03b, J05 |

## Acceptance and delivery

J-series IDs identify Jakarta-specific checks. Refer to the C-series for shared behavior and record results on the respective delivery issue.

| ID | Required evidence | Work |
| --- | --- | --- |
| J01 | Two valid competing completions produce one owner and one award for the accepted success. Cover duplicate and replay, in-flight photo, exact cutoff and restart. Verify that Blok M still runs FIFO, protection and lock. | [J01 #306](https://github.com/alvintriseptia/kelana-ria/issues/306), C03–C13, C25 |
| J02 | Approved depletion, disabled-site and tie rules preserve correct scoring and authoritative results through reconnect and retries. | [J01 #306](https://github.com/alvintriseptia/kelana-ria/issues/306), C11–C13 |
| J03 | Jakarta loads the exact approved preset and rejects excluded cards at the server. Validate configured tiers, independent offers, capacity, replacement, short draws, reshuffle and modifier interactions, with Blok M regression coverage. | [J02a #307](https://github.com/alvintriseptia/kelana-ria/issues/307), [J02b #426](https://github.com/alvintriseptia/kelana-ria/issues/426), C16–C23, C25 |
| J04 | A desk draft traces each retained location and original mission to sources and field questions. Verify GBK public access, signage, actual answer, walking time and test the approved multi-point presence rules. | [J03a #305](https://github.com/alvintriseptia/kelana-ria/issues/305), J03b, C03–C06, C12, C27 |
| J05 | Private synthetic rooms demonstrate player-chosen starts, the eight-hour default, supported team configurations, expiry, reconnect, and the phone-size briefing and map. | [J04 #308](https://github.com/alvintriseptia/kelana-ria/issues/308), C01–C02, C11–C13, C24–C25 |
| J06 | The integrated private playtest covers dispersed starts, route assumptions, depleted board, tactical effects and recovery. Label simulated timing and answers. Collect separate dated human evidence and owner release sign-off. | [J05 #309](https://github.com/alvintriseptia/kelana-ria/issues/309), [J06 #310](https://github.com/alvintriseptia/kelana-ria/issues/310), C14–C15, C26–C28 |

J00 records these gates and can close with the gates still open. J01 depends on J00 and durable recovery (#287). J02 depends on J01 and the tactical inventory (#301). Before it becomes ready, pin the merged shared slices for reward offers and modifiers (#312 and #326), Curse protection, Empty Pocket and any other supported effects the preset exposes. The preset must share the implementation tracked by #268. J03a is independent desk work. J03b is a separate multi-point mission contract and presence slice, gated on the owner decision above and the candidate evidence from J03a. It must be scoped and linked before J05 readiness. J04 follows J01 and needs an approved session and admission contract. J05 needs the board, J01/J02/J04, J03b and private Lab readiness. J06 needs actual field and self-service evidence.

Start the ownership and recovery changes in [the shared match engine](../../apps/api/src/claim-engine/claim-team-match.ts) and its [recovery tests](../../apps/api/test/claim-team-recovery.test.mjs). Use the existing [deck](../../apps/api/src/claim-engine/claim-team-tactical-deck.ts), [Claim contracts](../../packages/contracts/src/rulebook-claim.ts), [room store](../../apps/api/src/claim-engine/claim-team-room-store.ts), and [private browser QA](../../apps/web/qa/claim-tabletop.mjs) when the respective slices are ready. Public Claim admission remains gated in [#278](https://github.com/alvintriseptia/kelana-ria/issues/278). No synthetic evidence satisfies human validation or release approval. [Foundation delivery gates](07-engineering-roadmap.md#delivery-gates)
