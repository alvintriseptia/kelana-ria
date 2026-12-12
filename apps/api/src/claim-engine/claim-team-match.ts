import { randomUUID } from "node:crypto";
import { CLAIM_TEAM_PHOTO_NOTICE, matchesClaimInputAnswer } from "@kelana-ria/contracts";
import type {
  ClaimTeamAttemptCancellation,
  ClaimTeamCardType,
  ClaimTeamChallenge,
  ClaimTeamChallengeAnswer,
  ClaimTeamChallengeFailure,
  ClaimTeamChallengeResponse,
  ClaimTeamChallengeView,
  ClaimTeamClaimRightDecision,
  ClaimTeamCurseAction,
  ClaimTeamCurseCard,
  ClaimTeamCurseView,
  ClaimTeamMinorCurse,
  ClaimTeamDiscovery,
  ClaimTeamEspionageAction,
  ClaimTeamExtraDrawAction,
  ClaimTeamFilteringAction,
  ClaimTeamFilteringCard,
  ClaimTeamHistoryFact,
  ClaimTeamLandmarkDefinition,
  ClaimTeamLandmarkOwnership,
  ClaimTeamLandmarkOwnershipView,
  ClaimTeamMatchOverview,
  ClaimTeamMatchResult,
  ClaimTeamOwnershipResolution,
  ClaimTeamPermanentLockAction,
  ClaimTeamPermanentLockToken,
  ClaimTeamRecycleAction,
  ClaimTeamRulebookPack,
  ClaimTeamRewardOffer,
  ClaimTeamRewardSelection,
  ClaimTeamSecondChanceAction,
  ClaimTeamShieldAction,
  ClaimTeamStanding,
  ClaimTeamWiretapCardType,
  ClaimTeamWiretapEvent,
  GeoSnapshot,
  LocationFix,
} from "@kelana-ria/contracts";
import { verifyGpsAtPoint, type GpsCheckOutcome } from "../seek-engine/geo-evaluator.js";
import { haversineMeters, isValidCoordinate } from "../seek-engine/rulebook-validator.js";
import { InvalidPhotoError, sanitizeSeekPhoto } from "../seek-photo.js";
import type { createClaimTeamLobby } from "./claim-team-lobby.js";
import { createClaimTeamQueue, type ClaimTeamOwnership, type ClaimTeamQueueState } from "./claim-team-queue.js";
import { createClaimTeamTacticalDeck, isClaimTeamCardType, type ClaimTeamTacticalDeckState } from "./claim-team-tactical-deck.js";
import { claimTeamRewardTier, maxRewardDraw } from "./claim-team-reward-tiers.js";
import { validateClaimTeamRulebook } from "./claim-team-validator.js";

const cooldownMs = 20 * 60_000;
const shieldExtensionMs = 120_000;
const curseCards = {
  "broken-signal": { durationMs: 5 * 60_000, sacrifices: 1 },
  "empty-pocket": { durationMs: 10 * 60_000, sacrifices: 1 },
  fog: { durationMs: 8 * 60_000, sacrifices: 1 },
  memory: { durationMs: 6 * 60_000, sacrifices: 1 },
  "open-hand": { durationMs: 4 * 60_000, sacrifices: 1 },
  "fragile-shield": { durationMs: 5 * 60_000, sacrifices: 1 },
  "silent-hand": { durationMs: 5 * 60_000, sacrifices: 1 },
  detour: { durationMs: 5 * 60_000, sacrifices: 2 },
} satisfies Record<ClaimTeamCurseCard, { durationMs: number; sacrifices: number }>;
const safePassageMs = 5 * 60_000;
const espionageDurations = {
  undercover: 5 * 60_000, decoy: 3 * 60_000, stakeout: 15 * 60_000, wiretap: 10 * 60_000,
} satisfies Record<Exclude<ClaimTeamEspionageAction["cardType"], "double-agent">, number>;
const wiretapAllowTargetTeam: ReadonlySet<ClaimTeamWiretapCardType> = new Set([
  "fog", "detour", "empty-pocket", "silent-hand", "fragile-shield", "memory", "broken-signal", "open-hand",
  "double-agent", "wiretap",
]);
const wiretapAllowedCards: ReadonlySet<ClaimTeamWiretapCardType> = new Set([
  ...wiretapAllowTargetTeam,
  "shield", "counter", "safe-passage",
  "fortune", "trade-off", "extra-draw", "recycle", "second-chance",
  "undercover", "decoy", "stakeout",
]);
const filteringCards = {
  fortune: { draw: 4, keep: 1, sacrifices: 0 },
  "trade-off": { draw: 3, keep: 2, sacrifices: 1 },
} satisfies Record<ClaimTeamFilteringCard, { draw: number; keep: number; sacrifices: number }>;
const curseReceiptImmunityMs = 20 * 60_000;
const curseEndImmunityMs = 5 * 60_000;
const rewardTimeMs = 60_000;

type Landmark = ClaimTeamLandmarkDefinition & { challenge: ClaimTeamChallenge };
type Attempt = {
  id: string;
  landmark: Landmark;
  startedAt: number;
  deadline: number;
  lastFix: { captainRevision: number; timestamp: number };
  sampled?: { success: boolean; order: number };
};
type Cooldown = { reason: ClaimTeamChallengeFailure; until: number; attemptId: string };
type Completed = { actionId: string; result: { ok: true; ownership: ClaimTeamOwnershipResolution } };
type RewardOffer = Omit<ClaimTeamRewardOffer, "status"> & (
  | { status: "pending" }
  | { status: "expired" | "game-ended" | "empty"; resolvedAt: number }
  | { status: "confirmed" | "declined"; resolvedAt: number; receipt: ClaimTeamRewardSelection }
);
type ActiveCard = { sourceTeamId: string; instanceId: string; activationId: string };
type TimedCard = ActiveCard & { startedAt: number; expiresAt: number };
type LandmarkEffect = TimedCard & { landmarkId: string };
type TargetTeamEffect = TimedCard & { targetTeamId: string };
type Curse = TimedCard & ({ cardType: ClaimTeamMinorCurse } | { cardType: "detour"; landmarkId: string }) &
  { endedAt?: number; endReason?: EffectEnd; immunityReleased?: boolean };
type EffectEnd = "expired" | "countered" | "game-ended" | "discovered-elsewhere" | "next-discovery" | "signal-seen";

type Team = {
  id: string;
  attempt?: Attempt;
  cooldowns: Map<string, Cooldown>;
  secondChanceUsed: Set<string>;
  starts: Map<string, { id: string; landmarkId: string }>;
  discoveries: Map<string, ClaimTeamDiscovery>;
  completions: Map<string, Completed>;
  rewardOffers: RewardOffer[];
  curse?: Curse;
  safePassage?: TimedCard;
  undercover?: TimedCard;
  decoy?: LandmarkEffect;
  stakeout?: LandmarkEffect;
  stakeoutSignal?: NonNullable<ClaimTeamChallengeView["stakeoutSignal"]>;
  doubleAgentResult?: NonNullable<ClaimTeamChallengeView["doubleAgentResult"]>;
  wiretap?: TargetTeamEffect;
  wiretapSequence?: number;
  wiretapEvents?: ClaimTeamWiretapEvent[];
  extraDraw?: ActiveCard;
  filteringUsed?: boolean;
  permanentLockToken: ClaimTeamPermanentLockToken;
  attemptCancellations: ClaimTeamAttemptCancellation[];
};

type SavedAttempt = Omit<Attempt, "landmark"> & { landmarkId: string };
type SavedTeam = Omit<Team, "attempt" | "cooldowns" | "secondChanceUsed" | "starts" | "discoveries" | "completions" | "rewardOffers"> & {
  rewardOffers?: RewardOffer[];
  attempt?: SavedAttempt;
  cooldowns: [string, Cooldown][];
  secondChanceUsed?: string[];
  starts: [string, { id: string; landmarkId: string }][];
  discoveries: [string, ClaimTeamDiscovery][];
  completions: [string, Completed][];
};
export type ClaimTeamMatchState = {
  deadline: number;
  teams: SavedTeam[];
  ownership: ClaimTeamOwnership[];
  queue: ClaimTeamQueueState;
  finalResult: ClaimTeamMatchResult | null;
  tacticalDeck?: ClaimTeamTacticalDeckState;
};

type ClaimVirtualInputs = {
  availableAt: (teamId: string, landmarkId: string) => boolean;
  reachableLandmarks: (teamId: string, at: number) => ReadonlySet<string>;
  nextArrivalAt: () => number;
  advance: (at: number) => void;
  finish: (at: number) => void;
  sample: (landmarkId: string, effortMinutes: number) => { durationMs: number; success: boolean; order: number };
};

