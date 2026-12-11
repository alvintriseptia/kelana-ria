// Data-driven Claim the City RulebookPack contracts (schema claim-city-rulebook-v1).
// Reuses GeoSnapshot and Curse clear-condition primitives from rulebook.ts (#35).

import type {
  CurseClearCondition,
  ClaimZonePolygon,
  GeoCoordinate,
  GeoSnapshot,
  GeoStartPoint,
  RulebookMeta,
  RulebookRoomPassSummary,
  RulebookValidationIssue,
  TransitMode,
} from "./rulebook.js";
import type { StudioAiProvenance, StudioPoiCategory, StudioPointProvenance } from "./studio-cocreator.js";
import type { FieldTestSafety } from "./community.js";
import type { RoomActivityFeed } from "./rulebook-activity.js";
import type { LocationFix } from "./index.js";

export type ClaimTeamMode = "ffa" | "teams";
export type ClaimFailPolicy = "cooldown_ms" | "burned_for_player";
export type ClaimChallengeMode = "per_landmark" | "challenge_hand";
export type ClaimOpponentTrackingMode = "off" | "last_checkin" | "periodic_gps";

export type ClaimOpponentTrackingRules = {
  mode: ClaimOpponentTrackingMode;
  intervalMs?: number;
};

export type ClaimSoloTargets = {
  lockedLandmarks: number;
  distinctZones: number;
};

export type ClaimSessionRules = {
  minPlayers: number;
  maxPlayers: number;
  teamMode: ClaimTeamMode;
  requireStartCheckIn: boolean;
  durationMs: number;
  soloTargets?: ClaimSoloTargets;
  opponentTracking?: ClaimOpponentTrackingRules;
};

export type ClaimOwnershipRules = {
  claimWeight: number;
  lockWeight: number;
  stealLocksImmediately: boolean;
  multiplayerFailPolicy: ClaimFailPolicy;
  soloFailPolicy: ClaimFailPolicy;
  failCooldownMs: number;
  broadcastFailAlert: boolean;
};

export type ClaimZoneDefinition = {
  id: string;
  name: string;
  label: string;
  icon?: string;
};

export type ClaimLandmarkDefinition = GeoCoordinate & StudioPointProvenance & {
  id: string;
  name: string;
  zoneId: string;
  transitSummary: string;
  accessNotes: string;
  publicHours: string;
  estimatedTravelFromStartMs?: number;
  estimatedChallengeMs?: number;
  osmCategory?: StudioPoiCategory;
  osmTags?: Record<string, string>;
};

export type ClaimGeographyRules = {
  checkInRadiusMeters: number;
  maxGpsAccuracyMeters: number;
  maxGpsFixAgeMs: number;
  allowedTransitModes: TransitMode[];
  geoSnapshotId: string;
  geoSnapshotHash: string;
  zones: ClaimZoneDefinition[];
  landmarks: ClaimLandmarkDefinition[];
};

export type ClaimObservationMcqPayload = {
  primitive: "observation_mcq";
  prompt: string;
  choices: { id: string; label: string }[];
  correctChoiceId: string;
};

export type ClaimObservationInputPayload = {
  primitive: "observation_input";
  prompt: string;
  inputMode: "text" | "number";
  acceptedAnswers?: string[];
  numericRange?: { min: number; max: number };
};

export type ClaimPhotoProofPayload = {
  primitive: "photo_proof";
  prompt: string;
  verificationMode: "rival_or_timeout" | "honor_submit";
  autoApproveMs: number;
};

export type ClaimTimedMicroTaskPayload = {
  primitive: "timed_micro_task";
  prompt: string;
  timeLimitMs: number;
  taskType: "sub_point_gps" | "observation_input" | "photo_proof";
  subPoint?: GeoCoordinate & { label: string; radiusMeters: number };
  acceptedAnswers?: string[];
  numericRange?: { min: number; max: number };
  autoApproveMs?: number;
};

export type ClaimLeafChallengePayload =
  | ClaimObservationMcqPayload
  | ClaimObservationInputPayload
  | ClaimPhotoProofPayload
  | ClaimTimedMicroTaskPayload;

export type ClaimCallYourShotPayload = {
  primitive: "call_your_shot";
  theme: string;
  standardTask: ClaimLeafChallengePayload;
  boldTask: ClaimLeafChallengePayload;
  boldReward: {
    drawTacticalCard?: boolean;
    bonusWeight?: number;
  };
};

export type ClaimMultiStepPayload = {
  primitive: "multi_step";
  steps: [ClaimLeafChallengePayload, ClaimLeafChallengePayload];
};

