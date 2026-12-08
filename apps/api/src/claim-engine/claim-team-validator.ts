import type { ClaimTeamChallenge, ClaimTeamRulebookPack, ClaimTeamRules, GeoSnapshot, RulebookValidationIssue, StudioPointProvenance } from "@kelana-ria/contracts";
import { computeGeoSnapshotHash, isValidCoordinate, pointInPolygon } from "../seek-engine/rulebook-validator.js";
import { claimTeamRewardTier } from "./claim-team-reward-tiers.js";

function validateOptionalProximity(
  point: StudioPointProvenance,
  path: string,
  add: (code: string, path: string, message: string) => void,
) {
  const proximity = point.gpsVerifiedProximityMeters;
  if (proximity !== undefined && (!Number.isFinite(proximity) || proximity < 0)) {
    add("invalid-verification-proximity", `${path}.gpsVerifiedProximityMeters`, "GPS proximity must be a finite non-negative distance.");
  }
}

const difficulties = new Set(["starter", "standard", "expert"]);
const transitModes = new Set(["walk", "mrt", "krl", "transjakarta", "lrt", "other"]);

function text(value: unknown, min: number): value is string {
  return typeof value === "string" && value.trim().length >= min;
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

// Unfinished editor saves may have validation findings. Keep their runtime shape safe to reopen.
export function isEditableClaimDraftShape(pack: ClaimTeamRulebookPack, snapshot: GeoSnapshot): boolean {
  const object = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value);
  const string = (value: unknown) => typeof value === "string";
  const coordinate = (value: unknown): boolean => object(value) && isValidCoordinate(value as GeoSnapshot["startPoint"]);
  const namedCoordinate = (value: { id: string; name: string }) => coordinate(value) && string(value.id) && string(value.name);
  const namedPoint = (value: GeoSnapshot["startPoint"]) => namedCoordinate(value) && string(value.accessNotes);
  const { meta, session, geography } = pack;
  return object(meta) && [meta.title, meta.byline, meta.cityLabel, meta.difficulty].every(string) &&
    (meta.summary === undefined || string(meta.summary)) &&
    Number.isSafeInteger(meta.priceIdr) && object(session) &&
    [session.minTeams, session.maxTeams, session.minTeamSize, session.maxTeamSize, session.durationMs].every(Number.isFinite) &&
    object(snapshot) && string(snapshot.id) && namedPoint(snapshot.startPoint) &&
    Array.isArray(snapshot.boundaryPolygon) && snapshot.boundaryPolygon.every(coordinate) &&
    Array.isArray(snapshot.stations) && snapshot.stations.every(namedCoordinate) &&
    Array.isArray(snapshot.pois) && snapshot.pois.every(namedCoordinate) &&
    Array.isArray(snapshot.attributions) && snapshot.attributions.every(item =>
      string(item) || object(item) && [item.source, item.retrievedAt, item.notice].every(string)) &&
    object(geography) && [geography.checkInRadiusMeters, geography.maxGpsAccuracyMeters, geography.maxGpsFixAgeMs].every(Number.isFinite) &&
    Array.isArray(geography.allowedTransitModes) && geography.allowedTransitModes.every(string) &&
    Array.isArray(geography.landmarks) && geography.landmarks.every(point => {
      if (!namedPoint(point) || ![point.publicHours, point.transitSummary].every(string)) return false;
      const challenge = point.challenge;
      if (challenge === undefined) return true;
      return object(challenge) && [challenge.timeLimitMs, challenge.effortMinutes].every(Number.isFinite) &&
        Array.isArray(challenge.steps) && challenge.steps.every(step => {
          if (!object(step) || !string(step.prompt)) return false;
          if (step.primitive === "photo_proof") return true;
          if (step.primitive === "observation_mcq") return string(step.correctChoiceId) &&
            Array.isArray(step.choices) && step.choices.every(choice => object(choice) && [choice.id, choice.label].every(string));
          return step.primitive === "observation_input" &&
            (step.acceptedAnswers === undefined || Array.isArray(step.acceptedAnswers) && step.acceptedAnswers.every(string)) &&
            (step.numericRange === undefined || object(step.numericRange) &&
              [step.numericRange.min, step.numericRange.max].every(Number.isFinite));
        });
    });
}