type Submission = {
  attemptId: string;
  actionId: string;
  fix: LocationFix;
  responses: ClaimTeamChallengeResponse[];
};
export type ClaimTeamPreparedSubmission = Omit<Submission, "responses"> & {
  captainRevision: number;
  correct: boolean;
  photos: Buffer[];
  photoError?: string;
};

type Reply = { ok: false; error: string };
const reject = (error: string): Reply => ({ ok: false, error });
const isActionId = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 100;

function instructions({ steps }: ClaimTeamChallenge): NonNullable<ClaimTeamChallengeView["attempt"]>["steps"] {
  return steps.map(step => {
    const { primitive, prompt } = step;
    if (primitive === "observation_mcq") {
      return { primitive, prompt, choices: step.choices.map(({ id, label }) => ({ id, label })) };
    }
    if (primitive === "observation_input") return { primitive, prompt, inputMode: step.inputMode };
    return { primitive, prompt };
  });
}

function answerKey({ steps }: ClaimTeamChallenge): ClaimTeamChallengeAnswer[] {
  return steps.map(step => {
    if (step.primitive === "observation_mcq") {
      const correct = step.choices.find(choice => choice.id === step.correctChoiceId);
      if (correct) return { choiceId: correct.id, label: correct.label };
    }
    if (step.primitive === "observation_input") {
      return {
        ...(step.acceptedAnswers ? { acceptedAnswers: [...step.acceptedAnswers] } : {}),
        ...(step.numericRange ? { numericRange: { ...step.numericRange } } : {}),
      };
    }
    return null;
  });
}

function readResponses(challenge: ClaimTeamChallenge, input: unknown): ClaimTeamChallengeResponse[] | undefined {
  if (!Array.isArray(input) || input.length !== challenge.steps.length) return;
  const responses: ClaimTeamChallengeResponse[] = [];
  for (const [index, step] of challenge.steps.entries()) {
    const response = input[index];
    if (!response || typeof response !== "object" || Object.keys(response).length !== 1) return;
    if (step.primitive === "observation_mcq" && step.choices.some(choice => choice.id === response.choiceId)) {
      responses.push({ choiceId: response.choiceId });
    } else if (step.primitive === "observation_input" && typeof response.inputValue === "string" && response.inputValue.trim()) {
      responses.push({ inputValue: response.inputValue });
    } else if (step.primitive === "photo_proof" && typeof response.photoBase64 === "string") {
      responses.push({ photoBase64: response.photoBase64 });
    } else {
      return;
    }
  }
  return responses;
}

