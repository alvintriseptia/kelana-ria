import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { isClaimTeamRulebook } from "@kelana-ria/contracts";
import type {
  KelanaApplyHistorySummary,
  KelanaChangeSet,
  KelanaCreationSession,
  KelanaEditAction,
} from "@kelana-ria/contracts";
import { InlineAlert } from "./ui/InlineAlert";
import { isClaimStudioPack, type StudioLibraryRecord } from "./studio-types";
import { KelanaApiError, kelanaApi, kelanaModeLabel } from "./studio-kelana-api";

export type KelanaEditTargetRequest = {
  scope?: "object" | "batch" | "pack";
  targetIds?: string[];
  action?: KelanaEditAction;
  prompt?: string;
  fromFindingId?: string;
  nonce: number;
};

type SelectableItem = {
  id: string;
  label: string;
  detail: string;
  verified: boolean;
};

const QUICK_ACTIONS: Array<{ id: KelanaEditAction; label: string; defaultPrompt: string }> = [
  { id: "improve_observation", label: "Perkuat observasi", defaultPrompt: "Ubah instruksi agar pemain mengamati detail fisik langsung dari ruang publik aman." },
  { id: "alternate_challenge", label: "Alternatif tantangan", defaultPrompt: "Berikan sudut perbandingan atau variasi aktivitas yang berbeda." },
  { id: "simplify", label: "Sederhanakan", defaultPrompt: "Ringkas kalimat agar mudah dibaca cepat di layar ponsel." },
  { id: "adjust_effort", label: "Kurangi durasi upaya", defaultPrompt: "Buat estimasi upaya lebih cepat dan ringan." },
  { id: "fix_trivia", label: "Ubah semua hafalan", defaultPrompt: "Ubah semua soal hafalan jarak jauh menjadi observasi fisik di lokasi." },
  { id: "review_evidence", label: "Cek bukti & akses", defaultPrompt: "Perjelas syarat akses publik aman dan kebutuhan cek lapangan." },
];

function collectTargets(record: StudioLibraryRecord): SelectableItem[] {
  const pack = record.pack;
  if (isClaimTeamRulebook(pack)) {
    return pack.geography.landmarks.map((lm) => ({
      id: lm.id,
      label: lm.name || lm.id,
      detail: lm.challenge?.steps[0]?.prompt?.slice(0, 88) || "Belum ada tantangan",
      verified: lm.fieldVerified === true,
    }));
  }
  if (isClaimStudioPack(pack)) {
    const out: SelectableItem[] = [];
    const nameMap = new Map(pack.geography.landmarks.map((l) => [l.id, l.name]));
    for (const [key, list] of Object.entries(pack.challenges.landmarkChallenges ?? {})) {
      for (const ch of list ?? []) {
        const prompt = "prompt" in ch.payload ? ch.payload.prompt : ch.title;
        out.push({
          id: ch.id,
          label: `${ch.title} · ${nameMap.get(key) ?? key}`,
          detail: String(prompt).slice(0, 88),
          verified: ch.reviewed === true,
        });
      }
    }
    return out;
  }
  const out: SelectableItem[] = [];
  const fams = ["photo", "matching", "measuring", "tentacles"] as const;
  for (const fam of fams) {
    const items = pack.investigationBook.families[fam]?.items ?? [];
    for (const item of items) {
      out.push({
        id: item.id,
        label: `${item.label} (${fam === "photo" ? "Foto" : fam === "matching" ? "Cocokkan" : fam === "measuring" ? "Ukur" : "Tentakel"})`,
        detail: "prompt" in item ? String(item.prompt).slice(0, 88) : item.label,
        verified: "fieldVerified" in item ? item.fieldVerified === true : false,
      });
    }
  }
  return out;
}

