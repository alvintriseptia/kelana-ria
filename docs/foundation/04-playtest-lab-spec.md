# Studio Kreator — Playtest Lab v1.1

Reuse the authoritative Claim the City engine for live and virtual sessions. Virtual rooms simulate travel and challenge outcomes while the same engine applies competitive rules. The server freezes the mode and versioned private draft snapshot. Label virtual evidence and report it separately from field observations.

## Modes

| Mode | Inputs | Permissions and scope |
|---|---|---|
| Competitive Tabletop (P0) | Timed walking to chosen destinations and timed sampled challenge outcomes | Human captains compete. No teleport, forced results, card injection, pause or time skipping. |
| Sandbox (P1) | Force outcomes, teleport, grant cards, pause or advance the game clock | Authorized facilitator only in a separate test-only session. Record control actions. |
| Field Test | Real captain GPS and real challenges at 1× | Private field testing when practical. Use real observations for field evidence. |

Virtual mini-games, bot opponents, automated AI balancing and full replay are deferred.

## Competitive P0 journey

An authorized creator starts a private room from a frozen draft and invites team representatives. The server enforces travel along a precomputed walking route with its distance frozen in the snapshot. Use 4.5 km/h as a working default. Cancellation and rerouting start from the current simulated position. No GPS permission is needed in Tabletop. On challenge start the server applies the landmark's configured duration and sampled outcome, then the shared discovery, claim, FIFO, protection, lock, retry and scoring rules. Use the real deck as it becomes available. Clearly identify unavailable mechanics in core-only tests.

| Authored effort tier | Working duration | Working success probability |
|---|---:|---:|
| 3–4m | 3.5m | 95% |
| 5–6m | 5.5m | 85% |
| 7–8m | 7.5m | 75% |
| 9–10m | 9.5m | 65% |

Per-landmark settings can replace these starting hypotheses. Fix the server game-clock speed at 1×, 2× or 4× before a competitive session and scale all gameplay timers. Use 2× as a starting point for private human sessions, 4× for technical tests and 1× for field. Two teams suffice for a technical smoke test. Test with 4–6 representatives or full teams for a full human tabletop. One-person representatives are private team fixtures.

## Repeatability and isolation

Persist the frozen version, parameters, seed, sampled outcomes, history and results. Reconnect cannot reroll an outcome and retains valid travel, queue and timing state. The same seed and action order support repeatable tests without a full replay engine. Verify route provider licensing, RNG and retention in the affected slices.

Private rooms require authorization to join and do not require purchase or publication. Keep their data out of public catalog, rankings, payments and live records. Preserve captain authority and team-private state. Live and field sessions reject virtual position and outcome inputs and all Sandbox controls. Finish or cancellation produces a labeled private recap. Verify equivalence of trusted virtual and live core inputs.

## Human validation

Run guided tests (~45 minutes) for concurrent challenges, FIFO, strict lock, cooldown and cutoff. After card slices are available, exercise Shield, Curse protection and Undercover/Decoy. Run a full tabletop (~120 minutes) to observe comprehension, agency, fairness, waiting, card use, frustration and willingness to replay. Earlier synthetic targets of 8 discoveries per team and 12 minutes average waiting are diagnostic only. Test how teams recover from missed opportunities and long waits. Internal playtests can start when applicable engineering gates pass. Use playable MVP evidence to assess interest, and collect separate field evidence for official release.
