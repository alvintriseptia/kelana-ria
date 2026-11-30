import type {
  ClaimTeamClaimRightDecision,
  ClaimTeamClaimRightOutcome,
  ClaimTeamClaimRightView,
  ClaimTeamLandmarkOwnership,
  ClaimTeamOwnershipResolution,
  LocationFix,
} from "@kelana-ria/contracts";
import type { GpsCheckOutcome } from "../seek-engine/geo-evaluator.js";

const protectionMs = 5 * 60_000;
const decisionMs = 30_000;
const graceMs = 60_000;

export type ClaimTeamOwnership = {
  landmarkId: string;
  ownerTeamId: string;
  protectedUntil: number;
  locked?: boolean;
};

type DecisionReceipt = Pick<ClaimTeamClaimRightDecision, "rightId" | "type">;

type Right = {
  id: string;
  teamId: string;
  landmarkId: string;
  decisionExpiresAt: number;
  queued: boolean;
  lastFixAt: number;
  verifyAfter: number;
  presence: { verifiedUntil: number } | { graceExpiresAt: number };
};

export function createClaimTeamQueue({
  ownership, deadline, maxFixAgeMs, verify,
}: {
  ownership: Map<string, ClaimTeamOwnership>;
  deadline: number;
  maxFixAgeMs: number;
  verify: (landmarkId: string, fix: LocationFix, at: number) => GpsCheckOutcome;
}) {
  const rights = new Map<string, Right>();
  const queues = new Map<string, Right[]>();
  const outcomes = new Map<string, ClaimTeamClaimRightOutcome>();
  const decisions = new Map<string, Map<string, DecisionReceipt>>();

  function verifiedUntil(fixAt: number) {
    // Millisecond clocks accept a fix at the inclusive freshness limit.
    return Math.floor(fixAt + maxFixAgeMs) + 1;
  }

  function currentOwnership(landmarkId: string, at: number): ClaimTeamLandmarkOwnership {
    const owner = ownership.get(landmarkId);
    if (!owner) return { status: "unclaimed" };
    if (owner.locked) return { status: "locked", ownerTeamId: owner.ownerTeamId };
    if (owner.protectedUntil > Math.min(at, deadline)) {
      return { status: "protected", ownerTeamId: owner.ownerTeamId, protectedUntil: owner.protectedUntil };
    }
    return { status: "claimed", ownerTeamId: owner.ownerTeamId };
  }

  function acquire(landmarkId: string, ownerTeamId: string, at: number) {
    ownership.set(landmarkId, { landmarkId, ownerTeamId, protectedUntil: at + protectionMs });
  }

  function offerOrAcquire(teamId: string, landmarkId: string, id: string, fixAt: number, at: number): ClaimTeamOwnershipResolution {
    const owner = ownership.get(landmarkId);
    if ((!owner || owner.protectedUntil <= at) && !queues.has(landmarkId)) {
      acquire(landmarkId, teamId, at);
      return "acquired";
    }
    rights.set(teamId, {
      id, teamId, landmarkId,
      decisionExpiresAt: Math.min(at + decisionMs, deadline), queued: false,
      lastFixAt: fixAt, verifyAfter: -Infinity, presence: { verifiedUntil: verifiedUntil(fixAt) },
    });
    return "conditional-right";
  }

  function finish(right: Right, reason: ClaimTeamClaimRightOutcome["reason"], at: number) {
    rights.delete(right.teamId);
    outcomes.set(right.teamId, { rightId: right.id, landmarkId: right.landmarkId, reason, at });
    const entries = queues.get(right.landmarkId);
    if (entries && right.queued) {
      entries.splice(entries.indexOf(right), 1);
      if (entries.length === 0) queues.delete(right.landmarkId);
    }
  }

  function cancelForLock(landmarkId: string, at: number) {
    for (const right of rights.values()) {
      if (right.landmarkId === landmarkId) finish(right, "landmark-locked", at);
    }
  }

  function enterGrace(right: Right, at: number) {
    if ("verifiedUntil" in right.presence) right.presence = { graceExpiresAt: at + graceMs };
  }

  function settle(landmarkId: string, at: number) {
    const head = queues.get(landmarkId)?.[0];
    const owner = ownership.get(landmarkId);
    if (at >= deadline || !head || "graceExpiresAt" in head.presence || owner?.locked ||
        (owner && owner.protectedUntil > at)) return;
    acquire(landmarkId, head.teamId, at);
    finish(head, "acquired", at);
  }

  function nextEventAt() {
    let next = deadline;
    for (const right of rights.values()) {
      if (!right.queued) next = Math.min(next, right.decisionExpiresAt);
      const presence = right.presence;
      next = Math.min(next, "verifiedUntil" in presence ? presence.verifiedUntil : presence.graceExpiresAt);
    }
    for (const [landmarkId, [head]] of queues) {
      const owner = ownership.get(landmarkId);
      if (owner && !owner.locked && "verifiedUntil" in head.presence) next = Math.min(next, owner.protectedUntil);
    }
    return next;
  }

  function advance(at: number) {
    if (rights.size === 0) return;
    for (let due = nextEventAt(); due <= at && due < deadline; due = nextEventAt()) {
      // Apply every loss of eligibility at this timestamp before checking a queue head.
      for (const right of rights.values()) {
        const presence = right.presence;
        if (!right.queued && right.decisionExpiresAt <= due) finish(right, "decision-expired", due);
        else if ("graceExpiresAt" in presence && presence.graceExpiresAt <= due) finish(right, "presence-expired", due);
        else if ("verifiedUntil" in presence && presence.verifiedUntil <= due) enterGrace(right, due);
      }
      for (const landmarkId of queues.keys()) settle(landmarkId, due);
    }
    if (at >= deadline) {
      for (const right of rights.values()) finish(right, "game-ended", deadline);
    }
  }

  function receiveFix(right: Right, fix: LocationFix, at: number): string | undefined {
    const timestamp = fix?.timestamp;
    const orderedSample = Number.isFinite(timestamp) && timestamp >= 0 && timestamp <= at;
    if (orderedSample && (timestamp < right.lastFixAt || timestamp <= right.verifyAfter)) return "stale-fix";
    const check = verify(right.landmarkId, fix, at);
    if (check.ok) {
      if ("graceExpiresAt" in right.presence && timestamp === right.lastFixAt) return "stale-fix";
      right.lastFixAt = timestamp;
      right.presence = { verifiedUntil: verifiedUntil(timestamp) };
      settle(right.landmarkId, at);
      return;
    }
    if (check.error === "outside-radius") {
      finish(right, "departed", at);
      settle(right.landmarkId, at);
    } else {
      if (orderedSample) right.lastFixAt = timestamp;
      enterGrace(right, at);
    }
    return check.error;
  }

  function decide(teamId: string, input: ClaimTeamClaimRightDecision, at: number): string | undefined {
    const receipts = decisions.get(teamId) ?? new Map<string, DecisionReceipt>();
    const prior = receipts.get(input.actionId);
    if (prior) {
      if (prior.rightId !== input.rightId || prior.type !== input.type) return "action-conflict";
      return;
    }
    if (at >= deadline) return "game-ended";
    const right = rights.get(teamId);
    if (right?.id !== input.rightId) return "claim-right-closed";
    if (input.type === "wait") {
      if (right.queued) return "already-queued";
      const error = receiveFix(right, input.fix, at);
      if (error) return error;
      const entries = queues.get(right.landmarkId) ?? [];
      entries.push(right);
      queues.set(right.landmarkId, entries);
      right.queued = true;
    } else {
      finish(right, "abandoned", at);
    }
    receipts.set(input.actionId, { rightId: input.rightId, type: input.type });
    decisions.set(teamId, receipts);
    settle(right.landmarkId, at);
  }

  function presence(teamId: string, rightId: string, fix: LocationFix, at: number): string | undefined {
    if (at >= deadline) return "game-ended";
    const right = rights.get(teamId);
    if (right?.id !== rightId) return "claim-right-closed";
    return receiveFix(right, fix, at);
  }

  function losePresence(teamId: string, rightId: string, at: number): string | undefined {
    if (at >= deadline) return "game-ended";
    const right = rights.get(teamId);
    if (right?.id !== rightId) return "claim-right-closed";
    // A sample in the same millisecond cannot establish presence after this loss.
    right.verifyAfter = at;
    enterGrace(right, at);
  }

  function captainChanging(teamId: string, at: number) {
    const right = rights.get(teamId);
    if (right) losePresence(teamId, right.id, at);
  }

  function view(teamId: string, at: number): ClaimTeamClaimRightView | null {
    const right = rights.get(teamId);
    if (!right) return null;
    const entries = queues.get(right.landmarkId) ?? [];
    const ahead = right.queued ? entries.indexOf(right) : entries.length;
    const remainingProtection = Math.max((ownership.get(right.landmarkId)?.protectedUntil ?? at) - at, 0);
    const waitMs = remainingProtection + ahead * protectionMs;
    const unverifiedAhead = entries.slice(0, ahead).some(entry => "graceExpiresAt" in entry.presence);
    const presence: ClaimTeamClaimRightView["presence"] = "graceExpiresAt" in right.presence
      ? { status: "unverified", graceExpiresAt: right.presence.graceExpiresAt }
      : { status: "verified" };
    const common = {
      id: right.id,
      landmarkId: right.landmarkId,
      estimatedWaitMs: unverifiedAhead || presence.status === "unverified" || at + waitMs >= deadline ? null : waitMs,
      presence,
    };
    return right.queued ? { ...common, status: "queued", position: ahead + 1 }
      : { ...common, status: "decision", prospectivePosition: ahead + 1, decisionExpiresAt: right.decisionExpiresAt };
  }

  return {
    currentOwnership, offerOrAcquire, advance, decide, presence, losePresence, captainChanging, cancelForLock, view,
    hasRight: (teamId: string) => rights.has(teamId),
    lastOutcome: (teamId: string) => {
      const outcome = outcomes.get(teamId);
      return outcome ? { ...outcome } : null;
    },
  };
}