function isPreviewImageUrl(value: unknown): boolean {
  if (!text(value, 1) || /[\s\\]/.test(value)) return false;
  return (value.startsWith("/") && !value.startsWith("//")) || URL.canParse(value) && new URL(value).protocol === "https:";
}

function isValidChallenge(challenge: ClaimTeamChallenge, session?: ClaimTeamRules): boolean {
  if (!challenge || !positive(challenge.timeLimitMs) || !session?.durationMs || challenge.timeLimitMs > session.durationMs ||
      !claimTeamRewardTier(challenge.effortMinutes, session.rewardPolicy) ||
      !Array.isArray(challenge.steps) || challenge.steps.length === 0 ||
      (challenge.narrativeHook !== undefined && !text(challenge.narrativeHook, 1)) ||
      (challenge.learningExplanation !== undefined && !text(challenge.learningExplanation, 1)) ||
      (challenge.imageUrl !== undefined && !isPreviewImageUrl(challenge.imageUrl))) return false;

  return Array.from(challenge.steps).every(step => {
    if (!step || !text(step.prompt, 1)) return false;
    switch (step.primitive) {
      case "observation_mcq":
        return Array.isArray(step.choices) && step.choices.length >= 2 &&
          step.choices.every(choice => choice && text(choice.id, 1) && text(choice.label, 1)) &&
          new Set(step.choices.map(choice => choice.id)).size === step.choices.length &&
          step.choices.some(choice => choice.id === step.correctChoiceId);
      case "observation_input":
        if (step.numericRange !== undefined) {
          if (step.inputMode !== "number" || !step.numericRange ||
              !Number.isFinite(step.numericRange.min) || !Number.isFinite(step.numericRange.max) ||
              step.numericRange.min > step.numericRange.max) return false;
        }
        if (step.acceptedAnswers === undefined) return step.numericRange !== undefined;
        return (step.inputMode === "text" || step.inputMode === "number") && Array.isArray(step.acceptedAnswers) &&
          step.acceptedAnswers.length > 0 && step.acceptedAnswers.every(answer => text(answer, 1) &&
            (step.inputMode !== "number" || Number.isFinite(Number(answer))));
      case "photo_proof":
        return !Object.hasOwn(step, "verificationMode") && !Object.hasOwn(step, "autoApproveMs");
      default:
        return false;
    }
  });
}

