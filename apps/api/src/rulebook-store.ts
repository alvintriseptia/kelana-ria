import type { ProductionOrderPolicy } from "./midtrans-production-config.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CLAIM_TEAM_HAND_CAP, isClaimTeamRulebook } from "@kelana-ria/contracts";
import type {
  ActiveRulebookRoomSummary,
  AuthUser,
  ClaimEngineAction,
  ClaimEngineActionReply,
  ClaimEngineRoomView,
  ClaimOpponentTrackingMode,
  ClaimPresenceEvent,
  ClaimRulebookPack,
  ClaimTeamRulebookPack,
  ClaimTeamRoomMode,
  ClaimRulebookValidationResult,
  ClaimSeatPosition,
  CommunityBrand,
  CommunityFieldInvitationPreview,
  CommunityFieldInvite,
  CommunityFieldTest,
  CommunityLedgerSummary,
  CommunityPayoutRequest,
  CommunityPayoutStatus,
  CommunityRole,
  GeoCoordinate,
  FieldFeedbackContext,
  FieldFeedbackReportInput,
  FieldFeedbackSurveyInput,
  FieldExperienceAnalytics,
  FieldIterationNote,
  FieldTechnicalError,
  GeoSnapshot,
  HideSeekCardCategory,
  HideSeekRulebookPack,
  HideSeekRulebookValidationResult,
  LocationFix,
  PackEarningsEntry,
  PackOrderSummary,
  PackVersionStatus,
  RulebookEntitlementSummary,
  RulebookFormat,
  RulebookPlayMode,
  RulebookRoomActionReceipt,
  RulebookReviewAuditEntry,
  SeekEngineAction,
  SeekEngineActionReply,
  SeekEngineRoomView,
  SeekMapPreviewRequest,
  SeekPlaytestMode,
  SeekPlaytestReport,
  SeekPlaytestRoomSummary,
  SeekPlaytestSpeed,
  SeekPlaytestView,
  SeekSandboxAction,
  StudioCreatorDashboard,
  StudioEditionMetrics,
  StudioTemplateSummary,
} from "@kelana-ria/contracts";
import { findBuiltInClaimTemplate, listBuiltInClaimTemplates } from "./claim-engine/claim-studio-templates.js";
import {
  applyClaimEngineAction,
  cancelClaimEngineMatch,
  expireClaimEngineMatch,
  findClaimEngineSeat,
  joinClaimEngineMatch,
  viewClaimEngineMatch,
  type ClaimEngineMatch,
} from "./claim-engine/claim-engine.js";
import { validateClaimRulebook, validateClaimTeamRulebook } from "./claim-engine/claim-rulebook-validator.js";
import { isEditableClaimDraftShape, validateClaimStudioReadiness } from "./claim-engine/claim-team-validator.js";
import { createClaimTeamRoomStore } from "./claim-engine/claim-team-room-store.js";
import { claimTeamTacticalDeckSize } from "./claim-engine/claim-team-tactical-deck.js";
import {
  acceptedProductionPayment,
  createMidtransAdapterFromEnv,
  MidtransOrderNotFound,
  parseMidtransIdrAmount,
  type MidtransAdapter,
  type MidtransNotificationPayload,
  type MidtransStatusResult,
  type RecordedMidtransAdapter,
} from "./midtrans-adapter.js";
import { createPaymentReconciliation, paymentObservation } from "./payment-reconciliation.js";
import { createFieldMetricsStore } from "./field-metrics-store.js";
import { createStudioAiBudget } from "./studio-ai-budget.js";
import { createKelanaAiStore } from "./kelana-ai-store.js";
import { invalidatePointProofIfStale } from "./studio-field-verification.js";
import { createFieldMetricsRecorder, fieldParticipantId } from "./field-metrics-events.js";
import { createFieldFeedbackStore, fieldFeedbackRetentionMs } from "./field-feedback-store.js";
import { createCommunityFieldStore, readFieldIterationPlan, readFieldTestReadiness } from "./community-field-store.js";
import { createCommunityStore } from "./community-store.js";
import { createCommunityPayoutStore } from "./community-payout-store.js";
import { compareFieldIterations, type FieldComparisonInput } from "./field-comparison.js";
import { plainFieldNote } from "./field-note-text.js";
import { sanitizeSeekPhoto } from "./seek-photo.js";
import {
  OBSOLETE_OFFICIAL_CLAIM_IDS,
  OBSOLETE_OFFICIAL_CLAIM_ID_SET,
  computeOfficialBundleHash,
  loadOfficialSeekPacks,
  loadVersionedOfficialClaimBundles,
  type LoadedOfficialClaimBundle,
  type OfficialClaimTabletopPreset,
} from "./official-packs.js";
import { createRoomActivity } from "./rulebook-activity.js";
import { createStudioRagStore } from "./studio-rag-store.js";
import { claimMatchRecap, rulebookRecapStore, seekMatchRecap, type ShareRecapOptions } from "./rulebook-recaps.js";
import {
  deserializeLiveSession,
  serializeLiveSession,
  type LiveClaimSession,
  type LiveSeekSession,
  type LiveSession,
  type SeekPlaytestState,
  type SerializedLiveSession,
} from "./rulebook-session-codec.js";
import { buildSeekPlaytestReport } from "./seek-engine/seek-playtest-report.js";
import {
  buyoutSeekCurse,
  chooseSeekDrawCards,
  clearCurseByGpsDetour,
  clearCurseByHonorTask,
  createSeekDeckState,
  enqueueSeekDrawBatches,
  expireSeekDeckAndCurses,
  onSeekerQuestionAskedForCurses,
  playSeekDeckCard,
  reviewCursePhotoProof,
  submitCursePhotoProof,
  viewSeekDeck,
  type PlaySeekCardParams,
  type SeekDeckEngineState,
} from "./seek-engine/deck-engine.js";
import { verifyGpsFreshAndAccurate } from "./seek-engine/geo-evaluator.js";
import { createFixtureGeoSeedProvider, seedAndFreezeGeoSnapshot, type GeoSeedRequest } from "./seek-engine/geo-seeder.js";
import { canonicalJson, computeGeoSnapshotHash, haversineMeters, validateHideSeekRulebook } from "./seek-engine/rulebook-validator.js";
import {
  activeHiderSeatId,
  applySeekEngineAction,
  cancelSeekEngineMatch,
  createSeekEngineMatch,
  expireSeekEngineMatch,
  findSeekEngineSeat,
  joinSeekEngineMatch,
  previewSeekEngineQuestion,
  viewSeekEngineMatch,
  type SeekEngineMatch,
} from "./seek-engine/seek-engine.js";

const PLATFORM_FEE_RATE = 0.15;
const ORDER_TTL_MS = 15 * 60_000;
const PRESENCE_MIN_PING_MS = 3_000;
const PRESENCE_DEFAULT_INTERVAL_MS = 10_000;
const PRESENCE_MIN_MOVE_METERS = 10;

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function isRecordedAdapter(adapter: MidtransAdapter): adapter is RecordedMidtransAdapter {
  return adapter.mode === "recorded-sandbox" && typeof (adapter as Partial<RecordedMidtransAdapter>).setOrderState === "function";
}

export type AnyRulebookPack = HideSeekRulebookPack | ClaimRulebookPack | ClaimTeamRulebookPack;
export type AnyRulebookValidationResult = HideSeekRulebookValidationResult | ClaimRulebookValidationResult | ReturnType<typeof validateClaimTeamRulebook>;

type ReviewStatus = "submitted" | "published" | "paused";
type ReviewDecision =
  | { action: "request-changes"; note: string }
  | { action: "publish" | "resume"; note?: string }
  | { action: "pause"; reason: string };

export type StoredRulebookRecord = {
  packId: string;
  version: number;
  format: RulebookFormat;
  isOfficial: boolean;
  status: PackVersionStatus;
  ownerHash: string;
  communitySlug?: string;
  pack: AnyRulebookPack;
  snapshot: GeoSnapshot;
  revision?: number;
  updatedAt: number;
  publishedAt: number | null;
  reviewNote: string | null;
  pausedReason: string | null;
};

type PublicCardExample = { title: string; description: string; kind: HideSeekCardCategory | "tactical" };

export type HideSeekPublicListing = {
  packId: string;
  version: number;
  format: "hide-and-seek";
  isOfficial: boolean;
  status: "published";
  archived?: true;
  community?: CommunityBrand;
  title: string;
  byline: string;
  summary: string;
  cityLabel: string;
  difficulty: HideSeekRulebookPack["meta"]["difficulty"];
  priceIdr: number;
  minPlayers: number;
  maxPlayers: number;
  hidingZoneRadiusMeters: number;
  headStartMinutes: number;
  searchLimitMinutes: number;
  regroupMinutes: number;
  headStartMs: number;
  searchLimitMs: number;
  objectiveResponseMs: number;
  photoResponseMs: number;
  drawDecisionMs: number;
  repeatCostMode: HideSeekRulebookPack["investigationBook"]["repeatCostMode"];
  regroupPolicy: HideSeekRulebookPack["session"]["regroupPolicy"];
  stationCount: number;
  startName: string;
  questionFamilies: { family: string; itemCount: number; drawCount: number; keepCount: number }[];
  deckSummary: { totalCards: number; timeBonuses: number; powerups: number; curses: number; baseHandLimit: number };
  cardExamples: PublicCardExample[];
  publishedAt: number;
};

export type ClaimPublicListing = {
  packId: string;
  version: number;
  format: "claim-the-city";
  schemaVersion?: "claim-city-rulebook-v1" | "claim-city-rulebook-v2";
  zoneFree?: boolean;
  inviteLobby?: true;
  ownershipPolicy?: ClaimTeamRulebookPack["session"]["ownershipPolicy"];
  startPolicy?: ClaimTeamRulebookPack["session"]["startPolicy"];
  isOfficial: boolean;
  status: "published";
  archived?: true;
  community?: CommunityBrand;
  title: string;
  byline: string;
  summary: string;
  cityLabel: string;
  difficulty: ClaimRulebookPack["meta"]["difficulty"];
  priceIdr: number;
  minPlayers: number;
  maxPlayers: number;
  minTeams?: number;
  maxTeams?: number;
  minTeamSize?: number;
  maxTeamSize?: number;
  teamMode: string;
  allowedTransitModes?: ClaimRulebookPack["geography"]["allowedTransitModes"];
  durationMinutes: number;
  durationMs: number;
  checkInRadiusMeters: number;
  claimWeight: number;
  lockWeight: number;
  soloTargets: ClaimRulebookPack["session"]["soloTargets"] | null;
  startName: string;
  zones: { id: string; name: string; label: string; landmarkCount: number }[];
  landmarkCount: number;
  challengePrimitives: string[];
  tacticalDeckSummary: Pick<ClaimRulebookPack["tacticalDeck"], "enabled" | "maxHandSize" | "claimRewardDrawCount" | "drawTriggers"> & { totalCards: number };
  cardExamples: PublicCardExample[];
  publishedAt: number;
};

export type ClaimTeamPreviewListing = {
  packId: string;
  version: number;
  edition: string;
  stage: "private-candidate" | "synthetic-fixture";
  format: "claim-the-city";
  schemaVersion: "claim-city-rulebook-v2";
  isOfficial: true;
  zoneFree: true;
  teamMode: "teams";
  ownershipPolicy?: ClaimTeamRulebookPack["session"]["ownershipPolicy"];
  startPolicy?: ClaimTeamRulebookPack["session"]["startPolicy"];
  title: string;
  byline: string;
  cityLabel: string;
  difficulty: ClaimTeamRulebookPack["meta"]["difficulty"];
  priceIdr: number;
  durationMinutes: number;
  durationMs: number;
  minTeams: number;
  maxTeams: number;
  minTeamSize: number;
  maxTeamSize: number;
  minPlayers: number;
  maxPlayers: number;
  checkInRadiusMeters: number;
  allowedTransitModes: ClaimTeamRulebookPack["geography"]["allowedTransitModes"];
  startName: string;
  landmarkCount: number;
  challengePrimitives: string[];
  tacticalDeckSummary: { enabled: true; totalCards: number; maxHandSize: number };
  hasTabletopPreset: boolean;
  unverifiedLabel: string;
  studioHref: string;
  tabletopHref: string;
};

export type RulebookPublicListing = HideSeekPublicListing | ClaimPublicListing;

export type RoomStreamEvent =
  | { type: "rev"; stateRev: number; now: number }
  | ({ type: "presence" } & ClaimPresenceEvent);

function isClaimSoloSession(match: ClaimEngineMatch): boolean {
  return match.mode === undefined ? match.seats.length === 1 : match.mode === "solo";
}

function effectiveOpponentTracking(match: ClaimEngineMatch): {
  mode: ClaimOpponentTrackingMode;
  intervalMs: number;
} {
  if (isClaimSoloSession(match)) {
    return { mode: "off", intervalMs: PRESENCE_DEFAULT_INTERVAL_MS };
  }
  const configured = match.pack.session.opponentTracking;
  const mode: ClaimOpponentTrackingMode = configured?.mode ?? "periodic_gps";
  const intervalMs = Math.max(PRESENCE_MIN_PING_MS, configured?.intervalMs ?? PRESENCE_DEFAULT_INTERVAL_MS);
  return { mode, intervalMs };
}

function deriveNearestZoneId(match: ClaimEngineMatch, coord: GeoCoordinate): string | undefined {
  const landmarks = match.pack.geography.landmarks;
  if (landmarks.length === 0) return undefined;
  let best = landmarks[0];
  let bestDist = haversineMeters(coord, best);
  for (let i = 1; i < landmarks.length; i++) {
    const d = haversineMeters(coord, landmarks[i]);
    if (d < bestDist) {
      best = landmarks[i];
      bestDist = d;
    }
  }
  return best.zoneId;
}

export type RulebookRoomPass = {
  passId: string;
  orderId: string | null;
  entitlementId?: string;
  roomCode: string;
  packId: string;
  version: number;
  format: RulebookFormat;
  maxPlayers: number;
  mode?: RulebookPlayMode;
  minPlayers?: number;
  paid: boolean;
  draftPlaytest?: boolean;
  fieldTestId?: string;
  fieldMetricsVersion?: 1;
  createdAt: number;
};

type FieldTestFailure = { ok: false; status: 400 | 403 | 404 | 409; error: string };
type FieldTestResult = { ok: true; test: CommunityFieldTest } | FieldTestFailure;

type RulebookOrder = PackOrderSummary & { mode?: RulebookPlayMode };

function catalogOrderId(buyerHash: string, packId: string, version: number, mode: RulebookPlayMode | undefined,
  requestId: string, merchant?: string) {
  if (merchant) return `KRP-${digest(JSON.stringify([merchant, buyerHash, packId, version, mode, requestId])).slice(0, 32)}`;
  return `KRB-${digest(JSON.stringify([buyerHash, packId, version, mode, requestId])).slice(0, 30)}`;
}

function supportsMode(pack: AnyRulebookPack, mode?: RulebookPlayMode): boolean {
  if (isClaimTeamRulebook(pack)) return false;
  if (!mode) return true;
  return mode === "solo"
    ? isClaimPack(pack) && pack.session.minPlayers === 1
    : pack.session.maxPlayers >= 2;
}

// Only supported editions may cross the Hide & Seek room creation boundary.
function supportsRoomAdmission<T extends { pack: AnyRulebookPack }>(
  edition: T,
): edition is T & { pack: HideSeekRulebookPack } {
  return edition.pack.meta.format === "hide-and-seek" && !isClaimTeamRulebook(edition.pack);
}

// Hide & Seek and redesigned Claim the City (claim-city-rulebook-v2) support paid checkout.
function supportsPaidCheckout<T extends { pack: AnyRulebookPack }>(
  edition: T,
): edition is T & { pack: HideSeekRulebookPack | ClaimTeamRulebookPack } {
  return supportsRoomAdmission(edition) || isClaimTeamRulebook(edition.pack);
}

function isClaimPack(pack: AnyRulebookPack): pack is ClaimRulebookPack | ClaimTeamRulebookPack {
  return pack.meta.format === "claim-the-city";
}

function validateAnyPack(pack: AnyRulebookPack, snapshot: GeoSnapshot, requireZonePolygons = false): AnyRulebookValidationResult {
  if (isClaimTeamRulebook(pack)) return validateClaimTeamRulebook(pack, snapshot);
  return isClaimPack(pack)
    ? validateClaimRulebook(pack, snapshot, { requireZonePolygons })
    : validateHideSeekRulebook(pack, snapshot);
}

export function toPublicSeekListing(record: StoredRulebookRecord): HideSeekPublicListing {
  const pack = record.pack as HideSeekRulebookPack;
  const { snapshot } = record;
  const families = Object.entries(pack.investigationBook.families)
    .filter(([, cfg]) => cfg?.enabled)
    .map(([family, cfg]) => ({
      family,
      itemCount: cfg!.items.length,
      drawCount: cfg!.drawCount,
      keepCount: cfg!.keepCount,
    }));
  let timeBonuses = 0;
  let powerups = 0;
  let curses = 0;
  const cardExamples = new Map<HideSeekCardCategory, PublicCardExample>();
  for (const card of pack.deck.cards) {
    if (card.category === "time_bonus") timeBonuses += card.copies;
    else if (card.category === "powerup") powerups += card.copies;
    else curses += card.copies;
    if (card.copies > 0 && !cardExamples.has(card.category)) {
      cardExamples.set(card.category, { title: card.title, description: card.description, kind: card.category });
    }
  }
  return {
    packId: record.packId,
    version: record.version,
    format: "hide-and-seek",
    isOfficial: record.isOfficial,
    status: "published",
    title: pack.meta.title,
    byline: pack.meta.byline,
    summary: pack.meta.summary,
    cityLabel: pack.meta.cityLabel,
    difficulty: pack.meta.difficulty,
    priceIdr: pack.meta.priceIdr,
    minPlayers: pack.session.minPlayers,
    maxPlayers: pack.session.maxPlayers,
    hidingZoneRadiusMeters: pack.geography.hidingZoneRadiusMeters,
    headStartMinutes: Math.round(pack.timers.headStartMs / 60_000),
    searchLimitMinutes: Math.round(pack.timers.searchLimitMs / 60_000),
    regroupMinutes: Math.round(pack.timers.regroupLimitMs / 60_000),
    headStartMs: pack.timers.headStartMs,
    searchLimitMs: pack.timers.searchLimitMs,
    objectiveResponseMs: pack.timers.objectiveResponseMs,
    photoResponseMs: pack.timers.photoResponseMs,
    drawDecisionMs: pack.timers.drawDecisionMs,
    regroupPolicy: pack.session.regroupPolicy,
    repeatCostMode: pack.investigationBook.repeatCostMode,
    stationCount: snapshot.stations.filter((s) => s.eligibleHidingAnchor).length,
    startName: snapshot.startPoint.name,
    questionFamilies: families,
    deckSummary: {
      totalCards: timeBonuses + powerups + curses,
      timeBonuses,
      powerups,
      curses,
      baseHandLimit: pack.deck.baseHandLimit,
    },
    cardExamples: [...cardExamples.values()],
    publishedAt: record.publishedAt ?? record.updatedAt,
  };
}

export function toPublicClaimListing(record: StoredRulebookRecord): ClaimPublicListing {
  const { snapshot } = record;
  if (isClaimTeamRulebook(record.pack)) {
    const pack = record.pack;
    const primitives = new Set<string>();
    for (const landmark of pack.geography.landmarks) {
      for (const step of landmark.challenge?.steps ?? []) primitives.add(step.primitive);
    }
    return {
      packId: record.packId,
      version: record.version,
      format: "claim-the-city",
      schemaVersion: "claim-city-rulebook-v2",
      zoneFree: true,
      ...(pack.session.ownershipPolicy && { ownershipPolicy: pack.session.ownershipPolicy }),
      ...(pack.session.startPolicy && { startPolicy: pack.session.startPolicy }),
      isOfficial: record.isOfficial,
      status: "published",
      title: pack.meta.title,
      byline: pack.meta.byline,
      summary: pack.meta.summary ?? "",
      cityLabel: pack.meta.cityLabel,
      difficulty: pack.meta.difficulty,
      priceIdr: pack.meta.priceIdr,
      minPlayers: pack.session.minTeams * pack.session.minTeamSize,
      maxPlayers: pack.session.maxTeams * pack.session.maxTeamSize,
      minTeams: pack.session.minTeams,
      maxTeams: pack.session.maxTeams,
      minTeamSize: pack.session.minTeamSize,
      maxTeamSize: pack.session.maxTeamSize,
      teamMode: "teams",
      allowedTransitModes: [...pack.geography.allowedTransitModes],
      durationMinutes: Math.round(pack.session.durationMs / 60_000),
      durationMs: pack.session.durationMs,
      checkInRadiusMeters: pack.geography.checkInRadiusMeters,
      claimWeight: 0,
      lockWeight: 0,
      soloTargets: null,
      startName: snapshot.startPoint.name,
      zones: [],
      landmarkCount: pack.geography.landmarks.length,
      challengePrimitives: [...primitives].sort(),
      tacticalDeckSummary: {
        enabled: true,
        totalCards: claimTeamTacticalDeckSize(pack.session.tacticalDeckPreset),
        maxHandSize: CLAIM_TEAM_HAND_CAP,
        drawTriggers: { onLock: false, onSteal: false, onBoldChallenge: false },
      },
      cardExamples: [],
      publishedAt: record.publishedAt ?? record.updatedAt,
    };
  }
  const pack = record.pack as ClaimRulebookPack;
  const primitives = new Set<string>();
  for (const list of Object.values(pack.challenges.landmarkChallenges)) {
    for (const item of list) primitives.add(item.payload.primitive);
  }
  for (const item of pack.challenges.challengeHandPool ?? []) {
    primitives.add(item.payload.primitive);
  }
  const zones = pack.geography.zones.map((z) => ({
    id: z.id,
    name: z.name,
    label: z.label,
    landmarkCount: pack.geography.landmarks.filter((lm) => lm.zoneId === z.id).length,
  }));
  const totalCards = pack.tacticalDeck.cards.reduce((sum, c) => sum + c.copies, 0);
  const examples = pack.tacticalDeck.enabled
    ? pack.tacticalDeck.cards.filter(card => card.copies > 0).slice(0, pack.tacticalDeck.claimRewardDrawCount ?? 1)
    : [];
  return {
    packId: record.packId,
    version: record.version,
    format: "claim-the-city",
    schemaVersion: "claim-city-rulebook-v1",
    isOfficial: record.isOfficial,
    status: "published",
    title: pack.meta.title,
    byline: pack.meta.byline,
    summary: pack.meta.summary,
    cityLabel: pack.meta.cityLabel,
    difficulty: pack.meta.difficulty,
    priceIdr: pack.meta.priceIdr,
    minPlayers: pack.session.minPlayers,
    maxPlayers: pack.session.maxPlayers,
    teamMode: pack.session.teamMode,
    allowedTransitModes: [...pack.geography.allowedTransitModes],
    durationMinutes: Math.round(pack.session.durationMs / 60_000),
    durationMs: pack.session.durationMs,
    checkInRadiusMeters: pack.geography.checkInRadiusMeters,
    claimWeight: pack.claiming.claimWeight,
    lockWeight: pack.claiming.lockWeight,
    soloTargets: pack.session.soloTargets ?? null,
    startName: snapshot.startPoint.name,
    zones,
    landmarkCount: pack.geography.landmarks.length,
    challengePrimitives: [...primitives].sort(),
    tacticalDeckSummary: {
      enabled: pack.tacticalDeck.enabled,
      totalCards,
      maxHandSize: pack.tacticalDeck.maxHandSize,
      claimRewardDrawCount: pack.tacticalDeck.claimRewardDrawCount,
      drawTriggers: pack.tacticalDeck.drawTriggers,
    },
    cardExamples: examples.map(({ title, description }) => ({ title, description, kind: "tactical" })),
    publishedAt: record.publishedAt ?? record.updatedAt,
  };
}