export type ClaimChallengePrimitive =
  | ClaimLeafChallengePayload
  | ClaimCallYourShotPayload
  | ClaimMultiStepPayload;

export type ClaimChallengeItem = {
  id: string;
  title: string;
  verificationNotes: string;
  hint?: string;
  learningExplanation?: string;
  estimatedSeconds?: number;
  reviewed: boolean;
  reviewedAt: string;
  aiProvenance?: StudioAiProvenance;
  payload: ClaimChallengePrimitive;
};

export type ClaimChallengesConfig = {
  challengeMode: ClaimChallengeMode;
  landmarkChallenges: Record<string, ClaimChallengeItem[]>;
  backupPool: ClaimChallengeItem[];
  challengeHandPool?: ClaimChallengeItem[];
  challengeHandSize?: number;
};

export type ClaimCardEffect =
  | { primitive: "scout_challenge" }
  | { primitive: "shield_claim"; durationMs: number }
  | { primitive: "double_weight" }
  | { primitive: "swap_challenge" }
  | { primitive: "instant_lock" }
  | {
      primitive: "sabotage_curse";
      blockerType: "block_steals" | "block_claims" | "block_both";
      clearCondition: CurseClearCondition;
    };

export type ClaimCardDefinition = {
  id: string;
  copies: number;
  title: string;
  description: string;
  effect: ClaimCardEffect;
};

export type ClaimTacticalDeckRules = {
  enabled: boolean;
  maxHandSize: number;
  claimRewardDrawCount?: number;
  drawTriggers: {
    onLock: boolean;
    onSteal: boolean;
    onBoldChallenge: boolean;
  };
  maxActiveCursesPerTarget: number;
  cards: ClaimCardDefinition[];
};

export type ClaimRulebookPack = {
  meta: RulebookMeta<"claim-city-rulebook-v1", "claim-the-city">;
  session: ClaimSessionRules;
  claiming: ClaimOwnershipRules;
  geography: ClaimGeographyRules;
  challenges: ClaimChallengesConfig;
  tacticalDeck: ClaimTacticalDeckRules;
};

export type ClaimRulebookValidationSummary = {
  zoneCount: number;
  landmarkCount: number;
  totalDeckCards: number;
  feasibleSoloOpenings: number;
};

export type ClaimRulebookValidationResult = {
  ok: boolean;
  errors: RulebookValidationIssue[];
  warnings: RulebookValidationIssue[];
  summary: ClaimRulebookValidationSummary;
};

// Runtime Claim the City Engine contracts (#41).

export type ClaimEnginePhase = "lobby" | "active" | "finished" | "abandoned" | "canceled";

export type ClaimEngineSeat = {
  seatId: string;
  name: string;
  teamId: string;
  isHost: boolean;
  startVerifiedUntil: number | null;
  ready: boolean;
  leftAt?: number | null;
};

export type ClaimLandmarkStatus = "unclaimed" | "claimed" | "locked";

export type ClaimLandmarkState = {
  landmarkId: string;
  zoneId: string;
  status: ClaimLandmarkStatus;
  ownerSeatId: string | null;
  ownerTeamId: string | null;
  claimedAt: number | null;
  lockedAt: number | null;
  shieldUntil: number | null;
  doubleWeighted: boolean;
  bonusWeight: number;
  vulnerableAlertAt: number | null;
};

export type ClaimSanitizedLeafChallenge =
  | { primitive: "observation_mcq"; prompt: string; choices: { id: string; label: string }[] }
  | { primitive: "observation_input"; prompt: string; inputMode: "text" | "number" }
  | { primitive: "photo_proof"; prompt: string; verificationMode: "rival_or_timeout" | "honor_submit"; autoApproveMs: number }
  | {
      primitive: "timed_micro_task";
      prompt: string;
      timeLimitMs: number;
      taskType: "sub_point_gps" | "observation_input" | "photo_proof";
      subPoint?: GeoCoordinate & { label: string; radiusMeters: number };
      autoApproveMs?: number;
    };

export type ClaimSanitizedChallengePayload =
  | ClaimSanitizedLeafChallenge
  | {
      primitive: "call_your_shot";
      theme: string;
      chosenTier?: "standard" | "bold";
      activeTask?: ClaimSanitizedLeafChallenge;
      boldReward: { drawTacticalCard?: boolean; bonusWeight?: number };
    }
  | {
      primitive: "multi_step";
      currentStep: 0 | 1;
      steps: [ClaimSanitizedLeafChallenge, ClaimSanitizedLeafChallenge];
    };

