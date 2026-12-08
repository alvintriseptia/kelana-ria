import { signal, type ReadonlySignal, type Signal } from "@preact/signals";
import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { isClaimTeamRulebook } from "@kelana-ria/contracts";
import type {
  ClaimChallengePrimitive,
  HideSeekQuestionFamily,
  KelanaAiMode,
  KelanaAiQuotaSummary,
  KelanaApplyHistorySummary,
  KelanaChangeOperation,
  KelanaChangeSet,
  KelanaChatMessage,
  KelanaChatRun,
  KelanaChatScope,
  KelanaChatStage,
  KelanaChatThread,
  KelanaChatThreadSummary,
  KelanaCreationSession,
  KelanaEditAction,
  KelanaOperationJumpTarget,
  KelanaReviewFinding,
  StudioObservationPattern,
  StudioResolvedPinpoint,
} from "@kelana-ria/contracts";
import { isClaimStudioPack, type StudioLibraryRecord, type StudioStep } from "./studio-types";
import { KelanaApiError, kelanaApi, kelanaModeLabel, kelanaQuotaLabel, streamKelanaChatRun } from "./studio-kelana-api";
import { StudioKelanaReviewPanel } from "./studio-kelana-review";

export type StudioAssistantMode = "chat" | "review";

export type StudioCanvasSelection = {
  id: string;
  label: string;
  kind: "landmark" | "poi" | "station" | "challenge" | "question";
  family?: Extract<HideSeekQuestionFamily, "photo" | "matching" | "measuring" | "tentacles">;
  targetKey?: string;
};

export type KelanaPrefillRequest = {
  mode?: StudioAssistantMode;
  scope?: KelanaChatScope;
  targetIds?: string[];
  action?: KelanaEditAction;
  prompt?: string;
  fromFindingId?: string;
  idea?: {
    mode?: boolean;
    pattern?: StudioObservationPattern;
    primitive?: ClaimChallengePrimitive["primitive"];
    targetFamily?: Extract<HideSeekQuestionFamily, "photo" | "matching" | "measuring" | "tentacles">;
    targetKey?: string;
    count?: number;
  };
  nonce: number;
};

export type SelectableDraftTarget = {
  id: string;
  label: string;
  shortLabel: string;
  detail: string;
  kind: "landmark" | "poi" | "station" | "challenge" | "question";
  verified: boolean;
};

export type PendingMapPreviewPin = {
  osmId: string;
  latitude: number;
  longitude: number;
  label: string;
  targetId?: string;
};

const MAX_MESSAGE_CHARS = 2_000;

const QUICK_EDIT_ACTIONS: Array<{ id: KelanaEditAction; label: string; prompt: string }> = [
  {
    id: "improve_observation",
    label: "Perkuat observasi",
    prompt: "Ubah instruksi agar pemain mengamati detail fisik langsung dari ruang publik aman.",
  },
  {
    id: "alternate_challenge",
    label: "Alternatif",
    prompt: "Berikan sudut perbandingan atau variasi aktivitas yang berbeda.",
  },
  {
    id: "simplify",
    label: "Sederhanakan",
    prompt: "Ringkas kalimat agar mudah dibaca cepat di layar ponsel.",
  },
  {
    id: "adjust_effort",
    label: "Ringankan upaya",
    prompt: "Buat estimasi upaya lebih cepat dan ringan.",
  },
  {
    id: "fix_trivia",
    label: "Ubah hafalan",
    prompt: "Ubah semua soal hafalan jarak jauh menjadi observasi fisik di lokasi.",
  },
  {
    id: "review_evidence",
    label: "Cek bukti & akses",
    prompt: "Perjelas syarat akses publik aman dan kebutuhan cek lapangan.",
  },
];

const OBSERVATION_PATTERNS: Array<{ id: StudioObservationPattern; label: string }> = [
  { id: "see_and_explain", label: "Amati & Jelaskan" },
  { id: "compare_features", label: "Bandingkan Detail" },
  { id: "read_connection", label: "Baca Arah Transit" },
  { id: "record_detail", label: "Foto Cepat" },
];

const SEEK_FAMILY_LABELS: Record<
  Extract<HideSeekQuestionFamily, "photo" | "matching" | "measuring" | "tentacles">,
  string
> = {
  photo: "Foto",
  matching: "Cocokkan",
  measuring: "Ukur",
  tentacles: "Tentakel",
};

export function collectSelectableTargets(record: StudioLibraryRecord): SelectableDraftTarget[] {
  const { pack, snapshot } = record;
  if (isClaimTeamRulebook(pack)) {
    return pack.geography.landmarks.map((lm) => ({
      id: lm.id,
      label: lm.name || lm.id,
      shortLabel: lm.name || lm.id,
      detail: lm.challenge?.steps[0]?.prompt?.slice(0, 72) || "Belum ada tantangan",
      kind: "landmark",
      verified: lm.fieldVerified === true,
    }));
  }
  if (isClaimStudioPack(pack)) {
    const out: SelectableDraftTarget[] = [];
    const lmNames = new Map(pack.geography.landmarks.map((l) => [l.id, l.name]));
    for (const lm of pack.geography.landmarks) {
      const count = (pack.challenges.landmarkChallenges?.[lm.id] ?? []).length;
      out.push({
        id: lm.id,
        label: lm.name || lm.id,
        shortLabel: lm.name || lm.id,
        detail: `Landmark · ${count} tantangan`,
        kind: "landmark",
        verified: lm.fieldVerified === true,
      });
    }
    for (const [key, list] of Object.entries(pack.challenges.landmarkChallenges ?? {})) {
      for (const ch of list ?? []) {
        const prompt = "prompt" in ch.payload ? ch.payload.prompt : ch.title;
        out.push({
          id: ch.id,
          label: `${ch.title} · ${lmNames.get(key) ?? key}`,
          shortLabel: ch.title,
          detail: String(prompt).slice(0, 72),
          kind: "challenge",
          verified: ch.reviewed === true,
        });
      }
    }
    return out;
  }
  const out: SelectableDraftTarget[] = [];
  const fams = ["photo", "matching", "measuring", "tentacles"] as const;
  for (const fam of fams) {
    const items = pack.investigationBook.families[fam]?.items ?? [];
    for (const item of items) {
      out.push({
        id: item.id,
        label: `${item.label} (${SEEK_FAMILY_LABELS[fam]})`,
        shortLabel: item.label,
        detail: "prompt" in item ? String(item.prompt).slice(0, 72) : `Kategori ${SEEK_FAMILY_LABELS[fam]}`,
        kind: "question",
        verified: "fieldVerified" in item ? item.fieldVerified === true : false,
      });
    }
  }
  for (const st of snapshot.stations ?? []) {
    out.push({
      id: st.id,
      label: `Stasiun · ${st.name}`,
      shortLabel: st.name,
      detail: "Stasiun transit",
      kind: "station",
      verified: st.fieldVerified === true,
    });
  }
  return out;
}

function countPendingInChangeset(cs?: KelanaChangeSet): number {
  if (!cs || cs.supersededAt) return 0;
  const applied = new Set(cs.appliedOpIds ?? []);
  const skipped = new Set(cs.skippedOpIds ?? []);
  if (cs.appliedAt && (!cs.appliedOpIds || cs.appliedOpIds.length === 0)) return 0;
  return cs.operations.filter((op) => !applied.has(op.opId) && !skipped.has(op.opId)).length;
}

function collectPendingPins(thread: KelanaChatThread | null): PendingMapPreviewPin[] {
  if (!thread) return [];
  const pins: PendingMapPreviewPin[] = [];
  for (const msg of thread.messages) {
    const cs = msg.changeset;
    if (!cs || msg.superseded || cs.supersededAt) continue;
    const applied = new Set(cs.appliedOpIds ?? []);
    const skipped = new Set(cs.skippedOpIds ?? []);
    for (const op of cs.operations) {
      if (applied.has(op.opId) || skipped.has(op.opId)) continue;
      if (!op.pointPreview) continue;
      pins.push({
        osmId: op.opId,
        latitude: op.pointPreview.latitude,
        longitude: op.pointPreview.longitude,
        label: op.pointPreview.name,
        targetId: op.targetId,
      });
    }
  }
  return pins;
}

function collectPendingHighlightIds(thread: KelanaChatThread | null, hoveredOpId: string | null): string[] {
  if (!thread) return [];
  const ids = new Set<string>();
  for (const msg of thread.messages) {
    const cs = msg.changeset;
    if (!cs || msg.superseded || cs.supersededAt) continue;
    const applied = new Set(cs.appliedOpIds ?? []);
    const skipped = new Set(cs.skippedOpIds ?? []);
    for (const op of cs.operations) {
      if (applied.has(op.opId) || skipped.has(op.opId)) continue;
      if (hoveredOpId && op.opId !== hoveredOpId) continue;
      if (op.targetId) ids.add(op.targetId);
      if (op.jumpTarget?.id) ids.add(op.jumpTarget.id);
      if (op.jumpTarget?.kind === "meta") ids.add("meta");
    }
  }
  return [...ids];
}