export function rulebookStore(
  databasePath: string,
  options: {
    midtrans?: MidtransAdapter;
    productionPayments?: ProductionOrderPolicy;
    officialPacksDir?: string;
    publishBundledClaimEditions?: boolean;
    allowSimulatedLocation?: boolean;
    now?: () => number;
    hasAccount?: (id: string) => boolean;
    isOfficialManager?: (credential: string) => boolean;
    onClaimRoomRecovered?: () => void;
    onClaimTickFailure?: (error: unknown) => void;
    onClaimStorageError?: (error: unknown) => void;
    onPaymentReconciliationFailure?: () => void;
  } = {},
) {
  if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath, { timeout: 5000 });
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA secure_delete = ON;
    PRAGMA foreign_keys = ON;
  `);
  const recaps = rulebookRecapStore(db);
  const studioAiBudget = createStudioAiBudget(db);
  const midtrans = options.midtrans ?? createMidtransAdapterFromEnv();
  const production = midtrans.mode === "midtrans-production";
  const productionPolicy = options.productionPayments;
  if (production !== Boolean(productionPolicy)) {
    db.close();
    throw new Error("Invalid production payment configuration");
  }
  const merchant = productionPolicy?.merchantReference;
  const productionSellerHash = productionPolicy && digest(`user:${productionPolicy.sellerAccountId}`);
  const merchantScope = merchant ? digest(merchant) : undefined;

  db.exec(`
    CREATE TABLE IF NOT EXISTS rulebook_versions (
      pack_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      format TEXT NOT NULL,
      is_official INTEGER NOT NULL,
      status TEXT NOT NULL,
      owner_hash TEXT NOT NULL,
      payload TEXT NOT NULL,
      PRIMARY KEY (pack_id, version)
    );
    CREATE TABLE IF NOT EXISTS rulebook_review_audit (
      audit_id TEXT PRIMARY KEY NOT NULL,
      pack_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      action TEXT NOT NULL,
      admin_user_id TEXT NOT NULL,
      admin_email TEXT NOT NULL,
      admin_display_name TEXT NOT NULL,
      note TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rulebook_review_audit_version
      ON rulebook_review_audit (pack_id, version, created_at);
    CREATE TABLE IF NOT EXISTS rulebook_orders (
      order_id TEXT PRIMARY KEY,
      buyer_hash TEXT NOT NULL,
      pack_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rulebook_production_orders (
      order_id TEXT PRIMARY KEY REFERENCES rulebook_orders(order_id),
      merchant_scope TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rulebook_payment_exceptions (
      order_id TEXT NOT NULL REFERENCES rulebook_production_orders(order_id),
      reason TEXT NOT NULL,
      provider_status TEXT NOT NULL,
      observed_at INTEGER NOT NULL,
      PRIMARY KEY (order_id, reason, provider_status)
    );
    CREATE TABLE IF NOT EXISTS rulebook_earnings (
      earnings_entry_id TEXT PRIMARY KEY,
      order_id TEXT UNIQUE NOT NULL,
      pack_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rulebook_passes (
      pass_id TEXT PRIMARY KEY,
      order_id TEXT UNIQUE,
      room_code TEXT UNIQUE NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rulebook_entitlements (
      entitlement_id TEXT PRIMARY KEY,
      pack_id TEXT NOT NULL,
      order_id TEXT UNIQUE NOT NULL,
      owner_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (owner_hash, pack_id)
    );
    CREATE INDEX IF NOT EXISTS idx_rulebook_entitlements_owner_pack
      ON rulebook_entitlements (owner_hash, pack_id);
    CREATE TABLE IF NOT EXISTS rulebook_live_rooms (
      room_code TEXT PRIMARY KEY,
      format TEXT NOT NULL,
      state_rev INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      touch_seq INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rulebook_room_photos (
      room_code TEXT NOT NULL REFERENCES rulebook_live_rooms(room_code) ON DELETE CASCADE,
      photo_id TEXT NOT NULL,
      bytes BLOB NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (room_code, photo_id)
    );
    CREATE TABLE IF NOT EXISTS rulebook_catalog_rooms (
      request_key TEXT PRIMARY KEY,
      room_code TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rulebook_pending_orders (
      order_id TEXT PRIMARY KEY,
      buyer_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
  `);

  const studioKnowledge = createStudioRagStore(db);
  const kelanaAi = createKelanaAiStore(db);
  const communities = createCommunityStore(db, transact, (slug, userId) => {
    const credentialHash = digest(`user:${userId}`);
    closeDraftPlaytests(({ pass, match }) =>
      match.seats.some(seat => seat.isHost && seat.credentialHash === credentialHash) &&
      getRecord(pass.packId, pass.version)?.communitySlug === slug);
    const now = (options.now ?? Date.now)();
    for (const session of liveRooms.values()) {
      const testId = session.pass.fieldTestId;
      if (testId && session.match.seats.some(seat => seat.isHost && seat.credentialHash === credentialHash) &&
          fieldTests.get(testId)?.communitySlug === slug) stopFieldRoom(session, now);
    }
  });
  const communityPayoutsStore = createCommunityPayoutStore(db);
  const fieldTests = createCommunityFieldStore(db);
  let fieldFeedback: ReturnType<typeof createFieldFeedbackStore> | undefined;
  try {
    fieldFeedback = createFieldFeedbackStore(db);
    fieldFeedback.prune((options.now ?? Date.now)(), fieldTests.hasLobby);
  } catch {
    fieldFeedback = undefined;
    // Feedback storage is optional for gameplay.
  }
  const feedbackProjection = new WeakMap<LiveSession, { startedAt: number; ended: number | null; leaves: number }>();
  let fieldMetrics: ReturnType<typeof createFieldMetricsStore> | undefined;
  try {
    fieldMetrics = createFieldMetricsStore(db);
    fieldMetrics.prune((options.now ?? Date.now)());
  } catch {
    fieldMetrics = undefined;
    // The session store remains available if analytics storage is unavailable.
  }
  const metricEvents = fieldMetrics && createFieldMetricsRecorder(fieldMetrics, onCommit,
    (testId, participantId) => fieldFeedback?.canonicalParticipant(testId, participantId) ?? participantId);
  const fieldErrorTimes = new WeakMap<LiveSession, Map<string, number>>();
  const fieldDataCleanup = setInterval(() => {
    try {
      fieldMetrics?.prune((options.now ?? Date.now)());
    } catch {
      // The summary still applies its exact retention cutoff.
    }
    try {
      fieldFeedback?.prune((options.now ?? Date.now)(), fieldTests.hasLobby);
    } catch {
      // Retry pruning on the next interval.
    }
  }, 60_000).unref();

  const isOfficialManager = options.isOfficialManager ?? (() => false);

  function communityRole(credential: string, slug: string): CommunityRole | undefined {
    if (credential.startsWith("user:")) return communities.role(slug, credential.slice(5));
  }

  function canAuthor(record: StoredRulebookRecord, credential: string, ownerOnly = false): boolean {
    if (record.isOfficial) return isOfficialManager(credential);
    if (!record.communitySlug) return record.ownerHash === digest(credential);
    const role = communityRole(credential, record.communitySlug);
    return role === "owner" || (!ownerOnly && role === "editor");
  }

  function ownedStudioDraft(credential: string, packId: string, version: number) {
    const record = getRecord(packId, version);
    if (!record || !canAuthor(record, credential)) return undefined;
    return { ownerHash: record.ownerHash, packId, version, format: record.format };
  }

  const officialSeekLoaded = loadOfficialSeekPacks(options.officialPacksDir);
  const upsertVersionStmt = db.prepare(`
    INSERT INTO rulebook_versions (pack_id, version, format, is_official, status, owner_hash, payload)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(pack_id, version) DO UPDATE SET
      format = excluded.format,
      is_official = excluded.is_official,
      status = excluded.status,
      owner_hash = excluded.owner_hash,
      payload = excluded.payload
  `);
  const getVersionStmt = db.prepare("SELECT payload FROM rulebook_versions WHERE pack_id = ? AND version = ?");
  const listVersionsStmt = db.prepare("SELECT payload FROM rulebook_versions ORDER BY is_official DESC, pack_id ASC, version DESC");
  const listVersionsByOwnerStmt = db.prepare("SELECT payload FROM rulebook_versions WHERE owner_hash = ? AND is_official = 0");
  const latestVersionStmt = db.prepare("SELECT payload FROM rulebook_versions WHERE pack_id = ? ORDER BY version DESC LIMIT 1");
  const deleteVersionStmt = db.prepare("DELETE FROM rulebook_versions WHERE pack_id = ? AND version = ?");
  const insertAuditStmt = db.prepare(`
    INSERT INTO rulebook_review_audit
      (audit_id, pack_id, version, action, admin_user_id, admin_email, admin_display_name, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const lastReviewedVersionStmt = db.prepare(
    "SELECT MAX(version) AS version FROM rulebook_review_audit WHERE pack_id = ?",
  );
  const listReviewVersionsStmt = db.prepare(`
    SELECT v.payload, (
      SELECT json_group_array(json_object(
        'auditId', audit_id, 'packId', pack_id, 'version', version, 'action', action,
        'adminUserId', admin_user_id, 'adminEmail', admin_email, 'adminDisplayName', admin_display_name,
        'note', note, 'createdAt', created_at
      ) ORDER BY created_at, rowid)
      FROM rulebook_review_audit
      WHERE pack_id = v.pack_id AND version = v.version
    ) AS audit_log
    FROM rulebook_versions v
    WHERE v.is_official = 0 AND v.status IN ('submitted', 'published', 'paused')
      AND ($status IS NULL OR v.status = $status) AND ($format IS NULL OR v.format = $format)
    ORDER BY json_extract(v.payload, '$.updatedAt') DESC, v.pack_id, v.version DESC
  `);
  const upsertOrderStmt = db.prepare(`
    INSERT INTO rulebook_orders (order_id, buyer_hash, pack_id, version, payload)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(order_id) DO UPDATE SET
      buyer_hash = excluded.buyer_hash,
      pack_id = excluded.pack_id,
      version = excluded.version,
      payload = excluded.payload
  `);
  const getOrderStmt = db.prepare("SELECT payload, buyer_hash FROM rulebook_orders WHERE order_id = ?");
  const listOrdersStmt = db.prepare("SELECT payload FROM rulebook_orders ORDER BY order_id DESC");
  const migrateOrdersStmt = db.prepare("UPDATE rulebook_orders SET buyer_hash = ? WHERE buyer_hash = ?");
  const migratePendingOrdersStmt = db.prepare("UPDATE rulebook_pending_orders SET buyer_hash = ? WHERE buyer_hash = ?");
  const getEarningByOrderStmt = db.prepare("SELECT payload FROM rulebook_earnings WHERE order_id = ?");
  const insertEarningStmt = db.prepare("INSERT OR IGNORE INTO rulebook_earnings (earnings_entry_id, order_id, pack_id, version, payload) VALUES (?, ?, ?, ?, ?)");
  const listEarningsStmt = db.prepare("SELECT payload FROM rulebook_earnings ORDER BY earnings_entry_id DESC");
  const getPassByOrderStmt = db.prepare("SELECT payload FROM rulebook_passes WHERE order_id = ?");
  const getPassByCodeStmt = db.prepare("SELECT payload FROM rulebook_passes WHERE room_code = ?");
  const insertPassStmt = db.prepare("INSERT OR IGNORE INTO rulebook_passes (pass_id, order_id, room_code, payload) VALUES (?, ?, ?, ?)");

  const insertEntitlementStmt = db.prepare(`
    INSERT INTO rulebook_entitlements (entitlement_id, pack_id, order_id, owner_hash, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const getEntitlementByOrderStmt = db.prepare(
    "SELECT entitlement_id, pack_id, order_id, owner_hash, created_at FROM rulebook_entitlements WHERE order_id = ?",
  );
  const getEntitlementByOwnerPackStmt = db.prepare(
    "SELECT entitlement_id, pack_id, order_id, owner_hash, created_at FROM rulebook_entitlements WHERE owner_hash = ? AND pack_id = ? ORDER BY created_at DESC LIMIT 1",
  );
  const listEntitlementsByOwnerStmt = db.prepare(
    "SELECT entitlement_id, pack_id, order_id, created_at FROM rulebook_entitlements WHERE owner_hash = ? ORDER BY created_at DESC",
  );
  const listAllEntitlementsStmt = db.prepare(
    "SELECT pack_id, owner_hash FROM rulebook_entitlements",
  );
  const listAllRecapsStmt = db.prepare(
    "SELECT completed_at, payload FROM rulebook_recaps",
  );
  const transferEntitlementOwnerStmt = db.prepare(
    "UPDATE rulebook_entitlements SET owner_hash = ? WHERE entitlement_id = ?",
  );
  const deleteEntitlementByIdStmt = db.prepare(
    "DELETE FROM rulebook_entitlements WHERE entitlement_id = ?",
  );

  const getLiveRoomStmt = db.prepare("SELECT 1 FROM rulebook_live_rooms WHERE room_code = ?");
  const deleteLiveRoomStmt = db.prepare("DELETE FROM rulebook_live_rooms WHERE room_code = ?");
  const upsertLiveRoomStmt = db.prepare(`
    INSERT INTO rulebook_live_rooms (room_code, format, state_rev, updated_at, touch_seq, payload)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(room_code) DO UPDATE SET
      format = excluded.format,
      state_rev = excluded.state_rev,
      updated_at = excluded.updated_at,
      touch_seq = excluded.touch_seq,
      payload = excluded.payload
  `);
  const listLiveRoomsStmt = db.prepare(
    "SELECT room_code, state_rev, touch_seq, payload FROM rulebook_live_rooms WHERE format = 'hide-and-seek' ORDER BY touch_seq ASC, updated_at ASC",
  );
  const listRoomPhotosStmt = db.prepare(`
    SELECT photos.room_code, photos.photo_id, photos.bytes FROM rulebook_room_photos photos
    JOIN rulebook_live_rooms rooms ON rooms.room_code = photos.room_code
    WHERE rooms.format = 'hide-and-seek'
  `);
  const upsertRoomPhotoStmt = db.prepare(`
    INSERT INTO rulebook_room_photos (room_code, photo_id, bytes, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(room_code, photo_id) DO UPDATE SET
      bytes = excluded.bytes,
      created_at = excluded.created_at
  `);
  const deleteRoomPhotoStmt = db.prepare("DELETE FROM rulebook_room_photos WHERE room_code = ? AND photo_id = ?");
  const deleteAllRoomPhotosStmt = db.prepare("DELETE FROM rulebook_room_photos WHERE room_code = ?");
  const upsertCatalogRoomStmt = db.prepare(`
    INSERT INTO rulebook_catalog_rooms (request_key, room_code, created_at)
    VALUES (?, ?, ?)
    ON CONFLICT(request_key) DO UPDATE SET
      room_code = excluded.room_code,
      created_at = excluded.created_at
  `);
  const listCatalogRoomsStmt = db.prepare("SELECT request_key, room_code FROM rulebook_catalog_rooms");
  const upsertPendingOrderStmt = db.prepare(`
    INSERT INTO rulebook_pending_orders (order_id, buyer_hash, expires_at, payload)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(order_id) DO UPDATE SET
      buyer_hash = excluded.buyer_hash,
      expires_at = excluded.expires_at,
      payload = excluded.payload
  `);
  const deletePendingOrderStmt = db.prepare("DELETE FROM rulebook_pending_orders WHERE order_id = ?");
  const deleteExpiredPendingOrdersStmt = db.prepare("DELETE FROM rulebook_pending_orders WHERE expires_at <= ?");
  const listPendingOrdersStmt = db.prepare("SELECT order_id, buyer_hash, expires_at, payload FROM rulebook_pending_orders WHERE expires_at > ?");

  let txDepth = 0;
  let commitCallbacks: (() => void)[] = [];

  function onCommit(callback: () => void) {
    if (txDepth > 0) commitCallbacks.push(callback);
    else callback();
  }

  function transact<T>(fn: () => T): T {
    if (txDepth > 0) return fn();
    db.exec("BEGIN IMMEDIATE");
    txDepth++;
    commitCallbacks = [];
    let result: T;
    let callbacks: (() => void)[];
    try {
      result = fn();
      db.exec("COMMIT");
      callbacks = commitCallbacks;
      commitCallbacks = [];
    } catch (error) {
      commitCallbacks = [];
      db.exec("ROLLBACK");
      throw error;
    } finally {
      txDepth--;
    }
    for (const callback of callbacks) callback();
    return result;
  }

  const initNow = (options.now ?? Date.now)();
  const officialClaimBundles = loadVersionedOfficialClaimBundles(options.officialPacksDir).filter(
    (bundle) => !OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(bundle.pack.meta.packId),
  );
  const bundledClaimEditions = new Map<string, StoredRulebookRecord>();
  if (options.publishBundledClaimEditions) {
    for (const [edition, title] of [["jakarta-edition", "Jakarta Edition"], ["rediscover-blok-m", "Rediscover Blok M"]]) {
      const bundle = officialClaimBundles.find((item) => item.manifest.edition === edition && item.manifest.version === 1);
      if (!bundle) continue;
      const { pack, snapshot } = bundle;
      const { packId, version } = pack.meta;
      bundledClaimEditions.set(packId, {
        packId, version, format: "claim-the-city", isOfficial: true, status: "published", ownerHash: "official",
        pack: { ...pack, meta: { ...pack.meta, title } }, snapshot, updatedAt: initNow, publishedAt: initNow,
        reviewNote: null, pausedReason: null,
      });
    }
  }
  function officialClaimBundleRecord(bundle: LoadedOfficialClaimBundle): StoredRulebookRecord {
    const { pack, snapshot, manifest, contentHash } = bundle;
    const bundled = bundledClaimEditions.get(pack.meta.packId);
    if (bundled && bundled.version === pack.meta.version) return bundled;
    return {
      packId: pack.meta.packId,
      version: pack.meta.version,
      format: "claim-the-city",
      isOfficial: true,
      status: "draft",
      ownerHash: "official",
      pack: structuredClone(pack),
      snapshot: structuredClone(snapshot),
      updatedAt: initNow,
      publishedAt: null,
      reviewNote: `official-bundle:${manifest.stage}:${contentHash}`,
      pausedReason: null,
    };
  }
  function publicClaimEdition({ packId, version }: { packId: string; version: number }, callerCredential?: string) {
    const record = getRecord(packId, version);
    const invitePolicy = packId === "official-jakarta-edition" ? "flexible" as const
      : packId === "official-rediscover-blok-m" ? "edition-capacity" as const : undefined;
    if (record?.isOfficial && record.status === "published" && record.pack.meta.priceIdr === 0 &&
        isClaimTeamRulebook(record.pack) && record.reviewNote?.startsWith("official-release:")) {
      return { pack: record.pack, snapshot: record.snapshot, invitePolicy };
    }
    if (record && !record.isOfficial && isClaimTeamRulebook(record.pack)) {
      if (record.status === "published") {
        return { pack: record.pack, snapshot: record.snapshot, invitePolicy: "edition-capacity" as const };
      }
      if (record.status === "archived" && record.pack.meta.priceIdr > 0 && callerCredential &&
          getEntitlementByOwnerPackStmt.get(digest(callerCredential), packId)) {
        return { pack: record.pack, snapshot: record.snapshot, invitePolicy: "edition-capacity" as const };
      }
    }
    const bundled = bundledClaimEditions.get(packId);
    if (record?.status !== "paused" && bundled?.version === version && isClaimTeamRulebook(bundled.pack)) {
      return { pack: bundled.pack, snapshot: bundled.snapshot, invitePolicy, bundledOnly: true as const };
    }
  }

  const claimTeamRooms = createClaimTeamRoomStore({
    db, transact, onCommit, now: options.now ?? Date.now, hasAccount: options.hasAccount ?? (() => false),
    onRecovered: options.onClaimRoomRecovered,
    onTickFailure: options.onClaimTickFailure,
    onStorageError: options.onClaimStorageError,
    allowBundledRooms: options.publishBundledClaimEditions,
    publicEdition: publicClaimEdition,
    accessDraft({ packId, version }, credential) {
      const record = getRecord(packId, version);
      if (record) {
        if (!isClaimTeamRulebook(record.pack)) return;
        if (record.isOfficial) {
          const isOfficialPreviewOwner = record.status === "draft" &&
            record.ownerHash !== "official" && record.ownerHash === digest(credential);
          return {
            pack: record.pack,
            snapshot: record.snapshot,
            organizer: isOfficialManager(credential) || isOfficialPreviewOwner,
          };
        }
        if (record.status !== "draft" && record.status !== "changes-requested") return;
        return {
          pack: record.pack,
          snapshot: record.snapshot,
          organizer: canAuthor(record, credential, true),
        };
      }
      const bundle = officialClaimBundles.find(
        (item) => item.pack.meta.packId === packId && item.pack.meta.version === version,
      );
      if (!bundle) return;
      return {
        pack: bundle.pack,
        snapshot: bundle.snapshot,
        organizer: isOfficialManager(credential),
      };
    },
  });
  const seedOfficial = (pack: AnyRulebookPack, snapshot: GeoSnapshot) => {
    const existing = getVersionStmt.get(pack.meta.packId, pack.meta.version) as { payload: string } | undefined;
    if (!existing) {
      const rec: StoredRulebookRecord = {
        packId: pack.meta.packId,
        version: pack.meta.version,
        format: pack.meta.format,
        isOfficial: true,
        status: "published",
        ownerHash: "official",
        pack,
        snapshot,
        updatedAt: initNow,
        publishedAt: initNow,
        reviewNote: null,
        pausedReason: null,
      };
      upsertVersionStmt.run(rec.packId, rec.version, rec.format, 1, rec.status, rec.ownerHash, JSON.stringify(rec));
    }
  };
  transact(() => {
    for (const { pack, snapshot } of officialSeekLoaded) seedOfficial(pack, snapshot);
  });

  function getRecord(packId: string, version: number): StoredRulebookRecord | undefined {
    const row = getVersionStmt.get(packId, version) as { payload: string } | undefined;
    if (!row) return undefined;
    const parsed = JSON.parse(row.payload) as StoredRulebookRecord;
    return parsed.revision === undefined ? { ...parsed, revision: 1 } : parsed;
  }

  function getPassByRoomCode(roomCode: string): RulebookRoomPass | undefined {
    const row = getPassByCodeStmt.get(roomCode) as { payload: string } | undefined;
    return row ? (JSON.parse(row.payload) as RulebookRoomPass) : undefined;
  }

  const liveRooms = new Map<string, LiveSession>();
  const roomSubscribers = new Map<string, Set<{ credentialHash: string; onEvent: (event: RoomStreamEvent) => void; onClose?: () => void }>>();
  const presenceMetaByRoom = new Map<string, Map<string, { lastPingAt: number; lastBroadcastAt: number }>>();
  const catalogRooms = new Map<string, string>();
  const pendingOrders = new Map<string, ReturnType<typeof createOrder>>();
  const pendingOrderRecords = new Map<string, { buyerHash: string; order: RulebookOrder }>();
  let touchSeq = 0;

  function emitRoomEvent(roomCode: string, event: RoomStreamEvent) {
    const subs = roomSubscribers.get(roomCode);
    if (!subs || subs.size === 0) return;
    const session = liveRooms.get(roomCode);
    for (const sub of [...subs]) {
      try {
        if (session?.pass.fieldTestId && !authorizedRoomSeat(session, sub.credentialHash)) {
          subs.delete(sub);
          sub.onClose?.();
        } else {
          sub.onEvent(event);
        }
      } catch {
        // Broken client streams must never disrupt committed room mutations.
      }
    }
    if (subs.size === 0) roomSubscribers.delete(roomCode);
  }

  function wipeClaimPresence(session: LiveClaimSession, now: number) {
    const roomCode = session.pass.roomCode;
    const hadPositions = session.seatPositions.size > 0;
    session.seatPositions.clear();
    onCommit(() => {
      presenceMetaByRoom.delete(roomCode);
      if (hadPositions) emitRoomEvent(roomCode, { type: "presence", positions: [], now });
    });
  }

  // Leave historical Claim records in place without reopening their runtime sessions.
  // Rehydrate supported rooms, photos, catalog idempotency mappings and pending orders.
  const photosByRoom = new Map<string, Map<string, Buffer>>();
  for (const row of listRoomPhotosStmt.all() as { room_code: string; photo_id: string; bytes: Uint8Array }[]) {
    let bucket = photosByRoom.get(row.room_code);
    if (!bucket) {
      bucket = new Map();
      photosByRoom.set(row.room_code, bucket);
    }
    bucket.set(row.photo_id, Buffer.from(row.bytes));
  }
  for (const row of listLiveRoomsStmt.all() as { room_code: string; state_rev: number; touch_seq: number; payload: string }[]) {
    if (row.touch_seq > touchSeq) touchSeq = row.touch_seq;
    const parsed = JSON.parse(row.payload) as SerializedLiveSession;
    if (parsed.format !== "hide-and-seek" || parsed.pass.format !== "hide-and-seek") continue;
    const rec = parsed.pass.fieldTestId ? fieldTests.frozenRules(parsed.pass.fieldTestId) :
      getRecord(parsed.pass.packId, parsed.pass.version);
    if (!rec || !supportsRoomAdmission(rec)) continue;
    const roomPhotos = photosByRoom.get(row.room_code) ?? new Map<string, Buffer>();
    const session = deserializeLiveSession(parsed, rec.pack, rec.snapshot, roomPhotos);
    session.stateRev = Math.max(session.stateRev, row.state_rev);
    liveRooms.set(row.room_code, session);
    observeFieldFeedback(session, initNow);
  }
  for (const row of listCatalogRoomsStmt.all() as { request_key: string; room_code: string }[]) {
    if (liveRooms.has(row.room_code)) catalogRooms.set(row.request_key, row.room_code);
  }
  deleteExpiredPendingOrdersStmt.run(initNow);
  for (const row of listPendingOrdersStmt.all(initNow) as { order_id: string; buyer_hash: string; expires_at: number; payload: string }[]) {
    const order = JSON.parse(row.payload) as RulebookOrder;
    pendingOrderRecords.set(row.order_id, { buyerHash: row.buyer_hash, order });
    if (isRecordedAdapter(midtrans)) {
      midtrans.setOrderState(order.orderId, {
        grossAmountIdr: order.grossAmountIdr,
        currency: order.currency,
        transactionStatus: "pending",
        statusCode: "201",
        paymentType: "qris",
      });
    }
  }

  function observeFieldFeedback(session: LiveSession, now: number) {
    const testId = session.pass.fieldTestId;
    const { startedAt, outcome } = session.match;
    if (!fieldFeedback || !testId || startedAt === null || session.qa) return;
    const ended = outcome?.at ?? null;
    const claimSeats = session.format === "claim-the-city" ? session.match.seats : undefined;
    const leaves = claimSeats?.filter(seat => seat.leftAt != null).length ?? 0;
    const previous = feedbackProjection.get(session);
    if (previous?.startedAt === startedAt && previous.ended === ended && previous.leaves === leaves) return;
    const seats = session.match.seats.map(({ seatId, credentialHash }, index) => ({
      seatId,
      participantId: fieldParticipantId(testId, credentialHash),
      surveyAt: claimSeats?.[index]?.leftAt ?? ended,
    }));
    try {
      fieldFeedback.recordParticipants(testId, session.pass.roomCode, startedAt, seats, now);
      onCommit(() => feedbackProjection.set(session, { startedAt, ended, leaves }));
    } catch {
      // The feedback savepoint isolates failures from the gameplay transaction.
    }
  }

  function persistLiveSession(session: LiveSession, now: number, bumpRev: boolean) {
    if (bumpRev) {
      session.stateRev += 1;
      const roomCode = session.pass.roomCode;
      const event: RoomStreamEvent = { type: "rev", stateRev: session.stateRev, now };
      onCommit(() => emitRoomEvent(roomCode, event));
    }
    if (session.pass.fieldTestId) {
      metricEvents?.lifecycle(session, now);
      observeFieldFeedback(session, now);
      const players = session.format === "claim-the-city" ? session.match.seats.filter(seat => seat.leftAt == null).length :
        session.match.seats.length;
      fieldTests.updateRoom(session.pass.roomCode, session.match.phase, players);
      if (session.match.phase !== "lobby") fieldTests.revokeInvite(session.pass.roomCode);
    }
    if (session.match.outcome) {
      if (session.format === "claim-the-city") wipeClaimPresence(session, now);
      deleteAllRoomPhotos(session);
      deleteLiveRoomStmt.run(session.pass.roomCode);
      return;
    }
    const seq = ++touchSeq;
    upsertLiveRoomStmt.run(
      session.pass.roomCode,
      session.format,
      session.stateRev,
      now,
      seq,
      JSON.stringify(serializeLiveSession(session)),
    );
  }

  function saveRoomPhoto(session: LiveSession, photoId: string, bytes: Buffer, now: number) {
    upsertRoomPhotoStmt.run(session.pass.roomCode, photoId, bytes, now);
    session.photos.set(photoId, bytes);
  }

  function deleteRoomPhoto(session: LiveSession, photoId: string): boolean {
    const existed = session.photos.delete(photoId);
    deleteRoomPhotoStmt.run(session.pass.roomCode, photoId);
    return existed;
  }

  function deleteAllRoomPhotos(session: LiveSession): boolean {
    const existed = session.photos.size > 0;
    session.photos.clear();
    deleteAllRoomPhotosStmt.run(session.pass.roomCode);
    return existed;
  }

  function saveRecord(rec: StoredRulebookRecord) {
    upsertVersionStmt.run(
      rec.packId,
      rec.version,
      rec.format,
      rec.isOfficial ? 1 : 0,
      rec.status,
      rec.ownerHash,
      JSON.stringify(rec),
    );
  }

  function allRecords(): StoredRulebookRecord[] {
    return (listVersionsStmt.all() as { payload: string }[]).map((row) => JSON.parse(row.payload) as StoredRulebookRecord);
  }

  function latestRecord(packId: string): StoredRulebookRecord | undefined {
    const row = latestVersionStmt.get(packId) as { payload: string } | undefined;
    return row ? JSON.parse(row.payload) as StoredRulebookRecord : undefined;
  }

  function listReviewVersions(status?: ReviewStatus, format?: RulebookFormat) {
    const rows = listReviewVersionsStmt.all({ status: status ?? null, format: format ?? null }) as
      { payload: string; audit_log: string }[];
    return rows.map(row => {
      const { ownerHash: _ownerHash, ...record } = JSON.parse(row.payload) as StoredRulebookRecord;
      return {
        ...record,
        validation: isClaimTeamRulebook(record.pack)
          ? validateClaimStudioReadiness(record.pack, record.snapshot)
          : validateAnyPack(record.pack, record.snapshot),
        auditLog: JSON.parse(row.audit_log) as RulebookReviewAuditEntry[],
      };
    });
  }

  function nextVersionFor(packId: string, latest?: StoredRulebookRecord) {
    const audited = lastReviewedVersionStmt.get(packId) as { version: number | null };
    return Math.max(latest?.version ?? 0, audited.version ?? 0) + 1;
  }

  function latestKnownRecord(packId: string): StoredRulebookRecord | undefined {
    const dbLatest = latestRecord(packId);
    const matchingBundles = officialClaimBundles
      .filter((bundle) => bundle.pack.meta.packId === packId)
      .sort((a, b) => b.pack.meta.version - a.pack.meta.version);
    const bundleLatest = matchingBundles[0] ? officialClaimBundleRecord(matchingBundles[0]) : undefined;
    if (!dbLatest) return bundleLatest;
    if (!bundleLatest) return dbLatest;
    return dbLatest.version >= bundleLatest.version ? dbLatest : bundleLatest;
  }

  function creatorStudio(creatorCredential: string) {
    const ownerHash = digest(creatorCredential);
    const officialManager = isOfficialManager(creatorCredential);
    const memberships = credentialCommunities(creatorCredential);
    const communitySlugs = new Set(memberships.map(community => community.slug));
    const stored = allRecords();
    const versions = stored.filter(record =>
      (!record.isOfficial &&
        (record.communitySlug ? communitySlugs.has(record.communitySlug) : record.ownerHash === ownerHash)) ||
      (record.isOfficial && !OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(record.packId) && (
        officialManager ||
        (record.status === "draft" && record.ownerHash !== "official" && record.ownerHash === ownerHash)
      )),
    );
    if (officialManager) {
      const seen = new Set(versions.map((record) => `${record.packId}@${record.version}`));
      for (const bundle of officialClaimBundles) {
        const key = `${bundle.pack.meta.packId}@${bundle.pack.meta.version}`;
        if (!seen.has(key)) {
          versions.push(officialClaimBundleRecord(bundle));
          seen.add(key);
        }
      }
    }
    const allEarnings = listEarnings();
    const owned = new Set(versions.filter(record => !record.isOfficial && !record.communitySlug).map(record => `${record.packId}@${record.version}`));
    const earnings = allEarnings.filter(entry => !entry.communitySlug && owned.has(`${entry.packId}@${entry.version}`));
    const ownedCommunitySlugs = memberships.filter(community => community.role === "owner").map(community => community.slug);
    const ownedCommunitySet = new Set(ownedCommunitySlugs);
    const communityEarnings = ownedCommunitySlugs.length
      ? allEarnings.filter(entry => {
          const slug = entry.communitySlug ?? getRecord(entry.packId, entry.version)?.communitySlug;
          return Boolean(slug && ownedCommunitySet.has(slug));
        })
      : [];
    const communityPayouts: CommunityPayoutRequest[] = [];
    const communityLedgers: CommunityLedgerSummary[] = [];
    for (const slug of ownedCommunitySlugs) {
      const slugEarnings = communityEarningsForSlug(slug, communityEarnings);
      const slugPayouts = communityPayoutsStore.listForCommunity(slug);
      communityPayouts.push(...slugPayouts);
      communityLedgers.push(communityPayoutsStore.summarize(slug, slugEarnings, slugPayouts));
    }
    communityPayouts.sort((a, b) => b.requestedAt - a.requestedAt || b.payoutId.localeCompare(a.payoutId));

    const creatorVersions = versions.filter(record => !record.isOfficial);
    const communityNames = new Map(memberships.map(c => [c.slug, c.name]));
    const latestByPack = new Map<string, StoredRulebookRecord>();
    for (const record of creatorVersions) {
      const prev = latestByPack.get(record.packId);
      if (!prev || record.version > prev.version) latestByPack.set(record.packId, record);
    }

    const combinedEarnings = [...earnings, ...communityEarnings];
    const creatorPackIds = new Set(latestByPack.keys());
    const buyersByPack = new Map<string, Set<string>>();
    const allBuyers = new Set<string>();
    for (const row of listAllEntitlementsStmt.all() as { pack_id: string; owner_hash: string }[]) {
      if (!creatorPackIds.has(row.pack_id)) continue;
      allBuyers.add(row.owner_hash);
      let set = buyersByPack.get(row.pack_id);
      if (!set) {
        set = new Set();
        buyersByPack.set(row.pack_id, set);
      }
      set.add(row.owner_hash);
    }

    const claimStats = claimTeamRooms.summarizePublicRoomStats();
    const playByPack = new Map<string, {
      roomsCreated: number;
      activeRooms: number;
      completedMatches: number;
      participants: number;
      lastActivityAt: number | null;
    }>();
    const ensurePlay = (packId: string) => {
      let bucket = playByPack.get(packId);
      if (!bucket) {
        bucket = { roomsCreated: 0, activeRooms: 0, completedMatches: 0, participants: 0, lastActivityAt: null };
        playByPack.set(packId, bucket);
      }
      return bucket;
    };
    for (const [packId, stats] of claimStats.entries()) {
      if (!creatorPackIds.has(packId)) continue;
      playByPack.set(packId, { ...stats });
    }
    const seenLiveRooms = new Set<string>();
    for (const session of liveRooms.values()) {
      const { pass } = session;
      if (pass.draftPlaytest || session.qa || (session.format === "hide-and-seek" && session.playtest) || !creatorPackIds.has(pass.packId)) continue;
      seenLiveRooms.add(pass.roomCode);
      const bucket = ensurePlay(pass.packId);
      bucket.roomsCreated += 1;
      const finished = session.format === "hide-and-seek"
        ? Boolean(session.match.outcome || session.match.phase === "finished")
        : Boolean(session.match.outcome || session.match.phase === "finished");
      if (finished) bucket.completedMatches += 1;
      else bucket.activeRooms += 1;
      const playerCount = session.format === "hide-and-seek"
        ? session.match.seats.length
        : session.match.seats.filter(seat => seat.leftAt == null).length;
      bucket.participants += playerCount;
      const activityAt = session.match.outcome?.at ?? pass.createdAt;
      if (bucket.lastActivityAt === null || activityAt > bucket.lastActivityAt) {
        bucket.lastActivityAt = activityAt;
      }
    }
    for (const row of listAllRecapsStmt.all() as { completed_at: number; payload: string }[]) {
      let parsed: { packId?: string; roomCode?: string; simulated?: boolean; players?: unknown[] };
      try {
        parsed = JSON.parse(row.payload) as typeof parsed;
      } catch {
        continue;
      }
      if (!parsed.packId || parsed.simulated || !creatorPackIds.has(parsed.packId)) continue;
      if (parsed.roomCode && seenLiveRooms.has(parsed.roomCode)) continue;
      const bucket = ensurePlay(parsed.packId);
      bucket.roomsCreated += 1;
      bucket.completedMatches += 1;
      bucket.participants += Array.isArray(parsed.players) ? parsed.players.length : 0;
      if (bucket.lastActivityAt === null || row.completed_at > bucket.lastActivityAt) {
        bucket.lastActivityAt = row.completed_at;
      }
    }

    const editions: StudioEditionMetrics[] = [...latestByPack.values()].map(record => {
      const packEarnings = combinedEarnings.filter(entry => entry.packId === record.packId);
      const play = playByPack.get(record.packId);
      const lastSaleAt = packEarnings.reduce<number | null>((max, entry) =>
        max === null || entry.settledAt > max ? entry.settledAt : max, null);
      const lastActivityAt = lastSaleAt !== null && play?.lastActivityAt !== null && play?.lastActivityAt !== undefined
        ? Math.max(lastSaleAt, play.lastActivityAt)
        : (lastSaleAt ?? play?.lastActivityAt ?? null);
      return {
        packId: record.packId,
        title: record.pack.meta.title,
        format: record.format,
        latestVersion: record.version,
        status: record.status,
        priceIdr: record.pack.meta.priceIdr,
        ...(record.communitySlug
          ? { communitySlug: record.communitySlug, communityName: communityNames.get(record.communitySlug) ?? record.communitySlug }
          : {}),
        salesCount: packEarnings.length,
        uniqueBuyers: buyersByPack.get(record.packId)?.size ?? 0,
        grossIdr: packEarnings.reduce((sum, entry) => sum + entry.grossAmountIdr, 0),
        creatorShareIdr: packEarnings.reduce((sum, entry) => sum + entry.creatorShareIdr, 0),
        roomsCreated: play?.roomsCreated ?? 0,
        activeRooms: play?.activeRooms ?? 0,
        completedMatches: play?.completedMatches ?? 0,
        participants: play?.participants ?? 0,
        lastActivityAt,
      };
    }).sort((a, b) =>
      (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0) ||
      (b.salesCount + b.completedMatches + b.activeRooms) - (a.salesCount + a.completedMatches + a.activeRooms) ||
      a.title.localeCompare(b.title),
    );

    const recentSales = [...combinedEarnings]
      .sort((a, b) => b.settledAt - a.settledAt || b.orderId.localeCompare(a.orderId))
      .slice(0, 12)
      .map(entry => ({
        orderId: entry.orderId,
        packId: entry.packId,
        version: entry.version,
        title: entry.title,
        ...(entry.communitySlug
          ? { communitySlug: entry.communitySlug, communityName: entry.communityName ?? communityNames.get(entry.communitySlug) ?? entry.communitySlug }
          : {}),
        grossAmountIdr: entry.grossAmountIdr,
        creatorShareIdr: entry.creatorShareIdr,
        settledAt: entry.settledAt,
      }));

    const dashboard: StudioCreatorDashboard = {
      summary: {
        totalEditions: editions.length,
        publishedEditions: editions.filter(item => item.status === "published").length,
        totalSales: combinedEarnings.length,
        uniqueBuyers: allBuyers.size,
        totalGrossIdr: combinedEarnings.reduce((sum, entry) => sum + entry.grossAmountIdr, 0),
        totalCreatorShareIdr: combinedEarnings.reduce((sum, entry) => sum + entry.creatorShareIdr, 0),
        availableCommunityBalanceIdr: communityLedgers.reduce((sum, ledger) => sum + ledger.availableBalanceIdr, 0),
        pendingPayoutIdr: communityLedgers.reduce((sum, ledger) => sum + ledger.pendingPayoutIdr, 0),
        paidOutIdr: communityLedgers.reduce((sum, ledger) => sum + ledger.paidOutIdr, 0),
        roomsCreated: editions.reduce((sum, item) => sum + item.roomsCreated, 0),
        activeRooms: editions.reduce((sum, item) => sum + item.activeRooms, 0),
        completedMatches: editions.reduce((sum, item) => sum + item.completedMatches, 0),
        totalParticipants: editions.reduce((sum, item) => sum + item.participants, 0),
      },
      editions,
      recentSales,
    };

    return { versions, earnings, communities: memberships, communityEarnings, communityPayouts, communityLedgers, dashboard };
  }

  function communityEarningsForSlug(slug: string, allEarnings = listEarnings()): PackEarningsEntry[] {
    return allEarnings.filter(entry => {
      const resolvedSlug = entry.communitySlug ?? getRecord(entry.packId, entry.version)?.communitySlug;
      return resolvedSlug === slug;
    });
  }

  function requestCommunityPayout(
    user: Pick<AuthUser, "userId" | "displayName">,
    input: {
      communitySlug: string;
      amountIdr: unknown;
      recipientLabel: unknown;
      payoutChannel: unknown;
      recipientNote: unknown;
    },
    now: number,
  ):
    | { ok: true; payout: CommunityPayoutRequest; ledger: CommunityLedgerSummary }
    | { ok: false; status: 400 | 403 | 404 | 409; error: string } {
    return transact(() => {
      if (communities.role(input.communitySlug, user.userId) !== "owner") {
        return { ok: false as const, status: 403, error: "community-owner-only" };
      }
      const communityName = communities.name(input.communitySlug);
      if (!communityName) return { ok: false as const, status: 404, error: "community-not-found" };
      const slugEarnings = communityEarningsForSlug(input.communitySlug);
      const currentLedger = communityPayoutsStore.summarize(input.communitySlug, slugEarnings);
      const created = communityPayoutsStore.createRequest(
        { ...input, communityName },
        currentLedger.availableBalanceIdr,
        user,
        now,
      );
      if (!created.ok) return created;
      const ledger = communityPayoutsStore.summarize(input.communitySlug, slugEarnings);
      return { ok: true as const, payout: created.payout, ledger };
    });
  }

  function cancelCommunityPayout(
    user: Pick<AuthUser, "userId" | "displayName">,
    communitySlug: string,
    payoutId: string,
    now: number,
  ):
    | { ok: true; payout: CommunityPayoutRequest; ledger: CommunityLedgerSummary }
    | { ok: false; status: 403 | 404 | 409; error: string } {
    return transact(() => {
      if (communities.role(communitySlug, user.userId) !== "owner") {
        return { ok: false as const, status: 403, error: "community-owner-only" };
      }
      const canceled = communityPayoutsStore.cancelRequest(communitySlug, payoutId, user, now);
      if (!canceled.ok) return canceled;
      const ledger = communityPayoutsStore.summarize(communitySlug, communityEarningsForSlug(communitySlug));
      return { ok: true as const, payout: canceled.payout, ledger };
    });
  }

  function resolveCommunityPayout(
    operator: Pick<AuthUser, "userId" | "displayName">,
    payoutId: string,
    decision: "paid" | "rejected",
    details: { transferReference?: unknown; resolutionNote?: unknown },
    now: number,
  ):
    | { ok: true; payout: CommunityPayoutRequest; ledger: CommunityLedgerSummary }
    | { ok: false; status: 400 | 404 | 409; error: string } {
    return transact(() => {
      const resolved = communityPayoutsStore.resolveRequest(payoutId, decision, operator, details, now);
      if (!resolved.ok) return resolved;
      const slug = resolved.payout.communitySlug;
      const ledger = communityPayoutsStore.summarize(slug, communityEarningsForSlug(slug));
      return { ok: true as const, payout: resolved.payout, ledger };
    });
  }

  function listOperatorPayouts(status?: CommunityPayoutStatus) {
    const payouts = communityPayoutsStore.listAll(status);
    const allPayouts = status ? communityPayoutsStore.listAll() : payouts;
    const allEarnings = listEarnings();
    const slugs = new Set<string>();
    for (const item of allPayouts) slugs.add(item.communitySlug);
    for (const entry of allEarnings) {
      const slug = entry.communitySlug ?? getRecord(entry.packId, entry.version)?.communitySlug;
      if (slug) slugs.add(slug);
    }
    const ledgers = [...slugs].sort().map(slug =>
      communityPayoutsStore.summarize(slug, communityEarningsForSlug(slug, allEarnings)),
    );
    return { payouts, ledgers };
  }

  function credentialCommunities(credential: string) {
    return credential.startsWith("user:") ? communities.list(credential.slice(5)) : [];
  }

  function listEarnings() {
    return (listEarningsStmt.all() as { payload: string }[]).map(row => JSON.parse(row.payload) as PackEarningsEntry);
  }

  function listPublicListings(
    format?: RulebookFormat,
    everyVersion = false,
    communitySlug?: string,
    ownedPackIds?: readonly string[],
  ): RulebookPublicListing[] {
    const officialSeekIds = new Set<string>();
    const brands = new Map<string, CommunityBrand | undefined>();
    const ownedSet = ownedPackIds?.length ? new Set(ownedPackIds) : undefined;
    const stored = allRecords();
    const published = stored.filter(r =>
      (r.status === "published" ||
        Boolean(ownedSet && !communitySlug && !r.isOfficial && r.status === "archived" && r.pack.meta.priceIdr > 0 && ownedSet.has(r.packId))) &&
      !OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(r.packId) &&
      (!format || r.format === format) && (!communitySlug || r.communitySlug === communitySlug));
    if (!communitySlug && (!format || format === "claim-the-city")) {
      for (const bundled of bundledClaimEditions.values()) {
        if (!stored.some(r => r.packId === bundled.packId && (r.status === "published" ||
            (r.version === bundled.version && r.status === "paused")))) published.push(bundled);
      }
    }
    if (everyVersion) published.sort((a, b) => (b.publishedAt ?? b.updatedAt) - (a.publishedAt ?? a.updatedAt)
      || a.packId.localeCompare(b.packId) || b.version - a.version);
    return published
      .filter((r) => {
        if (everyVersion || !r.isOfficial || r.format !== "hide-and-seek") return true;
        if (officialSeekIds.has(r.packId)) return false;
        officialSeekIds.add(r.packId);
        return true;
      })
      .map(r => {
        const listing = r.format === "claim-the-city" ? toPublicClaimListing(r) : toPublicSeekListing(r);
        if (r.status === "archived") listing.archived = true;
        if (listing.format === "claim-the-city" && (publicClaimEdition(r)?.invitePolicy || (r.status === "archived" && isClaimTeamRulebook(r.pack)))) {
          listing.inviteLobby = true;
        }
        if (!r.communitySlug) return listing;
        if (!brands.has(r.communitySlug)) brands.set(r.communitySlug, communities.publicBrand(r.communitySlug));
        const brand = brands.get(r.communitySlug);
        return brand ? { ...listing, community: brand } : listing;
      });
  }

  function listStudioTemplates(format?: RulebookFormat): StudioTemplateSummary[] {
    const out: StudioTemplateSummary[] = [];
    const seen = new Set<string>();
    if (!format || format === "claim-the-city") {
      for (const builtIn of listBuiltInClaimTemplates()) {
        seen.add(builtIn.packId);
        out.push(builtIn);
      }
    }
    const candidates: StoredRulebookRecord[] = allRecords().filter(r =>
      r.isOfficial && r.status === "published" && !OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(r.packId) &&
      (r.format === "hide-and-seek" || isClaimTeamRulebook(r.pack)) &&
      (!format || r.format === format),
    );
    if (!format || format === "claim-the-city") {
      for (const bundled of bundledClaimEditions.values()) {
        if (!OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(bundled.packId) && isClaimTeamRulebook(bundled.pack)) {
          candidates.push(bundled);
        }
      }
    }
    for (const record of candidates) {
      if (seen.has(record.packId)) continue;
      seen.add(record.packId);
      out.push({
        packId: record.packId,
        title: record.pack.meta.title,
        format: record.format,
        isOfficial: true,
        ...(record.pack.meta.summary ? { description: record.pack.meta.summary } : {}),
      });
    }
    return out;
  }

  function cloneOfficialTemplate(
    templatePackId: string,
    creatorCredential: string,
    overrides: {
      packId: string; title: string; byline: string; priceIdr: number; autoAllocatePackId?: boolean; communitySlug?: string; isOfficial?: boolean;
    },
    now: number,
  ): { ok: true; record: StoredRulebookRecord } | { ok: false; error: string } {
    if (OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(templatePackId)) {
      return { ok: false, error: "template-not-found" };
    }
    const builtIn = findBuiltInClaimTemplate(templatePackId);
    const storedTemplate = builtIn
      ? undefined
      : allRecords().find((r) =>
          r.packId === templatePackId && r.isOfficial && r.status === "published" &&
          (r.format === "hide-and-seek" || isClaimTeamRulebook(r.pack)) &&
          !OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(r.packId),
        ) ?? bundledClaimEditions.get(templatePackId);
    const template: { format: RulebookFormat; pack: AnyRulebookPack; snapshot: GeoSnapshot } | undefined = builtIn
      ? { format: "claim-the-city", pack: builtIn.pack, snapshot: builtIn.snapshot }
      : storedTemplate
        ? { format: storedTemplate.format, pack: storedTemplate.pack, snapshot: storedTemplate.snapshot }
        : undefined;
    if (!template) return { ok: false, error: "template-not-found" };
    if (!overrides.packId.trim() || !overrides.title.trim() || !overrides.byline.trim()) {
      return { ok: false, error: "invalid-metadata" };
    }
    if (!Number.isSafeInteger(overrides.priceIdr) || overrides.priceIdr < 0) {
      return { ok: false, error: "invalid-metadata" };
    }
    return transact(() => {
      const asOfficial = overrides.isOfficial === true;
      const communitySlug = overrides.communitySlug;
      if (asOfficial) {
        if (!isOfficialManager(creatorCredential)) return { ok: false, error: "official-manager-only" };
        if (communitySlug) return { ok: false, error: "official-cannot-belong-to-community" };
        if (OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(overrides.packId)) return { ok: false, error: "pack-unavailable" };
      } else if (communitySlug) {
        if (communityRole(creatorCredential, communitySlug) !== "owner") return { ok: false, error: "community-owner-only" };
        if (!Number.isSafeInteger(overrides.priceIdr) || overrides.priceIdr < 0) return { ok: false, error: "invalid-metadata" };
      }
      const ownerHash = asOfficial ? "official" : digest(communitySlug ? `community:${communitySlug}` : creatorCredential);
      let packId = overrides.packId;
      const previous = latestKnownRecord(packId);
      let version = nextVersionFor(packId, previous);
      if (overrides.autoAllocatePackId) {
        // Reserve the ID and save under the same write lock so simultaneous clones stay separate.
        for (let suffix = 2; version > 1; suffix++) {
          packId = `${overrides.packId}-${suffix}`;
          version = nextVersionFor(packId, latestKnownRecord(packId));
        }
      } else if (previous && (
        asOfficial
          ? (!previous.isOfficial || previous.format !== template.format)
          : (previous.isOfficial || previous.ownerHash !== ownerHash || previous.communitySlug !== communitySlug || previous.format !== template.format)
      )) {
        return { ok: false, error: "pack-unavailable" };
      }
      const clonedSnapshot = structuredClone(template.snapshot);
      if (isClaimTeamRulebook(template.pack)) {
        clonedSnapshot.id = `${packId}-geo`;
        clonedSnapshot.hash = computeGeoSnapshotHash(clonedSnapshot);
      }
      const clonedPack: AnyRulebookPack = {
        ...structuredClone(template.pack),
        meta: {
          ...template.pack.meta,
          packId,
          version,
          isOfficial: asOfficial,
          title: overrides.title,
          byline: overrides.byline,
          priceIdr: asOfficial ? 0 : overrides.priceIdr,
        },
        ...(isClaimTeamRulebook(template.pack)
          ? {
              geography: {
                ...structuredClone(template.pack.geography),
                geoSnapshotId: clonedSnapshot.id,
                geoSnapshotHash: clonedSnapshot.hash,
              },
            }
          : {}),
      } as AnyRulebookPack;
      const record: StoredRulebookRecord = {
        packId,
        version,
        format: template.format,
        isOfficial: asOfficial,
        status: "draft",
        ownerHash,
        ...(!asOfficial && communitySlug ? { communitySlug } : {}),
        pack: clonedPack,
        snapshot: clonedSnapshot,
        revision: 1,
        updatedAt: now,
        publishedAt: null,
        reviewNote: null,
        pausedReason: null,
      };
      saveRecord(record);
      return { ok: true, record };
    });
  }

  function saveDraft(
    creatorCredential: string,
    pack: AnyRulebookPack,
    snapshot: GeoSnapshot,
    now: number,
    options?: {
      rehashSnapshot?: boolean;
      requireCommunity?: boolean;
      communitySlug?: string;
      asOfficial?: boolean;
      studioEdit?: boolean;
      expectedRevision?: number;
      forceInvalidatePointIds?: ReadonlySet<string>;
    },
  ): { ok: true; record: StoredRulebookRecord; validation: AnyRulebookValidationResult } | { ok: false; error: string; currentRevision?: number; validation?: AnyRulebookValidationResult } {
    if (!pack?.meta?.packId) return { ok: false, error: "invalid-metadata" };
    const wantsOfficial = Boolean(pack.meta.isOfficial || options?.asOfficial);
    if (wantsOfficial && !isOfficialManager(creatorCredential)) {
      return { ok: false, error: "cannot-author-official-pack" };
    }
    if (wantsOfficial && OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(pack.meta.packId)) {
      return { ok: false, error: "pack-unavailable" };
    }
    if (wantsOfficial && options?.communitySlug) {
      return { ok: false, error: "official-cannot-belong-to-community" };
    }
    if (isClaimTeamRulebook(pack) && (!snapshot || typeof snapshot !== "object")) {
      return { ok: false, error: "invalid-snapshot" };
    }
    if (options?.studioEdit && (!isClaimTeamRulebook(pack) || !isEditableClaimDraftShape(pack, snapshot))) {
      return { ok: false, error: "invalid-draft-shape" };
    }
    return transact(() => {
      const existingDb = getRecord(pack.meta.packId, pack.meta.version);
      const existingBundle = !existingDb
        ? officialClaimBundles.find((b) => b.pack.meta.packId === pack.meta.packId && b.pack.meta.version === pack.meta.version)
        : undefined;
      const existing = existingDb ?? (existingBundle ? officialClaimBundleRecord(existingBundle) : undefined);
      if (existing && (!canAuthor(existing, creatorCredential) || (existing.status !== "draft" && existing.status !== "changes-requested"))) {
        return { ok: false, error: "version-immutable" };
      }
      if (options?.expectedRevision !== undefined) {
        const currentRevision = existing?.revision ?? 0;
        if (!existing || currentRevision !== options.expectedRevision) {
          return { ok: false, error: "stale-revision", currentRevision };
        }
      }
      if (existing && (isClaimTeamRulebook(existing.pack) || isClaimTeamRulebook(pack)) &&
          existing.pack.meta.schemaVersion !== pack.meta.schemaVersion) return { ok: false, error: "invalid-schema-change" };
      if (existing && claimTeamRooms.has(existing)) {
        return { ok: false, error: "claim-team-lobby-exists" };
      }
      const previous = existing ?? latestKnownRecord(pack.meta.packId);
      if (previous && (!canAuthor(previous, creatorCredential, !existing) || previous.format !== pack.meta.format)) {
        return { ok: false, error: "pack-unavailable" };
      }
      if (previous && Boolean(previous.isOfficial) !== wantsOfficial) {
        return { ok: false, error: "pack-unavailable" };
      }
      if (previous && isClaimTeamRulebook(previous.pack) && !isClaimTeamRulebook(pack)) {
        return { ok: false, error: "invalid-schema-change" };
      }
      const requestedCommunity = !wantsOfficial && !previous ? options?.communitySlug : undefined;
      if (options?.requireCommunity && !wantsOfficial && !previous && !requestedCommunity) {
        return { ok: false, error: "community-required" };
      }
      if (requestedCommunity && communityRole(creatorCredential, requestedCommunity) !== "owner") {
        return { ok: false, error: "community-owner-only" };
      }
      if (previous && options?.communitySlug && previous.communitySlug !== options.communitySlug) {
        return { ok: false, error: "pack-unavailable" };
      }
      const communitySlug = wantsOfficial ? undefined : (previous?.communitySlug ?? requestedCommunity);
      if (communitySlug) {
        if (!Number.isSafeInteger(pack.meta.priceIdr) || pack.meta.priceIdr < 0) {
          return { ok: false, error: "invalid-metadata" };
        }
        if (existing && communityRole(creatorCredential, communitySlug) !== "owner" &&
            pack.meta.priceIdr !== existing.pack.meta.priceIdr) {
          return { ok: false, error: "community-owner-only" };
        }
      }
      const ownerHash = wantsOfficial
        ? "official"
        : (previous?.ownerHash ?? digest(communitySlug ? `community:${communitySlug}` : creatorCredential));
      const version = existing?.version ?? nextVersionFor(pack.meta.packId, previous);
      const sanitizedSnapshot: GeoSnapshot = existing ? {
        ...snapshot,
        pois: invalidatePointProofIfStale(existing.snapshot.pois, snapshot.pois, options?.forceInvalidatePointIds) ?? snapshot.pois,
        stations: invalidatePointProofIfStale(existing.snapshot.stations, snapshot.stations, options?.forceInvalidatePointIds) ?? snapshot.stations,
      } : snapshot;
      const sanitizedPack: AnyRulebookPack = (() => {
        if (!existing || pack.meta.format !== "claim-the-city") return pack;
        if (isClaimTeamRulebook(pack) && isClaimTeamRulebook(existing.pack)) {
          const updatedLandmarks = invalidatePointProofIfStale(
            existing.pack.geography.landmarks,
            pack.geography.landmarks,
            options?.forceInvalidatePointIds,
          );
          if (!updatedLandmarks) return pack;
          const prevById = new Map(existing.pack.geography.landmarks.map((item) => [item.id, item]));
          const withChallengeInvalidation = updatedLandmarks.map((lm) => {
            const prev = prevById.get(lm.id);
            if (!prev || prev.fieldVerified !== true || lm.fieldVerified !== true) return lm;
            const sameProof = (prev.fieldVerifiedAt ?? "") === (lm.fieldVerifiedAt ?? "") &&
              (prev.fieldVerificationNote ?? "").trim() === (lm.fieldVerificationNote ?? "").trim();
            if (sameProof && JSON.stringify(prev.challenge?.steps ?? null) !== JSON.stringify(lm.challenge?.steps ?? null)) {
              return { ...lm, fieldVerified: false, fieldVerifiedAt: "" };
            }
            return lm;
          });
          return { ...pack, geography: { ...pack.geography, landmarks: withChallengeInvalidation } };
        }
        if (!isClaimTeamRulebook(pack) && !isClaimTeamRulebook(existing.pack) && "claiming" in pack && "claiming" in existing.pack) {
          const updatedLandmarks = invalidatePointProofIfStale(
            existing.pack.geography.landmarks,
            pack.geography.landmarks,
            options?.forceInvalidatePointIds,
          );
          if (!updatedLandmarks) return pack;
          return { ...pack, geography: { ...pack.geography, landmarks: updatedLandmarks } };
        }
        return pack;
      })();
      const rehash = options?.rehashSnapshot || options?.studioEdit;
      const normalizedSnapshot: GeoSnapshot = rehash
        ? { ...sanitizedSnapshot, hash: computeGeoSnapshotHash(sanitizedSnapshot) }
        : sanitizedSnapshot;
      const normalizedPack = {
        ...sanitizedPack,
        meta: {
          ...sanitizedPack.meta,
          version,
          isOfficial: wantsOfficial,
          ...(wantsOfficial ? { priceIdr: 0 } : {}),
        },
        geography: rehash
          ? { ...sanitizedPack.geography, geoSnapshotHash: normalizedSnapshot.hash }
          : sanitizedPack.geography,
      } as AnyRulebookPack;
      const validation = options?.studioEdit && isClaimTeamRulebook(normalizedPack)
        ? validateClaimStudioReadiness(normalizedPack, normalizedSnapshot)
        : validateAnyPack(normalizedPack, normalizedSnapshot, true);
      if (isClaimTeamRulebook(normalizedPack) && !validation.ok &&
          (!options?.studioEdit || validation.errors.some(issue => issue.code.startsWith("unsupported-")))) {
        return { ok: false, error: "validation-failed", validation };
      }
      const record: StoredRulebookRecord = {
        packId: normalizedPack.meta.packId,
        version,
        format: normalizedPack.meta.format,
        isOfficial: wantsOfficial,
        status: "draft",
        ownerHash,
        ...(communitySlug ? { communitySlug } : {}),
        pack: normalizedPack,
        snapshot: normalizedSnapshot,
        revision: existing ? (existing.revision ?? 1) + 1 : 1,
        updatedAt: now,
        publishedAt: null,
        reviewNote: null,
        pausedReason: null,
      };
      saveRecord(record);
      return { ok: true, record, validation };
    });
  }

  function createClaimStudioDraft(credential: string, input: {
    title: string; byline: string; cityLabel: string; asOfficial: boolean; communitySlug?: string; priceIdr?: number;
  }, at: number) {
    const { title, byline, cityLabel, asOfficial, communitySlug } = input;
    const priceIdr = asOfficial ? 0 : (input.priceIdr ?? 0);
    if (title.length < 3 || byline.length < 2 || cityLabel.length < 2 || !Number.isSafeInteger(priceIdr) || priceIdr < 0) {
      return { ok: false as const, error: "invalid-metadata" };
    }
    const packId = `pack-${randomUUID()}`;
    const snapshot: GeoSnapshot = {
      id: `${packId}-geo`, hash: "", boundaryPolygon: [], stations: [], pois: [],
      startPoint: { id: "", name: "", accessNotes: "", latitude: 0, longitude: 0 },
      attributions: [{ source: "manual", retrievedAt: new Date(at).toISOString(), notice: "Lokasi disiapkan oleh kreator." }],
    };
    const pack: ClaimTeamRulebookPack = {
      meta: { packId, version: 1, schemaVersion: "claim-city-rulebook-v2", format: "claim-the-city",
        isOfficial: asOfficial, title, byline, cityLabel, summary: "", difficulty: "starter", priceIdr },
      session: { minTeams: 2, maxTeams: 2, minTeamSize: 2, maxTeamSize: 4, durationMs: 120 * 60_000 },
      geography: { geoSnapshotId: snapshot.id, geoSnapshotHash: "", landmarks: [], allowedTransitModes: ["walk"],
        checkInRadiusMeters: 45, maxGpsAccuracyMeters: 45, maxGpsFixAgeMs: 30_000 },
    };
    return saveDraft(credential, pack, snapshot, at, { studioEdit: true, communitySlug, asOfficial });
  }

  function checkClaimStudioDraft(credential: string, packId: string, version: number) {
    const record = creatorStudio(credential).versions.find(item => item.packId === packId && item.version === version);
    return record && isClaimTeamRulebook(record.pack) ? validateClaimStudioReadiness(record.pack, record.snapshot) : undefined;
  }

  function submitDraft(
    creatorCredential: string,
    packId: string,
    version: number,
    now: number,
  ): { ok: true; record: StoredRulebookRecord } | { ok: false; error: string; validation?: AnyRulebookValidationResult } {
    return transact(() => {
      const rec = getRecord(packId, version);
      if (!rec || rec.isOfficial) return { ok: false, error: "not-found" };
      if (!canAuthor(rec, creatorCredential, true)) return { ok: false, error: "owner-only" };
      if (rec.status !== "draft" && rec.status !== "changes-requested") return { ok: false, error: "invalid-status" };
      const validation = isClaimTeamRulebook(rec.pack)
        ? validateClaimStudioReadiness(rec.pack, rec.snapshot)
        : validateAnyPack(rec.pack, rec.snapshot, true);
      if (!validation.ok) return { ok: false, error: "validation-failed", validation };
      rec.status = "submitted";
      rec.updatedAt = now;
      saveRecord(rec);
      return { ok: true, record: rec };
    });
  }

  function deleteDraft(
    creatorCredential: string,
    packId: string,
    version: number,
  ):
    | { ok: true; packId: string; version: number; closedPlaytestRooms: string[] }
    | { ok: false; status: 400 | 403 | 404; error: string } {
    if (!packId || !Number.isInteger(version) || version < 1) {
      return { ok: false, status: 400, error: "invalid-request" };
    }
    return transact(() => {
      const rec = getRecord(packId, version);
      if (!rec) return { ok: false, status: 404, error: "not-found" };
      if (rec.isOfficial && !isOfficialManager(creatorCredential)) {
        return { ok: false, status: 404, error: "not-found" };
      }
      if (!canAuthor(rec, creatorCredential, true)) return { ok: false, status: 403, error: "forbidden" };
      if (rec.status !== "draft" && rec.status !== "changes-requested") {
        return { ok: false, status: 400, error: "invalid-status" };
      }
      if (rec.communitySlug && fieldTests.hasOpenTest(rec.communitySlug, packId, version)) {
        return { ok: false, status: 400, error: "field-tests-open" };
      }
      if (claimTeamRooms.hasStarted({ packId, version }) ||
          claimTeamRooms.hasStarted({ packId, version, roomMode: "competitive-tabletop" }) ||
          claimTeamRooms.hasStarted({ packId, version, roomMode: "sandbox" }) ||
          claimTeamRooms.hasStartedPlaytests(packId, version)) {
        return { ok: false, status: 400, error: "claim-team-match-started" } as const;
      }
      studioKnowledge.clearStudioDocs({ ownerHash: rec.ownerHash, packId, version });
      kelanaAi.clearDraftArtifacts(packId, version);
      deleteVersionStmt.run(packId, version);
      claimTeamRooms.closeLobby({ packId, version });
      claimTeamRooms.closeLobby({ packId, version, roomMode: "competitive-tabletop" });
      claimTeamRooms.closeLobby({ packId, version, roomMode: "sandbox" });
      claimTeamRooms.closePlaytestLobbies(packId, version);
      const closedPlaytestRooms = closeDraftPlaytests(({ pass }) => pass.packId === packId && pass.version === version);
      return { ok: true, packId, version, closedPlaytestRooms };
    });
  }

  function archiveVersion(
    creatorCredential: string,
    packId: string,
    version: number,
    now: number,
  ):
    | { ok: true; record: StoredRulebookRecord }
    | { ok: false; status: 400 | 403 | 404; error: string } {
    if (!packId || !Number.isInteger(version) || version < 1) {
      return { ok: false, status: 400, error: "invalid-request" };
    }
    return transact(() => {
      const rec = getRecord(packId, version);
      if (!rec || rec.isOfficial) return { ok: false, status: 404, error: "not-found" };
      if (!canAuthor(rec, creatorCredential, true)) return { ok: false, status: 403, error: "forbidden" };
      if (rec.status !== "published") return { ok: false, status: 400, error: "invalid-status" };
      rec.status = "archived";
      rec.updatedAt = now;
      saveRecord(rec);
      return { ok: true, record: rec };
    });
  }

  function unarchiveVersion(
    creatorCredential: string,
    packId: string,
    version: number,
    now: number,
  ):
    | { ok: true; record: StoredRulebookRecord }
    | { ok: false; status: 400 | 403 | 404; error: string; validation?: AnyRulebookValidationResult } {
    if (!packId || !Number.isInteger(version) || version < 1) {
      return { ok: false, status: 400, error: "invalid-request" };
    }
    return transact(() => {
      const rec = getRecord(packId, version);
      if (!rec || rec.isOfficial) return { ok: false, status: 404, error: "not-found" };
      if (!canAuthor(rec, creatorCredential, true)) return { ok: false, status: 403, error: "forbidden" };
      if (rec.status !== "archived") return { ok: false, status: 400, error: "invalid-status" };
      const validation = isClaimTeamRulebook(rec.pack)
        ? validateClaimStudioReadiness(rec.pack, rec.snapshot)
        : validateAnyPack(rec.pack, rec.snapshot, false);
      if (!validation.ok) return { ok: false, status: 400, error: "validation-failed", validation };
      rec.status = "published";
      rec.updatedAt = now;
      saveRecord(rec);
      return { ok: true, record: rec };
    });
  }

  function closeDraftPlaytests(matches: (session: LiveSession) => boolean): string[] {
    const closed: string[] = [];
    for (const [code, session] of liveRooms) {
      if (!session.pass.draftPlaytest || session.pass.fieldTestId || !matches(session)) continue;
      closed.push(code);
      deleteAllRoomPhotosStmt.run(code);
      deleteLiveRoomStmt.run(code);
    }
    if (closed.length) onCommit(() => {
      for (const code of closed) {
        liveRooms.delete(code);
        presenceMetaByRoom.delete(code);
        const subscribers = roomSubscribers.get(code);
        if (!subscribers) continue;
        for (const subscriber of [...subscribers]) {
          try {
            subscriber.onClose?.();
          } catch {
            // Finish cleanup even when a stream has already disconnected.
          }
        }
        roomSubscribers.delete(code);
      }
    });
    return closed;
  }

  function reviewVersion(
    packId: string,
    version: number,
    decision: ReviewDecision,
    admin: Pick<AuthUser, "userId" | "email" | "displayName">,
    now: number,
  ): { ok: true; record: StoredRulebookRecord } | { ok: false; error: string; validation?: AnyRulebookValidationResult } {
    return transact(() => {
      const record = getRecord(packId, version);
      if (!record || record.isOfficial) return { ok: false, error: "not-found" };
      const action = decision.action;
      const validStatus = action === "resume"
        ? record.status === "paused"
        : action === "pause"
          ? record.status === "published" || record.status === "archived"
          : record.status === "submitted";
      if (!validStatus) return { ok: false, error: "invalid-status" };

      const note = (action === "pause" ? decision.reason : decision.note)?.trim() || null;
      if (action === "publish" || action === "resume") {
        const validation = isClaimTeamRulebook(record.pack)
          ? validateClaimStudioReadiness(record.pack, record.snapshot)
          : validateAnyPack(record.pack, record.snapshot, action === "publish");
        if (!validation.ok) return { ok: false, error: "validation-failed", validation };
        record.status = "published";
        if (action === "publish") record.publishedAt = now;
        record.reviewNote = null;
        record.pausedReason = null;
      } else if (action === "request-changes") {
        record.status = "changes-requested";
        record.reviewNote = note;
      } else {
        record.status = "paused";
        record.pausedReason = note;
      }
      record.updatedAt = now;
      saveRecord(record);
      insertAuditStmt.run(randomUUID(), packId, version, action, admin.userId, admin.email, admin.displayName, note, now);
      return { ok: true, record };
    });
  }

  function resolveOfficialRecord(packId: string, version: number): StoredRulebookRecord | undefined {
    const dbRec = getRecord(packId, version);
    if (dbRec) return dbRec;
    const bundle = officialClaimBundles.find((item) => item.pack.meta.packId === packId && item.pack.meta.version === version);
    return bundle ? officialClaimBundleRecord(bundle) : undefined;
  }

  function publishOfficialVersion(
    credential: string,
    packId: string,
    version: number,
    actor: Pick<AuthUser, "userId" | "email" | "displayName">,
    now: number,
    note = "",
  ):
    | { ok: true; record: StoredRulebookRecord }
    | { ok: false; status: 400 | 403 | 404; error: string; validation?: AnyRulebookValidationResult } {
    if (!isOfficialManager(credential)) return { ok: false, status: 403, error: "official-manager-only" };
    if (!packId || !Number.isInteger(version) || version < 1) return { ok: false, status: 400, error: "invalid-request" };
    return transact(() => {
      const record = resolveOfficialRecord(packId, version);
      if (!record || !record.isOfficial || OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(packId)) {
        return { ok: false, status: 404, error: "not-found" };
      }
      if (record.status !== "draft" && record.status !== "changes-requested") {
        return { ok: false, status: 400, error: "invalid-status" };
      }
      const validation = validateAnyPack(record.pack, record.snapshot, true);
      if (!validation.ok) return { ok: false, status: 400, error: "validation-failed", validation };
      if (record.pack.meta.priceIdr !== 0) {
        return { ok: false, status: 400, error: "official-pack-must-be-free" };
      }
      let reviewNote: string | null = note.trim() || null;
      if (isClaimTeamRulebook(record.pack)) {
        if (record.pack.geography.landmarks.length === 0 ||
            record.pack.geography.landmarks.some((point) => !point.challenge)) {
          return { ok: false, status: 400, error: "claim-edition-not-ready-for-free-release" };
        }
        reviewNote = `official-release:${computeOfficialBundleHash(record.pack, record.snapshot)}`;
      }
      const published: StoredRulebookRecord = {
        ...record,
        ownerHash: "official",
        status: "published",
        publishedAt: now,
        updatedAt: now,
        reviewNote,
        pausedReason: null,
      };
      saveRecord(published);
      insertAuditStmt.run(randomUUID(), packId, version, "publish", actor.userId, actor.email, actor.displayName, note.trim() || null, now);
      return { ok: true, record: published };
    });
  }

  function pauseOfficialVersion(
    credential: string,
    packId: string,
    version: number,
    reason: string,
    actor: Pick<AuthUser, "userId" | "email" | "displayName">,
    now: number,
  ):
    | { ok: true; record: StoredRulebookRecord }
    | { ok: false; status: 400 | 403 | 404; error: string } {
    if (!isOfficialManager(credential)) return { ok: false, status: 403, error: "official-manager-only" };
    if (!packId || !Number.isInteger(version) || version < 1) return { ok: false, status: 400, error: "invalid-request" };
    const trimmed = reason.trim();
    if (!trimmed) return { ok: false, status: 400, error: "reason-required" };
    return transact(() => {
      const record = resolveOfficialRecord(packId, version);
      if (!record || !record.isOfficial || OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(packId)) {
        return { ok: false, status: 404, error: "not-found" };
      }
      if (record.status !== "published") return { ok: false, status: 400, error: "invalid-status" };
      const paused: StoredRulebookRecord = {
        ...record,
        ownerHash: "official",
        status: "paused",
        pausedReason: trimmed,
        updatedAt: now,
      };
      saveRecord(paused);
      insertAuditStmt.run(randomUUID(), packId, version, "pause", actor.userId, actor.email, actor.displayName, trimmed, now);
      return { ok: true, record: paused };
    });
  }

  function resumeOfficialVersion(
    credential: string,
    packId: string,
    version: number,
    actor: Pick<AuthUser, "userId" | "email" | "displayName">,
    now: number,
    note = "",
  ):
    | { ok: true; record: StoredRulebookRecord }
    | { ok: false; status: 400 | 403 | 404; error: string; validation?: AnyRulebookValidationResult } {
    if (!isOfficialManager(credential)) return { ok: false, status: 403, error: "official-manager-only" };
    if (!packId || !Number.isInteger(version) || version < 1) return { ok: false, status: 400, error: "invalid-request" };
    return transact(() => {
      const record = getRecord(packId, version);
      if (!record || !record.isOfficial || OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(packId)) {
        return { ok: false, status: 404, error: "not-found" };
      }
      if (record.status !== "paused") return { ok: false, status: 400, error: "invalid-status" };
      const validation = validateAnyPack(record.pack, record.snapshot, false);
      if (!validation.ok) return { ok: false, status: 400, error: "validation-failed", validation };
      const resumed: StoredRulebookRecord = {
        ...record,
        ownerHash: "official",
        status: "published",
        publishedAt: record.publishedAt ?? now,
        pausedReason: null,
        updatedAt: now,
      };
      saveRecord(resumed);
      insertAuditStmt.run(randomUUID(), packId, version, "resume", actor.userId, actor.email, actor.displayName, note.trim() || null, now);
      return { ok: true, record: resumed };
    });
  }

  type EntitlementRow = {
    entitlement_id: string;
    pack_id: string;
    order_id: string;
    owner_hash?: string;
    created_at: number;
  };

  function findActiveRoomForEntitlement(entitlementId: string, orderId: string, currentNow: number): string | null {
    for (const session of [...liveRooms.values()].reverse()) {
      const matchesEntitlement =
        session.pass.entitlementId === entitlementId ||
        (session.pass.orderId !== null && session.pass.orderId === orderId);
      if (!matchesEntitlement) continue;
      const ts = roomTime(session.pass.roomCode, currentNow);
      if (session.format === "claim-the-city") {
        syncClaimReadState(session, ts);
      } else {
        syncSeekReadState(session, ts);
      }
      if (!session.match.outcome) return session.pass.roomCode;
    }
    return null;
  }

  function listEntitlements(credential: string, currentNow: number): RulebookEntitlementSummary[] {
    const ownerHash = digest(credential);
    const rows = listEntitlementsByOwnerStmt.all(ownerHash) as EntitlementRow[];
    return rows.map((row) => ({
      packId: row.pack_id,
      orderId: row.order_id,
      purchasedAt: row.created_at,
      activeRoomCode: findActiveRoomForEntitlement(row.entitlement_id, row.order_id, currentNow),
    }));
  }

  function getCallerOwnership(credential: string, currentNow: number): {
    ownedPackIds: string[];
    entitlements: RulebookEntitlementSummary[];
  } {
    const entitlements = listEntitlements(credential, currentNow);
    const ownedPackIds = [...new Set(entitlements.map((entry) => entry.packId))];
    return { ownedPackIds, entitlements };
  }

  function instantiateRoom(
    rec: Pick<StoredRulebookRecord, "packId" | "version" | "snapshot"> & { pack: HideSeekRulebookPack },
    hostCredentialHash: string,
    hostName: string,
    now: number,
    orderId: string | null = null,
    qa = false,
    mode?: RulebookPlayMode,
    entitlementId: string | null = null,
    draftPlaytest = false,
    fieldTestId?: string,
    fieldMetricsVersion?: 1,
    playtest?: SeekPlaytestState,
  ): LiveSeekSession {
    return transact(() => {
      let roomCode: string;
      do {
        roomCode = `RB-${randomBytes(3).toString("hex").toUpperCase()}`;
      } while (
        liveRooms.has(roomCode) ||
        getPassByCodeStmt.get(roomCode) ||
        getLiveRoomStmt.get(roomCode) ||
        fieldTests.hasRoom(roomCode) ||
        recaps.has(roomCode)
      );
      const passId = `pass-${randomBytes(5).toString("hex")}`;
      const pass: RulebookRoomPass = {
        passId,
        orderId,
        ...(entitlementId ? { entitlementId } : {}),
        roomCode,
        packId: rec.packId,
        version: rec.version,
        format: "hide-and-seek",
        maxPlayers: rec.pack.session.maxPlayers,
        minPlayers: mode === "group" ? Math.max(2, rec.pack.session.minPlayers) : rec.pack.session.minPlayers,
        ...(mode ? { mode } : {}),
        paid: !draftPlaytest && (orderId !== null || entitlementId !== null),
        ...(draftPlaytest ? { draftPlaytest: true } : {}),
        ...(fieldTestId ? { fieldTestId } : {}),
        ...(fieldMetricsVersion ? { fieldMetricsVersion } : {}),
        createdAt: now,
      };

      const match = createSeekEngineMatch({
        code: roomCode,
        pack: rec.pack,
        snapshot: rec.snapshot,
        hostSeatId: "seat-1",
        hostName,
        hostCredentialHash,
      });
      const session: LiveSeekSession = {
        format: "hide-and-seek",
        pass,
        match,
        deck: createSeekDeckState(rec.pack),
        photos: new Map(),
        appliedDeckActions: new Map(),
        activity: createRoomActivity(),
        ...(qa ? { qa: { offsetMs: 0, advances: new Set<string>() } } : {}),
        ...(playtest ? { playtest } : {}),
        stateRev: 1,
      };

      if (!qa && !draftPlaytest) insertPassStmt.run(pass.passId, pass.orderId, pass.roomCode, JSON.stringify(pass));
      if (fieldTestId) fieldTests.addRoom(fieldTestId, roomCode, pass.maxPlayers);
      persistLiveSession(session, now, false);
      onCommit(() => liveRooms.set(roomCode, session));
      return session;
    });
  }

  function createOwnedRoomFromRulebook(
    packId: string,
    version: number,
    hostCredential: string,
    hostName: string,
    now: number,
    mode?: RulebookPlayMode,
    requestId?: string,
  ):
    | { ok: true; roomCode: string; pass: RulebookRoomPass; room: SeekEngineRoomView }
    | { ok: false; error: string; roomCode?: string } {
    const rec = getRecord(packId, version);
    if (!rec || (rec.status !== "published" && rec.status !== "archived") || !supportsRoomAdmission(rec)) {
      return { ok: false, error: "pack-unavailable" };
    }
    if (rec.status === "archived" && rec.pack.meta.priceIdr <= 0) {
      return { ok: false, error: "pack-unavailable" };
    }
    if (!supportsMode(rec.pack, mode)) return { ok: false, error: "mode-unavailable" };
    const hostHash = digest(hostCredential);
    const entitlement = getEntitlementByOwnerPackStmt.get(hostHash, packId) as EntitlementRow | undefined;
    if (!entitlement) return { ok: false, error: rec.status === "archived" ? "pack-unavailable" : "payment-required" };
    const requestKey = requestId ? JSON.stringify([hostHash, packId, version, mode, false, requestId]) : undefined;
    const previousCode = requestKey && catalogRooms.get(requestKey);
    const previous = previousCode ? liveRooms.get(previousCode) : undefined;
    if (previous?.format === "hide-and-seek") {
      const room = viewSeekEngineMatch(previous.match, "seat-1", now);
      return { ok: true, roomCode: previous.pass.roomCode, pass: previous.pass, room };
    }
    const activeRoomCode = findActiveRoomForEntitlement(entitlement.entitlement_id, entitlement.order_id, now);
    if (activeRoomCode) {
      return { ok: false, error: "entitlement-active-room-exists", roomCode: activeRoomCode };
    }
    const session = transact(() => {
      const created = instantiateRoom(rec, hostHash, hostName, now, null, false, mode, entitlement.entitlement_id);
      if (requestKey) {
        upsertCatalogRoomStmt.run(requestKey, created.pass.roomCode, now);
        onCommit(() => catalogRooms.set(requestKey, created.pass.roomCode));
      }
      return created;
    });
    const room = viewSeekEngineMatch(session.match, "seat-1", now);
    return { ok: true, roomCode: session.pass.roomCode, pass: session.pass, room };
  }

  function createFreeRoomFromRulebook(
    packId: string,
    version: number,
    hostCredential: string,
    hostName: string,
    now: number,
    mode?: RulebookPlayMode,
    requestId?: string,
  ):
    | { ok: true; roomCode: string; pass: RulebookRoomPass; room: SeekEngineRoomView }
    | { ok: false; error: string; roomCode?: string } {
    const rec = getRecord(packId, version);
    if (!rec || (rec.status !== "published" && rec.status !== "archived") || !supportsRoomAdmission(rec)) {
      return { ok: false, error: "pack-unavailable" };
    }
    if (rec.status === "archived" && rec.pack.meta.priceIdr <= 0) {
      return { ok: false, error: "pack-unavailable" };
    }
    if (rec.pack.meta.priceIdr > 0) {
      const hostHash = digest(hostCredential);
      if (getEntitlementByOwnerPackStmt.get(hostHash, packId)) {
        return createOwnedRoomFromRulebook(packId, version, hostCredential, hostName, now, mode, requestId);
      }
      return { ok: false, error: rec.status === "archived" ? "pack-unavailable" : "payment-required" };
    }
    if (!supportsMode(rec.pack, mode)) return { ok: false, error: "mode-unavailable" };
    const hostHash = digest(hostCredential);
    const requestKey = requestId ? JSON.stringify([hostHash, packId, version, mode, false, requestId]) : undefined;
    const previousCode = requestKey && catalogRooms.get(requestKey);
    const previous = previousCode ? liveRooms.get(previousCode) : undefined;
    const session = previous?.format === "hide-and-seek" ? previous : transact(() => {
      const created = instantiateRoom(rec, hostHash, hostName, now, null, false, mode);
      if (requestKey) {
        upsertCatalogRoomStmt.run(requestKey, created.pass.roomCode, now);
        onCommit(() => catalogRooms.set(requestKey, created.pass.roomCode));
      }
      return created;
    });
    const room = viewSeekEngineMatch(session.match, "seat-1", now);
    return { ok: true, roomCode: session.pass.roomCode, pass: session.pass, room };
  }

  function startPlaytest(
    access: "creator" | "admin",
    principal: string,
    packId: string,
    version: number,
    hostName: string,
    now: number,
    requestedMode?: RulebookPlayMode,
    options?: { playtestMode?: SeekPlaytestMode; speed?: SeekPlaytestSpeed },
  ):
    | {
        ok: true;
        roomCode: string;
        format: RulebookFormat;
        qa: true;
        draftPlaytest: true;
        playtestMode: SeekPlaytestMode;
        speed: SeekPlaytestSpeed;
        pass: RulebookRoomPass;
        room: SeekEngineRoomView;
      }
    | { ok: false; status: 400 | 403 | 404; error: string; validation?: AnyRulebookValidationResult } {
    if (!packId || !Number.isInteger(version) || version < 1) {
      return { ok: false, status: 400, error: "invalid-request" };
    }
    const playtestMode: SeekPlaytestMode = options?.playtestMode ?? "sandbox";
    const speed: SeekPlaytestSpeed = options?.speed ?? (playtestMode === "tabletop" ? 2 : 1);
    return transact(() => {
      const rec = getRecord(packId, version);
      if (!rec) return { ok: false, status: 404, error: "not-found" };
      if (access === "admin" && rec.isOfficial) return { ok: false, status: 404, error: "not-found" };
      const hostHash = digest(principal);
      if (access === "creator" && !canAuthor(rec, principal)) {
        return { ok: false, status: 403, error: rec.isOfficial ? "official-manager-only" : "forbidden" };
      }
      if (access === "admin" && rec.status !== "submitted" && rec.status !== "published" && rec.status !== "paused") {
        return { ok: false, status: 400, error: "invalid-status" };
      }
      if (!supportsRoomAdmission(rec)) return { ok: false, status: 400, error: "pack-unavailable" };
      const validation = validateHideSeekRulebook(rec.pack, rec.snapshot);
      if (!validation.ok) return { ok: false, status: 400, error: "validation-failed", validation };
      if (requestedMode === "solo") return { ok: false, status: 400, error: "mode-unavailable" };
      const playtestState: SeekPlaytestState = {
        mode: playtestMode,
        speed,
        clock: { gameAt: now, wallAt: now, paused: false },
        audit: [],
        appliedControls: new Set(),
        stats: { cardActivations: 0, cursesApplied: 0 },
      };
      const session = instantiateRoom(
        rec, hostHash, hostName, now, null, true, undefined, null, true, undefined, undefined, playtestState,
      );
      const room = viewSeekEngineMatch(session.match, "seat-1", now);
      return {
        ok: true,
        roomCode: session.pass.roomCode,
        format: rec.format,
        qa: true,
        draftPlaytest: true,
        playtestMode,
        speed,
        pass: session.pass,
        room,
      };
    });
  }

  function listStudioPlaytestRooms(
    credential: string,
    packId: string,
    version: number,
    now: number,
  ): { ok: true; rooms: SeekPlaytestRoomSummary[] } | { ok: false; status: 400 | 403 | 404; error: string } {
    if (!packId || !Number.isInteger(version) || version < 1) {
      return { ok: false, status: 400, error: "invalid-request" };
    }
    const rec = getRecord(packId, version);
    if (!rec) return { ok: false, status: 404, error: "not-found" };
    if (!canAuthor(rec, credential)) {
      return { ok: false, status: 403, error: rec.isOfficial ? "official-manager-only" : "forbidden" };
    }
    const rooms: SeekPlaytestRoomSummary[] = [];
    for (const session of [...liveRooms.values()].reverse()) {
      if (
        session.format !== "hide-and-seek" ||
        !session.pass.draftPlaytest ||
        session.pass.fieldTestId ||
        session.pass.packId !== packId ||
        session.pass.version !== version
      ) continue;
      const ts = roomTime(session.pass.roomCode, now);
      syncSeekReadState(session, ts);
      const mode: SeekPlaytestMode = session.playtest?.mode ?? "sandbox";
      const speed: SeekPlaytestSpeed = session.playtest?.speed ?? 1;
      const active = !session.match.outcome && session.match.phase !== "canceled";
      rooms.push({
        roomCode: session.pass.roomCode,
        mode,
        speed,
        phase: session.match.phase,
        players: session.match.seats.length,
        maxPlayers: session.pass.maxPlayers,
        paused: Boolean(session.playtest?.clock.paused),
        createdAt: session.pass.createdAt,
        active,
      });
    }
    rooms.sort((a, b) => b.createdAt - a.createdAt);
    return { ok: true, rooms };
  }

  function readSeekPlaytestReport(
    credential: string,
    packId: string,
    version: number,
    mode: SeekPlaytestMode,
    now: number,
  ): { ok: true; report: SeekPlaytestReport } | { ok: false; status: 400 | 403 | 404; error: string } {
    if (!packId || !Number.isInteger(version) || version < 1) {
      return { ok: false, status: 400, error: "invalid-request" };
    }
    const rec = getRecord(packId, version);
    if (!rec) return { ok: false, status: 404, error: "not-found" };
    if (!canAuthor(rec, credential)) {
      return { ok: false, status: 403, error: rec.isOfficial ? "official-manager-only" : "forbidden" };
    }
    const matching: LiveSeekSession[] = [];
    for (const session of liveRooms.values()) {
      if (
        session.format !== "hide-and-seek" ||
        !session.pass.draftPlaytest ||
        session.pass.fieldTestId ||
        session.pass.packId !== packId ||
        session.pass.version !== version
      ) continue;
      const sessionMode: SeekPlaytestMode = session.playtest?.mode ?? "sandbox";
      if (sessionMode !== mode) continue;
      const ts = roomTime(session.pass.roomCode, now);
      syncSeekReadState(session, ts);
      matching.push(session);
    }
    matching.sort((a, b) => b.pass.createdAt - a.pass.createdAt);
    const chosen = matching.find((s) => s.match.startedAt !== null && s.match.outcome !== null)
      ?? matching.find((s) => s.match.startedAt !== null)
      ?? matching[0];
    if (!chosen) return { ok: true, report: buildSeekPlaytestReport(mode) };
    return {
      ok: true,
      report: buildSeekPlaytestReport(mode, {
        roomCode: chosen.pass.roomCode,
        mode,
        speed: chosen.playtest?.speed ?? 1,
        match: chosen.match,
        audit: chosen.playtest?.audit ?? [],
        stats: chosen.playtest?.stats ?? { cardActivations: 0, cursesApplied: 0 },
      }),
    };
  }

  function closeStudioPlaytestRoom(
    credential: string,
    roomCode: string,
  ): { ok: true; roomCode: string } | { ok: false; status: 403 | 404; error: string } {
    const session = liveRooms.get(roomCode);
    if (!session || session.format !== "hide-and-seek" || !session.pass.draftPlaytest || session.pass.fieldTestId) {
      return { ok: false, status: 404, error: "room-not-found" };
    }
    const rec = getRecord(session.pass.packId, session.pass.version);
    const hostHash = digest(credential);
    const isHost = session.match.seats.some((seat) => seat.isHost && seat.credentialHash === hostHash);
    if (!isHost && (!rec || !canAuthor(rec, credential))) {
      return { ok: false, status: 403, error: "forbidden" };
    }
    transact(() => {
      closeDraftPlaytests(({ pass }) => pass.roomCode === roomCode);
    });
    return { ok: true, roomCode };
  }

  function summarizeFieldTest(
    test: NonNullable<ReturnType<typeof fieldTests.get>>,
    principal: string,
    now: number,
    openedRoomCode?: string,
  ): CommunityFieldTest {
    const credentialHash = digest(principal);
    const summary = fieldTests.summarize(test, now);
    const rooms = summary.rooms.map(room => ({
      ...room,
      canOpen: room.roomCode === openedRoomCode || Boolean(authorizedRoomSeat(liveRooms.get(room.roomCode), credentialHash)),
    }));
    return { ...summary, rooms };
  }

  function listFieldTests(principal: string): CommunityFieldTest[] {
    if (!principal.startsWith("user:")) return [];
    const now = (options.now ?? Date.now)();
    return fieldTests.list(principal.slice(5)).map(test => {
      if (test.stoppedAt === null) syncFieldRooms(test.id, now);
      return summarizeFieldTest(test, principal, now);
    });
  }

  function syncFieldRooms(testId: string, now: number) {
    for (const code of fieldTests.roomCodes(testId)) {
      const session = liveRooms.get(code);
      if (session?.format === "claim-the-city") syncClaimReadState(session, now);
      else if (session) syncSeekReadState(session, now);
    }
  }

  function createFieldTest(
    principal: string,
    input: { packId: string; version: number; label: unknown; readiness: unknown; plan?: unknown },
    now: number,
  ): FieldTestResult {
    const { packId, version } = input;
    if (!packId || !Number.isSafeInteger(version) || version < 1) {
      return { ok: false, status: 400, error: "invalid-request" };
    }
    return transact(() => {
      const rec = getRecord(packId, version);
      if (!rec || rec.isOfficial) return { ok: false, status: 404, error: "not-found" };
      if (!rec.communitySlug || !communityRole(principal, rec.communitySlug)) {
        return { ok: false, status: 403, error: "forbidden" };
      }
      if (rec.status !== "draft" && rec.status !== "changes-requested") {
        return { ok: false, status: 400, error: "invalid-status" };
      }
      if (!supportsRoomAdmission(rec)) return { ok: false, status: 400, error: "pack-unavailable" };
      const label = typeof input.label === "string" ? input.label.trim() : "";
      if (!label || label.length > 80) return { ok: false, status: 400, error: "invalid-field-label" };
      const readiness = readFieldTestReadiness(input.readiness);
      if (!readiness) return { ok: false, status: 400, error: "invalid-field-readiness" };
      const plan = readFieldIterationPlan(input.plan);
      if (!plan) return { ok: false, status: 400, error: "invalid-field-plan" };
      if (!validateAnyPack(rec.pack, rec.snapshot).ok) return { ok: false, status: 400, error: "validation-failed" };
      const modes = (["group", "solo"] as const).filter(mode => supportsMode(rec.pack, mode));
      const test = fieldTests.createTest(
        { communitySlug: rec.communitySlug, packId, creatorUserId: principal.slice(5), createdAt: now },
        {
          version, format: rec.format, title: rec.pack.meta.title, label, modes, snapshotHash: rec.snapshot.hash,
          readiness, metricsVersion: 1, surveyDefinition: 1, ...(Object.keys(plan).length ? { plan } : {}),
        },
        { pack: rec.pack, snapshot: rec.snapshot },
      );
      return { ok: true, test: summarizeFieldTest(test, principal, now) };
    });
  }

  function managedFieldTest(principal: string, testId: string) {
    const test = fieldTests.get(testId);
    if (!test) return { ok: false, status: 404, error: "field-test-not-found" } as const;
    const role = communityRole(principal, test.communitySlug);
    if (role !== "owner" && (role !== "editor" || test.creatorUserId !== principal.slice(5))) {
      return { ok: false, status: 403, error: "forbidden" } as const;
    }
    return { ok: true, test } as const;
  }

  function summarizeFieldMetrics(test: NonNullable<ReturnType<typeof fieldTests.get>>, now: number) {
    try {
      return fieldMetrics?.summary({
        testId: test.id, packId: test.packId, packVersion: test.version, iteration: test.iteration,
        snapshotHash: test.snapshotHash, format: test.format,
      }, test.metricsVersion === 1, now, test.stoppedAt !== null);
    } catch {
      // Report analytics unavailability without leaking storage details.
    }
  }

  function readFieldMetrics(principal: string, testId: string, now: number) {
    const managed = managedFieldTest(principal, testId);
    if (!managed.ok) return managed;
    const summary = summarizeFieldMetrics(managed.test, now);
    if (!summary) return { ok: false as const, status: 503 as const, error: "field-metrics-unavailable" };
    if (summary.state !== "available") return { ok: true as const, summary };
    const { landmarkContext: _landmarkContext, ...iterationSummary } = summary;
    return { ok: true as const, summary: iterationSummary };
  }

  function fieldExperienceAnalytics(test: NonNullable<ReturnType<typeof fieldTests.get>>, now: number): FieldExperienceAnalytics {
    const metrics = summarizeFieldMetrics(test, now);
    const minimumCohort = metrics?.minimumCohort ?? 3;
    const { id: testId, packId, version, iteration, snapshotHash, format } = test;
    const analytics: FieldExperienceAnalytics = {
      testId, packId, packVersion: version, iteration, snapshotHash, format, minimumCohort,
      gameplay: { state: "unavailable" },
      surveys: { state: "unavailable" },
      reports: { state: "unavailable" },
      landmarks: { state: format === "hide-and-seek" ? "unsupported"
        : metrics?.state === "available" ? "no-data" : metrics?.state ?? "unavailable" },
    };
    if (metrics?.state === "available") {
      const { completion, duration, sessionsEnded, checkIns, technicalErrors } = metrics.counts;
      analytics.gameplay = { state: "available", counts: { completion, duration, sessionsEnded, checkIns, technicalErrors } };
    } else if (metrics) {
      analytics.gameplay = { state: metrics.state };
    }
    if (format === "claim-the-city" && metrics?.state === "available" && !metrics.landmarkContext) {
      const { checkIns, challenges } = metrics.counts;
      if (checkIns.landmark.verified + checkIns.landmark.rejected +
          challenges.attempted + challenges.completed + challenges.rejected > 0) {
        analytics.landmarks = { state: "unavailable-context" };
      }
    }
    if (metrics?.state === "available" && metrics.landmarkContext?.available) {
      const frozen = fieldTests.frozenRules(testId)?.pack;
      if (frozen && isClaimPack(frozen) && !isClaimTeamRulebook(frozen)) {
        const landmarks = new Map(frozen.geography.landmarks.map(({ id, name }) => [id, name]));
        const values = metrics.landmarkContext.entries.flatMap(entry => {
          const name = landmarks.get(entry.landmarkId);
          return name ? [{ ...entry, name }] : [];
        });
        analytics.landmarks = values.length ? { state: "available", values } : { state: "insufficient-cohort" };
      }
    }
    try {
      if (fieldFeedback) {
        fieldFeedback.prune(now, fieldTests.hasLobby);
        const { surveys, reports } = fieldFeedback.experienceAnalytics(testId, test.stoppedAt !== null, minimumCohort);
        analytics.surveys = surveys;
        analytics.reports = reports;
      }
    } catch {
      // Gameplay metrics remain readable if the feedback store is unavailable.
    }
    return analytics;
  }

  function readFieldExperienceAnalytics(principal: string, testId: string, now: number) {
    const managed = managedFieldTest(principal, testId);
    if (!managed.ok) return managed;
    return { ok: true as const, analytics: fieldExperienceAnalytics(managed.test, now) };
  }

  function fieldComparisonSignatures(pack: AnyRulebookPack, snapshot: GeoSnapshot) {
    const { meta, geography, ...rules } = pack;
    const location = ({ latitude, longitude }: GeoCoordinate) => ({ latitude, longitude });
    const geoRules = {
      checkInRadiusMeters: geography.checkInRadiusMeters,
      maxGpsAccuracyMeters: geography.maxGpsAccuracyMeters,
      maxGpsFixAgeMs: geography.maxGpsFixAgeMs,
      allowedTransitModes: [...geography.allowedTransitModes].sort(),
      ...(!isClaimPack(pack) && { hidingZoneRadiusMeters: pack.geography.hidingZoneRadiusMeters }),
    };
    const targets = isClaimPack(pack)
      ? pack.geography.landmarks.map(item => ({ id: item.id, ...("zoneId" in item && { zoneId: item.zoneId }), name: item.name, ...location(item) }))
      : {
          // Clue matching considers the nearest station, including stations where hiding is unavailable.
          stations: snapshot.stations.map(item => ({
            id: item.id, nameLength: item.name.trim().length, eligible: item.eligibleHidingAnchor,
            attributes: item.attributes, lines: [...item.transitLines].sort(), ...location(item),
          })),
          pois: snapshot.pois.map(item => ({ id: item.id, category: item.category, name: item.name, ...location(item) })),
        };
    return {
      ruleSignature: digest(canonicalJson({ schemaVersion: meta.schemaVersion, geoRules, rules })),
      targetSignature: digest(canonicalJson({ start: location(snapshot.startPoint), boundary: snapshot.boundaryPolygon.map(location), targets })),
    };
  }

  function readFieldComparison(principal: string, testIds: string[], now: number) {
    if (testIds.length < 2 || testIds.length > 4 || new Set(testIds).size !== testIds.length) {
      return { ok: false as const, status: 400, error: "invalid-field-comparison" };
    }
    const tests: NonNullable<ReturnType<typeof fieldTests.get>>[] = [];
    for (const id of testIds) {
      const managed = managedFieldTest(principal, id);
      if (!managed.ok) return managed;
      tests.push(managed.test);
    }
    const baseline = tests[0];
    if (tests.some(test => test.communitySlug !== baseline.communitySlug || test.packId !== baseline.packId || test.format !== baseline.format)) {
      return { ok: false as const, status: 400, error: "field-comparison-scope" };
    }

    const inputs: FieldComparisonInput[] = [];
    for (const test of tests) {
      const frozen = fieldTests.frozenRules(test.id);
      if (!frozen) return { ok: false as const, status: 404, error: "field-test-not-found" };
      const report = fieldExperienceAnalytics(test, now);
      const startedRooms = new Set(fieldFeedback?.startedRoomCodes(test.id));
      const rooms = fieldTests.summarize(test, now).rooms;
      for (const room of rooms) {
        // These durable phases require a start. A generic stopped/canceled room can be a lobby.
        if (["active", "head_start", "seeking", "regroup", "finished", "abandoned", "void", "incomplete"].includes(room.phase)) {
          startedRooms.add(room.roomCode);
        }
      }
      const modesForRooms = (codes: Set<string>): RulebookPlayMode[] =>
        [...new Set<RulebookPlayMode>(rooms.filter(room => codes.has(room.roomCode)).map(room => room.capacity === 1 ? "solo" : "group"))].sort();
      const checkInRooms = report.gameplay.state === "available" ? fieldMetrics?.checkInRoomCodes(test.id, now) : undefined;
      inputs.push({
        iteration: {
          testId: test.id, label: test.label, packVersion: test.version, iteration: test.iteration, snapshotHash: test.snapshotHash,
          stoppedAt: test.stoppedAt, modes: modesForRooms(startedRooms), plan: test.plan, notes: fieldTests.notes(test.id),
          ...(checkInRooms && { checkInModes: modesForRooms(new Set(checkInRooms)) }),
          participantCount: report.surveys.state === "available" ? report.surveys.eligibleParticipants : null,
        },
        report,
        surveyDefinition: test.surveyDefinition ?? 1,
        ...fieldComparisonSignatures(frozen.pack, frozen.snapshot),
      });
    }
    return { ok: true as const, comparison: compareFieldIterations(inputs) };
  }

  function appendFieldIterationNote(
    principal: string, testId: string, input: { id: string; kind: FieldIterationNote["kind"]; text: string }, now: number,
  ) {
    const managed = managedFieldTest(principal, testId);
    if (!managed.ok) return managed;
    if (managed.test.stoppedAt === null) return { ok: false as const, status: 409, error: "field-test-still-open" };
    const text = plainFieldNote(input.text);
    if (!text) return { ok: false as const, status: 400, error: "invalid-field-note" };
    const note = fieldTests.appendNote(testId, input.id, input.kind, text, now);
    return note ? { ok: true as const, note } : { ok: false as const, status: 409, error: "field-note-conflict" };
  }

  function deleteFieldMetrics(principal: string, testId: string, now: number) {
    const managed = managedFieldTest(principal, testId);
    if (!managed.ok) return managed;
    try {
      if (fieldMetrics) {
        fieldMetrics.remove(testId, now);
        return { ok: true as const };
      }
    } catch {
      // A failed deletion must not be acknowledged as successful.
    }
    return { ok: false as const, status: 503 as const, error: "field-metrics-unavailable" };
  }

  function recordFieldClientError(
    principal: string, roomCode: string, actionId: string, error: FieldTechnicalError, now: number,
  ): boolean {
    const session = liveRooms.get(roomCode);
    const credentialHash = digest(principal);
    const seatId = authorizedRoomSeat(session, credentialHash);
    if (!session?.pass.fieldTestId || session.match.outcome || !seatId) return false;
    if (!metricEvents || session.pass.fieldMetricsVersion !== 1) return true;
    const previous = fieldErrorTimes.get(session) ?? new Map<string, number>();
    if (now - (previous.get(seatId) ?? -Infinity) < 15_000) return true;
    previous.set(seatId, now);
    fieldErrorTimes.set(session, previous);
    metricEvents.clientError(session, seatId, credentialHash, actionId, error, now);
    return true;
  }

  function feedbackSeat(
    feedback: ReturnType<typeof createFieldFeedbackStore>, principal: string, roomCode: string, now: number,
  ) {
    const session = liveRooms.get(roomCode);
    const testId = session?.pass.fieldTestId ?? fieldTests.testIdForRoom(roomCode);
    if (!testId || session?.qa) return;
    const credentialHash = digest(principal);
    const scope = { testId, roomCode, participantId: fieldParticipantId(testId, credentialHash) };
    if (feedback.transferred(scope)) return;
    const seatId = authorizedRoomSeat(session, credentialHash);
    if (session && seatId) {
      if (session.format === "claim-the-city") syncClaimReadState(session, now);
      else syncSeekReadState(session, now);
      observeFieldFeedback(session, now);
    }
    const mine = feedback.mine(scope, false);
    const surveyAt = feedback.surveyAt(scope);
    mine.surveyEligible = typeof surveyAt === "number" &&
      (surveyAt > now - fieldFeedbackRetentionMs || Boolean(mine.survey.response));
    if (!seatId && !mine.surveyEligible && !mine.reports.length) return;
    const canReport = Boolean(seatId && session && !session.match.outcome &&
      session.pass.createdAt > now - fieldFeedbackRetentionMs);
    // A removed lobby guest can manage an existing report. A departed or archived starting seat can also survey.
    return { scope, session, seatId, mine, canReport };
  }

  function fieldFeedbackContextVisible(
    state: NonNullable<ReturnType<typeof feedbackSeat>>, context: FieldFeedbackContext, now: number,
  ): boolean {
    const { session, seatId } = state;
    if (!session || !seatId) return false;
    if (context.kind === "landmark") {
      const landmarks = session.format === "claim-the-city" ? session.match.pack.geography.landmarks
        : session.match.snapshot.pois;
      return landmarks.some(item => item.id === context.id);
    }
    if (session.format !== "claim-the-city") return false;
    return viewClaimEngineMatch(session.match, seatId, now).ownActiveAttempt?.challenge.id === context.id;
  }

  const fieldFeedbackUnavailable = { ok: false, status: 503, error: "feedback-unavailable" } as const;

  function readParticipantFieldFeedback(principal: string, roomCode: string, now: number) {
    if (!fieldFeedback) return fieldFeedbackUnavailable;
    fieldFeedback.prune(now, fieldTests.hasLobby);
    const state = feedbackSeat(fieldFeedback, principal, roomCode, now);
    if (!state) return { ok: false as const, status: 404, error: "room-not-found" };
    return { ok: true as const, feedback: state.mine };
  }

  function writeParticipantFieldFeedback(principal: string, roomCode: string, input:
    | { type: "report"; report: FieldFeedbackReportInput; revision: number; withdraw: boolean }
    | { type: "survey"; response?: FieldFeedbackSurveyInput; revision: number }, now: number,
  ) {
    if (!fieldFeedback) return fieldFeedbackUnavailable;
    fieldFeedback.prune(now, fieldTests.hasLobby);
    const state = feedbackSeat(fieldFeedback, principal, roomCode, now);
    if (!state) return { ok: false as const, status: 404, error: "room-not-found" };
    if (input.type === "survey" && !state.mine.surveyEligible) {
      return { ok: false as const, status: 409, error: "survey-not-available" };
    }
    if (input.type === "report") {
      const { reason, context } = input.report;
      const own = state.mine.reports.find(report =>
        report.reason === reason && report.context?.kind === context?.kind && report.context?.id === context?.id);
      if (!state.canReport && (!own || (own.withdrawn && !input.withdraw))) {
        return { ok: false as const, status: 409, error: "report-not-available" };
      }
      if (context && !own && !fieldFeedbackContextVisible(state, context, now)) {
        return { ok: false as const, status: 400, error: "feedback-context-unavailable" };
      }
    }
    const result = input.type === "report"
      ? fieldFeedback.setReport(state.scope, input.report, input.revision, input.withdraw, now)
      : fieldFeedback.setSurvey(state.scope, input.response, input.revision, now);
    if (result === "limit") return { ok: false as const, status: 409, error: "feedback-limit" };
    if (result === "stale") return { ok: false as const, status: 409, error: "feedback-stale" };
    return { ok: true as const, feedback: fieldFeedback.mine(state.scope, state.mine.surveyEligible) };
  }

  function readOrganizerFieldFeedback(principal: string, testId: string, now: number) {
    const managed = managedFieldTest(principal, testId);
    if (!managed.ok) return managed;
    if (!fieldFeedback) return fieldFeedbackUnavailable;
    fieldFeedback.prune(now, fieldTests.hasLobby);
    const { version, iteration, snapshotHash } = managed.test;
    return {
      ok: true as const,
      summary: fieldFeedback.summary({ testId, packVersion: version, iteration, snapshotHash }, fieldFeedback.eligibleParticipants(testId)),
    };
  }

  function openFieldRoom(
    principal: string,
    testId: string,
    hostName: string,
    now: number,
    requestedMode?: RulebookPlayMode,
  ): { ok: true; test: CommunityFieldTest; invitation: CommunityFieldInvite } | FieldTestFailure {
    return transact(() => {
      const result = managedFieldTest(principal, testId);
      if (!result.ok) return result;
      const { test } = result;
      if (test.stoppedAt !== null) return { ok: false, status: 409, error: "field-test-stopped" };
      const rules = fieldTests.frozenRules(testId);
      if (!rules) return { ok: false, status: 404, error: "field-test-not-found" };
      if (test.format !== "hide-and-seek" || !supportsRoomAdmission(rules)) {
        return { ok: false, status: 400, error: "pack-unavailable" };
      }
      const mode = requestedMode ?? test.modes[0];
      if (!test.modes.includes(mode)) return { ok: false, status: 400, error: "mode-unavailable" };
      const { packId, version } = test;
      const session = instantiateRoom({ packId, version, snapshot: rules.snapshot, pack: rules.pack },
        digest(principal), hostName, now, null, false, undefined, null, true, testId, test.metricsVersion);
      const invitation = fieldTests.issueInvite(session.pass.roomCode, now);
      return { ok: true, test: summarizeFieldTest(test, principal, now, session.pass.roomCode), invitation };
    });
  }

  function manageFieldInvite(
    principal: string,
    testId: string,
    roomCode: string,
    action: "renew" | "revoke",
    now: number,
  ): { ok: true; test: CommunityFieldTest; invitation?: CommunityFieldInvite } | FieldTestFailure {
    return transact(() => {
      const result = managedFieldTest(principal, testId);
      if (!result.ok) return result;
      const { test } = result;
      if (test.stoppedAt !== null) return { ok: false, status: 409, error: "field-test-stopped" };
      const code = normalizeRoomCode(roomCode);
      if (!fieldTests.roomCodes(testId).includes(code)) return { ok: false, status: 404, error: "field-room-not-found" };
      if (action === "revoke") {
        fieldTests.revokeInvite(code);
        return { ok: true, test: summarizeFieldTest(test, principal, now) };
      }
      if (liveRooms.get(code)?.match.phase !== "lobby") return { ok: false, status: 409, error: "field-room-closed" };
      const invitation = fieldTests.issueInvite(code, now);
      return { ok: true, test: summarizeFieldTest(test, principal, now), invitation };
    });
  }

  function stopFieldTest(principal: string, testId: string, now: number): FieldTestResult {
    return transact(() => {
      const result = managedFieldTest(principal, testId);
      if (!result.ok) return result;
      const { test } = result;
      if (test.stoppedAt !== null) return { ok: true, test: summarizeFieldTest(test, principal, now) };
      fieldTests.stop(testId, now);
      for (const code of fieldTests.roomCodes(testId)) {
        const session = liveRooms.get(code);
        if (session) stopFieldRoom(session, now);
      }
      return { ok: true, test: summarizeFieldTest({ ...test, stoppedAt: now }, principal, now) };
    });
  }

  function stopFieldRoom(session: LiveSession, now: number) {
    if (session.match.outcome) return;
    const { roomCode } = session.pass;
    // Publish the terminal room only after the stop is committed.
    const closed = deserializeLiveSession(structuredClone(serializeLiveSession(session)),
      session.match.pack, session.match.snapshot, new Map(session.photos));
    let stoppedByOrganizer: boolean;
    if (closed.format === "claim-the-city") {
      expireClaimEngineMatch(closed.match, now);
      stoppedByOrganizer = !closed.match.outcome;
      if (stoppedByOrganizer) cancelClaimEngineMatch(closed.match, now);
      closed.activity.observeClaim(closed.match, now);
    } else {
      expireSeekEngineMatch(closed.match, now);
      stoppedByOrganizer = !closed.match.outcome;
      if (stoppedByOrganizer) cancelSeekEngineMatch(closed.match, now);
      closed.activity.observeSeek(closed.match, closed.deck, now);
    }
    onCommit(() => liveRooms.set(roomCode, closed));
    persistLiveSession(closed, now, true);
    if (stoppedByOrganizer) fieldTests.updateRoom(roomCode, "stopped", 0);
  }

  function lobbyFieldInvite(token: string, now: number) {
    const invitation = fieldTests.invitation(token, now);
    if (!invitation) return;
    const session = liveRooms.get(invitation.roomCode);
    if (session?.pass.fieldTestId === invitation.testId && session.match.phase === "lobby") return invitation;
  }

  function previewFieldInvite(token: string, now: number): CommunityFieldInvitationPreview | undefined {
    const invitation = lobbyFieldInvite(token, now);
    if (!invitation) return;
    const test = fieldTests.get(invitation.testId);
    if (!test) return;
    const { title, label, format, readiness: { organizerContact, weatherPlan, stopPlan } } = test;
    return { title, label, format, organizerContact, weatherPlan, stopPlan,
      communityName: invitation.communityName, expiresAt: invitation.expiresAt,
      ...(test.metricsVersion ? { metricsVersion: test.metricsVersion } : {}) };
  }

  const productionOrder = db.prepare("SELECT merchant_scope FROM rulebook_production_orders WHERE order_id = ?");
  const reserveProductionOrder = db.prepare("INSERT INTO rulebook_production_orders VALUES (?, ?)");
  const insertPaymentException = db.prepare("INSERT OR IGNORE INTO rulebook_payment_exceptions VALUES (?, ?, ?, ?)");
  const heldProductionPayment = db.prepare(`SELECT 1 FROM rulebook_payment_exceptions
    WHERE order_id = ? AND reason IN ('provider-reversal', 'late-settlement', 'closed-order-settlement', 'product-ineligible', 'duplicate-purchase')`);
  const pendingProductionPurchase = db.prepare(`SELECT o.payload FROM rulebook_orders o
    JOIN rulebook_production_orders p USING (order_id)
    WHERE o.buyer_hash = ? AND o.pack_id = ? AND p.merchant_scope = ?
      AND json_extract(o.payload, '$.status') = 'pending' AND json_extract(o.payload, '$.expiresAt') > ?
    LIMIT 1`);
  const paymentReconciliation = createPaymentReconciliation(db, merchantScope);

  async function checkProductionPayment(orderId: string, operatorId: string, requestId: string,
    now: () => number, authorized: () => boolean) {
    if (!paymentReconciliation.order(orderId)) return { ok: false as const, status: 404, error: "order-not-found" };
    const previous = paymentReconciliation.existingAudit(orderId, operatorId, requestId);
    if (previous) return { ok: true as const, duplicate: true, observation: previous };
    let outcome: MidtransStatusResult | "unknown" | "unavailable";
    try {
      const status = await midtrans.fetchTransactionStatus(orderId);
      outcome = status.orderId === orderId && status.mode === "midtrans-production" ? status : "unavailable";
    } catch (error) {
      outcome = error instanceof MidtransOrderNotFound ? "unknown" : "unavailable";
    }
    const observedAt = now();
    if (!authorized()) return { ok: false as const, status: 403, error: "admin-required" };
    if (outcome === "unavailable") options.onPaymentReconciliationFailure?.();
    return transact(() => {
      // A retry may have committed while this request was waiting on Midtrans.
      const committed = paymentReconciliation.existingAudit(orderId, operatorId, requestId);
      if (committed) return { ok: true as const, duplicate: true, observation: committed };
      const order = paymentReconciliation.order(orderId);
      if (!order) return { ok: false as const, status: 404, error: "order-not-found" };
      const settlement = typeof outcome === "string" ? undefined : applyVerifiedOrderStatus(orderId, "Host", outcome, observedAt);
      const observation = paymentObservation(
        settlement?.ok ? settlement.order : order, observedAt, outcome, Boolean(settlement?.ok && !settlement.duplicate),
      );
      return { ok: true as const, ...paymentReconciliation.record(orderId, operatorId, requestId, observation) };
    });
  }

  function isProductionBuyer(credential: string): boolean {
    return credential.startsWith("user:") && Boolean(options.hasAccount?.(credential.slice(5)));
  }

  function approvedProductionProduct(rec: StoredRulebookRecord | undefined): boolean {
    return Boolean(productionPolicy && options.hasAccount?.(productionPolicy.sellerAccountId) && rec && !rec.isOfficial &&
      !rec.communitySlug && rec.ownerHash === productionSellerHash && rec.status === "published" && supportsRoomAdmission(rec) &&
      productionPolicy.products.some(product => product.packId === rec.packId && product.version === rec.version &&
        product.priceIdr === rec.pack.meta.priceIdr && product.priceIdr > 0));
  }

  async function createOrder(
    buyerCredential: string,
    packId: string,
    version: number,
    now: number,
    mode?: RulebookPlayMode,
    requestId?: string,
  ): Promise<{ ok: true; order: RulebookOrder } | { ok: false; error: string }> {
    const rec = getRecord(packId, version);
    if (rec && !supportsPaidCheckout(rec)) return { ok: false, error: "pack-unavailable" };

    if (production && (!requestId || !isProductionBuyer(buyerCredential))) return { ok: false, error: "auth-required" };
    const buyerHash = digest(buyerCredential);
    const orderId = requestId
      ? catalogOrderId(buyerHash, packId, version, mode, requestId, merchant)
      : `KRB-${now}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const pending = pendingOrders.get(orderId);
    if (pending) return pending;
    const cachedPending = pendingOrderRecords.get(orderId);
    if (!production && cachedPending && cachedPending.buyerHash === buyerHash && cachedPending.order.expiresAt > now) {
      return { ok: true, order: cachedPending.order };
    }
    const existing = getOrderStmt.get(orderId) as { payload: string; buyer_hash: string } | undefined;
    if (existing?.buyer_hash === buyerHash) {
      const order = JSON.parse(existing.payload) as RulebookOrder;
      if (production && order.status !== "settled" && (!approvedProductionProduct(rec) || now >= order.expiresAt)) {
        delete order.snapRedirectUrl;
        if (now >= order.expiresAt) order.status = "expired";
      }
      return { ok: true, order };
    }
    if (production && !approvedProductionProduct(rec)) return { ok: false, error: "checkout-unavailable" };
    if (!rec || rec.status !== "published") return { ok: false, error: "pack-unavailable" };
    if (rec.pack.meta.priceIdr <= 0) return { ok: false, error: "pack-is-free" };
    if (!isClaimTeamRulebook(rec.pack) && !supportsMode(rec.pack, mode)) return { ok: false, error: "mode-unavailable" };
    if (getEntitlementByOwnerPackStmt.get(buyerHash, packId)) {
      return { ok: false, error: "pack-already-owned" };
    }
    const task = createProviderOrder(rec as StoredRulebookRecord & { pack: HideSeekRulebookPack | ClaimTeamRulebookPack }, orderId, buyerHash, now, mode);
    pendingOrders.set(orderId, task);
    try {
      return await task;
    } finally {
      pendingOrders.delete(orderId);
    }
  }

  function viewCatalogOrder(credential: string, packId: string, version: number, mode: RulebookPlayMode, requestId: string) {
    const buyerHash = digest(credential);
    const orderId = catalogOrderId(buyerHash, packId, version, mode, requestId, merchant);
    const row = getOrderStmt.get(orderId) as { payload: string; buyer_hash: string } | undefined;
    return row?.buyer_hash === buyerHash ? JSON.parse(row.payload) as RulebookOrder : undefined;
  }

  async function createProviderOrder(
    rec: StoredRulebookRecord & { pack: HideSeekRulebookPack | ClaimTeamRulebookPack }, orderId: string, buyerHash: string, now: number, mode?: RulebookPlayMode,
  ): Promise<{ ok: true; order: RulebookOrder } | { ok: false; error: string }> {
    const gross = rec.pack.meta.priceIdr;
    const fee = production ? 0 : Math.round(gross * PLATFORM_FEE_RATE);
    const share = production ? 0 : gross - fee;
    const players: 1 | 2 = isClaimTeamRulebook(rec.pack)
      ? 2
      : (mode === "solo" || (rec.pack.session.minPlayers === 1 && rec.pack.session.maxPlayers === 1) ? 1 : 2);
    const isClaimTeam = isClaimTeamRulebook(rec.pack);
    const order: RulebookOrder = {
      orderId,
      packId: rec.packId,
      version: rec.version,
      title: rec.pack.meta.title,
      byline: rec.pack.meta.byline,
      players,
      ...(!isClaimTeam && mode ? { mode } : {}),
      currency: "IDR",
      grossAmountIdr: gross,
      platformFeeIdr: fee,
      creatorShareIdr: share,
      status: "pending",
      createdAt: now,
      expiresAt: now + ORDER_TTL_MS,
      checkoutReturnedAt: null,
      settledAt: null,
      passId: null,
      roomCode: null,
      earningsEntryId: null,
      paymentMode: midtrans.mode,
      sandbox: !production,
    };
    if (merchantScope) {
      const reservationError = transact(() => {
        if (!approvedProductionProduct(getRecord(rec.packId, rec.version))) return "checkout-unavailable";
        if (getEntitlementByOwnerPackStmt.get(buyerHash, rec.packId)) return "pack-already-owned";
        if (getOrderStmt.get(orderId) || pendingProductionPurchase.get(buyerHash, rec.packId, merchantScope, now)) return "payment-pending";
        upsertOrderStmt.run(orderId, buyerHash, rec.packId, rec.version, JSON.stringify(order));
        reserveProductionOrder.run(orderId, merchantScope);
      });
      if (reservationError) return { ok: false, error: reservationError };
    }

    try {
      const snap = await midtrans.createSnapTransaction({
        orderId, grossAmountIdr: gross, packId: rec.packId, version: rec.version, title: `${rec.pack.meta.title} v${rec.version}`,
      });
      if (snap.mode !== midtrans.mode) return { ok: false, error: "payment-provider-unavailable" };
      order.snapRedirectUrl = snap.redirectUrl;
    } catch {
      return { ok: false, error: "payment-provider-unavailable" };
    }

    return transact(() => {
      if (production) {
        const fresh = getOrderStmt.get(orderId) as { payload: string } | undefined;
        if (!fresh) return { ok: false as const, error: "order-not-found" };
        const stored = JSON.parse(fresh.payload) as RulebookOrder;
        if (stored.status !== "pending") return { ok: true as const, order: stored };
        if ((options.now?.() ?? now) >= stored.expiresAt) {
          return { ok: true as const, order: { ...stored, status: "expired" as const } };
        }
        if (!approvedProductionProduct(getRecord(rec.packId, rec.version))) {
          return { ok: true as const, order: stored };
        }
      }
      const encoded = JSON.stringify(order);
      upsertOrderStmt.run(orderId, buyerHash, rec.packId, rec.version, encoded);
      upsertPendingOrderStmt.run(orderId, buyerHash, order.expiresAt, encoded);
      onCommit(() => pendingOrderRecords.set(orderId, { buyerHash, order }));
      return { ok: true as const, order };
    });
  }

  async function settleVerifiedOrder(
    orderId: string,
    hostCredential: string | undefined,
    hostName: string,
    notification: Partial<MidtransNotificationPayload> | undefined,
    now: number,
  ): Promise<
    | {
        ok: true;
        duplicate: boolean;
        order: PackOrderSummary;
        pass?: RulebookRoomPass;
        entitlement?: RulebookEntitlementSummary;
      }
    | { ok: false; error: string }
  > {
    const row = getOrderStmt.get(orderId) as { payload: string; buyer_hash: string } | undefined;
    if (!row || (hostCredential !== undefined && digest(hostCredential) !== row.buyer_hash)) {
      return { ok: false, error: "order-not-found" };
    }
    const order = JSON.parse(row.payload) as RulebookOrder;
    const differentEnvironment = (order.paymentMode === "midtrans-production") !== production;
    if (differentEnvironment || (production && (productionOrder.get(orderId)?.merchant_scope !== merchantScope ||
        (hostCredential !== undefined && !isProductionBuyer(hostCredential))))) {
      return { ok: false, error: "order-not-found" };
    }
    if (production && notification && (notification.order_id !== orderId ||
        typeof notification.status_code !== "string" || !/^\d{3}$/.test(notification.status_code) ||
        typeof notification.gross_amount !== "string" || parseMidtransIdrAmount(notification.gross_amount) !== order.grossAmountIdr ||
        (notification.currency !== undefined && notification.currency !== "IDR"))) {
      return { ok: false, error: "invalid-notification" };
    }
    if (hostCredential === undefined || notification?.signature_key) {
      if (!notification?.signature_key || !midtrans.verifySignature({
        order_id: orderId,
        status_code: notification.status_code ?? "200",
        gross_amount: notification.gross_amount ?? `${order.grossAmountIdr}.00`,
        signature_key: notification.signature_key,
      })) return { ok: false, error: "invalid-signature" };
    }

    if (!production && order.status === "settled") {
      const passRow = getPassByOrderStmt.get(orderId) as { payload: string } | undefined;
      return {
        ok: true,
        duplicate: true,
        order,
        pass: passRow ? (JSON.parse(passRow.payload) as RulebookRoomPass) : undefined,
      };
    }
    // A disabled edition may replay an existing receipt above but cannot be newly fulfilled.
    const edition = getRecord(order.packId, order.version);
    if (!production && edition && !supportsPaidCheckout(edition)) return { ok: false, error: "pack-unavailable" };
    if (!production && now >= order.expiresAt) {
      transact(() => {
        order.status = "expired";
        upsertOrderStmt.run(orderId, row.buyer_hash, order.packId, order.version, JSON.stringify(order));
        deletePendingOrderStmt.run(orderId);
        onCommit(() => pendingOrderRecords.delete(orderId));
      });
      return { ok: false, error: "order-expired" };
    }

    if (!notification?.signature_key && isRecordedAdapter(midtrans) && notification?.transaction_status) {
      const parsedNotifAmount =
        notification.gross_amount !== undefined ? parseMidtransIdrAmount(notification.gross_amount) : undefined;
      midtrans.setOrderState(orderId, {
        transactionStatus: notification.transaction_status,
        statusCode: notification.status_code ?? "200",
        grossAmountIdr: parsedNotifAmount ?? order.grossAmountIdr,
        currency: notification.currency ?? "IDR",
      });
    }

    let status: Awaited<ReturnType<MidtransAdapter["fetchTransactionStatus"]>>;
    try {
      status = await midtrans.fetchTransactionStatus(orderId);
    } catch {
      options.onPaymentReconciliationFailure?.();
      return { ok: false, error: "payment-provider-unavailable" };
    }
    const confirmedAt = production ? (options.now?.() ?? now) : now;
    if (production && (status.orderId !== orderId || status.mode !== "midtrans-production")) {
      options.onPaymentReconciliationFailure?.();
      return { ok: false, error: "payment-provider-unavailable" };
    }
    return applyVerifiedOrderStatus(orderId, hostName, status, confirmedAt);
  }

  function applyVerifiedOrderStatus(orderId: string, hostName: string, status: MidtransStatusResult, confirmedAt: number) {
    return transact(() => {
      const freshRow = getOrderStmt.get(orderId) as { payload: string; buyer_hash: string } | undefined;
      if (!freshRow) return { ok: false as const, error: "order-not-found" };
      const freshOrder = JSON.parse(freshRow.payload) as RulebookOrder;
      const reversal = production && ["refund", "partial_refund", "chargeback", "partial_chargeback"].includes(status.transactionStatus);
      const amountOrCurrencyMismatch = status.grossAmountIdr !== freshOrder.grossAmountIdr || status.currency !== "IDR";
      if (amountOrCurrencyMismatch && !reversal) {
        options.onPaymentReconciliationFailure?.();
        if (production) insertPaymentException.run(orderId, "amount-or-currency-mismatch", status.transactionStatus, confirmedAt);
        return { ok: false as const, error: "amount-or-currency-mismatch" };
      }
      const isSettled = production
        ? acceptedProductionPayment(status)
        : status.transactionStatus === "settlement" ||
          (status.transactionStatus === "capture" && (status.fraudStatus === undefined || status.fraudStatus === "accept"));
      if (!production && !isSettled) return {
        ok: false as const,
        error: status.transactionStatus === "capture" ? "payment-review" : `payment-${status.transactionStatus}`,
      };
      const queueException = (reason: string) => {
        insertPaymentException.run(orderId, reason, status.transactionStatus, confirmedAt);
        return { ok: false as const, error: "payment-reconciliation-required" };
      };
      const closePendingOrder = () => {
        if (freshOrder.status !== "pending") return;
        freshOrder.status = "expired";
        delete freshOrder.snapRedirectUrl;
        upsertOrderStmt.run(orderId, freshRow.buyer_hash, freshOrder.packId, freshOrder.version, JSON.stringify(freshOrder));
        deletePendingOrderStmt.run(orderId);
        onCommit(() => pendingOrderRecords.delete(orderId));
      };
      if (reversal) {
        if (amountOrCurrencyMismatch) {
          options.onPaymentReconciliationFailure?.();
          insertPaymentException.run(orderId, "amount-or-currency-mismatch", status.transactionStatus, confirmedAt);
        }
        closePendingOrder();
        return queueException("provider-reversal");
      }
      if (freshOrder.status === "settled") {
        const passRow = getPassByOrderStmt.get(orderId) as { payload: string } | undefined;
        return {
          ok: true as const,
          duplicate: true,
          order: freshOrder,
          pass: passRow ? (JSON.parse(passRow.payload) as RulebookRoomPass) : undefined,
        };
      }
      const rec = getRecord(freshOrder.packId, freshOrder.version);
      if (production) {
        if (heldProductionPayment.get(orderId)) return { ok: false as const, error: "payment-reconciliation-required" };
        const pastDeadline = confirmedAt >= freshOrder.expiresAt;
        const providerClosed = ["cancel", "deny", "expire", "failure"].includes(status.transactionStatus);
        if (pastDeadline || providerClosed) closePendingOrder();
        if (isSettled) {
          if (pastDeadline) return queueException("late-settlement");
          if (freshOrder.status === "expired") return queueException("closed-order-settlement");
          if (!approvedProductionProduct(rec) || rec?.pack.meta.priceIdr !== freshOrder.grossAmountIdr) {
            closePendingOrder();
            return queueException("product-ineligible");
          }
          if (getEntitlementByOwnerPackStmt.get(freshRow.buyer_hash, freshOrder.packId)) {
            closePendingOrder();
            return queueException("duplicate-purchase");
          }
        } else {
          if (providerClosed && !pastDeadline) return { ok: false as const, error: `payment-${status.transactionStatus}` };
          if (freshOrder.status === "expired") return { ok: false as const, error: "order-expired" };
          const needsReview = ["capture", "settlement", "authorize"].includes(status.transactionStatus);
          return { ok: false as const, error: needsReview ? "payment-review" : `payment-${status.transactionStatus}` };
        }
      }
      if (!rec) return { ok: false as const, error: "pack-not-found" };
      if (!supportsPaidCheckout(rec)) return { ok: false as const, error: "pack-unavailable" };

      const existingEntitlement = (getEntitlementByOrderStmt.get(orderId) ??
        getEntitlementByOwnerPackStmt.get(freshRow.buyer_hash, rec.packId)) as EntitlementRow | undefined;
      let entitlementId = existingEntitlement?.entitlement_id;
      if (!entitlementId) {
        entitlementId = `ent-${randomBytes(6).toString("hex")}`;
        insertEntitlementStmt.run(
          entitlementId,
          rec.packId,
          orderId,
          freshRow.buyer_hash,
          confirmedAt,
        );
      }

      const isClaimTeam = isClaimTeamRulebook(rec.pack);
      const existingPassRow = isClaimTeam ? undefined : (getPassByOrderStmt.get(orderId) as { payload: string } | undefined);
      const pass = isClaimTeam
        ? undefined
        : existingPassRow
          ? (JSON.parse(existingPassRow.payload) as RulebookRoomPass)
          : instantiateRoom(
              rec as StoredRulebookRecord & { pack: HideSeekRulebookPack },
              freshRow.buyer_hash,
              hostName,
              confirmedAt,
              orderId,
              false,
              freshOrder.mode,
              entitlementId,
            ).pass;

      const existingEarningRow = getEarningByOrderStmt.get(orderId) as { payload: string } | undefined;
      const communityName = rec.communitySlug ? (communities.name(rec.communitySlug) ?? rec.pack.meta.byline) : undefined;
      const earning: PackEarningsEntry = existingEarningRow
        ? (JSON.parse(existingEarningRow.payload) as PackEarningsEntry)
        : {
            earningsEntryId: `earn-${randomBytes(4).toString("hex")}`,
            orderId,
            packId: rec.packId,
            version: rec.version,
            title: rec.pack.meta.title,
            byline: rec.pack.meta.byline,
            ...(rec.communitySlug ? { communitySlug: rec.communitySlug, communityName } : {}),
            currency: "IDR",
            grossAmountIdr: freshOrder.grossAmountIdr,
            platformFeeIdr: freshOrder.platformFeeIdr,
            creatorShareIdr: freshOrder.creatorShareIdr,
            settledAt: confirmedAt,
            paymentMode: midtrans.mode,
            sandbox: !production,
          };
      if (!existingEarningRow) {
        insertEarningStmt.run(earning.earningsEntryId, orderId, rec.packId, rec.version, JSON.stringify(earning));
      }

      freshOrder.status = "settled";
      freshOrder.settledAt = confirmedAt;
      if (production) delete freshOrder.snapRedirectUrl;
      freshOrder.passId = pass?.passId ?? null;
      freshOrder.roomCode = pass?.roomCode ?? null;
      freshOrder.earningsEntryId = earning.earningsEntryId;
      upsertOrderStmt.run(orderId, freshRow.buyer_hash, freshOrder.packId, freshOrder.version, JSON.stringify(freshOrder));
      deletePendingOrderStmt.run(orderId);
      onCommit(() => pendingOrderRecords.delete(orderId));
      const entitlement: RulebookEntitlementSummary = {
        packId: rec.packId,
        orderId,
        purchasedAt: existingEntitlement?.created_at ?? confirmedAt,
        activeRoomCode: pass?.roomCode ?? null,
      };
      return {
        ok: true as const,
        duplicate: false,
        order: freshOrder,
        pass,
        entitlement,
      };
    });
  }

  function migrateOwner(
    fromCredential: string,
    toCredential: string,
    now: number,
  ): { migrated: boolean; entitlements: number; drafts: number; recaps: number; rooms: number } {
    const fromHash = digest(fromCredential);
    const toHash = digest(toCredential);
    if (fromHash === toHash) {
      return { migrated: false, entitlements: 0, drafts: 0, recaps: 0, rooms: 0 };
    }
    return transact(() => {
      let entitlements = 0;
      const guestEntitlements = listEntitlementsByOwnerStmt.all(fromHash) as EntitlementRow[];
      for (const row of guestEntitlements) {
        const alreadyOwned = getEntitlementByOwnerPackStmt.get(toHash, row.pack_id) as EntitlementRow | undefined;
        if (alreadyOwned) {
          deleteEntitlementByIdStmt.run(row.entitlement_id);
        } else {
          transferEntitlementOwnerStmt.run(toHash, row.entitlement_id);
          entitlements += 1;
        }
      }

      let drafts = 0;
      const guestVersions = (listVersionsByOwnerStmt.all(fromHash) as { payload: string }[]).map(
        (row) => JSON.parse(row.payload) as StoredRulebookRecord,
      );
      for (const rec of guestVersions) {
        rec.ownerHash = toHash;
        saveRecord(rec);
        drafts += 1;
      }

      const migratedOrders = Number(migrateOrdersStmt.run(toHash, fromHash).changes);
      migratePendingOrdersStmt.run(toHash, fromHash);
      onCommit(() => {
        for (const [id, entry] of pendingOrderRecords) {
          if (entry.buyerHash === fromHash) {
            pendingOrderRecords.set(id, { ...entry, buyerHash: toHash });
          }
        }
      });

      const migratedRecaps = recaps.migrateParticipant(fromHash, toHash);

      let rooms = 0;
      const feedbackTests = new Set<string>();
      for (const session of liveRooms.values()) {
        const seats = session.match.seats;
        const alreadyInRoom = seats.some((s) => s.credentialHash === toHash);
        let roomChanged = false;
        for (const seat of seats) {
          if (seat.credentialHash !== fromHash) continue;
          if (session.pass.fieldTestId) feedbackTests.add(session.pass.fieldTestId);
          if (alreadyInRoom) continue;
          seat.credentialHash = toHash;
          roomChanged = true;
        }
        if (roomChanged) {
          persistLiveSession(session, now, false);
          rooms += 1;
        }
      }

      const migratedIds = (testId: string) => ({
        from: fieldParticipantId(testId, fromHash), to: fieldParticipantId(testId, toHash),
      });
      try {
        fieldFeedback?.reconcileParticipants(migratedIds, feedbackTests, now);
      } catch {
        // Account migration stays available if feedback storage fails.
      }
      try {
        fieldMetrics?.reconcileParticipants(migratedIds);
      } catch {
        // The metrics savepoint isolates failures from account migration.
      }
      const migrated = entitlements > 0 || drafts > 0 || migratedOrders > 0 || migratedRecaps > 0 || rooms > 0;
      return { migrated, entitlements, drafts, recaps: migratedRecaps, rooms };
    });
  }

  function normalizeRoomCode(raw: string): string {
    return raw.trim().replace(/\s+/g, "").toUpperCase();
  }

  function nextSeatId(seats: { seatId: string }[]): string {
    let maxNum = 0;
    for (const s of seats) {
      const match = /^seat-(\d+)$/.exec(s.seatId);
      if (match) {
        const num = Number(match[1]);
        if (Number.isSafeInteger(num) && num > maxNum) maxNum = num;
      }
    }
    return `seat-${maxNum + 1}`;
  }

  function joinRoom(
    roomCode: string,
    credential: string,
    name: string,
    now: number,
  ) {
    return assignRoomSeat(normalizeRoomCode(roomCode), credential, name, now);
  }

  function joinFieldTest(token: string, principal: string, name: string, now: number): ReturnType<typeof joinRoom> {
    const invitation = lobbyFieldInvite(token, now);
    if (!invitation) return { ok: false, error: "field-invite-unavailable" };
    return assignRoomSeat(invitation.roomCode, principal, name, now, invitation.testId);
  }

  function authorizedRoomSeat(session: LiveSession | undefined, credentialHash: string): string | undefined {
    if (!session) return undefined;
    if (session.format === "hide-and-seek") return findSeekEngineSeat(session.match, credentialHash);
    if (!session.pass.fieldTestId) return findClaimEngineSeat(session.match, credentialHash);
    const seat = session.match.seats.find(item => item.credentialHash === credentialHash);
    if (seat?.leftAt != null) return undefined;
    return seat?.seatId;
  }

  function assignRoomSeat(
    roomCode: string,
    credential: string,
    name: string,
    now: number,
    fieldTestId?: string,
  ):
    | { ok: true; format: RulebookFormat; roomCode: string; seatId: string; room: SeekEngineRoomView | ClaimEngineRoomView }
    | { ok: false; error: string } {
    const live = liveRooms.get(roomCode);
    if (!live || (fieldTestId && live.pass.fieldTestId !== fieldTestId)) {
      return { ok: false, error: fieldTestId ? "field-invite-unavailable" : "room-not-found" };
    }
    const credHash = digest(credential);
    const existingSeat = authorizedRoomSeat(live, credHash);
    if (!existingSeat && live.pass.fieldTestId && !fieldTestId) return { ok: false, error: "room-not-found" };
    const session = fieldTestId && !existingSeat
      ? deserializeLiveSession(structuredClone(serializeLiveSession(live)), live.match.pack, live.match.snapshot, new Map(live.photos))
      : live;
    const saveSeat = () => transact(() => {
      if (session !== live) onCommit(() => liveRooms.set(roomCode, session));
      persistLiveSession(session, now, true);
    });
    if (session.format === "claim-the-city") {
      if (existingSeat) {
        touchLiveRoom(roomCode, session);
        return {
          ok: true,
          format: "claim-the-city",
          roomCode: session.pass.roomCode,
          seatId: existingSeat,
          room: viewClaimEngineMatch(session.match, existingSeat, now),
        };
      }
      const assignedSeatId = nextSeatId(session.match.seats);
      const joined = joinClaimEngineMatch(session.match, { seatId: assignedSeatId, name, credentialHash: credHash });
      if (!joined.ok) return joined;
      saveSeat();
      touchLiveRoom(roomCode, session);
      return {
        ok: true,
        format: "claim-the-city",
        roomCode: session.pass.roomCode,
        seatId: assignedSeatId,
        room: viewClaimEngineMatch(session.match, assignedSeatId, now),
      };
    }
    if (existingSeat) {
      touchLiveRoom(roomCode, session);
      return {
        ok: true,
        format: "hide-and-seek",
        roomCode: session.pass.roomCode,
        seatId: existingSeat,
        room: viewSeekEngineMatch(session.match, existingSeat, now),
      };
    }
    const assignedSeatId = nextSeatId(session.match.seats);
    const joined = joinSeekEngineMatch(session.match, { seatId: assignedSeatId, name, credentialHash: credHash });
    if (!joined.ok) return joined;
    saveSeat();
    touchLiveRoom(roomCode, session);
    return {
      ok: true,
      format: "hide-and-seek",
      roomCode: session.pass.roomCode,
      seatId: assignedSeatId,
      room: viewSeekEngineMatch(session.match, assignedSeatId, now),
    };
  }

  function actInRoom(
    roomCode: string,
    credential: string,
    action: SeekEngineAction | ClaimEngineAction,
    now: number,
    photo?: { id: string; bytes: Buffer },
  ): SeekEngineActionReply | ClaimEngineActionReply | { error: string } {
    const session = liveRooms.get(roomCode);
    if (!session) return { error: "room-not-found" };
    const credHash = digest(credential);
    if (session.format === "claim-the-city") {
      const seatId = authorizedRoomSeat(session, credHash);
      if (!seatId) return { error: "not-a-member" };
      const claimAction = action as ClaimEngineAction;
      const photoId = claimAction.type === "submit-challenge" || claimAction.type === "submit-curse-photo"
        ? claimAction.photoId : undefined;
      const replay = session.match.appliedActions.has(`${seatId}:${claimAction.actionId}`);
      if (!replay && photoId !== undefined && photoId !== photo?.id) return { error: "photo-required" };
      return transact(() => {
        const exp = expireClaimEngineMatch(session.match, now);
        const reply = applyClaimEngineAction(session.match, seatId, claimAction, now);
        if (!replay) metricEvents?.action(session, seatId, credHash, claimAction.actionId, claimAction.type, reply,
          claimAction.type === "check-in-landmark" && Boolean(reply.room.ownActiveAttempt), now,
          claimAction.type === "check-in-landmark" ? claimAction.landmarkId : undefined);
        const actChanged = session.activity.observeClaim(session.match, now);
        const pending = pendingClaimPhotos(session);
        let photoChanged = false;
        if (!replay && !reply.error && photo && pending.has(photo.id)) {
          saveRoomPhoto(session, photo.id, photo.bytes, now);
          photoChanged = true;
        }
        if (pruneClaimPhotos(session, pending)) photoChanged = true;
        const recapChanged = captureCompletedMatch(session);
        if (!replay && !reply.error && claimAction.type === "leave" && !session.match.outcome) {
          const hadPos = session.seatPositions.delete(seatId);
          presenceMetaByRoom.get(roomCode)?.delete(seatId);
          if (hadPos) {
            const snapshotPositions = [...session.seatPositions.values()];
            onCommit(() => emitRoomEvent(roomCode, { type: "presence", positions: snapshotPositions, now }));
          }
        }
        if (
          !replay &&
          !reply.error &&
          claimAction.type === "check-in-landmark" &&
          !session.match.outcome &&
          session.match.phase === "active" &&
          effectiveOpponentTracking(session.match).mode !== "off"
        ) {
          const seat = session.match.seats.find((s) => s.seatId === seatId);
          const lmDef = session.match.pack.geography.landmarks.find((l) => l.id === claimAction.landmarkId);
          if (seat && lmDef) {
            session.seatPositions.set(seatId, {
              seatId: seat.seatId,
              name: seat.name,
              teamId: seat.teamId,
              latitude: lmDef.latitude,
              longitude: lmDef.longitude,
              at: now,
              source: "checkin",
              zoneId: lmDef.zoneId,
            });
            const snapshotPositions = [...session.seatPositions.values()];
            onCommit(() => emitRoomEvent(roomCode, { type: "presence", positions: snapshotPositions, now }));
          }
        }
        if ((!replay && !reply.error) || exp.changed || actChanged || photoChanged || recapChanged) {
          persistLiveSession(session, now, true);
        }
        if (session.match.outcome) {
          wipeClaimPresence(session, now);
        }
        const tracking = effectiveOpponentTracking(session.match);
        reply.room.opponentTracking = tracking;
        if (session.match.phase === "active" && !session.match.outcome && tracking.mode !== "off" &&
            (!session.pass.fieldTestId || claimAction.type !== "leave")) {
          reply.room.seatPositions = [...session.seatPositions.values()];
        }
        return reply;
      });
    }
    const seatId = findSeekEngineSeat(session.match, credHash);
    if (!seatId) return { error: "not-a-member" };
    const seekAction = action as SeekEngineAction;
    const replay = session.match.appliedActions.has(`${seatId}:${seekAction.actionId}`);
    if (!replay && seekAction.type === "answer-question" && seekAction.photoId && seekAction.photoId !== photo?.id) {
      return { error: "photo-required" };
    }
    return transact(() => {
      const deckExp = expireSeekDeckAndCurses(session.deck, session.match, now);
      const prevTurn = session.match.turnNumber;
      const roomExp = expireRoomPhotos(session, now);
      const attemptCount = session.match.foundCodeAttempts.length;
      const reply = applySeekEngineAction(session.match, seatId, seekAction, now);
      if (replay) {
        if (deckExp.changed || roomExp.changed || roomExp.photoChanged || roomExp.recapChanged) {
          persistLiveSession(session, now, true);
        }
        return reply;
      }
      metricEvents?.action(session, seatId, credHash, seekAction.actionId, seekAction.type, reply, false, now);
      let photoChanged = roomExp.photoChanged;
      for (const id of reply.purgedPhotoIds ?? []) {
        if (deleteRoomPhoto(session, id)) photoChanged = true;
      }
      if (!reply.error && photo) {
        saveRoomPhoto(session, photo.id, photo.bytes, now);
        photoChanged = true;
      }
      if (session.match.outcome && deleteAllRoomPhotos(session)) photoChanged = true;
      if (!reply.error && seekAction.type === "ask") {
        onSeekerQuestionAskedForCurses(session.deck, session.match, now);
      }
      if (!reply.error && reply.earnedDrawBatches?.length) {
        enqueueSeekDrawBatches(session.deck, session.match, reply.earnedDrawBatches, now);
      }
      if (session.match.turnNumber !== prevTurn) {
        session.deck = createSeekDeckState(session.match.pack);
      }
      const actChanged = session.activity.observeSeek(session.match, session.deck, now);
      const recapChanged = captureCompletedMatch(session);
      if (!reply.error || deckExp.changed || roomExp.changed || photoChanged || actChanged || roomExp.recapChanged || recapChanged) {
        persistLiveSession(session, now, true);
      } else if (seekAction.type === "submit-found-code" && reply.error === "invalid-found-code") {
        // Keep failed guesses and their action IDs across restart without notifying the hider.
        if (session.match.foundCodeAttempts.length || attemptCount) persistLiveSession(session, now, false);
      }
      return reply;
    });
  }

  function previewSeekQuestion(roomCode: string, credential: string, request: SeekMapPreviewRequest, now: number) {
    const session = liveRooms.get(roomCode);
    if (session?.format !== "hide-and-seek") return { error: "room-not-found" };
    const seatId = findSeekEngineSeat(session.match, digest(credential));
    if (!seatId) return { error: "not-a-member" };
    return previewSeekEngineQuestion(session.match, seatId, request, now);
  }

  function roomTime(roomCode: string, now: number): number {
    const session = liveRooms.get(roomCode);
    if (session?.format === "hide-and-seek" && session.playtest) {
      const { clock, speed } = session.playtest;
      if (clock.paused) return clock.gameAt;
      return clock.gameAt + Math.max(0, now - clock.wallAt) * speed;
    }
    return now + (session?.qa?.offsetMs ?? 0);
  }

  function isDraftPlaytestRoom(roomCode: string): boolean {
    return Boolean(liveRooms.get(roomCode)?.pass.draftPlaytest);
  }

  function isSeekSimulatedRoom(roomCode: string): boolean {
    if (!options.allowSimulatedLocation) return false;
    const session = liveRooms.get(roomCode);
    return Boolean(session && session.format === "hide-and-seek" && !session.pass.draftPlaytest && !session.pass.fieldTestId);
  }

  function isQaRoom(roomCode: string): boolean {
    if (isSeekSimulatedRoom(roomCode)) return false;
    const session = liveRooms.get(roomCode);
    return Boolean(session?.qa || (session?.format === "hide-and-seek" && session.playtest));
  }

  function isPlaytestVirtualRoom(roomCode: string): boolean {
    const session = liveRooms.get(roomCode);
    if (!session || !session.pass.draftPlaytest || session.pass.fieldTestId) return false;
    return Boolean(session.qa || (session.format === "hide-and-seek" && session.playtest));
  }

  function isPlaytestSandboxRoom(roomCode: string): boolean {
    const session = liveRooms.get(roomCode);
    if (!session || !isPlaytestVirtualRoom(roomCode)) return false;
    if (session.format === "hide-and-seek") {
      return (session.playtest?.mode ?? "sandbox") === "sandbox";
    }
    return Boolean(session.qa);
  }

  function qaLocation(roomCode: string, credential: string, locationId: string, now: number): LocationFix | undefined {
    const session = liveRooms.get(roomCode);
    if (!session || (!isPlaytestVirtualRoom(roomCode) && !isSeekSimulatedRoom(roomCode))) return undefined;
    const credHash = digest(credential);
    if (session.format === "claim-the-city") {
      if (!authorizedRoomSeat(session, credHash)) return undefined;
      const { match } = session;
      const point = [match.snapshot.startPoint, ...match.pack.geography.landmarks].find(
        (checkpoint) => checkpoint.id === locationId,
      );
      return point ? { latitude: point.latitude, longitude: point.longitude, accuracy: 10, timestamp: now } : undefined;
    }
    if (!findSeekEngineSeat(session.match, credHash)) return undefined;
    const { match } = session;
    const point = [match.regroupPoint, match.turnStartPoint, match.snapshot.startPoint, ...match.snapshot.stations]
      .find(checkpoint => checkpoint?.id === locationId);
    return point ? { latitude: point.latitude, longitude: point.longitude, accuracy: 10, timestamp: now } : undefined;
  }

  function ensureSeekPlaytestState(session: LiveSeekSession, now: number): SeekPlaytestState {
    if (!session.playtest) {
      const offsetMs = session.qa?.offsetMs ?? 0;
      session.playtest = {
        mode: "sandbox",
        speed: 1,
        clock: { gameAt: now + offsetMs, wallAt: now, paused: false },
        audit: [],
        appliedControls: new Set(session.qa?.advances ?? []),
        stats: { cardActivations: 0, cursesApplied: 0 },
      };
    }
    return session.playtest;
  }

  function applySeekSandboxControl(
    roomCode: string,
    credential: string,
    actionId: string,
    action: SeekSandboxAction,
    expectedDeadline: unknown,
    now: number,
  ): { ok: true } | { error: string } {
    const session = liveRooms.get(roomCode);
    const virtualRoom = isPlaytestVirtualRoom(roomCode);
    const clockSkipOnly = !virtualRoom && isSeekSimulatedRoom(roomCode);
    if (!session || session.format !== "hide-and-seek" || (!virtualRoom && !clockSkipOnly)) {
      return { error: "qa-room-required" };
    }
    if (clockSkipOnly && action.type !== "advance" && action.type !== "phase-end") {
      return { error: "qa-sandbox-only" };
    }
    const playtest = ensureSeekPlaytestState(session, now);
    if (playtest.mode !== "sandbox") return { error: "qa-sandbox-only" };
    const { match } = session;
    const seatId = findSeekEngineSeat(match, digest(credential));
    if (!match.seats.some((seat) => seat.isHost && seat.seatId === seatId)) return { error: "qa-host-only" };
    if (playtest.appliedControls.has(actionId)) return { ok: true };

    return transact(() => {
      const current = roomTime(roomCode, now);
      const beforeRoom = expireRoomPhotos(session, current);
      const beforeDeck = expireSeekDeckAndCurses(session.deck, match, current);
      const persistIfBeforeChanged = () => {
        if (beforeRoom.changed || beforeRoom.photoChanged || beforeRoom.recapChanged || beforeDeck.changed) {
          persistLiveSession(session, current, true);
        }
      };

      if (action.type === "pause") {
        if (playtest.clock.paused) {
          playtest.appliedControls.add(actionId);
          return { ok: true };
        }
        playtest.clock = { gameAt: current, wallAt: now, paused: true };
        playtest.appliedControls.add(actionId);
        playtest.audit.push({ actionId, action, gameAt: current, resultingGameAt: current });
        persistLiveSession(session, current, true);
        return { ok: true };
      }

      if (action.type === "resume") {
        if (!playtest.clock.paused) {
          playtest.appliedControls.add(actionId);
          return { ok: true };
        }
        playtest.clock = { gameAt: current, wallAt: now, paused: false };
        playtest.appliedControls.add(actionId);
        playtest.audit.push({ actionId, action, gameAt: current, resultingGameAt: current });
        persistLiveSession(session, current, true);
        return { ok: true };
      }

      if (action.type === "grant-card") {
        if ((match.phase !== "head_start" && match.phase !== "seeking") || match.outcome) {
          persistIfBeforeChanged();
          return { error: "sandbox-turn-required" };
        }
        const index = session.deck.drawPile.findIndex((card) => card.instanceId === action.instanceId);
        if (index < 0) {
          persistIfBeforeChanged();
          return { error: "card-not-in-draw-pile" };
        }
        const [granted] = session.deck.drawPile.splice(index, 1);
        session.deck.hand.push(granted);
        playtest.appliedControls.add(actionId);
        playtest.audit.push({ actionId, action, gameAt: current, resultingGameAt: current });
        session.activity.observeSeek(match, session.deck, current);
        persistLiveSession(session, current, true);
        return { ok: true };
      }

      if (match.phaseEndsAt === null) {
        persistIfBeforeChanged();
        return { error: "qa-no-active-clock" };
      }
      if (action.type === "phase-end" && expectedDeadline !== undefined && expectedDeadline !== match.phaseEndsAt) {
        persistIfBeforeChanged();
        return { error: "qa-deadline-changed" };
      }
      const delta = action.type === "phase-end"
        ? Math.max(0, match.phaseEndsAt - current)
        : action.durationMs;
      const advanced = current + delta;
      playtest.clock = { gameAt: advanced, wallAt: now, paused: playtest.clock.paused };
      if (session.qa) {
        session.qa.offsetMs = advanced - now;
        session.qa.advances.add(actionId);
      }
      playtest.appliedControls.add(actionId);
      playtest.audit.push({ actionId, action, gameAt: current, resultingGameAt: advanced });
      expireRoomPhotos(session, advanced);
      expireSeekDeckAndCurses(session.deck, match, advanced);
      session.activity.observeSeek(match, session.deck, advanced);
      captureCompletedMatch(session);
      persistLiveSession(session, advanced, true);
      return { ok: true };
    });
  }

  function advanceQaClock(
    roomCode: string,
    credential: string,
    actionId: string,
    step: "minute" | "five-minutes" | "phase-end",
    expectedDeadline: unknown,
    now: number,
  ) {
    const session = liveRooms.get(roomCode);
    if (!session || (!isPlaytestVirtualRoom(roomCode) && !isSeekSimulatedRoom(roomCode))) {
      return { error: "qa-room-required" };
    }
    if (session.format === "hide-and-seek") {
      const action: SeekSandboxAction = step === "phase-end"
        ? { type: "phase-end" }
        : { type: "advance", durationMs: step === "minute" ? 60_000 : 300_000 };
      return applySeekSandboxControl(roomCode, credential, actionId, action, expectedDeadline, now);
    }
    const { qa } = session;
    if (!qa) return { error: "qa-room-required" };
    const { match } = session;
    const seatId = findClaimEngineSeat(match, digest(credential));
    if (!match.seats.some((seat) => seat.isHost && seat.seatId === seatId)) return { error: "qa-host-only" };
    if (qa.advances.has(actionId)) return { ok: true };
    return transact(() => {
      const current = now + qa.offsetMs;
      const beforeExp = expireClaimEngineMatch(match, current);
      if (match.deadline === null || match.phase !== "active") {
        if (beforeExp.changed) persistLiveSession(session, current, true);
        return { error: "qa-no-active-clock" };
      }
      if (step === "phase-end" && expectedDeadline !== match.deadline) {
        if (beforeExp.changed) persistLiveSession(session, current, true);
        return { error: "qa-deadline-changed" };
      }
      const delta = step === "phase-end" ? match.deadline - current : step === "minute" ? 60_000 : 300_000;
      qa.offsetMs += delta;
      qa.advances.add(actionId);
      const advanced = now + qa.offsetMs;
      expireClaimEngineMatch(match, advanced);
      const pending = pendingClaimPhotos(session);
      for (const id of [...session.photos.keys()]) {
        if (!pending.has(id)) deleteRoomPhoto(session, id);
      }
      session.activity.observeClaim(match, advanced);
      captureCompletedMatch(session);
      persistLiveSession(session, advanced, true);
      return { ok: true };
    });
  }

  function captureCompletedMatch(session: LiveSession): boolean {
    if (session.pass.draftPlaytest) return false;
    const { match } = session;
    if (session.recapSaved || !match.outcome || match.startedAt === null) return false;
    const first = match.seats[0];
    if (!first) return false;
    const recap = session.format === "claim-the-city"
      ? claimMatchRecap(viewClaimEngineMatch(session.match, first.seatId, match.outcome.at),
          new Map(session.match.pack.geography.landmarks.map(landmark => [landmark.id, landmark.name])))
      : seekMatchRecap(viewSeekEngineMatch(session.match, first.seatId, match.outcome.at), Boolean(session.qa || session.playtest));
    if (!recap) return false;
    recaps.save(recap, match.seats.map(seat => seat.credentialHash));
    session.recapSaved = true;
    return true;
  }

  function expireRoomPhotos(
    session: LiveSeekSession,
    now: number,
  ): { changed: boolean; photoChanged: boolean; recapChanged: boolean } {
    const { changed, purgedPhotoIds } = expireSeekEngineMatch(session.match, now);
    let photoChanged = false;
    for (const id of purgedPhotoIds) {
      if (deleteRoomPhoto(session, id)) photoChanged = true;
    }
    if (session.match.outcome && deleteAllRoomPhotos(session)) photoChanged = true;
    const actChanged = session.activity.observeSeek(session.match, session.deck, now);
    const recapChanged = captureCompletedMatch(session);
    return { changed: changed || actChanged, photoChanged, recapChanged };
  }

  function syncClaimReadState(session: LiveClaimSession, now: number): boolean {
    const exp = expireClaimEngineMatch(session.match, now);
    const pending = pendingClaimPhotos(session);
    const stalePhotos = [...session.photos.keys()].filter((id) => !pending.has(id));
    const needsRecap =
      !session.pass.draftPlaytest && !session.recapSaved && Boolean(session.match.outcome) && session.match.startedAt !== null;
    const actChanged = session.activity.observeClaim(session.match, now);
    if (!exp.changed && stalePhotos.length === 0 && !needsRecap && !actChanged) return false;
    transact(() => {
      for (const id of stalePhotos) deleteRoomPhoto(session, id);
      captureCompletedMatch(session);
      persistLiveSession(session, now, true);
    });
    return true;
  }

  function syncSeekReadState(session: LiveSeekSession, now: number): boolean {
    const matchExp = expireSeekEngineMatch(session.match, now);
    const deckExp = expireSeekDeckAndCurses(session.deck, session.match, now);
    const actChanged = session.activity.observeSeek(session.match, session.deck, now);
    const shouldPurgeAll = Boolean(session.match.outcome) && session.photos.size > 0;
    const needsRecap =
      !session.pass.draftPlaytest && !session.recapSaved && Boolean(session.match.outcome) && session.match.startedAt !== null;
    if (!matchExp.changed && matchExp.purgedPhotoIds.length === 0 && !deckExp.changed && !actChanged && !shouldPurgeAll && !needsRecap) {
      return false;
    }
    transact(() => {
      for (const id of matchExp.purgedPhotoIds) deleteRoomPhoto(session, id);
      if (shouldPurgeAll) deleteAllRoomPhotos(session);
      captureCompletedMatch(session);
      persistLiveSession(session, now, true);
    });
    return true;
  }

  async function answerSeekPhoto(
    roomCode: string, credential: string, questionId: string, actionId: string, encoded: string, now: () => number,
  ) {
    const session = liveRooms.get(roomCode);
    if (!session || session.format !== "hide-and-seek") return { error: "room-not-found" };
    const seatId = findSeekEngineSeat(session.match, digest(credential));
    if (!seatId || seatId !== activeHiderSeatId(session.match)) return { error: "hider-only" };
    const question = session.match.questions.find(q => q.id === questionId && q.family === "photo");
    if (!question) return { error: "question-closed" };
    const action: SeekEngineAction = { type: "answer-question", actionId, questionId, photoId: questionId };
    if (session.match.appliedActions.has(`${seatId}:${actionId}`)) return actInRoom(roomCode, credential, action, now());
    if (question.status !== "pending" || question.deadline <= now()) return { error: "question-closed" };
    let bytes: Buffer;
    try {
      bytes = await sanitizeSeekPhoto(encoded);
    } catch {
      return { error: "invalid-photo" };
    }
    if (session.match.questions.find(q => q.id === questionId) !== question || question.status !== "pending") {
      if (session.match.appliedActions.has(`${seatId}:${actionId}`)) return actInRoom(roomCode, credential, action, now());
      return { error: "question-closed" };
    }
    return actInRoom(roomCode, credential, action, now(), { id: questionId, bytes });
  }

  function pendingClaimPhotos(session: LiveClaimSession) {
    const { match } = session;
    if (match.phase !== "active") return new Set<string>();
    return new Set([
      ...Object.values(match.activeAttemptsBySeat).flatMap(attempt => attempt?.pendingPhoto ? [attempt.pendingPhoto.photoId] : []),
      ...match.deck.activeCurses.flatMap(curse => curse.pendingPhoto ? [curse.pendingPhoto.photoId] : []),
    ]);
  }

  function pruneClaimPhotos(session: LiveClaimSession, pending = pendingClaimPhotos(session)): boolean {
    let changed = false;
    for (const id of [...session.photos.keys()]) {
      if (!pending.has(id) && deleteRoomPhoto(session, id)) changed = true;
    }
    return changed;
  }

  async function submitClaimPhoto(
    roomCode: string, credential: string, actionId: string, encoded: string,
    target: { landmarkId: string } | { curseInstanceId: string }, now: () => number,
  ) {
    const session = liveRooms.get(roomCode);
    if (!session || session.format !== "claim-the-city") return { error: "room-not-found" };
    const seatId = authorizedRoomSeat(session, digest(credential));
    if (!seatId) return { error: "not-a-member" };
    const photoId = randomUUID();
    const action: ClaimEngineAction = "landmarkId" in target
      ? { type: "submit-challenge", actionId, photoId, landmarkId: target.landmarkId }
      : { type: "submit-curse-photo", actionId, photoId, curseInstanceId: target.curseInstanceId };
    if (session.match.appliedActions.has(`${seatId}:${actionId}`)) return actInRoom(roomCode, credential, action, now());
    let bytes: Buffer;
    try {
      bytes = await sanitizeSeekPhoto(encoded);
    } catch {
      return { error: "invalid-photo" };
    }
    return actInRoom(roomCode, credential, action, now(), { id: photoId, bytes });
  }

  function viewRoomPhoto(roomCode: string, credential: string, photoId: string, now: number) {
    const session = liveRooms.get(roomCode);
    if (!session) return undefined;
    if (session.format === "claim-the-city") {
      const seatId = authorizedRoomSeat(session, digest(credential));
      if (!seatId) return undefined;
      syncClaimReadState(session, now);
      if (!session.photos.has(photoId)) return undefined;
      const room = viewClaimEngineMatch(session.match, seatId, now);
      const eligible = room.pendingRivalPhotoReviews.some(review => review.photoId === photoId) ||
        room.activeCurses.some(curse => curse.casterSeatId === seatId && curse.pendingPhoto?.photoId === photoId);
      return eligible ? session.photos.get(photoId) : undefined;
    }
    if (!findSeekEngineSeat(session.match, digest(credential))) return undefined;
    syncSeekReadState(session, now);
    return session.photos.get(photoId);
  }

  function playCardInRoom(
    roomCode: string,
    credential: string,
    params: PlaySeekCardParams,
    now: number,
    actionId?: string,
  ): { ok: boolean; error?: string; [key: string]: unknown } {
    const session = liveRooms.get(roomCode);
    if (!session || session.format !== "hide-and-seek") return { ok: false, error: "room-not-found" };
    const seatId = findSeekEngineSeat(session.match, digest(credential));
    if (!seatId || seatId !== activeHiderSeatId(session.match)) {
      return { ok: false, error: "hider-only" };
    }
    const dedupKey = actionId && actionId.length > 0 && actionId.length <= 100
      ? `${seatId}:${session.match.turnNumber}:play-card:${actionId}`
      : undefined;
    if (dedupKey) {
      const cached = session.appliedDeckActions.get(dedupKey);
      if (cached) return cached;
    }
    return transact(() => {
      const roomExp = expireRoomPhotos(session, now);
      const deckExp = expireSeekDeckAndCurses(session.deck, session.match, now);
      const cursesBefore = session.deck.activeCurses.length;
      const result = playSeekDeckCard(session.deck, session.match, params, now);
      if (result.ok && session.playtest) {
        session.playtest.stats.cardActivations++;
        if (session.deck.activeCurses.length > cursesBefore) {
          session.playtest.stats.cursesApplied += session.deck.activeCurses.length - cursesBefore;
        }
      }
      const actChanged = session.activity.observeSeek(session.match, session.deck, now);
      if (dedupKey && result.ok) session.appliedDeckActions.set(dedupKey, result);
      if (result.ok || roomExp.changed || roomExp.photoChanged || roomExp.recapChanged || deckExp.changed || actChanged) {
        persistLiveSession(session, now, true);
      }
      return result;
    });
  }

  function deckActionInRoom(
    roomCode: string,
    credential: string,
    action: Record<string, unknown>,
    now: number,
  ): { ok: boolean; error?: string; [key: string]: unknown } {
    const session = liveRooms.get(roomCode);
    if (!session || session.format !== "hide-and-seek") return { ok: false, error: "room-not-found" };
    const seatId = findSeekEngineSeat(session.match, digest(credential));
    if (!seatId) return { ok: false, error: "not-a-member" };
    const isHider = seatId === activeHiderSeatId(session.match);
    const kind = String(action.kind ?? "");
    const actionId = typeof action.actionId === "string" && action.actionId.length > 0 && action.actionId.length <= 100
      ? action.actionId : undefined;
    const dedupKey = actionId ? `${seatId}:${session.match.turnNumber}:deck:${kind}:${actionId}` : undefined;
    if (dedupKey) {
      const cached = session.appliedDeckActions.get(dedupKey);
      if (cached) return cached;
    }
    const runDeckAction = (fn: () => { ok: boolean; error?: string; [key: string]: unknown }) => transact(() => {
      const roomExp = expireRoomPhotos(session, now);
      const deckExp = expireSeekDeckAndCurses(session.deck, session.match, now);
      const res = fn();
      const actChanged = session.activity.observeSeek(session.match, session.deck, now);
      if (dedupKey && res.ok) session.appliedDeckActions.set(dedupKey, res);
      if (res.ok || roomExp.changed || roomExp.photoChanged || roomExp.recapChanged || deckExp.changed || actChanged) {
        persistLiveSession(session, now, true);
      }
      return res;
    });
    if (kind === "choose-draw") {
      if (!isHider) return { ok: false, error: "hider-only" };
      const keepInstanceIds = Array.isArray(action.keepInstanceIds) ? action.keepInstanceIds.map(String) : [];
      const discardInstanceIds = Array.isArray(action.discardInstanceIds) ? action.discardInstanceIds.map(String) : undefined;
      return runDeckAction(() => chooseSeekDrawCards(session.deck, session.match, { keepInstanceIds, discardInstanceIds }, now));
    }
    if (kind === "review-curse-photo") {
      if (!isHider) return { ok: false, error: "hider-only" };
      return runDeckAction(() => reviewCursePhotoProof(
        session.deck,
        session.match,
        { curseInstanceId: String(action.curseInstanceId ?? ""), approve: Boolean(action.approve) },
        now,
      ));
    }
    if (kind === "clear-curse-gps") {
      if (isHider) return { ok: false, error: "seeker-only" };
      return runDeckAction(() => clearCurseByGpsDetour(
        session.deck,
        session.match,
        String(action.curseInstanceId ?? ""),
        action.fix as LocationFix,
        now,
      ));
    }
    if (kind === "submit-curse-photo") {
      if (isHider) return { ok: false, error: "seeker-only" };
      return runDeckAction(() => submitCursePhotoProof(
        session.deck,
        session.match,
        { curseInstanceId: String(action.curseInstanceId ?? ""), seatId, photoId: String(action.photoId ?? "") },
        now,
      ));
    }
    if (kind === "clear-curse-honor") {
      if (isHider) return { ok: false, error: "seeker-only" };
      return runDeckAction(() => clearCurseByHonorTask(session.deck, session.match, String(action.curseInstanceId ?? ""), now));
    }
    if (kind === "buyout-curse") {
      if (isHider) return { ok: false, error: "seeker-only" };
      return runDeckAction(() => buyoutSeekCurse(session.deck, session.match, String(action.curseInstanceId ?? ""), now));
    }
    return { ok: false, error: "unknown-deck-action" };
  }

  function touchLiveRoom(roomCode: string, session: LiveSession) {
    liveRooms.delete(roomCode);
    liveRooms.set(roomCode, session);
  }

  function viewRoomInvite(roomCode: string, credential: string): {
    status: "open" | "member" | "full" | "closed";
    format: RulebookFormat;
    title?: string;
    packId?: string;
  } | undefined {
    const session = liveRooms.get(roomCode);
    if (!session) {
      const pass = getPassByRoomCode(roomCode);
      if (!pass) return undefined;
      return {
        status: "closed",
        format: pass.format,
        ...(!pass.draftPlaytest && { packId: pass.packId, title: getRecord(pass.packId, pass.version)?.pack.meta.title }),
      };
    }
    const { format, match, pass } = session;
    const credHash = digest(credential);
    const seatId = session.format === "claim-the-city"
      ? authorizedRoomSeat(session, credHash)
      : findSeekEngineSeat(session.match, credHash);
    const edition = !pass.draftPlaytest || seatId ? { title: match.pack.meta.title, packId: pass.packId } : {};
    if (seatId) return { status: "member", format, ...edition };
    if (pass.fieldTestId) return undefined;
    if (match.phase !== "lobby") return { status: "closed", format, ...edition };
    if (match.seats.length >= pass.maxPlayers) return { status: "full", format, ...edition };
    return { status: "open", format, ...edition };
  }

  function viewRoom(
    roomCode: string,
    credential: string,
    now: number,
    options: { includeBoard?: boolean; actionId?: string } = {},
  ) {
    const includeBoard = options.includeBoard !== false;
    const session = liveRooms.get(roomCode);
    if (!session) return undefined;
    const seatId = authorizedRoomSeat(session, digest(credential));
    if (!seatId) return undefined;
    // Return only the caller's receipt status. The current projection supplies all game details.
    const actionId = options.actionId;
    const actionReceipt = (): { actionReceipt?: RulebookRoomActionReceipt } => {
      if (!actionId) return {};
      const engine = session.match.appliedActions.get(`${seatId}:${actionId}`);
      const deckAccepted = session.format === "hide-and-seek" &&
        [...session.appliedDeckActions.keys()].some(key => key.startsWith(`${seatId}:`) && key.endsWith(`:${actionId}`));
      return { actionReceipt: engine
        ? engine.error ? { outcome: "rejected", error: engine.error } : { outcome: "accepted" }
        : { outcome: deckAccepted ? "accepted" : "missing" } };
    };
    const fieldTest = session.pass.fieldTestId && fieldTests.get(session.pass.fieldTestId);
    const playtest = fieldTest ? {
      fieldPlaytest: true as const,
      ...(fieldTest.metricsVersion ? { metricsVersion: fieldTest.metricsVersion } : {}),
      draftPlaytest: true as const,
      fieldSafety: {
        organizerContact: fieldTest.readiness.organizerContact,
        weatherPlan: fieldTest.readiness.weatherPlan,
        stopPlan: fieldTest.readiness.stopPlan,
      },
    } : session.pass.draftPlaytest ? { draftPlaytest: true as const } : {};
    if (session.format === "claim-the-city") {
      touchLiveRoom(roomCode, session);
      syncClaimReadState(session, now);
      if (session.match.outcome) wipeClaimPresence(session, now);
      const room = viewClaimEngineMatch(session.match, seatId, now);
      const tracking = effectiveOpponentTracking(session.match);
      room.opponentTracking = tracking;
      if (session.match.phase === "active" && !session.match.outcome && tracking.mode !== "off") {
        room.seatPositions = [...session.seatPositions.values()];
      }
      return {
        format: "claim-the-city" as const,
        ...(session.qa ? { qa: true as const } : {}),
        ...playtest,
        stateRev: session.stateRev,
        room,
        ...actionReceipt(),
        activity: session.activity.viewClaim(room),
        ...(includeBoard
          ? {
              publicBoard: {
                startPoint: session.match.snapshot.startPoint,
                boundaryPolygon: session.match.snapshot.boundaryPolygon.map(({ latitude, longitude }) => ({ latitude, longitude })),
                ...(session.match.snapshot.claimZonePolygons?.length ? {
                  zonePolygons: session.match.snapshot.claimZonePolygons.map(({ zoneId, ring }) => ({
                    zoneId, ring: ring.map(({ latitude, longitude }) => ({ latitude, longitude })),
                  })),
                } : {}),
                checkInRadiusMeters: session.match.pack.geography.checkInRadiusMeters,
                maxGpsAccuracyMeters: session.match.pack.geography.maxGpsAccuracyMeters,
                landmarks: session.match.pack.geography.landmarks.map((l) => {
                  const poi = session.match.snapshot.pois.find(point =>
                    point.latitude === l.latitude && point.longitude === l.longitude &&
                    (point.category === "park" || point.category === "museum" || point.category === "monument"),
                  );
                  const category = l.osmCategory ?? poi?.category;
                  const mapCategory = category === "taman" || category === "park" ? "park" as const
                    : category === "museum" ? "museum" as const
                    : category === "monumen" || category === "monument" ? "monument" as const : undefined;
                  return {
                    id: l.id,
                    name: l.name,
                    zoneId: l.zoneId,
                    latitude: l.latitude,
                    longitude: l.longitude,
                    transitSummary: l.transitSummary,
                    accessNotes: l.accessNotes,
                    ...(mapCategory && { mapCategory }),
                  };
                }),
              },
            }
          : {}),
        pass: session.pass,
      };
    }
    touchLiveRoom(roomCode, session);
    syncSeekReadState(session, now);
    const room = viewSeekEngineMatch(session.match, seatId, now);
    const deck = viewSeekDeck(session.deck, room.role === "hider");
    const isHost = session.match.seats.some((seat) => seat.seatId === seatId && seat.isHost);
    let seekPlaytestView: SeekPlaytestView | undefined;
    if (isPlaytestVirtualRoom(roomCode)) {
      const mode: SeekPlaytestMode = session.playtest?.mode ?? "sandbox";
      const speed: SeekPlaytestSpeed = session.playtest?.speed ?? 1;
      const paused = Boolean(session.playtest?.clock.paused);
      seekPlaytestView = {
        mode,
        speed,
        paused,
        ...(mode === "sandbox" ? {
          audit: (session.playtest?.audit ?? []).map((entry) => ({ ...entry, action: { ...entry.action } })),
          ...(isHost ? {
            facilitator: {
              drawableCards: session.deck.drawPile.map((card) => ({
                instanceId: card.instanceId,
                cardId: card.cardId,
                title: card.title,
                category: card.category,
              })),
            },
          } : {}),
        } : {}),
      };
    }
    return {
      format: "hide-and-seek" as const,
      ...(session.qa ? { qa: true as const } : {}),
      ...playtest,
      ...(seekPlaytestView ? { playtest: seekPlaytestView } : {}),
      ...(isSeekSimulatedRoom(roomCode) ? { simulatedControls: true as const } : {}),
      stateRev: session.stateRev,
      room,
      deck,
      ...actionReceipt(),
      activity: session.activity.viewSeek(room, deck),
      ...(includeBoard
        ? {
            publicBoard: {
              startPoint: session.match.snapshot.startPoint,
              checkInRadiusMeters: session.match.pack.geography.checkInRadiusMeters,
              maxGpsAccuracyMeters: session.match.pack.geography.maxGpsAccuracyMeters,
              maxGpsFixAgeMs: session.match.pack.geography.maxGpsFixAgeMs,
              boundaryPolygon: session.match.snapshot.boundaryPolygon,
              pois: session.match.snapshot.pois.map(({ id, name }) => ({ id, name })),
              stations: session.match.snapshot.stations
                .filter((s) => s.eligibleHidingAnchor)
                .map((s) => ({
                  id: s.id,
                  name: s.name,
                  latitude: s.latitude,
                  longitude: s.longitude,
                  transitLines: s.transitLines,
                })),
            },
          }
        : {}),
      pass: session.pass,
    };
  }

  function updateClaimPresence(
    roomCode: string,
    credential: string,
    fix: LocationFix,
    now: number,
  ):
    | { ok: true; position: ClaimSeatPosition; broadcast: boolean; now: number }
    | { ok: false; status: 400 | 404 | 429; error: string; retryAfterMs?: number } {
    const session = liveRooms.get(roomCode);
    if (!session || session.format !== "claim-the-city") {
      return { ok: false, status: 404, error: "room-not-found" };
    }
    const credHash = digest(credential);
    const seatId = authorizedRoomSeat(session, credHash);
    if (!seatId) {
      return { ok: false, status: 404, error: "room-not-found" };
    }
    if (session.pass.fieldTestId && typeof fix === "object" && fix !== null && "qaLocationId" in fix) {
      return { ok: false, status: 400, error: "invalid-qa-location" };
    }
    syncClaimReadState(session, now);
    if (session.match.outcome || session.match.phase !== "active") {
      if (session.match.outcome) wipeClaimPresence(session, now);
      return { ok: false, status: 400, error: "room-not-active" };
    }
    const tracking = effectiveOpponentTracking(session.match);
    if (tracking.mode !== "periodic_gps") {
      return { ok: false, status: 400, error: "presence-disabled" };
    }
    const valid = verifyGpsFreshAndAccurate(fix, now, session.match.pack.geography);
    if (!valid.ok) {
      return { ok: false, status: 400, error: valid.error };
    }
    const seat = session.match.seats.find((s) => s.seatId === seatId);
    if (!seat) {
      return { ok: false, status: 404, error: "room-not-found" };
    }
    if (seat.leftAt != null) {
      return { ok: false, status: 400, error: "player-left" };
    }
    let roomMeta = presenceMetaByRoom.get(roomCode);
    if (!roomMeta) {
      roomMeta = new Map();
      presenceMetaByRoom.set(roomCode, roomMeta);
    }
    const prevMeta = roomMeta.get(seatId);
    if (prevMeta && now - prevMeta.lastPingAt < PRESENCE_MIN_PING_MS) {
      return {
        ok: false,
        status: 429,
        error: "presence-rate-limited",
        retryAfterMs: PRESENCE_MIN_PING_MS - (now - prevMeta.lastPingAt),
      };
    }

    const existing = session.seatPositions.get(seatId);
    const movedMeters = existing ? haversineMeters(existing, fix) : Infinity;
    const position: ClaimSeatPosition = {
      seatId: seat.seatId,
      name: seat.name,
      teamId: seat.teamId,
      latitude: fix.latitude,
      longitude: fix.longitude,
      at: now,
      source: "gps",
      zoneId: deriveNearestZoneId(session.match, fix),
    };
    session.seatPositions.set(seatId, position);

    const elapsedSinceBroadcast = prevMeta ? now - prevMeta.lastBroadcastAt : Infinity;
    const shouldBroadcast =
      !existing ||
      existing.source !== "gps" ||
      movedMeters >= PRESENCE_MIN_MOVE_METERS ||
      elapsedSinceBroadcast >= tracking.intervalMs;

    roomMeta.set(seatId, {
      lastPingAt: now,
      lastBroadcastAt: shouldBroadcast ? now : (prevMeta?.lastBroadcastAt ?? now),
    });

    if (shouldBroadcast) {
      emitRoomEvent(roomCode, {
        type: "presence",
        positions: [...session.seatPositions.values()],
        now,
      });
    }

    return { ok: true, position, broadcast: shouldBroadcast, now };
  }

  function listActiveRooms(credential: string, currentNow: number): ActiveRulebookRoomSummary[] {
    const credHash = digest(credential);
    const active: ActiveRulebookRoomSummary[] = [];
    for (const session of [...liveRooms.values()].reverse()) {
      if (session.pass.draftPlaytest) continue;
      const code = session.pass.roomCode;
      const ts = roomTime(code, currentNow);
      if (session.format === "claim-the-city") {
        const seatId = authorizedRoomSeat(session, credHash);
        if (!seatId) continue;
        syncClaimReadState(session, ts);
        const seat = session.match.seats.find((s) => s.seatId === seatId);
        if (!seat || seat.leftAt != null) continue;
        const room = viewClaimEngineMatch(session.match, seatId, ts);
        if ((room.phase !== "lobby" && room.phase !== "active") || room.outcome) continue;
        active.push({
          roomCode: room.code,
          format: "claim-the-city",
          packId: room.packMeta.packId,
          version: room.packMeta.version,
          title: room.packMeta.title,
          phase: room.phase,
          role: room.isSolo ? "solo" : "group",
          playerCount: room.seats.filter((s) => s.leftAt == null).length,
          maxPlayers: session.pass.maxPlayers,
        });
      } else {
        const seatId = findSeekEngineSeat(session.match, credHash);
        if (!seatId) continue;
        syncSeekReadState(session, ts);
        const room = viewSeekEngineMatch(session.match, seatId, ts);
        if (
          (room.phase !== "lobby" &&
            room.phase !== "head_start" &&
            room.phase !== "seeking" &&
            room.phase !== "regroup") ||
          room.outcome
        ) {
          continue;
        }
        active.push({
          roomCode: room.code,
          format: "hide-and-seek",
          packId: room.packMeta.packId,
          version: room.packMeta.version,
          title: room.packMeta.title,
          phase: room.phase,
          role: room.role,
          turnNumber: room.turnNumber,
          totalPlannedTurns: room.totalPlannedTurns,
          playerCount: room.seats.length,
          maxPlayers: session.pass.maxPlayers,
        });
      }
    }
    return active;
  }

  function subscribeRoom(
    roomCode: string,
    credential: string,
    now: number,
    onEvent: (event: RoomStreamEvent) => void,
    onClose?: () => void,
  ):
    | { ok: true; format: RulebookFormat; stateRev: number; now: number; presence?: ClaimPresenceEvent; unsubscribe: () => void }
    | { ok: false; error: "room-not-found" | "not-a-member" } {
    const session = liveRooms.get(roomCode);
    if (!session) return { ok: false, error: "room-not-found" };
    const credHash = digest(credential);
    const seatId = session.format === "claim-the-city"
      ? authorizedRoomSeat(session, credHash)
      : findSeekEngineSeat(session.match, credHash);
    if (!seatId) return { ok: false, error: "not-a-member" };
    const roomNow = roomTime(roomCode, now);
    if (session.format === "claim-the-city") syncClaimReadState(session, roomNow);
    else syncSeekReadState(session, roomNow);
    let subs = roomSubscribers.get(roomCode);
    if (!subs) {
      subs = new Set();
      roomSubscribers.set(roomCode, subs);
    }
    const entry = { credentialHash: credHash, onEvent, onClose };
    subs.add(entry);
    let removed = false;
    const unsubscribe = () => {
      if (removed) return;
      removed = true;
      const bucket = roomSubscribers.get(roomCode);
      if (!bucket) return;
      bucket.delete(entry);
      if (bucket.size === 0) roomSubscribers.delete(roomCode);
    };
    const presence: ClaimPresenceEvent | undefined =
      session.format === "claim-the-city" &&
      session.match.phase === "active" &&
      !session.match.outcome &&
      effectiveOpponentTracking(session.match).mode !== "off"
        ? { positions: [...session.seatPositions.values()], now: roomNow }
        : undefined;
    return { ok: true, format: session.format, stateRev: session.stateRev, now: roomNow, ...(presence ? { presence } : {}), unsubscribe };
  }

  async function seedGeoFromOfficialFixture(request: GeoSeedRequest): Promise<GeoSnapshot> {
    const baseSnapshot = officialSeekLoaded[officialSeekLoaded.length - 1]?.snapshot;
    if (!baseSnapshot) throw new Error("No official geo fixture loaded");
    const provider = createFixtureGeoSeedProvider(baseSnapshot);
    return seedAndFreezeGeoSnapshot(request, provider);
  }


  function hasFrozenClaimTeamRoom(packId: string, version: number): boolean {
    const rows = db.prepare("SELECT room_key FROM claim_team_rooms").all() as { room_key: string }[];
    return rows.some(row => {
      try {
        const parsed = JSON.parse(row.room_key) as unknown[];
        return Array.isArray(parsed) && parsed[0] === packId && parsed[1] === version;
      } catch {
        return false;
      }
    });
  }

  function seedOfficialClaimBundle(input: {
    mode: "preview" | "release";
    bundle: LoadedOfficialClaimBundle;
    organizerUserId?: string;
    dryRun?: boolean;
    env?: Record<string, string | undefined>;
  }):
    | { ok: true; status: "seeded" | "noop" | "dry-run"; packId: string; version: number; contentHash: string; targetStatus: "draft" | "published" }
    | { ok: false; error: string } {
    const { mode, bundle, organizerUserId, dryRun = false, env = process.env } = input;
    const { pack, snapshot, manifest } = bundle;
    const packId = pack.meta.packId;
    const version = pack.meta.version;
    if (OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(packId)) return { ok: false, error: "obsolete-dummy-claim-prohibited" };
    const validation = validateClaimTeamRulebook(pack, snapshot);
    if (!validation.ok) return { ok: false, error: "invalid-bundle" };
    const contentHash = computeOfficialBundleHash(pack, snapshot);
    if (manifest.contentHash !== contentHash || manifest.packId !== packId || manifest.version !== version) {
      return { ok: false, error: "bundle-hash-mismatch" };
    }

    const nowTs = (options.now ?? Date.now)();
    const existing = getRecord(packId, version);
    const existingHash = existing && isClaimTeamRulebook(existing.pack)
      ? computeOfficialBundleHash(existing.pack, existing.snapshot)
      : null;

    if (mode === "preview") {
      const nodeEnv = (env.NODE_ENV ?? "").toLowerCase();
      const kelanaEnv = (env.KELANA_ENV ?? "").toLowerCase();
      if (nodeEnv === "production" || kelanaEnv === "production" || kelanaEnv === "public") {
        return { ok: false, error: "production-preview-prohibited" };
      }
      const organizer = organizerUserId?.trim();
      if (!organizer) return { ok: false, error: "organizer-required" };
      if (options.hasAccount && !options.hasAccount(organizer)) return { ok: false, error: "organizer-not-found" };
      const ownerHash = digest(`user:${organizer}`);
      if (existing?.status === "published" || existing?.reviewNote?.startsWith("official-release:")) {
        return { ok: false, error: "immutable-release-exists" };
      }
      if (existing && existingHash !== contentHash && hasFrozenClaimTeamRoom(packId, version)) {
        return { ok: false, error: "frozen-room-exists" };
      }
      if (existing && existing.isOfficial && existing.status === "draft" && existing.ownerHash === ownerHash && existingHash === contentHash) {
        return { ok: true, status: "noop", packId, version, contentHash, targetStatus: "draft" };
      }
      if (dryRun) {
        return { ok: true, status: "dry-run", packId, version, contentHash, targetStatus: "draft" };
      }
      const rec: StoredRulebookRecord = {
        packId,
        version,
        format: "claim-the-city",
        isOfficial: true,
        status: "draft",
        ownerHash,
        pack: structuredClone(pack),
        snapshot: structuredClone(snapshot),
        updatedAt: nowTs,
        publishedAt: null,
        reviewNote: `official-preview:${manifest.stage}:${contentHash}`,
        pausedReason: null,
      };
      transact(() => {
        upsertVersionStmt.run(rec.packId, rec.version, rec.format, 1, rec.status, rec.ownerHash, JSON.stringify(rec));
      });
      return { ok: true, status: "seeded", packId, version, contentHash, targetStatus: "draft" };
    }

    const approval = manifest.releaseApproval;
    if (
      manifest.stage !== "approved-release" ||
      !approval ||
      approval.ownerApproved !== true ||
      approval.packId !== packId ||
      approval.version !== version ||
      approval.contentHash !== contentHash ||
      !approval.approvedAt?.trim() ||
      !approval.evidenceRef?.trim()
    ) {
      return { ok: false, error: "release-approval-missing" };
    }
    if (pack.meta.priceIdr !== 0 || pack.geography.landmarks.length === 0 ||
        pack.geography.landmarks.some(point => !point.challenge)) {
      return { ok: false, error: "claim-edition-not-ready-for-free-release" };
    }
    return transact(() => {
      const record = getRecord(packId, version);
      if (record?.reviewNote?.startsWith("official-release:") || record?.status === "published") {
        if (record.reviewNote !== `official-release:${contentHash}`) return { ok: false, error: "immutable-version-conflict" };
        if (record.status !== "published") return { ok: false, error: "edition-paused" };
        return { ok: true, status: "noop", packId, version, contentHash, targetStatus: "published" };
      }
      if (record) return { ok: false, error: "release-requires-new-version" };
      if (dryRun) return { ok: true, status: "dry-run", packId, version, contentHash, targetStatus: "published" };
      const released: StoredRulebookRecord = {
        packId, version, format: "claim-the-city", isOfficial: true, status: "published", ownerHash: "official",
        pack: structuredClone(pack), snapshot: structuredClone(snapshot), updatedAt: nowTs, publishedAt: nowTs,
        reviewNote: `official-release:${contentHash}`, pausedReason: null,
      };
      upsertVersionStmt.run(packId, version, released.format, 1, released.status, released.ownerHash, JSON.stringify(released));
      return { ok: true, status: "seeded", packId, version, contentHash, targetStatus: "published" };
    });
  }

  function seedOfficialClaimBundles(input: {
    mode: "preview" | "release";
    bundles: LoadedOfficialClaimBundle[];
    organizerUserId?: string;
    dryRun?: boolean;
    env?: Record<string, string | undefined>;
  }): {
    ok: boolean;
    error?: string;
    results: ReturnType<typeof seedOfficialClaimBundle>[];
  } {
    if (input.bundles.length === 0) {
      return { ok: false, error: "no-matching-bundles", results: [] };
    }
    return transact(() => {
      const preflight = input.bundles.map((bundle) =>
        seedOfficialClaimBundle({
          mode: input.mode,
          bundle,
          organizerUserId: input.organizerUserId,
          dryRun: true,
          env: input.env,
        }),
      );
      const firstError = preflight.find((r) => !r.ok);
      if (firstError && !firstError.ok) {
        return { ok: false, error: firstError.error, results: preflight };
      }
      if (input.dryRun) {
        return { ok: true, results: preflight };
      }
      const results = input.bundles.map((bundle) =>
        seedOfficialClaimBundle({
          mode: input.mode,
          bundle,
          organizerUserId: input.organizerUserId,
          dryRun: false,
          env: input.env,
        }),
      );
      const writeError = results.find((r) => !r.ok);
      if (writeError && !writeError.ok) {
        throw new Error(writeError.error);
      }
      return { ok: true, results };
    });
  }

  function setOfficialEditionAvailability(input: {
    packId: string;
    version: number;
    action: "pause" | "withdraw";
    reason: string;
  }): { ok: true; record: StoredRulebookRecord } | { ok: false; error: string } {
    const reason = input.reason.trim();
    if (!reason) return { ok: false, error: "reason-required" };
    const existing = getRecord(input.packId, input.version);
    if (!existing || !existing.isOfficial) return { ok: false, error: "not-found" };
    const updated: StoredRulebookRecord = {
      ...existing,
      status: "paused",
      pausedReason: `${input.action}:${reason}`,
      updatedAt: (options.now ?? Date.now)(),
    };
    transact(() => {
      upsertVersionStmt.run(updated.packId, updated.version, updated.format, 1, updated.status, updated.ownerHash, JSON.stringify(updated));
    });
    return { ok: true, record: updated };
  }

  function countProtectedReferences(packId: string, version: number): Record<string, number> {
    const counts: Record<string, number> = {};
    const add = (table: string, count: number) => { if (count > 0) counts[table] = count; };
    add("rulebook_review_audit", (db.prepare("SELECT COUNT(*) as c FROM rulebook_review_audit WHERE pack_id = ? AND version = ?").get(packId, version) as { c: number }).c);
    add("rulebook_orders", (db.prepare("SELECT COUNT(*) as c FROM rulebook_orders WHERE pack_id = ? AND version = ?").get(packId, version) as { c: number }).c);
    add("rulebook_earnings", (db.prepare("SELECT COUNT(*) as c FROM rulebook_earnings WHERE pack_id = ? AND version = ?").get(packId, version) as { c: number }).c);
    add("rulebook_entitlements", (db.prepare("SELECT COUNT(*) as c FROM rulebook_entitlements WHERE pack_id = ?").get(packId) as { c: number }).c);
    add("community_field_tests", (db.prepare("SELECT COUNT(*) as c FROM community_field_tests WHERE pack_id = ?").get(packId) as { c: number }).c);
    add("studio_guide_docs", (db.prepare("SELECT COUNT(*) as c FROM studio_guide_docs WHERE pack_id = ? AND version = ?").get(packId, version) as { c: number }).c);
    const passes = (db.prepare("SELECT payload FROM rulebook_passes").all() as { payload: string }[]).filter(r => {
      try { const p = JSON.parse(r.payload); return p.packId === packId && p.version === version; } catch { return false; }
    }).length;
    add("rulebook_passes", passes);
    const live = (db.prepare("SELECT payload FROM rulebook_live_rooms").all() as { payload: string }[]).filter(r => {
      try { const p = JSON.parse(r.payload); return p.pass?.packId === packId && p.pass?.version === version; } catch { return false; }
    }).length;
    add("rulebook_live_rooms", live);
    const pending = (db.prepare("SELECT payload FROM rulebook_pending_orders").all() as { payload: string }[]).filter(r => {
      try { const p = JSON.parse(r.payload); return p.packId === packId && p.version === version; } catch { return false; }
    }).length;
    add("rulebook_pending_orders", pending);
    const recapCount = (db.prepare("SELECT payload FROM rulebook_recaps").all() as { payload: string }[]).filter(r => {
      try { const p = JSON.parse(r.payload); return p.packId === packId && (p.editionVersion === version || p.version === version); } catch { return false; }
    }).length;
    add("rulebook_recaps", recapCount);
    if (hasFrozenClaimTeamRoom(packId, version)) add("claim_team_rooms", 1);
    return counts;
  }

  function cleanupObsoleteOfficialClaim(input: { dryRun?: boolean } = {}) {
    const dryRun = Boolean(input.dryRun);
    const placeholders = OBSOLETE_OFFICIAL_CLAIM_IDS.map(() => "?").join(", ");
    const matching = db
      .prepare(`SELECT pack_id, version, status, payload FROM rulebook_versions WHERE pack_id IN (${placeholders}) ORDER BY pack_id ASC, version ASC`)
      .all(...OBSOLETE_OFFICIAL_CLAIM_IDS) as { pack_id: string; version: number; status: string; payload: string }[];
    const beforeCount = matching.length;
    const deleted: { packId: string; version: number }[] = [];
    const withdrawn: { packId: string; version: number; protectedRefs: Record<string, number> }[] = [];

    transact(() => {
      const nowTs = (options.now ?? Date.now)();
      for (const row of matching) {
        const refs = countProtectedReferences(row.pack_id, row.version);
        if (Object.keys(refs).length === 0) {
          deleted.push({ packId: row.pack_id, version: row.version });
          if (!dryRun) {
            db.prepare("DELETE FROM rulebook_versions WHERE pack_id = ? AND version = ?").run(row.pack_id, row.version);
          }
        } else {
          withdrawn.push({ packId: row.pack_id, version: row.version, protectedRefs: refs });
          if (!dryRun && row.status !== "paused") {
            const parsed = JSON.parse(row.payload) as StoredRulebookRecord;
            const updated: StoredRulebookRecord = {
              ...parsed,
              status: "paused",
              pausedReason: "obsolete-dummy-claim-withdrawn",
              updatedAt: nowTs,
            };
            upsertVersionStmt.run(updated.packId, updated.version, updated.format, updated.isOfficial ? 1 : 0, updated.status, updated.ownerHash, JSON.stringify(updated));
          }
        }
      }
    });

    const afterCount = (db
      .prepare(`SELECT COUNT(*) as c FROM rulebook_versions WHERE pack_id IN (${placeholders})`)
      .get(...OBSOLETE_OFFICIAL_CLAIM_IDS) as { c: number }).c;

    return {
      ok: true as const,
      dryRun,
      allowlistedIds: [...OBSOLETE_OFFICIAL_CLAIM_IDS],
      beforeCount,
      afterCount,
      deleted,
      withdrawn,
    };
  }

  function getOfficialTabletopPreset(packId: string, version: number): OfficialClaimTabletopPreset | undefined {
    try {
      const bundles = loadVersionedOfficialClaimBundles(options.officialPacksDir);
      const match = bundles.find(bundle => bundle.manifest.packId === packId && bundle.manifest.version === version);
      return match?.manifest.tabletopPreset ? structuredClone(match.manifest.tabletopPreset) : undefined;
    } catch {
      return undefined;
    }
  }

  function listAuthorizedClaimPreviews(
    credential: string,
    env: NodeJS.ProcessEnv = process.env,
  ): ClaimTeamPreviewListing[] {
    const isProd = (env.NODE_ENV ?? "").toLowerCase() === "production" ||
      (env.KELANA_ENV ?? "").toLowerCase() === "production" ||
      (env.KELANA_ENV ?? "").toLowerCase() === "public";
    if (isProd || !credential.startsWith("user:")) return [];
    let bundles: LoadedOfficialClaimBundle[];
    try {
      bundles = loadVersionedOfficialClaimBundles(options.officialPacksDir);
    } catch {
      return [];
    }
    const bundleByKey = new Map<string, LoadedOfficialClaimBundle>();
    for (const bundle of bundles) {
      if (bundle.manifest.stage === "private-candidate" || bundle.manifest.stage === "synthetic-fixture") {
        bundleByKey.set(`${bundle.manifest.packId}@${bundle.manifest.version}`, bundle);
      }
    }
    const previews: ClaimTeamPreviewListing[] = [];
    const callerHash = digest(credential);
    for (const record of allRecords()) {
      if (!record.isOfficial || record.status !== "draft" || !isClaimTeamRulebook(record.pack)) continue;
      if (record.ownerHash !== callerHash) continue;
      const registered = bundleByKey.get(`${record.packId}@${record.version}`);
      if (!registered) continue;
      const stage = registered.manifest.stage;
      if (stage !== "private-candidate" && stage !== "synthetic-fixture") continue;
      const pack = record.pack;
      const primitives = new Set<string>();
      for (const lm of pack.geography.landmarks) {
        for (const step of lm.challenge?.steps ?? []) primitives.add(step.primitive);
      }
      previews.push({
        packId: record.packId,
        version: record.version,
        edition: registered.manifest.edition,
        stage,
        format: "claim-the-city",
        schemaVersion: "claim-city-rulebook-v2",
        isOfficial: true,
        zoneFree: true,
        teamMode: "teams",
        ownershipPolicy: pack.session.ownershipPolicy,
        startPolicy: pack.session.startPolicy,
        title: pack.meta.title,
        byline: pack.meta.byline,
        cityLabel: pack.meta.cityLabel,
        difficulty: pack.meta.difficulty,
        priceIdr: pack.meta.priceIdr,
        durationMinutes: Math.round(pack.session.durationMs / 60_000),
        durationMs: pack.session.durationMs,
        minTeams: pack.session.minTeams,
        maxTeams: pack.session.maxTeams,
        minTeamSize: pack.session.minTeamSize,
        maxTeamSize: pack.session.maxTeamSize,
        minPlayers: pack.session.minTeams * pack.session.minTeamSize,
        maxPlayers: pack.session.maxTeams * pack.session.maxTeamSize,
        checkInRadiusMeters: pack.geography.checkInRadiusMeters,
        allowedTransitModes: [...pack.geography.allowedTransitModes],
        startName: record.snapshot.startPoint.name,
        landmarkCount: pack.geography.landmarks.length,
        challengePrimitives: [...primitives].sort(),
        tacticalDeckSummary: { enabled: true, totalCards: claimTeamTacticalDeckSize(pack.session.tacticalDeckPreset), maxHandSize: CLAIM_TEAM_HAND_CAP },
        hasTabletopPreset: Boolean(registered.manifest.tabletopPreset),
        unverifiedLabel: stage === "synthetic-fixture"
          ? "Fikstur sintetis lokal · Hanya untuk uji otomatis"
          : "Kandidat privat · Belum terverifikasi lapangan",
        studioHref: "/?play=rulebook-studio",
        tabletopHref: `/?play=claim-tabletop&pack=${encodeURIComponent(record.packId)}&version=${record.version}`,
      });
    }
    return previews;
  }

  return {
    seedOfficialClaimBundle,
    seedOfficialClaimBundles,
    setOfficialEditionAvailability,
    cleanupObsoleteOfficialClaim,
    getOfficialTabletopPreset,
    listAuthorizedClaimPreviews,
    listPublicListings,
    listActiveRooms,
    listEntitlements,
    getCallerOwnership,
    listAllVersions: allRecords,
    listReviewVersions,
    listRecaps: (participant: string) => recaps.list(digest(participant)),
    listCompletedClaimTeamMatches: claimTeamRooms.listCompletedMatches,
    readRecap: (matchId: string, participant: string) => recaps.get(matchId, digest(participant)),
    readRecapDetail: (matchId: string, participant: string) => recaps.getWithShare(matchId, digest(participant)),
    shareRecap: (matchId: string, participant: string, options: ShareRecapOptions, at: number) =>
      recaps.share(matchId, digest(participant), options, at),
    unshareRecap: (matchId: string, participant: string) => recaps.unshare(matchId, digest(participant)),
    readPublicRecap: (shareId: string) => recaps.getPublic(shareId),
    listPublicRecaps: (packId?: string, editionVersion?: number) => recaps.listPublic(packId, editionVersion),
    creatorStudio,
    communities,
    ownedStudioDraft,
    loadEditableStudioDraft: (credential: string, packId: string, version: number) => {
      const record = getRecord(packId, version);
      return record && canAuthor(record, credential) &&
        (record.status === "draft" || record.status === "changes-requested")
        ? record : undefined;
    },
    studioKnowledge,
    studioAiBudget,
    kelanaAi,
    ownerDigest: digest,
    communityRole,
    transact,
    loadAuthorizedStudioDraft: (credential: string, packId: string, version: number) => {
      const record = getRecord(packId, version);
      return record && canAuthor(record, credential) ? record : undefined;
    },
    validateStudioPack: (pack: AnyRulebookPack, snapshot: GeoSnapshot) =>
      isClaimTeamRulebook(pack)
        ? validateClaimStudioReadiness(pack, snapshot)
        : validateAnyPack(pack, snapshot, true),
    ingestStudioDoc: (credential: string, packId: string, version: number, input: Parameters<typeof studioKnowledge.ingestStudioDoc>[1]) =>
      transact(() => {
        const scope = ownedStudioDraft(credential, packId, version);
        return scope && studioKnowledge.ingestStudioDoc(scope, input);
      }),
    deleteStudioDoc: (credential: string, docId: string) => transact(() => {
      const docScope = studioKnowledge.findDocScope(docId);
      if (!docScope) return false;
      const scope = ownedStudioDraft(credential, docScope.packId, docScope.version);
      // Preserve document ownership for existing individual creators after migration.
      const ownerHash = scope?.ownerHash ?? digest(credential);
      return docScope.ownerHash === ownerHash && studioKnowledge.deleteStudioDoc(ownerHash, docId);
    }),
    listOrders: () => (listOrdersStmt.all() as { payload: string }[]).map((r) => JSON.parse(r.payload) as PackOrderSummary),
    listEarnings,
    listOperatorPayouts,
    requestCommunityPayout,
    cancelCommunityPayout,
    resolveCommunityPayout,
    getPassByRoomCode,
    listStudioTemplates,
    cloneOfficialTemplate,
    saveDraft,
    createClaimStudioDraft,
    checkClaimStudioDraft,
    async createPublicClaimLobby(credential: string, packId: string, version: number, requestId: string, roster: unknown, setup?: "invite") {
      const rec = getRecord(packId, version);
      if (rec && !rec.isOfficial && isClaimTeamRulebook(rec.pack)) {
        if (rec.status === "archived") {
          if (rec.pack.meta.priceIdr <= 0 || !getEntitlementByOwnerPackStmt.get(digest(credential), packId)) {
            return { ok: false as const, status: 404, error: "claim-team-lobby-unavailable" };
          }
        } else if (rec.status === "published" && rec.pack.meta.priceIdr > 0) {
          if (!getEntitlementByOwnerPackStmt.get(digest(credential), packId)) {
            return { ok: false as const, status: 403, error: "pack-purchase-required" };
          }
        }
      }
      const publicRoom = `C-${digest(JSON.stringify([credential, packId, version, requestId])).slice(0, 32)}`;
      const result = await claimTeamRooms.action(credential, { packId, version, publicRoom },
        { type: "create-claim-team-lobby", roster, setup }, undefined, true);
      return result.ok ? { ...result, publicRoom } : result;
    },
    claimTeamLobbyAction: (
      credential: Parameters<typeof claimTeamRooms.action>[0], packId: string, version: number, input: Record<string, unknown>,
      stillAuthenticated?: () => boolean,
      roomMode?: ClaimTeamRoomMode, publicRoom?: string, playtestRoom?: string,
    ) => claimTeamRooms.action(credential, { packId, version, roomMode, publicRoom, playtestRoom }, input, stillAuthenticated),
    claimStudioPlaytest: claimTeamRooms.studioPlaytest,
    readClaimTeamPhoto: (
      credential: Parameters<typeof claimTeamRooms.readPhoto>[0], packId: string, version: number, attemptId: string, photoIndex: number,
      roomMode?: ClaimTeamRoomMode,
      publicRoom?: string, playtestRoom?: string,
    ) => claimTeamRooms.readPhoto(credential, { packId, version, roomMode, publicRoom, playtestRoom }, attemptId, photoIndex),
    subscribeClaimTeam: claimTeamRooms.subscribe,
    findClaimInvitation: claimTeamRooms.findInvitation,
    listActivePublicClaimRooms: claimTeamRooms.listActivePublicRooms,
    claimGuestPhotoAccess: claimTeamRooms.guestPhotoAccess,
    submitDraft,
    deleteDraft,
    archiveVersion,
    unarchiveVersion,
    reviewVersion,
    publishOfficialVersion,
    pauseOfficialVersion,
    resumeOfficialVersion,
    createFreeRoomFromRulebook,
    createOwnedRoomFromRulebook,
    startPlaytest,
    listStudioPlaytestRooms,
    readSeekPlaytestReport,
    closeStudioPlaytestRoom,
    listFieldTests,
    readFieldMetrics,
    readFieldExperienceAnalytics,
    readFieldComparison,
    appendFieldIterationNote,
    deleteFieldMetrics,
    recordFieldClientError,
    readParticipantFieldFeedback,
    writeParticipantFieldFeedback,
    readOrganizerFieldFeedback,
    createFieldTest,
    openFieldRoom,
    manageFieldInvite,
    stopFieldTest,
    previewFieldInvite,
    joinFieldTest,
    isDraftPlaytestRoom,
    isQaRoom,
    isPlaytestVirtualRoom,
    isPlaytestSandboxRoom,
    isSeekSimulatedRoom,
    migrateOwner,
    createOrder,
    viewCatalogOrder,
    productionCheckout: (packId: string, version: number) => approvedProductionProduct(getRecord(packId, version)),
    productionPaymentsEnabled: production,
    operatorPaymentInventory: paymentReconciliation.list,
    operatorPaymentDetail: paymentReconciliation.detail,
    operatorDailyPaymentReport: paymentReconciliation.dailyReport,
    checkProductionPayment,
    settleVerifiedOrder,
    joinRoom,
    actInRoom,
    updateClaimPresence,
    answerSeekPhoto,
    submitClaimPhoto,
    viewRoomPhoto,
    playCardInRoom,
    deckActionInRoom,
    viewRoomInvite,
    viewRoom,
    subscribeRoom,
    roomTime,
    previewSeekQuestion,
    qaLocation,
    applySeekSandboxControl,
    advanceQaClock,
    seedGeoFromOfficialFixture,
    close: () => {
      clearInterval(fieldDataCleanup);
      claimTeamRooms.close();
      for (const subs of [...roomSubscribers.values()]) {
        for (const sub of [...subs]) {
          try {
            sub.onClose?.();
          } catch {
            // Ignore stream close errors during shutdown.
          }
        }
      }
      roomSubscribers.clear();
      presenceMetaByRoom.clear();
      db.close();
    },
  };
}
