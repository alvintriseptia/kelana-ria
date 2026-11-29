import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { FieldLandmarkMetrics, FieldMetricCounts, FieldMetricEventV1, FieldMetricsSummary } from "@kelana-ria/contracts";

const minimumCohort = 3;
const retentionDays = 30;
const retentionMs = retentionDays * 24 * 60 * 60_000;
const pruneIntervalMs = 60_000;

type Scope = Pick<FieldMetricsSummary, "testId" | "packId" | "packVersion" | "iteration" | "snapshotHash" | "format">;
type SessionEnd = Extract<FieldMetricEventV1, { type: "session-end" }>;
type LandmarkCounts = {
  landmarkId: string | null;
  checkInParticipants: number;
  challengeStartParticipants: number;
  challengeResultParticipants: number;
  verified: number;
  checkInRejected: number;
  attempted: number;
  completed: number;
  challengeRejected: number;
};

export function createFieldMetricsStore(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS field_metric_events (
      test_id TEXT NOT NULL,
      event_key TEXT NOT NULL,
      version INTEGER NOT NULL,
      room_code TEXT NOT NULL,
      at INTEGER NOT NULL,
      type TEXT NOT NULL,
      source TEXT NOT NULL,
      participant_id TEXT,
      outcome TEXT,
      duration_ms INTEGER,
      kind TEXT,
      error TEXT,
      landmark_id TEXT,
      PRIMARY KEY (test_id, event_key)
    );
    CREATE INDEX IF NOT EXISTS field_metric_events_by_age ON field_metric_events (at);
    CREATE INDEX IF NOT EXISTS field_metric_events_by_test_age ON field_metric_events (test_id, at);
    CREATE INDEX IF NOT EXISTS field_metric_events_by_participant_start ON field_metric_events (test_id, participant_id, at)
      WHERE type = 'participant-start' AND version = 1;
    CREATE TABLE IF NOT EXISTS field_metric_deletions (
      test_id TEXT PRIMARY KEY,
      deleted_at INTEGER NOT NULL
    );
  `);

  // Serialize the schema check and upgrade when multiple processes open an older database.
  const nested = db.isTransaction;
  if (!nested) db.exec("BEGIN IMMEDIATE");
  try {
    const columns = db.prepare("PRAGMA table_info(field_metric_events)").all();
    if (!columns.some(column => column.name === "landmark_id")) {
      db.exec("ALTER TABLE field_metric_events ADD COLUMN landmark_id TEXT");
    }
    if (!nested) db.exec("COMMIT");
  } catch (error) {
    if (!nested) db.exec("ROLLBACK");
    throw error;
  }

  const insertEvent = db.prepare(`
    INSERT INTO field_metric_events (test_id, event_key, version, room_code, at, type, source, participant_id,
      outcome, duration_ms, kind, error, landmark_id)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM field_metric_deletions WHERE test_id = ?)
    ON CONFLICT (test_id, event_key) DO NOTHING
  `);
  const deleteExpired = db.prepare("DELETE FROM field_metric_events WHERE at <= ?");
  const tombstone = db.prepare("INSERT INTO field_metric_deletions VALUES (?, ?) ON CONFLICT (test_id) DO NOTHING");
  const isDeleted = db.prepare("SELECT 1 FROM field_metric_deletions WHERE test_id = ?");
  const scopesWithParticipants = db.prepare("SELECT DISTINCT test_id AS testId FROM field_metric_events WHERE participant_id IS NOT NULL");
  const updateParticipant = db.prepare("UPDATE field_metric_events SET participant_id = ? WHERE test_id = ? AND participant_id = ?");
  const deleteTestEvents = db.prepare("DELETE FROM field_metric_events WHERE test_id = ?");
  const countParticipants = db.prepare(`
    SELECT COUNT(DISTINCT participant_id) AS total FROM field_metric_events
    WHERE test_id = ? AND at > ? AND version = 1 AND type = 'participant-start'
  `);
  const activeEvents = db.prepare(`
    SELECT test_id AS testId, version, room_code AS roomCode, at, type, source, participant_id AS participantId,
      outcome, duration_ms AS durationMs, kind, error
    FROM field_metric_events WHERE test_id = ? AND at > ? AND version = 1 AND type <> 'participant-start'
    ORDER BY at, rowid
  `);
  const checkInRooms = db.prepare(`SELECT DISTINCT room_code AS roomCode FROM field_metric_events
    WHERE test_id = ? AND at > ? AND version = 1 AND type = 'check-in'`);
  const landmarkCounts = db.prepare(`
    SELECT landmark_id AS landmarkId,
      COUNT(DISTINCT CASE WHEN type = 'check-in' THEN participant_id END) AS checkInParticipants,
      COUNT(DISTINCT CASE WHEN type = 'challenge' AND outcome = 'attempted' THEN participant_id END) AS challengeStartParticipants,
      COUNT(DISTINCT CASE WHEN type = 'challenge' AND outcome IN ('completed', 'rejected') THEN participant_id END) AS challengeResultParticipants,
      COUNT(CASE WHEN type = 'check-in' AND outcome = 'verified' THEN 1 END) AS verified,
      COUNT(CASE WHEN type = 'check-in' AND outcome = 'rejected' THEN 1 END) AS checkInRejected,
      COUNT(CASE WHEN type = 'challenge' AND outcome = 'attempted' THEN 1 END) AS attempted,
      COUNT(CASE WHEN type = 'challenge' AND outcome = 'completed' THEN 1 END) AS completed,
      COUNT(CASE WHEN type = 'challenge' AND outcome = 'rejected' THEN 1 END) AS challengeRejected
    FROM field_metric_events
    WHERE test_id = ? AND at > ? AND version = 1
      AND ((type = 'check-in' AND kind = 'landmark') OR type = 'challenge')
    GROUP BY landmark_id
    ORDER BY landmark_id
  `);

  let nextPruneAt = -Infinity;

  function prune(now: number) {
    deleteExpired.run(now - retentionMs);
    nextPruneAt = now + pruneIntervalMs;
  }

  function maybePrune(now: number) {
    if (now >= nextPruneAt) prune(now);
  }

  function record(key: string, event: FieldMetricEventV1, now: number) {
    maybePrune(now);
    if (event.at <= now - retentionMs) return;
    const keyHash = createHash("sha256").update(key).digest("hex");
    const participantId = event.type === "session-start" || event.type === "session-end" ? null : event.participantId;
    const outcome = event.type === "session-end" || event.type === "check-in" || event.type === "challenge" ||
      event.type === "clue" ? event.outcome : null;
    const landmarkId = event.type === "challenge" || (event.type === "check-in" && event.kind === "landmark")
      ? event.landmarkId ?? null : null;
    insertEvent.run(event.testId, keyHash, event.version, event.roomCode, event.at, event.type, event.source,
      participantId, outcome, event.type === "session-end" ? event.durationMs ?? null : null,
      event.type === "check-in" ? event.kind : null, event.type === "technical-error" ? event.error : null,
      landmarkId, event.testId);
  }

  function summarizeLandmarks(testId: string, keepsAfter: number) {
    const rows = landmarkCounts.all(testId, keepsAfter) as unknown as LandmarkCounts[];
    if (!rows.some(row => row.landmarkId !== null)) return undefined;
    // The iteration totals remain available. Releasing a partial breakdown
    // alongside those totals would expose a small remainder by subtraction.
    const safeBreakdown = (field: "checkInParticipants" | "challengeStartParticipants" | "challengeResultParticipants") =>
      rows.every(row => row[field] === 0 || row[field] >= minimumCohort);
    const showChecks = safeBreakdown("checkInParticipants");
    const showStarts = safeBreakdown("challengeStartParticipants");
    const showResults = safeBreakdown("challengeResultParticipants");
    const entries: FieldLandmarkMetrics[] = [];
    for (const row of rows) {
      if (row.landmarkId === null) continue;
      const entry: FieldLandmarkMetrics = { landmarkId: row.landmarkId };
      if (showChecks && row.checkInParticipants) {
        entry.checkIns = { verified: row.verified, rejected: row.checkInRejected };
      }
      if (showStarts && row.challengeStartParticipants) entry.challengeStarts = row.attempted;
      if (showResults && (row.challengeResultParticipants || entry.challengeStarts !== undefined)) {
        entry.challengeResults = { completed: row.completed, rejected: row.challengeRejected };
      }
      if (entry.checkIns || entry.challengeStarts !== undefined || entry.challengeResults) entries.push(entry);
    }
    return { available: true as const, entries };
  }

  function summary(scope: Scope, collecting: boolean, now: number, released = true): FieldMetricsSummary {
    maybePrune(now);
    // Keep the tombstone, cohort threshold, and active rows in one read snapshot.
    db.exec("SAVEPOINT summarize_field_metrics");
    try {
      return summarize(scope, collecting, now - retentionMs, released);
    } finally {
      db.exec("RELEASE summarize_field_metrics");
    }
  }

  function summarize(scope: Scope, collecting: boolean, keepsAfter: number, released: boolean): FieldMetricsSummary {
    const { testId, packId, packVersion, iteration, snapshotHash, format } = scope;
    const metadata = {
      version: 1, source: "field", testId, packId, packVersion, iteration, snapshotHash, format, minimumCohort, retentionDays,
    } as const;
    if (isDeleted.get(testId)) return { ...metadata, state: "deleted" };
    if (!collecting) return { ...metadata, state: "not-collected" };
    if (!released) return { ...metadata, state: "in-progress" };

    const { total: participantsStarted } = countParticipants.get(testId, keepsAfter) as { total: number };
    if (participantsStarted < minimumCohort) return { ...metadata, state: "insufficient-cohort" };

    const counts: FieldMetricCounts = {
      participantsStarted,
      participantsLeft: 0,
      sessionsStarted: 0,
      sessionsEnded: { completed: 0, abandoned: 0, canceled: 0, "time-limit": 0 },
      completion: { numerator: 0, denominator: 0 },
      duration: { sampleCount: 0, meanMs: null },
      checkIns: {
        start: { verified: 0, rejected: 0 },
        landmark: { verified: 0, rejected: 0 },
        regroup: { verified: 0, rejected: 0 },
        "seek-position": { verified: 0, rejected: 0 },
      },
      challenges: { attempted: 0, completed: 0, rejected: 0 },
      clues: { asked: 0, answered: 0 },
      technicalErrors: {
        client: { "gps-denied": 0, "gps-unavailable": 0, "gps-timeout": 0, connection: 0 },
        server: { "gps-denied": 0, "gps-unavailable": 0, "gps-timeout": 0, connection: 0 },
      },
    };
    const left = new Set<string>();
    const started = new Set<string>();
    const ended = new Map<string, SessionEnd>();
    const events = activeEvents.iterate(testId, keepsAfter) as unknown as Iterable<FieldMetricEventV1>;
    for (const event of events) {
      switch (event.type) {
        case "participant-leave": left.add(event.participantId); break;
        case "session-start": started.add(event.roomCode); break;
        case "session-end":
          if (!ended.has(event.roomCode)) ended.set(event.roomCode, event);
          break;
        case "check-in": counts.checkIns[event.kind][event.outcome] += 1; break;
        case "challenge": counts.challenges[event.outcome] += 1; break;
        case "clue": counts.clues[event.outcome] += 1; break;
        case "technical-error": counts.technicalErrors[event.source][event.error] += 1; break;
      }
    }

    counts.participantsLeft = left.size;
    counts.sessionsStarted = started.size;
    counts.completion.denominator = started.size;
    let durationTotal = 0;
    for (const { roomCode, outcome, durationMs } of ended.values()) {
      counts.sessionsEnded[outcome] += 1;
      if (!started.has(roomCode)) continue;
      // Claim's elapsed clock completes the match. Seek's regroup timeout interrupts it.
      if (outcome === "completed" || (format === "claim-the-city" && outcome === "time-limit")) {
        counts.completion.numerator += 1;
      }
      if (typeof durationMs === "number") {
        counts.duration.sampleCount += 1;
        durationTotal += durationMs;
      }
    }
    if (counts.duration.sampleCount) counts.duration.meanMs = durationTotal / counts.duration.sampleCount;
    const landmarkContext = format === "claim-the-city" ? summarizeLandmarks(testId, keepsAfter) : undefined;
    return { ...metadata, state: "available", counts, ...(landmarkContext && { landmarkContext }) };
  }

  function remove(testId: string, now: number) {
    db.exec("SAVEPOINT remove_field_metrics");
    try {
      tombstone.run(testId, now);
      deleteTestEvents.run(testId);
      db.exec("RELEASE remove_field_metrics");
    } catch (error) {
      db.exec("ROLLBACK TO remove_field_metrics; RELEASE remove_field_metrics");
      throw error;
    }
  }

  function reconcileParticipants(ids: (testId: string) => { from: string; to: string }) {
    db.exec("SAVEPOINT reconcile_field_participants");
    try {
      for (const { testId } of scopesWithParticipants.all() as { testId: string }[]) {
        const { from, to } = ids(testId);
        updateParticipant.run(to, testId, from);
      }
      db.exec("RELEASE reconcile_field_participants");
    } catch (error) {
      db.exec("ROLLBACK TO reconcile_field_participants; RELEASE reconcile_field_participants");
      throw error;
    }
  }

  return {
    record, summary, remove, prune, reconcileParticipants,
    checkInRoomCodes: (testId: string, now: number) => checkInRooms.all(testId, now - retentionMs).map(row => row.roomCode as string),
  };
}