function scopeBadgeText(scope: KelanaChatScope, count: number): string {
  if (scope === "object") return "Objek";
  if (scope === "batch") return `Batch (${count})`;
  return "Paket";
}

function formatRelativeTime(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diff) || diff < 45_000) return "Baru saja";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins} mnt`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} jam`;
  return `${Math.floor(hrs / 24)} hr`;
}

function stageGlyph(status: KelanaChatStage["status"]): string {
  if (status === "done") return "✓";
  if (status === "running") return "●";
  if (status === "skipped") return "–";
  if (status === "failed" || status === "cancelled") return "✕";
  return "○";
}

function stepQuickPrompts(step: StudioStep, scope: KelanaChatScope, format: StudioLibraryRecord["format"]): Array<{
  label: string;
  prompt: string;
  action?: KelanaEditAction;
  ideaMode?: boolean;
}> {
  if (scope === "object") {
    return [
      { label: "Perkuat observasi", prompt: QUICK_EDIT_ACTIONS[0].prompt, action: "improve_observation" },
      { label: "Sederhanakan", prompt: QUICK_EDIT_ACTIONS[2].prompt, action: "simplify" },
      { label: "Alternatif", prompt: QUICK_EDIT_ACTIONS[1].prompt, action: "alternate_challenge" },
    ];
  }
  if (scope === "batch") {
    return [
      { label: "Ubah semua hafalan", prompt: QUICK_EDIT_ACTIONS[4].prompt, action: "fix_trivia" },
      { label: "Sederhanakan batch", prompt: QUICK_EDIT_ACTIONS[2].prompt, action: "simplify" },
      { label: "Ringankan upaya", prompt: QUICK_EDIT_ACTIONS[3].prompt, action: "adjust_effort" },
    ];
  }
  if (step === 1) {
    return [
      { label: "Perjelas ringkasan paket", prompt: "Rapikan ringkasan paket agar ringkas, menarik, dan menekankan observasi aman di ruang publik." },
      { label: "Ubah soal hafalan", prompt: QUICK_EDIT_ACTIONS[4].prompt, action: "fix_trivia" },
    ];
  }
  if (step === 2) {
    return [
      { label: "Tambah lokasi dari daftar", prompt: "Tambahkan lokasi berikut ke draf:\n1. " },
      { label: "Cek bukti & akses", prompt: QUICK_EDIT_ACTIONS[5].prompt, action: "review_evidence" },
    ];
  }
  if (format === "hide-and-seek") {
    return [
      { label: "Buat ide pertanyaan foto", prompt: "Buatkan 3 ide pertanyaan foto observasi aman di ruang publik.", ideaMode: true },
      { label: "Sederhanakan pertanyaan", prompt: QUICK_EDIT_ACTIONS[2].prompt, action: "simplify" },
    ];
  }
  return [
    { label: "Buat ide tantangan baru", prompt: "Buatkan 3 ide tantangan observasi fisik di lokasi.", ideaMode: true },
    { label: "Ubah soal hafalan", prompt: QUICK_EDIT_ACTIONS[4].prompt, action: "fix_trivia" },
  ];
}

export function createKelanaSidebarState(packId: string, version: number, defaultOpen: boolean) {
  const lifetime = new AbortController();
  const open = signal(defaultOpen);
  const mode = signal<StudioAssistantMode>("chat");
  const threads = signal<KelanaChatThreadSummary[]>([]);
  const activeThread = signal<KelanaChatThread | null>(null);
  const activeRun = signal<KelanaChatRun | null>(null);
  const pendingTotal = signal(0);
  const previewPins = signal<PendingMapPreviewPin[]>([]);
  const hoveredOpId = signal<string | null>(null);
  const highlightTargetIds = signal<string[]>([]);
  const applyHistory = signal<KelanaApplyHistorySummary[]>([]);
  const linkedSession = signal<KelanaCreationSession | null>(null);
  const aiMode = signal<KelanaAiMode>("template-fallback");
  const quota = signal<KelanaAiQuotaSummary | null>(null);
  const loaded = signal(false);

  let stopStream: (() => void) | null = null;

  async function refreshQuota() {
    if (lifetime.signal.aborted) return;
    const res = await kelanaApi.getUsage({ signal: lifetime.signal }).catch(() => null);
    if (res && !lifetime.signal.aborted) {
      aiMode.value = res.aiMode;
      quota.value = res.quota ?? null;
    }
  }

  function syncDerived() {
    const thr = activeThread.value;
    previewPins.value = collectPendingPins(thr);
    highlightTargetIds.value = collectPendingHighlightIds(thr, hoveredOpId.value);
    const listTotal = threads.value.reduce((sum, item) => {
      if (thr && item.threadId === thr.threadId) return sum + thr.pendingProposalCount;
      return sum + item.pendingProposalCount;
    }, 0);
    pendingTotal.value = listTotal;
  }

  function updateThreadSummary(thr: KelanaChatThread) {
    const summary: KelanaChatThreadSummary = {
      threadId: thr.threadId,
      packId: thr.packId,
      version: thr.version,
      title: thr.title,
      scope: thr.scope,
      targetIds: thr.targetIds,
      targetLabels: thr.targetLabels,
      targetsMissing: thr.targetsMissing,
      ...(thr.fromFindingId ? { fromFindingId: thr.fromFindingId } : {}),
      messageCount: thr.messageCount,
      pendingProposalCount: thr.pendingProposalCount,
      ...(thr.activeRunId ? { activeRunId: thr.activeRunId } : {}),
      createdAt: thr.createdAt,
      updatedAt: thr.updatedAt,
    };
    threads.value = [summary, ...threads.value.filter((t) => t.threadId !== thr.threadId)];
    syncDerived();
  }

  function patchChangesetInActive(updated: KelanaChangeSet) {
    const thr = activeThread.value;
    if (!thr) return;
    let pending = 0;
    const messages = thr.messages.map((m) => {
      const cs = m.changesetId === updated.changesetId ? updated : m.changeset;
      const superseded = Boolean(m.superseded || cs?.supersededAt);
      if (cs && !superseded) pending += countPendingInChangeset(cs);
      return m.changesetId === updated.changesetId ? { ...m, changeset: updated, superseded } : m;
    });
    const next: KelanaChatThread = { ...thr, messages, pendingProposalCount: pending };
    activeThread.value = next;
    updateThreadSummary(next);
  }

  function subscribeRun(run: KelanaChatRun, onError?: (msg: string) => void) {
    stopStream?.();
    activeRun.value = run;
    const isTerminal = (st: KelanaChatRun["status"]) => st === "completed" || st === "failed" || st === "cancelled";
    if (isTerminal(run.status)) {
      if (run.thread) {
        activeThread.value = run.thread;
        updateThreadSummary(run.thread);
      }
      void refreshQuota();
      return;
    }
    const afterSeq = run.events.length ? run.events[run.events.length - 1].seq : 0;
    stopStream = streamKelanaChatRun(
      run.runId,
      afterSeq,
      (updatedRun) => {
        if (lifetime.signal.aborted) return;
        activeRun.value = updatedRun;
        if (updatedRun.thread) {
          activeThread.value = updatedRun.thread;
          updateThreadSummary(updatedRun.thread);
        } else if (activeThread.value && activeThread.value.threadId === updatedRun.threadId) {
          // Live-update stage checkpoints on the placeholder assistant message.
          const msgs = activeThread.value.messages.map((m) =>
            m.messageId === updatedRun.messageId
              ? { ...m, stages: updatedRun.stages, runStatus: updatedRun.status }
              : m,
          );
          activeThread.value = { ...activeThread.value, messages: msgs };
        }
        if (isTerminal(updatedRun.status)) {
          stopStream?.();
          stopStream = null;
          if (!updatedRun.thread) {
            void selectThread(updatedRun.threadId);
          }
          void refreshQuota();
        }
      },
      () => onError?.("Koneksi pembaruan sempat terputus; memulihkan status…"),
    );
  }

  async function refresh(keepCurrentThread = true) {
    if (lifetime.signal.aborted) return;
    const [thrRes, ctxRes] = await Promise.all([
      kelanaApi.listChatThreads(packId, version),
      kelanaApi.getDraftContext(packId, version).catch(() => null),
    ]);
    if (lifetime.signal.aborted) return;
    threads.value = thrRes.threads;
    aiMode.value = thrRes.aiMode;
    if (thrRes.quota) quota.value = thrRes.quota;
    if (ctxRes) {
      linkedSession.value = ctxRes.session ?? null;
      applyHistory.value = ctxRes.applyHistory;
    }
    const currentId = activeThread.value?.threadId;
    if (keepCurrentThread && currentId && thrRes.threads.some((t) => t.threadId === currentId)) {
      const full = await kelanaApi.getChatThread(currentId).catch(() => null);
      if (full && !lifetime.signal.aborted) activeThread.value = full.thread;
    } else if (!keepCurrentThread || (!loaded.value && !activeThread.value)) {
      activeThread.value = thrRes.activeThread;
    } else if (currentId && !thrRes.threads.some((t) => t.threadId === currentId)) {
      activeThread.value = thrRes.activeThread;
    }
    loaded.value = true;
    const runningId = activeThread.value?.activeRunId;
    if (runningId && activeRun.value?.runId !== runningId) {
      const runRes = await kelanaApi.getChatRun(runningId).catch(() => null);
      if (runRes && !lifetime.signal.aborted) subscribeRun(runRes.run);
    }
    syncDerived();
  }

  async function selectThread(threadId: string) {
    stopStream?.();
    stopStream = null;
    activeRun.value = null;
    const res = await kelanaApi.getChatThread(threadId);
    if (lifetime.signal.aborted) return;
    activeThread.value = res.thread;
    updateThreadSummary(res.thread);
    if (res.thread.activeRunId) {
      const runRes = await kelanaApi.getChatRun(res.thread.activeRunId).catch(() => null);
      if (runRes && !lifetime.signal.aborted) subscribeRun(runRes.run);
    }
  }

  function clearActiveThreadForNewDraft() {
    stopStream?.();
    stopStream = null;
    activeRun.value = null;
    activeThread.value = null;
    hoveredOpId.value = null;
    syncDerived();
  }

  function setHoveredOp(opId: string | null) {
    if (hoveredOpId.value === opId) return;
    hoveredOpId.value = opId;
    syncDerived();
  }

  function dispose() {
    stopStream?.();
    stopStream = null;
    lifetime.abort();
  }

  return {
    lifetime,
    open,
    mode,
    threads,
    activeThread,
    activeRun,
    pendingTotal,
    previewPins,
    hoveredOpId,
    highlightTargetIds,
    applyHistory,
    linkedSession,
    aiMode,
    quota,
    loaded,
    refresh,
    refreshQuota,
    selectThread,
    updateThreadSummary,
    patchChangesetInActive,
    subscribeRun,
    clearActiveThreadForNewDraft,
    setHoveredOp,
    syncDerived,
    dispose,
  };
}

