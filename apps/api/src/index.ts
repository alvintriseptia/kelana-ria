export { createOsmPoiCurator } from "./osm-poi-curator.js";
import type { OsmPoiCuratorOptions } from "./osm-poi-curator.js";
import { createStudioAiCoCreator, studioAiOptionsFromEnv, type StudioAiOptions } from "./studio-ai-cocreator.js";
export { createStudioAiCoCreator, studioAiOptionsFromEnv } from "./studio-ai-cocreator.js";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { authHandler } from "./auth-http.js";
import { authStore } from "./auth-store.js";
import {
  createEmailOtpAdapterFromEnv,
  createHttpEmailOtpAdapter,
  createRecordedEmailOtpAdapter,
  createUnconfiguredEmailOtpAdapter,
  type EmailOtpAdapter,
  type EmailOtpProviderMode,
  type RecordedEmailOtpAdapter,
  type RedactedEmailOtpEvent,
} from "./email-adapter.js";
import { json } from "./http.js";
import {
  createMidtransAdapterFromEnv,
  createMidtransSandboxAdapter,
  createRecordedMidtransAdapter,
  signMidtransNotification,
  verifyMidtransSignature,
  type MidtransAdapter,
  type MidtransNotificationPayload,
  type RecordedMidtransAdapter,
  type RedactedMidtransLifecycleEvent,
} from "./midtrans-adapter.js";
import { mapHandler, type MapProxyOptions } from "./map-http.js";
import { rulebookHandler } from "./rulebook-http.js";
import { rulebookStore } from "./rulebook-store.js";
import { staticHandler } from "./static-http.js";
import {
  filterTransitCatalog,
  loadJakartaTransitCatalog,
  TRANSIT_MODES,
  type TransitMode,
} from "./transit-catalog.js";
import {
  buildProviderCatalogFromClaimPack,
  buildPublicEditionPrompt,
  createGeoapifyWalkingRouteProvider,
  createProvidersFromEnv,
  createWorkersAiEditionGenerator,
  DEFAULT_CLOUDFLARE_AI_BASE_URL,
  DEFAULT_CLOUDFLARE_AI_MODEL,
  DEFAULT_GEOAPIFY_BASE_URL,
  GEOAPIFY_FREE_DAILY_CREDITS,
  GEOAPIFY_ROUTING_CREDIT_COST,
  GEOAPIFY_TILE_CREDIT_COST,
  GEOAPIFY_WALKING_ATTRIBUTION,
  getDefaultProviderAssets,
  parseGeoapifyWalkingResponse,
  parseWorkersAiEditionResponse,
  prepareProviderEdition,
  redactUrlCredentials,
  uniqueWalkingPairs,
  validateProviderProposal,
  WORKERS_AI_FREE_DAILY_NEURONS,
  type EditionGenerator,
  type EditionGeneratorRequest,
  type PreparedProviderEdition,
  type PrepareProviderEditionResult,
  type ProposedProviderEdition,
  type ProviderBoardCatalog,
  type ProviderCatalogPoint,
  type ProviderEvidenceMode,
  type RedactedAiEvidenceEvent,
  type RedactedProviderEvent,
  type RedactedRouteEvidenceEvent,
  type RouteLeg,
  type RouteSnapshotProvider,
  type WalkingRouteSnapshot,
} from "./provider-adapters.js";