export function StudioKelanaEditPanel(props: {
  record: StudioLibraryRecord;
  editable: boolean;
  initialTarget?: KelanaEditTargetRequest | null;
  onDraftUpdated: (record: StudioLibraryRecord, info: { applyId?: string; message: string; fromFindingId?: string }) => Promise<void>;
  onOpenSession?: (sessionId: string) => void;
}): JSX.Element {
  const { record, editable, initialTarget, onDraftUpdated } = props;
  const targets = collectTargets(record);
  const currentRevision = record.revision ?? 1;

  const [scope, setScope] = useState<"object" | "batch" | "pack">("object");
  const [selectedIds, setSelectedIds] = useState<string[]>(() => (targets[0] ? [targets[0].id] : []));
  const [action, setAction] = useState<KelanaEditAction>("improve_observation");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleRevisionInfo, setStaleRevisionInfo] = useState<{ current?: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [changeset, setChangeset] = useState<KelanaChangeSet | null>(null);
  const [checkedOps, setCheckedOps] = useState<Set<string>>(new Set());
  const [chosenAlts, setChosenAlts] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<KelanaApplyHistorySummary[]>([]);
  const [fromFindingId, setFromFindingId] = useState<string | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void kelanaApi.getDraftContext(record.packId, record.version).then((res) => {
      if (active) setHistory(res.applyHistory);
    }).catch(() => {});
    return () => { active = false; };
  }, [record.packId, record.version, currentRevision]);

  useEffect(() => {
    if (!initialTarget) return;
    if (initialTarget.scope) setScope(initialTarget.scope);
    if (initialTarget.targetIds?.length) setSelectedIds(initialTarget.targetIds);
    if (initialTarget.action) setAction(initialTarget.action);
    if (initialTarget.prompt) setPrompt(initialTarget.prompt);
    setFromFindingId(initialTarget.fromFindingId);
    setChangeset(null);
    setError(null);
    setStaleRevisionInfo(null);
  }, [initialTarget?.nonce]);

  const toggleTarget = (id: string) => {
    setSelectedIds((prev) => {
      if (scope === "object") return [id];
      return prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
    });
  };

  const handlePropose = async (overrideAction?: KelanaEditAction, overridePrompt?: string) => {
    if (!editable) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setStaleRevisionInfo(null);
    const chosenAction = overrideAction ?? action;
    const chosenPrompt = (overridePrompt ?? prompt).trim() ||
      QUICK_ACTIONS.find((a) => a.id === chosenAction)?.defaultPrompt ||
      "Perkuat observasi langsung di lokasi.";
    try {
      const targetIds = scope === "pack" ? [] : selectedIds.filter((id) => targets.some((t) => t.id === id));
      const res = await kelanaApi.proposeEdit({
        packId: record.packId,
        version: record.version,
        expectedRevision: currentRevision,
        scope,
        targetIds,
        action: chosenAction,
        prompt: chosenPrompt,
      });
      setChangeset(res.changeset);
      setCheckedOps(new Set(res.changeset.operations.filter((o) => o.selectedByDefault).map((o) => o.opId)));
      setChosenAlts({});
      setNotice(res.changeset.summary);
    } catch (err) {
      if (err instanceof KelanaApiError && err.code === "stale-revision") {
        setStaleRevisionInfo({ current: typeof err.extra.currentRevision === "number" ? err.extra.currentRevision : undefined });
      }
      setError(err instanceof Error ? err.message : "Gagal menyusun usulan edit.");
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    if (!changeset || checkedOps.size === 0) return;
    setBusy(true);
    setError(null);
    setStaleRevisionInfo(null);
    try {
      const idempotencyKey = `edit-${changeset.changesetId}-${currentRevision}`;
      const res = await kelanaApi.applyChangeset(changeset.changesetId, {
        expectedRevision: currentRevision,
        selectedOpIds: [...checkedOps],
        selectedAlternatives: chosenAlts,
        idempotencyKey,
      });
      setChangeset(null);
      setCheckedOps(new Set());
      const invMsg = res.invalidatedProofIds.length
        ? ` Status cek lapangan direset untuk ${res.invalidatedProofIds.length} item yang berubah.`
        : "";
      const msg = `${res.appliedOpIds.length} suntingan diterapkan (revisi r${res.revision}).${invMsg}`;
      setNotice(msg);
      await onDraftUpdated(res.record, { applyId: res.applyId, message: msg, fromFindingId });
      const ctx = await kelanaApi.getDraftContext(record.packId, record.version);
      setHistory(ctx.applyHistory);
    } catch (err) {
      if (err instanceof KelanaApiError && err.code === "stale-revision") {
        setStaleRevisionInfo({ current: typeof err.extra.currentRevision === "number" ? err.extra.currentRevision : undefined });
      }
      setError(err instanceof Error ? err.message : "Gagal menerapkan perubahan.");
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async (applyId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await kelanaApi.undoApply({ applyId, expectedRevision: currentRevision });
      const msg = `Penerapan AI diurungkan (${res.restoredCount} item dipulihkan ke r${res.revision}); suntingan manual lain tetap aman.`;
      setNotice(msg);
      await onDraftUpdated(res.record, { message: msg });
      const ctx = await kelanaApi.getDraftContext(record.packId, record.version);
      setHistory(ctx.applyHistory);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tidak dapat mengurungkan perubahan.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="kai-edit-panel" data-testid="kelana-edit-panel">
      <div class="kai-brief-field-head">
        <strong>Sunting Terarah &amp; Batch</strong>
        <span class="rb-badge" data-testid="kelana-draft-revision">Revisi r{currentRevision}</span>
      </div>
      <p class="kai-privacy-note">
        AI hanya mengusulkan diff terstruktur pada field yang dipilih. Kunci jawaban tidak dikirim ke penyedia luar, dan perubahan pada item terverifikasi akan mereset status cek lapangan.
      </p>

      {!editable && (
        <InlineAlert tone="warn" message="Versi ini sedang diajukan/terbit (hanya-baca). Buat versi baru untuk menyunting." />
      )}

      <div class="kai-chip-row" role="group" aria-label="Cakupan penyuntingan">
        {([
          ["object", "Objek terpilih (1)"],
          ["batch", `Batch (${selectedIds.length})`],
          ["pack", "Seluruh paket"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            class="kai-chip"
            aria-pressed={scope === key}
            disabled={busy || !editable}
            data-edit-scope={key}
            onClick={() => {
              setScope(key);
              if (key === "object" && selectedIds.length > 1) setSelectedIds([selectedIds[0]]);
              if (key === "batch" && selectedIds.length === 0 && targets.length > 0) {
                setSelectedIds(targets.slice(0, 3).map((t) => t.id));
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {scope !== "pack" && (
        <div class="kai-card" style="padding:0.65rem; gap:0.4rem;">
          <div class="kai-brief-field-head">
            <small><strong>{scope === "object" ? "Pilih 1 objek:" : "Pilih beberapa objek untuk edit batch:"}</strong></small>
            {scope === "batch" && targets.length > 1 && (
              <button
                type="button"
                class="studio-tool"
                disabled={busy || !editable}
                onClick={() =>
                  setSelectedIds(selectedIds.length === targets.length ? [targets[0].id] : targets.map((t) => t.id))
                }
              >
                {selectedIds.length === targets.length ? "Sisakan 1" : `Pilih semua (${targets.length})`}
              </button>
            )}
          </div>
          {targets.length === 0 ? (
            <small>Belum ada landmark atau pertanyaan yang bisa disunting.</small>
          ) : (
            <div style="display:grid; gap:0.25rem; max-height:150px; overflow-y:auto;">
              {targets.map((item) => (
                <label key={item.id} class="studio-ai-proposal" style="margin:0; padding:0.35rem 0.45rem;">
                  <input
                    type={scope === "object" ? "radio" : "checkbox"}
                    name="kelana-edit-target"
                    data-edit-target={item.id}
                    checked={selectedIds.includes(item.id)}
                    disabled={busy || !editable}
                    onChange={() => toggleTarget(item.id)}
                  />
                  <span>
                    <strong>{item.label}</strong>{" "}
                    {item.verified && <span class="kai-ev-pill" data-tone="ok">✓ Terverifikasi</span>}
                    <small>{item.detail}</small>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      <div class="kai-chip-row" aria-label="Aksi cepat">
        {QUICK_ACTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            class="kai-chip"
            aria-pressed={action === item.id}
            disabled={busy || !editable}
            data-edit-action={item.id}
            onClick={() => {
              setAction(item.id);
              setPrompt(item.defaultPrompt);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <label class="rb-field">
        <span>Instruksi perubahan</span>
        <textarea
          id="kai-edit-prompt"
          rows={2}
          maxLength={1000}
          disabled={busy || !editable}
          value={prompt}
          placeholder="Contoh: Ubah tantangan terpilih agar pemain harus mengamati detail fisik..."
          onInput={(e) => setPrompt(e.currentTarget.value)}
        />
      </label>

      <button
        type="button"
        class="primary"
        data-testid="kelana-propose-edit-btn"
        disabled={busy || !editable || targets.length === 0 || (scope !== "pack" && selectedIds.length === 0 && action !== "fix_trivia")}
        onClick={() => void handlePropose()}
      >
        {busy ? "Menyusun usulan…" : "Buat Usulan & Diff"}
      </button>

      {error && (
        <div role="alert" class="rb-errors" data-testid="kelana-edit-error">
          {error}
          {staleRevisionInfo && (
            <div style="margin-top:0.4rem;">
              <button type="button" class="secondary" onClick={() => void handlePropose()}>
                Buat ulang usulan pada r{staleRevisionInfo.current ?? currentRevision}
              </button>
            </div>
          )}
        </div>
      )}
      {notice && <p role="status" aria-live="polite" style="margin:0; font-size:0.84rem; color:#104a40;">{notice}</p>}

      {changeset && (
        <section class="kai-card" style="padding:0.75rem;" data-testid="kelana-edit-diff-list" aria-label="Pratinjau diff perubahan">
          <div class="kai-brief-field-head">
            <strong>Pratinjau Diff ({changeset.operations.length})</strong>
            <span class="rb-badge">{kelanaModeLabel(changeset.mode, changeset.fallbackReason)}</span>
          </div>
          {changeset.operations.map((op) => {
            const activeAlt = chosenAlts[op.opId]
              ? op.alternatives?.find((a) => a.id === chosenAlts[op.opId])
              : op.alternatives?.[0];
            const activeDiffs = activeAlt?.diffs ?? op.diffs;
            return (
              <div key={op.opId} class="kai-cand-card" data-selected={checkedOps.has(op.opId) ? "true" : "false"}>
                <label style="display:flex; gap:0.45rem; align-items:flex-start; cursor:pointer;">
                  <input
                    type="checkbox"
                    data-edit-op={op.opId}
                    checked={checkedOps.has(op.opId)}
                    disabled={busy}
                    onChange={(e) => {
                      const next = new Set(checkedOps);
                      if (e.currentTarget.checked) next.add(op.opId);
                      else next.delete(op.opId);
                      setCheckedOps(next);
                    }}
                  />
                  <span>
                    <strong>{op.label}</strong>
                    <br />
                    <small>{op.rationale}</small>
                  </span>
                </label>
                {op.invalidatesProof && (
                  <span class="kai-ev-pill" data-tone="warn">▲ Mengubah item ini membatalkan status cek lapangan</span>
                )}
                <div class="kai-diff-list">
                  {activeDiffs.map((diff, i) => (
                    <div key={i} class="kai-diff-row">
                      <strong>{diff.label}</strong>
                      <div class="kai-diff-before">Sebelum: {diff.before}</div>
                      <div class="kai-diff-after">Sesudah: {diff.after}</div>
                    </div>
                  ))}
                </div>
                {op.alternatives && op.alternatives.length > 1 && (
                  <div class="kai-chip-row" aria-label={`Alternatif untuk ${op.label}`}>
                    {op.alternatives.map((alt) => {
                      const active = (chosenAlts[op.opId] ?? op.alternatives![0].id) === alt.id;
                      return (
                        <button
                          key={alt.id}
                          type="button"
                          class="kai-chip"
                          aria-pressed={active}
                          onClick={() => setChosenAlts((prev) => ({ ...prev, [op.opId]: alt.id }))}
                        >
                          {alt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          <button
            type="button"
            class="kai-cta-lime"
            data-testid="kelana-apply-edit-btn"
            disabled={busy || checkedOps.size === 0}
            onClick={() => void handleApply()}
          >
            Terapkan {checkedOps.size} Perubahan ke Draf
          </button>
        </section>
      )}

      {history.length > 0 && (
        <details class="studio-ai-shelf" data-testid="kelana-undo-history">
          <summary>Riwayat penerapan AI ({history.filter((h) => !h.undoneAt).length} aktif)</summary>
          <ul>
            {history.slice(0, 6).map((item) => (
              <li key={item.applyId}>
                <span>
                  <strong>r{item.appliedRevision}</strong> · {item.summary}
                  <small>{item.undoneAt ? " · Sudah diurungkan" : ` · ${item.appliedCount} item`}</small>
                </span>
                {!item.undoneAt && editable && (
                  <button
                    type="button"
                    class="studio-tool"
                    data-undo-apply={item.applyId}
                    disabled={busy}
                    onClick={() => void handleUndo(item.applyId)}
                  >
                    Urungkan
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function StudioKelanaMemoryPanel(props: {
  session: KelanaCreationSession | null;
  onOpenSession?: (sessionId: string) => void;
}): JSX.Element {
  const { session, onOpenSession } = props;
  if (!session) {
    return (
      <div class="kai-edit-panel">
        <p style="margin:0; font-size:0.86rem;">
          Draf ini belum tertaut ke sesi Living Brief / Rencana Kelana AI. Kamu tetap dapat memakai tab <strong>Obrolan</strong>, <strong>Sunting Terarah</strong>, dan <strong>Tinjauan Pengalaman</strong> di Langkah 4.
        </p>
      </div>
    );
  }
  return (
    <div class="kai-edit-panel" data-testid="kelana-memory-panel">
      <div class="kai-brief-field-head">
        <strong>Memori Kreatif Draf</strong>
        <span class="rb-badge">Brief r{session.brief.briefRevision}</span>
      </div>
      <div class="kai-card" style="padding:0.65rem; gap:0.35rem;">
        <small><strong>Kawasan:</strong> {session.brief.areaLabel.value}</small>
        <small><strong>Audiens:</strong> {session.brief.audience.value}</small>
        <small><strong>Tema:</strong> {session.brief.themeDirection.value || "Belum dipilih"}</small>
        <small><strong>Durasi &amp; tim:</strong> {session.brief.durationMinutes.value} mnt · {session.brief.teamCount.value} tim</small>
      </div>
      {session.plan && (
        <div class="kai-card" style="padding:0.65rem; gap:0.35rem;">
          <strong>{session.plan.title} (Rencana v{session.plan.planVersion})</strong>
          <small>{session.plan.experienceObjective.summary}</small>
          <small>
            <strong>Tema non-linear:</strong> {session.plan.narrativeThemes.map((t) => t.name).join(" · ")}
          </small>
          <span class="kai-ev-pill" data-tone={session.plan.status === "approved" ? "ok" : "warn"}>
            {session.plan.status === "approved" ? "✓ Disetujui" : "Perlu persetujuan ulang"}
          </span>
        </div>
      )}
      {onOpenSession && (
        <button type="button" class="secondary" onClick={() => onOpenSession(session.sessionId)}>
          Buka Sesi &amp; Perluas Batch di Kelana AI
        </button>
      )}
    </div>
  );
}
