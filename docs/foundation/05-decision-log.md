# Decision log — Foundation v1.1

[Foundation v1.0 delivery](https://github.com/alvintriseptia/kelana-ria/issues/269) established D01–D09. The product owner approved O01–O10 on 30 November 2026 in [E00b / #272](https://github.com/alvintriseptia/kelana-ria/issues/272). Read the linked specs for exact rules. The approvals establish product behavior and working defaults. Field and balance evidence still needs to be collected.

| ID | Approved direction | Consequence |
|---|---|---|
| D01 | Teams-only Claim, without zones | No public Claim Solo/FFA |
| D02 | Captain-only gameplay | One captain executes, team owns resources, teammates read authorized state |
| D03 | Captain GPS and team co-location | Team stays together on foot without continuous member tracking |
| D04 | Strict Permanent Lock | Reject new and retry attempts, cancel ongoing rival attempts and pending rights, preserve earned discoveries and rewards |
| D05 | Retry with 20m cooldown per team and landmark | One discovery per team and landmark, independent retries elsewhere |
| D05a | Second Chance clears active cooldown | Once per team and landmark, never bypasses lock |
| D06 | Hard cutoff | Freeze score at deadline, shared victory on ties in ownership and discoveries |
| D07 | Competitive probability-based tabletop and facilitator Sandbox | Shared engine with trusted test inputs |
| D08 | Real-time tactical cards | Atomic validation and payment, no reaction window or unintended retroactive cancellation |
| D09 | Clean pre-release transition | Replace obsolete Claim slices incrementally and preserve shared services and supported formats |
| D10.1 | Detour and concurrent activity | Allow an otherwise eligible target distinct from the team's active attempt, pending Claim Right or FIFO landmark. Preserve that activity and end Detour on success elsewhere. |
| D10.2 | Detour reachability | In Competitive Tabletop, both the selected landmark and another eligible alternative must be reachable via frozen routes from the team's current virtual position. Field play uses existing landmark eligibility and access information. |
| D10.3 | Detour and the triggering reward | Reserve the success reward first, then end Detour and release its played instance at the actual success time in the same transaction. |
| D11 | Sacrifice Master payment | One held Master pays the entire extra cost of a legal Curse, up to two discard slots. No mixed, excess, duplicate or standalone payment. Record it as a sacrifice. Approved 1 December 2026. [Owner decision #325](https://github.com/alvintriseptia/kelana-ria/issues/325) · [Compendium](03-tactical-card-compendium.md#sacrifice-master-payment-d11) |
| D12 | Extra Draw and the next discovery | Spend the pending modifier on the next unique success, including draw-four and empty outcomes. Keep the instance active through reservation and finish it in the same transaction. Cutoff closes the modifier. Approved 1 December 2026. [Owner decision #326](https://github.com/alvintriseptia/kelana-ria/issues/326) · [Compendium](03-tactical-card-compendium.md#extra-draw-and-the-next-discovery-d12) |
| D13 | Decoy targets and Stakeout visibility | Decoy targets an existing unlocked landmark outside the caster's active challenge and ignores caster route reachability. Stakeout fires once on activity newly visible after activation, including a Decoy or an ongoing attempt revealed at Undercover expiry. Approved 1 December 2026. [Owner decision #328](https://github.com/alvintriseptia/kelana-ria/issues/328) · [Compendium](03-tactical-card-compendium.md#decoy-targets-and-stakeout-visibility-d13) |
| D14 | Empty Pocket next-reward restriction | Legal against any eligible target even if its next discovery keeps one card. Consumed on the next unique successful discovery's reward issuance (including keep-1, short and zero-card draws), capping keep to `min(authored keep, 1, available)` while leaving draw count unchanged (Extra Draw independent). Failed attempts do not consume it; earlier offers are untouched; decline/expiry never revives it. Keep the active instance excluded through reservation, then end it to played discard in the same transaction. Approved 2 December 2026. [Owner decision #331](https://github.com/alvintriseptia/kelana-ria/issues/331) · [Compendium](03-tactical-card-compendium.md#empty-pocket-next-reward-restriction-d14) |
| D15 | Fortune and Trade-off shared filtering limit | Fortune (draw up to 4, keep at most 1, 0 extra discard) and Trade-off (draw up to 3, keep up to 2, 1 distinct additional held ordinary sacrifice; Sacrifice Master excluded) share one successful filtering activation per team per discovery interval, including before the first discovery if legitimately held (no starter grants). Only a new unique landmark discovery resets eligibility. Exclude played and paid instances from the same draw/reshuffle; reject atomically with no costs or limit change if zero eligible cards can be drawn. Valid activation consumes the shared limit at issuance even if later declined or expired; filtering offers use the existing independent 60-game-second-or-cutoff offer lifecycle and hand-cap/replacement rules, unaffected by Empty Pocket or Extra Draw. Approved 2 December 2026. [Owner decision #332](https://github.com/alvintriseptia/kelana-ria/issues/332) · [Compendium](03-tactical-card-compendium.md#fortune-and-trade-off-shared-filtering-limit-d15) |
| D16 | Wiretap authorized tactical intelligence | Wiretap (0 extra discard, 10 game minutes, forward-only, blocked by Broken Signal only for new activations per O07) emits an explicit server-side allowlist for every successful tactical activation by the monitored opponent: only card type/name, activating team identity and game-time activation timestamp, plus optional target team identity solely for Curse activations, Double Agent and Wiretap. Shield, Counter, Safe Passage, Fortune, Trade-off, Extra Draw, Recycle, Second Chance, Undercover, Decoy and Stakeout disclose no target information; Counter emits card use only; Sacrifice Master as payment is not an activation. Never expose player identity, GPS, landmarks, hidden/fake locations, Double Agent or Recycle results, sacrifices, instance IDs or offer contents. No retrospective events, no events at/after expiry or cutoff, authorized deduplicated reconnect, and no new private history retention. Approved 2 December 2026. [Owner decision #333](https://github.com/alvintriseptia/kelana-ria/issues/333) · [Compendium](03-tactical-card-compendium.md#wiretap-authorized-tactical-intelligence-d16) |

The product owner approved D10.1–D10.3 on 1 December 2026. [Decision thread](https://github.com/alvintriseptia/kelana-ria/issues/318#issuecomment-7304743667) · [Card compendium](03-tactical-card-compendium.md#detour-clarifications-d101d103)

## Approved owner decisions

| ID | Decision | Specification |
|---|---|---|
| O01 | Manual captain transfer by current captain, organizer recovery, immediate revocation of former captain, team resources persist | [Participants](02-claim-the-city-rulebook.md#1-mode-and-participants-d01d03) |
| O02 | Captain-only GPS for location-sensitive actions, queue grace and forfeiture, field-test freshness/accuracy settings | [Participants](02-claim-the-city-rulebook.md#1-mode-and-participants-d01d03), [queue](02-claim-the-city-rulebook.md#4-ownership-and-claim-right) |
| O03 | Final-answer, timeout, abandon and departure failure rules, verified technical failure, multi-step and retry behavior | [Challenges](02-claim-the-city-rulebook.md#3-challenge-lifecycle-d04d05) |
| O04 | Exclusive challenge/queue, 30s decision, Wait acceptance FIFO, presence-aware auto-transfer and retained earned outcomes | [Queue](02-claim-the-city-rulebook.md#4-ownership-and-claim-right) |
| O05 | Technical photo acceptance, strict cutoff and event ordering, idempotent restart and private factual history | [Challenges](02-claim-the-city-rulebook.md#3-challenge-lifecycle-d04d05), [deadline](02-claim-the-city-rulebook.md#6-deadline-and-scoring-d06), [history](02-claim-the-city-rulebook.md#7-engineering-invariants-and-history) |
| O06 | Shared deck, team capacity, authored tiers, reward expiry and eligible reshuffle | [Deck and rewards](03-tactical-card-compendium.md#deck-and-rewards) |
| O06a | Independent concurrent offers, each with its own reserved cards and game-clock expiry. Approved 1 December 2026 in [#312](https://github.com/alvintriseptia/kelana-ria/issues/312). | [Deck and rewards](03-tactical-card-compendium.md#deck-and-rewards) |
| O07 | Approved effects and costs for 22 card types, Curse windows, filtering, provenance and tactical visibility | [Card compendium](03-tactical-card-compendium.md) |
| O08 | Frozen route distances, configured outcomes, clock scaling, Sandbox isolation and repeatability | [Playtest Lab](04-playtest-lab-spec.md) |
| O09 | Remove obsolete Claim artifacts as replaced, with meaningful replacement checks and no compatibility solely for prototypes | [Transition](07-engineering-roadmap.md#clean-transition-d09), [inventory](../qa/claim-foundation-transition.md) |
| O10 | Build the MVP, then use it to validate community interest. Internal playtests can begin as applicable engineering gates pass. Official release requires field evidence and owner sign-off. | [Delivery gates](07-engineering-roadmap.md#delivery-gates) |

## Remaining technical and field questions

| Area | Open work | Affected slices |
|---|---|---|
| Captain recovery and presence | Verify recovery credentials, persisted authority, queue reconciliation after transfer/reconnect and usable GPS thresholds in the field | E01a/E03a/E04b/E13 |
| Technical failure and evidence | Define infrastructure failures using trusted evidence and tests. Verify successful storage and retry race handling. Scope access and retention for private evidence. | E02a/E04b |
| FIFO and event ties | Test simultaneous Wait/expiry and other same-time transitions not settled by the deadline and scheduled-before-action rules. Resolve remaining ties in the affected slice. | E03a/E04a/E04b |
| Card implementation | Verify remaining edge interactions, privacy boundaries, and timed instance lifecycles. Card counts are a working balance baseline. | E11–E12 |
| Lab implementation | Verify routing provider/license, RNG implementation and test-data retention. Route estimates, speeds and success probabilities require calibration. | E05a–c/E14 |
| Prototype cleanup | Inspect actual data dependencies and safeguards before deleting disposable records in the slice replacing them. | E01a–E11 |
| Field and community validation | Choose final landmarks and starts. Verify routes, access, safety, answers and permissions. Collect human engagement evidence and owner sign-off for release. Track community validation in [#243](https://github.com/alvintriseptia/kelana-ria/issues/243). | E12–E13 |

Resolve the open details when they affect an issue and escalate unresolved product semantics to the owner. Existing synthetic and prototype results are historical evidence. Discovery Exchange remains an optional organizer activity.
