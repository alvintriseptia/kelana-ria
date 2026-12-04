import { createOsmPoiCurator, type OsmPoiCuratorOptions } from "./osm-poi-curator.js";
import { isFieldTechnicalError } from "./field-metrics-events.js";
import { normalizeFieldReport, normalizeFieldSurvey } from "./field-feedback-store.js";
import { maxBase64Length } from "./seek-photo.js";
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  AuthUser,
  ClaimEngineAction,
  ClaimRulebookPack,
  ClaimTeamRulebookPack,
  GeoSnapshot,
  HideSeekRulebookPack,
  LocationFix,
  RulebookFormat,
  SeekEngineAction,
  SeekMapPreviewRequest,
} from "@kelana-ria/contracts";
import { AUTH_SESSION_COOKIE, ensureAdmin } from "./auth-http.js";
import { clearCookie, credential, hasJsonBody, isId, isObject, json, requestBody, setCredential } from "./http.js";
import { productionOrderIdPattern, type MidtransNotificationPayload } from "./midtrans-adapter.js";
import type { PlaySeekCardParams } from "./seek-engine/deck-engine.js";
import { isValidCoordinate } from "./seek-engine/rulebook-validator.js";
import type { RoomStreamEvent, rulebookStore, StoredRulebookRecord } from "./rulebook-store.js";
import { createStudioAiCoCreator } from "./studio-ai-cocreator.js";
import { createStudioAiChat } from "./studio-ai-chat.js";
import { maxStudioKnowledgeBody, parseStudioDocument } from "./studio-document-parser.js";

const cookieName = "kelana_rulebook";
const claimGuestCookie = "kelana_claim_guest";
const SSE_KEEPALIVE_MS = 20_000;
const knowledgePath = "/api/rulebooks/studio/knowledge";
const productionNotificationPath = "/api/rulebooks/midtrans-production-notification";
const operatorPaymentsPath = "/api/rulebooks/admin/payments";
const chatPath = "/api/rulebooks/studio/ai-chat";
const communityPath = "/api/rulebooks/communities";
const fieldTestPath = "/api/rulebooks/field-tests";
const fieldFeedbackPath = fieldTestPath + "/feedback";
const privateResponse = { "Cache-Control": "private, no-store" };
const geoSeedPath = "/api/rulebooks/seed-geo";

type Store = ReturnType<typeof rulebookStore>;
type ResolveUserFn = (request: IncomingMessage, response?: ServerResponse, currentNow?: number) => AuthUser | null;
type RulebookRequestHandler = ((request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void>) & {
  closeStreams: () => void;
};

function sanitizeOfficialTeamPack(pack: ClaimTeamRulebookPack): ClaimTeamRulebookPack {
  return {
    ...pack,
    geography: {
      ...pack.geography,
      landmarks: pack.geography.landmarks.map((landmark) => {
        if (!landmark.challenge) return landmark;
        return {
          ...landmark,
          challenge: {
            ...landmark.challenge,
            learningExplanation: undefined,
            steps: landmark.challenge.steps.map((step) => {
              if (step.primitive === "observation_mcq") {
                const { correctChoiceId: _secret, ...rest } = step;
                return rest as unknown as typeof step;
              }
              if (step.primitive === "observation_input") {
                const { acceptedAnswers: _answers, numericRange: _range, ...rest } = step;
                return rest as unknown as typeof step;
              }
              return step;
            }),
          },
        };
      }),
    },
  };
}

function studioRecord({ ownerHash: _ownerHash, ...record }: StoredRulebookRecord, store?: Store) {
  if (record.isOfficial && record.pack.meta.format === "claim-the-city" && "schemaVersion" in record.pack.meta && record.pack.meta.schemaVersion === "claim-city-rulebook-v2") {
    const tabletopPreset = store?.getOfficialTabletopPreset(record.packId, record.version);
    return {
      ...record,
      pack: sanitizeOfficialTeamPack(record.pack as ClaimTeamRulebookPack),
      ...(tabletopPreset ? { tabletopPreset } : {}),
    };
  }
  return record;
}

function studioDraftInput(packId: unknown, version: unknown) {
  return isId(packId) && typeof version === "number" && Number.isSafeInteger(version) && version >= 1
    ? { packId, version } : undefined;
}

function isPublicClaimRoom(value: unknown): value is string {
  return typeof value === "string" && /^C-[a-f0-9]{32}$/.test(value);
}

function normalizeRoomCode(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().replace(/\s+/g, "").toUpperCase() : "";
}

function resolveSeatName(raw: unknown, user: AuthUser | null, fallback: string): string {
  if (typeof raw === "string") {
    const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 32);
    if (cleaned) return cleaned;
  }
  const display = user?.displayName?.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 32);
  return display || fallback;
}