export function validateClaimTeamRulebook(pack: ClaimTeamRulebookPack, snapshot: GeoSnapshot) {
  const errors: RulebookValidationIssue[] = [];
  const add = (code: string, path: string, message: string) => errors.push({ code, path, message, severity: "error" });
  const meta = pack?.meta;
  for (const field of ["claiming", "tacticalDeck", "challenges"]) {
    if (pack && Object.hasOwn(pack, field)) add("unsupported-claim-setting", field, "This draft does not support prototype Claim settings.");
  }
  if (meta?.schemaVersion !== "claim-city-rulebook-v2" || meta.format !== "claim-the-city") {
    add("unsupported-schema-version", "meta.schemaVersion", "Expected a teams-only Claim rulebook.");
  } else {
    if (typeof meta.packId !== "string" || !/^[A-Za-z0-9_-]{3,100}$/.test(meta.packId) || !Number.isSafeInteger(meta.version) || meta.version < 1 ||
        !text(meta.title, 3) || !text(meta.byline, 2) || !text(meta.cityLabel, 2) || !difficulties.has(meta.difficulty)) {
      add("invalid-meta", "meta", "Check the pack identity, title, byline, city and difficulty.");
    }
    if (!Number.isSafeInteger(meta.priceIdr) || meta.priceIdr < 0 || (meta.isOfficial && meta.priceIdr !== 0)) {
      add("invalid-price", "meta.priceIdr", "Price must be nonnegative and official packs must be free.");
    }
  }

  const session = pack?.session;
  if (!session || typeof session !== "object") {
    add("invalid-session", "session", "Team session rules are required.");
  } else {
    for (const field of ["minPlayers", "maxPlayers", "teamMode", "soloTargets", "opponentTracking"]) {
      if (Object.hasOwn(session, field)) add("unsupported-claim-setting", `session.${field}`, "Use team session rules.");
    }
    if (!Number.isSafeInteger(session.minTeams) || !Number.isSafeInteger(session.maxTeams) ||
        session.minTeams < 2 || session.maxTeams < session.minTeams) {
      add("invalid-team-range", "session.minTeams", "Configure an ordered range with at least two teams.");
    }
    if (!Number.isSafeInteger(session.minTeamSize) || !Number.isSafeInteger(session.maxTeamSize) ||
        session.minTeamSize < 1 || session.maxTeamSize < session.minTeamSize) {
      add("invalid-team-size", "session.minTeamSize", "Configure an ordered range with at least one player per team.");
    }
    if (!positive(session.durationMs)) add("invalid-duration", "session.durationMs", "Duration must be positive.");
    if (session.ownershipPolicy !== undefined && session.ownershipPolicy !== "contestable" && session.ownershipPolicy !== "first-claim") {
      add("invalid-ownership-policy", "session.ownershipPolicy", "Choose contestable or first-claim ownership.");
    }
    if (session.tacticalDeckPreset !== undefined && session.tacticalDeckPreset !== "standard" && session.tacticalDeckPreset !== "no-fog-or-shields") {
      add("invalid-tactical-deck-preset", "session.tacticalDeckPreset", "Choose a supported tactical deck preset.");
    }
    if (session.startPolicy !== undefined &&
        (session.startPolicy !== "dispersed" || session.ownershipPolicy !== "first-claim" || session.durationMs !== 480 * 60_000 ||
         session.maxTeams > 4 || session.maxTeamSize > 3)) {
      add("invalid-dispersed-session", "session.startPolicy", "Dispersed starts require first-claim rules, eight hours, at most four teams and at most three players per team.");
    }
    if (session.rewardPolicy !== undefined && session.rewardPolicy !== "standard" && session.rewardPolicy !== "extended-effort") {
      add("invalid-reward-policy", "session.rewardPolicy", "Choose a supported reward policy.");
    }
  }

  const boundary = snapshot?.boundaryPolygon;
  const validBoundary = Array.isArray(boundary) && boundary.length >= 3 &&
    boundary.every(point => point && isValidCoordinate(point));
  if (!validBoundary) add("invalid-boundary", "snapshot.boundaryPolygon", "Provide a valid game area.");
  if (!snapshot?.startPoint || !text(snapshot.startPoint.name, 1) || !isValidCoordinate(snapshot.startPoint) || !text(snapshot.startPoint.accessNotes, 4) ||
      (validBoundary && !pointInPolygon(snapshot.startPoint, boundary))) {
    add("invalid-start-point", "snapshot.startPoint", "Provide an accessible start inside the game area.");
  }
  if (!snapshot || !Array.isArray(snapshot.stations) || !Array.isArray(snapshot.pois) ||
      !Array.isArray(snapshot.attributions) || !snapshot.attributions.length) {
    add("invalid-snapshot", "snapshot", "Provide stations, points of interest, and attribution.");
  } else if (snapshot.hash !== computeGeoSnapshotHash(snapshot)) {
    add("snapshot-hash-invalid", "snapshot.hash", "Snapshot hash does not match its contents.");
  }
  if (snapshot && Object.hasOwn(snapshot, "claimZonePolygons")) {
    add("unsupported-claim-zone", "snapshot.claimZonePolygons", "Team Claim has no zones.");
  }
  for (const [index, poi] of (Array.isArray(snapshot?.pois) ? snapshot.pois : []).entries()) {
    if (poi) validateOptionalProximity(poi, `snapshot.pois[${index}]`, add);
  }

  const geography = pack?.geography;
  const landmarks = geography?.landmarks;
  if (!geography || typeof geography !== "object") {
    add("invalid-geography", "geography", "Geography rules are required.");
  } else {
    if (Object.hasOwn(geography, "zones")) add("unsupported-claim-zone", "geography.zones", "Team Claim has no zones.");
    if (geography.geoSnapshotId !== snapshot?.id || geography.geoSnapshotHash !== snapshot?.hash) {
      add("snapshot-mismatch", "geography.geoSnapshotHash", "The draft must reference its own frozen snapshot.");
    }
    if (!positive(geography.checkInRadiusMeters) || geography.checkInRadiusMeters < 10 || geography.checkInRadiusMeters > 500 ||
        !positive(geography.maxGpsAccuracyMeters) || !positive(geography.maxGpsFixAgeMs)) {
      add("invalid-geography", "geography", "Check the radius and GPS settings.");
    }
    if (!Array.isArray(geography.allowedTransitModes) || !geography.allowedTransitModes.length ||
        !geography.allowedTransitModes.every(mode => transitModes.has(mode))) {
      add("invalid-geography", "geography.allowedTransitModes", "Provide valid travel modes.");
    }
  }
  if (!Array.isArray(landmarks)) {
    add("invalid-landmarks", "geography.landmarks", "Provide a landmark list.");
  } else {
    const ids = new Set<string>();
    for (const [index, landmark] of landmarks.entries()) {
      const path = `geography.landmarks[${index}]`;
      if (!landmark || !text(landmark.id, 1) || ids.has(landmark.id) || !text(landmark.name, 1) ||
          !text(landmark.accessNotes, 4) || !text(landmark.publicHours, 2) ||
          !isValidCoordinate(landmark) || (validBoundary && !pointInPolygon(landmark, boundary))) {
        add("invalid-landmark", path, "Landmarks must have a unique identity, access notes, hours and an in-area point.");
        continue;
      }
      ids.add(landmark.id);
      if (Object.hasOwn(landmark, "zoneId")) add("unsupported-claim-zone", `${path}.zoneId`, "Team Claim has no zones.");
      if (landmark.district !== undefined && (!text(landmark.district, 1) || landmark.district.length > 100)) {
        add("invalid-district", `${path}.district`, "Use a district label up to 100 characters.");
      }
      if (landmark.interactionRadiusMeters !== undefined && (!positive(landmark.interactionRadiusMeters) ||
          landmark.interactionRadiusMeters < 10 || landmark.interactionRadiusMeters > 500)) {
        add("invalid-interaction-radius", `${path}.interactionRadiusMeters`, "Use a landmark radius between 10 and 500 meters.");
      }
      if (landmark.challenge !== undefined && !isValidChallenge(landmark.challenge, session)) {
        add("invalid-team-challenge", `${path}.challenge`, "Check the authored time, effort, instructions and answer or photo requirements.");
      }
      validateOptionalProximity(landmark, path, add);
    }
  }

  return { ok: errors.length === 0, errors, warnings: [], summary: { landmarkCount: Array.isArray(landmarks) ? landmarks.length : 0 } };
}

export function validateClaimStudioReadiness(pack: ClaimTeamRulebookPack, snapshot: GeoSnapshot) {
  const validation = validateClaimTeamRulebook(pack, snapshot);
  const landmarks = pack.geography?.landmarks;
  const errors = [...validation.errors];
  if (Array.isArray(landmarks)) {
    if (!landmarks.length) errors.push({
      code: "claim-landmark-required", path: "geography.landmarks",
      message: "Tambahkan minimal satu landmark.", severity: "error",
    });
    for (const [index, point] of landmarks.entries()) {
      if (point && !point.challenge) errors.push({
        code: "claim-team-challenges-required", path: `geography.landmarks[${index}].challenge`,
        message: "Tambahkan tantangan di landmark ini.", severity: "error",
      });
    }
  }
  return { ...validation, errors, ok: errors.length === 0 };
}
