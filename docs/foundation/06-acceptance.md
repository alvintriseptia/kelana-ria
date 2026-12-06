# Claim the City — Acceptance index v1.1

Use these stable IDs to scope future Claim issues. They describe expected behavior, with remaining scoped details in the [owner decision log](05-decision-log.md). See the [repository acceptance index](../acceptance.md) for Hide & Seek, platform, marketplace and historical coverage.

## Scenarios

| ID | Scenario and expected result | Work |
|---|---|---|
| C01 | Accept a zone-free teams-only pack and valid team membership. Reject Solo/FFA, invalid membership or multiple captains at applicable API/UI. | E01a |
| C02 | Captain-only mutations, authorized teammate reads, same-team manual transfer and immediate revocation. Organizer recovery, state retention and queue presence exercised with persistence. | E01a/E04b |
| C03 | Only captain GPS for live start/submit, queue entry/transfer, Shield and lock. Test stale, inaccurate and outside-radius reports. Reads and non-location cards remain available. | E02a/E03a/E03b/E07 |
| C04 | Two teams start same eligible landmark; ordinary claim does not cancel rival; both can complete, each receives one discovery/reward entitlement | E02a |
| C05 | Wrong final answer, timeout, abandon or departure starts 20m team-and-landmark cooldown. Verified technical failure preserves eligible active attempt and original timer. Final multi-step evaluation is atomic, retries start fresh and answers reveal only after success. | E02a |
| C06 | Duplicate/replayed success cannot grant discovery, reward or right twice; successful landmark never repeatable | E02a/E06 |
| C07 | First claim and each later transfer starts 5m protection; at most one owner | E02a/E03a |
| C08 | Protected success gives 30 game seconds for Wait/Abandon. Only one attempt or queue at a time. FIFO by Wait acceptance, automatic transfer and no stockpiled rights. Abandon, voluntary queue exit or inaction forfeits the right and preserves earned outcomes. | E03a |
| C09 | Confirmed departure forfeits immediately. Unverified queue head holds position for existing 60s grace, no transfer or bypass until fresh GPS or forfeiture. Old owner retains ownership without renewed protection and may lock. Queue estimates respond to departures, Shield and lock. | E03a/E07 |
| C10 | Owner on-site uses one lock token; atomically cancels rivals' active attempts and pending rights; locked landmark rejects new starts/retries; already-earned rewards stay | E03b |
| C11 | Owned counts one regardless of lock; tied ownership uses discoveries; equal both yields shared winners | E04a |
| C12 | Photo accepted after storage and technical eligibility checks, without content-review delay. Count server-confirmed success strictly before lock/cutoff. Apply earlier due events chronologically and scheduled events before equal-time actions. Deadline wins and freezes score. | E02a/E04a/E04b |
| C13 | Restart/reconnect restores valid team state, queue, timestamped timers, token, score and effects idempotently without assumed presence. Authorize SSE and factual post-game history/evidence, and exclude raw GPS trails and request logs. | E04b |
| C14 | Private frozen Sandbox room with no purchase, public ranking or GPS requirement. Server persists captain-selected landmarks in new Studio Sandbox rooms and enforces frozen routes in existing walking rooms. Both use timed sampled outcomes, repeatable seed and fixed game-clock speed for all timers. Live and Uji Lapangan reject simulated commands. | E05a–c |
| C15 | Same core rules for equivalent live and virtual inputs; no hidden state leak; test recap explicitly labeled | E05c/E10 |
| C16 | Conserve shared deck across hands, offers, draw/discard and active pool. Enforce authored tiers, empty starts, hand cap, replacement/decline, 60s or cutoff expiry, eligible reshuffle and short draws. Earned discoveries/ownership and clocks continue. | E06 |
| C17 | Invalid cast/sacrifice is atomic and free; valid card consumed once; same instance cannot be reused by concurrent requests | E06/E07 |
| C18 | Shield +2m once per ownership cycle, only on-site owner and active protection; no stacking or queue reordering | E07 |
| C19 | One active Curse per target and shared immunity across attackers, 20m from receipt and 5m from end. Counter cancels without refund or undo. Safe Passage only while vulnerable and never stacks or extends. Invalid casts cost nothing. | E07/E08 |
| C20 | All eight Curse effects have exact duration/target, no active challenge interruption or lock bypass; navigation and safety intact | E08 |
| C21 | Power-ups enforce draw/keep cap, filtering limit, provenance and no recursion; Second Chance clears active cooldown once, not lock | E09 |
| C22 | Test Undercover, Decoy, Double Agent, Wiretap and Stakeout in server views, feeds, SSE and notifications. Preserve genuine ownership, score, queue, GPS and safety. Authorized post-game history stays factual. | E10/E04b |
| C23 | Each of 22 cards has valid/invalid, expiration, interaction and no-duplicate-consumption tests; open gates resolved | E07–E10 |
| C24 | Studio supports zone-free team drafts and valid rules/deck; mobile player and desktop/tablet creator UI usable; no obsolete entry points or text | E11 incremental |
| C25 | E00a/E00b establish Foundation and inventory prototype artifacts. Replacement slices remove obsolete Claim entries and replace assertions while retaining useful infrastructure and unrelated platform, marketplace and Hide & Seek coverage. | E00a/E00b/E01a/E11 |
| C26 | Guided and full tabletop with humans; report actual feedback, wait/discovery distributions, fairness, strategy and card usage; no synthetic mislabeled as field | E12 |
| C27 | Real landmarks and answer keys, verified access/route/safety and consent, authentic discovery; release only after field and owner sign-off | E13 |
| C28 | Sandbox-only authorized overrides and isolated metrics, no interference with competitive/field sessions | E14 |

## Evidence requirements
Each engineering slice: deterministic unit/integration tests; relevant browser QA for player/Studio; access control, retry/reconnect, failure states where relevant; source references and exact commit evidence. Keep unrelated regression coverage. Human/field observations separately labeled; simulations do not establish fun, safety or balance. Do not mark an acceptance item passed without evidence.
