# Claim the City — Tactical Card Compendium v1.1

## Deck and rewards

One shared deck has 60 cards and 22 types. Each team starts with an empty hand and can hold at most 5 cards. Keep the team's single Permanent Lock Token outside its hand. No inter-team trading.

| Creator-authored effort | Draw | Keep |
|---|---:|---:|
| 3–4m | 1 | 1 |
| 5–6m | 2 | 1 |
| 7–8m | 3 | Up to 2 |
| 9–10m | 4 | Up to 2 |

Elapsed solve time does not change the tier. A full hand receives an offer and may replace cards or decline all. Discard unkept and replaced cards. Offers expire after 60 game seconds or at cutoff. Discoveries and ownership remain earned. Offers do not pause gameplay clocks or queue decisions. Reshuffle discard when needed, excluding held, offered and active instances. If still short, offer only available cards.

Each unique successful discovery issues its own private offer and reserves its cards immediately. As approved on 1 December 2026, a team may have multiple independent offers. Each expires 60 game seconds after its issuance or at cutoff, whichever is earlier. Captains resolve each offer separately against the hand they hold at that moment. A later discovery leaves existing offers and their deadlines intact.

## Cards and costs

Each played card is consumed. Additional discards are paid on top of the played card. Minor Curse requires one additional discard and Major requires two. Track held, offered, active and discarded instances separately.

| Category / card | Copies | Effect | Additional discard |
|---|---:|---|---:|
| Curse — Fog | 3 | Hide current owner identities from the target map for 8m. Keep ownership status, protection, lock, score, queue, navigation and safety visible. Players may infer identities from earlier information. | 1 |
| Curse — Detour | 2 | Block one eligible unstarted landmark for up to 5m, ending early on success elsewhere. Keep active attempts running and a playable alternative available. | 2 |
| Curse — Empty Pocket | 3 | Keep at most 1 in the next challenge reward. Ends once that reward is processed or after 10m. | 1 |
| Curse — Silent Hand | 2 | Prevent new Curse activation for 5m. | 1 |
| Curse — Fragile Shield | 2 | Prevent new Shield activation for 5m; existing protection and locks unaffected. | 1 |
| Curse — Memory | 2 | Hide difficulty and reward information for landmarks the target has yet to complete, for 6m. | 1 |
| Curse — Broken Signal | 2 | Prevent new Espionage for 5m. Preserve active effects, GPS and navigation. | 1 |
| Curse — Open Hand | 2 | Reveal the target's live hand to all opponents for 4m. | 1 |
| Defense — Shield | 6 | Extend active landmark protection by 2m on-site, once per ownership cycle, no stacking. | 0 |
| Defense — Counter | 5 | End an active Curse affecting the team. No refund, reversal of prior effects or removal of attack immunity. | 0 |
| Defense — Safe Passage | 4 | Use only when vulnerable to a new Curse. Prevent new Curses for 5m with no stacking, extension or cancellation of an existing Curse. | 0 |
| Power-up — Fortune | 3 | Offer 4, keep 1 at most. Shares the filtering limit with Trade-off. | 0 |
| Power-up — Trade-off | 3 | Offer 3, keep up to 2. Pay one additional discard before revealing. Shares the filtering limit with Fortune. | 1 |
| Power-up — Extra Draw | 3 | Add one card to the next unique successful discovery reward, max 4. Keep limit unchanged. No stacking. | 0 |
| Power-up — Recycle | 2 | Recover one of the team's previously played Defense or Espionage instances still in discard. Exclude sacrificed, rejected and reshuffled instances. | 0 |
| Power-up — Second Chance | 3 | Immediately clear an active 20m retry cooldown on one eligible landmark; once per team per landmark; never bypass Permanent Lock. | 0 |
| Power-up — Sacrifice Master | 1 | Pays the whole additional-discard cost of a legal Curse, up to two slots. No standalone use or mixing with ordinary sacrifices. | Special |
| Espionage — Undercover | 3 | Hide the team's active challenge indicator for 5m. | 0 |
| Espionage — Decoy | 2 | Create one false challenge activity indicator for 3m; real one remains visible unless Undercover. | 0 |
| Espionage — Double Agent | 3 | Get an instant yes/no snapshot of whether one opponent holds a named card type. | 0 |
| Espionage — Wiretap | 2 | Observe one opponent's tactical card use and permitted target information for 10m. | 0 |
| Espionage — Stakeout | 2 | Within 15m, get one notification of visible opponent activity at the chosen landmark. Decoy can trigger it. Undercover activity cannot. | 0 |

