# Gameplay sound cues

Player controls share the same short press cue across Claim the City and Hide & Seek. Use **Suara permainan** and **Getaran** in the game menu to set the preferences independently. Sound starts on a player gesture and vibration defaults to off. The preference applies across games on the same browser. The screen continues to show pending actions, results, deadlines, private prompts and recovery instructions with sound muted or unavailable.

## Cue vocabulary and provenance

Project-authored Web Audio tones in [game-feedback.tsx](../../apps/web/src/game-feedback.tsx) adapt the original synthesized [D12 reference sampler](../qa/game-experience-reference/experience-reference.html). The cue definitions are part of the Kelana Ria source. Each tone is generated locally from oscillator frequencies and a short gain envelope.

| Cue | Sound | Meaning |
| --- | --- | --- |
| Press | Short falling tick | An enabled control was activated |
| Draw | Rising sweep | A reward offer or new draw became available |
| Reveal | Quick upward flip | A card face or its details came into view |
| Card | Low tap and rising note | The game settled a card or hand change |
| Notice | Two light notes | New information or a decision needs attention |
| Confirm | Two rising notes | An action or step was confirmed |
| Warning | Two falling notes | Rejection, interruption, expiry or a blocking condition |
| Result | Low impact and two higher notes | A match, turn, or ownership outcome was confirmed |

## Player controls

The press cue plays on enabled button, tab, link, disclosure, check box, radio, slider, file chooser and choice activation. Pointer and keyboard activation share the same path. A select plays on a committed local choice. Typing, focus movement, scrolling, map panning and timer ticks are silent. Repeating a press acknowledges the control again while the game event still has a single cue.

| Surface | Controls using Press |
| --- | --- |
| Shared room and lobby | Create/join confirmation, seat and name editing, ready/unready, start check-in and match start, roster and team choices, invite link/code/QR/copy/share, guide, notice open/dismiss, recovery retry, game menu, GPS permission and retry, refresh, leave/cancel confirmation, and sound/vibration controls |
| Shared board and results | Peta/Kartu/Skor or Ask/History/Board/Code navigation, tabs, drawer/back/close, map markers and fallback list, map zoom and recenter, directions, focusable overlays, result/history filters, recap/photos/share, replay and return to Arena |
| Claim challenge and queue | Landmark and target selection, GPS check, start/open/continue, input choices, upload/retake/remove proof, submit/verify/retry/abandon, wait, renew location, leave queue, permanent-lock confirmation, and virtual location/travel/cancel |
| Claim hand and tactical actions | Open/select offers, choose/revise kept cards and replacements, keep or decline, inspect hand, choose targets/costs and activate a card or cancel. Includes all 22 card types through the same controls, plus legacy tier selection, timed tasks, proof review and curse clearing |
| Hide & Seek clues and discovery | Verify/lock hiding point, check in, choose family and question, set custom radius or reference, mark Thermometer start and finish, update preview, send or reopen a question, choose/submit an answer, capture/review/clear/send a photo, open code, submit found code and regroup check-in |
| Hide & Seek hand and effects | Choose/keep drawn cards, inspect card rules, choose effect targets and casting costs, play or cancel, answer curse requirements, approve/reject proof and use a buyout |
| Private playtests | Mode and speed selection, virtual location, pause/resume/advance, phase jump, card grants, simulated travel or results, audit and report controls where available |

Opening available card details plays Reveal after Press. The automatic offer reveal plays once when the first face becomes visible. Reduced-motion playback uses the immediate face display. Reopening a settled or restored offer leaves the automatic reveal quiet.

## Claim the City outcomes

