import type { ClaimTeamChallenge, ClaimTeamRulebookPack, ClaimTeamRules, GeoSnapshot, RulebookValidationIssue } from "@kelana-ria/contracts";
import { computeGeoSnapshotHash, isValidCoordinate, pointInPolygon } from "../seek-engine/rulebook-validator.js";
import { validateStudioPoint } from "../studio-field-verification.js";
import { claimTeamRewardTier } from "./claim-team-reward-tiers.js";

const difficulties = new Set(["starter", "standard", "expert"]);
const transitModes = new Set(["walk", "mrt", "krl", "transjakarta", "lrt", "other"]);

function text(value: unknown, min: number): value is string {
  return typeof value === "string" && value.trim().length >= min;
}

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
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
        session.minTeamSize < 2 || session.maxTeamSize < session.minTeamSize) {
      add("invalid-team-size", "session.minTeamSize", "Configure an ordered range with at least two players per team.");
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
  if (!snapshot?.startPoint || !isValidCoordinate(snapshot.startPoint) || !text(snapshot.startPoint.accessNotes, 4) ||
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
    if (poi) validateStudioPoint(poi, `snapshot.pois[${index}]`, "poi", add);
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
      validateStudioPoint(landmark, path, "landmark", add);
    }
  }

  return { ok: errors.length === 0, errors, warnings: [], summary: { landmarkCount: Array.isArray(landmarks) ? landmarks.length : 0 } };
}