export type ClaimSanitizedChallenge = {
  id: string;
  title: string;
  payload: ClaimSanitizedChallengePayload;
};

export type ClaimActiveAttemptView = {
  landmarkId: string;
  challenge: ClaimSanitizedChallenge;
  hint?: string;
  isStealAttempt: boolean;
  chosenTier?: "standard" | "bold";
  currentStep: 0 | 1;
  timedStartedAt: number | null;
  timedDeadline: number | null;
  pendingPhoto?: {
    photoId: string;
    submittedAt: number;
    autoApproveAt: number;
  } | null;
};

export type ClaimPendingPhotoReview = {
  attemptOwnerSeatId: string;
  landmarkId: string;
  photoId: string;
  submittedAt: number;
  autoApproveAt: number;
};

export type ClaimRewardOffer = {
  offerId: string;
  cards: ClaimCardInstance[];
};

export type ClaimCardInstance = {
  instanceId: string;
  cardId: string;
  title: string;
  description: string;
  effect: ClaimCardEffect;
};

export type ClaimActiveCurse = {
  curseInstanceId: string;
  cardId: string;
  title: string;
  description: string;
  casterSeatId: string;
  targetSeatId: string;
  castAt: number;
  blockerType: "block_steals" | "block_claims" | "block_both";
  clearCondition: CurseClearCondition;
  expiresAt: number | null;
  pendingPhoto?: {
    photoId: string;
    submittedAt: number;
    autoApproveAt: number;
  } | null;
};

export type ClaimZoneStanding = {
  zoneId: string;
  name: string;
  label: string;
  weightsByTeam: Record<string, number>;
  controllerTeamId: string | null;
};

export type ClaimTeamScore = {
  teamId: string;
  zonesControlled: number;
  lockedLandmarks: number;
  totalLandmarks: number;
};

export type ClaimEngineEvent = {
  type:
    | "started"
    | "claimed"
    | "locked"
    | "stolen"
    | "challenge_failed"
    | "card_played"
    | "curse_cast"
    | "curse_cleared"
    | "finished"
    | "abandoned"
    | "canceled";
  at: number;
  seatId?: string;
  teamId?: string;
  landmarkId?: string;
  detail?: string;
};

export type ClaimEngineOutcome = {
  winnerTeamId: string | null;
  soloWon?: boolean;
  reason: "time" | "all_locked" | "solo_target_met" | "solo_impossible" | "forfeit" | "abandoned" | "canceled";
  at: number;
};

export type ClaimSeatPosition = {
  seatId: string;
  name: string;
  teamId: string;
  latitude: number;
  longitude: number;
  at: number;
  source: "gps" | "checkin";
  zoneId?: string;
};

export type ClaimPresenceEvent = {
  positions: ClaimSeatPosition[];
  now: number;
};

export type ClaimEngineRoomView = {
  code: string;
  now: number;
  seatId: string;
  teamId: string;
  isSolo: boolean;
  packMeta: ClaimRulebookPack["meta"];
  phase: ClaimEnginePhase;
  startedAt: number | null;
  deadline: number | null;
  seats: ClaimEngineSeat[];
  landmarks: ClaimLandmarkState[];
  zones: ClaimZoneStanding[];
  standings: ClaimTeamScore[];
  soloProgress?: {
    lockedLandmarks: number;
    targetLandmarks: number;
    distinctZones: number;
    targetZones: number;
  };
  opponentTracking?: {
    mode: ClaimOpponentTrackingMode;
    intervalMs: number;
  };
  seatPositions?: ClaimSeatPosition[];
  ownActiveAttempt: ClaimActiveAttemptView | null;
  ownLearningExplanation?: { landmarkId: string; text: string };
  ownCooldowns: Record<string, number>;
  ownBurnedLandmarks: string[];
  ownHand: ClaimCardInstance[];
  ownClaimReward?: ClaimRewardOffer;
  ownChallengeHand?: ClaimSanitizedChallenge[];
  scoutedChallenges: Record<string, ClaimSanitizedChallenge>;
  pendingRivalPhotoReviews: ClaimPendingPhotoReview[];
  activeCurses: ClaimActiveCurse[];
  events: ClaimEngineEvent[];
  outcome: ClaimEngineOutcome | null;
};

