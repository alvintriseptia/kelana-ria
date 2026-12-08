import type {
  ClaimChallengePrimitive,
  GeoCoordinate,
  HideSeekQuestionFamily,
  KelanaAiMode,
  KelanaApplyHistorySummary,
  KelanaAreaPreset,
  KelanaChangeSet,
  KelanaChatRun,
  KelanaChatRunEvent,
  KelanaChatScope,
  KelanaChatThread,
  KelanaChatThreadSummary,
  KelanaCreationSession,
  KelanaCreationSessionSummary,
  KelanaDesignPlan,
  KelanaEditAction,
  KelanaExperienceReview,
  KelanaFormatChoice,
  KelanaGenerationJob,
  KelanaJobEvent,
  KelanaReviewFindingState,
  RulebookFormat,
  StudioKnowledgeDocSummary,
  StudioObservationPattern,
} from "@kelana-ria/contracts";
import type { StudioLibraryRecord, StudioValidationState } from "./studio-types";

const BASE = "/api/rulebooks/studio/kelana";

export const KELANA_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const KELANA_MAX_GUIDE_CHARS = 50_000;
export const KELANA_ACCEPTED_FILE_RE = /\.(pdf|txt|md)$/i;

export class KelanaApiError extends Error {
  status: number;
  code: string;
  extra: Record<string, unknown>;

  constructor(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const ERROR_MESSAGES: Record<string, string> = {
  "auth-required": "Masuk dengan email terlebih dahulu untuk memakai Kelana AI.",
  "owner-only": "Kamu tidak memiliki akses ke sesi atau draf ini.",
  "community-owner-only": "Hanya pemilik komunitas yang dapat membuat draf komunitas baru.",
  "rate-limited": "Terlalu banyak permintaan dalam satu menit. Tunggu sebentar lalu coba lagi.",
  "session-limit": "Batas sesi tersimpan tercapai. Hapus salah satu sesi lama terlebih dahulu.",
  "document-limit": "Maksimal 5 panduan per sesi. Hapus satu panduan untuk menambah baru.",
  "document-too-large": "Panduan melebihi batas 2 MiB atau 50.000 karakter.",
  "unsupported-file-type": "Pilih file PDF, TXT, atau MD yang valid.",
  "pdf-no-extractable-text": "PDF ini tidak memuat teks yang bisa dibaca. Salin-tempel teks panduan secara langsung.",
  "pdf-unreadable": "File PDF tidak dapat dibaca. Coba file lain atau tempel teks panduan.",
  "pdf-parser-busy": "Pemroses PDF sedang sibuk. Coba lagi beberapa detik lagi.",
  "plan-approval-required": "Setujui rencana desain terlebih dahulu sebelum memulai pembuatan gamepack.",
  "plan-stale-from-brief": "Brief berubah sejak rencana dibuat. Perbarui dan setujui ulang rencana.",
  "stale-plan": "Versi rencana sudah berubah. Tinjau versi terbaru sebelum melanjutkan.",
  "stale-revision": "Draf telah berubah sejak usulan dibuat. Muat ulang atau buat ulang usulan.",
  "undo-conflict": "Objek yang disentuh AI sudah disunting manual, sehingga urungkan otomatis dibatalkan agar pekerjaanmu aman.",
  "already-undone": "Batch perubahan ini sudah diurungkan sebelumnya.",
  "retry-limit-reached": "Batas percobaan ulang untuk tahap ini sudah tercapai.",
  "gate-not-dismissible": "Gerbang validasi wajib dan celah bukti tidak dapat diabaikan.",
  "draft-locked": "Versi ini sudah diajukan/terbit dan bersifat hanya-baca.",
  "unknown-target-id": "Satu atau lebih target tidak ditemukan pada draf saat ini.",
  "empty-selection": "Pilih minimal satu usulan valid untuk diterapkan.",
  "changeset-superseded": "Usulan ini sudah digantikan oleh usulan yang lebih baru di percakapan ini.",
  "already-applied": "Perubahan ini sudah diterapkan ke draf.",
  "dependency-required": "Terapkan lokasi/prasyarat yang dibutuhkan terlebih dahulu.",
  "target-deleted": "Objek pada konteks percakapan ini sudah dihapus. Mulai chat baru untuk konteks lain.",
  "thread-limit": "Batas percakapan pada versi draf ini tercapai. Hapus salah satu chat lama.",
  "thread-message-limit": "Percakapan ini sudah penuh. Mulai chat baru agar konteks tetap ringkas.",
  "run-in-progress": "Tunggu atau batalkan proses sebelumnya di percakapan ini.",
};

export function kelanaErrorText(code: string, fallback?: string): string {
  return fallback || ERROR_MESSAGES[code] || "Permintaan Kelana AI belum berhasil diproses. Coba lagi atau lanjutkan secara manual.";
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body) headers["Content-Type"] = "application/json";
  const response = await fetch(`${BASE}${path}`, {
    credentials: "same-origin",
    ...init,
    headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
  });
  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    payload = {};
  }
  if (!response.ok || payload.ok === false) {
    const code = typeof payload.error === "string" ? payload.error : "request-failed";
    const msg = kelanaErrorText(code, typeof payload.message === "string" ? payload.message : undefined);
    throw new KelanaApiError(response.status, code, msg, payload);
  }
  return payload as T;
}

