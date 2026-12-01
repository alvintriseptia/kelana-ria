# Private Competitive Tabletop smoke session

This three-landmark, 70-game-minute draft uses synthetic coordinates, reciprocal walking paths and challenge outcomes configured to guarantee success at Taman Uji Pusat and Menara Uji Timur and failure at Balai Uji Barat. Use it to exercise core gameplay. It provides no evidence about route feasibility, challenge difficulty, balance or player experience.

## Set up two independent accounts

1. Open Studio Kreator signed in as the organizer. Choose Claim the City, open **Impor JSON**, and import [draft.json](draft.json). Give the pack a unique ID and use version 1 for each fresh session. The same draft version can retain its finished private room.
2. Expand **Siapkan ruang privat** under **Competitive Tabletop**. Share the displayed link privately. Each representative opens it in a separate signed-in browser or on their own phone and sends their account ID privately to the organizer. The link identifies a room and provides no admission entitlement.
3. Assign one representative as captain of each team. The organizer can be a captain. Optional members on either team can view their authorized state. Set Timur's start to **Taman Uji Pusat** and Barat's to **Balai Uji Barat**. Paste the full contents of [routes.json](routes.json) and [challenges.json](challenges.json) into the corresponding fields.
4. Keep the fixed **2×** speed and select **Bekukan draf dan buat lobi**. Both captains reopen the link or select **Buka lobi**, read the objective, and select **Tim siap**. The organizer starts when both teams are ready. Use 4× for a technical smoke session and 1× where real-time pacing is useful for discussion. All durations below refer to the 2× run.

## Guided session (~45 minutes)

Obtain consent to take anonymized notes. Use participant codes. Ask each representative to narrate what they think will happen before explaining a control, and distinguish prompted actions from independent choices.

| Elapsed | Exercise | Observe before helping |
| --- | --- | --- |
| 0–5 min | Set up, read the objective, confirm readiness, and choose a landmark. | Can the captains explain what wins and how to tell whether they can start a challenge? |
| 5–12 min | Move Barat from Balai toward Taman. Try changing destination or canceling partway and resume toward Taman. Have the two captains start at Taman close together. The second success should receive a protected claim decision. | Do travel ETA and current position make sense? Do captains distinguish discovery, claim, protection, and a conditional right? |
| 12–20 min | Choose Wait or leave. If Barat waits, Timur can use its single permanent lock or let protection expire for an automatic transfer. Discuss the alternative. | Can each side explain the cost of waiting, leaving, and using the lock? Is the result seen as fair? Record frustration and any confusing feedback. |
| 20–28 min | Try the Balai challenge and observe cooldown. Explore Menara, reopen the room during travel or an attempt, and check Skor. | Can captains recover without losing orientation? Can they explain the timer, cooldown, and tiebreaker? |
| 28–40 min | Try a late action near the visible cutoff and open frozen results and history. Use the remaining time to revisit decisions. | Can both account views explain the result and find the event behind it? Would they choose the same route or wait again? |
| 40–45 min | Debrief each captain separately. | What was frustrating or unfair? Would they replay? What would they change first? |

## Observation sheet

| Session, date and build | Participant code and role | Task and screen | Observed action or quote | Help given and when | Outcome | Hypothesis or follow-up |
| --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |

Record device, viewport, configured speed, timing, and any steps the facilitator skipped. Keep actual observations separate from expectations. No human session is recorded here. The first run requires two consenting humans. C26, full tabletop evidence and field validation remain separate.

The scripted Chromium check uses two authenticated captain contexts, an independent outsider and a read-only member. It advances the server clock in the test harness and adds three short synthetic stops to exercise overlapping rewards, hand replacement and expiry alongside queue decisions. The synthetic room starts with a fixed deck order so the team can earn and keep Shield through normal challenge play. The script confirms Shield from Kartu, checks both teams’ revised timing, and then uses Permanent Lock. A second synthetic room exercises earned Fragile Shield, Counter and Safe Passage, including explicit payment, a simultaneous Claim Right decision and reward offer, immunity, reconnect, natural expiry and factual history. A third synthetic room exercises Silent Hand and Detour from earned cards, a Claim Right with an open reward, continued navigation to the Detour landmark, and early expiry on a discovery elsewhere. A fourth synthetic room exercises Fog and Memory, including restricted map and list labels, normal movement and challenge completion, a queue transfer during Fog, and projection restoration after reconnect and expiry. That evidence is synthetic engineering verification.
