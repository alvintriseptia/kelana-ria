import { randomBytes, randomInt } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { CLAIM_TEAM_PHOTO_NOTICE, CLAIM_TEAM_PHOTO_RETENTION_MS } from "@kelana-ria/contracts";
import type {
  ActiveRulebookRoomSummary,
  ClaimSandboxAction,
  ClaimSandboxAuditEntry,
  ClaimSandboxView,
  ClaimTeamCaptainPosition,
  ClaimTeamChallengeResponse,
  ClaimTeamHistoryEvent,
  ClaimTeamHistoryFact,
  ClaimTeamPhotoSummary,
  ClaimTeamRoomInfo,
  ClaimTeamRoomMode,
  ClaimTeamRulebookPack,
  ClaimStudioPlaytestRoom,
  ClaimTabletopMap,
  ClaimTabletopSpeed,
  GeoSnapshot,
  LocationFix,
  RulebookRecapSummary,
} from "@kelana-ria/contracts";
import { createClaimTeamLobby, type ClaimTeamLobbyState } from "./claim-team-lobby.js";
import { verifyGpsFreshAndAccurate } from "../seek-engine/geo-evaluator.js";
import { isClaimTeamCardType } from "./claim-team-tactical-deck.js";
import { createClaimTeamMatch, type ClaimTeamMatchState } from "./claim-team-match.js";
import { validateClaimStudioReadiness, validateClaimTeamRulebook } from "./claim-team-validator.js";
import { freezeTabletopManifest, isTabletopSpeed, type FrozenTabletopManifest } from "./claim-tabletop-manifest.js";
import { createTabletopTravel, type TabletopTravelState } from "./claim-tabletop-travel.js";
import { claimPlaytestReport } from "./claim-playtest-report.js";
import { sampleTabletopChallenge } from "./claim-tabletop-sampling.js";
import {
  createClaimInviteLobby, editInviteLobby, findInviteTeam, invitation, inviteLobbyView, inviteMatchRoster, invitePlayerId,
  type ClaimInviteLobby,
} from "./claim-invite-lobby.js";

type Edition = { pack: ClaimTeamRulebookPack; snapshot: GeoSnapshot };
type RoomKey = { packId: string; version: number; roomMode?: ClaimTeamRoomMode; publicRoom?: string; playtestRoom?: string };
type DraftAccess = Edition & { organizer: boolean };
type Credential = string | { account?: string; guest?: string };
type Tabletop = {
  speed: ClaimTabletopSpeed;
  seed: string;
  manifest: FrozenTabletopManifest;
  startedAt?: number;
  travel?: TabletopTravelState;
  sampleOrder?: number;
  locationMode?: "selected-landmark";
};
type Sandbox = {
  clock?: { gameAt: number; wallAt: number; paused: boolean };
  audit: ClaimSandboxAuditEntry[];
};
type Snapshot = Edition & {
  schema: 1;
  organizerId?: string;
  bundledOnly?: true;
  invite?: ClaimInviteLobby;
  lobby: ClaimTeamLobbyState;
  match: ClaimTeamMatchState | null;
  history: ClaimTeamHistoryEvent[];
  highFives?: { teamId: string; landmarkId: string; participants: number[] }[];
  chants?: { teamId: string; landmarkId: string; caller: number; notes: number[] }[];
  receipts?: { actor: string; actionId: string }[];
  tabletop?: Tabletop;
  sandbox?: Sandbox;
};
type RoomRow = { room_key: string; payload: string; revision: number; observed_at: number };
type Subscriber = { actor: string; write: (revision: number, state?: Snapshot) => void; close: () => void };
type Lobby = NonNullable<ReturnType<typeof createClaimTeamLobby>>;
type Match = ReturnType<typeof createClaimTeamMatch>;
type SharedPosition = { fix: LocationFix; captainRevision: number; expiresAt: number };

const unavailable = { ok: false, status: 404, error: "claim-team-lobby-unavailable" } as const;
const accept = <T extends object>(fields: T) => ({ ok: true as const, ...fields });
function reject(error: string, status: 400 | 401 | 403 | 409 | 503 = 400) {
  return { ok: false as const, status, error };
}
const roomKey = ({ packId, version, roomMode, publicRoom, playtestRoom }: RoomKey) => JSON.stringify(
  playtestRoom ? [packId, version, "playtest", roomMode, playtestRoom]
    : publicRoom ? [packId, version, "public", publicRoom]
    : roomMode && roomMode !== "real-gps" ? [packId, version, roomMode] : [packId, version],
);
const activityTypes = new Set(["match", "team", "challenge", "ownership", "movement", "tactical"]);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

function rosterRules(pack: ClaimTeamRulebookPack, tabletop: boolean) {
  return tabletop ? { ...pack.session, minTeams: 2, minTeamSize: 1 } : pack.session;
}

const inviteAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const newInviteCode = () => `C-${Array.from({ length: 10 }, () => inviteAlphabet[randomInt(inviteAlphabet.length)]).join("")}`;
const accountCredential = (credential: Credential) => typeof credential === "string" ? credential : credential.account;
const accountId = (credential: Credential) => {
  const account = accountCredential(credential);
  return account?.startsWith("user:") ? account.slice(5) : undefined;
};

function roomInfo(state: Snapshot): ClaimTeamRoomInfo {
  const info: ClaimTeamRoomInfo = state.tabletop
    ? { mode: state.sandbox ? "sandbox" : "competitive-tabletop", speed: state.tabletop.speed, virtualGameplayAvailable: true, coreOnly: true }
    : { mode: "real-gps", speed: 1 };
  if (state.tabletop?.locationMode) info.locationMode = state.tabletop.locationMode;
  if (state.organizerId !== undefined) {
    info.title = state.pack.meta.title;
    if (state.pack.session.startPolicy !== "dispersed") info.startName = state.snapshot.startPoint.name;
  }
  if (state.pack.session.ownershipPolicy === "first-claim") info.ownershipPolicy = "first-claim";
  if (state.pack.session.startPolicy === "dispersed") {
    info.briefing = { startPolicy: "dispersed", durationMs: state.pack.session.durationMs };
  }
  return info;
}

const sandboxId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 100;

function parseSandboxAction(input: unknown): ClaimSandboxAction | undefined {
  if (!isRecord(input)) return;
  const { type, durationMs, teamId, landmarkId, instanceId, attemptId, success } = input;
  const count = Object.keys(input).length;
  if ((type === "pause" || type === "resume") && count === 1) return { type };
  if (type === "advance" && count === 2 && typeof durationMs === "number" && Number.isSafeInteger(durationMs) && durationMs > 0) {
    return { type, durationMs };
  }
  if (!sandboxId(teamId)) return;
  if (type === "teleport" && count === 3 && typeof landmarkId === "string" && landmarkId.length > 0) return { type, teamId, landmarkId };
  if (type === "grant-card" && count === 3 && sandboxId(instanceId)) return { type, teamId, instanceId };
  if (type === "force-outcome" && count === 4 && sandboxId(attemptId) && typeof success === "boolean") {
    return { type, teamId, attemptId, success };
  }
}

const rewardFields = ["offerId", "actionId", "keep", "replace"];
const extraDrawFields = ["actionId", "instanceId"];
const espionageFields = ["actionId", "instanceId", "cardType", "landmarkId", "targetTeamId", "queriedCardType"];
const curseFields = ["actionId", "instanceId", "cardType", "targetTeamId", "sacrificeId", "landmarkId", "sacrificeIds"];
const shieldFields = ["landmarkId", "actionId", "instanceId", "expectedProtectedUntil"];
const secondChanceFields = ["landmarkId", "actionId", "instanceId", "expectedCooldownUntil"];
const recycleFields = ["actionId", "instanceId", "targetInstanceId"];
const filteringFields = ["actionId", "instanceId", "cardType", "sacrificeId"];
const actionFields: Record<string, readonly string[]> = {
  "resolve-reward": rewardFields,
  "activate-shield": [...shieldFields, "fix"],
  "activate-curse-card": curseFields,
  "activate-espionage-card": espionageFields,
  "activate-extra-draw": extraDrawFields,
  "activate-second-chance": secondChanceFields,
  "activate-recycle": recycleFields,
  "activate-filtering-card": filteringFields,
  start: ["landmarkId", "actionId", "fix"],
  submit: ["attemptId", "actionId", "fix", "responses"],
  abandon: ["attemptId"],
  "attempt-presence": ["attemptId", "fix"],
  wait: ["rightId", "actionId", "fix"],
  "leave-queue": ["rightId", "actionId"],
  "queue-presence": ["rightId", "fix"],
  "permanent-lock": ["landmarkId", "actionId", "fix"],
};

const tabletopActionFields: Record<string, readonly string[]> = {
  "activate-shield": shieldFields,
  "activate-curse-card": curseFields,
  "activate-espionage-card": espionageFields,
  "activate-extra-draw": extraDrawFields,
  "activate-second-chance": secondChanceFields,
  "activate-recycle": recycleFields,
  "activate-filtering-card": filteringFields,
  "resolve-reward": rewardFields,
  travel: ["landmarkId", "actionId"],
  "select-location": ["landmarkId", "actionId"],
  "cancel-travel": ["actionId"],
  start: ["landmarkId", "actionId"],
  abandon: ["attemptId"],
  wait: ["rightId", "actionId"],
  "leave-queue": ["rightId", "actionId"],
  "permanent-lock": ["landmarkId", "actionId"],
};

