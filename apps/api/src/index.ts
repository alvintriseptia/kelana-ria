import type { ProductionOrderPolicy } from "./midtrans-production-config.js";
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
  createMidtransProductionAdapter,
  createRecordedMidtransAdapter,
  signMidtransNotification,
  verifyMidtransSignature,
  type MidtransAdapter,
  type MidtransNotificationPayload,
  type RecordedMidtransAdapter,
  type RedactedMidtransLifecycleEvent,
} from "./midtrans-adapter.js";
import { mapHandler, type MapProxyOptions } from "./map-http.js";
import { createMapBudget } from "./map-budget.js";
import { createOpsMetrics, opsMetricsPath, readOpsMetricsToken } from "./operational-metrics.js";
import type { KelanaStageHook } from "./kelana-ai-service.js";
import { rulebookHandler } from "./rulebook-http.js";
import { rulebookStore } from "./rulebook-store.js";
import { staticHandler } from "./static-http.js";
import { bindRuntimeDatabase, readRuntimeConfig, trustedHttpsRequest, type HttpsProxy, type RuntimeMode } from "./runtime-config.js";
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
  parseWorkersAiUsage,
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
  createMidtransProductionAdapter,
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
  parseWorkersAiUsage,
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
  type ClaimTeamPreviewListing,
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
  runtimeMode?: RuntimeMode;
  httpsProxy?: HttpsProxy;
  midtrans?: MidtransAdapter;
  productionPayments?: ProductionOrderPolicy;
  emailAdapter?: EmailOtpAdapter;
  mapProxy?: MapProxyOptions;
  staticDir?: string;
  healthMeta?: { aiMode: string; routeMode: string };
  allowSimulatedLocation?: boolean;
  allowRulebookSandboxCheckout?: boolean;
  allowSandboxAuthOtp?: boolean;
  adminEmails?: string[];
  officialEditionEmail?: string;
  demoVideoYoutubeId?: string | null;
  osmPoi?: OsmPoiCuratorOptions;
  studioAi?: StudioAiOptions;
  opsMetricsToken?: string;
  kelanaStageHook?: KelanaStageHook;
};