export type KelanaSidebarState = ReturnType<typeof createKelanaSidebarState>;

export type StudioKelanaSidebarProps = {
  state: KelanaSidebarState;
  recordSignal: ReadonlySignal<StudioLibraryRecord | null>;
  editableSignal: ReadonlySignal<boolean>;
  stepSignal: ReadonlySignal<StudioStep>;
  selectionSignal: ReadonlySignal<StudioCanvasSelection | null>;
  prefillSignal: Signal<KelanaPrefillRequest | null>;
  onClose: () => void;
  onFlushDirty: () => Promise<boolean>;
  onDraftUpdated: (
    record: StudioLibraryRecord,
    info: { applyId?: string; message: string; fromFindingId?: string; appliedOp?: KelanaChangeOperation },
  ) => Promise<void>;
  onJump: (target: KelanaOperationJumpTarget | NonNullable<KelanaReviewFinding["jumpTarget"]>) => void;
  onManualPin: (place: StudioResolvedPinpoint) => Promise<void>;
  onShowMap: () => Promise<void>;
  onOpenSession?: (sessionId: string) => void;
};

type HeaderPopover = null | "threads" | "new" | "brief" | "history";

export function StudioKelanaSidebar(props: StudioKelanaSidebarProps): JSX.Element {
  const {
    state,
    recordSignal,
    editableSignal,
    stepSignal,
    selectionSignal,
    prefillSignal,
    onClose,
    onFlushDirty,
    onDraftUpdated,
    onJump,
    onManualPin,
    onShowMap,
    onOpenSession,
  } = props;

  const record = recordSignal.value;
  if (!record) return <></>;
  const editable = editableSignal.value;
  const step = stepSignal.value;
  const canvasSelection = selectionSignal.value;
  const prefill = prefillSignal.value;
  const currentRevision = record.revision ?? 1;
  const targets = collectSelectableTargets(record);

  const activeThread = state.activeThread.value;
  const threadList = state.threads.value;
  const activeRun = state.activeRun.value;
  const mode = state.mode.value;
  const applyHistory = state.applyHistory.value;
  const linkedSession = state.linkedSession.value;

  // Draft composer state (for unsaved new thread before first send, or next message in active thread)
  const [draftScope, setDraftScope] = useState<KelanaChatScope>("pack");
  const [draftTargetIds, setDraftTargetIds] = useState<string[]>([]);
  const [fromFindingId, setFromFindingId] = useState<string | undefined>(undefined);
  const [selectedAction, setSelectedAction] = useState<KelanaEditAction>("custom");
  const [ideaHints, setIdeaHints] = useState<KelanaPrefillRequest["idea"]>(undefined);
  const [message, setMessage] = useState("");
  const [popover, setPopover] = useState<HeaderPopover>(null);
  const [pickerScope, setPickerScope] = useState<KelanaChatScope>("pack");
  const [pickerIds, setPickerIds] = useState<string[]>([]);
  const [pickerFilter, setPickerFilter] = useState("");
  const [actionsOpen, setActionsOpen] = useState(false);
  const [busyOp, setBusyOp] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [staleInfo, setStaleInfo] = useState<{ current?: number; retryPrompt?: string; retryAction?: KelanaEditAction } | null>(null);
  const [chosenAlts, setChosenAlts] = useState<Record<string, string>>({});
  const [lastApplyByOp, setLastApplyByOp] = useState<Record<string, string>>({});
  const threadLogRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const lastPrefillNonceRef = useRef<number>(0);
  const sendAbortRef = useRef<AbortController | null>(null);

  const isRunning = sending || activeRun?.status === "running";
  const effectiveScope: KelanaChatScope = activeThread ? activeThread.scope : draftScope;
  const effectiveTargetIds = activeThread ? activeThread.targetIds : draftTargetIds;
  const lockedDeleted = Boolean(activeThread?.targetsMissing);
  const canSend = editable && !lockedDeleted && !isRunning;

  useEffect(() => () => {
    sendAbortRef.current?.abort();
    sendAbortRef.current = null;
  }, []);

  // Apply external prefill requests (inline triggers: Sempurnakan, Edit batch, Perbaiki temuan, Minta ide)
  useEffect(() => {
    if (!prefill || prefill.nonce === lastPrefillNonceRef.current) return;
    lastPrefillNonceRef.current = prefill.nonce;
    if (prefill.mode === "review") {
      state.mode.value = "review";
      setPopover(null);
      return;
    }
    state.mode.value = "chat";
    state.clearActiveThreadForNewDraft();
    const nextScope = prefill.scope ?? (prefill.targetIds?.length ? (prefill.targetIds.length > 1 ? "batch" : "object") : "pack");
    setDraftScope(nextScope);
    setDraftTargetIds(nextScope === "pack" ? [] : (prefill.targetIds ?? []));
    setSelectedAction(prefill.action ?? "custom");
    setIdeaHints(prefill.idea);
    setFromFindingId(prefill.fromFindingId);
    setMessage(prefill.prompt ?? "");
    setPopover(null);
    setActionsOpen(false);
    setError("");
    setStaleInfo(null);
    setNotice("Konteks & instruksi siap. Tinjau lalu tekan Kirim.");
    requestAnimationFrame(() => composerRef.current?.focus());
  }, [prefill?.nonce]);

  // Keep message log scrolled to latest event while streaming/new message arrives
  const lastMsgCount = activeThread?.messages.length ?? 0;
  const lastRunSeq = activeRun?.events.length ?? 0;
  useEffect(() => {
    const el = threadLogRef.current;
    if (el && mode === "chat") {
      el.scrollTop = el.scrollHeight;
    }
  }, [lastMsgCount, lastRunSeq, pendingUserText, mode]);

  const startFreshThread = (scope: KelanaChatScope, targetIds: string[], prefillPrompt = "", action: KelanaEditAction = "custom") => {
    state.clearActiveThreadForNewDraft();
    setDraftScope(scope);
    setDraftTargetIds(scope === "pack" ? [] : targetIds);
    setSelectedAction(action);
    setIdeaHints(undefined);
    setFromFindingId(undefined);
    setMessage(prefillPrompt);
    setPopover(null);
    setError("");
    setStaleInfo(null);
    setNotice("");
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  const handleOpenNewPicker = () => {
    if (popover === "new") {
      setPopover(null);
      return;
    }
    const defaultScope: KelanaChatScope = canvasSelection ? "object" : "pack";
    setPickerScope(defaultScope);
    setPickerIds(canvasSelection ? [canvasSelection.id] : targets[0] ? [targets[0].id] : []);
    setPickerFilter("");
    setPopover("new");
  };

  const handleSend = async (override?: { prompt?: string; action?: KelanaEditAction; idea?: KelanaPrefillRequest["idea"] }) => {
    if (!canSend) return;
    const text = (override?.prompt ?? message).trim();
    const act = override?.action ?? selectedAction;
    const idea = override?.idea ?? ideaHints;
    if (!text && act === "custom" && !idea?.mode) return;
    if (text.length > MAX_MESSAGE_CHARS) return;

    sendAbortRef.current?.abort();
    const controller = new AbortController();
    sendAbortRef.current = controller;
    setSending(true);
    setPendingUserText(text || QUICK_EDIT_ACTIONS.find((a) => a.id === act)?.label || "Permintaan Kelana AI");
    setError("");
    setNotice("");
    setStaleInfo(null);
    try {
      const flushed = await onFlushDirty();
      if (controller.signal.aborted) return;
      if (!flushed) {
        setError("Simpan atau perbaiki perubahan editor terlebih dahulu sebelum mengirim.");
        return;
      }
      const latestRecord = recordSignal.value ?? record;
      const rev = latestRecord.revision ?? 1;
      const res = await kelanaApi.sendChatMessage(
        {
          packId: latestRecord.packId,
          version: latestRecord.version,
          ...(activeThread ? { threadId: activeThread.threadId } : { scope: draftScope, targetIds: draftTargetIds }),
          ...(fromFindingId && !activeThread ? { fromFindingId } : {}),
          message: text,
          action: act,
          step,
          expectedRevision: rev,
          ...(idea ? { idea } : {}),
        },
        { signal: controller.signal },
      );
      state.activeThread.value = res.thread;
      state.updateThreadSummary(res.thread);
      state.subscribeRun(res.run, (msg) => setNotice(msg));
      setMessage("");
      setSelectedAction("custom");
      setActionsOpen(false);
    } catch (err) {
      if (err instanceof KelanaApiError && err.code === "request-cancelled") {
        setNotice("Pengiriman dibatalkan.");
        return;
      }
      if (err instanceof KelanaApiError && err.code === "stale-revision") {
        setStaleInfo({
          current: typeof err.extra.currentRevision === "number" ? err.extra.currentRevision : undefined,
          retryPrompt: text,
          retryAction: act,
        });
      }
      setError(err instanceof Error ? err.message : "Gagal mengirim pesan ke Kelana AI.");
    } finally {
      if (sendAbortRef.current === controller) sendAbortRef.current = null;
      setPendingUserText(null);
      setSending(false);
    }
  };

  const handleCancelRun = async () => {
    if (sendAbortRef.current) {
      sendAbortRef.current.abort();
      sendAbortRef.current = null;
      setNotice("Membatalkan pengiriman…");
      return;
    }
    const runId = activeRun?.runId ?? activeThread?.activeRunId;
    if (!runId) return;
    try {
      await kelanaApi.cancelChatRun(runId);
      setNotice("Membatalkan proses…");
    } catch {
      // Ignore if already finished.
    }
  };

  const handleApplyOps = async (
    cs: KelanaChangeSet,
    opIds: string[],
    labelKey: string,
    sourceMessage?: KelanaChatMessage,
  ) => {
    if (!editable || !opIds.length || busyOp) return;
    setBusyOp(labelKey);
    setError("");
    setNotice("");
    setStaleInfo(null);
    try {
      const flushed = await onFlushDirty();
      if (!flushed) {
        setError("Simpan perubahan editor terlebih dahulu sebelum menerapkan usulan.");
        return;
      }
      const latestRecord = recordSignal.value ?? record;
      const rev = latestRecord.revision ?? 1;
      const idempotencyKey = `kchat-${cs.changesetId}-${opIds.join(",")}-r${rev}`.slice(0, 78);
      const res = await kelanaApi.applyChangeset(cs.changesetId, {
        expectedRevision: rev,
        selectedOpIds: opIds,
        selectedAlternatives: chosenAlts,
        idempotencyKey,
      });
      if (res.changeset) state.patchChangesetInActive(res.changeset);
      const nextMap: Record<string, string> = {};
      for (const id of res.appliedOpIds) nextMap[id] = res.applyId;
      setLastApplyByOp((prev) => ({ ...prev, ...nextMap }));
      const invMsg = res.invalidatedProofIds.length
        ? ` Cek lapangan direset untuk ${res.invalidatedProofIds.length} item.`
        : "";
      const msg = `${res.appliedOpIds.length} perubahan diterapkan (r${res.revision}).${invMsg}`;
      setNotice(msg);
      const singleOp = res.appliedOpIds.length === 1
        ? cs.operations.find((o) => o.opId === res.appliedOpIds[0])
        : undefined;
      await onDraftUpdated(res.record, {
        applyId: res.applyId,
        message: msg,
        fromFindingId: activeThread?.fromFindingId,
        appliedOp: singleOp,
      });
      await state.refresh(true);
    } catch (err) {
      if (err instanceof KelanaApiError && err.code === "stale-revision") {
        // Find triggering user message just before this assistant message so creator can regenerate with 1 click.
        const msgs = activeThread?.messages ?? [];
        const idx = sourceMessage ? msgs.findIndex((m) => m.messageId === sourceMessage.messageId) : -1;
        const prevUser = idx > 0 ? msgs[idx - 1] : undefined;
        setStaleInfo({
          current: typeof err.extra.currentRevision === "number" ? err.extra.currentRevision : undefined,
          retryPrompt: prevUser?.role === "user" ? prevUser.content : undefined,
          retryAction: prevUser?.action,
        });
      }
      setError(err instanceof Error ? err.message : "Gagal menerapkan perubahan.");
    } finally {
      setBusyOp(null);
    }
  };

  const handleSkipOp = async (cs: KelanaChangeSet, opId: string, restore = false) => {
    if (!editable || busyOp) return;
    setBusyOp(`skip:${opId}`);
    setError("");
    try {
      const res = await kelanaApi.skipChangesetOps(cs.changesetId, { opId, restore });
      state.patchChangesetInActive(res.changeset);
      setNotice(restore ? "Usulan dipulihkan." : "Usulan dilewati.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui status usulan.");
    } finally {
      setBusyOp(null);
    }
  };

  const handleUndo = async (applyId: string) => {
    if (!editable || busyOp) return;
    setBusyOp(`undo:${applyId}`);
    setError("");
    setNotice("");
    try {
      const flushed = await onFlushDirty();
      if (!flushed) {
        setError("Simpan perubahan editor sebelum mengurungkan.");
        return;
      }
      const latestRecord = recordSignal.value ?? record;
      const rev = latestRecord.revision ?? 1;
      const res = await kelanaApi.undoApply({ applyId, expectedRevision: rev });
      const msg = `Penerapan AI diurungkan (${res.restoredCount} item dipulihkan ke r${res.revision}).`;
      setNotice(msg);
      await onDraftUpdated(res.record, { message: msg });
      await state.refresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tidak dapat mengurungkan perubahan.");
    } finally {
      setBusyOp(null);
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    if (!editable || busyOp) return;
    setBusyOp(`del:${threadId}`);
    setError("");
    try {
      await kelanaApi.deleteChatThread(threadId);
      const remaining = threadList.filter((t) => t.threadId !== threadId);
      state.threads.value = remaining;
      if (activeThread?.threadId === threadId) {
        if (remaining[0]) await state.selectThread(remaining[0].threadId);
        else state.clearActiveThreadForNewDraft();
      }
      state.syncDerived();
      setNotice("Percakapan dihapus.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus percakapan.");
    } finally {
      setBusyOp(null);
    }
  };

  // Passive canvas selection nudge: shows ONLY when canvas selection differs from the active thread's locked target.
  const showSelectionNudge = Boolean(
    mode === "chat" &&
      editable &&
      canvasSelection &&
      targets.some((t) => t.id === canvasSelection.id) &&
      !(effectiveScope === "object" && effectiveTargetIds[0] === canvasSelection.id),
  );
  const matchingExistingThread =
    showSelectionNudge && canvasSelection
      ? threadList.find((t) => t.scope === "object" && t.targetIds.length === 1 && t.targetIds[0] === canvasSelection.id)
      : undefined;

  const activeScopeLabel = activeThread
    ? activeThread.scope === "pack"
      ? "Seluruh paket"
      : activeThread.scope === "object"
        ? activeThread.targetLabels[0] ?? "1 objek"
        : `${activeThread.targetIds.length} objek`
    : draftScope === "pack"
      ? "Seluruh paket"
      : draftScope === "object"
        ? targets.find((t) => t.id === draftTargetIds[0])?.shortLabel ?? "1 objek"
        : `${draftTargetIds.length} objek`;

  const activeThreadTitle = activeThread ? activeThread.title : `Chat baru · ${activeScopeLabel}`;
  const activeUndoCount = applyHistory.filter((h) => !h.undoneAt).length;
  const filteredPickerTargets = pickerFilter.trim()
    ? targets.filter((t) => t.label.toLocaleLowerCase("id").includes(pickerFilter.trim().toLocaleLowerCase("id")))
    : targets;
  const tooLong = message.trim().length > MAX_MESSAGE_CHARS;
  const starterPrompts = stepQuickPrompts(step, effectiveScope, record.format);

  return (
    <section
      role="region"
      aria-labelledby="st-ai-heading"
      class="studio-ai-chat"
      data-testid="kelana-ai-sidebar"
      data-mode={mode}
      data-readonly={editable ? "false" : "true"}
    >
      {/* ==================== Slim Forest Brand Header ==================== */}
      <header class="kai-sb-head">
        <div class="kai-sb-brand">
          <span class="kai-sb-spark" aria-hidden="true">✦</span>
          <h4 id="st-ai-heading" tabIndex={-1}>Kelana AI</h4>
        </div>
        <div class="kai-sb-switcher" role="tablist" aria-label="Mode Kelana AI">
          <button
            type="button"
            role="tab"
            class="kai-sb-switch-btn"
            data-ai-mode="chat"
            aria-selected={mode === "chat"}
            onClick={() => {
              state.mode.value = "chat";
              setPopover(null);
            }}
          >
            Chat
            {state.pendingTotal.value > 0 && (
              <span class="kai-count-dot" aria-label={`${state.pendingTotal.value} usulan menunggu`}>
                {state.pendingTotal.value}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            class="kai-sb-switch-btn"
            data-ai-mode="review"
            aria-selected={mode === "review"}
            onClick={() => {
              state.mode.value = "review";
              setPopover(null);
            }}
          >
            Tinjau
          </button>
        </div>
        <button
          type="button"
          class="kai-sb-close"
          aria-label="Sembunyikan Kelana AI"
          title="Sembunyikan"
          onClick={onClose}
        >
          ×
        </button>
      </header>

      {/* ==================== Compact Context & Thread Bar ==================== */}
      <div class="kai-sb-subbar">
        {mode === "chat" ? (
          <>
            <button
              type="button"
              class="kai-thread-trigger"
              data-testid="kelana-thread-switcher"
              aria-expanded={popover === "threads"}
              aria-haspopup="true"
              onClick={() => setPopover(popover === "threads" ? null : "threads")}
            >
              <span class="kai-scope-tag" data-scope={effectiveScope}>
                {scopeBadgeText(effectiveScope, effectiveTargetIds.length)}
              </span>
              <span class="kai-thread-trigger-label">{activeThreadTitle}</span>
              <span aria-hidden="true">▾</span>
            </button>
            {editable && (
              <button
                type="button"
                class="kai-icon-btn"
                data-testid="kelana-new-chat-btn"
                aria-label="Chat baru"
                aria-expanded={popover === "new"}
                title="Mulai chat konteks baru"
                onClick={handleOpenNewPicker}
              >
                +
              </button>
            )}
          </>
        ) : (
          <span class="kai-subbar-label">Evaluasi draf · 7 dimensi</span>
        )}
        <button
          type="button"
          class="kai-meta-btn"
          data-testid="kelana-brief-btn"
          aria-expanded={popover === "brief"}
          onClick={() => setPopover(popover === "brief" ? null : "brief")}
        >
          Brief
        </button>
        <button
          type="button"
          class="kai-meta-btn"
          data-testid="kelana-history-btn"
          aria-expanded={popover === "history"}
          onClick={() => setPopover(popover === "history" ? null : "history")}
        >
          Riwayat{activeUndoCount > 0 ? ` (${activeUndoCount})` : ""}
        </button>
        <span class="kai-rev-pill" data-testid="kelana-draft-revision" title="Revisi draf saat ini">
          r{currentRevision}
        </span>
      </div>

      {/* ==================== Header Popovers (Threads / New / Brief / History) ==================== */}
      {popover === "threads" && (
        <div class="kai-popover" data-testid="kelana-thread-list" role="region" aria-label="Daftar percakapan">
          <div class="kai-popover-head">
            <strong>Percakapan ({threadList.length})</strong>
            <button type="button" class="kai-link-btn" onClick={() => setPopover(null)}>
              Tutup
            </button>
          </div>
          {threadList.length === 0 ? (
            <p class="kai-empty-note">Belum ada percakapan tersimpan. Kirim pesan pertama untuk menyimpan konteks.</p>
          ) : (
            <ul class="kai-thread-ul">
              {threadList.map((thr) => {
                const isCurrent = activeThread?.threadId === thr.threadId;
                return (
                  <li key={thr.threadId} data-active={isCurrent ? "true" : "false"}>
                    <button
                      type="button"
                      class="kai-thread-item"
                      data-thread-id={thr.threadId}
                      onClick={() => {
                        setPopover(null);
                        setError("");
                        setStaleInfo(null);
                        void state.selectThread(thr.threadId);
                      }}
                    >
                      <span class="kai-thread-item-top">
                        <span class="kai-scope-tag" data-scope={thr.scope}>
                          {scopeBadgeText(thr.scope, thr.targetIds.length)}
                        </span>
                        <small>{formatRelativeTime(thr.updatedAt)}</small>
                        {thr.pendingProposalCount > 0 && (
                          <span class="kai-pending-dot" title={`${thr.pendingProposalCount} usulan menunggu`}>
                            {thr.pendingProposalCount}
                          </span>
                        )}
                      </span>
                      <span class="kai-thread-item-title">
                        {thr.title}
                        {thr.targetsMissing ? " · (dihapus)" : ""}
                      </span>
                    </button>
                    {editable && (
                      <button
                        type="button"
                        class="kai-del-btn"
                        data-delete-thread={thr.threadId}
                        aria-label={`Hapus percakapan ${thr.title}`}
                        disabled={busyOp === `del:${thr.threadId}`}
                        onClick={() => void handleDeleteThread(thr.threadId)}
                      >
                        ×
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {popover === "new" && editable && (
        <div class="kai-popover" data-testid="kelana-scope-picker" role="region" aria-label="Pilih konteks chat baru">
          <div class="kai-popover-head">
            <strong>Konteks chat baru</strong>
            <button type="button" class="kai-link-btn" onClick={() => setPopover(null)}>
              Batal
            </button>
          </div>
          <div class="kai-subtabs" role="group" aria-label="Cakupan konteks">
            {([
              ["pack", "Paket"],
              ["object", "1 Objek"],
              ["batch", `Batch (${pickerIds.length})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                class="kai-subtab"
                data-pick-scope={key}
                aria-pressed={pickerScope === key}
                onClick={() => {
                  setPickerScope(key);
                  if (key === "object") {
                    setPickerIds(pickerIds[0] ? [pickerIds[0]] : targets[0] ? [targets[0].id] : []);
                  } else if (key === "batch" && pickerIds.length === 0) {
                    setPickerIds(targets.slice(0, Math.min(3, targets.length)).map((t) => t.id));
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {pickerScope !== "pack" && (
            <div class="kai-picker-body">
              {targets.length > 5 && (
                <input
                  type="search"
                  class="kai-picker-search"
                  placeholder="Cari objek…"
                  value={pickerFilter}
                  onInput={(e) => setPickerFilter(e.currentTarget.value)}
                />
              )}
              {pickerScope === "batch" && targets.length > 1 && (
                <button
                  type="button"
                  class="kai-link-btn"
                  onClick={() =>
                    setPickerIds(pickerIds.length === targets.length ? [targets[0].id] : targets.map((t) => t.id))
                  }
                >
                  {pickerIds.length === targets.length ? "Sisakan 1" : `Pilih semua (${targets.length})`}
                </button>
              )}
              {filteredPickerTargets.length === 0 ? (
                <small class="kai-muted">Belum ada objek yang bisa dipilih.</small>
              ) : (
                <div class="kai-picker-list">
                  {filteredPickerTargets.map((item) => (
                    <label key={item.id} class="kai-picker-row">
                      <input
                        type={pickerScope === "object" ? "radio" : "checkbox"}
                        name="kai-scope-target"
                        data-pick-target={item.id}
                        checked={pickerIds.includes(item.id)}
                        onChange={() => {
                          setPickerIds((prev) =>
                            pickerScope === "object"
                              ? [item.id]
                              : prev.includes(item.id)
                                ? prev.filter((x) => x !== item.id)
                                : [...prev, item.id],
                          );
                        }}
                      />
                      <span>
                        <strong>{item.shortLabel}</strong>
                        {item.verified && <span class="kai-ev-pill" data-tone="ok">✓</span>}
                        <small>{item.detail}</small>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            class="primary kai-sm-btn"
            data-testid="kelana-confirm-scope-btn"
            disabled={pickerScope !== "pack" && pickerIds.length === 0}
            onClick={() => startFreshThread(pickerScope, pickerIds)}
          >
            Mulai chat {pickerScope === "pack" ? "seluruh paket" : pickerScope === "object" ? "objek" : `batch (${pickerIds.length})`}
          </button>
        </div>
      )}

      {popover === "brief" && (
        <div class="kai-popover" data-testid="kelana-memory-panel" role="region" aria-label="Memori kreatif draf">
          <div class="kai-popover-head">
            <strong>Memori Kreatif</strong>
            <button type="button" class="kai-link-btn" onClick={() => setPopover(null)}>
              Tutup
            </button>
          </div>
          {!linkedSession ? (
            <p class="kai-empty-note">
              Draf ini dibuat tanpa sesi Living Brief. Lampiran panduan PDF/TXT/MD tersedia di alur pembuatan{" "}
              <strong>Kelana AI</strong> (halaman utama Studio).
            </p>
          ) : (
            <div class="kai-brief-compact">
              <small>
                <strong>Kawasan:</strong> {linkedSession.brief.areaLabel.value}
              </small>
              <small>
                <strong>Audiens:</strong> {linkedSession.brief.audience.value}
              </small>
              <small>
                <strong>Tema:</strong> {linkedSession.brief.themeDirection.value || "Belum dipilih"}
              </small>
              <small>
                <strong>Durasi &amp; tim:</strong> {linkedSession.brief.durationMinutes.value} mnt ·{" "}
                {linkedSession.brief.teamCount.value} tim
              </small>
              {linkedSession.plan && (
                <div class="kai-brief-plan-box">
                  <strong>
                    {linkedSession.plan.title} (v{linkedSession.plan.planVersion})
                  </strong>
                  <small>{linkedSession.plan.experienceObjective.summary}</small>
                </div>
              )}
              {linkedSession.docs.length > 0 && (
                <small class="kai-muted">
                  {linkedSession.docs.length} panduan terlampir di sesi pembuatan (tetap lokal).
                </small>
              )}
              {onOpenSession && (
                <button
                  type="button"
                  class="secondary kai-sm-btn"
                  onClick={() => {
                    setPopover(null);
                    onOpenSession(linkedSession.sessionId);
                  }}
                >
                  Buka Sesi &amp; Panduan di Kelana AI ↗
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {popover === "history" && (
        <div class="kai-popover" data-testid="kelana-undo-history" role="region" aria-label="Riwayat penerapan AI">
          <div class="kai-popover-head">
            <strong>Riwayat Penerapan ({activeUndoCount} aktif)</strong>
            <button type="button" class="kai-link-btn" onClick={() => setPopover(null)}>
              Tutup
            </button>
          </div>
          {applyHistory.length === 0 ? (
            <p class="kai-empty-note">Belum ada perubahan AI yang diterapkan pada versi draf ini.</p>
          ) : (
            <ul class="kai-history-ul">
              {applyHistory.slice(0, 8).map((item) => (
                <li key={item.applyId} data-undone={item.undoneAt ? "true" : "false"}>
                  <span>
                    <strong>r{item.appliedRevision}</strong> · {item.summary}
                    <small>{item.undoneAt ? " · Diurungkan" : ` · ${item.appliedCount} item`}</small>
                  </span>
                  {!item.undoneAt && editable && (
                    <button
                      type="button"
                      class="studio-tool kai-sm-btn"
                      data-undo-apply={item.applyId}
                      disabled={Boolean(busyOp)}
                      onClick={() => void handleUndo(item.applyId)}
                    >
                      Urungkan
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* ==================== Passive Canvas Selection Nudge ==================== */}
      {showSelectionNudge && canvasSelection && (
        <div class="kai-nudge" data-testid="kelana-context-nudge" role="status">
          <span class="kai-nudge-copy">
            Dipilih: <strong>{canvasSelection.label}</strong>
          </span>
          {matchingExistingThread ? (
            <button
              type="button"
              class="kai-link-btn"
              onClick={() => void state.selectThread(matchingExistingThread.threadId)}
            >
              Buka chat
            </button>
          ) : (
            <button
              type="button"
              class="kai-link-btn"
              onClick={() => startFreshThread("object", [canvasSelection.id])}
            >
              Chat baru
            </button>
          )}
        </div>
      )}

      {(() => {
        const qInfo = kelanaQuotaLabel(state.quota.value);
        if (!qInfo) return null;
        return (
          <div
            class="kai-chat-quota-row"
            data-testid="kelana-chat-quota"
            data-exhausted={qInfo.exhausted ? "true" : "false"}
            title={qInfo.title}
          >
            <span>{qInfo.text}</span>
            <span>{kelanaModeLabel(state.aiMode.value)}</span>
          </div>
        );
      })()}

      {!editable && (
        <div class="kai-readonly-strip" role="note">
          Hanya-baca · riwayat chat &amp; tinjauan tetap bisa dilihat.
        </div>
      )}

      {mode === "chat" && lockedDeleted && (
        <div class="kai-stale-bar" role="status">
          <span>Objek konteks ini sudah dihapus (hanya-baca).</span>
          {editable && (
            <button type="button" class="kai-link-btn" onClick={() => startFreshThread("pack", [])}>
              Chat baru
            </button>
          )}
        </div>
      )}

      {/* ==================== Main Body: Review OR Unified Chat ==================== */}
      {mode === "review" ? (
        <div class="studio-ai-content">
          <StudioKelanaReviewPanel
            record={record}
            editable={editable}
            compact
            onQuotaUpdate={(nextQuota) => {
              state.quota.value = nextQuota;
            }}
            onJump={(target) => onJump(target)}
            onProposeImprovement={(req) => {
              state.mode.value = "chat";
              startFreshThread(
                req.targetIds.length > 1 ? "batch" : req.targetIds.length === 1 ? "object" : "pack",
                req.targetIds,
                req.prompt,
                req.action,
              );
              setFromFindingId(req.findingId);
              setNotice("Prompt perbaikan siap. Tinjau lalu tekan Kirim.");
            }}
          />
        </div>
      ) : (
        <>
          <div class="studio-ai-content" ref={threadLogRef} aria-label="Percakapan Kelana AI" aria-busy={isRunning ? "true" : undefined}>
            {(!activeThread || activeThread.messages.length === 0) && !(sending && pendingUserText) ? (
              <div class="kai-starter-box" data-testid="kelana-chat-starter">
                <div class="kai-starter-head">
                  <span class="kai-scope-tag" data-scope={effectiveScope}>
                    {scopeBadgeText(effectiveScope, effectiveTargetIds.length)}
                  </span>
                  <strong>{activeScopeLabel}</strong>
                  {editable && !activeThread && (
                    <button type="button" class="kai-link-btn" onClick={handleOpenNewPicker}>
                      Ubah
                    </button>
                  )}
                </div>
                <p>
                  Satu chat fokus pada satu konteks agar usulan tetap rapi. AI hanya mengusulkan diff bertahap — tidak mengubah draf tanpa persetujuanmu.
                </p>
                {ideaHints?.mode && (
                  <div class="kai-idea-bar" data-testid="kelana-idea-controls">
                    <small>
                      <strong>Pola observasi:</strong>
                    </small>
                    <div class="kai-filter-row">
                      {OBSERVATION_PATTERNS.map((pat) => (
                        <button
                          key={pat.id}
                          type="button"
                          class="kai-mini-pill"
                          data-idea-pattern={pat.id}
                          aria-pressed={(ideaHints.pattern ?? "see_and_explain") === pat.id}
                          onClick={() => setIdeaHints((prev) => ({ ...prev, mode: true, pattern: pat.id }))}
                        >
                          {pat.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {editable && (
                  <div class="kai-quick-grid">
                    {starterPrompts.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        class="kai-quick-btn"
                        disabled={isRunning}
                        onClick={() => {
                          setMessage(item.prompt);
                          setSelectedAction(item.action ?? "custom");
                          if (item.ideaMode) {
                            setIdeaHints({
                              mode: true,
                              pattern: "see_and_explain",
                              ...(record.format === "hide-and-seek" ? { targetFamily: "photo" } : {}),
                            });
                          }
                          composerRef.current?.focus();
                        }}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div class="studio-ai-thread">
                {(activeThread?.messages ?? []).map((msg) => (
                  <div key={msg.messageId} class="kai-msg" data-chat-turn={msg.role}>
                    {msg.role === "user" ? (
                      <div class="kai-bubble-user">
                        {msg.action && msg.action !== "custom" && (
                          <span class="kai-action-badge">
                            {QUICK_EDIT_ACTIONS.find((a) => a.id === msg.action)?.label ?? msg.action}
                          </span>
                        )}
                        <p>{msg.content}</p>
                      </div>
                    ) : (
                      <div class="kai-bubble-ai">
                        {/* Real SSE stage-by-stage progress */}
                        {msg.stages && msg.stages.length > 0 && (
                          msg.runStatus === "running" ? (
                            <div class="kai-stages-live" data-testid="kelana-live-stages" aria-live="polite">
                              <div class="kai-stages-head">
                                <strong>Memproses bertahap…</strong>
                                <button type="button" class="kai-link-btn" onClick={() => void handleCancelRun()}>
                                  Batalkan
                                </button>
                              </div>
                              <ol class="kai-stages-list">
                                {msg.stages.map((st) => (
                                  <li key={st.id} data-status={st.status}>
                                    <span class="kai-stage-ico" aria-hidden="true">{stageGlyph(st.status)}</span>
                                    <span>
                                      <strong>{st.label}</strong>
                                      {st.detail && <small> · {st.detail}</small>}
                                    </span>
                                  </li>
                                ))}
                              </ol>
                            </div>
                          ) : (
                            <details class="kai-stages-done" data-testid="kelana-stage-summary">
                              <summary>
                                <span>
                                  {msg.runStatus === "cancelled"
                                    ? "✕ Dibatalkan"
                                    : msg.runStatus === "failed"
                                      ? "✕ Gagal"
                                      : `✓ ${msg.stages.filter((s) => s.status === "done").length} langkah selesai`}
                                  {msg.changeset && msg.changeset.operations.length > 0
                                    ? ` · ${msg.changeset.operations.length} usulan`
                                    : ""}
                                </span>
                                {msg.mode && (
                                  <span class="kai-mode-mini">
                                    {kelanaModeLabel(msg.mode, msg.fallbackReason)}
                                  </span>
                                )}
                              </summary>
                              <ol class="kai-stages-list">
                                {msg.stages.map((st) => (
                                  <li key={st.id} data-status={st.status}>
                                    <span class="kai-stage-ico" aria-hidden="true">{stageGlyph(st.status)}</span>
                                    <span>
                                      <strong>{st.label}</strong>
                                      {st.detail && <small> · {st.detail}</small>}
                                    </span>
                                  </li>
                                ))}
                              </ol>
                            </details>
                          )
                        )}

                        {msg.content && <p class="kai-reply-text">{msg.content}</p>}

                        {/* Compact Step-by-Step Proposal / Diff Cards */}
                        {msg.changeset && (() => {
                          const cs = msg.changeset!;
                          const isSuperseded = Boolean(msg.superseded || cs.supersededAt);
                          const appliedSet = new Set(cs.appliedOpIds ?? []);
                          const skippedSet = new Set(cs.skippedOpIds ?? []);
                          const pendingOps = cs.operations.filter(
                            (o) => !appliedSet.has(o.opId) && !skippedSet.has(o.opId),
                          );
                          const hasMapPins = pendingOps.some((o) => Boolean(o.pointPreview));

                          if (isSuperseded) {
                            return (
                              <details class="kai-superseded" data-testid="kelana-superseded-changeset">
                                <summary>
                                  Digantikan · {cs.operations.length} usulan lama (hanya-baca)
                                </summary>
                                <ul>
                                  {cs.operations.map((op) => (
                                    <li key={op.opId}>
                                      {op.label}
                                      {appliedSet.has(op.opId) ? " · ✓ sudah diterapkan" : ""}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            );
                          }

                          const batchApplyIds = pendingOps.filter((o) => o.kind !== "set_boundary").map((o) => o.opId);
                          const effectiveBatchIds = batchApplyIds.length > 0 ? batchApplyIds : pendingOps.map((o) => o.opId);

                          return (
                            <section
                              class="kai-cs-wrap"
                              data-testid="kelana-edit-diff-list"
                              aria-label="Usulan perubahan bertahap"
                            >
                              {cs.operations.length > 0 && (
                                <div class="kai-cs-head">
                                  <span>
                                    <strong>
                                      {pendingOps.length > 0
                                        ? `${pendingOps.length}/${cs.operations.length} usulan menunggu`
                                        : "Semua usulan selesai"}
                                    </strong>
                                  </span>
                                  <span class="kai-mode-mini" title="Sumber usulan">
                                    {kelanaModeLabel(cs.mode, cs.fallbackReason)}
                                  </span>
                                </div>
                              )}

                              {cs.operations.map((op, idx) => {
                                const isApplied = appliedSet.has(op.opId);
                                const isSkipped = skippedSet.has(op.opId);
                                const missingDeps = op.dependsOnOpIds.filter((dep) => !appliedSet.has(dep));
                                const depNums = missingDeps
                                  .map((dep) => cs.operations.findIndex((o) => o.opId === dep) + 1)
                                  .filter((n) => n > 0);
                                const activeAlt = chosenAlts[op.opId]
                                  ? op.alternatives?.find((a) => a.id === chosenAlts[op.opId])
                                  : op.alternatives?.[0];
                                const activeDiffs = activeAlt?.diffs ?? op.diffs;
                                const opApplyId = lastApplyByOp[op.opId];
                                const defaultExpanded = !isApplied && !isSkipped && cs.operations.length <= 2;

                                if (isSkipped) {
                                  return (
                                    <div key={op.opId} class="kai-op-skipped" data-op-status="skipped" data-op-id={op.opId}>
                                      <span>
                                        {idx + 1}. {op.label} · <em>Dilewati</em>
                                      </span>
                                      {editable && (
                                        <button
                                          type="button"
                                          class="kai-link-btn"
                                          disabled={Boolean(busyOp)}
                                          onClick={() => void handleSkipOp(cs, op.opId, true)}
                                        >
                                          Pulihkan
                                        </button>
                                      )}
                                    </div>
                                  );
                                }

                                return (
                                  <article
                                    key={op.opId}
                                    class="kai-op-card"
                                    data-op-id={op.opId}
                                    data-op-status={isApplied ? "applied" : "pending"}
                                    onMouseEnter={() => !isApplied && state.setHoveredOp(op.opId)}
                                    onMouseLeave={() => state.setHoveredOp(null)}
                                  >
                                    <details open={defaultExpanded}>
                                      <summary class="kai-op-summary">
                                        <span class="kai-op-num">{isApplied ? "✓" : idx + 1}</span>
                                        <span class="kai-op-label">{op.label}</span>
                                        {op.invalidatesProof && !isApplied && (
                                          <span class="kai-ev-pill" data-tone="warn" title="Mereset status cek lapangan">
                                            ▲
                                          </span>
                                        )}
                                      </summary>
                                      <div class="kai-op-body">
                                        <small class="kai-muted">{op.rationale}</small>
                                        {op.invalidatesProof && !isApplied && (
                                          <span class="kai-ev-pill" data-tone="warn">
                                            ▲ Mengubah item ini mereset cek lapangan
                                          </span>
                                        )}
                                        {depNums.length > 0 && !isApplied && (
                                          <span class="kai-ev-pill">
                                            Perlu langkah #{depNums.join(", #")}
                                          </span>
                                        )}
                                        {activeDiffs.length > 0 && (
                                          <div class="kai-diff-list">
                                            {activeDiffs.map((diff, i) => (
                                              <div key={i} class="kai-diff-row">
                                                <strong>{diff.label}</strong>
                                                {diff.before !== "(baru)" && (
                                                  <div class="kai-diff-before">{diff.before}</div>
                                                )}
                                                <div class="kai-diff-after">{diff.after}</div>
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                        {!isApplied && op.alternatives && op.alternatives.length > 1 && (
                                          <div class="kai-filter-row" aria-label={`Alternatif untuk ${op.label}`}>
                                            {op.alternatives.map((alt) => {
                                              const active = (chosenAlts[op.opId] ?? op.alternatives![0].id) === alt.id;
                                              return (
                                                <button
                                                  key={alt.id}
                                                  type="button"
                                                  class="kai-mini-pill"
                                                  aria-pressed={active}
                                                  onClick={() => setChosenAlts((prev) => ({ ...prev, [op.opId]: alt.id }))}
                                                >
                                                  {alt.label}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        )}
                                        <small class="kai-muted">Perlu cek lapangan sebelum publikasi.</small>
                                      </div>
                                    </details>
                                    <div class="kai-op-foot">
                                      {isApplied ? (
                                        <>
                                          <span class="kai-ev-pill" data-tone="ok">✓ Diterapkan</span>
                                          {editable && opApplyId && applyHistory.some((h) => h.applyId === opApplyId && !h.undoneAt) && (
                                            <button
                                              type="button"
                                              class="kai-link-btn"
                                              disabled={Boolean(busyOp)}
                                              onClick={() => void handleUndo(opApplyId)}
                                            >
                                              Urungkan
                                            </button>
                                          )}
                                          {op.jumpTarget && (
                                            <button
                                              type="button"
                                              class="kai-link-btn"
                                              onClick={() => onJump(op.jumpTarget!)}
                                            >
                                              Buka ↗
                                            </button>
                                          )}
                                        </>
                                      ) : editable ? (
                                        <>
                                          <button
                                            type="button"
                                            class="primary kai-sm-btn"
                                            data-apply-op={op.opId}
                                            disabled={Boolean(busyOp)}
                                            onClick={() =>
                                              void handleApplyOps(
                                                cs,
                                                [...missingDeps, op.opId],
                                                `apply:${op.opId}`,
                                                msg,
                                              )
                                            }
                                          >
                                            {busyOp === `apply:${op.opId}`
                                              ? "Menyimpan…"
                                              : missingDeps.length > 0
                                                ? "Terapkan + lokasi"
                                                : "Terapkan"}
                                          </button>
                                          <button
                                            type="button"
                                            class="studio-tool kai-sm-btn"
                                            data-skip-op={op.opId}
                                            disabled={Boolean(busyOp)}
                                            onClick={() => void handleSkipOp(cs, op.opId)}
                                          >
                                            Lewati
                                          </button>
                                          {op.jumpTarget && (
                                            <button
                                              type="button"
                                              class="kai-link-btn"
                                              title={`Lihat ${op.jumpTarget.label}`}
                                              onClick={() => onJump(op.jumpTarget!)}
                                            >
                                              Lihat ↗
                                            </button>
                                          )}
                                        </>
                                      ) : null}
                                    </div>
                                  </article>
                                );
                              })}

                              {editable && pendingOps.length > 1 && (
                                <div class="kai-cs-batch-bar">
                                  <button
                                    type="button"
                                    class="kai-cta-lime kai-batch-btn"
                                    data-testid="kelana-apply-edit-btn"
                                    disabled={Boolean(busyOp)}
                                    onClick={() =>
                                      void handleApplyOps(cs, effectiveBatchIds, `batch:${cs.changesetId}`, msg)
                                    }
                                  >
                                    {busyOp === `batch:${cs.changesetId}`
                                      ? "Menerapkan…"
                                      : `Terapkan semua (${effectiveBatchIds.length})`}
                                  </button>
                                </div>
                              )}

                              {hasMapPins && step !== 2 && (
                                <button
                                  type="button"
                                  class="secondary kai-sm-btn"
                                  onClick={() => void onShowMap()}
                                >
                                  Lihat pratinjau di Peta ↗
                                </button>
                              )}

                              {cs.unresolvedPlaces && cs.unresolvedPlaces.length > 0 && (
                                <div class="kai-unresolved-list">
                                  {cs.unresolvedPlaces.map((place) => (
                                    <div class="studio-ai-unresolved" key={place.clientKey}>
                                      <strong>{place.name}</strong>
                                      <small>
                                        {place.status === "outside_boundary"
                                          ? "Di luar batas permainan."
                                          : "Belum cocok dengan data peta."}
                                      </small>
                                      {editable && (
                                        <button
                                          type="button"
                                          class="secondary kai-sm-btn"
                                          disabled={Boolean(busyOp)}
                                          onClick={() => void onManualPin(place)}
                                        >
                                          Tentukan Pin Manual
                                        </button>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}

                              {cs.attribution?.notice && (
                                <small class="kai-muted">{cs.attribution.notice}</small>
                              )}
                            </section>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                ))}
                {sending && pendingUserText && (
                  <>
                    <div class="kai-msg" data-chat-turn="user" data-testid="kelana-chat-optimistic-user">
                      <div class="kai-bubble-user" style="opacity:0.8;">
                        <p>{pendingUserText}</p>
                      </div>
                    </div>
                    <div class="kai-msg" data-chat-turn="assistant" role="status" aria-live="polite" data-testid="kelana-chat-sending">
                      <div class="kai-bubble-ai kai-bubble-sending">
                        <span class="kai-spinner" aria-hidden="true" />
                        <span>Menyimpan draf &amp; memulai proses…</span>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* ==================== Minimal Bottom Composer (No File Upload) ==================== */}
          <form
            class="studio-ai-compose"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
          >
            {error && (
              <div role="alert" class="rb-errors kai-inline-err" data-testid="kelana-edit-error">
                <span>{error}</span>
                {staleInfo && editable && (
                  <button
                    type="button"
                    class="secondary kai-sm-btn"
                    onClick={() =>
                      void handleSend({
                        prompt: staleInfo.retryPrompt || message || "Perbarui usulan sesuai revisi terbaru.",
                        action: staleInfo.retryAction ?? selectedAction,
                      })
                    }
                  >
                    Buat ulang di r{staleInfo.current ?? currentRevision}
                  </button>
                )}
              </div>
            )}
            {notice && (
              <div role="status" aria-live="polite" aria-atomic="true" class="kai-inline-notice">
                {notice}
              </div>
            )}

            {editable && actionsOpen && (
              <div class="kai-filter-row kai-actions-tray" aria-label="Aksi cepat Kelana AI">
                {QUICK_EDIT_ACTIONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    class="kai-mini-pill"
                    data-edit-action={item.id}
                    aria-pressed={selectedAction === item.id}
                    disabled={isRunning}
                    onClick={() => {
                      setSelectedAction(item.id);
                      setIdeaHints(undefined);
                      setMessage(item.prompt);
                      setActionsOpen(false);
                      composerRef.current?.focus();
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            {(selectedAction !== "custom" || ideaHints?.mode) && editable && (
              <div class="kai-active-tag-row">
                <span class="kai-ev-pill" data-tone="ok">
                  {ideaHints?.mode
                    ? `Ide baru · ${OBSERVATION_PATTERNS.find((p) => p.id === (ideaHints.pattern ?? "see_and_explain"))?.label ?? "Observasi"}`
                    : QUICK_EDIT_ACTIONS.find((a) => a.id === selectedAction)?.label}
                </span>
                <button
                  type="button"
                  class="kai-link-btn"
                  onClick={() => {
                    setSelectedAction("custom");
                    setIdeaHints(undefined);
                  }}
                >
                  Hapus mode
                </button>
              </div>
            )}

            <label class="sr-only" for="st-ai-composer">
              Pesan untuk Kelana AI
            </label>
            <textarea
              ref={composerRef}
              id="st-ai-composer"
              rows={2}
              maxLength={MAX_MESSAGE_CHARS}
              disabled={!editable || lockedDeleted}
              readOnly={isRunning}
              value={message}
              placeholder={
                !editable
                  ? "Versi hanya-baca"
                  : lockedDeleted
                    ? "Mulai chat baru untuk melanjutkan"
                    : effectiveScope === "pack"
                      ? "Tulis instruksi, daftar lokasi, atau minta ide…"
                      : `Instruksi untuk ${activeScopeLabel}…`
              }
              onInput={(e) => setMessage(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
                e.preventDefault();
                void handleSend();
              }}
            />
            {tooLong && <small class="kai-muted">Maksimal 2.000 karakter per pesan.</small>}
            <div class="studio-ai-actions">
              {editable && !lockedDeleted && (
                <button
                  type="button"
                  class="studio-tool kai-sm-btn"
                  data-testid="kelana-quick-actions-btn"
                  aria-expanded={actionsOpen}
                  disabled={isRunning}
                  onClick={() => setActionsOpen((v) => !v)}
                >
                  Aksi cepat ▾
                </button>
              )}
              {isRunning ? (
                <button
                  type="button"
                  class="secondary kai-sm-btn"
                  data-testid="kelana-cancel-run-btn"
                  onClick={() => void handleCancelRun()}
                >
                  Batalkan
                </button>
              ) : (
                <button
                  type="submit"
                  class="primary kai-send-btn"
                  data-testid="kelana-send-btn"
                  disabled={!canSend || tooLong || (!message.trim() && selectedAction === "custom" && !ideaHints?.mode)}
                >
                  Kirim
                </button>
              )}
            </div>
          </form>
        </>
      )}
    </section>
  );
}