export type { GameBoard, GameConfiguration } from "@kelana-ria/contracts";
export {
  authStore,
  buildProviderCatalogFromClaimPack,
  buildPublicEditionPrompt,
  createEmailOtpAdapterFromEnv,
  createGeoapifyWalkingRouteProvider,
  createHttpEmailOtpAdapter,
  createMidtransAdapterFromEnv,
  createMidtransSandboxAdapter,
  createProvidersFromEnv,
  createRecordedEmailOtpAdapter,
  createRecordedMidtransAdapter,
  createUnconfiguredEmailOtpAdapter,
  createWorkersAiEditionGenerator,
  DEFAULT_CLOUDFLARE_AI_BASE_URL,
  DEFAULT_CLOUDFLARE_AI_MODEL,
  DEFAULT_GEOAPIFY_BASE_URL,
  GEOAPIFY_FREE_DAILY_CREDITS,
  GEOAPIFY_ROUTING_CREDIT_COST,
  GEOAPIFY_TILE_CREDIT_COST,
  GEOAPIFY_WALKING_ATTRIBUTION,
  getDefaultProviderAssets,
  parseGeoapifyWalkingResponse,
  parseWorkersAiEditionResponse,
  prepareProviderEdition,
  redactUrlCredentials,
  signMidtransNotification,
  uniqueWalkingPairs,
  validateProviderProposal,
  verifyMidtransSignature,
  WORKERS_AI_FREE_DAILY_NEURONS,
  type EditionGenerator,
  type EditionGeneratorRequest,
  type EmailOtpAdapter,
  type EmailOtpProviderMode,
  type MidtransAdapter,
  type MidtransNotificationPayload,
  type PreparedProviderEdition,
  type PrepareProviderEditionResult,
  type ProposedProviderEdition,
  type ProviderBoardCatalog,
  type ProviderCatalogPoint,
  type ProviderEvidenceMode,
  type RecordedEmailOtpAdapter,
  type RecordedMidtransAdapter,
  type RedactedAiEvidenceEvent,
  type RedactedEmailOtpEvent,
  type RedactedMidtransLifecycleEvent,
  type RedactedProviderEvent,
  type RedactedRouteEvidenceEvent,
  type RouteLeg,
  type RouteSnapshotProvider,
  type WalkingRouteSnapshot,
};
export {
  computeGeoSnapshotHash,
  haversineMeters,
  isValidCoordinate,
  pointInPolygon,
  validateHideSeekRulebook,
} from "./seek-engine/rulebook-validator.js";
export { validateClaimRulebook } from "./claim-engine/claim-rulebook-validator.js";
export { createClaimTeamMatch } from "./claim-engine/claim-team-match.js";
export {
  evaluateLeafSubmission,
  resolveActiveLeafChallenge,
  sanitizeClaimChallenge,
  sanitizeLeafChallenge,
} from "./claim-engine/challenge-evaluator.js";
export {
  applyClaimEngineAction,
  createClaimEngineMatch,
  expireClaimEngineMatch,
  findClaimEngineSeat,
  joinClaimEngineMatch,
  viewClaimEngineMatch,
  type ClaimEngineMatch,
} from "./claim-engine/claim-engine.js";
export {
  clearClaimCurseByGps,
  clearClaimCurseByHonor,
  createClaimTacticalDeck,
  drawClaimTacticalCard,
  expireClaimCurses,
  hasActiveClaimCurseBlocker,
  reviewClaimCursePhoto,
  submitClaimCursePhoto,
  type ClaimTacticalDeckState,
} from "./claim-engine/tactical-deck.js";
export {
  evaluateMatching,
  evaluateMeasuring,
  evaluateObjectiveQuestion,
  evaluateRadar,
  evaluateTentacles,
  evaluateThermometer,
  findNearestStation,
  isInsideHidingZone,
  verifyGpsAtPoint,
  verifyGpsFreshAndAccurate,
} from "./seek-engine/geo-evaluator.js";
export {
  activeHiderSeatId,
  applySeekEngineAction,
  cancelPendingQuestionForVeto,
  createSeekEngineMatch,
  expireSeekEngineMatch,
  findSeekEngineSeat,
  joinSeekEngineMatch,
  randomizePendingQuestion,
  recordTurnScoreAdjustment,
  startMoveZoneRelocation,
  viewSeekEngineMatch,
  type SeekEngineMatch,
} from "./seek-engine/seek-engine.js";
export {
  autoResolveActiveDraw,
  buyoutSeekCurse,
  checkSeekTimeTraps,
  chooseSeekDrawCards,
  clearCurseByGpsDetour,
  clearCurseByHonorTask,
  computeHeldTimeBonusMs,
  createSeekDeckState,
  enqueueSeekDrawBatches,
  expireSeekDeckAndCurses,
  onSeekerQuestionAskedForCurses,
  playSeekDeckCard,
  resolveAllPendingDrawsOnTurnEnd,
  reviewCursePhotoProof,
  submitCursePhotoProof,
  syncCursesToMatch,
  viewSeekDeck,
  type PlaySeekCardParams,
  type SeekDeckEngineState,
} from "./seek-engine/deck-engine.js";
export {
  createFixtureGeoSeedProvider,
  seedAndFreezeGeoSnapshot,
  type GeoSeedProvider,
  type GeoSeedRequest,
} from "./seek-engine/geo-seeder.js";
export {
  OBSOLETE_OFFICIAL_CLAIM_IDS,
  OBSOLETE_OFFICIAL_CLAIM_ID_SET,
  computeOfficialBundleHash,
  loadOfficialClaimPacks,
  loadOfficialSeekPacks,
  loadVersionedOfficialClaimBundles,
  type LoadedOfficialClaimBundle,
  type LoadedOfficialClaimPack,
  type LoadedOfficialSeekPack,
  type OfficialClaimBundleManifest,
  type OfficialClaimReleaseApproval,
  type OfficialClaimReleaseStage,
} from "./official-packs.js";
export {
  classifyOverpassElement,
  dedupeTransitStations,
  filterTransitCatalog,
  loadJakartaTransitCatalog,
  normalizeOverpassTransitPayload,
  TRANSIT_MODES,
  type JakartaTransitCatalog,
  type JakartaTransitStation,
  type TransitMode,
} from "./transit-catalog.js";
export {
  rulebookStore,
  toPublicClaimListing,
  toPublicSeekListing,
  type AnyRulebookPack,
  type ClaimPublicListing,
  type HideSeekPublicListing,
  type RulebookPublicListing,
  type RulebookRoomPass,
  type StoredRulebookRecord,
} from "./rulebook-store.js";