export function createClaimTeamRoomStore({
  db, transact, onCommit, now, hasAccount, onRecovered, onTickFailure, onStorageError, accessDraft, publicEdition, allowBundledRooms,
}: {
  db: DatabaseSync;
  transact: <T>(fn: () => T) => T;
  onCommit: (fn: () => void) => void;
  now: () => number;
  hasAccount: (id: string) => boolean;
  onRecovered?: () => void;
  onTickFailure?: (error: unknown) => void;
  onStorageError?: (error: unknown) => void;
  accessDraft: (key: RoomKey, credential: string) => DraftAccess | undefined;
  publicEdition: (key: RoomKey, credential?: string) => (Edition & { bundledOnly?: true; invitePolicy?: "flexible" | "edition-capacity" }) | undefined;
  allowBundledRooms?: boolean;
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS claim_team_rooms (
      room_key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      revision INTEGER NOT NULL,
      observed_at INTEGER NOT NULL,
      active INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS claim_team_rooms_active ON claim_team_rooms (active);
    CREATE TABLE IF NOT EXISTS claim_team_invites (
      code TEXT PRIMARY KEY,
      room_key TEXT NOT NULL UNIQUE REFERENCES claim_team_rooms(room_key) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS claim_team_photos (
      room_key TEXT NOT NULL REFERENCES claim_team_rooms(room_key) ON DELETE CASCADE,
      attempt_id TEXT NOT NULL,
      photo_index INTEGER NOT NULL DEFAULT 0,
      team_id TEXT NOT NULL DEFAULT '',
      landmark_id TEXT NOT NULL DEFAULT '',
      bytes BLOB NOT NULL,
      submitted_wall_at INTEGER NOT NULL DEFAULT 0,
      expires_wall_at INTEGER,
      PRIMARY KEY (room_key, attempt_id, photo_index)
    );
  `);
  const photoCols = (db.prepare("PRAGMA table_info(claim_team_photos)").all() as { name: string }[]).map(c => c.name);
  if (!photoCols.includes("photo_index") || !photoCols.includes("expires_wall_at")) {
    db.exec(`
      DROP TABLE claim_team_photos;
      CREATE TABLE claim_team_photos (
        room_key TEXT NOT NULL REFERENCES claim_team_rooms(room_key) ON DELETE CASCADE,
        attempt_id TEXT NOT NULL,
        photo_index INTEGER NOT NULL DEFAULT 0,
        team_id TEXT NOT NULL DEFAULT '',
        landmark_id TEXT NOT NULL DEFAULT '',
        bytes BLOB NOT NULL,
        submitted_wall_at INTEGER NOT NULL DEFAULT 0,
        expires_wall_at INTEGER,
        PRIMARY KEY (room_key, attempt_id, photo_index)
      );
    `);
  }
  const get = db.prepare("SELECT room_key, payload, revision, observed_at FROM claim_team_rooms WHERE room_key = ?");
  const publicRooms = db.prepare(`SELECT room_key, payload, revision, observed_at FROM claim_team_rooms
    WHERE json_extract(room_key, '$[2]') = 'public' ORDER BY observed_at DESC`);
  const draftPlaytests = db.prepare(`SELECT room_key, payload, revision, observed_at FROM claim_team_rooms
    WHERE json_extract(room_key, '$[2]') = 'playtest' AND json_extract(room_key, '$[0]') = ?
      AND json_extract(room_key, '$[1]') = ? ORDER BY rowid DESC`);
  const active = db.prepare("SELECT room_key FROM claim_team_rooms WHERE active = 1");
  const completed = db.prepare(`SELECT room_key, payload FROM claim_team_rooms
    WHERE active = 0 AND json_type(payload, '$.match.finalResult') = 'object'`);
  const sharedPositions = new Map<string, Map<string, SharedPosition>>();
  const insert = db.prepare("INSERT INTO claim_team_rooms VALUES (?, ?, 1, ?, 0)");
  const save = db.prepare("UPDATE claim_team_rooms SET payload = ?, revision = ?, observed_at = ?, active = ? WHERE room_key = ?");
  const heartbeat = db.prepare("UPDATE claim_team_rooms SET observed_at = ? WHERE room_key = ?");
  const remove = db.prepare("DELETE FROM claim_team_rooms WHERE room_key = ?");
  const getInvite = db.prepare("SELECT room_key FROM claim_team_invites WHERE code = ?");
  const insertInvite = db.prepare("INSERT INTO claim_team_invites (code, room_key) VALUES (?, ?)");
  const insertPhoto = db.prepare(
    "INSERT INTO claim_team_photos (room_key, attempt_id, photo_index, team_id, landmark_id, bytes, submitted_wall_at, expires_wall_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const discardPhoto = db.prepare("DELETE FROM claim_team_photos WHERE room_key = ? AND attempt_id = ?");
  const stampRoomPhotoExpiry = db.prepare(
    "UPDATE claim_team_photos SET expires_wall_at = ? WHERE room_key = ? AND expires_wall_at IS NULL",
  );
  const purgeExpiredStmt = db.prepare(
    `DELETE FROM claim_team_photos
     WHERE (expires_wall_at IS NOT NULL AND expires_wall_at <= ?)
        OR (expires_wall_at IS NULL AND NOT EXISTS (
          SELECT 1 FROM claim_team_rooms
          WHERE claim_team_rooms.room_key = claim_team_photos.room_key AND active = 1
        ))`,
  );
  const listRoomPhotosStmt = db.prepare(
    `SELECT attempt_id, photo_index, team_id, landmark_id, submitted_wall_at, expires_wall_at
     FROM claim_team_photos
     WHERE room_key = ? AND expires_wall_at IS NOT NULL AND expires_wall_at > ?
     ORDER BY submitted_wall_at ASC, attempt_id ASC, photo_index ASC`,
  );
  const readPhotoStmt = db.prepare(
    `SELECT team_id, landmark_id, bytes, submitted_wall_at, expires_wall_at
     FROM claim_team_photos
     WHERE room_key = ? AND attempt_id = ? AND photo_index = ?`,
  );
  const deleteRoomPhotosStmt = db.prepare("DELETE FROM claim_team_photos WHERE room_key = ?");
  const deleteTeamPhotosStmt = db.prepare("DELETE FROM claim_team_photos WHERE room_key = ? AND team_id = ?");

  function purgeExpiredPhotos(wallAt = now()) {
    purgeExpiredStmt.run(wallAt);
  }

  function photoRetentionExpiresAt(state: Snapshot): number | undefined {
    const endedAt = state.match?.finalResult?.endedAt;
    if (endedAt === undefined) return undefined;
    if (state.tabletop && state.tabletop.startedAt !== undefined) {
      const endedWallAt = state.tabletop.startedAt +
        Math.floor((endedAt - state.tabletop.startedAt) / state.tabletop.speed);
      return endedWallAt + CLAIM_TEAM_PHOTO_RETENTION_MS;
    }
    return endedAt + CLAIM_TEAM_PHOTO_RETENTION_MS;
  }

  // Enforce D17 retention and fail-closed orphan cleanup immediately on startup.
  purgeExpiredPhotos();
  const subscribers = new Map<string, Set<Subscriber>>();
  const needsRecovery = new Set((active.all() as { room_key: string }[]).map(row => row.room_key));

  function load(key: string) {
    return get.get(key) as RoomRow | undefined;
  }

  function broadcast(key: string, revision: number, state?: Snapshot) {
    onCommit(() => {
      for (const subscriber of subscribers.get(key) ?? []) {
        try {
          subscriber.write(revision, state);
        } catch {
          subscriber.close();
        }
      }
    });
  }

  function closeRoom(key: string) {
    remove.run(key);
    onCommit(() => {
      const streams = subscribers.get(key);
      subscribers.delete(key);
      for (const subscriber of streams ?? []) subscriber.close();
    });
  }

  function open(row: RoomRow, state = JSON.parse(row.payload) as Snapshot) {
    if (state.schema !== 1) throw new Error("Unsupported saved Claim team room");
    // The roster was validated at staging. A removed account cannot authenticate again.
    const rules = rosterRules(state.pack, Boolean(state.tabletop));
    const restoredLobby = createClaimTeamLobby(state.invite && !state.invite.capacity
      ? { ...rules, maxTeams: Infinity, maxTeamSize: Infinity } : rules,
      state.lobby, () => true, state.lobby);
    if (!restoredLobby) throw new Error("Invalid saved Claim team lobby");
    const lobby: Lobby = restoredLobby;
    let observedAt = row.observed_at;
    const clock = () => {
      const wallTime = now();
      const tabletop = state.tabletop;
      const anchor = tabletop?.startedAt;
      const sandboxClock = state.sandbox?.clock;
      const gameTime = sandboxClock && tabletop
        ? sandboxClock.gameAt + (sandboxClock.paused ? 0 : Math.max(0, wallTime - sandboxClock.wallAt) * tabletop.speed)
        : tabletop && anchor !== undefined ? anchor + (wallTime - anchor) * tabletop.speed : wallTime;
      observedAt = Math.max(observedAt, gameTime);
      return observedAt;
    };
    const record = (fact: ClaimTeamHistoryFact) => state.history.push({ sequence: state.history.length + 1, ...fact });
    const fieldMap = state.organizerId !== undefined || state.pack.session.startPolicy === "dispersed";
    const map: ClaimTabletopMap | undefined = (state.tabletop || fieldMap) ? {
      start: { latitude: state.snapshot.startPoint.latitude, longitude: state.snapshot.startPoint.longitude },
      boundary: state.snapshot.boundaryPolygon.map(({ latitude, longitude }) => ({ latitude, longitude })),
      landmarks: state.pack.geography.landmarks.map(({ id, name, latitude, longitude, district, accessNotes, publicHours }) => ({
        id, name, latitude, longitude,
        ...(fieldMap && { district, accessNotes, publicHours }),
      })),
    } : undefined;
    const travel = state.tabletop && map && createTabletopTravel(
      state.tabletop.manifest, map, state.tabletop.travel, record, state.tabletop.locationMode === "selected-landmark",
    );
    const tabletop = state.tabletop;
    const virtual = travel && tabletop && {
      ...travel,
      sample(landmarkId: string, effortMinutes: number) {
        const order = (tabletop.sampleOrder ?? 0) + 1;
        tabletop.sampleOrder = order;
        return sampleTabletopChallenge(tabletop.seed, order, landmarkId, effortMinutes, tabletop.manifest);
      },
    };
    function startMatch(restored?: ClaimTeamMatchState) {
      return createClaimTeamMatch({
        pack: state.pack, snapshot: state.snapshot, lobby, now: clock, restored, record, virtual,
        storePhotos(attemptId, photos, canCommit, meta) {
          const submittedAt = now();
          const teamId = meta?.teamId ?? "";
          const landmarkId = meta?.landmarkId ?? "";
          // Store each sanitized photo individually inside the surrounding room transaction.
          for (const [index, bytes] of photos.entries()) {
            insertPhoto.run(row.room_key, attemptId, index, teamId, landmarkId, bytes, submittedAt, null);
          }
          const discard = () => { discardPhoto.run(row.room_key, attemptId); };
          if (canCommit()) return { discard };
          discard();
        },
      });
    }
    let match = state.match ? startMatch(state.match) : undefined;
    const recovering = needsRecovery.has(row.room_key);
    if (recovering && !state.tabletop) match?.recover(row.observed_at);
    else match?.advance();

    function persist() {
      state.lobby = lobby.snapshot();
      state.match = match?.snapshotState() ?? null;
      if (state.tabletop && match && travel) state.tabletop.travel = travel.snapshot();
      const payload = JSON.stringify(state);
      let revision = row.revision;
      if (payload !== row.payload) {
        const active = state.match !== null && state.match.finalResult === null;
        const expiresAt = photoRetentionExpiresAt(state);
        if (expiresAt !== undefined) {
          stampRoomPhotoExpiry.run(expiresAt, row.room_key);
        }
        save.run(payload, ++revision, observedAt, Number(active), row.room_key);
        if (state.match?.finalResult) onCommit(() => sharedPositions.delete(row.room_key));
        if (expiresAt !== undefined) purgeExpiredPhotos();
        broadcast(row.room_key, revision);
      } else if (state.match && !state.match.finalResult && row.observed_at !== observedAt) {
        heartbeat.run(observedAt, row.room_key);
      }
      if (recovering) onCommit(() => {
        if (needsRecovery.delete(row.room_key)) onRecovered?.();
      });
      return revision;
    }
    return {
      id: row.room_key, lobby, state, persist, map, travel,
      get match() { return match; },
      start() {
        if (state.tabletop) {
          const startedAt = clock();
          state.tabletop.startedAt = startedAt;
          if (state.sandbox) state.sandbox.clock = { gameAt: startedAt, wallAt: now(), paused: false };
        }
        match = startMatch();
        return match;
      },
    };
  }

  function tick() {
    const wallAt = now();
    for (const [id, positions] of sharedPositions) {
      for (const [teamId, position] of positions) {
        if (position.expiresAt <= wallAt) positions.delete(teamId);
      }
      if (!positions.size) sharedPositions.delete(id);
    }
    try {
      purgeExpiredPhotos();
    } catch (error) {
      onTickFailure?.(error);
    }
    let rooms: { room_key: string }[];
    try {
      rooms = active.all() as typeof rooms;
    } catch (error) {
      onTickFailure?.(error);
      return;
    }
    for (const { room_key } of rooms) {
      try {
        transact(() => {
          const row = load(room_key);
          if (row) open(row).persist();
        });
      } catch (error) {
        // The next clock check retries. The last committed snapshot remains authoritative.
        onTickFailure?.(error);
      }
    }
  }

  tick();
  const timer = setInterval(tick, 1_000);
  timer.unref();

  function lobbyView(lobby: Lobby, key: RoomKey, actor: string, organizer: boolean) {
    return lobby.view(key.packId, key.version, actor, organizer);
  }

  function openInvite(row: RoomRow, state: Snapshot, credential?: Credential) {
    const publicRoom = (JSON.parse(row.room_key) as unknown[])[3];
    if (!state.invite || typeof publicRoom !== "string" || (state.bundledOnly && !allowBundledRooms)) return;
    const { packId, version, title } = state.pack.meta;
    if (state.match) {
      if (!credential) return;
      const actor = roomActor(row.room_key, credential, state);
      const access = roomAccess({ packId, version, publicRoom }, credential, state);
      if (!actor || !access || (!access.organizer && !state.lobby.some(team => team.memberIds.includes(actor)))) return;
    }
    return invitation(state.invite, { packId, version, title, publicRoom });
  }

  function findInvitation(code: string, credential: Credential) {
    const entry = getInvite.get(code) as { room_key: string } | undefined;
    const row = entry && load(entry.room_key);
    return row && openInvite(row, JSON.parse(row.payload) as Snapshot, credential);
  }

  function playtestSetup(key: RoomKey, organizerId: string) {
    let activeRoom: ClaimStudioPlaytestRoom | undefined;
    let latestCompletedRoom: ClaimStudioPlaytestRoom | undefined;
    for (const row of draftPlaytests.all(key.packId, key.version) as RoomRow[]) {
      const [, , , roomMode, playtestRoom] = JSON.parse(row.room_key) as [string, number, string, ClaimTeamRoomMode, string];
      if (roomMode !== key.roomMode) continue;
      const state = JSON.parse(row.payload) as Snapshot;
      if (state.organizerId !== organizerId || roomInfo(state).mode !== roomMode) continue;
      if (state.match && !state.match.finalResult) open(row, state).persist();
      const phase = state.match ? state.match.finalResult ? "finished" : "active" : "lobby";
      const summary = { playtestRoom, roomMode, speed: roomInfo(state).speed, phase } satisfies ClaimStudioPlaytestRoom;
      if (phase === "finished") latestCompletedRoom ??= summary;
      else activeRoom ??= summary;
      if (activeRoom && latestCompletedRoom) break;
    }
    const oldRow = load(roomKey(key));
    const oldState = oldRow ? JSON.parse(oldRow.payload) as Snapshot : undefined;
    const legacyRoom = oldState && roomInfo(oldState).mode === key.roomMode &&
      (key.roomMode !== "real-gps" || oldState.pack.session.startPolicy === "dispersed");
    return { activeRoom, latestCompletedRoom, legacyRoom };
  }

  function studioPlaytest(credential: string, key: RoomKey, input: Record<string, unknown>) {
    const { packId, version, roomMode } = key;
    const organizerId = accountId(credential);
    if (!organizerId || !hasAccount(organizerId)) return unavailable;
    if (!roomMode || (input.type !== "read-claim-playtest-setup" && roomMode === "competitive-tabletop")) {
      return reject("invalid-request");
    }
    return transact(() => {
      const draft = accessDraft(key, credential);
      if (!draft?.organizer) return unavailable;
      const setup = playtestSetup(key, organizerId);
      if (input.type === "read-claim-playtest-setup") return accept(setup);
      if ("speed" in input || "teamCount" in input) return reject("invalid-request");
      if (setup.activeRoom) return accept({ room: setup.activeRoom });
      const validation = validateClaimStudioReadiness(draft.pack, draft.snapshot);
      if (!validation.ok) return { ...reject("validation-failed"), validation };
      const playtestRoom = randomBytes(16).toString("hex");
      const sandbox = roomMode === "sandbox";
      const rules = rosterRules(draft.pack, sandbox);
      const invite = createClaimInviteLobby(playtestRoom, 2, {
        maxTeams: sandbox ? Math.min(3, rules.maxTeams) : rules.maxTeams, maxTeamSize: rules.maxTeamSize,
      });
      const state: Snapshot = {
        schema: 1, pack: draft.pack, snapshot: draft.snapshot, organizerId, invite,
        lobby: [], match: null, history: [],
        ...(sandbox && {
          tabletop: {
            speed: 1, seed: randomBytes(16).toString("hex"), locationMode: "selected-landmark",
            manifest: { starts: [], routes: [], challenges: [] },
          },
          sandbox: { audit: [] },
        }),
      };
      insert.run(roomKey({ ...key, playtestRoom }), JSON.stringify(state), now());
      return accept({ room: { playtestRoom, roomMode, speed: 1, phase: "lobby" } satisfies ClaimStudioPlaytestRoom });
    });
  }

  type OpenRoom = ReturnType<typeof open>;
  function matchView(match: Match, actor: string, room: OpenRoom, organizer: boolean) {
    const team = match.view(actor);
    // A chant belongs to a discovery, even if another team takes the landmark.
    if (team && (room.state.chants || room.state.highFives)) {
      const members = room.state.lobby.find(row => row.teamId === team.teamId)!.memberIds;
      const chants = room.state.chants?.filter(chant => chant.teamId === team.teamId)
        .map(({ landmarkId, caller, notes }) => ({
          landmarkId, notes: [...notes],
          canAnswer: !team.ended && notes.length === 3 && (members.length === 1 || members[caller] !== actor),
        }));
      if (chants?.length) team.chants = chants;
      const highFives = room.state.highFives?.filter(item => item.teamId === team.teamId)
        .map(({ landmarkId, participants }) => ({
          landmarkId, count: participants.length, total: members.length, sent: participants.includes(members.indexOf(actor)),
        }));
      if (highFives?.length) team.highFives = highFives;
    }
    const projection = team ? { scope: "team" as const, match: team } : { scope: "organizer" as const, match: match.overview() };
    const sandbox: ClaimSandboxView | undefined = room.state.sandbox && {
      paused: room.state.sandbox.clock?.paused ?? false,
      ...(organizer && !projection.match.ended ? { facilitator: match.sandboxTargets() } : {}),
    };
    const captainPositions: ClaimTeamCaptainPosition[] = [];
    if (!projection.match.ended) {
      for (const position of room.travel?.positions(projection.match.now) ?? []) {
        if (match.captainPositionVisible(position.teamId, team?.teamId)) captainPositions.push(position);
      }
      const positions = sharedPositions.get(room.id);
      if (positions) {
        for (const roster of room.lobby.snapshot()) {
          const position = positions.get(roster.teamId);
          if (!position || position.expiresAt <= projection.match.now || position.captainRevision !== roster.captainRevision ||
              !match.captainPositionVisible(roster.teamId, team?.teamId)) continue;
          const { latitude, longitude } = position.fix;
          captainPositions.push({ teamId: roster.teamId, latitude, longitude });
        }
      }
    }
    return {
      ...projection,
      captainPositions,
      ...(sandbox ? { sandbox } : {}),
      ...(room.map && room.state.tabletop ? {
        tabletop: { map: room.map, movement: team ? room.travel?.view(team.teamId, team.now) ?? null : null },
      } : room.map ? { field: { map: room.map } } : {}),
    };
  }

  function applySandboxControl(room: OpenRoom, match: Match, actor: string, input: Record<string, unknown>) {
    const { sandbox } = room.state;
    const { actionId } = input;
    const action = parseSandboxAction(input.action);
    if (!sandbox?.clock || !room.travel || !sandboxId(actionId) || !action ||
        Object.keys(input).some(field => !["packId", "version", "roomMode", "playtestRoom", "type", "actionId", "action"].includes(field))) {
      return reject("invalid-request");
    }
    const existing = sandbox.audit.find(entry => entry.actionId === actionId);
    if (existing) {
      return JSON.stringify(existing.action) === JSON.stringify(action) ? accept({}) : reject("action-conflict", 409);
    }
    const { now: gameAt, deadline, ended } = match.overview();
    if (ended) return reject("game-ended", 409);
    const wallAt = now();
    const { paused } = sandbox.clock;
    let error: string | undefined;
    let resultingGameAt = gameAt;
    switch (action.type) {
      case "pause":
      case "resume":
        if ((action.type === "pause") === paused) return reject("sandbox-clock-unchanged", 409);
        sandbox.clock = { gameAt, wallAt, paused: action.type === "pause" };
        break;
      case "advance":
        if (!paused) return reject("sandbox-clock-running", 409);
        resultingGameAt += Math.min(action.durationMs, deadline - gameAt);
        sandbox.clock = { gameAt: resultingGameAt, wallAt, paused };
        match.advance();
        break;
      case "teleport":
        error = match.sandboxTravelBlocked(action.teamId, gameAt)
          ? "team-busy" : room.travel.teleport(action.teamId, action.landmarkId, gameAt);
        break;
      case "grant-card":
        error = match.grantSandboxCard(action.teamId, action.instanceId);
        break;
      case "force-outcome":
        error = match.forceSandboxOutcome(action.teamId, action.attemptId, action.success);
        break;
    }
    if (error) return reject(error, 409);
    sandbox.audit.push({ actionId, actorId: actor, action, wallAt, gameAt, resultingGameAt });
    return accept({});
  }

  function rewardDecision(match: Match, actor: string, input: Record<string, unknown>) {
    const { offerId, actionId, keep, replace } = input;
    if (typeof offerId !== "string" || typeof actionId !== "string" ||
        !Array.isArray(keep) || !Array.isArray(replace) ||
        !keep.every(id => typeof id === "string") || !replace.every(id => typeof id === "string")) {
      return reject("invalid-request");
    }
    return match.resolveReward(actor, { offerId, actionId, keep, replace });
  }

  function curseActivation(match: Match, actor: string, input: Record<string, unknown>) {
    const { actionId, instanceId, cardType, targetTeamId, sacrificeId, landmarkId, sacrificeIds } = input;
    if (typeof actionId !== "string" || typeof instanceId !== "string") return reject("invalid-request");
    if (cardType === "detour" && typeof targetTeamId === "string" && typeof landmarkId === "string" &&
        sacrificeId === undefined && Array.isArray(sacrificeIds) && sacrificeIds.length >= 1 && sacrificeIds.length <= 2 &&
        sacrificeIds.every(id => typeof id === "string")) {
      return match.activateCurseCard(actor, { actionId, instanceId, cardType, targetTeamId, landmarkId, sacrificeIds });
    }
    if (landmarkId !== undefined || sacrificeIds !== undefined) return reject("invalid-request");
    if ((cardType === "fog" || cardType === "memory" || cardType === "fragile-shield" ||
         cardType === "open-hand" || cardType === "silent-hand" || cardType === "broken-signal" ||
         cardType === "empty-pocket") &&
        typeof targetTeamId === "string" && typeof sacrificeId === "string") {
      return match.activateCurseCard(actor, { actionId, instanceId, cardType, targetTeamId, sacrificeId });
    }
    if ((cardType === "counter" || cardType === "safe-passage") && targetTeamId === undefined && sacrificeId === undefined) {
      return match.activateCurseCard(actor, { actionId, instanceId, cardType });
    }
    return reject("invalid-request");
  }

  function extraDrawActivation(match: Match, actor: string, input: Record<string, unknown>) {
    const { actionId, instanceId } = input;
    if (typeof actionId !== "string" || typeof instanceId !== "string") return reject("invalid-request");
    return match.activateExtraDraw(actor, { actionId, instanceId });
  }

  function espionageActivation(match: Match, actor: string, input: Record<string, unknown>) {
    const { actionId, instanceId, cardType, landmarkId, targetTeamId, queriedCardType } = input;
    if (typeof actionId !== "string" || typeof instanceId !== "string") return reject("invalid-request");
    if (cardType === "double-agent" && landmarkId === undefined && typeof targetTeamId === "string" && isClaimTeamCardType(queriedCardType)) {
      return match.activateEspionageCard(actor, { actionId, instanceId, cardType, targetTeamId, queriedCardType });
    }
    if (cardType === "wiretap" && landmarkId === undefined && queriedCardType === undefined && typeof targetTeamId === "string") {
      return match.activateEspionageCard(actor, { actionId, instanceId, cardType, targetTeamId });
    }
    if (targetTeamId !== undefined || queriedCardType !== undefined) return reject("invalid-request");
    if (cardType === "undercover" && landmarkId === undefined) return match.activateEspionageCard(actor, { actionId, instanceId, cardType });
    if ((cardType === "decoy" || cardType === "stakeout") && typeof landmarkId === "string") {
      return match.activateEspionageCard(actor, { actionId, instanceId, cardType, landmarkId });
    }
    return reject("invalid-request");
  }

  function shieldActivation(match: Match, actor: string, input: Record<string, unknown>, fix?: LocationFix) {
    const { landmarkId, actionId, instanceId, expectedProtectedUntil } = input;
    if (typeof landmarkId !== "string" || typeof actionId !== "string" ||
        typeof instanceId !== "string" || typeof expectedProtectedUntil !== "number") return reject("invalid-request");
    return match.activateShield(actor, { landmarkId, actionId, instanceId, expectedProtectedUntil, fix });
  }

  function secondChanceActivation(match: Match, actor: string, input: Record<string, unknown>) {
    const { actionId, instanceId, landmarkId, expectedCooldownUntil } = input;
    if (typeof actionId !== "string" || typeof instanceId !== "string" ||
        typeof landmarkId !== "string" || typeof expectedCooldownUntil !== "number") return reject("invalid-request");
    return match.activateSecondChance(actor, { actionId, instanceId, landmarkId, expectedCooldownUntil });
  }

  function recycleActivation(match: Match, actor: string, input: Record<string, unknown>) {
    const { actionId, instanceId, targetInstanceId } = input;
    if (typeof actionId !== "string" || typeof instanceId !== "string" || typeof targetInstanceId !== "string") {
      return reject("invalid-request");
    }
    return match.activateRecycle(actor, { actionId, instanceId, targetInstanceId });
  }

  function filteringActivation(match: Match, actor: string, input: Record<string, unknown>) {
    const { actionId, instanceId, cardType, sacrificeId } = input;
    if (typeof actionId !== "string" || typeof instanceId !== "string") return reject("invalid-request");
    if (cardType === "fortune" && sacrificeId === undefined) {
      return match.activateFilteringCard(actor, { actionId, instanceId, cardType });
    }
    if (cardType === "trade-off" && typeof sacrificeId === "string") {
      return match.activateFilteringCard(actor, { actionId, instanceId, cardType, sacrificeId });
    }
    return reject("invalid-request");
  }

  function actionInTabletop(match: Match, room: OpenRoom, actor: string, input: unknown) {
    if (!isRecord(input)) return reject("invalid-request");
    const { type, actionId, landmarkId, rightId, attemptId } = input;
    const fields = typeof type === "string" && Object.hasOwn(tabletopActionFields, type) ? tabletopActionFields[type] : undefined;
    if (!fields || Object.keys(input).some(field => field !== "type" && !fields.includes(field))) return reject("invalid-request");
    const team = match.view(actor);
    if (!team?.isCaptain) return reject("captain-only", 403);
    if (type === "resolve-reward") return mutationReply(rewardDecision(match, actor, input));
    if (type === "activate-shield") return mutationReply(shieldActivation(match, actor, input));
    if (type === "activate-curse-card") return mutationReply(curseActivation(match, actor, input));
    if (type === "activate-espionage-card") return mutationReply(espionageActivation(match, actor, input));
    if (type === "activate-extra-draw") return mutationReply(extraDrawActivation(match, actor, input));
    if (type === "activate-second-chance") return mutationReply(secondChanceActivation(match, actor, input));
    if (type === "activate-recycle") return mutationReply(recycleActivation(match, actor, input));
    if (type === "activate-filtering-card") return mutationReply(filteringActivation(match, actor, input));
    if (type === "travel" || type === "cancel-travel" || type === "select-location") {
      const direct = room.state.tabletop?.locationMode === "selected-landmark";
      if (direct !== (type === "select-location")) return reject("invalid-request");
      if (team.ended) return reject("game-ended");
      if (typeof actionId !== "string" || (type !== "cancel-travel" && typeof landmarkId !== "string") || !room.travel) {
        return reject("invalid-request");
      }
      const destination = typeof landmarkId === "string" ? landmarkId : null;
      const error = room.travel.move(team.teamId, destination, actionId, team.now, Boolean(team.attempt || team.claimRight));
      return error ? reject(error) : accept({});
    }
    if (type === "abandon" && typeof attemptId === "string") return mutationReply(match.abandon(actor, attemptId));
    if (typeof actionId !== "string") return reject("invalid-request");
    if (type === "start" && typeof landmarkId === "string") return mutationReply(match.start(actor, { landmarkId, actionId }));
    if (type === "permanent-lock" && typeof landmarkId === "string") {
      return mutationReply(match.permanentLock(actor, { landmarkId, actionId }));
    }
    if ((type === "wait" || type === "leave-queue") && typeof rightId === "string") {
      const decision = type === "wait" ? { type, rightId, actionId } as const : { type: "abandon", rightId, actionId } as const;
      return mutationReply(match.decideClaimRight(actor, decision));
    }
    return reject("invalid-request");
  }

  function actionInMatch(match: Match, actor: string, input: unknown) {
    if (!isRecord(input)) return reject("invalid-request");
    const { type, actionId, attemptId, landmarkId, rightId } = input;
    const fields = typeof type === "string" && Object.hasOwn(actionFields, type) ? actionFields[type] : undefined;
    if (!fields || Object.keys(input).some(field => field !== "type" && !fields.includes(field))) return reject("invalid-request");
    if (isRecord(input.fix) && ["qaLocationId", "source", "virtual", "mode"].some(field => field in (input.fix as object))) {
      return reject("invalid-request");
    }
    const fix = input.fix as LocationFix;
    switch (type) {
      case "activate-extra-draw":
        return extraDrawActivation(match, actor, input);
      case "activate-espionage-card":
        return espionageActivation(match, actor, input);
      case "activate-curse-card":
        return curseActivation(match, actor, input);
      case "activate-second-chance":
        return secondChanceActivation(match, actor, input);
      case "activate-recycle":
        return recycleActivation(match, actor, input);
      case "activate-filtering-card":
        return filteringActivation(match, actor, input);
      case "activate-shield":
        return shieldActivation(match, actor, input, fix);
      case "resolve-reward":
        return rewardDecision(match, actor, input);
      case "start":
        if (typeof landmarkId !== "string" || typeof actionId !== "string") break;
        return match.start(actor, { landmarkId, actionId, fix });
      case "submit":
        if (typeof attemptId !== "string" || typeof actionId !== "string" || !Array.isArray(input.responses)) break;
        return match.prepareSubmission(actor, { attemptId, actionId, fix, responses: input.responses as ClaimTeamChallengeResponse[] });
      case "abandon":
      case "attempt-presence":
        if (typeof attemptId !== "string") break;
        return type === "abandon" ? match.abandon(actor, attemptId) : match.presence(actor, attemptId, fix);
      case "wait":
      case "leave-queue":
        if (typeof rightId !== "string" || typeof actionId !== "string") break;
        return match.decideClaimRight(actor, type === "wait" ? { type, rightId, actionId, fix }
          : { type: "abandon", rightId, actionId });
      case "queue-presence":
        if (typeof rightId !== "string") break;
        return match.claimRightPresence(actor, rightId, fix);
      case "permanent-lock":
        if (typeof landmarkId !== "string" || typeof actionId !== "string") break;
        return match.permanentLock(actor, { landmarkId, actionId, fix });
    }
    return reject("invalid-request");
  }

  const mutationReply = <T extends { ok: true }>(reply: T | { ok: false; error: string }) =>
    reply.ok ? reply : reject(reply.error, reply.error === "captain-only" ? 403 : 400);

  function roomAccess(key: RoomKey, credential: Credential, state?: Snapshot) {
    const account = accountCredential(credential);
    if (key.playtestRoom) {
      if (!state?.organizerId || !state.invite || roomInfo(state).mode !== key.roomMode) return;
      const organizer = account === `user:${state.organizerId}` && accessDraft(key, account)?.organizer === true;
      return { pack: state.pack, snapshot: state.snapshot, organizer };
    }
    if (!key.publicRoom) return account ? accessDraft(key, account) : undefined;
    if (!state?.organizerId || (state.bundledOnly && !allowBundledRooms)) return;
    return { pack: state.pack, snapshot: state.snapshot, organizer: account === `user:${state.organizerId}` };
  }

  function roomActor(id: string, credential: Credential, state?: Snapshot) {
    const account = accountId(credential);
    const validAccount = account && hasAccount(account) ? account : undefined;
    if (!state?.invite) return validAccount;
    const registered = validAccount ? invitePlayerId(id, `user:${validAccount}`) : undefined;
    const guest = typeof credential !== "string" && credential.guest ? invitePlayerId(id, credential.guest) : undefined;
    if (registered && (state.organizerId === validAccount || findInviteTeam(state.invite, registered))) return registered;
    if (guest && findInviteTeam(state.invite, guest)) return guest;
    return registered ?? guest;
  }

  function listActivePublicRooms(credential: Credential): ActiveRulebookRoomSummary[] {
    const rooms: ActiveRulebookRoomSummary[] = [];
    for (const row of publicRooms.iterate() as Iterable<RoomRow>) {
      const [packId, version, , publicRoom] = JSON.parse(row.room_key) as [string, number, string, string];
      const state = JSON.parse(row.payload) as Snapshot;
      const access = roomAccess({ packId, version, publicRoom }, credential, state);
      const actor = roomActor(row.room_key, credential, state);
      if (!access || !actor) continue;
      const member = state.invite && !state.match ? findInviteTeam(state.invite, actor)
        : state.lobby.some(team => team.memberIds.includes(actor));
      if (!member && !access.organizer) continue;
      if (state.match && (state.match.finalResult || Math.max(now(), row.observed_at) >= state.match.deadline)) continue;
      rooms.push({
        roomCode: publicRoom, roomKind: "claim-team", format: "claim-the-city", packId, version,
        title: state.pack.meta.title, role: "group", phase: state.match ? "active" : "lobby",
      });
    }
    return rooms;
  }

  function listCompletedMatches(credential: Credential): RulebookRecapSummary[] {
    if (!accountCredential(credential) && !(typeof credential === "object" && credential.guest)) return [];
    const matches: RulebookRecapSummary[] = [];
    for (const row of completed.iterate() as Iterable<Pick<RoomRow, "room_key" | "payload">>) {
      const [packId, version, kind, room, playtestRoom] = JSON.parse(row.room_key) as [
        string, number, string?, string?, string?,
      ];
      const publicRoom = kind === "public" ? room : undefined;
      const state = JSON.parse(row.payload) as Snapshot;
      const result = state.match?.finalResult;
      if (!result) continue;
      const { mode: roomMode } = roomInfo(state);
      const access = roomAccess({ packId, version, publicRoom, playtestRoom, roomMode }, credential, state);
      if (!access) continue;
      const actor = roomActor(row.room_key, credential, state);
      if (!actor || (!access.organizer && !state.lobby.some(team => team.memberIds.includes(actor)))) continue;
      const participant = publicRoom && state.lobby.find(team => team.memberIds.includes(actor));
      const own = participant && state.match?.teams.find(team => team.id === participant.teamId);
      const rank = own && result.standings.find(row => row.teamId === own.id)?.rank;
      matches.push({
        ...(own && rank && { cityStamps: {
          rank,
          places: own.discoveries.map(([id]) => id),
          total: state.pack.geography.landmarks.length,
        } }),
        matchId: publicRoom ?? playtestRoom ?? row.room_key,
        format: "claim-the-city", packId, editionVersion: version,
        title: state.pack.meta.title, completedAt: result.endedAt, simulated: Boolean(state.tabletop),
        claimTeamRoom: { publicRoom, playtestRoom, roomMode },
      });
    }
    return matches;
  }

  function recordReceipt(state: Snapshot, actor: string, actionId: unknown) {
    if (!sandboxId(actionId)) return;
    const receipts = state.receipts ??= [];
    if (!receipts.some(receipt => receipt.actor === actor && receipt.actionId === actionId)) {
      receipts.push({ actor, actionId });
    }
  }

  async function action(credential: Credential, key: RoomKey, input: Record<string, unknown>, stillAuthenticated?: () => boolean,
    createPublic = false) {
    const id = roomKey(key);
    const sandboxMode = key.roomMode === "sandbox";
    const virtual = sandboxMode || key.roomMode === "competitive-tabletop";
    if ((key.publicRoom && virtual) || (key.playtestRoom && key.publicRoom)) return unavailable;
    if (input.type === "claim-sandbox-control" && !sandboxMode) return reject("invalid-request");
    const creating = input.type === "create-claim-team-lobby";
    const settingSpeed = input.type === "set-claim-sandbox-speed";
    if (settingSpeed && (!key.playtestRoom || !sandboxMode || !isTabletopSpeed(input.speed))) return reject("invalid-request");
    if (["seed", "now", "clock", "startedAt", "durationMs", "outcome"].some(field => field in input) ||
        ((!virtual || !creating) && ("manifest" in input || ("speed" in input && !settingSpeed)))) return reject("invalid-request");
    try {
      const first = transact(() => {
        const row = load(id);
        const stored = row ? JSON.parse(row.payload) as Snapshot : undefined;
        const access = roomAccess(key, credential, stored);
        const callerCred = typeof credential === "string" ? credential : credential.account;
        const edition = createPublic && !row ? publicEdition(key, callerCred) : undefined;
        const draft = access ?? (edition ? { ...edition, organizer: true } : undefined);
        if (!draft) return unavailable;
        if (row && stored && input.type === "read-claim-invite") {
          if (key.playtestRoom && stored.invite && !stored.match) {
            return accept({ invitation: invitation(stored.invite, {
              packId: key.packId, version: key.version, title: stored.pack.meta.title,
              playtestRoom: key.playtestRoom, roomMode: roomInfo(stored).mode,
            }) });
          }
          const invite = openInvite(row, stored);
          return invite ? accept({ invitation: invite }) : unavailable;
        }
        const actor = roomActor(id, credential, stored);
        if (!actor) return unavailable;
        const { organizer } = draft;
        if (input.type === "create-claim-team-lobby") {
          if (key.playtestRoom) return unavailable;
          if (!organizer) return unavailable;
          if (key.publicRoom && !createPublic) return unavailable;
          if (row && stored && createPublic) {
            if (Boolean(stored.invite) !== (input.setup === "invite")) return reject("action-conflict", 409);
            if (stored.invite) return accept({ room: roomInfo(stored) });
            const { lobby } = open(row, stored);
            return accept({ lobby: lobbyView(lobby, key, actor, organizer), room: roomInfo(stored) });
          }
          if (row) return reject("claim-team-lobby-exists", 409);
          if (!validateClaimTeamRulebook(draft.pack, draft.snapshot).ok) return reject("validation-failed");
          if (input.setup === "invite") {
            if (!edition?.invitePolicy || !createPublic) return unavailable;
            let code = newInviteCode();
            while (getInvite.get(code)) code = newInviteCode();
            const { minTeams, maxTeams, maxTeamSize } = draft.pack.session;
            const state: Snapshot = { schema: 1, pack: draft.pack, snapshot: draft.snapshot,
              organizerId: actor, lobby: [], match: null, history: [],
              invite: createClaimInviteLobby(code, minTeams, edition.invitePolicy === "edition-capacity"
                ? { maxTeams, maxTeamSize } : undefined),
              ...(edition.bundledOnly && { bundledOnly: true }) };
            insert.run(id, JSON.stringify(state), now());
            insertInvite.run(code, id);
            return accept({ room: roomInfo(state) });
          }
          const lobby = createClaimTeamLobby(rosterRules(draft.pack, virtual), input.roster, hasAccount);
          if (!lobby) return reject("invalid-team-roster");
          const state: Snapshot = { schema: 1, pack: draft.pack, snapshot: draft.snapshot, lobby: lobby.snapshot(), match: null, history: [],
            ...(createPublic ? { organizerId: actor } : {}), ...(edition?.bundledOnly ? { bundledOnly: true } : {}) };
          if (virtual) {
            if (!isTabletopSpeed(input.speed)) return reject("invalid-tabletop-speed");
            const manifest = freezeTabletopManifest(input.manifest, draft.pack, draft.snapshot, lobby.teamIds);
            if (!manifest) return reject("invalid-tabletop-manifest");
            state.tabletop = { speed: input.speed, seed: randomBytes(16).toString("hex"), manifest };
            if (sandboxMode) state.sandbox = { audit: [] };
          }
          insert.run(id, JSON.stringify(state), now());
          return accept({ lobby: lobbyView(lobby, key, actor, organizer), room: roomInfo(state) });
        }
        if (input.type === "read-claim-playtest-report") {
          const mode = key.roomMode;
          if (mode !== "competitive-tabletop" && mode !== "sandbox") return reject("invalid-request");
          if (!organizer) return unavailable;
          const state = stored;
          // Report only the committed snapshot. Reading never reconciles the clock or writes history.
          const report = claimPlaytestReport(mode, state?.tabletop && Boolean(state.sandbox) === (mode === "sandbox")
            ? {
                speed: state.tabletop.speed,
                startedAt: state.tabletop.startedAt,
                result: state.match?.finalResult ?? null,
                events: state.history,
                audit: state.sandbox?.audit,
              }
            : undefined);
          return accept({ report });
        }
        if (!row || !stored) return unavailable;
        if (settingSpeed && !organizer) return reject("organizer-only", 403);
        if (settingSpeed && stored.match) return reject("claim-team-match-started", 409);
        if (stored.invite && !stored.match) {
          const { invite, pack } = stored;
          const rules = rosterRules(pack, virtual);
          const member = findInviteTeam(invite, actor);
          if (!organizer && !member && input.type !== "join-claim-invite") return unavailable;
          if (input.type === "close-claim-team-lobby") {
            if (!organizer) return reject("organizer-only", 403);
            closeRoom(id);
            return accept({});
          }
          if (input.type === "start-claim-team-match") {
            if (!organizer) return reject("organizer-only", 403);
            const roster = inviteMatchRoster(invite, rules);
            if (!roster) return reject("teams-not-ready", 409);
            if (!pack.geography.landmarks.length || pack.geography.landmarks.some(point => !point.challenge)) {
              return reject("claim-team-challenges-required");
            }
            if (stored.tabletop?.locationMode === "selected-landmark") {
              const landmarks = pack.geography.landmarks;
              stored.tabletop.manifest.starts = roster.map(({ teamId }, index) => ({
                teamId, landmarkId: landmarks[index % landmarks.length].id,
              }));
            }
            stored.lobby = roster;
            const room = open(row, stored);
            const match = room.start();
            return accept({ ...matchView(match, actor, room, organizer), room: roomInfo(stored), revision: room.persist() });
          }
          let revision = row.revision;
          if (input.type !== "read-claim-team-lobby") {
            if (settingSpeed && stored.tabletop && isTabletopSpeed(input.speed)) {
              stored.tabletop.speed = input.speed;
            }
            const error = settingSpeed ? undefined : editInviteLobby(invite, actor, organizer, rules, input);
            if (error) return reject(error, error === "action-conflict" ? 409
              : ["organizer-only", "captain-only", "transfer-forbidden"].includes(error) ? 403 : 400);
            const payload = JSON.stringify(stored);
            if (payload !== row.payload) {
              save.run(payload, ++revision, row.observed_at, 0, id);
              broadcast(id, revision, stored);
            }
          }
          return accept({ lobby: inviteLobbyView(invite, { packId: key.packId, version: key.version }, pack.meta.title,
            rules, actor, organizer), started: false, room: roomInfo(stored), revision });
        }
        if (stored.invite && input.type === "join-claim-invite") {
          if (stored.lobby.some(team => team.memberIds.includes(actor))) return accept({ started: true });
          return reject("claim-invite-closed", 409);
        }
        if (!organizer && !stored.lobby.some(team => team.memberIds.includes(actor))) return unavailable;
        const room = open(row, stored);
        const { lobby, match } = room;
        let reply;
        switch (input.type) {
          case "read-claim-team-lobby": {
            const view = lobbyView(lobby, key, actor, organizer);
            reply = accept({ lobby: stored.invite && view ? inviteLobbyView(stored.invite, view, stored.pack.meta.title,
              rosterRules(stored.pack, virtual), actor, organizer, view) : view,
              ...(key.publicRoom || key.playtestRoom || virtual || stored.pack.session.startPolicy === "dispersed" ? { started: Boolean(match) } : {}) });
            break;
          }
          case "set-claim-team-ready": {
            const error = match ? "claim-team-match-started" : lobby.setReady(actor, input.ready);
            reply = error ? reject(error, error === "captain-only" ? 403 : 400)
              : accept({ lobby: lobbyView(lobby, key, actor, organizer) });
            break;
          }
          case "set-claim-team-color": {
            const error = match ? "claim-team-match-started" : lobby.setColor(actor, input.color);
            reply = error ? reject(error, error === "captain-only" ? 403 : 400)
              : accept({ lobby: lobbyView(lobby, key, actor, organizer) });
            break;
          }
          case "transfer-claim-captain": {
            const error = lobby.transfer(actor, organizer, input.teamId, input.memberId);
            reply = error ? reject(error, error === "transfer-forbidden" ? 403 : 400)
              : accept({ lobby: lobbyView(lobby, key, actor, organizer) });
            break;
          }
          case "close-claim-team-lobby":
            if (!organizer) return reject("organizer-only", 403);
            if (match) return reject("claim-team-match-started", 409);
            closeRoom(id);
            return accept({});
          case "start-claim-team-match":
            if (!organizer) reply = reject("organizer-only", 403);
            else if (match) reply = accept(matchView(match, actor, room, organizer));
            else if (!lobby.allReady()) reply = reject("teams-not-ready");
            else if (!room.state.pack.geography.landmarks.length || room.state.pack.geography.landmarks.some(point => !point.challenge)) {
              reply = reject("claim-team-challenges-required");
            } else reply = accept(matchView(room.start(), actor, room, organizer));
            break;
          case "read-claim-team-match":
            reply = match ? accept({
              ...matchView(match, actor, room, organizer),
              ...(sandboxId(input.receiptActionId) && { actionAccepted: room.state.receipts?.some(receipt =>
                receipt.actor === actor && receipt.actionId === input.receiptActionId) ?? false }),
            }) : reject("claim-team-match-not-started");
            break;
          case "claim-high-five":
          case "add-claim-chant": {
            // Cosmetic only. The room transaction serializes replies from different phones.
            const team = match?.view(actor);
            const { landmarkId, notes, part } = input;
            if (!team || team.ended || typeof landmarkId !== "string" || !team.discoveries.some(item => item.landmarkId === landmarkId)) {
              reply = reject("chant-unavailable", 409);
              break;
            }
            const members = room.state.lobby.find(row => row.teamId === team.teamId)!.memberIds;
            const index = members.indexOf(actor);
            if (input.type === "claim-high-five") {
              const groups = room.state.highFives ??= [];
              let group = groups.find(row => row.teamId === team.teamId && row.landmarkId === landmarkId);
              if (!group) {
                group = { teamId: team.teamId, landmarkId, participants: [] };
                groups.push(group);
              }
              if (!group.participants.includes(index)) group.participants.push(index);
              reply = accept({});
              break;
            }
            if (!Array.isArray(notes) || notes.length !== 3 ||
                !notes.every(n => Number.isInteger(n) && n >= 0 && n <= 2) ||
                (part !== "call" && part !== "answer")) {
              reply = reject("invalid-request");
              break;
            }
            const existing = room.state.chants?.find(row => row.teamId === team.teamId && row.landmarkId === landmarkId);
            if (part === "call" && !existing) {
              (room.state.chants ??= []).push({ teamId: team.teamId, landmarkId, caller: index, notes: [...notes] });
              reply = accept({});
            } else if (part === "answer" && existing?.notes.length === 3 &&
                (members.length === 1 || members[existing.caller] !== actor)) {
              existing.notes.push(...notes);
              reply = accept({});
            } else {
              reply = reject("chant-unavailable", 409);
            }
            break;
          }
          case "read-claim-team-history": {
            const { activity, teamId } = input;
            if ((activity !== undefined && (typeof activity !== "string" || !activityTypes.has(activity))) ||
                (teamId !== undefined && (typeof teamId !== "string" || !lobby.teamIds.includes(teamId)))) {
              reply = reject("invalid-request");
            } else if (!match?.overview().ended) reply = reject("claim-team-history-unavailable", 409);
            else reply = accept({
              ...(organizer && room.state.sandbox ? { sandboxAudit: room.state.sandbox.audit } : {}),
              events: room.state.history.filter(event =>
                (activity === undefined || event.activity === activity) &&
                (teamId === undefined || ("teamId" in event && event.teamId === teamId) || ("targetTeamId" in event && event.targetTeamId === teamId))),
            });
            break;
          }
          case "list-claim-team-photos": {
            const wallAt = now();
            purgeExpiredPhotos(wallAt);
            if (!match?.overview().ended) {
              reply = reject("claim-team-photos-unavailable", 409);
              break;
            }
            const expiresAt = photoRetentionExpiresAt(room.state);
            if (expiresAt !== undefined) {
              stampRoomPhotoExpiry.run(expiresAt, id);
              purgeExpiredPhotos(wallAt);
            }
            const callerTeamId = lobby.memberAuthority(actor)?.teamId;
            if (!organizer && !callerTeamId) return unavailable;
            const rows = listRoomPhotosStmt.all(id, wallAt) as {
              attempt_id: string; photo_index: number; team_id: string; landmark_id: string;
              submitted_wall_at: number; expires_wall_at: number;
            }[];
            const photos: ClaimTeamPhotoSummary[] = rows
              .filter(entry => organizer || entry.team_id === callerTeamId)
              .map(entry => ({
                attemptId: entry.attempt_id,
                photoIndex: entry.photo_index,
                teamId: entry.team_id,
                landmarkId: entry.landmark_id,
                submittedAt: entry.submitted_wall_at,
                expiresAt: entry.expires_wall_at,
              }));
            reply = accept({ photos, retentionHours: 24, notice: CLAIM_TEAM_PHOTO_NOTICE });
            break;
          }
          case "delete-claim-team-photos": {
            const callerTeamId = lobby.memberAuthority(actor)?.teamId;
            const requestedTeamId = typeof input.teamId === "string" ? input.teamId : undefined;
            if (organizer) {
              if (requestedTeamId !== undefined && !lobby.teamIds.includes(requestedTeamId)) {
                reply = reject("invalid-request");
              } else {
                const res = requestedTeamId
                  ? deleteTeamPhotosStmt.run(id, requestedTeamId)
                  : deleteRoomPhotosStmt.run(id);
                reply = accept({ deletedCount: Number(res.changes) });
              }
            } else if (callerTeamId) {
              if (requestedTeamId !== undefined && requestedTeamId !== callerTeamId) {
                reply = reject("photo-erasure-forbidden", 403);
              } else {
                const res = deleteTeamPhotosStmt.run(id, callerTeamId);
                reply = accept({ deletedCount: Number(res.changes) });
              }
            } else {
              return unavailable;
            }
            break;
          }
          case "claim-sandbox-control":
            if (!organizer) return reject("organizer-only", 403);
            reply = match ? applySandboxControl(room, match, actor, input) : reject("claim-team-match-not-started", 409);
            break;
          case "finish-claim-team-match":
            if (!organizer) return reject("organizer-only", 403);
            if (!match) reply = reject("claim-team-match-not-started", 409);
            else {
              match.endEarly();
              reply = accept(matchView(match, actor, room, organizer));
            }
            break;
          case "share-claim-captain-position": {
            const authority = lobby.memberAuthority(actor);
            if (!authority?.isCaptain) return reject("captain-only", 403);
            if (virtual || !match || match.overview().ended) return reject("claim-team-match-not-active", 409);
            const positions = sharedPositions.get(id);
            if (input.fix === null) {
              onCommit(() => positions?.delete(authority.teamId));
            } else {
              const fix = input.fix as LocationFix;
              const { maxGpsFixAgeMs, maxGpsAccuracyMeters } = stored.pack.geography;
              const maxAge = Math.min(maxGpsFixAgeMs, 15_000);
              const verified = verifyGpsFreshAndAccurate(fix, now(), {
                maxGpsAccuracyMeters: Math.min(maxGpsAccuracyMeters, 50),
                maxGpsFixAgeMs: maxAge,
              });
              if (!verified.ok) return reject(verified.error);
              const prior = positions?.get(authority.teamId);
              if (prior?.captainRevision !== authority.captainRevision || prior.fix.timestamp <= fix.timestamp) {
                onCommit(() => {
                  const current = positions ?? new Map<string, SharedPosition>();
                  current.set(authority.teamId, {
                    fix: { latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy, timestamp: fix.timestamp },
                    captainRevision: authority.captainRevision, expiresAt: fix.timestamp + maxAge,
                  });
                  sharedPositions.set(id, current);
                });
              }
            }
            reply = accept({});
            break;
          }
          case "claim-team-match-action": {
            if (!match) {
              reply = reject("claim-team-match-not-started");
              break;
            }
            if (virtual) {
              reply = actionInTabletop(match, room, actor, input.action);
              if (key.playtestRoom && reply.ok && isRecord(input.action)) recordReceipt(room.state, actor, input.action.actionId);
              break;
            }
            const result = actionInMatch(match, actor, input.action);
            if (result instanceof Promise) {
              room.persist();
              // Returning a wrapper keeps the SQLite transaction synchronous while photos are processed.
              return { pendingPhoto: result, actor };
            }
            const committed = "attemptId" in result && "captainRevision" in result
              ? match.commitSubmission(actor, result) : result;
            reply = "status" in committed ? committed : mutationReply(committed);
            if ((key.publicRoom || key.playtestRoom) && reply.ok && isRecord(input.action)) {
              recordReceipt(room.state, actor, input.action.actionId);
            }
            break;
          }
          default:
            return reject("invalid-request");
        }
        const revision = room.persist();
        return { ...reply, room: roomInfo(room.state), revision };
      });
      if (!("pendingPhoto" in first) || !first.pendingPhoto) return first;
      const prepared = await first.pendingPhoto;
      if (stillAuthenticated && !stillAuthenticated()) return reject("auth-required", 401);
      return transact(() => {
        const row = load(id);
        if (!row) return unavailable;
        const state = JSON.parse(row.payload) as Snapshot;
        if (!roomAccess(key, credential, state)) return unavailable;
        const actor = roomActor(id, credential, state);
        if (!actor || actor !== first.actor) return unavailable;
        const room = open(row, state);
        if (!room.match) return unavailable;
        const result = room.match.commitSubmission(actor, prepared);
        if ((key.publicRoom || key.playtestRoom) && result.ok && isRecord(input.action)) {
          recordReceipt(room.state, actor, input.action.actionId);
        }
        return { ...mutationReply(result), room: roomInfo(room.state), revision: room.persist() };
      });
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ERR_SQLITE_ERROR") {
        onStorageError?.(error);
        return reject("claim-team-storage-unavailable", 503);
      }
      throw error;
    }
  }

  function subscribe(key: RoomKey, credential: Credential, write: (revision: number) => void, close: Subscriber["close"]) {
    const id = roomKey(key);
    const authorization = transact(() => {
      const row = load(id);
      if (!row) return;
      const state = JSON.parse(row.payload) as Snapshot;
      const draft = roomAccess(key, credential, state);
      const actor = roomActor(id, credential, state);
      if (!draft || !actor) return;
      const forming = !state.match ? state.invite : undefined;
      const member = forming ? Boolean(findInviteTeam(forming, actor)) : state.lobby.some(team => team.memberIds.includes(actor));
      if (!draft.organizer && !member) return;
      return { actor, member, revision: forming ? row.revision : open(row, state).persist() };
    });
    if (!authorization) return;
    const { actor } = authorization;
    const account = accountId(credential);
    const streams = subscribers.get(id) ?? new Set<Subscriber>();
    const subscriber = {
      actor, close,
      write(revision: number, state?: Snapshot) {
        if (account && !hasAccount(account)) return close();
        if (key.playtestRoom && !authorization.member && (!account || !accessDraft(key, `user:${account}`)?.organizer)) {
          return close();
        }
        if (!key.publicRoom && !key.playtestRoom) {
          const draft = roomAccess(key, credential);
          if (!draft || (!draft.organizer && !authorization.member)) return close();
        }
        if (state?.invite && !roomAccess(key, credential, state)?.organizer && !findInviteTeam(state.invite, actor)) return close();
        write(revision);
      },
    };
    streams.add(subscriber);
    subscribers.set(id, streams);
    return {
      revision: authorization.revision,
      unsubscribe() {
        streams.delete(subscriber);
        if (streams.size === 0) subscribers.delete(id);
        if ([...streams].some(stream => stream.actor === actor)) return;
        try {
          transact(() => {
            const row = load(id);
            if (!row) return;
            const state = JSON.parse(row.payload) as Snapshot;
            if (state.invite && !state.match) return;
            const room = open(row, state);
            if (!room.state.tabletop) room.match?.disconnect(actor);
            room.persist();
          });
        } catch (error) {
          onStorageError?.(error);
          // Freshness expiry still runs on the next durable clock check if this write failed.
        }
      },
    };
  }

  function readPhoto(
    credential: Credential,
    key: RoomKey,
    attemptId: string,
    photoIndex: number,
  ): { ok: true; bytes: Uint8Array; contentType: "image/jpeg" } | { ok: false; status: 403 | 404 | 409; error: string } {
    if (!attemptId || !Number.isSafeInteger(photoIndex) || photoIndex < 0) {
      return { ok: false, status: 404, error: "photo-unavailable" };
    }
    const id = roomKey(key);
    return transact(() => {
      const wallAt = now();
      purgeExpiredPhotos(wallAt);
      const row = load(id);
      if (!row) return { ok: false, status: 404, error: "photo-unavailable" };
      const stored = JSON.parse(row.payload) as Snapshot;
      const draft = roomAccess(key, credential, stored);
      const actor = roomActor(id, credential, stored);
      if (!draft || !actor || (stored.invite && !stored.match)) return { ok: false, status: 404, error: "photo-unavailable" };
      const memberTeam = stored.lobby.find(team => team.memberIds.includes(actor))?.teamId;
      if (!draft.organizer && !memberTeam) return { ok: false, status: 404, error: "photo-unavailable" };
      const room = open(row, stored);
      room.persist();
      if (!room.match?.overview().ended) return { ok: false, status: 409, error: "claim-team-photos-unavailable" };
      const expiresAt = photoRetentionExpiresAt(room.state);
      if (expiresAt !== undefined) {
        stampRoomPhotoExpiry.run(expiresAt, id);
        purgeExpiredPhotos(wallAt);
      }
      const photo = readPhotoStmt.get(id, attemptId, photoIndex) as {
        team_id: string; landmark_id: string; bytes: Uint8Array; submitted_wall_at: number; expires_wall_at: number | null;
      } | undefined;
      if (!photo || photo.expires_wall_at === null || wallAt >= photo.expires_wall_at) {
        return { ok: false, status: 404, error: "photo-unavailable" };
      }
      if (!draft.organizer && memberTeam !== photo.team_id) {
        return { ok: false, status: 403, error: "photo-access-denied" };
      }
      return { ok: true, bytes: Uint8Array.from(photo.bytes), contentType: "image/jpeg" };
    });
  }

  function guestPhotoAccess(key: RoomKey, credential: Credential) {
    const id = roomKey(key);
    const row = load(id);
    if (!row) return unavailable;
    const state = JSON.parse(row.payload) as Snapshot;
    if (!state.invite || !state.match || !roomAccess(key, credential, state)) return unavailable;
    const actor = roomActor(id, credential, state);
    const team = state.lobby.find(team => actor && team.memberIds.includes(actor));
    if (!team) return unavailable;
    return team.captainId === actor ? accept({}) : reject("captain-only", 403);
  }

  function summarizePublicRoomStats() {
    const byPack = new Map<string, {
      roomsCreated: number;
      activeRooms: number;
      completedMatches: number;
      participants: number;
      lastActivityAt: number | null;
    }>();
    const currentNow = now();
    for (const row of publicRooms.iterate() as Iterable<RoomRow>) {
      const [packId] = JSON.parse(row.room_key) as [string, number, string, string];
      const state = JSON.parse(row.payload) as Snapshot;
      const entry = byPack.get(packId) ?? {
        roomsCreated: 0, activeRooms: 0, completedMatches: 0, participants: 0, lastActivityAt: null,
      };
      entry.roomsCreated += 1;
      const matchEnded = Boolean(state.match && (state.match.finalResult || Math.max(currentNow, row.observed_at) >= state.match.deadline));
      if (matchEnded) {
        entry.completedMatches += 1;
      } else {
        entry.activeRooms += 1;
      }
      const memberCount = state.match
        ? state.lobby.reduce((sum, team) => sum + team.memberIds.length, 0)
        : state.invite
          ? state.invite.teams.reduce((sum, team) => sum + team.players.length, 0)
          : state.lobby.reduce((sum, team) => sum + team.memberIds.length, 0);
      entry.participants += memberCount;
      const activityAt = state.match?.finalResult?.endedAt ?? row.observed_at;
      if (Number.isFinite(activityAt) && (entry.lastActivityAt === null || activityAt > entry.lastActivityAt)) {
        entry.lastActivityAt = activityAt;
      }
      byPack.set(packId, entry);
    }
    return byPack;
  }

  return {
    action, studioPlaytest, subscribe, readPhoto, findInvitation, guestPhotoAccess, listActivePublicRooms, listCompletedMatches,
    summarizePublicRoomStats,
    has: (key: RoomKey) => Boolean(load(roomKey(key))),
    hasStarted(key: RoomKey) {
      const row = load(roomKey(key));
      return row ? (JSON.parse(row.payload) as Snapshot).match !== null : false;
    },
    closeLobby: (key: RoomKey) => closeRoom(roomKey(key)),
    hasStartedPlaytests(packId: string, version: number) {
      return (draftPlaytests.all(packId, version) as RoomRow[]).some(row => (JSON.parse(row.payload) as Snapshot).match !== null);
    },
    closePlaytestLobbies(packId: string, version: number) {
      for (const row of draftPlaytests.all(packId, version) as RoomRow[]) {
        if (!(JSON.parse(row.payload) as Snapshot).match) closeRoom(row.room_key);
      }
    },
    close: () => clearInterval(timer),
  };
}
