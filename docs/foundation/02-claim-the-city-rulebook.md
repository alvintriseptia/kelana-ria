# Claim the City — Rulebook v1.0

Status: approved product baseline; unresolved details in the [decision log](05-decision-log.md) block affected implementation. Reference edition: Rediscover Blok M. All durations are game time; exact session defaults below are not universal capacity claims.

## 1. Mode and participants (D01–D03)
Teams-only multiplayer. Solo and FFA are deferred, not legacy supported modes. A team owns its discoveries, active challenge, tactical hand, reward offers, Claim Rights, queue membership, lock token, effects and score. Players retain individual identities, credentials and lobby state. One captain executes gameplay actions; teammates can view their authorized team state and participate in real-world discussion. Server must reject gameplay mutations by non-captains. All teammates stay together on foot; only the captain must perform real GPS verification. Honor system and organizer oversight address co-location; GPS does not prove that everyone is together. No running, mandatory spending, unsafe tasks or disruptive interactions. Captain succession/recovery and freshness rules remain open.

## 2. Flagship parameters
120 minutes; 16 candidate landmarks; 4–6 teams, target 3–4 members and 16–24 participants total (choose a compatible combination); challenges estimated 3–10 minutes. Blok M Core only. These are working test parameters, not field-verified capacities. Distinct starting points are proposed; final starts, route times, content and safety require field verification.

## 3. Challenge lifecycle (D04–D05)
- Challenges are authentic place-specific tasks, verified by the engine. Multiple independent teams may attempt the same available landmark concurrently. No answer keys exposed to players while retry is possible; successful discovery may reveal the learning explanation.
- One successful completion per team per landmark. Each success records an immutable discovery, earns card reward and creates a conditional one-time Claim Right. Losing ownership or abandoning a right does not undo a recorded success or earned reward.
- Unlimited failed retries, subject to 20-minute cooldown per team per landmark. The team can explore other landmarks meanwhile. Second Chance clears an active retry cooldown immediately, once per team per landmark; it cannot bypass lock or other eligibility rules.
- Incorrect answers and timeout are proposed failure triggers; technical failure is not a gameplay failure (proposed classification). Resolve multi-step failure semantics, abort and exact timeout rules before challenge implementation. No repeated successful attempts or duplicate reward.
- Strict Permanent Lock: immediately prevents all new attempts and retries, cancels rival in-flight challenges without new discovery/reward, invalidates pending Claim Rights and preserves already-earned discoveries/rewards. No exception for an attempt that was started earlier. Ordinary claim/steal, temporary protection, and Curse do not interrupt an otherwise valid active challenge.

## 4. Ownership and Claim Right
No zones or zone score; each landmark has at most one owning team and is worth one point. Logical states: unclaimed, claimed (unprotected), temporarily protected, permanently locked. Protection is an attribute of ownership, queue a separate state.
- On successful completion at an unclaimed or unprotected eligible landmark, acquire ownership immediately, subject to valid prior FIFO rights. Every acquisition creates fresh 5-minute protection.
- If temporarily protected, choose Wait or Abandon. A Claim Right cannot be saved for later, traded or reused. Abandon forfeits the right only. Wait enters FIFO by server order of joining, with on-site presence. Queue position and estimated wait are visible; estimates may change after defense or departure.
- On protection expiry, first eligible on-site queued team receives ownership automatically (no tap race); new protection starts, other waiting teams choose whether to continue. Leaving queue forfeits the right. Exact decision timeout, presence grace, simultaneous entry/expiry ordering and whether one active activity is enforced remain specification gates.
- Shield extends currently active protection by 2 minutes once per ownership cycle; no stacking. Only the owner on-site can activate it. No changes to queue priority.
- One Permanent Lock Token per team, separate from the hand. Activate only on an owned landmark while on-site. It is consumed once; ownership remains until game end. Lock cancels attempts and pending rights as specified above. No card can break it.

## 5. Card economy
One shared team deck, 60 cards / 22 types, max 5 in hand. Start empty is the working baseline. Draw 1–4 offers and keep 1–2 according to reward tier. Proposed tiers: 3–4m draw 1 keep 1; 5–6m draw 2 keep 1; 7–8m draw 3 keep 1–2; 9–10m draw 4 keep 1–2. A full hand may decline all or exchange old cards; the reward offer is not blocked merely because the hand is full. A discovery earns its reward even if no ownership is acquired. No reward for canceled or failed challenges. See the [tactical card compendium](03-tactical-card-compendium.md) for costs, timing and unresolved details.

## 6. Deadline and scoring (D06)
Hard cutoff at server deadline: no overtime, grace period, sudden death, double points or special endgame rules. Only valid transitions effective strictly before cutoff count; expiry at the exact deadline does not cause a new transfer. Cancel unfinished challenges, expire pending Claim Rights, terminate active effects and freeze score. Completed discoveries persist; remaining cards confer no score. Unselected offers expire. Server time, not device time, decides eligibility. Treatment of pending photo review/auto-approval and deterministic ordering/recovery at tied timestamps must be specified; proposed baseline is only server-confirmed success before cutoff counts, including valid scheduled events due before cutoff.

Rank lexicographically by (1) owned landmarks, (2) unique discoveries, (3) shared victory if both equal. Permanent locks do not give extra points. No forced single winner. Recap should show discovery, ownership, memorable learning and shared winners; richer recap design remains scoped separately. Discovery Exchange is an organizer-led proposed activity after play.

## 7. Engineering invariants
Server-authoritative atomic and idempotent transitions; no duplicated ownership, reward, lock, sacrifice or transfer. Validate captain role, presence and eligibility on the server. Preserve actual game facts, team-private state and organizer safety visibility; only explicitly supported masking/decoy effects modify permitted viewer projections. Separate test and field inputs. See the [acceptance scenarios](06-acceptance.md#scenarios) and [remaining gates](05-decision-log.md#outstanding-semantic-gates-not-approved-by-this-document).