export type ClaimEngineAction = { actionId: string } & (
  | { type: "rename-seat"; name: string }
  | { type: "set-team"; teamId: string; targetSeatId?: string }
  | { type: "check-in-start"; fix: LocationFix }
  | { type: "ready"; ready: boolean }
  | { type: "start" }
  | { type: "check-in-landmark"; landmarkId: string; fix: LocationFix; challengeHandId?: string }
  | { type: "choose-shot-tier"; landmarkId: string; tier: "standard" | "bold" }
  | { type: "start-timed-task"; landmarkId: string }
  | {
      type: "submit-challenge";
      landmarkId: string;
      choiceId?: string;
      inputValue?: string;
      photoId?: string;
      fix?: LocationFix;
    }
  | { type: "review-challenge-photo"; targetSeatId: string; landmarkId: string; approve: boolean }
  | { type: "bail-challenge"; landmarkId: string }
  | { type: "choose-claim-reward"; offerId: string; cardInstanceId: string }
  | {
      type: "play-card";
      cardInstanceId: string;
      landmarkId?: string;
      targetSeatId?: string;
    }
  | { type: "clear-curse-gps"; curseInstanceId: string; fix: LocationFix }
  | { type: "submit-curse-photo"; curseInstanceId: string; photoId: string }
  | { type: "review-curse-photo"; curseInstanceId: string; approve: boolean }
  | { type: "clear-curse-honor"; curseInstanceId: string }
  | { type: "leave" }
);

export type ClaimEngineActionReply = {
  room: ClaimEngineRoomView;
  error?: string;
  distanceMeters?: number;
  purgedPhotoIds?: string[];
};

export type ClaimPublicBoard = {
  boundaryPolygon?: GeoCoordinate[];
  zonePolygons?: ClaimZonePolygon[];
  startPoint: GeoStartPoint;
  checkInRadiusMeters: number;
  maxGpsAccuracyMeters: number;
  landmarks: {
    id: string;
    name: string;
    zoneId: string;
    latitude: number;
    longitude: number;
    transitSummary: string;
    accessNotes: string;
    mapCategory?: "park" | "museum" | "monument";
  }[];
};

export type ClaimRoomPayloadResponse = {
  format: "claim-the-city";
  qa?: true;
  draftPlaytest?: true;
  fieldPlaytest?: true;
  metricsVersion?: 1;
  fieldSafety?: FieldTestSafety;
  stateRev: number;
  room: ClaimEngineRoomView;
  activity: RoomActivityFeed;
  publicBoard?: ClaimPublicBoard;
  pass: RulebookRoomPassSummary;
};


// Foundation teams-only draft, lobby and challenge contracts.
export type ClaimTeamOwnershipPolicy = "contestable" | "first-claim";
export type ClaimTeamRewardPolicy = "standard" | "extended-effort";

export type ClaimTeamRules = {
  minTeams: number;
  maxTeams: number;
  minTeamSize: number;
  maxTeamSize: number;
  durationMs: number;
  ownershipPolicy?: ClaimTeamOwnershipPolicy;
  tacticalDeckPreset?: ClaimTeamTacticalDeckPreset;
  startPolicy?: "dispersed";
  rewardPolicy?: ClaimTeamRewardPolicy;
};

export type ClaimTabletopSpeed = 1 | 2 | 4;
export type ClaimTeamRoomMode = "real-gps" | "competitive-tabletop" | "sandbox";
export type ClaimPlaytestMode = Exclude<ClaimTeamRoomMode, "real-gps">;
export type ClaimStudioPlaytestRoom = {
  playtestRoom: string;
  roomMode: ClaimTeamRoomMode;
  speed: ClaimTabletopSpeed;
  phase: "lobby" | "active" | "finished";
};
export type ClaimSandboxAction =
  | { type: "pause" }
  | { type: "resume" }
  | { type: "advance"; durationMs: number }
  | { type: "teleport"; teamId: string; landmarkId: string }
  | { type: "grant-card"; teamId: string; instanceId: string }
  | { type: "force-outcome"; teamId: string; attemptId: string; success: boolean };

export type ClaimSandboxAuditEntry = {
  actionId: string;
  actorId: string;
  action: ClaimSandboxAction;
  wallAt: number;
  gameAt: number;
  resultingGameAt: number;
};

export type ClaimSandboxView = {
  paused: boolean;
  facilitator?: {
    drawableCards: ClaimTeamCardInstance[];
    attempts: { teamId: string; attemptId: string; landmarkId: string }[];
  };
};
export type ClaimTabletopManifestInput = {
  starts: { teamId: string; landmarkId: string }[];
  routes: { from: string; to: string; path: GeoCoordinate[] }[];
  challenges?: { landmarkId: string; durationMs: number; successProbability: number }[];
};
export type ClaimTeamRoomInfo = {
  title?: string;
  startName?: string;
  ownershipPolicy?: ClaimTeamOwnershipPolicy;
  briefing?: { startPolicy: "dispersed"; durationMs: number };
  locationMode?: "selected-landmark";
} & (
  | { mode: "real-gps"; speed: 1 }
  | { mode: "competitive-tabletop"; speed: ClaimTabletopSpeed; virtualGameplayAvailable: boolean; coreOnly: true }
  | { mode: "sandbox"; speed: ClaimTabletopSpeed; virtualGameplayAvailable: boolean; coreOnly: true }
);