Totals: Curse 18 (30%); Defense 15 (25%); Power-up 15 (25%); Espionage 12 (20%). Copy counts are the working balance baseline.

## Activation and Curse protection

Only the captain can activate a card for the team. Resolve actions atomically in server order, with no reaction window. Reject invalid activation without consuming the card or payment. No play after cutoff. Identical effects do not stack. A target can have at most one active Curse. Across all attackers, another Curse requires both 20 minutes since receipt and 5 minutes since end or cancellation, plus expiry of any Safe Passage. Counter leaves these windows in force. A blocker prevents subsequent activation in its category and leaves prior effects intact. No retroactive undo. Curse cannot interrupt a challenge, grant or remove ownership, break a lock, block safe navigation or require spending. Memory and Broken Signal impose no physical task. Players use devices from safe stopped positions.

Fortune and Trade-off together are limited to one filtering activation between successful landmark challenges. Casting and payment instances are ineligible for the same draw. Respect the hand cap. Recycle checks provenance. Extra Draw increases the next challenge offer by one up to four, preserves its keep limit and never stacks.

### Detour clarifications (D10.1–D10.3)

- An active attempt, pending Claim Right or FIFO place continues during Detour. Choose a different eligible landmark from the team's current activity and leave at least one other eligible alternative. A success elsewhere ends Detour, including success from an attempt already in progress.
- Competitive Tabletop requires both the selected landmark and an eligible alternative to be reachable from the target team's authoritative virtual position on frozen routes. Field play uses existing landmark eligibility and access information. Detour blocks new challenge starts at the chosen landmark while routes remain available.
- Reserve the reward for the discovery that ends Detour while its played instance is still active. Then end Detour at the recorded success time, moving the instance to played discard in the same transaction. Later eligible reshuffles may draw it. Scheduled expiry and cutoff retain their existing precedence.

