import type { DatabaseSync } from "node:sqlite";
import type {
  KelanaApplyHistorySummary,
  KelanaChangeSet,
  KelanaChatThread,
  KelanaCreationSession,
  KelanaCreationSessionSummary,
  KelanaExperienceReview,
  KelanaGenerationJob,
} from "@kelana-ria/contracts";

export type StoredApplySnapshotEntry =
  | {
      kind: "meta";
      before: { title: string; summary?: string; cityLabel: string; difficulty: string };
      after: { title: string; summary?: string; cityLabel: string; difficulty: string };
    }
  | {
      kind: "boundary";
      before: { boundaryPolygon: unknown; startPoint: unknown };
      after: { boundaryPolygon: unknown; startPoint: unknown };
    }
  | {
      kind: "claim_v2_landmark_added";
      landmarkId: string;
      after: unknown;
    }
  | {
      kind: "claim_v2_landmark_updated";
      landmarkId: string;
      before: unknown;
      after: unknown;
    }
  | {
      kind: "claim_v1_zone_added";
      zoneId: string;
      after: unknown;
    }
  | {
      kind: "claim_v1_landmark_added";
      landmarkId: string;
      after: unknown;
    }
  | {
      kind: "claim_v1_poi_added";
      poiId: string;
      after: unknown;
    }
  | {
      kind: "claim_v1_challenge_added";
      targetKey: string;
      challengeId: string;
      after: unknown;
    }
  | {
      kind: "claim_v1_challenge_updated";
      targetKey: string;
      challengeId: string;
      before: unknown;
      after: unknown;
    }
  | {
      kind: "seek_poi_added";
      poiId: string;
      after: unknown;
    }
  | {
      kind: "seek_station_added";
      stationId: string;
      after: unknown;
    }
  | {
      kind: "seek_question_added";
      family: string;
      itemId: string;
      after: unknown;
    }
  | {
      kind: "seek_question_updated";
      family: string;
      itemId: string;
      before: unknown;
      after: unknown;
    };

export type StoredApplyHistoryRecord = {
  applyId: string;
  ownerHash: string;
  packId: string;
  version: number;
  changesetId: string;
  idempotencyKey?: string;
  summary: string;
  scope: KelanaChangeSet["scope"];
  baseRevision: number;
  appliedRevision: number;
  createdNewDraft: boolean;
  appliedOpIds: string[];
  excludedOpIds: string[];
  entries: StoredApplySnapshotEntry[];
  createdAt: string;
  undoneAt?: string;
};

export type StoredSessionRow = {
  ownerHash: string;
  session: KelanaCreationSession;
};