export function createClaimTeamMatch({
  pack,
  snapshot,
  lobby,
  now,
  initialOwnership = [],
  preparePhoto = sanitizeSeekPhoto,
  storePhotos,
  restored,
  virtual,
  record = () => {},
}: {
  pack: ClaimTeamRulebookPack;
  snapshot: GeoSnapshot;
  lobby: Pick<NonNullable<ReturnType<typeof createClaimTeamLobby>>, "memberAuthority" | "teamIds" | "beforeCaptainTransfer">;
  now: () => number;
  initialOwnership?: ClaimTeamOwnership[];
  preparePhoto?: (encoded: string) => Promise<Buffer>;
  restored?: ClaimTeamMatchState;
  virtual?: ClaimVirtualInputs;
  record?: (fact: ClaimTeamHistoryFact) => void;
  // Write the batch provisionally and call canCommit before committing. Return a private, discardable receipt
  // only after successful storage. An absent receipt or a thrown error leaves no accepted batch.
  storePhotos: (
    attemptId: string,
    photos: readonly Buffer[],
    canCommit: () => boolean,
    meta?: { teamId: string; landmarkId: string },
  ) => { discard: () => void } | undefined;
}) {
  if (!validateClaimTeamRulebook(pack, snapshot).ok || !pack.geography.landmarks.length) {
    throw new Error("Invalid Claim team edition");
  }
  const ownershipPolicy = pack.session.ownershipPolicy ?? "contestable";
  const rewardPolicy = pack.session.rewardPolicy;
  const firstClaim = ownershipPolicy === "first-claim";
  const claimedError = firstClaim ? "landmark-claimed" : "landmark-locked";
  const geography = structuredClone(pack.geography);
  const gps = {
    checkInRadiusMeters: geography.checkInRadiusMeters,
    maxGpsAccuracyMeters: Math.min(50, geography.maxGpsAccuracyMeters),
    maxGpsFixAgeMs: Math.min(15_000, geography.maxGpsFixAgeMs),
  };
  const landmarks = new Map<string, Landmark>();
  for (const landmark of geography.landmarks) {
    if (!landmark.challenge) throw new Error("Every Claim match landmark requires an authored challenge");
    landmarks.set(landmark.id, { ...landmark, challenge: landmark.challenge });
  }

  const teams = new Map<string, Team>();
  const saved = restored && structuredClone(restored);
  const tacticalDeck = createClaimTeamTacticalDeck(lobby.teamIds, saved?.tacticalDeck, undefined, pack.session.tacticalDeckPreset);
  for (const teamId of lobby.teamIds) {
    const previous = saved?.teams.find(team => team.id === teamId);
    if (saved && !previous) throw new Error("Invalid saved Claim team");
    let attempt: Attempt | undefined;
    if (previous?.attempt) {
      const { landmarkId, ...timing } = previous.attempt;
      const landmark = landmarks.get(landmarkId);
      if (!landmark) throw new Error("Invalid saved Claim attempt");
      attempt = { ...timing, landmark };
    }
    teams.set(teamId, {
      id: teamId, attempt, cooldowns: new Map(previous?.cooldowns), starts: new Map(previous?.starts),
      secondChanceUsed: new Set(previous?.secondChanceUsed),
      discoveries: new Map(previous?.discoveries), completions: new Map(previous?.completions),
      permanentLockToken: firstClaim ? { status: "unavailable" } : previous?.permanentLockToken ?? { status: "available" },
      attemptCancellations: previous?.attemptCancellations ?? [],
      rewardOffers: previous?.rewardOffers ?? [],
      ...(previous?.curse ? { curse: previous.curse } : {}),
      ...(previous?.safePassage ? { safePassage: previous.safePassage } : {}),
      ...(previous?.undercover ? { undercover: previous.undercover } : {}),
      ...(previous?.decoy ? { decoy: previous.decoy } : {}),
      ...(previous?.stakeout ? { stakeout: previous.stakeout } : {}),
      ...(previous?.stakeoutSignal ? { stakeoutSignal: previous.stakeoutSignal } : {}),
      ...(previous?.doubleAgentResult ? { doubleAgentResult: previous.doubleAgentResult } : {}),
      ...(previous?.wiretap ? { wiretap: previous.wiretap } : {}),
      ...(previous?.wiretapSequence ? { wiretapSequence: previous.wiretapSequence } : {}),
      ...(previous?.wiretapEvents?.length ? { wiretapEvents: previous.wiretapEvents } : {}),
      ...(previous?.extraDraw ? { extraDraw: previous.extraDraw } : {}),
      ...(previous?.filteringUsed ? { filteringUsed: true } : {}),
    });
  }
  const ownership = new Map<string, ClaimTeamOwnership>();
  for (const item of saved?.ownership ?? initialOwnership) {
    if (!landmarks.has(item.landmarkId) || !teams.has(item.ownerTeamId) || ownership.has(item.landmarkId) ||
        !Number.isFinite(item.protectedUntil) || (firstClaim && !item.locked)) {
      throw new Error("Invalid Claim landmark ownership");
    }
    ownership.set(item.landmarkId, { ...item });
  }
  let deadline = saved?.deadline ?? now() + pack.session.durationMs;
  if (!saved) record({ activity: "match", kind: "started", at: deadline - pack.session.durationMs });
  let finalResult = saved?.finalResult ?? null;
  function verify(teamId: string, point: Landmark, fix: LocationFix | undefined, at: number): GpsCheckOutcome {
    if (virtual) return virtual.availableAt(teamId, point.id)
      ? { ok: true, distanceMeters: 0 } : { ok: false, error: "outside-radius" };
    if (!fix) return { ok: false, error: "invalid-fix" };
    return verifyGpsAtPoint(point, fix, at, gps, point.interactionRadiusMeters);
  }
  const queue = createClaimTeamQueue({
    ownership, deadline, maxFixAgeMs: gps.maxGpsFixAgeMs, restored: saved?.queue, record, virtual: Boolean(virtual),
    verify: (teamId, id, fix, at) => {
      const point = landmarks.get(id);
      if (!point) throw new Error("Claim Right refers to an unknown landmark");
      return verify(teamId, point, fix, at);
    },
  });

  lobby.beforeCaptainTransfer(teamId => {
    const at = reconcile();
    if (at >= deadline) return "game-ended";
    if (!virtual) queue.captainChanging(teamId, at);
    record({ activity: "team", kind: "captain-changed", teamId, at });
    return undefined;
  });

  function fail(team: Team, attempt: Attempt, reason: ClaimTeamChallengeFailure, at: number) {
    team.attempt = undefined;
    team.cooldowns.set(attempt.landmark.id, { reason, until: at + cooldownMs, attemptId: attempt.id });
    record({ activity: "challenge", kind: "closed", teamId: team.id, landmarkId: attempt.landmark.id, reason, at });
  }

  function cancelAttempt(team: Team, attempt: Attempt, reason: ClaimTeamAttemptCancellation["reason"], at: number) {
    team.attempt = undefined;
    team.attemptCancellations.push({ attemptId: attempt.id, landmarkId: attempt.landmark.id, at, reason });
    record({ activity: "challenge", kind: "closed", teamId: team.id, landmarkId: attempt.landmark.id, reason, at });
  }

  function cancelAttemptsAt(landmarkId: string, reason: ClaimTeamAttemptCancellation["reason"], at: number, except?: Team) {
    for (const team of teams.values()) {
      const attempt = team.attempt;
      if (team !== except && attempt?.landmark.id === landmarkId) cancelAttempt(team, attempt, reason, at);
    }
  }

  function standings(): ClaimTeamStanding[] {
    const owned = new Map<string, number>();
    for (const { ownerTeamId } of ownership.values()) {
      owned.set(ownerTeamId, (owned.get(ownerTeamId) ?? 0) + 1);
    }
    const compare = (a: Omit<ClaimTeamStanding, "rank">, b: Omit<ClaimTeamStanding, "rank">) =>
      b.ownedLandmarks - a.ownedLandmarks || (firstClaim ? 0 : b.uniqueDiscoveries - a.uniqueDiscoveries);
    const counts = [...teams.values()].map(team => ({
      teamId: team.id, ownedLandmarks: owned.get(team.id) ?? 0, uniqueDiscoveries: team.discoveries.size,
    })).sort(compare);
    let rank = 1;
    return counts.map((team, index) => {
      const previous = counts[index - 1];
      if (previous && compare(previous, team) !== 0) {
        rank = index + 1;
      }
      return { ...team, rank };
    });
  }

  function activeCurse(team: Team) {
    return team.curse?.endedAt === undefined ? team.curse : undefined;
  }

  function curseImmunityUntil(team: Team) {
    const curse = team.curse;
    return curse ? Math.max(curse.startedAt + curseReceiptImmunityMs,
      (curse.endedAt ?? curse.expiresAt) + curseEndImmunityMs) : -Infinity;
  }

  function curseEligible(team: Team, at: number) {
    return at < deadline && !activeCurse(team) && !team.safePassage && at >= curseImmunityUntil(team);
  }

  function detourLandmarks(team: Team, at: number) {
    // An unrelated attempt or Claim Right keeps its exclusive activity, but does not make all landmarks ineligible for Detour.
    const activityLandmark = team.attempt?.landmark.id ?? queue.view(team.id, at)?.landmarkId;
    const reachable = virtual?.reachableLandmarks(team.id, at);
    const candidates = [...landmarks.keys()].filter(id => id !== activityLandmark &&
      landmarkEligibility(team, id, at) === "available" && (!reachable || reachable.has(id)));
    return candidates.length >= 2 ? candidates : [];
  }

  function curseView(team: Team, at: number, captain: boolean): ClaimTeamCurseView {
    const active = activeCurse(team);
    const immunityUntil = curseImmunityUntil(team);
    const canSelectDetour = captain && at < deadline && active?.cardType !== "silent-hand" &&
      tacticalDeck.hand(team.id).some(card => card.cardType === "detour");
    return {
      active: active ? {
        ...(active.cardType === "detour" ? { cardType: active.cardType, landmarkId: active.landmarkId } : { cardType: active.cardType }),
        expiresAt: Math.min(deadline, active.expiresAt),
      } : null,
      safePassageUntil: team.safePassage ? Math.min(deadline, team.safePassage.expiresAt) : null,
      immunityUntil: at < deadline && immunityUntil > at ? Math.min(immunityUntil, deadline) : null,
      canUseSafePassage: captain && curseEligible(team, at),
      targets: captain && at < deadline ? [...teams.values()].filter(target => target !== team)
        .map(target => {
          const eligible = curseEligible(target, at);
          return { teamId: target.id, eligible, ...(canSelectDetour && eligible ? { detourLandmarkIds: detourLandmarks(target, at) } : {}) };
        }) : [],
    };
  }

  function finishEffect(team: Team, effect: ActiveCard, cardType: ClaimTeamCurseCard | "safe-passage" | keyof typeof espionageDurations | "extra-draw", at: number, outcome: EffectEnd,
    landmarkId?: string, targetTeamId?: string) {
    if (!tacticalDeck.finishActive(effect.sourceTeamId, effect.instanceId, effect.activationId).ok) {
      throw new Error("Missing active Claim tactical instance");
    }
    const recordedTarget = targetTeamId ?? (team.id !== effect.sourceTeamId ? team.id : undefined);
    record({
      activity: "tactical", kind: "ended", teamId: effect.sourceTeamId, cardType, at, outcome,
      ...(recordedTarget ? { targetTeamId: recordedTarget } : {}),
      ...(landmarkId ? { landmarkId } : {}),
    });
  }

  function emitWiretapEvent(source: Team, cardType: ClaimTeamWiretapCardType, at: number, targetTeamId?: string) {
    if (at >= deadline || !wiretapAllowedCards.has(cardType)) return;
    const includeTarget = wiretapAllowTargetTeam.has(cardType) && typeof targetTeamId === "string" && teams.has(targetTeamId);
    for (const observer of teams.values()) {
      const wiretap = observer.wiretap;
      if (observer === source || !wiretap || wiretap.targetTeamId !== source.id || wiretap.expiresAt <= at) continue;
      const sequence = (observer.wiretapSequence ?? 0) + 1;
      observer.wiretapSequence = sequence;
      const event: ClaimTeamWiretapEvent = includeTarget
        ? { sequence, cardType, activatingTeamId: source.id, at, targetTeamId }
        : { sequence, cardType, activatingTeamId: source.id, at };
      (observer.wiretapEvents ??= []).push(event);
    }
  }

  function endCurse(team: Team, curse: Curse, at: number, outcome: EffectEnd, landmarkId?: string) {
    finishEffect(team, curse, curse.cardType, at, outcome, landmarkId ?? (curse.cardType === "detour" ? curse.landmarkId : undefined));
    curse.endedAt = at;
    curse.endReason = outcome;
  }

  function finishExtraDraw(team: Team, at: number, outcome: "next-discovery" | "game-ended", landmarkId?: string) {
    if (!team.extraDraw) return;
    finishEffect(team, team.extraDraw, "extra-draw", at, outcome, landmarkId);
    delete team.extraDraw;
  }

  function expireEffects(team: Team, at: number, outcome: "expired" | "game-ended") {
    const curse = activeCurse(team);
    if (curse && (outcome === "game-ended" || curse.expiresAt <= at)) endCurse(team, curse, at, outcome);
    // Persist the boundary so room revisions refresh target eligibility even without a player action.
    if (team.curse && at >= curseImmunityUntil(team)) team.curse.immunityReleased = true;
    const protection = team.safePassage;
    if (protection && (outcome === "game-ended" || protection.expiresAt <= at)) {
      finishEffect(team, protection, "safe-passage", at, outcome);
      delete team.safePassage;
    }
    const undercover = team.undercover;
    if (undercover && (outcome === "game-ended" || undercover.expiresAt <= at)) {
      const before = activityLandmarks(team, true);
      finishEffect(team, undercover, "undercover", at, outcome);
      delete team.undercover;
      if (outcome === "expired" && team.attempt && team.attempt.deadline > at) notifyNewActivity(team, before, at);
    }
    for (const cardType of ["decoy", "stakeout"] as const) {
      const effect = team[cardType];
      if (effect && (outcome === "game-ended" || effect.expiresAt <= at)) {
        finishEffect(team, effect, cardType, at, outcome, effect.landmarkId);
        delete team[cardType];
      }
    }
    const wiretap = team.wiretap;
    if (wiretap && (outcome === "game-ended" || wiretap.expiresAt <= at)) {
      finishEffect(team, wiretap, "wiretap", at, outcome, undefined, wiretap.targetTeamId);
      delete team.wiretap;
    }
  }

  function nextScheduledAt() {
    let due = Math.min(queue.nextEventAt(), virtual?.nextArrivalAt() ?? Infinity);
    for (const team of teams.values()) {
      const { attempt, rewardOffers, safePassage, undercover, decoy, stakeout, wiretap } = team;
      const immunityEndsAt = team.curse && !team.curse.immunityReleased ? curseImmunityUntil(team) : Infinity;
      due = Math.min(due, activeCurse(team)?.expiresAt ?? Infinity, safePassage?.expiresAt ?? Infinity,
        undercover?.expiresAt ?? Infinity, decoy?.expiresAt ?? Infinity, stakeout?.expiresAt ?? Infinity,
        wiretap?.expiresAt ?? Infinity, immunityEndsAt);
      if (attempt) due = Math.min(due, attempt.deadline);
      for (const offer of rewardOffers) {
        if (offer.status === "pending") due = Math.min(due, offer.expiresAt);
      }
    }
    return due;
  }

  function expireRewards(team: Team, at: number, status: "expired" | "game-ended") {
    for (const [index, offer] of team.rewardOffers.entries()) {
      if (offer.status !== "pending" || offer.expiresAt > at) continue;
      if (!tacticalDeck.release(team.id, offer.id, "expired").ok) throw new Error("Missing Claim reward reservation");
      team.rewardOffers[index] = { ...offer, status, resolvedAt: at };
    }
  }

  function reconcile() {
    const at = Math.max(now(), finalResult?.endedAt ?? -Infinity);
    if (finalResult) return at;
    for (let due = nextScheduledAt(); due <= at && due < deadline; due = nextScheduledAt()) {
      virtual?.advance(due);
      queue.applyScheduled(due);
      const dueAttempts: { team: Team; attempt: Attempt }[] = [];
      for (const team of teams.values()) {
        expireEffects(team, due, "expired");
        expireRewards(team, due, "expired");
        const attempt = team.attempt;
        if (attempt?.deadline === due) dueAttempts.push({ team, attempt });
      }
      // Earlier accepted virtual starts resolve first when their outcomes share a due time.
      if (virtual) dueAttempts.sort((a, b) => a.attempt.sampled!.order - b.attempt.sampled!.order);
      for (const { team, attempt } of dueAttempts) {
        if (team.attempt !== attempt) continue;
        if (attempt.sampled?.success) complete(team, attempt, attempt.id, due, 0);
        else fail(team, attempt, attempt.sampled ? "wrong-answer" : "timeout", due);
      }
    }
    if (at >= deadline) {
      virtual?.finish(deadline);
      queue.endGame();
      for (const team of teams.values()) {
        expireEffects(team, deadline, "game-ended");
        finishExtraDraw(team, deadline, "game-ended");
        expireRewards(team, deadline, "game-ended");
        if (team.attempt) cancelAttempt(team, team.attempt, "game-ended", deadline);
      }
      const finalStandings = standings();
      finalResult = {
        endedAt: deadline, standings: finalStandings,
        winnerTeamIds: finalStandings.filter(team => team.rank === 1).map(team => team.teamId),
      };
      record({ activity: "match", kind: "ended", at: deadline });
    }
    return at;
  }

  function snapshotState(): ClaimTeamMatchState {
    return structuredClone({
      deadline, ownership: [...ownership.values()], queue: queue.snapshot(), finalResult, tacticalDeck: tacticalDeck.snapshot(),
      teams: [...teams.values()].map(({ attempt, cooldowns, secondChanceUsed, starts, discoveries, completions, ...team }) => {
        const savedAttempt = attempt && {
          id: attempt.id, landmarkId: attempt.landmark.id, startedAt: attempt.startedAt,
          deadline: attempt.deadline, lastFix: attempt.lastFix,
          ...(attempt.sampled ? { sampled: attempt.sampled } : {}),
        };
        return {
          ...team, ...(savedAttempt ? { attempt: savedAttempt } : {}),
          cooldowns: [...cooldowns],
          ...(secondChanceUsed.size ? { secondChanceUsed: [...secondChanceUsed] } : {}),
          starts: [...starts], discoveries: [...discoveries], completions: [...completions],
        };
      }),
    });
  }

  function activityLandmarks(team: Team, opponent: boolean): string[] {
    const visible = new Set<string>();
    if (team.attempt && (!opponent || !team.undercover)) visible.add(team.attempt.landmark.id);
    if (opponent && team.decoy) visible.add(team.decoy.landmarkId);
    return [...visible];
  }

  function activeChallenges(viewer?: Team): ClaimTeamChallengeView["activeChallenges"] {
    return [...teams.values()].flatMap(team =>
      activityLandmarks(team, Boolean(viewer && viewer !== team)).map(landmarkId => ({ teamId: team.id, landmarkId })));
  }

  function notifyNewActivity(source: Team, before: string[], at: number) {
    if (at >= deadline) return;
    const landmarkId = activityLandmarks(source, true).find(id => !before.includes(id));
    if (!landmarkId) return;
    for (const team of teams.values()) {
      const stakeout = team.stakeout;
      if (team === source || !stakeout || stakeout.landmarkId !== landmarkId || stakeout.expiresAt <= at) continue;
      finishEffect(team, stakeout, "stakeout", at, "signal-seen", landmarkId);
      delete team.stakeout;
      team.stakeoutSignal = { teamId: source.id, landmarkId };
    }
  }

  function decoyEligible(team: Team, landmarkId: string) {
    return landmarks.has(landmarkId) && !ownership.get(landmarkId)?.locked && team.attempt?.landmark.id !== landmarkId;
  }

  function landmarkEffectView(effect?: LandmarkEffect) {
    return effect ? { landmarkId: effect.landmarkId, expiresAt: Math.min(effect.expiresAt, deadline) } : null;
  }

  function landmarkOwnership(id: string, at: number): ClaimTeamLandmarkOwnership {
    const owner = ownership.get(id);
    if (firstClaim && owner) return { status: "claimed", ownerTeamId: owner.ownerTeamId };
    return queue.currentOwnership(id, at);
  }

  function overview(): ClaimTeamMatchOverview {
    const at = reconcile();
    const result = finalResult && structuredClone(finalResult);
    return {
      now: at, deadline, ended: result !== null, ownershipPolicy, result, standings: result?.standings ?? standings(),
      activeChallenges: activeChallenges(),
      landmarks: [...landmarks.values()].map(({ id, name }) => ({ id, name, ownership: landmarkOwnership(id, at) })),
    };
  }

  function landmarkEligibility(team: Team, id: string, at: number, ignoreCooldown = false): ClaimTeamChallengeView["landmarks"][number]["eligibility"] {
    if (at >= deadline) return "game-ended";
    if (ownership.get(id)?.locked) return claimedError;
    if (team.discoveries.has(id)) return "already-discovered";
    if (!ignoreCooldown && (team.cooldowns.get(id)?.until ?? 0) > at) return "cooldown";
    const curse = activeCurse(team);
    if (curse?.cardType === "detour" && curse.landmarkId === id) return "detour-blocked";
    return "available";
  }

  function eligibility(team: Team, id: string, at: number, ignoreCooldown = false): ClaimTeamChallengeView["landmarks"][number]["eligibility"] {
    const landmark = landmarkEligibility(team, id, at, ignoreCooldown);
    if (landmark !== "available") return landmark;
    if (team.attempt) return "active-attempt";
    if (queue.hasRight(team.id)) return "pending-claim-right";
    return "available";
  }

  function ownershipView(owner: ClaimTeamLandmarkOwnership, fog: boolean): ClaimTeamLandmarkOwnershipView {
    if (!fog || owner.status === "unclaimed") return owner;
    return owner.status === "protected"
      ? { status: "protected", ownerIdentity: "hidden", protectedUntil: owner.protectedUntil }
      : { status: owner.status, ownerIdentity: "hidden" };
  }

  function revealedOpponentHands(team: Team): ClaimTeamChallengeView["revealedOpponentHands"] {
    return [...teams.values()].flatMap(target => {
      if (target === team || activeCurse(target)?.cardType !== "open-hand") return [];
      const counts = new Map<ClaimTeamCardType, number>();
      for (const { cardType } of tacticalDeck.hand(target.id)) {
        counts.set(cardType, (counts.get(cardType) ?? 0) + 1);
      }
      const cards = [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([cardType, count]) => ({ cardType, count }));
      return [{ teamId: target.id, cards }];
    });
  }

  function view(actor: string, fix?: LocationFix): ClaimTeamChallengeView | undefined {
    const authority = lobby.memberAuthority(actor);
    const team = authority && teams.get(authority.teamId);
    if (!authority || !team) return;
    const at = reconcile();
    const attempt = team.attempt;
    const cancellation = team.attemptCancellations.at(-1);
    const curse = activeCurse(team)?.cardType;
    const result = finalResult ? structuredClone(finalResult) : null;
    return {
      teamId: authority.teamId,
      isCaptain: authority.isCaptain,
      ownershipPolicy,
      now: at,
      deadline,
      ended: result !== null,
      standings: result?.standings ?? standings(),
      result,
      hand: tacticalDeck.hand(team.id),
      recyclableCards: at < deadline ? tacticalDeck.recyclable(team.id) : [],
      activeChallenges: activeChallenges(team),
      undercoverUntil: team.undercover ? Math.min(team.undercover.expiresAt, deadline) : null,
      extraDrawPending: Boolean(team.extraDraw),
      filteringAvailable: at < deadline && !team.filteringUsed,
      decoy: landmarkEffectView(team.decoy),
      stakeout: landmarkEffectView(team.stakeout),
      stakeoutSignal: team.stakeoutSignal ? { ...team.stakeoutSignal } : null,
      doubleAgentResult: team.doubleAgentResult ? { ...team.doubleAgentResult } : null,
      wiretap: team.wiretap ? { targetTeamId: team.wiretap.targetTeamId, expiresAt: Math.min(team.wiretap.expiresAt, deadline) } : null,
      wiretapEvents: (team.wiretapEvents ?? []).map(event => ({ ...event })),
      revealedOpponentHands: revealedOpponentHands(team),
      curse: curseView(team, at, authority.isCaptain),
      rewardOffers: team.rewardOffers.map(offer => {
        if (offer.status === "pending") return { ...offer, cards: tacticalDeck.reserved(team.id, offer.id) };
        const { id, landmarkId, source, issuedAt, expiresAt, drawLimit, drawCount, keepLimit, status, resolvedAt } = offer;
        return {
          id, ...(landmarkId !== undefined ? { landmarkId } : {}), ...(source !== undefined ? { source } : {}),
          issuedAt, expiresAt, drawLimit, drawCount, keepLimit, status, resolvedAt,
        };
      }),
      permanentLockToken: { ...team.permanentLockToken },
      lastAttemptCancellation: cancellation ? { ...cancellation } : null,
      claimRight: queue.view(team.id, at),
      lastClaimRightOutcome: queue.lastOutcome(team.id),
      attempt: attempt ? {
        id: attempt.id, landmarkId: attempt.landmark.id, deadline: Math.min(attempt.deadline, deadline),
        steps: virtual ? [] : instructions(attempt.landmark.challenge),
      } : null,
      photoEvidenceNotice: CLAIM_TEAM_PHOTO_NOTICE,
      landmarks: [...landmarks.values()].map(({ id, name, challenge, ...point }) => {
        const cooldown = team.cooldowns.get(id);
        const owner = landmarkOwnership(id, at);
        const showEffort = curse !== "memory" || team.discoveries.has(id);
        return {
          id, name, ownership: ownershipView(owner, curse === "fog"), eligibility: eligibility(team, id, at),
          canRequestPermanentLock: authority.isCaptain && at < deadline && team.permanentLockToken.status === "available" &&
            (owner.status === "claimed" || owner.status === "protected") && owner.ownerTeamId === team.id &&
            (!virtual || virtual.availableAt(team.id, id)),
          canRequestShield: authority.isCaptain && curse !== "fragile-shield" && owner.status === "protected" && owner.ownerTeamId === team.id &&
            !ownership.get(id)?.shieldUsed && (!virtual || virtual.availableAt(team.id, id)),
          canRequestSecondChance: authority.isCaptain && Boolean(cooldown && cooldown.until > at) &&
            !team.secondChanceUsed.has(id) && eligibility(team, id, at, true) === "available",
          canRequestDecoy: authority.isCaptain && at < deadline && !team.decoy && curse !== "broken-signal" && decoyEligible(team, id),
          ...(showEffort ? { effortMinutes: challenge.effortMinutes } : {}),
          ...(showEffort && !virtual ? {
            challengeTimeLimitMs: challenge.timeLimitMs,
            challengeStepCount: challenge.steps.length,
          } : {}),
          ...(showEffort && rewardPolicy === "extended-effort"
            ? { rewardPreview: claimTeamRewardTier(challenge.effortMinutes, rewardPolicy) } : {}),
          narrativeHook: challenge.narrativeHook,
          imageUrl: challenge.imageUrl,
          ...(fix && isValidCoordinate(fix) ? { distanceMeters: Math.round(haversineMeters(point, fix)) } : {}),
          ...(at < deadline && !ownership.get(id)?.locked && cooldown && cooldown.until > at
            ? { cooldown: { reason: cooldown.reason, until: cooldown.until } } : {}),
        };
      }),
      discoveries: structuredClone([...team.discoveries.values()]),
    };
  }

  function captainAt(actor: string) {
    const authority = lobby.memberAuthority(actor);
    const team = authority && teams.get(authority.teamId);
    if (!team || !authority?.isCaptain) return;
    const at = reconcile();
    return { team, at, authority };
  }

  function captainInventoryAction<Args extends unknown[], Result>(operation: (teamId: string, ...args: Args) => Result) {
    return (actor: string, ...args: Args) => {
      const captain = captainAt(actor);
      if (!captain) return reject("captain-only");
      if (captain.at >= deadline) return reject("game-ended");
      return operation(captain.team.id, ...args);
    };
  }

  function location(attempt: Attempt, team: Team, fix: LocationFix, at: number, captainRevision: number) {
    const landmark = attempt.landmark;
    const check = verifyGpsAtPoint(landmark, fix, at, gps, landmark.interactionRadiusMeters);
    const priorAt = attempt.lastFix.captainRevision === captainRevision ? attempt.lastFix.timestamp : -Infinity;
    if (check.ok) {
      if (fix.timestamp > priorAt) attempt.lastFix = { captainRevision, timestamp: fix.timestamp };
    } else if (check.error === "outside-radius") {
      if (fix.timestamp < Math.max(priorAt, attempt.startedAt)) {
        return { ok: false as const, error: "stale-fix" as const };
      }
      fail(team, attempt, "departed", at);
    }
    return check;
  }

  function start(actor: string, input: { landmarkId: string; actionId: string; fix?: LocationFix }) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    const landmark = landmarks.get(input.landmarkId);
    if (!landmark || !isActionId(input.actionId)) return reject("invalid-request");
    if (at >= deadline) return reject("game-ended");
    const previous = team.starts.get(input.actionId);
    if (previous) {
      if (previous.landmarkId !== landmark.id) return reject("action-conflict");
      if (ownership.get(landmark.id)?.locked) return reject(claimedError);
      return team.attempt?.id === previous.id ? { ok: true as const, attemptId: previous.id } : reject("attempt-closed");
    }
    const eligible = eligibility(team, landmark.id, at);
    if (eligible !== "available") return reject(eligible);
    const check = verify(team.id, landmark, input.fix, at);
    if (!check.ok) return reject(check.error);
    const sampled = virtual?.sample(landmark.id, landmark.challenge.effortMinutes);
    const attempt: Attempt = {
      id: randomUUID(), landmark, startedAt: at, deadline: at + (sampled?.durationMs ?? landmark.challenge.timeLimitMs),
      lastFix: { captainRevision: captain.authority.captainRevision, timestamp: input.fix?.timestamp ?? at },
      ...(sampled ? { sampled: { success: sampled.success, order: sampled.order } } : {}),
    };
    const before = activityLandmarks(team, true);
    team.attempt = attempt;
    team.starts.set(input.actionId, { id: attempt.id, landmarkId: landmark.id });
    record({ activity: "challenge", kind: "started", teamId: team.id, landmarkId: landmark.id, at });
    notifyNewActivity(team, before, at);
    return { ok: true as const, attemptId: attempt.id };
  }

  function activeAttempt(team: Team, attemptId: string, at: number): Attempt | Reply {
    if (at >= deadline) return reject("game-ended");
    const attempt = team.attempt;
    if (attempt?.id !== attemptId) {
      const cancellation = team.attemptCancellations.find(entry => entry.attemptId === attemptId);
      if (cancellation) return reject(cancellation.reason);
      const timedOut = [...team.cooldowns.values()].some(entry => entry.attemptId === attemptId && entry.reason === "timeout");
      return reject(timedOut ? "timeout" : "attempt-closed");
    }
    if (ownership.get(attempt.landmark.id)?.locked) return reject(claimedError);
    return attempt;
  }

  function abandon(actor: string, attemptId: string) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    const attempt = activeAttempt(team, attemptId, at);
    if ("error" in attempt) return attempt;
    fail(team, attempt, "abandoned", at);
    return { ok: true as const };
  }

  function presence(actor: string, attemptId: string, fix: LocationFix) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at, authority } = captain;
    const attempt = activeAttempt(team, attemptId, at);
    if ("error" in attempt) return attempt;
    const check = location(attempt, team, fix, at, authority.captainRevision);
    return check.ok ? { ok: true as const } : reject(check.error);
  }

  function decideClaimRight(actor: string, input: ClaimTeamClaimRightDecision | {
    type: "wait"; actionId: string; rightId: string; fix?: undefined;
  }) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    if (!isActionId(input.actionId) || (input.type !== "wait" && input.type !== "abandon")) return reject("invalid-request");
    const error = queue.decide(captain.team.id, input, captain.at);
    return error ? reject(error) : { ok: true as const };
  }

  function claimRightPresence(actor: string, rightId: string, fix: LocationFix) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const error = queue.presence(captain.team.id, rightId, fix, captain.at);
    return error ? reject(error) : { ok: true as const };
  }

  function claimRightConnectionLost(actor: string, rightId: string) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const error = queue.losePresence(captain.team.id, rightId, captain.at);
    return error ? reject(error) : { ok: true as const };
  }

  function permanentLock(actor: string, input: Omit<ClaimTeamPermanentLockAction, "fix"> & { fix?: LocationFix }) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    const landmark = landmarks.get(input.landmarkId);
    if (!landmark || !isActionId(input.actionId)) return reject("invalid-request");
    if (at >= deadline) return reject("game-ended");
    if (firstClaim) return reject("lock-unavailable");
    if (team.permanentLockToken.status === "spent") return reject("lock-token-spent");
    const owner = ownership.get(landmark.id);
    if (!owner || owner.ownerTeamId !== team.id) return reject("not-landmark-owner");
    if (owner.locked) return reject("landmark-locked");
    const check = verify(team.id, landmark, input.fix, at);
    if (!check.ok) return reject(check.error);

    // Commit without yielding. Photo submissions recheck the attempt before and after storage.
    owner.locked = true;
    team.permanentLockToken = { status: "spent", landmarkId: landmark.id, at };
    record({ activity: "ownership", kind: "locked", teamId: team.id, landmarkId: landmark.id, at });
    queue.cancelForLock(landmark.id, at);
    cancelAttemptsAt(landmark.id, "landmark-locked", at);
    return { ok: true as const };
  }

  function activateCurseCard(actor: string, input: ClaimTeamCurseAction) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    if (at >= deadline) return reject("game-ended");
    const { instanceId, actionId, cardType } = input;
    const attacking = "targetTeamId" in input;
    if (!isActionId(instanceId) || !isActionId(actionId) ||
        (attacking ? !Object.hasOwn(curseCards, cardType) : cardType !== "counter" && cardType !== "safe-passage")) {
      return reject("invalid-request");
    }

    const hand = tacticalDeck.hand(team.id);
    if (!hand.some(card => card.instanceId === instanceId && card.cardType === cardType)) return reject("card-unavailable");
    const curse = activeCurse(team);
    if (attacking && curse?.cardType === "silent-hand") return reject("silent-hand-active");
    const target = attacking ? teams.get(input.targetTeamId) : team;
    if (!target || (attacking && target === team)) return reject("invalid-curse-target");
    if (cardType === "counter" && !curse) return reject("no-active-curse");
    if (cardType !== "counter" && !curseEligible(target, at)) return reject("curse-protected");
    const landmarkId = input.cardType === "detour" ? input.landmarkId : undefined;
    if (input.cardType === "detour" && !detourLandmarks(target, at).includes(input.landmarkId)) {
      return reject("detour-target-unavailable");
    }
    const discards = input.cardType === "detour" ? input.sacrificeIds : attacking ? [input.sacrificeId] : [];

    const timed = cardType !== "counter";
    const payment = tacticalDeck.pay(team.id, {
      activationId: actionId, played: instanceId, requiredDiscards: attacking ? curseCards[input.cardType].sacrifices : 0,
      discards, allowSacrificeMaster: attacking, disposition: timed ? "active" : "discard",
    });
    if (!payment.ok) return payment;
    if (timed) {
      const effect: TimedCard = { sourceTeamId: team.id, activationId: actionId, instanceId, startedAt: at,
        expiresAt: at + (attacking ? curseCards[input.cardType].durationMs : safePassageMs) };
      if (input.cardType === "detour") target.curse = { ...effect, cardType: input.cardType, landmarkId: input.landmarkId };
      else if (attacking) target.curse = { ...effect, cardType: input.cardType };
      else target.safePassage = effect;
      record({ activity: "tactical", kind: "activated", teamId: team.id, cardType, at,
        expiresAt: Math.min(deadline, effect.expiresAt), ...(attacking ? { targetTeamId: target.id } : {}),
        ...(landmarkId ? { landmarkId } : {}) });
    } else {
      record({ activity: "tactical", kind: "activated", teamId: team.id, cardType, at });
      endCurse(team, curse!, at, "countered");
    }
    emitWiretapEvent(team, cardType, at, attacking ? target.id : undefined);
    return payment;
  }

  function activateShield(actor: string, input: ClaimTeamShieldAction) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    if (at >= deadline) return reject("game-ended");
    if (firstClaim) return reject("shield-unavailable");
    const { landmarkId, instanceId, actionId, expectedProtectedUntil, fix } = input;
    const landmark = landmarks.get(landmarkId);
    if (!landmark || !isActionId(instanceId) || !isActionId(actionId) || !Number.isFinite(expectedProtectedUntil)) {
      return reject("invalid-request");
    }
    const owner = ownership.get(landmarkId);
    if (!owner || owner.ownerTeamId !== team.id) return reject("not-landmark-owner");
    if (owner.locked) return reject("landmark-locked");
    if (at >= owner.protectedUntil) return reject("protection-ended");
    if (owner.shieldUsed) return reject("shield-already-used");
    if (activeCurse(team)?.cardType === "fragile-shield") return reject("fragile-shield-active");
    if (expectedProtectedUntil !== owner.protectedUntil) return reject("protection-changed");
    const check = verify(team.id, landmark, fix, at);
    if (!check.ok) return reject(check.error);
    if (!tacticalDeck.hand(team.id).some(card => card.instanceId === instanceId && card.cardType === "shield")) {
      return reject("shield-unavailable");
    }

    // The room stores consumption, ownership and history in the same transaction.
    const payment = tacticalDeck.pay(team.id, {
      activationId: actionId, played: instanceId, requiredDiscards: 0, discards: [], disposition: "discard",
    });
    if (!payment.ok) return payment;
    owner.shieldUsed = true;
    owner.protectedUntil += shieldExtensionMs;
    record({ activity: "ownership", kind: "protection-extended", teamId: team.id, landmarkId, at, protectedUntil: owner.protectedUntil });
    emitWiretapEvent(team, "shield", at);
    return payment;
  }

  function activateEspionageCard(actor: string, input: ClaimTeamEspionageAction) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    if (at >= deadline) return reject("game-ended");
    const { actionId, instanceId, cardType } = input;
    if ((cardType !== "double-agent" && !Object.hasOwn(espionageDurations, cardType)) ||
        !isActionId(actionId) || !isActionId(instanceId)) return reject("invalid-request");
    if (activeCurse(team)?.cardType === "broken-signal") return reject("broken-signal-active");
    if (cardType !== "double-agent" && team[cardType]) return reject(`${cardType}-active`);
    const landmarkId = "landmarkId" in input ? input.landmarkId : undefined;
    const targetTeamId = "targetTeamId" in input ? input.targetTeamId : undefined;
    if ((input.cardType === "decoy" || input.cardType === "stakeout") && !landmarks.has(input.landmarkId)) return reject("invalid-request");
    if (input.cardType === "decoy" && !decoyEligible(team, input.landmarkId)) return reject("decoy-target-unavailable");
    if ((input.cardType === "double-agent" || input.cardType === "wiretap") && (!teams.has(input.targetTeamId) || input.targetTeamId === team.id)) {
      return reject("invalid-request");
    }
    if (!tacticalDeck.hand(team.id).some(card => card.instanceId === instanceId && card.cardType === cardType)) {
      return reject("card-unavailable");
    }

    if (input.cardType === "double-agent") {
      const { queriedCardType } = input;
      if (!isClaimTeamCardType(queriedCardType)) return reject("invalid-request");
      const payment = tacticalDeck.pay(team.id, {
        activationId: actionId, played: instanceId, requiredDiscards: 0, discards: [], disposition: "discard",
      });
      if (!payment.ok) return payment;
      team.doubleAgentResult = {
        targetTeamId: input.targetTeamId, cardType: queriedCardType,
        held: tacticalDeck.hand(input.targetTeamId).some(card => card.cardType === queriedCardType),
      };
      record({ activity: "tactical", kind: "activated", teamId: team.id, cardType: input.cardType, at });
      emitWiretapEvent(team, "double-agent", at, input.targetTeamId);
      return payment;
    }

    const payment = tacticalDeck.pay(team.id, {
      activationId: actionId, played: instanceId, requiredDiscards: 0, discards: [], disposition: "active",
    });
    if (!payment.ok) return payment;
    const before = activityLandmarks(team, true);
    const expiresAt = at + espionageDurations[input.cardType];
    const effect = { sourceTeamId: team.id, instanceId, activationId: actionId, startedAt: at, expiresAt };
    if (input.cardType === "undercover") team.undercover = effect;
    else if (input.cardType === "wiretap") {
      team.wiretap = { ...effect, targetTeamId: input.targetTeamId };
      delete team.wiretapEvents;
    } else {
      team[input.cardType] = { ...effect, landmarkId: input.landmarkId };
      if (input.cardType === "stakeout") delete team.stakeoutSignal;
    }
    record({ activity: "tactical", kind: "activated", teamId: team.id, cardType, at, expiresAt: Math.min(expiresAt, deadline),
      ...(targetTeamId ? { targetTeamId } : {}), ...(landmarkId ? { landmarkId } : {}) });
    emitWiretapEvent(team, input.cardType, at, targetTeamId);
    if (cardType === "decoy") notifyNewActivity(team, before, at);
    return payment;
  }

  function activateExtraDraw(actor: string, input: ClaimTeamExtraDrawAction) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    if (at >= deadline) return reject("game-ended");
    const { actionId, instanceId } = input;
    if (!isActionId(actionId) || !isActionId(instanceId)) return reject("invalid-request");
    if (team.extraDraw) return reject("extra-draw-pending");
    if (!tacticalDeck.hand(team.id).some(card => card.instanceId === instanceId && card.cardType === "extra-draw")) {
      return reject("card-unavailable");
    }

    const payment = tacticalDeck.pay(team.id, {
      activationId: actionId, played: instanceId, requiredDiscards: 0, discards: [], disposition: "active",
    });
    if (!payment.ok) return payment;
    team.extraDraw = { sourceTeamId: team.id, instanceId, activationId: actionId };
    record({ activity: "tactical", kind: "activated", teamId: team.id, cardType: "extra-draw", at });
    emitWiretapEvent(team, "extra-draw", at);
    return payment;
  }

  function activateSecondChance(actor: string, input: ClaimTeamSecondChanceAction) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    if (at >= deadline) return reject("game-ended");
    const { landmarkId, instanceId, actionId, expectedCooldownUntil } = input;
    if (!landmarks.has(landmarkId) || !isActionId(instanceId) || !isActionId(actionId) || !Number.isFinite(expectedCooldownUntil)) {
      return reject("invalid-request");
    }

    const eligible = eligibility(team, landmarkId, at, true);
    if (eligible !== "available") return reject(eligible);
    if (team.secondChanceUsed.has(landmarkId)) return reject("second-chance-already-used");
    const cooldown = team.cooldowns.get(landmarkId);
    if (!cooldown || cooldown.until <= at) return reject("cooldown-unavailable");
    if (cooldown.until !== expectedCooldownUntil) return reject("cooldown-changed");
    if (!tacticalDeck.hand(team.id).some(card => card.instanceId === instanceId && card.cardType === "second-chance")) {
      return reject("card-unavailable");
    }

    const payment = tacticalDeck.pay(team.id, {
      activationId: actionId, played: instanceId, requiredDiscards: 0, discards: [], disposition: "discard",
    });
    if (!payment.ok) return payment;
    // Keep the attempt outcome so a late submission still receives its original timeout.
    cooldown.until = at;
    team.secondChanceUsed.add(landmarkId);
    record({ activity: "tactical", kind: "activated", teamId: team.id, cardType: "second-chance", landmarkId, at });
    emitWiretapEvent(team, "second-chance", at);
    return payment;
  }

  function activateRecycle(actor: string, input: ClaimTeamRecycleAction) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    if (at >= deadline) return reject("game-ended");
    const { actionId, instanceId, targetInstanceId } = input;
    if (!isActionId(actionId) || !isActionId(instanceId) || !isActionId(targetInstanceId)) {
      return reject("invalid-request");
    }
    const result = tacticalDeck.recycle(team.id, {
      activationId: actionId, played: instanceId, recover: targetInstanceId,
    });
    if (!result.ok) return result;
    record({ activity: "tactical", kind: "activated", teamId: team.id, cardType: "recycle", at });
    emitWiretapEvent(team, "recycle", at);
    return result;
  }

  function activateFilteringCard(actor: string, input: ClaimTeamFilteringAction) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    if (at >= deadline) return reject("game-ended");
    const { actionId, instanceId, cardType } = input;
    if (!isActionId(actionId) || !isActionId(instanceId) || !Object.hasOwn(filteringCards, cardType)) {
      return reject("invalid-request");
    }
    if (input.cardType === "trade-off" && !isActionId(input.sacrificeId)) return reject("invalid-request");
    if (team.filteringUsed) return reject("filtering-limit-reached");

    const hand = tacticalDeck.hand(team.id);
    if (!hand.some(card => card.instanceId === instanceId && card.cardType === cardType)) return reject("card-unavailable");
    const spec = filteringCards[cardType];
    const discards = input.cardType === "trade-off" ? [input.sacrificeId] : [];
    if (discards.length > 0) {
      const sacrifice = hand.find(card => card.instanceId === discards[0]);
      if (!sacrifice || sacrifice.instanceId === instanceId || sacrifice.cardType === "sacrifice-master") {
        return reject("invalid-payment");
      }
    }
    // D15: Reject atomically when zero eligible cards can be drawn (no payment, consumption, offer, or limit change).
    const exclude = [instanceId, ...discards];
    if (!tacticalDeck.hasDrawable(exclude)) return reject("no-cards-available");

    const payment = tacticalDeck.pay(team.id, {
      activationId: actionId, played: instanceId, requiredDiscards: spec.sacrifices,
      discards, allowSacrificeMaster: false, disposition: "discard",
    });
    if (!payment.ok) return payment;

    const offerId = randomUUID();
    const drawn = tacticalDeck.reserve(team.id, { reservationId: offerId, count: spec.draw, exclude });
    if (!drawn.ok || !drawn.cards.length) throw new Error("Missing Claim filtering reservation");
    team.rewardOffers.push({
      id: offerId,
      source: cardType,
      issuedAt: at,
      expiresAt: Math.min(deadline, at + rewardTimeMs),
      drawLimit: spec.draw,
      drawCount: drawn.cards.length,
      keepLimit: Math.min(spec.keep, drawn.cards.length),
      status: "pending",
    });
    team.filteringUsed = true;
    record({ activity: "tactical", kind: "activated", teamId: team.id, cardType, at });
    emitWiretapEvent(team, cardType, at);
    return payment;
  }

  function resolveReward(actor: string, input: ClaimTeamRewardSelection) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { offerId, actionId, keep, replace } = input;
    if (!isActionId(offerId) || !isActionId(actionId) || replace.length > keep.length ||
        !keep.every(isActionId) || !replace.every(isActionId)) return reject("invalid-selection");

    const { team, at } = captain;
    const receipt = { offerId, actionId, keep: [...keep].sort(), replace: [...replace].sort() };
    const previous = team.rewardOffers.find(offer => "receipt" in offer && offer.receipt.actionId === actionId);
    if (previous && "receipt" in previous) {
      return JSON.stringify(previous.receipt) === JSON.stringify(receipt) ? { ok: true as const } : reject("action-id-used");
    }

    const index = team.rewardOffers.findIndex(offer => offer.id === offerId);
    const offer = team.rewardOffers[index];
    if (!offer) return reject("reward-unavailable");
    if (offer.status === "expired") return reject("reward-expired");
    if (at >= deadline) return reject("game-ended");
    if (offer.status !== "pending") return reject("reward-unavailable");
    if (keep.length > Math.min(offer.keepLimit, offer.drawCount)) return reject("invalid-selection");

    const result = tacticalDeck.resolve(team.id, { reservationId: offerId, keep, replace });
    if (result.ok) {
      team.rewardOffers[index] = { ...offer, status: keep.length ? "confirmed" : "declined", resolvedAt: at, receipt };
    }
    return result;
  }

  function issueReward(team: Team, attempt: Attempt, at: number) {
    const tier = claimTeamRewardTier(attempt.landmark.challenge.effortMinutes, rewardPolicy);
    if (!tier) throw new Error("Missing Claim reward tier");
    const drawLimit = team.extraDraw ? Math.min(tier.draw + 1, maxRewardDraw) : tier.draw;
    const curse = activeCurse(team);
    const emptyPocket = curse?.cardType === "empty-pocket" ? curse : undefined;
    const result = tacticalDeck.reserve(team.id, { reservationId: attempt.id, count: drawLimit });
    if (!result.ok) throw new Error("Duplicate Claim reward reservation");
    const keepLimit = emptyPocket ? Math.min(tier.keep, 1, result.cards.length) : tier.keep;
    team.rewardOffers.push({
      id: attempt.id, landmarkId: attempt.landmark.id, issuedAt: at, expiresAt: Math.min(deadline, at + rewardTimeMs),
      drawLimit, drawCount: result.cards.length, keepLimit,
      ...(result.cards.length ? { status: "pending" } : { status: "empty", resolvedAt: at }),
    });
    // Active instances stay excluded until the triggering offer is recorded, even for an empty draw (D12, D14).
    finishExtraDraw(team, at, "next-discovery", attempt.landmark.id);
    if (emptyPocket) endCurse(team, emptyPocket, at, "next-discovery", attempt.landmark.id);
  }

  function complete(team: Team, attempt: Attempt, actionId: string, at: number, photoCount: number) {
    const { id, challenge } = attempt.landmark;
    record({ activity: "challenge", kind: "succeeded", teamId: team.id, landmarkId: id, photoCount, at });
    const resolution = firstClaim ? "acquired" : queue.offerOrAcquire(team.id, id, attempt.id, attempt.lastFix.timestamp, at);
    if (firstClaim) {
      ownership.set(id, { landmarkId: id, ownerTeamId: team.id, protectedUntil: at, locked: true });
      record({ activity: "ownership", kind: "acquired", teamId: team.id, landmarkId: id, at });
      cancelAttemptsAt(id, "landmark-claimed", at, team);
    }
    team.discoveries.set(id, {
      landmarkId: id,
      discoveredAt: at,
      ownership: resolution,
      rewardEntitlement: { effortMinutes: challenge.effortMinutes },
      answers: answerKey(challenge),
      learningExplanation: challenge.learningExplanation,
    });
    delete team.filteringUsed;
    team.attempt = undefined;
    const result = { ok: true as const, ownership: resolution } satisfies Completed["result"];
    team.completions.set(attempt.id, { actionId, result });
    issueReward(team, attempt, at);
    // The triggering draw cannot reshuffle this instance while it is still active (D10.3).
    const curse = activeCurse(team);
    if (curse?.cardType === "detour" && curse.landmarkId !== id) endCurse(team, curse, at, "discovered-elsewhere");
    return { ...result };
  }

  function submissionEligibility(
    actor: string, attemptId: string, actionId: string, fix: LocationFix, captainRevision?: number,
  ) {
    const current = captainAt(actor);
    if (!current) return reject("captain-only");
    const { team, at, authority } = current;
    if (captainRevision !== undefined && authority.captainRevision !== captainRevision) return reject("captain-changed");
    const replay = team.completions.get(attemptId);
    if (replay) return replay.actionId === actionId ? { ...replay.result } : reject("already-discovered");
    const attempt = activeAttempt(team, attemptId, at);
    if ("error" in attempt) return attempt;
    const check = location(attempt, team, fix, at, authority.captainRevision);
    return check.ok ? { ...current, attempt } : reject(check.error);
  }

  async function preparePhotos(prepared: ClaimTeamPreparedSubmission, uploads: string[]) {
    try {
      return { ...prepared, photos: await Promise.all(uploads.map(preparePhoto)) };
    } catch (error) {
      const photoError = error instanceof InvalidPhotoError ? "invalid-photo" : "photo-processing-failed";
      return { ...prepared, photoError };
    }
  }

  function prepareSubmission(actor: string, input: Submission) {
    if (virtual) return reject("invalid-request");
    const { attemptId, actionId } = input;
    if (!isActionId(actionId)) return reject("invalid-request");
    const fix = { ...input.fix };
    const first = submissionEligibility(actor, attemptId, actionId, fix);
    if (!("attempt" in first)) return first;
    const { challenge } = first.attempt.landmark;
    const responses = readResponses(challenge, input.responses);
    if (!responses) return reject("invalid-submission");

    const correct = challenge.steps.every((step, index) => {
      const response = responses[index];
      if (step.primitive === "observation_mcq") return "choiceId" in response && response.choiceId === step.correctChoiceId;
      if (step.primitive === "observation_input") {
        return "inputValue" in response &&
          matchesClaimInputAnswer(response.inputValue, step.inputMode, step.acceptedAnswers, step.numericRange);
      }
      return true;
    });
    const prepared: ClaimTeamPreparedSubmission = {
      attemptId, actionId, fix, correct, captainRevision: first.authority.captainRevision, photos: [],
    };
    const uploads = responses.flatMap(response => "photoBase64" in response ? [response.photoBase64] : []);
    return uploads.length ? preparePhotos(prepared, uploads) : prepared;
  }

  function commitSubmission(actor: string, prepared: ClaimTeamPreparedSubmission) {
    const { attemptId, actionId, fix, captainRevision: revision, photoError, correct, photos } = prepared;
    const commit = submissionEligibility(actor, attemptId, actionId, fix, revision);
    if (!("attempt" in commit)) return commit;
    if (photoError) return reject(photoError);
    const { team, at, attempt } = commit;
    if (!correct) {
      fail(team, attempt, "wrong-answer", at);
      return reject("wrong-answer");
    }
    let confirmedAt = at;
    if (photos.length) {
      let approved = false;
      let rejected: Reply | undefined;
      try {
        const stored = storePhotos(attempt.id, photos, () => {
          const latest = submissionEligibility(actor, attemptId, actionId, fix, revision);
          approved = "attempt" in latest;
          if (!approved) rejected = "error" in latest ? latest : reject("attempt-closed");
          return approved;
        }, { teamId: team.id, landmarkId: attempt.landmark.id });
        if (!stored) return rejected ?? reject("photo-storage-unavailable");
        if (!approved) {
          stored.discard();
          return rejected ?? reject("photo-storage-unavailable");
        }
        const confirmed = submissionEligibility(actor, attemptId, actionId, fix, revision);
        if (!("attempt" in confirmed)) {
          stored.discard();
          return confirmed;
        }
        confirmedAt = confirmed.at;
      } catch {
        return reject("photo-storage-unavailable");
      }
    }
    return complete(team, attempt, actionId, confirmedAt, photos.length);
  }

  async function submit(actor: string, input: Submission) {
    const staged = prepareSubmission(actor, input);
    const prepared = staged instanceof Promise ? await staged : staged;
    return "attemptId" in prepared ? commitSubmission(actor, prepared) : prepared;
  }

  function recover(lastCheckAt: number) {
    if (!finalResult && !virtual) queue.recoverPresence(lastCheckAt, Math.max(lastCheckAt, now()));
    reconcile();
  }

  function disconnect(actor: string) {
    const captain = captainAt(actor);
    if (!captain || captain.at >= deadline) return;
    const right = queue.view(captain.team.id, captain.at);
    if (right) queue.losePresence(captain.team.id, right.id, captain.at);
  }

  function sandboxTargets() {
    return {
      drawableCards: tacticalDeck.drawableCards(),
      attempts: [...teams.values()].flatMap(({ id, attempt }) => attempt?.sampled
        ? [{ teamId: id, attemptId: attempt.id, landmarkId: attempt.landmark.id }] : []),
    };
  }

  function forceSandboxOutcome(teamId: string, attemptId: string, success: boolean) {
    const attempt = teams.get(teamId)?.attempt;
    if (attempt?.id !== attemptId || !attempt.sampled) return "sandbox-attempt-unavailable";
    attempt.sampled.success = success;
  }

  function sandboxTravelBlocked(teamId: string, at: number) {
    return Boolean(teams.get(teamId)?.attempt || queue.view(teamId, at));
  }

  function endEarly() {
    const at = reconcile();
    if (finalResult) return at;
    deadline = at;
    virtual?.finish(at);
    queue.endGame();
    for (const team of teams.values()) {
      expireEffects(team, at, "game-ended");
      finishExtraDraw(team, at, "game-ended");
      expireRewards(team, at, "game-ended");
      if (team.attempt) cancelAttempt(team, team.attempt, "game-ended", at);
    }
    const finalStandings = standings();
    finalResult = {
      endedAt: at, standings: finalStandings,
      winnerTeamIds: finalStandings.filter(team => team.rank === 1).map(team => team.teamId),
    };
    record({ activity: "match", kind: "ended", at });
    return at;
  }

  return {
    sandboxTargets, forceSandboxOutcome, sandboxTravelBlocked, grantSandboxCard: tacticalDeck.grantFromDrawPile,
    captainPositionVisible: (teamId: string, viewerTeamId?: string) =>
      !viewerTeamId || viewerTeamId === teamId || !teams.get(teamId)?.undercover,
    view, start, submit, abandon, presence, decideClaimRight, claimRightPresence, claimRightConnectionLost,
    permanentLock, activateShield, activateCurseCard, activateEspionageCard, activateExtraDraw, activateSecondChance, activateRecycle, activateFilteringCard, resolveReward, prepareSubmission, commitSubmission, snapshotState, overview, recover, disconnect, endEarly,
    tactical: {
      reserve: captainInventoryAction(tacticalDeck.reserve),
      resolve: captainInventoryAction(tacticalDeck.resolve),
      release: captainInventoryAction(tacticalDeck.release),
      pay: captainInventoryAction(tacticalDeck.pay),
      finishActive: captainInventoryAction(tacticalDeck.finishActive),
      recycle: captainInventoryAction(tacticalDeck.recycle),
    },
    advance: reconcile,
  };
}