[Owner approval in #318](https://github.com/alvintriseptia/kelana-ria/issues/318#issuecomment-7304743667)

### Sacrifice Master payment (D11)

A Minor Curse may use one ordinary held sacrifice or one Sacrifice Master credited as one slot. A Major Curse may use two distinct ordinary held sacrifices or one Sacrifice Master credited as both slots. The selected Master must be held by the caster's team and distinct from the played Curse. It covers the whole additional cost and cannot be combined with other sacrifices. Reject excess, duplicate and standalone use atomically. The Master leaves the hand as sacrificed payment, ineligible for Recycle, with no refund or leftover credit. Show exact selected payment in Kartu. [Owner approval in #325](https://github.com/alvintriseptia/kelana-ria/issues/325)

### Extra Draw and the next discovery (D12)

The next unique successful discovery consumes the pending Extra Draw even when the reward is already draw four or the deck offers zero cards. Add one to the authored draw limit up to four, keep the authored keep limit and record the actual draw, including a short or empty offer. Keep the Extra Draw instance active through all intervening reshuffles and the triggering reservation. Record the offer first, then finish the effect and move the instance to played discard in the same success transaction. Later eligible reshuffles may draw it. A failed challenge leaves the modifier pending. Cutoff ends it without a reward. Existing offers remain independent, and the current four-card ceiling still applies. [Owner approval in #326](https://github.com/alvintriseptia/kelana-ria/issues/326)

### Empty Pocket next-reward restriction (D14)

Empty Pocket is legal against any otherwise eligible target team even if its next discovery would already keep only one card. It is consumed on the target's next unique successful discovery's reward issuance (not selection or resolution), including keep-1, short, and zero-card outcomes. The triggering offer's keep limit is `min(authored keep, 1, actual available cards)`, leaving draw count unchanged except for independently applicable Extra Draw. Failed attempts do not consume Empty Pocket, and earlier offers (including filtering offers) remain unaffected. Declining or letting the triggering offer expire does not restore the Curse or extend its lifetime. While active, keep the played instance excluded from all intervening and triggering draws/reshuffles; reserve and record the triggering offer (including a zero-card outcome) first, then end the Curse and move the played instance to played discard in the same success transaction. Counter or the 10-game-minute expiry before issuance removes the restriction; after issuance there is no retroactive modification. Cutoff ends pending Empty Pocket without a new reward, and shared Curse immunity rules remain unchanged. [Owner approval in #331](https://github.com/alvintriseptia/kelana-ria/issues/331)

### Fortune and Trade-off shared filtering limit (D15)

Fortune and Trade-off share one successful filtering activation per team per discovery interval, including the initial interval before the first discovery provided the team already holds the card legitimately (no starter grants or new acquisition paths). Only a new unique successful landmark discovery resets filtering eligibility; failed attempts, ordinary ownership changes, offer resolution, decline, expiry, and reconnect do not. Fortune draws up to 4 and keeps at most 1 with no additional discard; Trade-off draws up to 3 and keeps up to 2 while paying one distinct additional held ordinary discard (Sacrifice Master is not a valid Trade-off sacrifice). Both the played and paid instances are excluded from this draw, including across eligible discard reshuffles. When the remaining eligible deck is short, offer the actual available cards with keep bounded by actual draw; if zero eligible cards can be drawn, reject the entire activation atomically with no payment, consumption, offer, or filtering-limit change. A valid activation consumes the shared limit at issuance even if the offer is subsequently declined or expires. Filtering offers follow the existing independent 60-game-second-or-cutoff expiry, private reservation, hand cap, and explicit replacement/decline rules without modifying other offers, and are unaffected by Empty Pocket or Extra Draw. [Owner approval in #332](https://github.com/alvintriseptia/kelana-ria/issues/332)

## Espionage integrity

Undercover and Decoy may combine. At most one false landmark indicator per team. The actual challenge indicator remains visible unless Undercover hides it. Wiretap can expose permitted use information, including activation of Undercover, without exposing a hidden location. Enforce these effects in server projections, feeds and SSE. Preserve real ownership, queue, score, GPS, safety and organizer data. Private authorized post-game history shows actual significant events.

### Decoy targets and Stakeout visibility (D13)

Decoy may select an existing landmark that is unlocked and is distinct from the caster team's current challenge landmark. Caster route reachability does not restrict the target. Opponents see at most one false indicator from the team for three game minutes. The real challenge remains visible unless Undercover hides it. Team and organizer views retain actual challenge activity.

Stakeout watches a selected existing landmark for one newly visible opponent indicator after activation, for up to fifteen game minutes. Existing visible activity at activation does not trigger. A newly visible Decoy or a still-running challenge revealed when Undercover expires qualifies. Hidden activity and refresh or reconnect do not trigger. Settle once in authoritative event order. Send the team and landmark identifiers privately to the watching team. Preserve real challenge, navigation, ownership, score, queue and factual history. [Owner approval in #328](https://github.com/alvintriseptia/kelana-ria/issues/328)

### Wiretap authorized tactical intelligence (D16)

Wiretap requires no additional discard and observes one opponent team's successful tactical card activations forward-only for ten game minutes (or until cutoff, whichever comes first). Broken Signal blocks new Wiretap activations while leaving an already active Wiretap intact per O07. Wiretap does not stack with an already active Wiretap by the same observing team.

Every Wiretap notification is constructed through an explicit server-side allowlist keyed by card type and delivered privately only to the observing team in authoritative sequence order with deduplicated reconnect:

| Card group / type | Allowed Wiretap fields | Explicitly omitted |
|---|---|---|
| All 8 Curses (`fog`, `detour`, `empty-pocket`, `silent-hand`, `fragile-shield`, `memory`, `broken-signal`, `open-hand`) | `sequence`, `cardType`, `activatingTeamId`, `at`, `targetTeamId` | Landmark IDs (including Detour), sacrifice/payment details, instance IDs, player identity, GPS |
| `double-agent`, `wiretap` | `sequence`, `cardType`, `activatingTeamId`, `at`, `targetTeamId` | Queried card type, yes/no result, instance IDs, recursive intel |
| `shield`, `counter`, `safe-passage`, `fortune`, `trade-off`, `extra-draw`, `recycle`, `second-chance`, `undercover`, `decoy`, `stakeout` | `sequence`, `cardType`, `activatingTeamId`, `at` | Any target team or landmark, hidden/fake activity location, Recycle recovered card, offer contents, sacrifices, cancellation/expiry/result notifications |
| `sacrifice-master` | Never emitted (payment only, not an activation) | All fields |

Counter emits only its own card-use notification; failed attempts, effect cancellations, expiries, sacrifices, and outcome notifications are never emitted. No retrospective events are sent, no new events are emitted at or after expiry or cutoff, and Wiretap adds no new private history retention beyond existing factual match history. [Owner approval in #333](https://github.com/alvintriseptia/kelana-ria/issues/333)

## Remaining questions

Scope evidence access and retention separately. Test comprehension, fairness, bluffing, camping and card balance with humans.