export type ClaimTabletopMap = {
  start: GeoCoordinate;
  boundary: GeoCoordinate[];
  landmarks: (GeoCoordinate & { id: string; name: string; district?: string; accessNotes?: string; publicHours?: string })[];
};

export type ClaimTabletopMovement = {
  position: GeoCoordinate;
  atLandmarkId: string | null;
  travel: {
    landmarkId: string;
    startedAt: number;
    arrivesAt: number;
    distanceMeters: number;
    remainingMeters: number;
  } | null;
  destinations: { landmarkId: string; distanceMeters: number; durationMs: number }[];
};

export type ClaimTeamRulebookPack = {
  meta: RulebookMeta<"claim-city-rulebook-v2", "claim-the-city">;
  session: ClaimTeamRules;
  geography: Omit<ClaimGeographyRules, "zones" | "landmarks"> & {
    landmarks: ClaimTeamLandmarkDefinition[];
  };
};

export type ClaimTeamGeoSnapshot = Omit<GeoSnapshot, "claimZonePolygons">;

export type ClaimTeamRoster = {
  teamId: string;
  memberIds: string[];
  captainId: string;
};

export const CLAIM_TEAM_COLORS = [
  { label: "Biru", value: "#2459a7" },
  { label: "Jingga", value: "#a95013" },
  { label: "Hijau", value: "#1c7053" },
  { label: "Ungu", value: "#684297" },
  { label: "Merah", value: "#aa364a" },
  { label: "Biru kehijauan", value: "#176c7e" },
  { label: "Cokelat", value: "#795230" },
  { label: "Abu-abu", value: "#4f5869" },
  { label: "Merah muda", value: "#a33276" },
  { label: "Zaitun", value: "#616c22" },
  { label: "Emas", value: "#866200" },
  { label: "Nila", value: "#463b9e" },
] as const;

export type ClaimTeamColor = typeof CLAIM_TEAM_COLORS[number]["value"];

export function isClaimTeamColor(value: unknown): value is ClaimTeamColor {
  return CLAIM_TEAM_COLORS.some(color => color.value === value);
}

export type ClaimTeamCaptainPosition = GeoCoordinate & { teamId: string };

export type ClaimInviteTeam = {
  teamId: string;
  name: string;
  memberCount: number;
};

export type ClaimRoomInvitation = {
  packId: string;
  version: number;
  publicRoom: string;
  title: string;
  teams: ClaimInviteTeam[];
  maxTeamSize?: number;
};

export type ClaimPlaytestInvitation = Omit<ClaimRoomInvitation, "publicRoom"> & {
  playtestRoom: string;
  roomMode: ClaimTeamRoomMode;
};

export type ClaimTeamLobbyView = {
  packId: string;
  version: number;
  isOrganizer: boolean;
  teamId: string | null;
  isCaptain: boolean;
  teams: { teamId: string; memberCount: number; ready: boolean; name?: string; color?: ClaimTeamColor }[];
  roster: ClaimTeamRoster[];
  invite?: {
    code: string;
    title: string;
    minTeams: number;
    minTeamSize: number;
    maxTeams?: number;
    maxTeamSize?: number;
    fixedTeams?: true;
    playerId: string | null;
    names: Record<string, string>;
  };
};

export function isClaimTeamRulebook(pack: { meta?: { schemaVersion?: string } } | null | undefined): pack is ClaimTeamRulebookPack {
  return pack?.meta?.schemaVersion === "claim-city-rulebook-v2";
}

export type ClaimTeamChallengeStep =
  | ClaimObservationMcqPayload
  | ClaimObservationInputPayload
  | Pick<ClaimPhotoProofPayload, "primitive" | "prompt">;

export type ClaimTeamChallenge = {
  timeLimitMs: number;
  effortMinutes: number;
  narrativeHook?: string;
  imageUrl?: string;
  learningExplanation?: string;
  steps: ClaimTeamChallengeStep[];
};

export type ClaimTeamLandmarkDefinition = Omit<ClaimLandmarkDefinition, "zoneId"> & {
  district?: string;
  interactionRadiusMeters?: number;
  challenge?: ClaimTeamChallenge;
};