export function createSoloServer({
  databasePath = defaultDatabasePath,
  now = Date.now,
  secureCookie = false,
  runtimeMode,
  httpsProxy,
  midtrans,
  productionPayments,
  emailAdapter,
  mapProxy,
  staticDir,
  healthMeta,
  allowSimulatedLocation = false,
  allowRulebookSandboxCheckout = false,
  allowSandboxAuthOtp = false,
  adminEmails = [],
  officialEditionEmail,
  demoVideoYoutubeId = null,
  osmPoi,
  studioAi,
  opsMetricsToken,
  kelanaStageHook,
}: GameServerOptions = {}) {
  const publicRuntime = runtimeMode === "public";
  if (Boolean(productionPayments) !== (midtrans?.mode === "midtrans-production") ||
      (productionPayments && !publicRuntime)) throw new Error("Invalid runtime configuration: production payments");
  if (publicRuntime && (!httpsProxy || !secureCookie || emailAdapter?.mode !== "http-transactional" ||
      allowSimulatedLocation || allowRulebookSandboxCheckout || allowSandboxAuthOtp ||
      osmPoi?.mode === "fixture" || (studioAi?.mode && studioAi.mode !== "live"))) {
    throw new Error("Invalid runtime configuration: public server options");
  }
  const token = readOpsMetricsToken(opsMetricsToken);
  const ops = token ? createOpsMetrics(token, databasePath) : undefined;
  const auth = authStore(databasePath, { adminEmails, officialEditionEmail });
  const resolvedEmailAdapter =
    emailAdapter ?? createEmailOtpAdapterFromEnv(process.env, { allowSandboxFallback: allowSandboxAuthOtp });
  const rulebooks = rulebookStore(databasePath, {
    midtrans, productionPayments, now, hasAccount: auth.hasUser,
    allowSimulatedLocation: Boolean(allowSimulatedLocation),
    isOfficialManager: (credential) => credential.startsWith("user:") && auth.isOfficialManager(credential.slice(5)),
    publishBundledClaimEditions: runtimeMode === "local" || runtimeMode === "staging",
    onClaimRoomRecovered: ops && (() => ops.count("claimRoomsRecovered")),
    onClaimTickFailure: ops && (error => { ops.count("claimTickFailures"); ops.sqliteError(error); }),
    onClaimStorageError: ops?.sqliteError,
    onPaymentReconciliationFailure: ops && (() => ops.count("paymentReconciliationFailures")),
  });
  const handleAuth = authHandler({
    auth,
    emailAdapter: resolvedEmailAdapter,
    now,
    secureCookie,
    allowSandboxAuthOtp,
    httpsProxy,
    onAuthenticated: (guestCredential, accountPrincipal, ts) =>
      rulebooks.migrateOwner(guestCredential, accountPrincipal, ts).migrated,
  });
  const studioCoCreator = createStudioAiCoCreator(
    { ...studioAi, now: studioAi?.now ?? now,
      enabled: publicRuntime || runtimeMode === "staging" ? studioAi?.enabled === true : studioAi?.enabled,
      onEvent: ops ? event => {
        if (event.outcome !== "accepted") ops.count("studioProviderFailures");
        studioAi?.onEvent?.(event);
      } : studioAi?.onEvent },
    rulebooks.studioKnowledge.retrieveStudioContext,
    ops ? {
      ...rulebooks.studioAiBudget,
      reserve(...args: Parameters<typeof rulebooks.studioAiBudget.reserve>) {
        const result = rulebooks.studioAiBudget.reserve(...args);
        if (!result.ok) ops.count(result.reason === "quota" ? "studioQuota" : result.reason === "busy" ? "studioBusy" : "studioBudgetFailures");
        return result;
      },
    } : rulebooks.studioAiBudget,
  );
  const mapBudget = mapProxy?.budget ?? (mapProxy?.geoapifyApiKey?.trim()
    ? createMapBudget(databasePath, mapProxy.dailyCreditLimit, now)
    : undefined);
  const geoapifyGeocodeKey = osmPoi?.geoapifyApiKey?.trim() || mapProxy?.geoapifyApiKey?.trim();
  const effectiveOsmPoi: OsmPoiCuratorOptions | undefined =
    runtimeMode === "public" || runtimeMode === "staging" || geoapifyGeocodeKey
      ? {
          ...osmPoi,
          ...(runtimeMode === "public" || runtimeMode === "staging" ? { allowPublicEndpoints: false } : {}),
          ...(geoapifyGeocodeKey ? { geoapifyApiKey: geoapifyGeocodeKey, mapBudget: osmPoi?.mapBudget ?? mapBudget } : {}),
        }
      : osmPoi;
  const handleRulebooks = rulebookHandler(
    rulebooks,
    now,
    secureCookie,
    allowRulebookSandboxCheckout,
    handleAuth.resolveUser,
    allowSandboxAuthOtp,
    effectiveOsmPoi,
    studioCoCreator,
    !publicRuntime,
    ops?.trackStream,
    publicRuntime ? undefined : kelanaStageHook,
  );
  const handleMap = mapHandler({
    ...mapProxy, budget: mapBudget,
    onStorageError: ops?.sqliteError,
    onRequestFailure: ops && (reason => ops.count(reason === "quota" ? "mapQuota" : "mapFailures")),
  });
  const handleStatic = staticDir ? staticHandler(staticDir) : undefined;
  const mapMode = mapProxy?.geoapifyApiKey?.trim() && mapBudget && mapBudget.limit > 0 ? "geoapify-vector" : "offline-vector";
  const resolvedDemoVideoYoutubeId = parseYoutubeVideoId(demoVideoYoutubeId);
  const server = createServer({ requestTimeout: 15_000 }, async (request, response) => {
    try {
      if (httpsProxy && !trustedHttpsRequest(request, httpsProxy)) {
        return json(response, 403, { error: "https-origin-required" }, { "Cache-Control": "no-store" });
      }
      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        response.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; frame-ancestors 'none'");
      }
      if (url.pathname === opsMetricsPath) {
        return ops ? ops.handle(request, response, mapBudget, () => studioCoCreator.aggregateUsage(now()))
          : json(response, 404, { error: "not-found" }, { "Cache-Control": "no-store" });
      }
      ops?.trackResponse(url.pathname, response);
      if (request.method === "GET" && url.pathname === "/api/health") {
        json(response, 200, {
          ok: true,
          ...(runtimeMode ? { runtimeMode } : {}),
          aiMode: healthMeta?.aiMode ?? "prepared-fallback",
          routeMode: healthMeta?.routeMode ?? "prepared-fallback",
          studioAiMode: studioCoCreator.mode,
          mapMode,
          staticWeb: Boolean(handleStatic),
          allowSimulatedLocation: Boolean(allowSimulatedLocation),
          demoVideoYoutubeId: resolvedDemoVideoYoutubeId,
        }, { "Cache-Control": "no-store" });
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
      ops?.sqliteError(error);
      if (publicRuntime || runtimeMode === "staging") console.error(JSON.stringify({ event: "game-api-request-failed" }));
      else console.error("Game API request failed", error);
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
    mapBudget?.close();
  });
  return server;
}

export const createGameServer = createSoloServer;

if (import.meta.main) {
  try {
    const env = process.env;
    const runtime = readRuntimeConfig(env);
    const { mode, providerEnv, proxy, databasePath } = runtime;
    const studioAi = studioAiOptionsFromEnv(providerEnv);
    if (databasePath && (mode === "public" || mode === "staging")) bindRuntimeDatabase(databasePath, mode);
    const mapBudget = providerEnv.GEOAPIFY_API_KEY
      ? createMapBudget(databasePath ?? defaultDatabasePath, runtime.mapDailyCredits)
      : undefined;
    const providers = createProvidersFromEnv(providerEnv, { mapBudget });
    const defaultWebDist = fileURLToPath(new URL("../../web/dist", import.meta.url));
    const staticDir = env.WEB_DIST_DIR || (env.SERVE_WEB === "1" ? defaultWebDist : undefined);
    const server = createSoloServer({
      databasePath,
      runtimeMode: mode,
      httpsProxy: proxy,
      secureCookie: runtime.secureCookie,
      staticDir,
      allowSimulatedLocation: runtime.allowSimulatedLocation,
      allowRulebookSandboxCheckout: runtime.allowRulebookSandboxCheckout,
      allowSandboxAuthOtp: runtime.allowSandboxAuthOtp,
      emailAdapter: createEmailOtpAdapterFromEnv(providerEnv, { allowSandboxFallback: runtime.allowSandboxAuthOtp }),
      midtrans: runtime.productionMidtrans
        ? createMidtransProductionAdapter(runtime.productionMidtrans)
        : createMidtransAdapterFromEnv(providerEnv),
      productionPayments: runtime.productionMidtrans && {
        merchantReference: runtime.productionMidtrans.merchantReference,
        sellerAccountId: runtime.productionMidtrans.sellerAccountId,
        products: runtime.productionMidtrans.products,
      },
      adminEmails: env.ADMIN_EMAILS?.split(","),
      officialEditionEmail: runtime.officialEditionEmail,
      demoVideoYoutubeId: env.DEMO_VIDEO_YOUTUBE_ID,
      osmPoi: {
        overpassApiUrl: providerEnv.OVERPASS_API_URL,
        nominatimApiUrl: providerEnv.NOMINATIM_API_URL,
        geoapifyApiKey: providerEnv.GEOAPIFY_API_KEY,
        geoapifyBaseUrl: providerEnv.GEOAPIFY_ROUTING_BASE_URL,
        mapBudget,
        mode: env.OSM_POI_MODE === "fixture" ? "fixture" : "live",
      },
      healthMeta: { aiMode: providers.aiMode, routeMode: providers.routeMode },
      studioAi,
      opsMetricsToken: runtime.opsMetricsToken,
      mapProxy: {
        geoapifyApiKey: providerEnv.GEOAPIFY_API_KEY,
        geoapifyMapsBaseUrl: providerEnv.GEOAPIFY_MAPS_BASE_URL,
        budget: mapBudget,
      },
    });
    server.on("error", () => {
      console.error("Kelana Ria could not bind its configured server address.");
      process.exitCode = 1;
    });
    let stopping = false;
    function stop() {
      if (stopping) return;
      stopping = true;
      const grace = setTimeout(() => server.closeAllConnections(), 20_000);
      grace.unref();
      server.close((error) => {
        clearTimeout(grace);
        if (error) process.exitCode = 1;
      });
    }
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    server.listen(runtime.port, runtime.host, () => {
      const address = server.address();
      const port = address && typeof address === "object" ? address.port : runtime.port;
      const studioAiActive = (mode === "public" || mode === "staging" ? studioAi.enabled === true : studioAi.enabled !== false)
        && Boolean(studioAi.accountId?.trim() && studioAi.apiToken?.trim());
      console.log(`Kelana Ria server listening on port ${port} (mode=${mode}, ai=${providers.aiMode}, studioAi=${studioAiActive ? "live" : "template-fallback"}, routes=${providers.routeMode}, web=${staticDir ? "enabled" : "api-only"})`);
    });
  } catch (error) {
    const message = error instanceof Error && error.message.startsWith("Invalid runtime configuration:")
      ? error.message : "Kelana Ria could not initialize its runtime.";
    console.error(message);
    process.exitCode = 1;
  }
}