export async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function kelanaModeLabel(mode: KelanaAiMode, fallbackReason?: string): string {
  if (mode === "live") return "AI Langsung";
  if (mode === "recorded-rehearsal") return "Rekaman Uji";
  if (fallbackReason === "private-guide") return "Mode Lokal · Panduan Privat";
  if (fallbackReason === "quota" || fallbackReason === "busy") return "Templat (Batas AI Terpakai)";
  return "Mode Simulasi · Templat";
}

export const kelanaApi = {
  listSessions: () =>
    requestJson<{ ok: true; sessions: KelanaCreationSessionSummary[]; presets: KelanaAreaPreset[]; aiMode: KelanaAiMode }>("/sessions"),

  createSession: (input: {
    prompt: string;
    areaLabel?: string;
    areaPresetId?: string;
    boundaryPolygon?: GeoCoordinate[];
    startHint?: GeoCoordinate;
    format?: KelanaFormatChoice;
    communitySlug?: string;
    guideTitle?: string;
    guideText?: string;
    fileName?: string;
    mimeType?: string;
    fileBase64?: string;
  }) =>
    requestJson<{ ok: true; session: KelanaCreationSession }>("/sessions", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  getSession: (sessionId: string) =>
    requestJson<{ ok: true; session: KelanaCreationSession; activeJob?: KelanaGenerationJob; jobs: KelanaGenerationJob[] }>(
      `/sessions/${encodeURIComponent(sessionId)}`,
    ),

  deleteSession: (sessionId: string) =>
    requestJson<{ ok: true; deleted: true }>(`/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }),

  attachGuide: (sessionId: string, body: { title: string; text?: string; fileName?: string; mimeType?: string; fileBase64?: string }) =>
    requestJson<{ ok: true; doc: StudioKnowledgeDocSummary; docs: StudioKnowledgeDocSummary[]; session: KelanaCreationSession }>(
      `/sessions/${encodeURIComponent(sessionId)}/guides`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  removeGuide: (sessionId: string, docId: string) =>
    requestJson<{ ok: true; docs: StudioKnowledgeDocSummary[]; session: KelanaCreationSession }>(
      `/sessions/${encodeURIComponent(sessionId)}/guides/${encodeURIComponent(docId)}`,
      { method: "DELETE" },
    ),

  updateBrief: (sessionId: string, body: { message?: string; briefPatch?: Record<string, unknown> }) =>
    requestJson<{ ok: true; session: KelanaCreationSession; changedFields: string[]; planMarkedStale: boolean }>(
      `/sessions/${encodeURIComponent(sessionId)}/brief`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  upsertPlan: (sessionId: string, body: { instruction?: string; planPatch?: Record<string, unknown> }) =>
    requestJson<{ ok: true; session: KelanaCreationSession; plan: KelanaDesignPlan }>(
      `/sessions/${encodeURIComponent(sessionId)}/plan`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  approvePlan: (sessionId: string, planVersion: number) =>
    requestJson<{ ok: true; session: KelanaCreationSession; plan: KelanaDesignPlan }>(
      `/sessions/${encodeURIComponent(sessionId)}/plan/approve`,
      { method: "POST", body: JSON.stringify({ planVersion }) },
    ),

  startGeneration: (sessionId: string, body: { extend?: boolean; batchLimit?: number } = {}) =>
    requestJson<{ ok: true; job: KelanaGenerationJob; session: KelanaCreationSession }>(
      `/sessions/${encodeURIComponent(sessionId)}/generate`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  getJob: (jobId: string) =>
    requestJson<{ ok: true; job: KelanaGenerationJob }>(`/jobs/${encodeURIComponent(jobId)}`),

  cancelJob: (jobId: string) =>
    requestJson<{ ok: true; job: KelanaGenerationJob }>(`/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" }),

  retryJob: (jobId: string) =>
    requestJson<{ ok: true; job: KelanaGenerationJob }>(`/jobs/${encodeURIComponent(jobId)}/retry`, { method: "POST" }),

  applyJob: (jobId: string, body: { selectedOpIds: string[]; title?: string; expectedRevision?: number; idempotencyKey: string }) =>
    requestJson<{
      ok: true;
      packId: string;
      version: number;
      revision: number;
      applyId: string;
      appliedOpIds: string[];
      excludedOpIds: string[];
      record: StudioLibraryRecord;
      validation: StudioValidationState;
      replayed: boolean;
    }>(`/jobs/${encodeURIComponent(jobId)}/apply`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getDraftContext: (packId: string, version: number) =>
    requestJson<{ ok: true; session?: KelanaCreationSession; applyHistory: KelanaApplyHistorySummary[] }>(
      `/draft-context?packId=${encodeURIComponent(packId)}&version=${version}`,
    ),

  proposeEdit: (body: {
    packId: string;
    version: number;
    expectedRevision: number;
    scope: "object" | "batch" | "pack";
    targetIds: string[];
    action: KelanaEditAction;
    prompt: string;
    docIds?: string[];
  }) =>
    requestJson<{ ok: true; changeset: KelanaChangeSet }>("/edit/propose", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  applyChangeset: (
    changesetId: string,
    body: {
      expectedRevision: number;
      selectedOpIds: string[];
      selectedAlternatives?: Record<string, string>;
      idempotencyKey: string;
    },
  ) =>
    requestJson<{
      ok: true;
      packId: string;
      version: number;
      revision: number;
      applyId: string;
      appliedOpIds: string[];
      excludedOpIds: string[];
      invalidatedProofIds: string[];
      changeset?: KelanaChangeSet;
      record: StudioLibraryRecord;
      validation: StudioValidationState;
      replayed: boolean;
    }>(`/changesets/${encodeURIComponent(changesetId)}/apply`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  skipChangesetOps: (changesetId: string, body: { opId?: string; opIds?: string[]; restore?: boolean }) =>
    requestJson<{ ok: true; changeset: KelanaChangeSet }>(
      `/changesets/${encodeURIComponent(changesetId)}/skip`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  listChatThreads: (packId: string, version: number) =>
    requestJson<{
      ok: true;
      threads: KelanaChatThreadSummary[];
      activeThread: KelanaChatThread | null;
      pendingTotal: number;
      currentDraftRevision: number;
      aiMode: KelanaAiMode;
    }>(`/chat/threads?packId=${encodeURIComponent(packId)}&version=${version}`),

  getChatThread: (threadId: string) =>
    requestJson<{ ok: true; thread: KelanaChatThread }>(`/chat/threads/${encodeURIComponent(threadId)}`),

  deleteChatThread: (threadId: string) =>
    requestJson<{ ok: true; deleted: true }>(`/chat/threads/${encodeURIComponent(threadId)}`, {
      method: "DELETE",
    }),

  sendChatMessage: (body: {
    packId: string;
    version: number;
    threadId?: string;
    scope?: KelanaChatScope;
    targetIds?: string[];
    fromFindingId?: string;
    message: string;
    action?: KelanaEditAction;
    step?: 1 | 2 | 3 | 4;
    expectedRevision?: number;
    idea?: {
      mode?: boolean;
      pattern?: StudioObservationPattern;
      primitive?: ClaimChallengePrimitive["primitive"];
      targetFamily?: Extract<HideSeekQuestionFamily, "photo" | "matching" | "measuring" | "tentacles">;
      targetKey?: string;
      count?: number;
    };
  }) =>
    requestJson<{ ok: true; thread: KelanaChatThread; run: KelanaChatRun }>("/chat/messages", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getChatRun: (runId: string) =>
    requestJson<{ ok: true; run: KelanaChatRun }>(`/chat/runs/${encodeURIComponent(runId)}`),

  cancelChatRun: (runId: string) =>
    requestJson<{ ok: true; run: KelanaChatRun }>(`/chat/runs/${encodeURIComponent(runId)}/cancel`, {
      method: "POST",
    }),

  undoApply: (body: { applyId: string; expectedRevision: number }) =>
    requestJson<{
      ok: true;
      packId: string;
      version: number;
      revision: number;
      applyId: string;
      restoredCount: number;
      record: StudioLibraryRecord;
    }>("/undo", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getReview: (packId: string, version: number) =>
    requestJson<{ ok: true; review: KelanaExperienceReview | null; currentDraftRevision: number }>(
      `/review?packId=${encodeURIComponent(packId)}&version=${version}`,
    ),

  runReview: (body: { packId: string; version: number; findingIds?: string[] }) =>
    requestJson<{ ok: true; review: KelanaExperienceReview }>("/review", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateFinding: (reviewId: string, findingId: string, state: KelanaReviewFindingState) =>
    requestJson<{ ok: true; review: KelanaExperienceReview }>(`/review/${encodeURIComponent(reviewId)}/finding`, {
      method: "POST",
      body: JSON.stringify({ findingId, state }),
    }),

  updateSurveyCheck: (reviewId: string, targetId: string, checkKey: string, doneInPlan: boolean) =>
    requestJson<{ ok: true; review: KelanaExperienceReview }>(`/review/${encodeURIComponent(reviewId)}/survey`, {
      method: "POST",
      body: JSON.stringify({ targetId, checkKey, doneInPlan }),
    }),
};

export function streamKelanaJob(
  jobId: string,
  afterSeq: number,
  onUpdate: (job: KelanaGenerationJob, event?: KelanaJobEvent) => void,
  onError?: () => void,
): () => void {
  const url = `${BASE}/jobs/${encodeURIComponent(jobId)}/events?afterSeq=${Math.max(0, Math.floor(afterSeq))}`;
  let closed = false;
  let source: EventSource | null = null;
  let pollTimer: number | undefined;

  const stop = () => {
    if (closed) return;
    closed = true;
    source?.close();
    source = null;
    if (pollTimer !== undefined) window.clearInterval(pollTimer);
  };

  const isDone = (status: KelanaGenerationJob["status"]) =>
    status === "completed" || status === "failed" || status === "cancelled" || status === "partial";

  const startFallbackPoll = () => {
    if (closed || pollTimer !== undefined) return;
    pollTimer = window.setInterval(async () => {
      if (closed) return;
      try {
        const res = await kelanaApi.getJob(jobId);
        if (closed) return;
        onUpdate(res.job);
        if (isDone(res.job.status)) stop();
      } catch {
        onError?.();
      }
    }, 500);
  };

  if (typeof EventSource !== "undefined") {
    source = new EventSource(url, { withCredentials: true });
    source.addEventListener("snapshot", (raw) => {
      if (closed) return;
      try {
        const data = JSON.parse((raw as MessageEvent<string>).data) as { job: KelanaGenerationJob };
        onUpdate(data.job);
        if (isDone(data.job.status)) stop();
      } catch {
        // Ignore malformed frame.
      }
    });
    source.addEventListener("job", (raw) => {
      if (closed) return;
      try {
        const data = JSON.parse((raw as MessageEvent<string>).data) as { job: KelanaGenerationJob; event: KelanaJobEvent };
        onUpdate(data.job, data.event);
        if (isDone(data.job.status)) stop();
      } catch {
        // Ignore malformed frame.
      }
    });
    source.onerror = () => {
      if (closed) return;
      source?.close();
      source = null;
      startFallbackPoll();
    };
  } else {
    startFallbackPoll();
  }

  return stop;
}

export function streamKelanaChatRun(
  runId: string,
  afterSeq: number,
  onUpdate: (run: KelanaChatRun, event?: KelanaChatRunEvent) => void,
  onError?: () => void,
): () => void {
  const url = `${BASE}/chat/runs/${encodeURIComponent(runId)}/events?afterSeq=${Math.max(0, Math.floor(afterSeq))}`;
  let closed = false;
  let source: EventSource | null = null;
  let pollTimer: number | undefined;

  const stop = () => {
    if (closed) return;
    closed = true;
    source?.close();
    source = null;
    if (pollTimer !== undefined) window.clearInterval(pollTimer);
  };

  const isDone = (status: KelanaChatRun["status"]) =>
    status === "completed" || status === "failed" || status === "cancelled";

  const startFallbackPoll = () => {
    if (closed || pollTimer !== undefined) return;
    pollTimer = window.setInterval(async () => {
      if (closed) return;
      try {
        const res = await kelanaApi.getChatRun(runId);
        if (closed) return;
        onUpdate(res.run);
        if (isDone(res.run.status)) stop();
      } catch {
        onError?.();
      }
    }, 350);
  };

  if (typeof EventSource !== "undefined") {
    source = new EventSource(url, { withCredentials: true });
    source.addEventListener("snapshot", (raw) => {
      if (closed) return;
      try {
        const data = JSON.parse((raw as MessageEvent<string>).data) as { run: KelanaChatRun };
        onUpdate(data.run);
        if (isDone(data.run.status)) stop();
      } catch {
        // Ignore malformed frame.
      }
    });
    source.addEventListener("run", (raw) => {
      if (closed) return;
      try {
        const data = JSON.parse((raw as MessageEvent<string>).data) as { run: KelanaChatRun; event: KelanaChatRunEvent };
        onUpdate(data.run, data.event);
        if (isDone(data.run.status)) stop();
      } catch {
        // Ignore malformed frame.
      }
    });
    source.onerror = () => {
      if (closed) return;
      source?.close();
      source = null;
      startFallbackPoll();
    };
  } else {
    startFallbackPoll();
  }

  return stop;
}

export function formatFriendlyLabel(format: RulebookFormat | KelanaFormatChoice): string {
  if (format === "claim-the-city") return "Claim the City (Tim)";
  if (format === "hide-and-seek") return "Hide & Seek";
  return "AI bantu pilih format";
}
