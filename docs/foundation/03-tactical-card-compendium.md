# Claim the City — Tactical Card Compendium

Status: v1.0 approved card concepts and interaction principles; copy counts and unresolved semantics are working parameters, not proven balance.

## Deck and costs
One shared deck, team hand limit 5, 60 total copies / 22 card types. Every played card is consumed. Additional discard is paid on top of the played card; invalid activations cost nothing. Minor Curse requires one additional discard; Major requires two. Duration effects occupy an active-effect lifecycle before discard; no card can be simultaneously held, offered, active or discarded. Rejected offers and sacrificed cards cannot be retrieved by Recycle as used cards. No Forecast or Duplicate in this deck.

| Category / card | Copies (proposed) | Effect | Additional discard |
|---|---:|---|---:|
| Curse — Fog | 3 | Hide opponents' ownership identities for 8m; do not hide navigational or safety facts. | 1 |
| Curse — Detour | 2 | Block one eligible target landmark before the target starts its challenge, max 5m; ends earlier if another landmark challenge succeeds. | 2 |
| Curse — Empty Pocket | 3 | Next eligible draw can keep at most 1; expires after 10m or affected draw. | 1 |
| Curse — Silent Hand | 2 | Prevent new Curse activation for 5m. | 1 |
| Curse — Fragile Shield | 2 | Prevent new Shield activation for 5m; existing protection and locks unaffected. | 1 |
| Curse — Memory | 2 | Hide reward info for unvisited landmarks for max 6m; optional short memory task breaks it. | 1 |
| Curse — Broken Signal | 2 | Prevent new Espionage activation for max 5m; optional communication task breaks it; active effects remain. | 1 |
| Curse — Open Hand | 2 | Reveal target's tactical hand to opponents for 4m. | 1 |
| Defense — Shield | 6 | Extend active landmark protection by 2m on-site, once per ownership cycle, no stacking. | 0 |
| Defense — Counter | 5 | Cancel an active Curse affecting own team. | 0 |
| Defense — Safe Passage | 4 | Prevent new Curses for 5m, does not remove an existing Curse. | 0 |
| Power-up — Fortune | 3 | Offer 4, keep at most 1. | 0 |
| Power-up — Trade-off | 3 | Offer 3, keep at most 2; sacrifice before revealing offer. | 1 |
| Power-up — Extra Draw | 3 | Add one offer to next challenge reward, max 4; keep limit unchanged; no stacking. | 0 |
| Power-up — Recycle | 2 | Recover one previously played own Defense/Espionage instance still in discard. | 0 |
| Power-up — Second Chance | 3 | Immediately clear an active 20m retry cooldown on one eligible landmark; once per team per landmark; never bypass Permanent Lock. | 0 |
| Power-up — Sacrifice Master | 1 | Can satisfy up to two additional discards for a Curse, consumed with it. | Special |
| Espionage — Undercover | 3 | Hide own active challenge indicators for 5m, not actual ownership or queue. | 0 |
| Espionage — Decoy | 2 | Create one false challenge activity indicator for 3m; real one remains visible unless Undercover. | 0 |
| Espionage — Double Agent | 3 | Check whether one opponent holds one named card type; snapshot. | 0 |
| Espionage — Wiretap | 2 | Observe one opponent's tactical card use and permitted target information for 10m. | 0 |
| Espionage — Stakeout | 2 | One notification of visible challenge activity at selected landmark; expires after 15m. | 0 |

Totals: Curse 18 (30%); Defense 15 (25%); Power-up 15 (25%); Espionage 12 (20%). Copy counts are proposed, not balance guarantees.

## Agreed anti-abuse baseline
Maximum one active Curse per team; no stacking; no new attack until both 20m since last received Curse and 5m since that Curse ended/canceled have elapsed; Safe Passage is additional immunity. Counter does not erase attack window or refund attacker. Validate target and costs atomically. No Curse may interrupt active challenge, grant/remove ownership directly, destroy permanent lock, block safe navigation, or impose mandatory spending. Detour requires a playable alternative; task clears are optional, maximum duration always applies, perform safely while stopped. No card grants landmark points without core gameplay.

## Real-time activation (D08)
Only the captain can cast for the team. No turns or reaction window; valid actions resolve atomically in server order. No activation after the hard cutoff. Invalid casts consume neither the played card nor sacrifices. Successful casts are not refunded; Counter explicitly ends a Curse but does not undo its cost. Identical effects do not stack. Effects already active survive later category blockers (Fragile Shield, Broken Signal, Silent Hand). Safe Passage prevents new attacks, never cancels an active Curse; only allow when vulnerable is the recommended validation baseline, pending precise target eligibility. Players stop somewhere safe before using their device. No inter-team trading. Shield and lock retain owner-on-site requirements. Permanent Lock is a core mechanic, not a Curse; it is the explicit exception that cancels ongoing challenges.

## Espionage integrity
Normal challenge activity is visible. Undercover and Decoy affect only permitted activity projections, not ownership, score, genuine queue, protection or organizer safety data. Undercover and Decoy can combine; one active decoy per team. Stakeout follows visible activity (may detect Decoy; not Undercover); Wiretap can reveal activation of Undercover but not hidden location. Enforce visibility at server projection, not CSS alone. Double Agent is not deck forecasting or location tracking. No raw GPS manipulation; simulated signals are game indicators only.

## Open balancing and semantic decisions

See [gate O07](05-decision-log.md#outstanding-semantic-gates-not-approved-by-this-document) for ownership and affected delivery slices.
- Fog's hidden owner identities may be inferable through public standings/queue; resolve without falsifying those facts. Open Hand live vs snapshot and Wiretap permitted target detail need exact definitions.
- Empty Pocket does not reduce a keep-1 offer: decide target eligibility and when effect is consumed on rejected offers. Memory and Broken Signal need concrete tasks, accessible alternatives and retry limits.
- Fortune/Trade-off: working baseline maximum one filtering activation between successful challenges; define whether filtering before first discovery is possible, offer expiry, and exclude casting/sacrifice instances from same draw. Recycle eligibility must track prior use provenance, not rejected/sacrificed cards.
- Sacrifice Master cost semantics must be settled before implementation. Shield requires active protection in the current baseline; precise expiry boundary remains open. Second Chance cooldown reset is approved. Define whether all consumed cards with timed effects remain in active pool and when they recycle on cancellation.
- Define card-specific target validity, no-op behavior, simultaneous information events and reveal timing. Captain-only, server order and hard cutoff are approved. No card effect should be inferred from obsolete code.
- Simulations were partial and synthetic. Human testing is necessary for bluffing, perceived fairness, usage of low-value cards, camping and kingmaking.
