# Claim the City — Acceptance index (proposed v1.0)

Use these stable IDs to scope future Claim issues. They describe expected behavior, with applicable semantics pending in the [owner decision log](05-decision-log.md). See the [repository acceptance index](../acceptance.md) for Hide & Seek, platform, marketplace and historical coverage.

## Scenarios

| ID | Scenario and expected result | Work |
|---|---|---|
| C01 | Valid teams-only pack without zones; reject unsupported solo/FFA at API and UI | E01a |
| C02 | Non-captain cannot submit answer, cast, join queue or lock; authorized teammate can read allowed state | E01a/E02a |
| C03 | Captain GPS required for live location-sensitive actions; member GPS not mandatory; stale/invalid presence rejected per O02 | E02a/E03a |
| C04 | Two teams start same eligible landmark; ordinary claim does not cancel rival; both can complete, each receives one discovery/reward entitlement | E02a |
| C05 | Failed team cannot retry same landmark until 20m elapsed; another landmark and other teams unaffected; failure classification, including technical failures, requires O03 | E02a |
| C06 | Duplicate/replayed success cannot grant discovery, reward or right twice; successful landmark never repeatable | E02a/E06 |
| C07 | First claim and each later transfer starts 5m protection; at most one owner | E02a/E03a |
| C08 | Protected completion → Wait or Abandon; three-team FIFO transfers automatically in order; abandon retains earned rewards but cannot restore right | E03a |
| C09 | Queue estimates update on departures, Shield or lock; on-site validation/reconnect per O02/O04; no tap race | E03a/E07 |
| C10 | Owner on-site uses one lock token; atomically cancels rivals' active attempts and pending rights; locked landmark rejects new starts/retries; already-earned rewards stay | E03b |
| C11 | Owned counts one regardless of lock; tied ownership uses discoveries; equal both yields shared winners | E04a |
| C12 | Events before deadline count, at/after cutoff do not; no overtime; queue expiry at deadline does not transfer; pending photo policy O05 | E04a/E04b |
| C13 | Restart/reconnect restores valid team state, queue/timers, token, score and effects; duplicate actions rejected; SSE authorized | E04b |
| C14 | Private frozen virtual room, no purchase/public result; no GPS in tabletop; server enforces timed travel and synthetic outcomes; live rejects simulated commands | E05a–c |
| C15 | Same core rules for equivalent live and virtual inputs; no hidden state leak; test recap explicitly labeled | E05c/E10 |
| C16 | Shared deck conservation across hands, offers, draw/discard and active pool; full hand may replace/decline; keep limits and eligible reshuffle enforced | E06 |
| C17 | Invalid cast/sacrifice is atomic and free; valid card consumed once; same instance cannot be reused by concurrent requests | E06/E07 |
| C18 | Shield +2m once per ownership cycle, only on-site owner and active protection; no stacking or queue reordering | E07 |
| C19 | Curse anti-abuse: one active, 20m since received +5m since ended, Counter cancels without refund; Safe Passage preventive; blocked casts free | E07/E08 |
| C20 | All eight Curse effects have exact duration/target, no active challenge interruption or lock bypass; navigation and safety intact | E08 |
| C21 | Power-ups enforce draw/keep cap, filtering limit, provenance and no recursion; Second Chance clears active cooldown once, not lock | E09 |
| C22 | Undercover/Decoy affect allowed indicators only; no fake ownership or queue, server views/feeds/SSE/notifications respect visibility | E10 |
| C23 | Each of 22 cards has valid/invalid, expiration, interaction and no-duplicate-consumption tests; open gates resolved | E07–E10 |
| C24 | Studio supports zone-free team drafts and valid rules/deck; mobile player and desktop/tablet creator UI usable; no obsolete entry points or text | E11 incremental |
| C25 | E00a aligns the documentation and inventories prototype artifacts. Later gated slices remove unused Claim artifacts and replace old assertions with new rules while retaining platform and Hide & Seek coverage. | E00a/E01a/E11 |
| C26 | Guided and full tabletop with humans; report actual feedback, wait/discovery distributions, fairness, strategy and card usage; no synthetic mislabeled as field | E12 |
| C27 | Real landmarks and answer keys, verified access/route/safety and consent, authentic discovery; release only after field and owner sign-off | E13 |
| C28 | Sandbox-only authorized overrides and isolated metrics, no interference with competitive/field sessions | E14 |

## Evidence requirements
Each engineering slice: deterministic unit/integration tests; relevant browser QA for player/Studio; access control, retry/reconnect, failure states where relevant; source references and exact commit evidence. Keep unrelated regression coverage. Human/field observations separately labeled; simulations do not establish fun, safety or balance. Do not mark an acceptance item passed without evidence.
