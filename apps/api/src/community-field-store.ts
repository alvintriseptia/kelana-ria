import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  ClaimRulebookPack,
  CommunityFieldInvite,
  CommunityFieldRoom,
  CommunityFieldTest,
  FieldIterationNote,
  FieldIterationPlan,
  FieldTestReadiness,
  GeoSnapshot,
  HideSeekRulebookPack,
} from "@kelana-ria/contracts";
import { plainFieldNote } from "./field-note-text.js";

const invitationLifetime = 24 * 60 * 60_000;

type FieldTestDetails = Omit<CommunityFieldTest, "id" | "communitySlug" | "packId" | "iteration" | "createdAt" | "stoppedAt" | "rooms"> & {
  readiness: FieldTestReadiness;
  surveyDefinition?: number;
};

type FrozenRules = { pack: ClaimRulebookPack | HideSeekRulebookPack; snapshot: GeoSnapshot };

type TestRow = {
  id: string;
  communitySlug: string;
  packId: string;
  creatorUserId: string;
  iteration: number;
  createdAt: number;
  stoppedAt: number | null;
  details: string;
};

function decodeTest(row: TestRow) {
  const { details, ...columns } = row;
  return { ...columns, ...JSON.parse(details) as FieldTestDetails };
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function readFieldTestReadiness(value: unknown): FieldTestReadiness | undefined {
  if (typeof value !== "object" || value === null) return;
  const { publicAccess, openingHours, startAndRegroup, organizerContact, weatherPlan, stopPlan } =
    value as Partial<FieldTestReadiness>;
  if (publicAccess !== true || openingHours !== true || startAndRegroup !== true) return;
  if (typeof organizerContact !== "string" || !organizerContact.trim() || organizerContact.trim().length > 160 ||
      typeof weatherPlan !== "string" || !weatherPlan.trim() || weatherPlan.trim().length > 400 ||
      typeof stopPlan !== "string" || !stopPlan.trim() || stopPlan.trim().length > 400) return;
  return {
    publicAccess, openingHours, startAndRegroup,
    organizerContact: organizerContact.trim(), weatherPlan: weatherPlan.trim(), stopPlan: stopPlan.trim(),
  };
}

export function readFieldIterationPlan(value: unknown): FieldIterationPlan | undefined {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const inputs = value as Record<string, unknown>;
  const plan: FieldIterationPlan = {};
  const textLimits = { hypothesis: 300, changeSummary: 500, conditions: 300 } as const;
  for (const [field, input] of Object.entries(inputs)) {
    if (field === "participantCount") {
      if (typeof input !== "number" || !Number.isSafeInteger(input) || input < 1) return;
      plan.participantCount = input;
    } else if (field === "hypothesis" || field === "changeSummary" || field === "conditions") {
      if (typeof input !== "string") return;
      const text = plainFieldNote(input, textLimits[field]);
      if (text) plan[field] = text;
    } else return;
  }
  return plan;
}

export function createCommunityFieldStore(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS community_field_tests (
      id TEXT PRIMARY KEY,
      community_slug TEXT NOT NULL REFERENCES communities(slug),
      pack_id TEXT NOT NULL,
      creator_user_id TEXT NOT NULL,
      iteration INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      stopped_at INTEGER,
      details TEXT NOT NULL,
      rules TEXT NOT NULL,
      UNIQUE (community_slug, pack_id, iteration)
    );
    CREATE TABLE IF NOT EXISTS community_field_rooms (
      room_code TEXT PRIMARY KEY,
      test_id TEXT NOT NULL REFERENCES community_field_tests(id),
      phase TEXT NOT NULL,
      players INTEGER NOT NULL,
      capacity INTEGER NOT NULL,
      invite_hash TEXT UNIQUE,
      invite_expires_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS community_field_rooms_by_test ON community_field_rooms (test_id);
    CREATE TABLE IF NOT EXISTS community_field_iteration_notes (
      test_id TEXT NOT NULL REFERENCES community_field_tests(id),
      id TEXT NOT NULL,
      kind TEXT NOT NULL,
      text TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (test_id, id)
    );
  `);

  const testColumns = `tests.id, tests.community_slug AS communitySlug, tests.pack_id AS packId,
    tests.creator_user_id AS creatorUserId, tests.iteration, tests.created_at AS createdAt,
    tests.stopped_at AS stoppedAt, tests.details`;
  const getTest = db.prepare(`SELECT ${testColumns} FROM community_field_tests tests WHERE tests.id = ?`);
  const getRules = db.prepare("SELECT rules FROM community_field_tests WHERE id = ?");
  const listTests = db.prepare(`
    SELECT ${testColumns}
    FROM community_field_tests tests JOIN community_members members ON members.slug = tests.community_slug
    WHERE members.user_id = ? AND (members.role = 'owner' OR tests.creator_user_id = members.user_id)
    ORDER BY tests.created_at DESC, tests.rowid DESC
  `);
  const nextIteration = db.prepare(`
    SELECT COALESCE(MAX(iteration), 0) + 1 AS iteration FROM community_field_tests WHERE community_slug = ? AND pack_id = ?
  `);
  const insertTest = db.prepare(`
    INSERT INTO community_field_tests (id, community_slug, pack_id, creator_user_id, iteration, created_at, details, rules)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const openForDraft = db.prepare(`
    SELECT 1 FROM community_field_tests
    WHERE community_slug = ? AND pack_id = ? AND json_extract(details, '$.version') = ? AND stopped_at IS NULL
  `);
  const stopTest = db.prepare("UPDATE community_field_tests SET stopped_at = ? WHERE id = ?");
  const listRooms = db.prepare(`
    SELECT room_code AS roomCode, phase, players, capacity,
           CASE WHEN invite_expires_at > ? THEN invite_expires_at END AS inviteExpiresAt
    FROM community_field_rooms WHERE test_id = ? ORDER BY rowid
  `);
  const listRoomCodes = db.prepare("SELECT room_code AS roomCode FROM community_field_rooms WHERE test_id = ? ORDER BY rowid");
  const roomExists = db.prepare("SELECT 1 FROM community_field_rooms WHERE room_code = ?");
  const roomTest = db.prepare("SELECT test_id AS testId FROM community_field_rooms WHERE room_code = ?");
  const openLobby = db.prepare("SELECT 1 FROM community_field_rooms WHERE test_id = ? AND phase = 'lobby' LIMIT 1");
  const insertRoom = db.prepare("INSERT INTO community_field_rooms (room_code, test_id, phase, players, capacity) VALUES (?, ?, 'lobby', 1, ?)");
  const updateRoom = db.prepare("UPDATE community_field_rooms SET phase = ?, players = ? WHERE room_code = ? AND phase <> 'stopped'");
  const updateInvite = db.prepare("UPDATE community_field_rooms SET invite_hash = ?, invite_expires_at = ? WHERE room_code = ?");
  const revokeTestInvites = db.prepare("UPDATE community_field_rooms SET invite_hash = NULL, invite_expires_at = NULL WHERE test_id = ?");
  const insertNote = db.prepare("INSERT INTO community_field_iteration_notes VALUES (?, ?, ?, ?, ?) ON CONFLICT (test_id, id) DO NOTHING");
  const getNote = db.prepare("SELECT id, kind, text, at FROM community_field_iteration_notes WHERE test_id = ? AND id = ?");
  const listNotes = db.prepare("SELECT id, kind, text, at FROM community_field_iteration_notes WHERE test_id = ? ORDER BY at, rowid");
  const findInvite = db.prepare(`
    SELECT rooms.test_id AS testId, rooms.room_code AS roomCode, rooms.invite_expires_at AS expiresAt,
           json_extract(communities.profile, '$.name') AS communityName
    FROM community_field_rooms rooms JOIN community_field_tests tests ON tests.id = rooms.test_id
    JOIN communities ON communities.slug = tests.community_slug
    WHERE rooms.invite_hash = ? AND rooms.invite_expires_at > ? AND tests.stopped_at IS NULL
  `);

  function createTest(scope: {
    communitySlug: string;
    packId: string;
    creatorUserId: string;
    createdAt: number;
  }, details: FieldTestDetails, rules: FrozenRules) {
    const id = randomUUID();
    const { iteration } = nextIteration.get(scope.communitySlug, scope.packId) as { iteration: number };
    insertTest.run(id, scope.communitySlug, scope.packId, scope.creatorUserId, iteration, scope.createdAt,
      JSON.stringify(details), JSON.stringify(rules));
    return { ...scope, ...details, id, iteration, stoppedAt: null };
  }

  function get(id: string) {
    const row = getTest.get(id) as TestRow | undefined;
    return row && decodeTest(row);
  }

  function frozenRules(id: string) {
    const row = getRules.get(id) as { rules: string } | undefined;
    return row && JSON.parse(row.rules) as FrozenRules;
  }

  function summarize(test: NonNullable<ReturnType<typeof get>>, now: number) {
    const { creatorUserId: _creatorUserId, readiness: _readiness, surveyDefinition: _surveyDefinition, ...details } = test;
    const rooms = listRooms.all(now, test.id) as Omit<CommunityFieldRoom, "canOpen">[];
    return { ...details, rooms };
  }

  function issueInvite(roomCode: string, now: number): CommunityFieldInvite {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = now + invitationLifetime;
    updateInvite.run(hashToken(token), expiresAt, roomCode);
    return { roomCode, token, expiresAt };
  }

  function invitation(token: string, now: number) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return;
    return findInvite.get(hashToken(token), now) as
      { testId: string; roomCode: string; expiresAt: number; communityName: string } | undefined;
  }

  function appendNote(testId: string, id: string, kind: FieldIterationNote["kind"], text: string, now: number) {
    insertNote.run(testId, id, kind, text, now);
    const saved = getNote.get(testId, id) as FieldIterationNote;
    return saved.kind === kind && saved.text === text ? saved : undefined;
  }

  return {
    createTest, get, frozenRules, summarize, issueInvite, invitation, appendNote,
    notes: (testId: string) => listNotes.all(testId) as unknown as FieldIterationNote[],
    hasOpenTest: (slug: string, packId: string, version: number) => Boolean(openForDraft.get(slug, packId, version)),
    list: (userId: string) => (listTests.all(userId) as TestRow[]).map(decodeTest),
    roomCodes: (testId: string) => listRoomCodes.all(testId).map(row => row.roomCode as string),
    hasRoom: (roomCode: string) => Boolean(roomExists.get(roomCode)),
    testIdForRoom: (roomCode: string) => roomTest.get(roomCode)?.testId as string | undefined,
    hasLobby: (testId: string) => Boolean(openLobby.get(testId)),
    addRoom: (testId: string, roomCode: string, capacity: number) => insertRoom.run(roomCode, testId, capacity),
    updateRoom: (roomCode: string, phase: string, players: number) => updateRoom.run(phase, players, roomCode),
    revokeInvite: (roomCode: string) => updateInvite.run(null, null, roomCode),
    stop: (testId: string, now: number) => {
      stopTest.run(now, testId);
      revokeTestInvites.run(testId);
    },
  };
}
