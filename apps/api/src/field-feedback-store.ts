import { plainFieldNote } from "./field-note-text.js";
import type { DatabaseSync } from "node:sqlite";
import type {
  FieldAnalyticsSample, FieldFeedbackMine, FieldFeedbackReason, FieldFeedbackReportInput, FieldFeedbackSummary,
  FieldFeedbackSurveyInput, FieldReportAnalytics, FieldSurveyAnalytics,
} from "@kelana-ria/contracts";

const reportReasons = new Set<FieldFeedbackReason>([
  "inaccessible", "gps", "confusing-clue", "challenge-difficulty", "safety", "other",
]);
const surveyBooleans = ["discovered", "learned", "exploreFurther", "joinAgain"] as const;
const surveyQuestions = ["enjoyment", ...surveyBooleans] as const;
const maxReportKeys = 12;
export const fieldFeedbackRetentionMs = 30 * 24 * 60 * 60_000;

function hasFields(input: unknown, allowed: readonly string[]): input is Record<string, unknown> {
  if (input === null || typeof input !== "object") return false;
  const prototype = Object.getPrototypeOf(input);
  return (prototype === Object.prototype || prototype === null) &&
    Object.keys(input).every(field => allowed.includes(field));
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
  const cleaned = note && plainFieldNote(note);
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
  const cleaned = note && plainFieldNote(note);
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
    CREATE TABLE IF NOT EXISTS field_feedback_participants (
      test_id TEXT NOT NULL,
      room_code TEXT NOT NULL,
      seat_id TEXT NOT NULL,
      participant_id TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      survey_at INTEGER,
      PRIMARY KEY (test_id, room_code, seat_id)
    );
    CREATE INDEX IF NOT EXISTS field_feedback_participants_by_identity
      ON field_feedback_participants (test_id, participant_id, room_code);
    CREATE TABLE IF NOT EXISTS field_feedback_aliases (
      test_id TEXT NOT NULL,
      former_id TEXT NOT NULL,
      participant_id TEXT NOT NULL,
      changed_at INTEGER NOT NULL,
      PRIMARY KEY (test_id, former_id)
    );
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
  const testIds = db.prepare(`SELECT test_id AS testId FROM field_feedback
    UNION SELECT test_id FROM field_feedback_participants`);
  const byParticipant = db.prepare(`SELECT ${columns} FROM field_feedback WHERE test_id = ? AND participant_id = ?`);
  const moveRow = db.prepare("UPDATE field_feedback SET participant_id = ? WHERE rowid = ?");
  const mergeRow = db.prepare(`
    UPDATE field_feedback SET participant_id = ?, revision = ?, retry_revision = NULL WHERE rowid = ?
  `);
  const deleteRow = db.prepare("DELETE FROM field_feedback WHERE rowid = ?");
  const deleteExpired = db.prepare("DELETE FROM field_feedback WHERE changed_at <= ?");
  const recordParticipant = db.prepare(`
    INSERT INTO field_feedback_participants (test_id, room_code, seat_id, participant_id, started_at, survey_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (test_id, room_code, seat_id) DO UPDATE
      SET survey_at = COALESCE(field_feedback_participants.survey_at, excluded.survey_at)
  `);
  const surveyAccess = db.prepare(`SELECT MIN(survey_at) AS surveyAt FROM field_feedback_participants
    WHERE test_id = ? AND room_code = ? AND participant_id = ? AND survey_at IS NOT NULL`);
  const eligible = db.prepare("SELECT DISTINCT participant_id AS participantId FROM field_feedback_participants WHERE test_id = ?");
  const startedRooms = db.prepare("SELECT DISTINCT room_code AS roomCode FROM field_feedback_participants WHERE test_id = ?");
  const migrateParticipant = db.prepare("UPDATE field_feedback_participants SET participant_id = ? WHERE test_id = ? AND participant_id = ?");
  const priorAlias = db.prepare("SELECT participant_id AS participantId FROM field_feedback_aliases WHERE test_id = ? AND former_id = ?");
  const rememberAlias = db.prepare("INSERT OR IGNORE INTO field_feedback_aliases VALUES (?, ?, ?, ?)");
  const deleteExpiredParticipants = db.prepare(`
    DELETE FROM field_feedback_participants AS seat
    WHERE COALESCE(seat.survey_at, seat.started_at) <= ?
    AND NOT EXISTS (
      SELECT 1 FROM field_feedback AS feedback WHERE feedback.test_id = seat.test_id
    )
  `);
  const expiringAliases = db.prepare(`
    SELECT DISTINCT alias.test_id AS testId FROM field_feedback_aliases AS alias WHERE alias.changed_at <= ?
      AND NOT EXISTS (SELECT 1 FROM field_feedback_participants AS seat WHERE seat.test_id = alias.test_id)
      AND NOT EXISTS (SELECT 1 FROM field_feedback AS feedback WHERE feedback.test_id = alias.test_id)
  `);
  const deleteExpiredAliases = db.prepare("DELETE FROM field_feedback_aliases WHERE test_id = ? AND changed_at <= ?");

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

  function experienceAnalytics(testId: string, released: boolean, minimum: number): {
    surveys: FieldSurveyAnalytics; reports: FieldReportAnalytics;
  } {
    if (!released) return { surveys: { state: "in-progress" }, reports: { state: "in-progress" } };
    const eligibleIds = eligibleParticipants(testId);
    const respondents = new Set<string>();
    const surveyRows: { participantId: string; answers: FieldFeedbackSurveyInput }[] = [];
    const tags = new Map<FieldFeedbackReason, { people: Set<string>; count: number }>();
    for (const row of byTest.iterate(testId) as unknown as Iterable<FeedbackRow>) {
      if (row.reason) {
        const report = readReport(row);
        if (!report) continue;
        const tag = tags.get(report.reason) ?? { people: new Set<string>(), count: 0 };
        tag.people.add(row.participantId);
        tag.count++;
        tags.set(report.reason, tag);
      } else if (row.payload !== null && eligibleIds.has(row.participantId)) {
        const answers = readSurvey(row.payload);
        if (!answers) continue;
        respondents.add(row.participantId);
        surveyRows.push({ participantId: row.participantId, answers });
      }
    }
    const publishedTags = [...tags].filter(([, tag]) => tag.people.size >= minimum);
    const reports: FieldReportAnalytics = !tags.size ? { state: "no-data" }
      : !publishedTags.length ? { state: "insufficient-cohort" }
        : {
            state: "available", publishedReports: publishedTags.reduce((total, [, tag]) => total + tag.count, 0),
            byReason: Object.fromEntries(publishedTags.map(([reason, tag]) => [reason, tag.count])),
          };
    if (eligibleIds.size < minimum) return { surveys: { state: "insufficient-cohort" }, reports };

    function sample<K extends typeof surveyQuestions[number], T>(
      question: K, project: (answers: NonNullable<FieldFeedbackSurveyInput[K]>[], skipped: number) => T,
    ): FieldAnalyticsSample<T> {
      const people = new Set<string>();
      const answers: NonNullable<FieldFeedbackSurveyInput[K]>[] = [];
      for (const row of surveyRows) {
        const answer = row.answers[question];
        if (answer === undefined) continue;
        people.add(row.participantId);
        answers.push(answer);
      }
      if (!answers.length) return { state: "no-data" };
      if (people.size < minimum) return { state: "insufficient-cohort" };
      return { state: "available", values: project(answers, surveyRows.length - answers.length) };
    }
    const booleanSample = (question: typeof surveyBooleans[number]) => sample(question, (answers, skipped) => {
      const yes = answers.filter(Boolean).length;
      return { yes, no: answers.length - yes, skipped };
    });
    return {
      reports,
      surveys: {
        state: "available", eligibleParticipants: eligibleIds.size, distinctRespondents: respondents.size,
        submittedSurveys: surveyRows.length, responseRate: respondents.size / eligibleIds.size,
        enjoyment: sample("enjoyment", (answers, skipped) => ({
          mean: answers.reduce<number>((sum, value) => sum + value, 0) / answers.length, answered: answers.length, skipped,
        })),
        exploration: {
          discovered: booleanSample("discovered"), learned: booleanSample("learned"),
          exploreFurther: booleanSample("exploreFurther"), joinAgain: booleanSample("joinAgain"),
        },
      },
    };
  }

  function reconcileParticipants(
    ids: (testId: string) => { from: string; to: string }, knownTests: ReadonlySet<string> = new Set(), now = Date.now(),
  ) {
    writeTransaction(() => {
      const tests = new Set([...knownTests, ...testIds.all().map(row => row.testId as string)]);
      for (const testId of tests) {
        const { from, to } = ids(testId);
        if (from === to) continue;
        const previous = priorAlias.get(testId, from)?.participantId;
        if (previous && previous !== to) continue;
        const result = migrateParticipant.run(to, testId, from);
        const rows = byParticipant.all(testId, from) as FeedbackRow[];
        if (knownTests.has(testId) || Number(result.changes) > 0 || rows.length) rememberAlias.run(testId, from, to, now);
        for (const row of rows) {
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

  function recordParticipants(
    testId: string, roomCode: string, startedAt: number,
    seats: { seatId: string; participantId: string; surveyAt: number | null }[], now: number,
  ) {
    writeTransaction(() => {
      for (const { seatId, participantId, surveyAt } of seats) {
        if (surveyAt !== null && surveyAt <= now - fieldFeedbackRetentionMs) continue;
        recordParticipant.run(testId, roomCode, seatId, canonicalParticipant(testId, participantId), startedAt, surveyAt);
      }
    });
  }

  function prune(now: number, hasLobby?: (testId: string) => boolean) {
    const cutoff = now - fieldFeedbackRetentionMs;
    deleteExpired.run(cutoff);
    deleteExpiredParticipants.run(cutoff);
    for (const { testId } of expiringAliases.all(cutoff) as { testId: string }[]) {
      if (!hasLobby?.(testId)) deleteExpiredAliases.run(testId, cutoff);
    }
  }

  function eligibleParticipants(testId: string) {
    return new Set(eligible.all(testId).map(row => row.participantId as string));
  }

  function canonicalParticipant(testId: string, participantId: string): string {
    return (priorAlias.get(testId, participantId)?.participantId as string | undefined) ?? participantId;
  }

  return {
    mine, setReport, setSurvey, summary, experienceAnalytics, reconcileParticipants, recordParticipants, prune,
    surveyAt: ({ testId, roomCode, participantId }: Scope) =>
      surveyAccess.get(testId, roomCode, participantId)?.surveyAt as number | null,
    eligibleParticipants,
    startedRoomCodes: (testId: string) => startedRooms.all(testId).map(row => row.roomCode as string),
    canonicalParticipant,
    transferred: ({ testId, participantId }: Scope) => Boolean(priorAlias.get(testId, participantId)),
  };
}
