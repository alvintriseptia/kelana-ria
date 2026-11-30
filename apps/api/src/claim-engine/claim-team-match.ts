import { randomUUID } from "node:crypto";
import { matchesClaimInputAnswer } from "@kelana-ria/contracts";
import type {
  ClaimTeamChallenge,
  ClaimTeamChallengeAnswer,
  ClaimTeamChallengeFailure,
  ClaimTeamChallengeResponse,
  ClaimTeamChallengeView,
  ClaimTeamDiscovery,
  ClaimTeamLandmarkDefinition,
  ClaimTeamLandmarkOwnership,
  ClaimTeamOwnershipResolution,
  ClaimTeamRulebookPack,
  GeoSnapshot,
  LocationFix,
} from "@kelana-ria/contracts";
import { verifyGpsAtPoint } from "../seek-engine/geo-evaluator.js";
import { haversineMeters, isValidCoordinate } from "../seek-engine/rulebook-validator.js";
import { InvalidPhotoError, sanitizeSeekPhoto } from "../seek-photo.js";
import type { createClaimTeamLobby } from "./claim-team-lobby.js";
import { validateClaimTeamRulebook } from "./claim-team-validator.js";

const cooldownMs = 20 * 60_000;
const protectionMs = 5 * 60_000;

type Landmark = ClaimTeamLandmarkDefinition & { challenge: ClaimTeamChallenge };
type Ownership = { landmarkId: string; ownerTeamId: string; protectedUntil: number; locked?: boolean };
type Attempt = {
  id: string;
  landmark: Landmark;
  startedAt: number;
  deadline: number;
  lastFix: { captainRevision: number; timestamp: number };
};
type Cooldown = { reason: ClaimTeamChallengeFailure; until: number; attemptId: string };
type Completed = { actionId: string; result: { ok: true; ownership: ClaimTeamOwnershipResolution } };
type Team = {
  attempt?: Attempt;
  pendingRight?: string;
  cooldowns: Map<string, Cooldown>;
  starts: Map<string, { id: string; landmarkId: string }>;
  discoveries: Map<string, ClaimTeamDiscovery>;
  completions: Map<string, Completed>;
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
}: {
  pack: ClaimTeamRulebookPack;
  snapshot: GeoSnapshot;
  lobby: Pick<NonNullable<ReturnType<typeof createClaimTeamLobby>>, "memberAuthority" | "teamIds">;
  now: () => number;
  initialOwnership?: Ownership[];
  preparePhoto?: (encoded: string) => Promise<Buffer>;
  // Write the batch provisionally and call canCommit before committing. Return a private, discardable receipt
  // only after successful storage. An absent receipt or a thrown error leaves no accepted batch.
  storePhotos: (
    attemptId: string, photos: readonly Buffer[], canCommit: () => boolean,
  ) => { discard: () => void } | undefined;
}) {
  if (!validateClaimTeamRulebook(pack, snapshot).ok || !pack.geography.landmarks.length) {
    throw new Error("Invalid Claim team edition");
  }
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
  for (const teamId of lobby.teamIds) {
    teams.set(teamId, { cooldowns: new Map(), starts: new Map(), discoveries: new Map(), completions: new Map() });
  }
  const ownership = new Map<string, Ownership>();
  for (const item of initialOwnership) {
    if (!landmarks.has(item.landmarkId) || !teams.has(item.ownerTeamId) || ownership.has(item.landmarkId)) {
      throw new Error("Invalid Claim landmark ownership");
    }
    ownership.set(item.landmarkId, { ...item });
  }
  const deadline = now() + pack.session.durationMs;

  function fail(team: Team, attempt: Attempt, reason: ClaimTeamChallengeFailure, at: number) {
    team.attempt = undefined;
    team.cooldowns.set(attempt.landmark.id, { reason, until: at + cooldownMs, attemptId: attempt.id });
  }

  function applyDueEvents(at: number) {
    for (const team of teams.values()) {
      const attempt = team.attempt;
      if (attempt && attempt.deadline < deadline && attempt.deadline <= at) {
        fail(team, attempt, "timeout", attempt.deadline);
      }
      if (at >= deadline) {
        team.attempt = undefined;
        team.pendingRight = undefined;
      }
    }
  }

  function currentOwnership(landmarkId: string, at: number): ClaimTeamLandmarkOwnership {
    const owner = ownership.get(landmarkId);
    if (!owner) return { status: "unclaimed" };
    if (owner.locked) return { status: "locked", ownerTeamId: owner.ownerTeamId };
    if (owner.protectedUntil > at) {
      return { status: "protected", ownerTeamId: owner.ownerTeamId, protectedUntil: owner.protectedUntil };
    }
    return { status: "claimed", ownerTeamId: owner.ownerTeamId };
  }

  function eligibility(team: Team, id: string, at: number): ClaimTeamChallengeView["landmarks"][number]["eligibility"] {
    if (at >= deadline) return "game-ended";
    if (ownership.get(id)?.locked) return "landmark-locked";
    if (team.discoveries.has(id)) return "already-discovered";
    if ((team.cooldowns.get(id)?.until ?? 0) > at) return "cooldown";
    if (team.attempt) return "active-attempt";
    if (team.pendingRight) return "pending-claim-right";
    return "available";
  }

  function view(actor: string, fix?: LocationFix): ClaimTeamChallengeView | undefined {
    const authority = lobby.memberAuthority(actor);
    const team = authority && teams.get(authority.teamId);
    if (!authority || !team) return;
    const at = now();
    applyDueEvents(at);
    const attempt = team.attempt;
    return {
      teamId: authority.teamId,
      isCaptain: authority.isCaptain,
      now: at,
      deadline,
      ended: at >= deadline,
      attempt: attempt ? {
        id: attempt.id, landmarkId: attempt.landmark.id, deadline: Math.min(attempt.deadline, deadline),
        steps: instructions(attempt.landmark.challenge),
      } : null,
      landmarks: [...landmarks.values()].map(({ id, name, challenge, ...point }) => {
        const cooldown = team.cooldowns.get(id);
        return {
          id, name, ownership: currentOwnership(id, Math.min(at, deadline)), eligibility: eligibility(team, id, at),
          effortMinutes: challenge.effortMinutes,
          narrativeHook: challenge.narrativeHook,
          imageUrl: challenge.imageUrl,
          ...(fix && isValidCoordinate(fix) ? { distanceMeters: Math.round(haversineMeters(point, fix)) } : {}),
          ...(cooldown && cooldown.until > at ? { cooldown: { reason: cooldown.reason, until: cooldown.until } } : {}),
        };
      }),
      discoveries: structuredClone([...team.discoveries.values()]),
    };
  }

  function captainAt(actor: string) {
    const authority = lobby.memberAuthority(actor);
    const team = authority && teams.get(authority.teamId);
    if (!team || !authority?.isCaptain) return;
    const at = now();
    applyDueEvents(at);
    return { team, at, authority };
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

  function start(actor: string, input: { landmarkId: string; actionId: string; fix: LocationFix }) {
    const captain = captainAt(actor);
    if (!captain) return reject("captain-only");
    const { team, at } = captain;
    const landmark = landmarks.get(input.landmarkId);
    if (!landmark || !isActionId(input.actionId)) return reject("invalid-request");
    if (at >= deadline) return reject("game-ended");
    const previous = team.starts.get(input.actionId);
    if (previous) {
      if (previous.landmarkId !== landmark.id) return reject("action-conflict");
      return team.attempt?.id === previous.id ? { ok: true as const, attemptId: previous.id } : reject("attempt-closed");
    }
    const eligible = eligibility(team, landmark.id, at);
    if (eligible !== "available") return reject(eligible);
    const check = verifyGpsAtPoint(landmark, input.fix, at, gps, landmark.interactionRadiusMeters);
    if (!check.ok) return reject(check.error);
    const attempt: Attempt = {
      id: randomUUID(), landmark, startedAt: at, deadline: at + landmark.challenge.timeLimitMs,
      lastFix: { captainRevision: captain.authority.captainRevision, timestamp: input.fix.timestamp },
    };
    team.attempt = attempt;
    team.starts.set(input.actionId, { id: attempt.id, landmarkId: landmark.id });
    return { ok: true as const, attemptId: attempt.id };
  }

  function activeAttempt(team: Team, attemptId: string, at: number): Attempt | Reply {
    if (at >= deadline) return reject("game-ended");
    const attempt = team.attempt;
    if (attempt?.id !== attemptId) {
      const timedOut = [...team.cooldowns.values()].some(entry => entry.attemptId === attemptId && entry.reason === "timeout");
      return reject(timedOut ? "timeout" : "attempt-closed");
    }
    if (ownership.get(attempt.landmark.id)?.locked) return reject("landmark-locked");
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

  function complete(teamId: string, team: Team, attempt: Attempt, actionId: string, at: number) {
    const { id, challenge } = attempt.landmark;
    const canAcquire = currentOwnership(id, at).status !== "protected" &&
      ![...teams.values()].some(candidate => candidate.pendingRight === id);
    const resolution = canAcquire ? "acquired" : "conditional-right";
    if (canAcquire) {
      ownership.set(id, { landmarkId: id, ownerTeamId: teamId, protectedUntil: at + protectionMs });
    } else {
      team.pendingRight = id;
    }
    team.discoveries.set(id, {
      landmarkId: id,
      discoveredAt: at,
      ownership: resolution,
      rewardEntitlement: { effortMinutes: challenge.effortMinutes },
      answers: answerKey(challenge),
      learningExplanation: challenge.learningExplanation,
    });
    team.attempt = undefined;
    const result = { ok: true as const, ownership: resolution } satisfies Completed["result"];
    team.completions.set(attempt.id, { actionId, result });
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

  async function submit(actor: string, input: {
    attemptId: string; actionId: string; fix: LocationFix; responses: ClaimTeamChallengeResponse[];
  }) {
    const { attemptId, actionId } = input;
    if (!isActionId(actionId)) return reject("invalid-request");
    const fix = { ...input.fix };
    const first = submissionEligibility(actor, attemptId, actionId, fix);
    if (!("attempt" in first)) return first;
    const revision = first.authority.captainRevision;
    const { challenge } = first.attempt.landmark;
    const responses = readResponses(challenge, input.responses);
    if (!responses) return reject("invalid-submission");

    const uploads = responses.flatMap(response => "photoBase64" in response ? [response.photoBase64] : []);
    let photos: Buffer[] = [];
    let photoError: string | undefined;
    if (uploads.length) {
      try {
        photos = await Promise.all(uploads.map(preparePhoto));
      } catch (error) {
        photoError = error instanceof InvalidPhotoError ? "invalid-photo" : "photo-processing-failed";
      }
    }

    const correct = challenge.steps.every((step, index) => {
      const response = responses[index];
      if (step.primitive === "observation_mcq") return "choiceId" in response && response.choiceId === step.correctChoiceId;
      if (step.primitive === "observation_input") {
        return "inputValue" in response &&
          matchesClaimInputAnswer(response.inputValue, step.inputMode, step.acceptedAnswers, step.numericRange);
      }
      return true;
    });
    const commit = submissionEligibility(actor, attemptId, actionId, fix, revision);
    if (!("attempt" in commit)) return commit;
    if (photoError) return reject(photoError);
    const { team, at, authority, attempt } = commit;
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
        });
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
    return complete(authority.teamId, team, attempt, actionId, confirmedAt);
  }

  return { view, start, submit, abandon, presence };
}