| Event or notification | Cue and trigger | Recipients |
| --- | --- | --- |
| Lobby team roster, readiness and captaincy | Notice or Confirm on authorized roster/team change | Players who receive the changed lobby state |
| Match begins or ends | Result on committed start or terminal state, including timeout and a shared win | Each room viewer |
| Arrival, travel start/cancel, challenge start and accepted discovery | Confirm on the visible change, Notice on canceled travel | The team with that state |
| Rejected GPS/input, incorrect answer, timed-out or canceled attempt | Warning on the rejection, committed cooldown or cancellation | Actor for request failures, team for shared challenge state |
| Claim right offered, joined, advanced, blocked by grace, verified or forfeited | Notice on new offer and visible queue changes. Warning on unverified presence and closed rights. Result on handover | Team with the claim right |
| Claim acquired, transferred, or locked | Result on visible ownership/lock change. Notice when protection expires. Card for confirmed Shield extension | Viewers with the authorized landmark change |
| Own rank movement and visible rival activity | Notice on changed rank or newly visible rival challenge | Viewers with the corresponding projection |
| Offer awarded, short draw, keep/replace/decline, expiry, card activation | Draw for a new offer, Notice for an empty offer, Card when the offer settles or the hand changes, Warning for expiry | Team with that offer or hand |
| Curse, counter, protection and tactical intelligence | Warning for an incoming curse. Confirm when a curse clears or Safe Passage ends. Notice for visible effect expiry, Open Hand, Double Agent, Wiretap or Stakeout intelligence | Viewers with the particular effect or intelligence in their projection |
| Legacy Claim activity | Draw/Reveal/Card for rewards, Notice for proof review and vulnerability, Result for claim/lock/steal and zone changes | The existing per-seat activity and room data |

## Hide & Seek outcomes

| Event or notification | Cue and trigger | Recipients |
| --- | --- | --- |
| Seat and turn order change, readiness and check-in | Notice or Confirm on visible committed state | Room viewers for roster/order, actor for seat and check-in confirmation |
| Head start, role swap, release and private lock | Notice on role or hide prompt. Confirm on a checked or locked anchor and the release transition | Role notice for each seat, anchor confirmation for the hider |
| Question sent, incoming, nearing deadline and closed | Confirm when sender sees a new committed question. Notice on the authorized request/reminder. Warning on timeout/closure | Sender, hider, or seats addressed by the activity feed |
| Objective answer, photo answer, deduced map update | Confirm when the hider’s answer settles or the seeker receives the answer, photo or deduction | Hider and authorized seekers |
| Draw, keep, automatic settlement, play and hand effects | Draw on a new private batch. Reveal at face display. Card on kept/played cards or a new card in hand. Warning for a closed batch without a kept card | Hider |
| Curse/delay, proof/review, clear/buyout and trap | Warning on an incoming authorized effect or rejected proof. Notice on pending proof. Confirm on clear. Result on known trap bonus | Viewers with the corresponding curse, proof or trap state |
| Checkpoint changes, Thermometer reference and deduction reset | Confirm on authorized position/reference change. Notice on a visible reset | Check-in actor or viewer with the deduction state |
| Hiding-zone deviation and return | Warning on leaving, Confirm on return | Hider |
| Wrong found code, discovery or timeout, regroup, final score | Warning on a rejected code. Result on a committed turn or match finish. Notice for regroup prompts and Confirm on check-in | Actor for rejection/check-in, eligible room viewers for outcomes and prompts |

Server-rejected actions, a map falling back to the list, and going offline use Warning while the recovery controls remain visible. Pending work keeps its existing labels and progress indicators. Polling and revision-stream updates both use the same accepted viewer state. A completed event is consumed once and equivalent cues in the same update are grouped. Initial loads and recovery hydrate the current state silently, including after a lost acknowledgement.

## Verification

The Claim mobile QA in `qa:rulebook-claim` exercises the captain and teammate on Jakarta and Rediscover Blok M. It checks keyboard activation, GPS response, a rejected reward selection, muted team feedback, offer reveal, a repeated submission, and lost-acknowledgement recovery. The wider Claim suite covers queue, locks, tactical cards and reconnect.

The Hide & Seek mobile QA in `qa:release` exercises the hider and seeker on both supported editions through Radar request/answer, private draw/reveal, hand settlement, retry, silent reload, incorrect found code, muted visual discovery and role swap. `qa:seek-mode` covers the Sandbox, Thermometer, role and phase changes. The API suite covers the rule, privacy and idempotency matrices in [Claim C03–C13 and C16–C24](../foundation/06-acceptance.md) and [Hide & Seek A02, A06, A07, A12, A15 and A23–A26](../Exploration_Game_MVP_PRD.md#9-release-acceptance-and-test-scenarios).