const defaultDatabasePath = fileURLToPath(new URL("../.data/kelana.sqlite", import.meta.url));

const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

export function parseYoutubeVideoId(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (YOUTUBE_ID_PATTERN.test(trimmed)) return trimmed;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split("/").filter(Boolean);
  let candidate: string | null = null;
  if (host === "youtu.be") {
    candidate = segments.length === 1 ? segments[0] : null;
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (parsed.pathname === "/watch") {
      candidate = parsed.searchParams.get("v");
    } else if (
      segments.length === 2 &&
      (segments[0] === "shorts" || segments[0] === "embed" || segments[0] === "live")
    ) {
      candidate = segments[1];
    }
  }
  return candidate && YOUTUBE_ID_PATTERN.test(candidate) ? candidate : null;
}

export type GameServerOptions = {
  databasePath?: string;
  now?: () => number;
  secureCookie?: boolean;
  midtrans?: MidtransAdapter;
  emailAdapter?: EmailOtpAdapter;
  mapProxy?: MapProxyOptions;
  staticDir?: string;
  healthMeta?: { aiMode: string; routeMode: string };
  allowSimulatedLocation?: boolean;
  allowHideSeekQa?: boolean;
  allowRulebookSandboxCheckout?: boolean;
  allowSandboxAuthOtp?: boolean;
  adminEmails?: string[];
  demoVideoYoutubeId?: string | null;
  osmPoi?: OsmPoiCuratorOptions;
  studioAi?: StudioAiOptions;
};

export function createSoloServer({
  databasePath = defaultDatabasePath,
  now = Date.now,
  secureCookie = false,
  midtrans,
  emailAdapter,
  mapProxy,
  staticDir,
  healthMeta,
  allowSimulatedLocation = false,
  allowHideSeekQa = false,
  allowRulebookSandboxCheckout = false,
  allowSandboxAuthOtp = false,
  adminEmails = [],
  demoVideoYoutubeId = null,
  osmPoi,
  studioAi,
}: GameServerOptions = {}) {
  const auth = authStore(databasePath, { adminEmails });
  const resolvedEmailAdapter =
    emailAdapter ?? createEmailOtpAdapterFromEnv(process.env, { allowSandboxFallback: allowSandboxAuthOtp });
  const rulebooks = rulebookStore(databasePath, { midtrans, now, hasAccount: auth.hasUser });
  const handleAuth = authHandler({
    auth,
    emailAdapter: resolvedEmailAdapter,
    now,
    secureCookie,
    allowSandboxAuthOtp,
    onAuthenticated: (guestCredential, accountPrincipal, ts) =>
      rulebooks.migrateOwner(guestCredential, accountPrincipal, ts).migrated,
  });
  const studioCoCreator = createStudioAiCoCreator(
    { ...studioAi, now: studioAi?.now ?? now }, rulebooks.studioKnowledge.retrieveStudioContext,
  );
  const handleRulebooks = rulebookHandler(
    rulebooks,
    now,
    secureCookie,
    allowHideSeekQa,
    allowRulebookSandboxCheckout,
    handleAuth.resolveUser,
    allowSandboxAuthOtp,
    osmPoi,
    studioCoCreator,
  );
  const handleMap = mapHandler(mapProxy);
  const handleStatic = staticDir ? staticHandler(staticDir) : undefined;
  const mapMode = mapProxy?.geoapifyApiKey?.trim() ? "geoapify-vector" : "offline-vector";
  const resolvedDemoVideoYoutubeId = parseYoutubeVideoId(demoVideoYoutubeId);
  const server = createServer({ requestTimeout: 15_000 }, async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (request.method === "GET" && url.pathname === "/api/health") {
        json(response, 200, {
          ok: true,
          aiMode: healthMeta?.aiMode ?? "prepared-fallback",
          routeMode: healthMeta?.routeMode ?? "prepared-fallback",
          studioAiMode: studioCoCreator.mode,
          mapMode,
          staticWeb: Boolean(handleStatic),
          allowSimulatedLocation: Boolean(allowSimulatedLocation),
          demoVideoYoutubeId: resolvedDemoVideoYoutubeId,
        });
        return;
      }
      if (url.pathname === "/api/auth" || url.pathname.startsWith("/api/auth/")) {
        return await handleAuth(request, response, url);
      }
      if (url.pathname === "/api/map" || url.pathname.startsWith("/api/map/")) {
        return await handleMap(request, response, url);
      }
      if (request.method === "GET" && url.pathname === "/api/transit/jakarta") {
        const modesParam = url.searchParams.get("modes");
        const modes = modesParam
          ? modesParam
              .split(",")
              .map((m) => m.trim().toLowerCase())
              .filter((m): m is TransitMode => (TRANSIT_MODES as readonly string[]).includes(m))
          : undefined;
        let bbox: [number, number, number, number] | undefined;
        const bboxParam = url.searchParams.get("bbox");
        if (bboxParam) {
          const parts = bboxParam.split(",").map(Number);
          if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
            return json(response, 400, { error: "invalid-bbox" });
          }
          bbox = [parts[0], parts[1], parts[2], parts[3]];
        }
        const filtered = filterTransitCatalog(loadJakartaTransitCatalog(), { modes, bbox });
        const payload = JSON.stringify(filtered);
        const etag = `"${createHash("sha256").update(payload).digest("hex").slice(0, 16)}"`;
        const cacheHeaders = {
          "cache-control": "public, max-age=3600",
          etag,
        };
        if (request.headers["if-none-match"] === etag) {
          response.writeHead(304, cacheHeaders);
          response.end();
          return;
        }
        response.writeHead(200, {
          ...cacheHeaders,
          "content-type": "application/json; charset=utf-8",
        });
        response.end(payload);
        return;
      }
      if (url.pathname === "/api/rulebooks" || url.pathname.startsWith("/api/rulebooks/")) {
        return await handleRulebooks(request, response, url);
      }
      if (handleStatic && (await handleStatic(request, response, url))) {
        return;
      }
      json(response, 404, { error: "not-found" });
    } catch (error) {
      if (request.aborted) return;
      console.error("Game API request failed", error);
      json(response, 500, { error: "server-error" });
    }
  });
  const nativeClose = server.close.bind(server);
  server.close = ((callback?: (err?: Error) => void) => {
    handleRulebooks.closeStreams();
    server.closeIdleConnections?.();
    return nativeClose(callback);
  }) as typeof server.close;
  server.on("close", () => {
    handleRulebooks.closeStreams();
    rulebooks.close();
    auth.close();
  });
  return server;
}

