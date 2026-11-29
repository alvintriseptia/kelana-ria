import type { DatabaseSync } from "node:sqlite";
import type {
  FieldFeedbackMine, FieldFeedbackReason, FieldFeedbackReportInput, FieldFeedbackSummary, FieldFeedbackSurveyInput,
} from "@kelana-ria/contracts";

const reportReasons = new Set<FieldFeedbackReason>([
  "inaccessible", "gps", "confusing-clue", "challenge-difficulty", "safety", "other",
]);
const surveyBooleans = ["discovered", "learned", "exploreFurther", "joinAgain"] as const;
const surveyQuestions = ["enjoyment", ...surveyBooleans] as const;
const maxReportKeys = 12;
const retentionMs = 30 * 24 * 60 * 60_000;

function hasFields(input: unknown, allowed: readonly string[]): input is Record<string, unknown> {
  if (input === null || typeof input !== "object") return false;
  const prototype = Object.getPrototypeOf(input);
  return (prototype === Object.prototype || prototype === null) &&
    Object.keys(input).every(field => allowed.includes(field));
}

function plainNote(note: string): string {
  const text = note.replace(/[\p{Cc}\p{Bidi_Control}]/gu, "")
    .replace(/<!--[\s\S]*?-->|<\/?[A-Za-z][^<>]*>/g, "")
    .replace(/[<>]/g, "").trim();
  return Array.from(text).slice(0, 500).join("").trimEnd();
}

export function normalizeFieldReport(input: unknown): FieldFeedbackReportInput | undefined {
  if (!hasFields(input, ["reason", "context", "note"])) return undefined;
  const { reason, context, note } = input;
  if (typeof reason !== "string" || !reportReasons.has(reason as FieldFeedbackReason)) return undefined;
  if (note !== undefined && typeof note !== "string") return undefined;

  const report: FieldFeedbackReportInput = { reason: reason as FieldFeedbackReason };
  if (context !== undefined) {
    if (!hasFields(context, ["kind", "id"])) return undefined;
    const { kind, id } = context;
    // IDs are opaque pack keys and must compare exactly with the room's public objects.
    if ((kind !== "landmark" && kind !== "challenge") || typeof id !== "string" ||
        !id.trim() || /[<>\p{Cc}\p{Bidi_Control}]/u.test(id)) return undefined;
    report.context = { kind, id };
  }
  const cleaned = note && plainNote(note);
  if (cleaned) report.note = cleaned;
  return report;
}

export function normalizeFieldSurvey(input: unknown): FieldFeedbackSurveyInput | undefined {
  if (!hasFields(input, [...surveyQuestions, "note"])) return undefined;
  const { enjoyment, note } = input;
  if (note !== undefined && typeof note !== "string") return undefined;

  const survey: FieldFeedbackSurveyInput = {};
  if (enjoyment !== undefined) {
    if (enjoyment !== 1 && enjoyment !== 2 && enjoyment !== 3 && enjoyment !== 4 && enjoyment !== 5) return undefined;
    survey.enjoyment = enjoyment;
  }
  for (const field of surveyBooleans) {
    const answer = input[field];
    if (answer === undefined) continue;
    if (typeof answer !== "boolean") return undefined;
    survey[field] = answer;
  }
  const cleaned = note && plainNote(note);
  if (cleaned) survey.note = cleaned;
  return Object.keys(survey).length ? survey : undefined;
}

type Scope = { testId: string; roomCode: string; participantId: string };
type SummaryScope = Pick<FieldFeedbackSummary, "testId" | "packVersion" | "iteration" | "snapshotHash">;
type FeedbackKey = readonly [reason: string, contextKind: string, contextId: string];
type FeedbackRow = {
  rowId: number;
  participantId: string;
  roomCode: string;
  reason: string;
  contextKind: string;
  contextId: string;
  payload: string | null;
  revision: number;
  retryRevision: number | null;
  changedAt: number;
};
const surveyKey: FeedbackKey = ["", "", ""];

function readReport(row: FeedbackRow) {
  return normalizeFieldReport({
    reason: row.reason,
    context: row.contextKind ? { kind: row.contextKind, id: row.contextId } : undefined,
    note: row.payload ?? undefined,
  });
}

