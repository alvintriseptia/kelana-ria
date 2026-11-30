# Decision log — Foundation v1.0

Nine major directions are approved for [Foundation v1.0](README.md). Examples, working parameters and open semantics retain their status in the relevant specifications.

| ID | Approved decision | Consequence |
|---|---|---|
| D01 | Teams-first | No public Claim Solo/FFA; other formats unaffected |
| D02 | Captain-only gameplay | One captain executes; team owns resources; teammates read authorized information |
| D03 | Captain GPS + honor system | Team must remain together; no mandatory member tracking |
| D04 | Strict Permanent Lock | New, retry and ongoing rival challenges closed; pending rights expire; already-earned rewards retained |
| D05 | Unlimited retry with 20m cooldown per team × landmark | Explore elsewhere; once-success limit still applies |
| D05a | Second Chance clears cooldown | Once per team × landmark, cannot bypass lock |
| D06 | Hard cutoff | No overtime, grace, special scoring or sudden death |
| D07 | Competitive probability-based tabletop + facilitator Sandbox | Shared engine, destination-based timed movement, trusted test inputs |
| D08 | Real-time tactical card activation | No reaction window; atomic server validation, invalid actions free, no retroactive cancellation unless explicitly designed |
| D09 | Clean-slate pre-release Claim transition | Delete unused prototype code/packs/test data; no archive or compatibility layer solely for prototypes; retain useful unrelated platform/Hide & Seek |

Other agreed baselines: no zone score; 5m protection +2m Shield once/cycle; one Permanent Lock Token/team; one-time Claim Right, Wait/Abandon FIFO; successful discovery and reward independent of ownership; score owned → discovered → shared victory; 22 card concepts; max 5 hand, 20m attack window + 5m post-Curse immunity. Parameters still subject to real playtesting, not evidence of balance.

## Outstanding semantic gates (not approved by this document)
| Gate | Question / suggested direction | Blocks |
|---|---|---|
| O01 | Captain Transfer: voluntary transfer, organizer recovery, identity checks, old-captain revocation and behavior when no captain online | E01a/E04b |
| O02 | Presence freshness, on-site waiting, disconnect grace; prove only captain location, not full team; safe waiting | E02a/E03a/E03b |
| O03 | Incorrect answer/timeout/abort classifications, multi-step failure and challenge cancellation; no cooldown for technical failures proposed | E02a/E09 |
| O04 | One active challenge or queue per team recommended; decision timeout, departure and FIFO tie/expiry ordering | E03a |
| O05 | Photo approval pending at deadline/lock, automatic scheduled-event ordering and restart catch-up; only confirmed success before cutoff proposed | E02a/E04a/E04b |
| O06 | Reward tiers, starting hand, offer expiration, full hand and card shortage resolution | E06 |
| O07 | Safe Passage eligibility, Sacrifice Master cost, Recycle provenance, Fog vs public facts, Open Hand, Empty Pocket and optional task details; compendium lists further specifics | E07–E10 |
| O08 | Virtual distance/outcomes/seed, movement cancellation, facilitator roles and clock controls, test retention | E05a–c/E14 |
| O09 | Inventory removable Claim fixtures/local data and references; preserve unrelated records, avoid blanket DB deletion | E00a/transition |
| O10 | Final landmark list, route, starts, accessibility, answers, permissions, human engagement and community interest | Implementation authorization/official release |

Captain Transfer and Discovery Exchange are proposed follow-ups, not final detailed requirements. No unresolved decision may be settled silently by an agent; unblock only affected slices after owner decision. No implementation authorization or GitHub mutation follows merely from documenting this baseline.