export function rulebookHandler(
  store: Store, now: () => number, secureCookie = false, allowHideSeekQa = false, allowSandboxCheckout = false,
  resolveUser?: ResolveUserFn,
  allowSandboxAuthOtp = false,
  osmPoiOptions: OsmPoiCuratorOptions = {},
  studioAi = createStudioAiCoCreator({ now }, store.studioKnowledge.retrieveStudioContext),
  allowPrivateFixtures = true,
  observeStream?: (format: "claim" | "seek", request: IncomingMessage, response: ServerResponse) => void,
): RulebookRequestHandler {
  const poiCurator = createOsmPoiCurator({ ...osmPoiOptions, now });
  const chat = createStudioAiChat(studioAi, store.studioKnowledge, { ...osmPoiOptions, now }, now);
  const hiddenPreview = (record: StoredRulebookRecord) => !allowPrivateFixtures && record.isOfficial &&
    record.pack.meta.format === "claim-the-city" && "schemaVersion" in record.pack.meta &&
    record.pack.meta.schemaVersion === "claim-city-rulebook-v2";
  const activeSseStreams = new Set<() => void>();

  function streamClaimTeam(request: IncomingMessage, response: ServerResponse, draft: Parameters<Store["subscribeClaimTeam"]>[0]) {
    const session = claimSession(request, response, draft.publicRoom);
    if (!session) return;
    let sentRevision = 0;
    let closed = false;
    let unsubscribe: (() => void) | undefined;
    let keepalive: ReturnType<typeof setInterval> | undefined;
    const authenticated = session.authenticated;
    function cleanup() {
      if (closed) return;
      closed = true;
      activeSseStreams.delete(cleanup);
      clearInterval(keepalive);
      unsubscribe?.();
      if (!response.destroyed && !response.writableEnded) response.end();
    }
    function write(revision: number) {
      if (closed || response.destroyed || response.writableEnded || revision <= sentRevision) return;
      if (!authenticated()) return cleanup();
      sentRevision = revision;
      response.write(`id: ${revision}\nevent: rev\ndata: ${JSON.stringify({ revision })}\n\n`);
    }
    const sub = store.subscribeClaimTeam(draft, session.cred, write, cleanup);
    if (!sub) return json(response, 404, { error: "claim-team-lobby-unavailable" }, privateResponse);
    unsubscribe = sub.unsubscribe;
    request.socket?.setTimeout(0);
    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    });
    activeSseStreams.add(cleanup);
    observeStream?.("claim", request, response);
    response.write("retry: 3000\n\n");
    if (request.headers["last-event-id"] === String(sub.revision)) sentRevision = sub.revision;
    else write(sub.revision);
    keepalive = setInterval(() => {
      if (response.destroyed || response.writableEnded || !authenticated()) cleanup();
      else response.write(": keepalive\n\n");
    }, SSE_KEEPALIVE_MS);
    keepalive.unref?.();
    response.once("close", cleanup);
    response.once("error", cleanup);
  }

  function resolveQaFix(action: Record<string, unknown>, roomCode: string, cred: string, ts: number): boolean {
    if (!isObject(action.fix) || !("qaLocationId" in action.fix)) return true;
    if ((!allowHideSeekQa && !(allowPrivateFixtures && store.isDraftPlaytestRoom(roomCode))) || typeof action.fix.qaLocationId !== "string") {
      return false;
    }
    const fix = store.qaLocation(roomCode, cred, action.fix.qaLocationId, ts);
    if (!fix) return false;
    action.fix = fix;
    return true;
  }

  function ensureGuestCred(request: IncomingMessage, response: ServerResponse): string {
    const existing = credential(request, cookieName);
    if (existing) return existing;
    const fresh = randomBytes(32).toString("base64url");
    setCredential(request, response, cookieName, fresh, "/api", secureCookie);
    return fresh;
  }

  function reconcileGuest(request: IncomingMessage, response: ServerResponse, user: AuthUser, ts: number): string {
    const principal = `user:${user.userId}`;
    const guest = credential(request, cookieName);
    if (guest) {
      // Existing browsers can still hold the old rulebook-scoped cookie.
      store.migrateOwner(guest, principal, ts);
      clearCookie(request, response, cookieName, "/api/rulebooks", secureCookie, "Strict");
      clearCookie(request, response, cookieName, "/api", secureCookie, "Strict");
    }
    return principal;
  }

  function resolveReadCred(request: IncomingMessage, response: ServerResponse, ts: number): string | undefined {
    const user = resolveUser?.(request, response, ts);
    if (user) return reconcileGuest(request, response, user, ts);
    return credential(request, cookieName);
  }

  function resolveWriteSession(request: IncomingMessage, response: ServerResponse, ts: number): { cred: string; user: AuthUser | null } {
    const user = resolveUser?.(request, response, ts) ?? null;
    if (user) return { cred: reconcileGuest(request, response, user, ts), user };
    return { cred: ensureGuestCred(request, response), user: null };
  }

  function resolveWriteCred(request: IncomingMessage, response: ServerResponse, ts: number): string {
    return resolveWriteSession(request, response, ts).cred;
  }

  function requireSignedIn(request: IncomingMessage, response: ServerResponse, ts: number): { cred: string; user: AuthUser } | null {
    const user = resolveUser?.(request, response, ts) ?? null;
    if (!user) {
      json(response, 401, { error: "auth-required" });
      return null;
    }
    return { cred: `user:${user.userId}`, user };
  }

  function claimSession(request: IncomingMessage, response: ServerResponse, publicRoom?: string | null, createGuest = false) {
    if (publicRoom) return publicClaimSession(request, response, createGuest);
    const session = requireSignedIn(request, response, now());
    return session && { cred: session.cred,
      authenticated: () => resolveUser?.(request, undefined, now())?.userId === session.user.userId };
  }

  function publicClaimSession(request: IncomingMessage, response: ServerResponse, createGuest = false) {
    const user = resolveUser?.(request, response, now());
    let guest = credential(request, claimGuestCookie);
    if (!user && !guest && createGuest) {
      guest = randomBytes(32).toString("base64url");
      setCredential(request, response, claimGuestCookie, guest, "/api/rulebooks", secureCookie);
    }
    return { cred: { account: user ? `user:${user.userId}` : undefined, guest },
      authenticated: () => !user || resolveUser?.(request, undefined, now())?.userId === user.userId };
  }

  function requireAdmin(request: IncomingMessage, response: ServerResponse, ts: number) {
    const user = resolveUser?.(request, response, ts) ?? null;
    if (!ensureAdmin(user, response)) return null;
    return { cred: `user:${user.userId}`, user };
  }

  async function operatorPayments(request: IncomingMessage, response: ServerResponse, url: URL) {
    const admin = requireAdmin(request, response, now());
    if (!admin) return;
    if (!store.productionPaymentsEnabled) return json(response, 404, { error: "payment-operations-unavailable" }, privateResponse);
    const invalid = () => json(response, 400, { error: "invalid-payment-request" }, privateResponse);
    if (request.method === "GET") {
      const orderId = url.searchParams.get("orderId");
      const after = url.searchParams.get("after");
      if (orderId === null) {
        const queue = url.searchParams.get("queue");
        if ((after !== null && !productionOrderIdPattern.test(after)) || (queue !== null && queue !== "exceptions")) return invalid();
        return json(response, 200, store.operatorPaymentInventory(after ?? "", queue === "exceptions"), privateResponse);
      }
      const auditCursor = after === null ? 0 : Number(after);
      if (!productionOrderIdPattern.test(orderId) || (after !== null && !/^\d{1,16}$/.test(after)) || !Number.isSafeInteger(auditCursor)) {
        return invalid();
      }
      const record = store.operatorPaymentDetail(orderId, auditCursor);
      return record ? json(response, 200, record, privateResponse) : json(response, 404, { error: "order-not-found" }, privateResponse);
    }
    if (request.method !== "POST") return json(response, 405, { error: "method-not-allowed" }, privateResponse);
    if (!hasJsonBody(request)) return json(response, 415, { error: "invalid-payment-request" }, privateResponse);
    const raw = await requestBody(request, 128 * 1024);
    if (raw === undefined) return json(response, 413, { error: "invalid-payment-request" }, privateResponse);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return invalid(); }
    if (!isObject(body) || Object.keys(body).length !== 3) return invalid();
    const authorized = () => {
      const user = resolveUser?.(request, undefined, now());
      return user?.userId === admin.user.userId && user.role === "admin";
    };
    if (!authorized()) return json(response, 403, { error: "admin-required" }, privateResponse);
    if (body.type === "daily-report") {
      const report = store.operatorDailyPaymentReport(body.day, body.records);
      return report ? json(response, "error" in report ? 422 : 200, report, privateResponse) : invalid();
    }
    if (body.type !== "check" || typeof body.orderId !== "string" || !productionOrderIdPattern.test(body.orderId) ||
        typeof body.requestId !== "string" || !/^[\w-]{16,80}$/.test(body.requestId)) return invalid();
    const result = await store.checkProductionPayment(body.orderId, admin.user.userId, body.requestId, now, authorized);
    return json(response, result.ok ? 200 : result.status, result, privateResponse);
  }

  async function handle(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    const path = url.pathname;
    if (path === operatorPaymentsPath) return operatorPayments(request, response, url);
    if (request.method === "GET" && path === fieldTestPath + "/compare") {
      const timestamp = now();
      const organizer = requireSignedIn(request, response, timestamp);
      if (!organizer) return;
      const testIds = url.searchParams.getAll("testId");
      if (!testIds.every(isId)) return json(response, 400, { error: "invalid-field-comparison" }, privateResponse);
      const result = store.readFieldComparison(organizer.cred, testIds, timestamp);
      return json(response, result.ok ? 200 : result.status, result, privateResponse);
    }
    if (request.method === "GET" && path === fieldTestPath + "/analytics") {
      const timestamp = now();
      const organizer = requireSignedIn(request, response, timestamp);
      if (!organizer) return;
      const testId = url.searchParams.get("testId");
      if (!isId(testId)) return json(response, 400, { error: "invalid-request" }, privateResponse);
      const result = store.readFieldExperienceAnalytics(organizer.cred, testId, timestamp);
      return json(response, result.ok ? 200 : result.status, result, privateResponse);
    }
    if (request.method === "GET" && path === fieldFeedbackPath) {
      const testId = url.searchParams.get("testId");
      const roomCode = normalizeRoomCode(url.searchParams.get("roomCode"));
      const time = now();
      if (testId && !roomCode && isId(testId)) {
        const organizer = requireSignedIn(request, response, time);
        if (!organizer) return;
        const result = store.readOrganizerFieldFeedback(organizer.cred, testId, time);
        return json(response, result.ok ? 200 : result.status, result, privateResponse);
      }
      if (testId === null && isId(roomCode)) {
        const principal = resolveReadCred(request, response, time);
        if (!principal) return json(response, 404, { error: "room-not-found" }, privateResponse);
        const result = store.readParticipantFieldFeedback(principal, roomCode, time);
        return json(response, result.ok ? 200 : result.status, result, privateResponse);
      }
      return json(response, 400, { error: "invalid-request" }, privateResponse);
    }
    if (request.method === "GET" && path === fieldTestPath + "/metrics") {
      const organizer = requireSignedIn(request, response, now());
      if (!organizer) return;
      const testId = url.searchParams.get("testId");
      if (!isId(testId)) return json(response, 400, { error: "invalid-request" }, privateResponse);
      const result = store.readFieldMetrics(organizer.cred, testId, now());
      return json(response, result.ok ? 200 : result.status, result, privateResponse);
    }
    if (request.method === "GET" && path === fieldTestPath) {
      const organizer = requireSignedIn(request, response, now());
      if (!organizer) return;
      return json(response, 200, { tests: store.listFieldTests(organizer.cred) }, privateResponse);
    }
    if (request.method === "GET" && (path === communityPath || path.startsWith(communityPath + "/"))) {
      if (path === communityPath && url.searchParams.get("mine") === "1") {
        const signedIn = requireSignedIn(request, response, now());
        if (!signedIn) return;
        return json(response, 200, { communities: store.communities.list(signedIn.user.userId) }, privateResponse);
      }
      const slug = path.slice(communityPath.length + 1);
      if (!isId(slug)) return json(response, 404, { error: "community-not-found" });
      if (url.searchParams.get("manage") === "1") {
        const signedIn = requireSignedIn(request, response, now());
        if (!signedIn) return;
        const result = store.communities.manage(slug, signedIn.user.userId, now());
        return result ? json(response, 200, result, privateResponse)
          : json(response, 403, { error: "community-owner-only" }, privateResponse);
      }
      const community = store.communities.publicProfile(slug);
      return community
        ? json(response, 200, { community, editions: store.listPublicListings(undefined, true, slug) })
        : json(response, 404, { error: "community-not-found" });
    }
    if (request.method === "GET" && path === knowledgePath) {
      const signedIn = requireSignedIn(request, response, now());
      if (!signedIn) return;
      const draft = studioDraftInput(url.searchParams.get("packId"), Number(url.searchParams.get("version")));
      if (!draft) return json(response, 400, { error: "invalid-request" });
      const scope = store.ownedStudioDraft(signedIn.cred, draft.packId, draft.version);
      if (!scope) return json(response, 403, { error: "owner-only" });
      return json(response, 200, { ok: true, docs: store.studioKnowledge.listStudioDocs(scope) }, privateResponse);
    }
    if (request.method === "DELETE" && path.startsWith(knowledgePath + "/")) {
      const signedIn = requireSignedIn(request, response, now());
      if (!signedIn) return;
      const docId = path.slice(knowledgePath.length + 1);
      if (!isId(docId)) return json(response, 400, { error: "invalid-request" });
      if (!store.deleteStudioDoc(signedIn.cred, docId)) return json(response, 403, { error: "owner-only" });
      return json(response, 200, { ok: true }, privateResponse);
    }
    if (request.method === "GET" && path === "/api/rulebooks/catalog/previews") {
      const isProd = (process.env.NODE_ENV ?? "").toLowerCase() === "production" ||
        (process.env.KELANA_ENV ?? "").toLowerCase() === "production" ||
        (process.env.KELANA_ENV ?? "").toLowerCase() === "public";
      if (isProd) {
        return json(response, 404, { ok: false, error: "preview-unavailable" }, privateResponse);
      }
      const signedIn = requireSignedIn(request, response, now());
      if (!signedIn) return;
      return json(response, 200, {
        ok: true,
        previews: store.listAuthorizedClaimPreviews(signedIn.cred, process.env),
      }, privateResponse);
    }
    if (request.method === "GET" && path === "/api/rulebooks/catalog") {
      const ts = now();
      const user = resolveUser?.(request, response, ts) ?? null;
      const member = user ? `user:${user.userId}` : credential(request, cookieName);
      const ownership = member
        ? store.getCallerOwnership(member, ts)
        : { ownedPackIds: [], entitlements: [] };
      const editions = store.listPublicListings(undefined, true);
      json(response, 200, {
        editions,
        ...(store.productionPaymentsEnabled ? {
          productionCheckout: editions
            .filter(({ packId, version }) => store.productionCheckout(packId, version))
            .map(({ packId, version }) => ({ packId, version })),
        } : {}),
        sharedRecaps: store.listPublicRecaps(),
        activeRooms: [
          ...(member ? store.listActiveRooms(member, ts).filter(room => allowPrivateFixtures || !store.isQaRoom(room.roomCode)) : []),
          ...store.listActivePublicClaimRooms({ account: user ? member : undefined, guest: credential(request, claimGuestCookie) }),
        ],
        ownedPackIds: ownership.ownedPackIds,
        entitlements: ownership.entitlements,
        allowSandboxCheckout,
        auth: {
          authenticated: Boolean(user),
          user,
          allowSandboxOtp: Boolean(allowSandboxAuthOtp),
        },
      });
      return;
    }
    if (request.method === "GET" && path === "/api/rulebooks/shared") {
      const edition = url.searchParams.get("edition") ?? undefined;
      const rawVersion = url.searchParams.get("version");
      let version: number | undefined;
      if (rawVersion !== null) {
        const parsed = Number(rawVersion);
        if (!Number.isSafeInteger(parsed) || parsed < 1) return json(response, 400, { error: "invalid-request" });
        version = parsed;
      }
      return json(response, 200, { recaps: store.listPublicRecaps(edition, version) });
    }
    const sharedRoute = /^\/api\/rulebooks\/shared\/(SR-[\dA-F]{12})$/.exec(path);
    if (request.method === "GET" && sharedRoute) {
      const recap = store.readPublicRecap(sharedRoute[1]);
      return recap ? json(response, 200, { recap }) : json(response, 404, { error: "shared-recap-unavailable" });
    }
    if (request.method === "GET" && path === "/api/rulebooks/recaps") {
      const member = resolveReadCred(request, response, now());
      return json(response, 200, { recaps: member ? store.listRecaps(member) : [] });
    }
    const recapRoute = /^\/api\/rulebooks\/recaps\/((?:RC|RB)-[\dA-F]{6})$/.exec(path);
    if (request.method === "GET" && recapRoute) {
      const member = resolveReadCred(request, response, now());
      const detail = member ? store.readRecapDetail(recapRoute[1], member) : undefined;
      return detail ? json(response, 200, detail) : json(response, 404, { error: "recap-unavailable" });
    }
    if (request.method === "GET" && path === "/api/rulebooks") {
      const role = url.searchParams.get("role") ?? "public";
      const rawFormat = url.searchParams.get("format");
      const format: RulebookFormat | undefined =
        rawFormat === "hide-and-seek" || rawFormat === "claim-the-city" ? rawFormat : undefined;
      const ts = now();
      if (role === "reviewer") {
        if (!requireAdmin(request, response, ts)) return;
        const status = url.searchParams.get("status");
        if ((status !== null && status !== "submitted" && status !== "published" && status !== "paused") ||
            (rawFormat !== null && format === undefined)) {
          return json(response, 400, { error: "invalid-request" });
        }
        return json(response, 200, { role, versions: store.listReviewVersions(status ?? undefined, format) });
      }
      const listings = store.listPublicListings(format);
      if (role === "writer") {
        const signedIn = requireSignedIn(request, response, ts);
        if (!signedIn) return;
        const { versions, earnings, communities } = store.creatorStudio(signedIn.cred);
        const ownership = store.getCallerOwnership(signedIn.cred, ts);
        json(response, 200, {
          role,
          listings,
          versions: versions.filter(record => !hiddenPreview(record) && (!format || record.format === format)).map(record => studioRecord(record, store)),
          earnings,
          communities,
          ownedPackIds: ownership.ownedPackIds,
          entitlements: ownership.entitlements,
          isAdmin: signedIn.user.role === "admin",
        }, privateResponse);
        return;
      }
      const member = resolveReadCred(request, response, ts);
      const ownership = member
        ? store.getCallerOwnership(member, ts)
        : { ownedPackIds: [], entitlements: [] };
      json(response, 200, {
        role: "public",
        listings,
        ownedPackIds: ownership.ownedPackIds,
        entitlements: ownership.entitlements,
        allowHideSeekQa,
        allowSandboxCheckout,
      });
      return;
    }

    const claimInviteRoute = /^\/api\/rulebooks\/claim-team\/invites\/(C-[0-9A-HJKMNP-TV-Z]{10})$/.exec(path);
    if (request.method === "GET" && claimInviteRoute) {
      const invite = store.findClaimInvitation(claimInviteRoute[1], publicClaimSession(request, response).cred);
      return invite ? json(response, 200, { invitation: invite }, privateResponse)
        : json(response, 404, { error: "claim-invite-closed" }, privateResponse);
    }
    const publicRoom = url.searchParams.get("claimRoom");
    if (publicRoom !== null && !isPublicClaimRoom(publicRoom)) return json(response, 404, { error: "not-found" }, privateResponse);
    if (!allowPrivateFixtures) {
      const room = /^\/api\/rulebooks\/rooms\/([^/]+)/.exec(path);
      let roomCode: string | undefined;
      try { if (room) roomCode = normalizeRoomCode(decodeURIComponent(room[1])); }
      catch { return json(response, 404, { error: "not-found" }, privateResponse); }
      if ((!publicRoom && path.startsWith("/api/rulebooks/claim-team/")) || (roomCode && store.isQaRoom(roomCode))) {
        return json(response, 404, { error: "not-found" }, privateResponse);
      }
      if (path === "/api/rulebooks/midtrans-notification") {
        return json(response, 403, { error: "checkout-unavailable" });
      }
    }

    const claimTeamEvents = /^\/api\/rulebooks\/claim-team\/(?:(tabletop|sandbox)\/)?([\w-]+)\/(\d+)\/events$/.exec(path);
    if (request.method === "GET" && claimTeamEvents) {
      const draft = studioDraftInput(claimTeamEvents[2], Number(claimTeamEvents[3]));
      if (!draft) return json(response, 400, { error: "invalid-request" }, privateResponse);
      if (publicRoom && claimTeamEvents[1]) return json(response, 404, { error: "not-found" }, privateResponse);
      return streamClaimTeam(request, response, {
        ...draft, roomMode: claimTeamEvents[1] === "tabletop" ? "competitive-tabletop" : claimTeamEvents[1] === "sandbox" ? "sandbox" : "real-gps",
        ...(publicRoom ? { publicRoom } : {}),
      });
    }

    const claimTeamPhoto = /^\/api\/rulebooks\/claim-team\/(tabletop\/)?photos\/([\w-]+)\/(\d+)\/([\w-]+)\/(\d+)$/.exec(path);
    if (request.method === "GET" && claimTeamPhoto) {
      if (publicRoom && claimTeamPhoto[1]) return json(response, 404, { error: "not-found" }, privateResponse);
      const session = claimSession(request, response, publicRoom);
      if (!session) return;
      const draft = studioDraftInput(claimTeamPhoto[2], Number(claimTeamPhoto[3]));
      const photoIndex = Number(claimTeamPhoto[5]);
      if (!draft || !Number.isSafeInteger(photoIndex) || photoIndex < 0) {
        return json(response, 400, { error: "invalid-request" }, privateResponse);
      }
      const result = store.readClaimTeamPhoto(
        session.cred,
        draft.packId,
        draft.version,
        claimTeamPhoto[4],
        photoIndex,
        claimTeamPhoto[1] ? "competitive-tabletop" : "real-gps",
        publicRoom ?? undefined,
      );
      if (!result.ok) {
        return json(response, result.status, { ok: false, error: result.error }, privateResponse);
      }
      response.writeHead(200, {
        "Content-Type": result.contentType,
        "Content-Length": result.bytes.byteLength,
        "Cache-Control": "private, no-store",
        Pragma: "no-cache",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(Buffer.from(result.bytes));
      return;
    }

    const photoRoute = /^\/api\/rulebooks\/rooms\/([\w-]+)\/photos\/([\w-]+)$/.exec(path);
    if (request.method === "GET" && photoRoute) {
      const cred = resolveReadCred(request, response, now());
      const photo = cred && store.viewRoomPhoto(photoRoute[1], cred, photoRoute[2], store.roomTime(photoRoute[1], now()));
      if (!photo) return json(response, 404, { error: "photo-not-found" });
      response.writeHead(200, {
        "Content-Type": "image/jpeg",
        "Content-Length": photo.length,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(photo);
      return;
    }

    const eventsRoute = /^\/api\/rulebooks\/rooms\/([\w-]+)\/events$/.exec(path);
    if (request.method === "GET" && eventsRoute) {
      const cred = resolveReadCred(request, response, now());
      if (!cred) return json(response, 404, { error: "room-not-found" });
      const roomCode = decodeURIComponent(eventsRoute[1]);
      const authenticated = () => {
        if (!cred.startsWith("user:")) return true;
        const user = resolveUser?.(request, undefined, now());
        return Boolean(user && cred === `user:${user.userId}`);
      };
      let closed = false;
      let keepalive: ReturnType<typeof setInterval> | undefined;
      let unsubscribe: (() => void) | undefined;

      const writeEvent = (event: RoomStreamEvent, initial = false) => {
        if (closed || response.writableEnded || response.destroyed) return;
        if (!authenticated()) return cleanup();
        if (event.type === "presence") {
          if (!response.write(`event: presence\ndata: ${JSON.stringify({ positions: event.positions, now: event.now })}\n\n`)) cleanup();
          return;
        }
        const retry = initial ? "retry: 3000\n" : "";
        if (!response.write(`${retry}id: ${event.stateRev}\nevent: rev\ndata: ${JSON.stringify({ stateRev: event.stateRev, now: event.now })}\n\n`)) cleanup();
      };

      const cleanup = () => {
        if (closed) return;
        closed = true;
        activeSseStreams.delete(cleanup);
        if (keepalive !== undefined) {
          clearInterval(keepalive);
          keepalive = undefined;
        }
        unsubscribe?.();
        unsubscribe = undefined;
        if (!response.writableEnded && !response.destroyed) {
          response.end();
        }
      };

      const sub = store.subscribeRoom(
        roomCode,
        cred,
        now(),
        (event) => writeEvent(event),
        cleanup,
      );
      if (!sub.ok) return json(response, 404, { error: "room-not-found" });
      unsubscribe = sub.unsubscribe;

      request.socket?.setTimeout(0);
      response.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "private, no-store, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      response.flushHeaders?.();
      activeSseStreams.add(cleanup);
      observeStream?.(sub.format === "claim-the-city" ? "claim" : "seek", request, response);
      writeEvent({ type: "rev", stateRev: sub.stateRev, now: sub.now }, true);
      if (sub.presence) writeEvent({ type: "presence", ...sub.presence });
      if (closed) return;

      keepalive = setInterval(() => {
        if (closed || response.writableEnded || response.destroyed || !authenticated()) {
          cleanup();
          return;
        }
        if (!response.write(": keepalive\n\n")) cleanup();
      }, SSE_KEEPALIVE_MS);
      keepalive.unref?.();

      request.on("close", cleanup);
      response.on("close", cleanup);
      response.on("error", cleanup);
      return;
    }

    const inviteRoute = /^\/api\/rulebooks\/rooms\/([^/]+)\/invite$/.exec(path);
    if (request.method === "GET" && inviteRoute) {
      let roomCode: string;
      try {
        roomCode = normalizeRoomCode(decodeURIComponent(inviteRoute[1]));
      } catch {
        return json(response, 404, { error: "room-not-found" });
      }
      const cred = resolveWriteCred(request, response, now());
      const invite = store.viewRoomInvite(roomCode, cred);
      return invite ? json(response, 200, invite) : json(response, 404, { error: "room-not-found" });
    }

    if (request.method === "GET" && path.startsWith("/api/rulebooks/rooms/")) {
      const roomCode = decodeURIComponent(path.slice("/api/rulebooks/rooms/".length));
      const ts = now();
      const { cred, user } = resolveWriteSession(request, response, ts);
      const includeBoard = url.searchParams.get("includeBoard") !== "0";
      const roomNow = store.roomTime(roomCode, ts);
      const requestedAction = url.searchParams.get("action");
      const actionId = requestedAction && /^[\w-]{1,100}$/.test(requestedAction) ? requestedAction : undefined;
      const view = store.viewRoom(roomCode, cred, roomNow, { includeBoard, actionId });
      if (!view) return json(response, 404, { error: "room-not-found", ...(request.headers["x-room-restore"] === "1" ? { signedIn: Boolean(user) } : {}) }, privateResponse);
      if (actionId) return json(response, 200, view, privateResponse);
      const roleTag = view.format === "hide-and-seek" ? view.room.role : view.room.isSolo ? "solo" : "group";
      const promptTag = view.activity.prompt?.id ?? "";
      const presenceTag =
        view.format === "claim-the-city" && view.room.seatPositions?.length
          ? view.room.seatPositions
              .map((p) => `${p.seatId}:${p.at}:${p.latitude.toFixed(5)}:${p.longitude.toFixed(5)}:${p.source}`)
              .sort()
              .join("|")
          : "";
      const etagDigest = createHash("sha256")
        .update(`${roomCode}:${view.room.seatId}:${roleTag}:${view.stateRev}:${includeBoard ? 1 : 0}:${promptTag}:${presenceTag}`)
        .digest("base64url")
        .slice(0, 22);
      const etag = `"rb-${etagDigest}"`;
      const ifNoneMatch = request.headers["if-none-match"];
      const matched = typeof ifNoneMatch === "string" && ifNoneMatch.split(",").some((part) => {
        const cleaned = part.trim().replace(/^W\//i, "");
        return cleaned === "*" || cleaned === etag;
      });
      if (matched) {
        response.writeHead(304, {
          "Cache-Control": "private, no-cache",
          ETag: etag,
          Vary: "Accept-Encoding",
          "X-Server-Now": String(roomNow),
        });
        response.end();
        return;
      }
      json(response, 200, view, {
        "Cache-Control": "private, no-cache",
        ETag: etag,
        "X-Server-Now": String(roomNow),
      });
      return;
    }

    if (request.method !== "POST") {
      json(response, 405, { error: "method-not-allowed" });
      return;
    }
    const isStudioSuggestion = path === "/api/rulebooks/studio/ai-suggest";
    const isKnowledgeIngest = path === knowledgePath + "/ingest";
    const isStudioChat = path === chatPath;
    const isStudioGeoSeed = path === geoSeedPath;
    const claimTeamUpload = /^\/api\/rulebooks\/claim-team\/([\w-]+)\/(\d+)\/submit$/.exec(path);
    const uploadSession = claimTeamUpload ? claimSession(request, response, publicRoom) : null;
    if (claimTeamUpload && !uploadSession) return;
    const uploadEdition = claimTeamUpload ? studioDraftInput(claimTeamUpload[1], Number(claimTeamUpload[2])) : undefined;
    if (claimTeamUpload && !uploadEdition) return json(response, 400, { error: "invalid-request" }, privateResponse);
    if (publicRoom && uploadEdition && uploadSession && typeof uploadSession.cred !== "string" && !uploadSession.cred.account) {
      const access = store.claimGuestPhotoAccess({ ...uploadEdition, publicRoom }, uploadSession.cred);
      if (!access.ok) return json(response, access.status, access, privateResponse);
    }
    const isPrivateStudioPost = isStudioSuggestion || isKnowledgeIngest || isStudioChat || isStudioGeoSeed;
    const studioCreator = isPrivateStudioPost ? requireSignedIn(request, response, now()) : null;
    if (isPrivateStudioPost && !studioCreator) return;
    if (!hasJsonBody(request)) {
      json(response, 415, { error: "invalid-request" });
      return;
    }
    const photoUpload = path === "/api/rulebooks/seek-photo" || path === "/api/rulebooks/claim-photo";
    const bodyLimit = path === communityPath || path === fieldTestPath || path === fieldFeedbackPath
      ? 16 * 1024 : isKnowledgeIngest ? maxStudioKnowledgeBody : isStudioSuggestion || isStudioGeoSeed ? 32 * 1024 : 512 * 1024;
    const raw = await requestBody(request, claimTeamUpload ? 8 * 1024 * 1024 : photoUpload ? maxBase64Length + 1024 : bodyLimit);
    if (raw === undefined) return json(response, 413, { error: "invalid-request" });
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(response, 400, { error: "invalid-request" });
    }
    if (!isObject(body)) return json(response, 400, { error: "invalid-request" });
    if (!allowPrivateFixtures && typeof body.roomCode === "string" && store.isQaRoom(normalizeRoomCode(body.roomCode))) {
      return json(response, 404, { error: "not-found" }, privateResponse);
    }
    if (uploadEdition && uploadSession) {
      const authenticated = uploadSession.authenticated;
      if (!authenticated()) return json(response, 401, { error: "auth-required" }, privateResponse);
      const result = await store.claimTeamLobbyAction(uploadSession.cred, uploadEdition.packId, uploadEdition.version, {
        type: "claim-team-match-action", action: { ...body, type: "submit" },
      }, authenticated, "real-gps", publicRoom ?? undefined);
      return json(response, result.ok ? 200 : typeof result.status === "number" ? result.status : 400, result, privateResponse);
    }

    if (studioCreator) {
      if (isStudioGeoSeed) {
        const input = studioDraftInput(body.packId, body.version);
        const { boundaryPolygon, startPoint } = body;
        const { id, name, accessNotes } = isObject(startPoint) ? startPoint : {};
        if (!input || !Array.isArray(boundaryPolygon) || boundaryPolygon.length < 3 || !boundaryPolygon.every(isValidCoordinate) ||
            typeof id !== "string" || typeof name !== "string" || typeof accessNotes !== "string" || !isValidCoordinate(startPoint)) {
          return json(response, 400, { error: "invalid-request" }, privateResponse);
        }
        const draft = store.loadEditableStudioDraft(studioCreator.cred, input.packId, input.version);
        if (!draft || draft.format !== "hide-and-seek") return json(response, 403, { error: "owner-only" }, privateResponse);
        const point = ({ latitude, longitude }: { latitude: number; longitude: number }) => ({ latitude, longitude });
        const snapshot = await store.seedGeoFromOfficialFixture({
          id: draft.snapshot.id, boundaryPolygon: boundaryPolygon.map(point),
          startPoint: { ...point(startPoint), id, name, accessNotes },
          transitModes: [], poiCategories: [],
        });
        return json(response, 200, { ok: true, snapshot }, privateResponse);
      }
      const privateValues = [
        studioCreator.user.userId,
        studioCreator.user.email,
        credential(request, AUTH_SESSION_COOKIE) ?? "",
        credential(request, cookieName) ?? "",
      ];
      if (isStudioChat) {
        const input = studioDraftInput(body.packId, body.version);
        if (!input) return json(response, 400, { error: "invalid-request" }, privateResponse);
        const draft = store.loadEditableStudioDraft(studioCreator.cred, input.packId, input.version);
        if (!draft) return json(response, 403, { error: "owner-only" }, privateResponse);
        const retryAfter = studioAi.rateLimit(studioCreator.user.userId, now());
        if (retryAfter !== undefined) return json(response, 429, { error: "rate-limited" },
          { ...privateResponse, "Retry-After": String(retryAfter) });
        const result = await chat(studioCreator.user.userId, draft, body, privateValues);
        return result.ok ? json(response, 200, result.data, privateResponse)
          : json(response, result.status, { error: result.error }, privateResponse);
      }
      let scope;
      if (isKnowledgeIngest || body.packId !== undefined || body.version !== undefined) {
        const draft = studioDraftInput(body.packId, body.version);
        if (!draft) return json(response, 400, { error: "invalid-request" });
        scope = store.ownedStudioDraft(studioCreator.cred, draft.packId, draft.version);
        if (!scope) return json(response, 403, { error: "owner-only" });
      }
      if (isKnowledgeIngest && scope) {
        if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 120) {
          return json(response, 400, { error: "invalid-document" });
        }
        const parsed = await parseStudioDocument(body);
        if (!parsed.ok) return json(response, parsed.status, { error: parsed.error, message: parsed.message });
        const result = store.ingestStudioDoc(studioCreator.cred, scope.packId, scope.version, {
          title: studioAi.sanitizeReference(body.title, privateValues),
          text: studioAi.sanitizeReference(parsed.text, privateValues),
          now: now(),
        });
        if (!result) return json(response, 403, { error: "owner-only" });
        if (!result.ok) {
          const status = { "document-limit": 409, "document-too-large": 413, "invalid-document": 400 }[result.error];
          return json(response, status, { error: result.error });
        }
        return json(response, 200, result, privateResponse);
      }
      if (scope && body.format !== scope.format) return json(response, 400, { error: "invalid-request" });
      const result = await studioAi.suggest(studioCreator.user.userId, body, privateValues, scope);
      if (result.ok) return json(response, 200, result.data, privateResponse);
      return json(response, result.status, { error: result.error },
        result.status === 429 ? { "Retry-After": String(result.retryAfter) } : undefined);
    }

    const ts = now();

    if (path === fieldFeedbackPath) {
      const roomCode = normalizeRoomCode(body.roomCode);
      const { revision } = body;
      if (!isId(roomCode) || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 ||
          (body.withdraw !== undefined && typeof body.withdraw !== "boolean")) {
        return json(response, 400, { error: "invalid-request" }, privateResponse);
      }
      const principal = resolveReadCred(request, response, ts);
      if (!principal) return json(response, 404, { error: "room-not-found" }, privateResponse);
      const withdraw = body.withdraw === true;
      if (body.type === "report") {
        const report = normalizeFieldReport(body.report);
        if (report) {
          const result = store.writeParticipantFieldFeedback(principal, roomCode, { type: "report", report, revision, withdraw }, ts);
          return json(response, result.ok ? 200 : result.status, result, privateResponse);
        }
      }
      if (body.type === "survey") {
        const survey = withdraw ? undefined : normalizeFieldSurvey(body.response);
        if (withdraw || survey) {
          const result = store.writeParticipantFieldFeedback(principal, roomCode, { type: "survey", response: survey, revision }, ts);
          return json(response, result.ok ? 200 : result.status, result, privateResponse);
        }
      }
      return json(response, 400, { error: "invalid-request" }, privateResponse);
    }

    if (path === fieldTestPath) {
      if (body.type === "record-error") {
        const roomCode = normalizeRoomCode(body.roomCode);
        if (!isId(roomCode) || !isId(body.actionId) || !isFieldTechnicalError(body.error)) {
          return json(response, 400, { error: "invalid-request" }, privateResponse);
        }
        const principal = resolveReadCred(request, response, ts);
        if (!principal || !store.recordFieldClientError(principal, roomCode, body.actionId, body.error, ts)) {
          return json(response, 404, { error: "room-not-found" }, privateResponse);
        }
        return json(response, 200, { ok: true }, privateResponse);
      }
      if (body.type === "preview-invite" || body.type === "join") {
        const token = body.token;
        if (typeof token !== "string" || !/^[a-zA-Z0-9_-]{43,64}$/.test(token)) {
          return json(response, 404, { error: "field-invite-unavailable" }, privateResponse);
        }
        if (body.type === "preview-invite") {
          const invitation = store.previewFieldInvite(token, ts);
          return invitation ? json(response, 200, { ok: true, invitation }, privateResponse)
            : json(response, 404, { error: "field-invite-unavailable" }, privateResponse);
        }
        if (body.consent !== true) {
          return json(response, 400, { error: "field-consent-required" }, privateResponse);
        }
        const participant = resolveWriteSession(request, response, ts);
        const joined = store.joinFieldTest(token, participant.cred, resolveSeatName(body.name, participant.user, "Peserta"), ts);
        const status = joined.ok ? 200 : joined.error === "field-invite-unavailable" ? 404 : 400;
        return json(response, status, joined, privateResponse);
      }
      const organizer = requireSignedIn(request, response, ts);
      if (!organizer) return;
      if (body.type === "create") {
        const draft = studioDraftInput(body.packId, body.version);
        const readiness = body.readiness;
        if (!draft || typeof body.label !== "string" || !isObject(readiness) ||
            typeof readiness.organizerContact !== "string" || typeof readiness.weatherPlan !== "string" ||
            typeof readiness.stopPlan !== "string") {
          return json(response, 400, { error: "invalid-field-readiness" }, privateResponse);
        }
        const result = store.createFieldTest(organizer.cred, {
          ...draft,
          label: body.label,
          plan: body.plan,
          readiness: {
            publicAccess: readiness.publicAccess === true,
            openingHours: readiness.openingHours === true,
            startAndRegroup: readiness.startAndRegroup === true,
            organizerContact: readiness.organizerContact,
            weatherPlan: readiness.weatherPlan,
            stopPlan: readiness.stopPlan,
          },
        }, ts);
        return json(response, result.ok ? 200 : result.status, result, privateResponse);
      }
      if (!isId(body.testId)) return json(response, 400, { error: "invalid-request" }, privateResponse);
      if (body.type === "add-iteration-note") {
        if (!isId(body.noteId) || (body.kind !== "observation" && body.kind !== "next-action") || typeof body.text !== "string") {
          return json(response, 400, { error: "invalid-field-note" }, privateResponse);
        }
        const saved = store.appendFieldIterationNote(organizer.cred, body.testId, {
          id: body.noteId, kind: body.kind, text: body.text,
        }, ts);
        return json(response, saved.ok ? 200 : saved.status, saved, privateResponse);
      }
      let result;
      if (body.type === "open-room") {
        const mode = body.mode === "solo" || body.mode === "group" ? body.mode : undefined;
        result = store.openFieldRoom(organizer.cred, body.testId, resolveSeatName(null, organizer.user, "Koordinator"), ts, mode);
      } else if (body.type === "stop") {
        result = store.stopFieldTest(organizer.cred, body.testId, ts);
      } else if (body.type === "delete-metrics") {
        const deletion = store.deleteFieldMetrics(organizer.cred, body.testId, ts);
        return json(response, deletion.ok ? 200 : deletion.status, deletion, privateResponse);
      } else if (body.type === "renew-invite" || body.type === "revoke-invite") {
        const roomCode = normalizeRoomCode(body.roomCode);
        if (!isId(roomCode)) return json(response, 400, { error: "invalid-request" }, privateResponse);
        result = store.manageFieldInvite(organizer.cred, body.testId, roomCode, body.type === "renew-invite" ? "renew" : "revoke", ts);
      } else {
        return json(response, 400, { error: "invalid-request" }, privateResponse);
      }
      return json(response, result.ok ? 200 : result.status, result, privateResponse);
    }

    if (path === communityPath) {
      const signedIn = requireSignedIn(request, response, ts);
      if (!signedIn) return;
      const result = store.communities.change(signedIn.user, body, ts);
      return result.status === 200
        ? json(response, 200, { ok: true, ...result.data }, privateResponse)
        : json(response, result.status, { error: result.error }, privateResponse);
    }

    if (path === "/api/rulebooks/studio/curate-pois") {
      const signedIn = requireSignedIn(request, response, ts);
      if (!signedIn) return;
      const result = await poiCurator.curate(signedIn.cred, body);
      if (result.ok) return json(response, 200, result.data, { "Cache-Control": "private, no-store" });
      return json(response, result.status, { error: result.error },
        result.status === 429 ? { "Retry-After": String(result.retryAfter) } : undefined);
    }

    const presenceRoute = /^\/api\/rulebooks\/rooms\/([^/]+)\/presence$/.exec(path);
    if (presenceRoute) {
      const cred = resolveReadCred(request, response, ts);
      if (!cred) return json(response, 404, { error: "room-not-found" });
      const roomCode = decodeURIComponent(presenceRoute[1]);
      const fix = (isObject(body.fix) ? body.fix : body) as unknown as LocationFix;
      const roomNow = store.roomTime(roomCode, ts);
      const res = store.updateClaimPresence(roomCode, cred, fix, roomNow);
      if (!res.ok) {
        const headers =
          res.status === 429 && res.retryAfterMs !== undefined
            ? { "Retry-After": String(Math.max(1, Math.ceil(res.retryAfterMs / 1000))) }
            : undefined;
        return json(response, res.status, { error: res.error, ...(res.retryAfterMs !== undefined ? { retryAfterMs: res.retryAfterMs } : {}) }, headers);
      }
      return json(response, 200, { ok: true, position: res.position, broadcast: res.broadcast, now: res.now });
    }

    const recapShareRoute = /^\/api\/rulebooks\/recaps\/((?:RC|RB)-[\dA-F]{6})\/(share|unshare)$/.exec(path);
    if (recapShareRoute) {
      const member = resolveReadCred(request, response, ts);
      if (!member) return json(response, 404, { error: "recap-unavailable" });
      const [, matchId, action] = recapShareRoute;
      if (action === "unshare") {
        const result = store.unshareRecap(matchId, member);
        return result ? json(response, 200, result) : json(response, 404, { error: "recap-unavailable" });
      }
      const rawAliases = body.aliases;
      if (rawAliases !== undefined && !isObject(rawAliases)) {
        return json(response, 400, { error: "invalid-request" });
      }
      const aliases: Record<string, string> | undefined = rawAliases
        ? Object.fromEntries(
            Object.entries(rawAliases).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
          )
        : undefined;
      if (body.useApprovedRoomNames !== undefined && typeof body.useApprovedRoomNames !== "boolean") {
        return json(response, 400, { error: "invalid-request" });
      }
      const result = store.shareRecap(
        matchId,
        member,
        { aliases, useApprovedRoomNames: body.useApprovedRoomNames === true },
        ts,
      );
      return result ? json(response, 200, result) : json(response, 404, { error: "recap-unavailable" });
    }

    if (path === "/api/rulebooks/seek-photo") {
      const { roomCode, questionId, actionId, photoBase64 } = body;
      const cred = resolveReadCred(request, response, ts);
      if (!cred || typeof roomCode !== "string" || typeof questionId !== "string" ||
          typeof actionId !== "string" || actionId.length < 1 || actionId.length > 100 || typeof photoBase64 !== "string") {
        return json(response, 400, { error: "invalid-request" });
      }
      const reply = await store.answerSeekPhoto(roomCode, cred, questionId, actionId, photoBase64, () => store.roomTime(roomCode, now()));
      return json(response, reply.error ? 400 : 200, reply);
    }

    if (path === "/api/rulebooks/claim-photo") {
      const { roomCode, landmarkId, curseInstanceId, actionId, photoBase64 } = body;
      const cred = resolveReadCred(request, response, ts);
      const validId = (id: unknown): id is string => typeof id === "string" && id.length > 0;
      const target = validId(landmarkId) && curseInstanceId === undefined ? { landmarkId }
        : validId(curseInstanceId) && landmarkId === undefined ? { curseInstanceId } : null;
      if (!cred || !validId(roomCode) || !target || !validId(actionId) || actionId.length > 100 || typeof photoBase64 !== "string") {
        return json(response, 400, { error: "invalid-request" });
      }
      const reply = await store.submitClaimPhoto(roomCode, cred, actionId, photoBase64, target, now);
      return json(response, reply.error ? 400 : 200, reply);
    }

    if (path === productionNotificationPath) {
      if (!store.productionPaymentsEnabled) return json(response, 403, { error: "checkout-unavailable" });
      const payload = body as Partial<MidtransNotificationPayload>;
      if (typeof payload.order_id !== "string" || !productionOrderIdPattern.test(payload.order_id) ||
          typeof payload.signature_key !== "string") return json(response, 400, { error: "invalid-notification" });
      const result = await store.settleVerifiedOrder(payload.order_id, undefined, "Host", payload, ts);
      if (result.ok) return json(response, 200, { ok: true });
      if (result.error === "payment-provider-unavailable") return json(response, 503, { error: result.error });
      if (result.error.startsWith("payment-") || result.error === "order-expired" || result.error === "amount-or-currency-mismatch") {
        return json(response, 200, { ok: true });
      }
      return json(response, 400, { error: "invalid-notification" });
    }

    if (path === "/api/rulebooks/midtrans-notification") {
      const payload = body as Partial<MidtransNotificationPayload> & { hostName?: string };
      if (typeof payload.order_id !== "string") return json(response, 400, { error: "invalid-request" });
      const res = await store.settleVerifiedOrder(
        payload.order_id,
        undefined,
        resolveSeatName(payload.hostName, null, "Host"),
        payload,
        ts,
      );
      json(response, res.ok ? 200 : 400, res);
      return;
    }

    if (path === "/api/rulebooks/catalog") {
      const { type, edition, version, mode, requestId } = body;
      if (typeof edition !== "string" || !edition || typeof version !== "number" ||
          !Number.isSafeInteger(version) || version < 1 || (mode !== "solo" && mode !== "group") ||
          typeof requestId !== "string" || !/^[\w-]{16,80}$/.test(requestId)) {
        return json(response, 400, { error: "invalid-request" });
      }
      if (type === "play") {
        const { cred, user } = resolveWriteSession(request, response, ts);
        const hostName = resolveSeatName(body.hostName, user, "Host");
        const result = store.createFreeRoomFromRulebook(edition, version, cred, hostName, ts, false, mode, requestId);
        const status = result.ok ? 200 : result.error === "entitlement-active-room-exists" ? 409 : 400;
        return json(response, status, result);
      }
      if (type !== "buy" && type !== "check-payment" && type !== "simulate-payment") {
        return json(response, 400, { error: "invalid-request" });
      }
      const signedIn = requireSignedIn(request, response, ts);
      if (!signedIn) return;
      if (!allowSandboxCheckout && (!store.productionPaymentsEnabled || type === "simulate-payment")) {
        return json(response, 403, { error: "checkout-unavailable" });
      }
      if (type === "buy") {
        const result = await store.createOrder(signedIn.cred, edition, version, ts, mode, requestId);
        const status = result.ok ? 200 : result.error === "pack-already-owned" ? 409 : 400;
        return json(response, status, result);
      }
      const order = store.viewCatalogOrder(signedIn.cred, edition, version, mode, requestId);
      if (!order) return json(response, 404, { error: "order-not-found" });
      if (type === "simulate-payment" && order.paymentMode !== "recorded-sandbox") {
        return json(response, 400, { error: "simulation-unavailable" });
      }
      const hostName = resolveSeatName(body.hostName, signedIn.user, "Host");
      const settlement = await store.settleVerifiedOrder(order.orderId, signedIn.cred, hostName,
        type === "simulate-payment" ? { transaction_status: "settlement", status_code: "200" } : undefined, ts);
      return json(response, settlement.ok ? 200 : 400, settlement);
    }

    if (path === "/api/rulebooks/question-preview") {
      const { roomCode, family, itemId } = body;
      if (typeof roomCode !== "string" || typeof itemId !== "string" ||
          (family !== "radar" && family !== "matching" && family !== "measuring" && family !== "tentacles")) {
        return json(response, 400, { error: "invalid-request" });
      }
      const cred = resolveWriteCred(request, response, ts);
      const roomTs = store.roomTime(roomCode, ts);
      if (!resolveQaFix(body, roomCode, cred, roomTs)) return json(response, 400, { error: "invalid-qa-location" });
      const reply = store.previewSeekQuestion(roomCode, cred, body as SeekMapPreviewRequest, roomTs);
      return json(response, reply.error ? 400 : 200, reply);
    }

    if (path === "/api/rulebooks") {
      const type = body.type;
      if (type === "create-public-claim-lobby") {
        const signedIn = requireSignedIn(request, response, ts);
        if (!signedIn) return;
        const edition = studioDraftInput(body.packId, body.version);
        if (!edition || !isId(body.requestId) || (body.setup !== undefined && body.setup !== "invite")) {
          return json(response, 400, { error: "invalid-request" }, privateResponse);
        }
        const result = await store.createPublicClaimLobby(signedIn.cred, edition.packId, edition.version, body.requestId, body.roster, body.setup);
        return json(response, result.ok ? 200 : "status" in result && typeof result.status === "number" ? result.status : 400,
          result, privateResponse);
      }
      if (type === "publish-version" || type === "request-changes" || type === "pause-version" || type === "resume-version") {
        const admin = requireAdmin(request, response, ts);
        if (!admin) return;
        const note = String(body.note ?? "");
        const decision = type === "pause-version" ? { action: "pause" as const, reason: String(body.reason ?? "") }
          : type === "request-changes" ? { action: "request-changes" as const, note }
          : type === "publish-version" ? { action: "publish" as const, note }
          : { action: "resume" as const, note };
        const res = store.reviewVersion(String(body.packId ?? ""), Number(body.version ?? 0), decision, admin.user, ts);
        return json(response, res.ok ? 200 : 400, res.ok ? { ...res, record: studioRecord(res.record) } : res);
      }
      if (type === "clone-official") {
        const signedIn = requireSignedIn(request, response, ts);
        if (!signedIn) return;
        const communitySlug = body.communitySlug;
        if (communitySlug !== undefined && !isId(communitySlug)) return json(response, 400, { error: "invalid-request" });
        const res = store.cloneOfficialTemplate(
          String(body.templatePackId ?? ""),
          signedIn.cred,
          {
            packId: String(body.packId ?? ""),
            title: String(body.title ?? ""),
            byline: String(body.byline ?? ""),
            priceIdr: Number(body.priceIdr ?? 0),
            autoAllocatePackId: body.autoAllocatePackId === true,
            communitySlug,
          },
          ts,
        );
        json(response, res.ok ? 200 : 400, res.ok ? { ...res, record: studioRecord(res.record) } : res);
        return;
      }
      if (type === "create-claim-team-lobby" || type === "read-claim-team-lobby" ||
          type === "set-claim-team-ready" || type === "transfer-claim-captain" || type === "close-claim-team-lobby" ||
          type === "start-claim-team-match" || type === "read-claim-team-match" ||
          type === "claim-team-match-action" || type === "claim-sandbox-control" || type === "read-claim-team-history" ||
          type === "read-claim-playtest-report" || type === "list-claim-team-photos" || type === "delete-claim-team-photos" ||
          type === "read-claim-invite" || type === "join-claim-invite" || type === "save-claim-invite-team" ||
          type === "remove-claim-invite-team" || type === "move-claim-invite-player") {
        const room = body.publicRoom;
        if (room !== undefined && (!isPublicClaimRoom(room) || (body.roomMode !== undefined && body.roomMode !== "real-gps"))) {
          return json(response, 404, { error: "not-found" }, privateResponse);
        }
        if (!allowPrivateFixtures && !room) return json(response, 404, { error: "not-found" }, privateResponse);
        const session = claimSession(request, response, room, type === "read-claim-invite" || type === "join-claim-invite");
        if (!session) return;
        const draft = studioDraftInput(body.packId, body.version);
        if (!draft) return json(response, 400, { error: "invalid-request" }, privateResponse);
        const mode = body.roomMode;
        if (mode !== undefined && mode !== "real-gps" && mode !== "competitive-tabletop" && mode !== "sandbox") {
          return json(response, 400, { error: "invalid-request" }, privateResponse);
        }
        const result = await store.claimTeamLobbyAction(session.cred, draft.packId, draft.version, body,
          session.authenticated, mode, room);
        return json(response, result.ok ? 200 : typeof result.status === "number" ? result.status : 400, result, privateResponse);
      }
      if (type === "save-draft") {
        const signedIn = requireSignedIn(request, response, ts);
        if (!signedIn) return;
        const communitySlug = body.communitySlug;
        if (communitySlug !== undefined && !isId(communitySlug)) return json(response, 400, { error: "invalid-request" });
        const res = store.saveDraft(
          signedIn.cred,
          body.pack as HideSeekRulebookPack | ClaimRulebookPack | ClaimTeamRulebookPack,
          body.snapshot as GeoSnapshot,
          ts,
          { rehashSnapshot: Boolean(body.rehashSnapshot), communitySlug },
        );
        json(response, res.ok ? 200 : 400, res.ok ? { ...res, record: studioRecord(res.record) } : res);
        return;
      }
      if (type === "submit-draft") {
        const signedIn = requireSignedIn(request, response, ts);
        if (!signedIn) return;
        const res = store.submitDraft(signedIn.cred, String(body.packId ?? ""), Number(body.version ?? 0), ts);
        json(response, res.ok ? 200 : 400, res.ok ? { ...res, record: studioRecord(res.record) } : res);
        return;
      }
      if (type === "delete-draft") {
        const signedIn = requireSignedIn(request, response, ts);
        if (!signedIn) return;
        const res = store.deleteDraft(signedIn.cred, String(body.packId ?? ""), Number(body.version ?? 0));
        json(response, res.ok ? 200 : res.status, res);
        return;
      }
      if (type === "start-draft-playtest" || type === "start-admin-playtest") {
        if (!allowPrivateFixtures) return json(response, 403, { error: "seek-qa-disabled" }, privateResponse);
        const access = type === "start-admin-playtest" ? "admin" : "creator";
        const signedIn = access === "admin" ? requireAdmin(request, response, ts) : requireSignedIn(request, response, ts);
        if (!signedIn) return;
        const mode = body.mode === "solo" || body.mode === "group" ? body.mode : undefined;
        const hostName = resolveSeatName(body.hostName, signedIn.user, access === "admin" ? "Admin" : "Kreator");
        const res = store.startPlaytest(
          access,
          signedIn.cred,
          String(body.packId ?? ""),
          Number(body.version ?? 0),
          hostName,
          ts,
          mode,
        );
        json(response, res.ok ? 200 : res.status, res);
        return;
      }
      if (type === "create-order") {
        const signedIn = requireSignedIn(request, response, ts);
        if (!signedIn) return;
        if (!allowSandboxCheckout) return json(response, 403, { error: "checkout-unavailable" });
        const requestId = typeof body.requestId === "string" && /^[\w-]{8,100}$/.test(body.requestId)
          ? body.requestId : undefined;
        const mode = body.mode === "solo" || body.mode === "group" ? body.mode : undefined;
        const res = await store.createOrder(
          signedIn.cred,
          String(body.packId ?? ""),
          Number(body.version ?? 1),
          ts,
          mode,
          requestId,
        );
        const status = res.ok ? 200 : res.error === "pack-already-owned" ? 409 : 400;
        json(response, status, res);
        return;
      }
      if (type === "verify-settlement") {
        const signedIn = requireSignedIn(request, response, ts);
        if (!signedIn) return;
        if (!allowSandboxCheckout) return json(response, 403, { error: "checkout-unavailable" });
        const hostName = resolveSeatName(body.hostName, signedIn.user, "Host");
        const res = await store.settleVerifiedOrder(
          String(body.orderId ?? ""),
          signedIn.cred,
          hostName,
          {
            order_id: String(body.orderId ?? ""),
            status_code: typeof body.statusCode === "string" ? body.statusCode : undefined,
            transaction_status: body.transactionStatus as MidtransNotificationPayload["transaction_status"] | undefined,
            gross_amount: typeof body.grossAmount === "string" ? body.grossAmount : undefined,
            currency: typeof body.currency === "string" ? body.currency : undefined,
            signature_key: typeof body.signatureKey === "string" ? body.signatureKey : undefined,
          },
          ts,
        );
        json(response, res.ok ? 200 : 400, res);
        return;
      }

      const { cred, user } = resolveWriteSession(request, response, ts);
      if (type === "create-free-room" || type === "create-owned-room") {
        if (body.qa === true && !allowHideSeekQa) return json(response, 403, { error: "seek-qa-disabled" });
        const requestId = typeof body.requestId === "string" && /^[\w-]{8,100}$/.test(body.requestId)
          ? body.requestId : undefined;
        const mode = body.mode === "solo" || body.mode === "group" ? body.mode : undefined;
        const hostName = resolveSeatName(body.hostName, user, "Host");
        const res = type === "create-owned-room"
          ? store.createOwnedRoomFromRulebook(
              String(body.packId ?? ""),
              Number(body.version ?? 1),
              cred,
              hostName,
              ts,
              mode,
              requestId,
              body.qa === true,
            )
          : store.createFreeRoomFromRulebook(
              String(body.packId ?? ""),
              Number(body.version ?? 1),
              cred,
              hostName,
              ts,
              body.qa === true,
              mode,
              requestId,
            );
        const status = res.ok ? 200 : res.error === "entitlement-active-room-exists" ? 409 : 400;
        json(response, status, res);
        return;
      }
      const roomCode = type === "join-room" ? normalizeRoomCode(body.roomCode) : String(body.roomCode ?? "");
      const roomTs = store.roomTime(roomCode, ts);
      if (type === "seek-qa-advance" || type === "qa-advance") {
        if (!allowHideSeekQa && !(allowPrivateFixtures && store.isDraftPlaytestRoom(roomCode))) {
          return json(response, 403, { error: "seek-qa-disabled" });
        }
        const { step, actionId, expectedDeadline } = body;
        if ((step !== "minute" && step !== "five-minutes" && step !== "phase-end") ||
            typeof actionId !== "string" || actionId.length < 1 || actionId.length > 100) {
          return json(response, 400, { error: "invalid-request" });
        }
        const res = store.advanceQaClock(roomCode, cred, actionId, step, expectedDeadline, ts);
        return json(response, res.error === "qa-host-only" ? 403 : res.error ? 400 : 200, res);
      }
      if (type === "join-room") {
        const joinName = resolveSeatName(body.name, user, "Player");
        const res = store.joinRoom(roomCode, cred, joinName, roomTs);
        json(response, res.ok ? 200 : 400, res);
        return;
      }
      if (type === "room-action") {
        if (!isObject(body.action)) return json(response, 400, { error: "invalid-request" });
        if (!resolveQaFix(body.action, roomCode, cred, roomTs)) return json(response, 400, { error: "invalid-qa-location" });
        const res = store.actInRoom(roomCode, cred, body.action as SeekEngineAction | ClaimEngineAction, roomTs);
        json(response, "error" in res && !("room" in res) ? 400 : 200, res);
        return;
      }
      if (type === "play-card") {
        const actionId = typeof body.actionId === "string" && body.actionId.length > 0 && body.actionId.length <= 100
          ? body.actionId : undefined;
        const res = store.playCardInRoom(roomCode, cred, body.params as PlaySeekCardParams, roomTs, actionId);
        json(response, res.ok ? 200 : 400, res);
        return;
      }
      if (type === "deck-action") {
        const action = isObject(body.action) ? body.action : {};
        if (!resolveQaFix(action, roomCode, cred, roomTs)) return json(response, 400, { error: "invalid-qa-location" });
        const res = store.deckActionInRoom(roomCode, cred, action, roomTs);
        json(response, res.ok ? 200 : 400, res);
        return;
      }
    }

    json(response, 404, { error: "not-found" });
  }

  return Object.assign(handle, {
    closeStreams: () => {
      for (const close of [...activeSseStreams]) close();
    },
  });
}