function readSurvey(payload: string) {
  try {
    return normalizeFieldSurvey(JSON.parse(payload) as unknown);
  } catch {
    return undefined;
  }
}

export function createFieldFeedbackStore(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS field_feedback (
      test_id TEXT NOT NULL,
      room_code TEXT NOT NULL,
      participant_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      context_kind TEXT NOT NULL,
      context_id TEXT NOT NULL,
      payload TEXT,
      revision INTEGER NOT NULL,
      retry_revision INTEGER,
      changed_at INTEGER NOT NULL,
      UNIQUE (test_id, room_code, participant_id, reason, context_kind, context_id)
    );
    CREATE INDEX IF NOT EXISTS field_feedback_by_participant ON field_feedback (test_id, participant_id);
    CREATE INDEX IF NOT EXISTS field_feedback_by_age ON field_feedback (changed_at);
  `);

  // An empty reason identifies the survey. A null payload identifies a withdrawal.
  const columns = `rowid AS rowId, room_code AS roomCode, participant_id AS participantId,
    reason, context_kind AS contextKind, context_id AS contextId, payload, revision,
    retry_revision AS retryRevision, changed_at AS changedAt`;
  const byKey = db.prepare(`
    SELECT ${columns} FROM field_feedback
    WHERE test_id = ? AND room_code = ? AND participant_id = ? AND reason = ? AND context_kind = ? AND context_id = ?
  `);
  const bySeat = db.prepare(`
    SELECT ${columns} FROM field_feedback WHERE test_id = ? AND room_code = ? AND participant_id = ? ORDER BY rowid
  `);
  const reportCount = db.prepare(`
    SELECT COUNT(*) AS total FROM field_feedback WHERE test_id = ? AND room_code = ? AND participant_id = ? AND reason <> ''
  `);
  const byTest = db.prepare(`
    SELECT ${columns} FROM field_feedback WHERE test_id = ? AND payload IS NOT NULL ORDER BY changed_at, rowid
  `);
  const writeRow = db.prepare(`
    INSERT OR REPLACE INTO field_feedback
      (test_id, room_code, participant_id, reason, context_kind, context_id, payload, revision, retry_revision, changed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const testIds = db.prepare("SELECT DISTINCT test_id AS testId FROM field_feedback");
  const byParticipant = db.prepare(`SELECT ${columns} FROM field_feedback WHERE test_id = ? AND participant_id = ?`);
  const moveRow = db.prepare("UPDATE field_feedback SET participant_id = ? WHERE rowid = ?");
  const mergeRow = db.prepare(`
    UPDATE field_feedback SET participant_id = ?, revision = ?, retry_revision = NULL WHERE rowid = ?
  `);
  const deleteRow = db.prepare("DELETE FROM field_feedback WHERE rowid = ?");
  const deleteExpired = db.prepare("DELETE FROM field_feedback WHERE changed_at <= ?");

  function writeTransaction<T>(action: () => T): T {
    const nested = db.isTransaction;
    db.exec(nested ? "SAVEPOINT field_feedback_write" : "BEGIN IMMEDIATE");
    try {
      const result = action();
      db.exec(nested ? "RELEASE field_feedback_write" : "COMMIT");
      return result;
    } catch (error) {
      db.exec(nested ? "ROLLBACK TO field_feedback_write; RELEASE field_feedback_write" : "ROLLBACK");
      throw error;
    }
  }

  function mine({ testId, roomCode, participantId }: Scope, surveyEligible: boolean): FieldFeedbackMine {
    const feedback: FieldFeedbackMine = { reports: [], survey: { revision: 0 }, surveyEligible };
    const rows = bySeat.all(testId, roomCode, participantId) as FeedbackRow[];
    for (const row of rows) {
      if (row.reason === "") {
        const response = row.payload === null ? undefined : readSurvey(row.payload);
        feedback.survey = response ? { revision: row.revision, response } : { revision: row.revision };
      } else {
        const report = readReport(row);
        if (report) feedback.reports.push({ ...report, revision: row.revision, withdrawn: row.payload === null });
      }
    }
    return feedback;
  }

  function write(
    scope: Scope, key: FeedbackKey, payload: string | null, revision: number, now: number,
  ): "ok" | "stale" | "limit" {
    if (!Number.isSafeInteger(revision) || revision < 0) return "stale";
    const { testId, roomCode, participantId } = scope;
    return writeTransaction(() => {
      const current = byKey.get(testId, roomCode, participantId, ...key) as FeedbackRow | undefined;
      if (current?.payload === payload && (revision === current.revision || revision === current.retryRevision)) return "ok";
      if (revision !== (current?.revision ?? 0)) return "stale";
      if (!current && key[0] !== "") {
        const { total } = reportCount.get(testId, roomCode, participantId) as { total: number };
        if (total >= maxReportKeys) return "limit";
      }
      // Replacing the row also orders separate actions received in the same millisecond.
      writeRow.run(testId, roomCode, participantId, ...key, payload, revision + 1, revision, now);
      return "ok";
    });
  }

  function setReport(scope: Scope, input: FieldFeedbackReportInput, revision: number, withdraw: boolean, now: number) {
    const report = normalizeFieldReport(input);
    if (!report) return "stale";
    const { reason, context, note } = report;
    return write(scope, [reason, context?.kind ?? "", context?.id ?? ""], withdraw ? null : note ?? "", revision, now);
  }

  function setSurvey(scope: Scope, input: FieldFeedbackSurveyInput | undefined, revision: number, now: number) {
    const response = input === undefined ? undefined : normalizeFieldSurvey(input);
    if (input !== undefined && !response) return "stale";
    // The survey key never participates in the report limit.
    const result = write(scope, surveyKey, response ? JSON.stringify(response) : null, revision, now);
    return result === "ok" ? "ok" : "stale";
  }

  function summary({ testId, packVersion, iteration, snapshotHash }: SummaryScope, eligible: ReadonlySet<string>): FieldFeedbackSummary {
    const reports: FieldFeedbackSummary["reports"] = [];
    const surveys: FieldFeedbackSummary["surveys"] = [];
    const missing = { enjoyment: 0, discovered: 0, learned: 0, exploreFurther: 0, joinAgain: 0 };
    const respondents = new Set<string>();
    for (const row of byTest.all(testId) as FeedbackRow[]) {
      if (row.reason !== "") {
        const report = readReport(row);
        if (report) reports.push({ ...report, roomCode: row.roomCode });
        continue;
      }
      if (row.payload === null) continue;
      const survey = readSurvey(row.payload);
      if (!survey) continue;
      surveys.push(survey);
      if (eligible.has(row.participantId)) respondents.add(row.participantId);
      for (const field of surveyQuestions) {
        if (survey[field] === undefined) missing[field]++;
      }
    }

    return {
      testId, packVersion, iteration, snapshotHash, eligibleParticipants: eligible.size, distinctRespondents: respondents.size,
      answeredSurveys: surveys.length, responseRate: eligible.size ? respondents.size / eligible.size : null,
      missing, reports, surveys,
    };
  }

  function reconcileParticipants(ids: (testId: string) => { from: string; to: string }) {
    writeTransaction(() => {
      for (const { testId } of testIds.all() as { testId: string }[]) {
        const { from, to } = ids(testId);
        if (from === to) continue;
        for (const row of byParticipant.all(testId, from) as FeedbackRow[]) {
          const collision = byKey.get(testId, row.roomCode, to, row.reason, row.contextKind, row.contextId) as
            FeedbackRow | undefined;
          if (!collision) {
            moveRow.run(to, row.rowId);
            continue;
          }
          const guestIsNewer = row.changedAt > collision.changedAt ||
            (row.changedAt === collision.changedAt && row.rowId > collision.rowId);
          const winner = guestIsNewer ? row : collision;
          const loser = guestIsNewer ? collision : row;
          deleteRow.run(loser.rowId);
          mergeRow.run(to, Math.max(row.revision, collision.revision) + 1, winner.rowId);
        }
      }
    });
  }

  function prune(now: number) {
    deleteExpired.run(now - retentionMs);
  }

  return { mine, setReport, setSurvey, summary, reconcileParticipants, prune };
}