export const createGameServer = createSoloServer;

if (import.meta.main) {
  const host = process.env.HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? 8787);
  const providers = createProvidersFromEnv(process.env);
  const defaultWebDist = fileURLToPath(new URL("../../web/dist", import.meta.url));
  const staticDir = process.env.WEB_DIST_DIR || (process.env.SERVE_WEB === "1" ? defaultWebDist : undefined);
  const allowSimulatedLocation =
    process.env.ALLOW_SIMULATED_LOCATION === "1" || process.env.NODE_ENV === "development";
  const allowSandboxAuthOtp =
    process.env.ALLOW_SANDBOX_AUTH_OTP === "1" || process.env.NODE_ENV === "development";
  const server = createSoloServer({
    databasePath: process.env.KELANA_DATABASE_PATH ?? process.env.SOLO_DATABASE_PATH,
    secureCookie: process.env.SOLO_SECURE_COOKIE === "1",
    staticDir,
    allowSimulatedLocation,
    allowHideSeekQa: process.env.ALLOW_HIDE_SEEK_QA === "1",
    allowRulebookSandboxCheckout: process.env.ALLOW_RULEBOOK_SANDBOX_CHECKOUT === "1",
    allowSandboxAuthOtp,
    adminEmails: process.env.ADMIN_EMAILS?.split(","),
    demoVideoYoutubeId: process.env.DEMO_VIDEO_YOUTUBE_ID,
    osmPoi: {
      overpassApiUrl: process.env.OVERPASS_API_URL,
      nominatimApiUrl: process.env.NOMINATIM_API_URL,
      mode: process.env.OSM_POI_MODE === "fixture" ? "fixture" : "live",
    },
    healthMeta: { aiMode: providers.aiMode, routeMode: providers.routeMode },
    studioAi: studioAiOptionsFromEnv(process.env),
    mapProxy: {
      geoapifyApiKey: process.env.GEOAPIFY_API_KEY,
      geoapifyMapsBaseUrl: process.env.GEOAPIFY_MAPS_BASE_URL,
      getRoutingRequestCount: () =>
        providers.events.filter((event) => event.kind === "walking-route" && event.creditsUsed > 0).length,
    },
  });
  server.listen(port, host, () => {
    console.log(
      `Kelana Ria server listening on http://${host}:${port} (ai=${providers.aiMode}, routes=${providers.routeMode}, web=${staticDir ? "enabled" : "api-only"}, qaSim=${allowSimulatedLocation})`,
    );
  });
}