export type ClaimTeamChallengeResponse =
  | { choiceId: string }
  | { inputValue: string }
  | { photoBase64: string };

export type ClaimTeamChallengeAnswer =
  | { choiceId: string; label: string }
  | Pick<ClaimObservationInputPayload, "acceptedAnswers" | "numericRange">
  | null;

export type ClaimTeamChallengeFailure = "wrong-answer" | "timeout" | "abandoned" | "departed";

export type ClaimTeamOwnershipResolution = "acquired" | "conditional-right";

export type ClaimTeamDiscovery = {
  landmarkId: string;
  discoveredAt: number;
  ownership: ClaimTeamOwnershipResolution;
  rewardEntitlement: { effortMinutes: number };
  answers: ClaimTeamChallengeAnswer[];
  learningExplanation?: string;
};

export type ClaimTeamLandmarkOwnership =
  | { status: "unclaimed" }
  | { status: "claimed" | "locked"; ownerTeamId: string }
  | { status: "protected"; ownerTeamId: string; protectedUntil: number };

export type ClaimTeamLandmarkOwnershipView = ClaimTeamLandmarkOwnership
  | { status: "claimed" | "locked"; ownerIdentity: "hidden" }
  | { status: "protected"; ownerIdentity: "hidden"; protectedUntil: number };

export type ClaimTeamClaimRightDecision =
  | { type: "wait"; rightId: string; actionId: string; fix: LocationFix }
  | { type: "abandon"; rightId: string; actionId: string };

export type ClaimTeamPermanentLockAction = { landmarkId: string; actionId: string; fix: LocationFix };

export type ClaimTeamShieldAction = {
  actionId: string;
  instanceId: string;
  landmarkId: string;
  expectedProtectedUntil: number;
  fix?: LocationFix;
};

export type ClaimTeamPermanentLockToken =
  | { status: "available" | "unavailable" }
  | { status: "spent"; landmarkId: string; at: number };

export type ClaimTeamAttemptCancellation = {
  attemptId: string;
  landmarkId: string;
  at: number;
  reason: "landmark-locked" | "landmark-claimed" | "game-ended";
};

export type ClaimTeamClaimRightView = {
  id: string;
  landmarkId: string;
  estimatedWaitMs: number | null;
  blockedByUnverifiedTeam?: true;
  presence: { status: "verified" } | { status: "unverified"; graceExpiresAt: number };
} & (
  | { status: "decision"; decisionExpiresAt: number; prospectivePosition: number }
  | { status: "queued"; position: number }
);

export type ClaimTeamClaimRightOutcome = {
  rightId: string;
  landmarkId: string;
  at: number;
  reason: "acquired" | "abandoned" | "decision-expired" | "departed" | "presence-expired" | "game-ended" | "landmark-locked";
  wasQueued?: boolean;
};

export type ClaimTeamStanding = {
  teamId: string;
  rank: number;
  ownedLandmarks: number;
  uniqueDiscoveries: number;
};

export type ClaimTeamMatchResult = {
  endedAt: number;
  standings: ClaimTeamStanding[];
  winnerTeamIds: string[];
};

export type ClaimTeamMatchOverview = Pick<ClaimTeamChallengeView, "now" | "deadline" | "ended" | "standings" | "result" | "activeChallenges" | "ownershipPolicy"> & {
  landmarks: { id: string; name: string; ownership: ClaimTeamLandmarkOwnership }[];
};

export type ClaimTeamTacticalDeckPreset = "standard" | "no-fog-or-shields";

export type ClaimTeamCardType =
  | "fog" | "detour" | "empty-pocket" | "silent-hand" | "fragile-shield" | "memory" | "broken-signal" | "open-hand"
  | "shield" | "counter" | "safe-passage"
  | "fortune" | "trade-off" | "extra-draw" | "recycle" | "second-chance" | "sacrifice-master"
  | "undercover" | "decoy" | "double-agent" | "wiretap" | "stakeout";

export const CLAIM_TEAM_HAND_CAP = 5;
export const CLAIM_TEAM_PHOTO_RETENTION_MS = 24 * 60 * 60 * 1000;
export const CLAIM_TEAM_PHOTO_NOTICE =
  "Foto yang diterima hanya dapat dilihat oleh anggota tim pengirim dan penyelenggara ruang saat ini untuk diskusi setelah permainan, tanpa metadata EXIF, dan dihapus otomatis paling lambat 24 jam waktu nyata setelah permainan berakhir.";

