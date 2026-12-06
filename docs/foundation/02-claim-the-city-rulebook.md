# Claim the City — Rulebook v1.1

Rediscover Blok M is the reference edition. All durations use game time unless specified. The [decision log](05-decision-log.md) distinguishes approved rules, working parameters and open implementation questions.

## 1. Mode and participants (D01–D03)
Claim the City is zone-free, teams-only multiplayer with at least two competing teams. Solo play is unsupported, while editions may configure team sizes starting from 1 player per team (`minTeamSize >= 1`) so smaller groups and 1v1 team-captain matches can play using the same team rules. A team owns discoveries, its challenge, hand, reward offers, Claim Rights, queue membership, lock token, effects and score. Players retain individual identities, credentials and lobby state. Each team has one captain. The server checks current captain authority for gameplay mutations. Teammates can view authorized team state and participate in real-world discussion.

The current captain may manually transfer authority to another member of the same team. An authorized organizer can recover authority by appointing another team member when the captain's device is unusable. Disconnection never elects a replacement. The server authorizes transfer and revokes the former captain's mutation authority immediately. Team resources, attempts, effects and timers stay with the team. Queue position remains with the team subject to the new captain providing fresh GPS and the queue presence rules.

Teams stay together on foot by honor system and organizer oversight. Verify only the captain's location for live starts, submissions, on-site queue participation and automatic transfer, Shield and Permanent Lock. Reading and non-location cards require no GPS. No continuous member tracking. Initial field-test settings are at most 15 seconds location age and 50 meters reported accuracy uncertainty, within a configurable interaction radius for each landmark. These settings require field testing. No running, mandatory spending, unsafe tasks or disruptive interactions.

## 2. Flagship parameters
Use landmarks without zones or zone scoring. Rediscover Blok M targets 120 minutes, 16 candidate landmarks in Blok M Core, 4–6 teams, 3–4 people per team and 16–24 participants total. Choose a compatible combination. Author challenges for 3–10 minutes of effort. These are working parameters. Distinct starts, final landmarks, routes, content, access and safety require field verification.

## 3. Challenge lifecycle (D04–D05)
- Teams can attempt the same eligible landmark concurrently. A team may explore, attempt one challenge or wait in one on-site queue. These activities are exclusive. Legal cards remain available.
- A team earns one immutable discovery and reward entitlement per landmark on success, together with a conditional one-time Claim Right. Ownership and continued queue participation are independent of the earned discovery and reward. Reveal answers and the learning explanation only after success.
- Keep multi-step answers editable until final submission and evaluate all steps together. Photo evidence is auto-accepted once successfully stored and the server confirms authentication, current captain, location, challenge eligibility, deadline and lock. There is no manual or AI image-content review during play.
- Wrong final answers, challenge timeout, deliberate abandon and leaving the landmark during an attempt trigger a 20-minute cooldown for that team at that landmark. Retry starts fresh. Verified technical failure alone incurs no cooldown. Reconnect or resubmit the same attempt while active, with its original timer. Client declarations cannot bypass failure rules. Second Chance clears an eligible active cooldown once per team and landmark.
- Permanent Lock and game end cancel unfinished attempts without new rewards or further retries. Ordinary ownership changes, temporary protection and Curse leave otherwise valid attempts running.

## 4. Ownership and Claim Right
Each landmark has at most one owner and is worth one point. It can be unclaimed, claimed without protection, temporarily protected or permanently locked. Queue membership is separate from ownership and protection.

- Successful completion at an eligible unclaimed or unprotected landmark transfers ownership immediately, subject to prior FIFO rights. Every acquisition starts 5 minutes of protection.
- Protected success opens a Wait or Abandon choice for 30 game seconds. The server acceptance order of Wait determines FIFO position. Abandoning the decision or leaving the queue forfeits the right, as do no selection, confirmed departure, grace expiry and Permanent Lock. Discoveries and earned rewards persist. Teams cannot stockpile, trade or reuse rights. Show queue position and estimated wait.
- Missing or unverifiable GPS or connection starts a 60-second grace window. Temporarily unverified teams cannot receive ownership. Confirmed departure forfeits immediately. A temporarily unverified head holds its position until fresh eligible GPS arrives or its existing grace expires. Later entries cannot bypass it. The current owner retains ownership without renewed protection while the queue waits and may still use a valid Permanent Lock.
- The first eligible head receives ownership automatically after protection expires, then starts a new 5-minute protection period. Remaining teams can keep waiting or leave. The deadline always wins. Simultaneous decision and expiry edge cases outside the general ordering rules belong to the scoped FIFO tests and decision log.
- Only an on-site owner can play Shield during active protection, once per ownership cycle. It adds 2 minutes without reordering the queue.
- A team has one Permanent Lock Token outside its hand. It may consume the token on an on-site owned landmark. Lock preserves ownership through game end, cancels rival attempts and pending rights, and rejects any new start or retry. No card breaks a permanent lock.

## 5. Card economy
Teams start with empty hands, draw from one shared 60-card deck, and hold at most 5 cards each. The creator-authored effort tier determines reward size. A full hand still receives offers and can replace cards or decline all. Offers expire after 60 game seconds or at cutoff without affecting discoveries or ownership. The game clock and queue decisions continue during offers. See the [card compendium](03-tactical-card-compendium.md) for tiers, reshuffle and card rules.

## 6. Deadline and scoring (D06)
The server deadline is a hard cutoff. Count only valid server-confirmed success strictly before the cutoff and any applicable lock. A photo upload by itself does not establish success. Apply earlier due scheduled transitions chronologically before an incoming action, and apply a scheduled transition before a player action at the same timestamp. The deadline wins at its boundary, so protection expiring exactly then cannot transfer ownership. Cancel unfinished challenges, expire Claim Rights and outstanding offers, end active effects, and freeze scores. No overtime, sudden death or special scoring.

Rank teams by owned landmarks first, then unique discoveries. Ties on both share victory. Permanent locks grant no extra points. Completed discoveries persist. Remaining cards do not score. Recap ownership, discoveries, learning and shared winners. An organizer may lead a post-game Discovery Exchange.

## 7. Engineering invariants and history
Authorize and commit transitions atomically and idempotently. Persist event timestamps and reconcile due events idempotently after restart. Do not infer presence during an outage. Enforce private state and explicit card visibility at the server. Separate test inputs from field play.

Retain significant chronological gameplay events for authorized participants and organizers to discuss after play. Confirmed photo outcomes are factual history independent of the stored photo bytes. History shows actual facts, including where competitive indicators were deceptive. Keep raw GPS trails and request logs out of product history. Automated cheat detection, reporting, in-app disqualification and score recomputation are outside scope. Under D17, only current members of the submitting team and the current organizer may access accepted Claim photo bytes for a private post-game debrief. Tell players the purpose, who may access the photos, and the retention period before submission. Use sanitized media and authenticate every read. The maximum retention is 24 hours of real elapsed time after game end, with earlier removal on room deletion or legitimate erasure. Remove rejected or failed uploads when recovery no longer needs them. Keep bytes out of public recaps and catalog links. Keep the cutoff purge and post-game access closed wherever storage, backups or restore cannot enforce D17.

Use the [acceptance scenarios](06-acceptance.md#scenarios) and [remaining questions](05-decision-log.md#remaining-technical-and-field-questions).