export function createKelanaAiStore(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS kelana_ai_sessions (
      session_id TEXT PRIMARY KEY,
      owner_hash TEXT NOT NULL,
      community_slug TEXT,
      pack_id TEXT,
      version INTEGER,
      status TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS kelana_ai_sessions_owner ON kelana_ai_sessions (owner_hash, updated_at DESC);
    CREATE INDEX IF NOT EXISTS kelana_ai_sessions_pack ON kelana_ai_sessions (pack_id, version);

    CREATE TABLE IF NOT EXISTS kelana_ai_jobs (
      job_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      owner_hash TEXT NOT NULL,
      status TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS kelana_ai_jobs_session ON kelana_ai_jobs (session_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS kelana_ai_changesets (
      changeset_id TEXT PRIMARY KEY,
      owner_hash TEXT NOT NULL,
      session_id TEXT,
      pack_id TEXT,
      version INTEGER,
      status TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS kelana_ai_changesets_pack ON kelana_ai_changesets (pack_id, version, created_at DESC);

    CREATE TABLE IF NOT EXISTS kelana_ai_apply_history (
      apply_id TEXT PRIMARY KEY,
      owner_hash TEXT NOT NULL,
      pack_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      changeset_id TEXT NOT NULL,
      idempotency_key TEXT,
      base_revision INTEGER NOT NULL,
      applied_revision INTEGER NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      undone_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS kelana_ai_apply_idemp
      ON kelana_ai_apply_history (owner_hash, pack_id, version, idempotency_key)
      WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS kelana_ai_apply_pack
      ON kelana_ai_apply_history (pack_id, version, created_at DESC);

    CREATE TABLE IF NOT EXISTS kelana_ai_reviews (
      review_id TEXT PRIMARY KEY,
      owner_hash TEXT NOT NULL,
      pack_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      draft_revision INTEGER NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS kelana_ai_reviews_pack
      ON kelana_ai_reviews (pack_id, version, updated_at DESC);

    CREATE TABLE IF NOT EXISTS kelana_ai_chat_threads (
      thread_id TEXT PRIMARY KEY,
      owner_hash TEXT NOT NULL,
      pack_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      scope TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS kelana_ai_chat_threads_pack
      ON kelana_ai_chat_threads (pack_id, version, updated_at DESC);
  `);

  const upsertSessionStmt = db.prepare(`
    INSERT INTO kelana_ai_sessions (session_id, owner_hash, community_slug, pack_id, version, status, payload, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      community_slug = excluded.community_slug,
      pack_id = excluded.pack_id,
      version = excluded.version,
      status = excluded.status,
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `);
  const getSessionStmt = db.prepare("SELECT owner_hash, payload FROM kelana_ai_sessions WHERE session_id = ?");
  const listSessionsStmt = db.prepare(
    "SELECT payload FROM kelana_ai_sessions WHERE owner_hash = ? ORDER BY updated_at DESC LIMIT 30",
  );
  const findSessionByPackStmt = db.prepare(
    "SELECT owner_hash, payload FROM kelana_ai_sessions WHERE pack_id = ? AND version = ? ORDER BY updated_at DESC LIMIT 1",
  );
  const deleteSessionStmt = db.prepare("DELETE FROM kelana_ai_sessions WHERE session_id = ? AND owner_hash = ?");
  const deleteSessionJobsStmt = db.prepare("DELETE FROM kelana_ai_jobs WHERE session_id = ? AND owner_hash = ?");
  const deleteSessionChangesetsStmt = db.prepare(
    "DELETE FROM kelana_ai_changesets WHERE session_id = ? AND owner_hash = ? AND pack_id IS NULL",
  );

  const upsertJobStmt = db.prepare(`
    INSERT INTO kelana_ai_jobs (job_id, session_id, owner_hash, status, payload, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(job_id) DO UPDATE SET
      status = excluded.status,
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `);
  const getJobStmt = db.prepare("SELECT owner_hash, payload FROM kelana_ai_jobs WHERE job_id = ?");
  const listSessionJobsStmt = db.prepare(
    "SELECT payload FROM kelana_ai_jobs WHERE session_id = ? AND owner_hash = ? ORDER BY updated_at DESC LIMIT 10",
  );

  const upsertChangesetStmt = db.prepare(`
    INSERT INTO kelana_ai_changesets (changeset_id, owner_hash, session_id, pack_id, version, status, payload, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(changeset_id) DO UPDATE SET
      pack_id = excluded.pack_id,
      version = excluded.version,
      status = excluded.status,
      payload = excluded.payload
  `);
  const getChangesetStmt = db.prepare("SELECT owner_hash, payload FROM kelana_ai_changesets WHERE changeset_id = ?");
  const listPackChangesetsStmt = db.prepare(
    "SELECT payload FROM kelana_ai_changesets WHERE pack_id = ? AND version = ? ORDER BY created_at DESC LIMIT 15",
  );

  const insertApplyStmt = db.prepare(`
    INSERT INTO kelana_ai_apply_history
      (apply_id, owner_hash, pack_id, version, changeset_id, idempotency_key, base_revision, applied_revision, payload, created_at, undone_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const getApplyStmt = db.prepare("SELECT owner_hash, payload, undone_at FROM kelana_ai_apply_history WHERE apply_id = ?");
  const findApplyByIdempStmt = db.prepare(`
    SELECT payload FROM kelana_ai_apply_history
    WHERE owner_hash = ? AND pack_id = ? AND version = ? AND idempotency_key = ?
    LIMIT 1
  `);
  const findApplyByJobIdempStmt = db.prepare(`
    SELECT payload FROM kelana_ai_apply_history
    WHERE owner_hash = ? AND changeset_id = ? AND idempotency_key = ?
    LIMIT 1
  `);
  const listApplyByPackStmt = db.prepare(
    "SELECT payload, undone_at FROM kelana_ai_apply_history WHERE pack_id = ? AND version = ? ORDER BY applied_revision DESC, created_at DESC LIMIT 20",
  );
  const markApplyUndoneStmt = db.prepare("UPDATE kelana_ai_apply_history SET undone_at = ?, payload = ? WHERE apply_id = ?");

  const upsertReviewStmt = db.prepare(`
    INSERT INTO kelana_ai_reviews (review_id, owner_hash, pack_id, version, draft_revision, payload, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(review_id) DO UPDATE SET
      draft_revision = excluded.draft_revision,
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `);
  const getReviewStmt = db.prepare("SELECT owner_hash, payload FROM kelana_ai_reviews WHERE review_id = ?");
  const latestReviewByPackStmt = db.prepare(
    "SELECT owner_hash, payload FROM kelana_ai_reviews WHERE pack_id = ? AND version = ? ORDER BY updated_at DESC LIMIT 1",
  );

  const upsertChatThreadStmt = db.prepare(`
    INSERT INTO kelana_ai_chat_threads (thread_id, owner_hash, pack_id, version, scope, payload, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(thread_id) DO UPDATE SET
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `);
  const getChatThreadStmt = db.prepare("SELECT owner_hash, payload FROM kelana_ai_chat_threads WHERE thread_id = ?");
  const listChatThreadsByPackStmt = db.prepare(
    "SELECT owner_hash, payload FROM kelana_ai_chat_threads WHERE pack_id = ? AND version = ? ORDER BY updated_at DESC LIMIT 40",
  );
  const deleteChatThreadStmt = db.prepare("DELETE FROM kelana_ai_chat_threads WHERE thread_id = ? AND owner_hash = ?");
  const deleteChatThreadsForPackStmt = db.prepare("DELETE FROM kelana_ai_chat_threads WHERE pack_id = ? AND version = ?");

  const unlinkSessionsForPackStmt = db.prepare(
    "UPDATE kelana_ai_sessions SET pack_id = NULL, version = NULL WHERE pack_id = ? AND version = ?",
  );
  const deleteReviewsForPackStmt = db.prepare("DELETE FROM kelana_ai_reviews WHERE pack_id = ? AND version = ?");
  const deleteApplyForPackStmt = db.prepare("DELETE FROM kelana_ai_apply_history WHERE pack_id = ? AND version = ?");
  const deleteChangesetsForPackStmt = db.prepare("DELETE FROM kelana_ai_changesets WHERE pack_id = ? AND version = ?");

  function saveSession(ownerHash: string, session: KelanaCreationSession): void {
    upsertSessionStmt.run(
      session.sessionId,
      ownerHash,
      session.communitySlug ?? null,
      session.linkedPackId ?? null,
      session.linkedVersion ?? null,
      session.stage,
      JSON.stringify(session),
      session.createdAt,
      session.updatedAt,
    );
  }

  function getSession(sessionId: string): StoredSessionRow | undefined {
    const row = getSessionStmt.get(sessionId) as { owner_hash: string; payload: string } | undefined;
    if (!row) return undefined;
    return { ownerHash: row.owner_hash, session: JSON.parse(row.payload) as KelanaCreationSession };
  }

  function findSessionForPack(packId: string, version: number): StoredSessionRow | undefined {
    const row = findSessionByPackStmt.get(packId, version) as { owner_hash: string; payload: string } | undefined;
    if (!row) return undefined;
    return { ownerHash: row.owner_hash, session: JSON.parse(row.payload) as KelanaCreationSession };
  }

  function listSessionSummaries(ownerHash: string): KelanaCreationSessionSummary[] {
    const rows = listSessionsStmt.all(ownerHash) as { payload: string }[];
    return rows.map((row) => {
      const s = JSON.parse(row.payload) as KelanaCreationSession;
      const latestJob = s.activeJobId ? getJob(s.activeJobId)?.job : undefined;
      return {
        sessionId: s.sessionId,
        title: s.plan?.title || s.brief.themeDirection.value || s.brief.intent.value.slice(0, 64) || "Sesi Kelana AI",
        areaLabel: s.brief.areaLabel.value || "Area belum dipilih",
        format: s.plan?.format ?? s.brief.format.value,
        stage: s.stage,
        briefRevision: s.brief.briefRevision,
        planVersion: s.plan?.planVersion ?? 0,
        ...(s.plan ? { planStatus: s.plan.status } : {}),
        ...(s.activeJobId ? { activeJobId: s.activeJobId } : {}),
        ...(latestJob ? { activeJobStatus: latestJob.status } : {}),
        ...(s.linkedPackId ? { linkedPackId: s.linkedPackId, linkedVersion: s.linkedVersion } : {}),
        ...(s.communitySlug ? { communitySlug: s.communitySlug } : {}),
        guideCount: s.docs.length,
        updatedAt: s.updatedAt,
        createdAt: s.createdAt,
      };
    });
  }

  function deleteSession(sessionId: string, ownerHash: string): boolean {
    const result = deleteSessionStmt.run(sessionId, ownerHash);
    if (Number(result.changes ?? 0) === 0) return false;
    deleteSessionJobsStmt.run(sessionId, ownerHash);
    deleteSessionChangesetsStmt.run(sessionId, ownerHash);
    return true;
  }

  function saveJob(ownerHash: string, job: KelanaGenerationJob): void {
    upsertJobStmt.run(
      job.jobId,
      job.sessionId,
      ownerHash,
      job.status,
      JSON.stringify(job),
      job.createdAt,
      job.updatedAt,
    );
  }

  function getJob(jobId: string): { ownerHash: string; job: KelanaGenerationJob } | undefined {
    const row = getJobStmt.get(jobId) as { owner_hash: string; payload: string } | undefined;
    if (!row) return undefined;
    return { ownerHash: row.owner_hash, job: JSON.parse(row.payload) as KelanaGenerationJob };
  }

  function listSessionJobs(sessionId: string, ownerHash: string): KelanaGenerationJob[] {
    const rows = listSessionJobsStmt.all(sessionId, ownerHash) as { payload: string }[];
    return rows.map((row) => JSON.parse(row.payload) as KelanaGenerationJob);
  }

  function saveChangeset(ownerHash: string, changeset: KelanaChangeSet): void {
    const status = changeset.undoneAt ? "undone" : changeset.appliedAt ? "applied" : "staged";
    upsertChangesetStmt.run(
      changeset.changesetId,
      ownerHash,
      changeset.sessionId ?? null,
      changeset.packId ?? null,
      changeset.version ?? null,
      status,
      JSON.stringify(changeset),
      changeset.createdAt,
    );
  }

  function getChangeset(changesetId: string): { ownerHash: string; changeset: KelanaChangeSet } | undefined {
    const row = getChangesetStmt.get(changesetId) as { owner_hash: string; payload: string } | undefined;
    if (!row) return undefined;
    return { ownerHash: row.owner_hash, changeset: JSON.parse(row.payload) as KelanaChangeSet };
  }

  function listPackChangesets(packId: string, version: number): KelanaChangeSet[] {
    const rows = listPackChangesetsStmt.all(packId, version) as { payload: string }[];
    return rows.map((row) => JSON.parse(row.payload) as KelanaChangeSet);
  }

  function recordApply(entry: StoredApplyHistoryRecord): void {
    insertApplyStmt.run(
      entry.applyId,
      entry.ownerHash,
      entry.packId,
      entry.version,
      entry.changesetId,
      entry.idempotencyKey ?? null,
      entry.baseRevision,
      entry.appliedRevision,
      JSON.stringify(entry),
      entry.createdAt,
      entry.undoneAt ?? null,
    );
  }

  function getApply(applyId: string): StoredApplyHistoryRecord | undefined {
    const row = getApplyStmt.get(applyId) as { payload: string; undone_at: string | null } | undefined;
    if (!row) return undefined;
    const parsed = JSON.parse(row.payload) as StoredApplyHistoryRecord;
    return row.undone_at ? { ...parsed, undoneAt: row.undone_at } : parsed;
  }

  function findApplyByIdempotency(
    ownerHash: string,
    packId: string,
    version: number,
    idempotencyKey: string,
  ): StoredApplyHistoryRecord | undefined {
    const row = findApplyByIdempStmt.get(ownerHash, packId, version, idempotencyKey) as { payload: string } | undefined;
    return row ? (JSON.parse(row.payload) as StoredApplyHistoryRecord) : undefined;
  }

  function findApplyByChangesetIdempotency(
    ownerHash: string,
    changesetId: string,
    idempotencyKey: string,
  ): StoredApplyHistoryRecord | undefined {
    const row = findApplyByJobIdempStmt.get(ownerHash, changesetId, idempotencyKey) as { payload: string } | undefined;
    return row ? (JSON.parse(row.payload) as StoredApplyHistoryRecord) : undefined;
  }

  function listApplySummaries(packId: string, version: number): KelanaApplyHistorySummary[] {
    const rows = listApplyByPackStmt.all(packId, version) as { payload: string; undone_at: string | null }[];
    return rows.map((row) => {
      const parsed = JSON.parse(row.payload) as StoredApplyHistoryRecord;
      return {
        applyId: parsed.applyId,
        changesetId: parsed.changesetId,
        summary: parsed.summary,
        scope: parsed.scope,
        baseRevision: parsed.baseRevision,
        appliedRevision: parsed.appliedRevision,
        appliedCount: parsed.appliedOpIds.length,
        createdAt: parsed.createdAt,
        ...(row.undone_at || parsed.undoneAt ? { undoneAt: row.undone_at ?? parsed.undoneAt } : {}),
      };
    });
  }

  function markApplyUndone(applyId: string, undoneAt: string, updated: StoredApplyHistoryRecord): void {
    markApplyUndoneStmt.run(undoneAt, JSON.stringify({ ...updated, undoneAt }), applyId);
  }

  function saveReview(ownerHash: string, review: KelanaExperienceReview): void {
    upsertReviewStmt.run(
      review.reviewId,
      ownerHash,
      review.packId,
      review.version,
      review.draftRevision,
      JSON.stringify(review),
      review.generatedAt,
    );
  }

  function getReview(reviewId: string): { ownerHash: string; review: KelanaExperienceReview } | undefined {
    const row = getReviewStmt.get(reviewId) as { owner_hash: string; payload: string } | undefined;
    if (!row) return undefined;
    return { ownerHash: row.owner_hash, review: JSON.parse(row.payload) as KelanaExperienceReview };
  }

  function getLatestReview(packId: string, version: number): { ownerHash: string; review: KelanaExperienceReview } | undefined {
    const row = latestReviewByPackStmt.get(packId, version) as { owner_hash: string; payload: string } | undefined;
    if (!row) return undefined;
    return { ownerHash: row.owner_hash, review: JSON.parse(row.payload) as KelanaExperienceReview };
  }

  function saveChatThread(ownerHash: string, thread: KelanaChatThread): void {
    // Store messages without duplicating full hydrated changesets (changesets live in kelana_ai_changesets).
    const compact: KelanaChatThread = {
      ...thread,
      messages: thread.messages.map((m) => (m.changeset ? { ...m, changeset: undefined } : m)),
    };
    upsertChatThreadStmt.run(
      thread.threadId,
      ownerHash,
      thread.packId,
      thread.version,
      thread.scope,
      JSON.stringify(compact),
      thread.createdAt,
      thread.updatedAt,
    );
  }

  function getChatThread(threadId: string): { ownerHash: string; thread: KelanaChatThread } | undefined {
    const row = getChatThreadStmt.get(threadId) as { owner_hash: string; payload: string } | undefined;
    if (!row) return undefined;
    return { ownerHash: row.owner_hash, thread: JSON.parse(row.payload) as KelanaChatThread };
  }

  function listChatThreads(packId: string, version: number): Array<{ ownerHash: string; thread: KelanaChatThread }> {
    const rows = listChatThreadsByPackStmt.all(packId, version) as Array<{ owner_hash: string; payload: string }>;
    return rows.map((row) => ({ ownerHash: row.owner_hash, thread: JSON.parse(row.payload) as KelanaChatThread }));
  }

  function deleteChatThread(threadId: string, ownerHash: string): boolean {
    const res = deleteChatThreadStmt.run(threadId, ownerHash);
    return Number(res.changes ?? 0) > 0;
  }

  function clearDraftArtifacts(packId: string, version: number): void {
    unlinkSessionsForPackStmt.run(packId, version);
    deleteReviewsForPackStmt.run(packId, version);
    deleteApplyForPackStmt.run(packId, version);
    deleteChangesetsForPackStmt.run(packId, version);
    deleteChatThreadsForPackStmt.run(packId, version);
  }

  return {
    saveSession,
    getSession,
    findSessionForPack,
    listSessionSummaries,
    deleteSession,
    saveJob,
    getJob,
    listSessionJobs,
    saveChangeset,
    getChangeset,
    listPackChangesets,
    recordApply,
    getApply,
    findApplyByIdempotency,
    findApplyByChangesetIdempotency,
    listApplySummaries,
    markApplyUndone,
    saveReview,
    getReview,
    getLatestReview,
    saveChatThread,
    getChatThread,
    listChatThreads,
    deleteChatThread,
    clearDraftArtifacts,
  };
}