export type ClaimTeamPhotoSummary = {
  attemptId: string;
  photoIndex: number;
  teamId: string;
  landmarkId: string;
  submittedAt: number;
  expiresAt: number;
};

export type ClaimTeamCardInstance = { instanceId: string; cardType: ClaimTeamCardType };

export type ClaimTeamFilteringCard = "fortune" | "trade-off";

export type ClaimTeamFilteringSelection =
  | { instanceId: string; cardType: "fortune" }
  | { instanceId: string; cardType: "trade-off"; sacrificeId: string };
export type ClaimTeamFilteringAction = ClaimTeamFilteringSelection & { actionId: string };

export type ClaimTeamRewardOffer = {
  id: string;
  landmarkId?: string;
  source?: "discovery" | ClaimTeamFilteringCard;
  issuedAt: number;
  expiresAt: number;
  drawLimit: number;
  drawCount: number;
  keepLimit: number;
} & (
  | { status: "pending"; cards: ClaimTeamCardInstance[] }
  | { status: "confirmed" | "declined" | "expired" | "game-ended" | "empty"; resolvedAt: number }
);

export type ClaimTeamRewardSelection = {
  offerId: string;
  actionId: string;
  keep: string[];
  replace: string[];
};

export type ClaimTeamMinorCurse = "broken-signal" | "empty-pocket" | "fog" | "fragile-shield" | "memory" | "open-hand" | "silent-hand";
export type ClaimTeamCurseCard = ClaimTeamMinorCurse | "detour";
export type ClaimTeamCurseSelection =
  | { instanceId: string; cardType: ClaimTeamMinorCurse; targetTeamId: string; sacrificeId: string }
  | { instanceId: string; cardType: "detour"; targetTeamId: string; landmarkId: string; sacrificeIds: string[] }
  | { instanceId: string; cardType: "counter" | "safe-passage" };
export type ClaimTeamCurseAction = ClaimTeamCurseSelection & { actionId: string };

export type ClaimTeamEspionageSelection = { instanceId: string } & (
  | { cardType: "undercover" }
  | { cardType: "decoy" | "stakeout"; landmarkId: string }
  | { cardType: "double-agent"; targetTeamId: string; queriedCardType: ClaimTeamCardType }
  | { cardType: "wiretap"; targetTeamId: string }
);

export type ClaimTeamWiretapCardType = Exclude<ClaimTeamCardType, "sacrifice-master">;

export type ClaimTeamWiretapEvent = {
  sequence: number;
  cardType: ClaimTeamWiretapCardType;
  activatingTeamId: string;
  at: number;
  targetTeamId?: string;
};

export type ClaimTeamEspionageAction = ClaimTeamEspionageSelection & { actionId: string };

export type ClaimTeamExtraDrawAction = {
  actionId: string;
  instanceId: string;
};

export type ClaimTeamSecondChanceAction = {
  actionId: string;
  instanceId: string;
  landmarkId: string;
  expectedCooldownUntil: number;
};

export type ClaimTeamRecycleAction = {
  actionId: string;
  instanceId: string;
  targetInstanceId: string;
};

export type ClaimTeamCurseView = {
  active: ({ cardType: ClaimTeamMinorCurse } | { cardType: "detour"; landmarkId: string }) & { expiresAt: number } | null;
  safePassageUntil: number | null;
  immunityUntil: number | null;
  canUseSafePassage: boolean;
  targets: { teamId: string; eligible: boolean; detourLandmarkIds?: string[] }[];
};

export type ClaimTeamHistoryFact = { at: number } & (
  | { activity: "match"; kind: "started" | "ended" }
  | { activity: "team"; kind: "captain-changed"; teamId: string }
  | { activity: "movement"; kind: "started" | "arrived" | "canceled"; teamId: string; landmarkId: string }
  | { activity: "challenge"; kind: "started"; teamId: string; landmarkId: string }
  | { activity: "challenge"; kind: "succeeded"; teamId: string; landmarkId: string; photoCount: number }
  | { activity: "challenge"; kind: "closed"; teamId: string; landmarkId: string;
      reason: ClaimTeamChallengeFailure | ClaimTeamAttemptCancellation["reason"] }
  | { activity: "ownership"; kind: "acquired" | "locked" | "right-offered" | "queued" | "presence-unverified" | "presence-verified";
      teamId: string; landmarkId: string }
  | { activity: "ownership"; kind: "protection-extended"; teamId: string; landmarkId: string; protectedUntil: number }
  | { activity: "tactical"; kind: "activated"; teamId: string; cardType: ClaimTeamCurseAction["cardType"] | ClaimTeamEspionageAction["cardType"] | ClaimTeamFilteringCard | "second-chance" | "extra-draw" | "recycle";
      targetTeamId?: string; landmarkId?: string; expiresAt?: number }
  | { activity: "tactical"; kind: "ended"; teamId: string; cardType: ClaimTeamCurseCard | "safe-passage" | "undercover" | "decoy" | "stakeout" | "wiretap" | "extra-draw";
      targetTeamId?: string; landmarkId?: string; outcome: "expired" | "countered" | "game-ended" | "discovered-elsewhere" | "next-discovery" | "signal-seen" }
  | { activity: "ownership"; kind: "right-closed"; teamId: string; landmarkId: string; reason: ClaimTeamClaimRightOutcome["reason"] }
);

export type ClaimTeamHistoryEvent = ClaimTeamHistoryFact & { sequence: number };

export type ClaimTeamChallengeView = {
  teamId: string;
  isCaptain: boolean;
  ownershipPolicy: ClaimTeamOwnershipPolicy;
  now: number;
  deadline: number;
  ended: boolean;
  standings: ClaimTeamStanding[];
  result: ClaimTeamMatchResult | null;
  hand: ClaimTeamCardInstance[];
  recyclableCards: ClaimTeamCardInstance[];
  undercoverUntil: number | null;
  extraDrawPending: boolean;
  filteringAvailable: boolean;
  decoy: { landmarkId: string; expiresAt: number } | null;
  stakeout: { landmarkId: string; expiresAt: number } | null;
  stakeoutSignal: { teamId: string; landmarkId: string } | null;
  doubleAgentResult: { targetTeamId: string; cardType: ClaimTeamCardType; held: boolean } | null;
  wiretap: { targetTeamId: string; expiresAt: number } | null;
  wiretapEvents: ClaimTeamWiretapEvent[];
  activeChallenges: { teamId: string; landmarkId: string }[];
  revealedOpponentHands: { teamId: string; cards: { cardType: ClaimTeamCardType; count: number }[] }[];
  curse: ClaimTeamCurseView;
  rewardOffers: ClaimTeamRewardOffer[];
  permanentLockToken: ClaimTeamPermanentLockToken;
  lastAttemptCancellation: ClaimTeamAttemptCancellation | null;
  claimRight: ClaimTeamClaimRightView | null;
  lastClaimRightOutcome: ClaimTeamClaimRightOutcome | null;
  attempt: {
    id: string;
    landmarkId: string;
    deadline: number;
    steps: (
      | Omit<ClaimObservationMcqPayload, "correctChoiceId">
      | Omit<ClaimObservationInputPayload, "acceptedAnswers" | "numericRange">
      | Pick<ClaimPhotoProofPayload, "primitive" | "prompt">
    )[];
  } | null;
  photoEvidenceNotice?: string;
  landmarks: {
    id: string;
    name: string;
    ownership: ClaimTeamLandmarkOwnershipView;
    canRequestPermanentLock: boolean;
    canRequestShield: boolean;
    canRequestSecondChance: boolean;
    canRequestDecoy: boolean;
    eligibility: "available" | "game-ended" | "landmark-locked" | "landmark-claimed" | "already-discovered" | "cooldown" | "detour-blocked" | "active-attempt" | "pending-claim-right";
    effortMinutes?: number;
    challengeTimeLimitMs?: number;
    rewardPreview?: { draw: number; keep: number };
    narrativeHook?: string;
    imageUrl?: string;
    distanceMeters?: number;
    cooldown?: { reason: ClaimTeamChallengeFailure; until: number };
  }[];
  discoveries: ClaimTeamDiscovery[];
  highFives?: { landmarkId: string; count: number; total: number; sent: boolean }[];
  /** Private, optional call and response. Each phrase has three notes in [0, 2]. */
  chants?: { landmarkId: string; notes: number[]; canAnswer: boolean }[];
};

export type ClaimPlaytestReport = {
  mode: "competitive-tabletop" | "sandbox";
  minimumTeams: number;
} & (
  | { state: "no-data" | "in-progress" | "insufficient-cohort" }
  | {
      state: "available";
      speed: ClaimTabletopSpeed;
      teamsStarted: number;
      durationGameMs: number;
      attempts: { started: number; succeeded: number; failed: number; canceled: number };
      discoveries: number;
      queueWait: { completedWaits: number; totalGameMs: number; acquired: number };
      cardActivations: number;
      result: { ownedLandmarks: number; winningTeams: number };
      controls?: Record<ClaimSandboxAction["type"], number>;
    }
);
