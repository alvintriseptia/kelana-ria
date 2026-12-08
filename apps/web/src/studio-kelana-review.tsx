import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import type {
  KelanaEditAction,
  KelanaExperienceReview,
  KelanaReviewFinding,
  KelanaReviewFindingKind,
} from "@kelana-ria/contracts";
import type { StudioLibraryRecord } from "./studio-types";
import { kelanaApi, kelanaModeLabel } from "./studio-kelana-api";

export function StudioKelanaReviewPanel(props: {
  record: StudioLibraryRecord;
  editable: boolean;
  compact?: boolean;
  onJump: (target: NonNullable<KelanaReviewFinding["jumpTarget"]>) => void;
  onProposeImprovement: (input: {
    targetIds: string[];
    action: KelanaEditAction;
    prompt: string;
    findingId: string;
  }) => void;
}): JSX.Element {
  const { record, editable, compact = false, onJump, onProposeImprovement } = props;
  const currentRev = record.revision ?? 1;
  const [review, setReview] = useState<KelanaExperienceReview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterKind, setFilterKind] = useState<"all" | KelanaReviewFindingKind>("all");
  const [activeTab, setActiveTab] = useState<"findings" | "dimensions" | "survey">("findings");

  useEffect(() => {
    let alive = true;
    setError(null);
    void kelanaApi
      .getReview(record.packId, record.version)
      .then((res) => {
        if (alive) setReview(res.review);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [record.packId, record.version, currentRev]);

  const handleRun = async (findingIds?: string[]) => {
    if (!editable) return;
    setLoading(true);
    setError(null);
    try {
      const res = await kelanaApi.runReview({
        packId: record.packId,
        version: record.version,
        ...(findingIds?.length ? { findingIds } : {}),
      });
      setReview(res.review);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menjalankan tinjauan pengalaman.");
    } finally {
      setLoading(false);
    }
  };

  const handleFindingDecision = async (findingId: string, state: "open" | "acknowledged" | "dismissed") => {
    if (!review || !editable) return;
    setError(null);
    try {
      const res = await kelanaApi.updateFinding(review.reviewId, findingId, state);
      setReview(res.review);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan keputusan temuan.");
    }
  };

  const handleToggleSurvey = async (targetId: string, checkKey: string, doneInPlan: boolean) => {
    if (!review || !editable) return;
    setError(null);
    try {
      const res = await kelanaApi.updateSurveyCheck(review.reviewId, targetId, checkKey, doneInPlan);
      setReview(res.review);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui checklist rencana survei.");
    }
  };

  const filteredFindings = review
    ? review.findings.filter((f) => filterKind === "all" || f.kind === filterKind)
    : [];

  const kindLabel = (kind: KelanaReviewFindingKind) =>
    kind === "hard_gate" ? "◆ Wajib" : kind === "evidence_gap" ? "▲ Bukti" : "◇ Saran";

  const dimStatusLabel = (status: string) =>
    status === "kuat" ? "✓ Kuat" : status === "perlu_perhatian" ? "▲ Perhatian" : "○ Bukti kurang";

  const dimStatusTone = (status: string) =>
    status === "kuat" ? "ok" : status === "perlu_perhatian" ? "warn" : "neutral";

  return (
    <section
      class={compact ? "kai-review-sidebar" : "kai-review-card"}
      data-testid="kelana-experience-review"
      data-compact={compact ? "true" : "false"}
      aria-label="Tinjauan Pengalaman Kelana AI"
    >
      <div class="kai-review-top">
        <div class="kai-review-title-copy">
          <strong>Tinjauan Pengalaman</strong>
          <small>Saran 7 dimensi &amp; rencana survei · terpisah dari gerbang wajib Langkah 4.</small>
        </div>
        {editable && (
          <button
            type="button"
            class="primary kai-review-run-btn"
            data-testid="kelana-run-review-btn"
            disabled={loading}
            onClick={() => void handleRun()}
          >
            {loading ? "Meninjau…" : review ? "Tinjau ulang" : "Jalankan tinjauan"}
          </button>
        )}
      </div>

      {!editable && !review && (
        <p class="kai-empty-note">Belum ada hasil tinjauan tersimpan untuk versi hanya-baca ini.</p>
      )}

      {error && (
        <p role="alert" class="rb-errors">
          {error}
        </p>
      )}

      {review?.stale && (
        <div class="kai-stale-bar" data-testid="kelana-review-stale" role="status">
          <span>
            ▲ Draf berubah (r{review.draftRevision} → r{review.currentDraftRevision}).
          </span>
          {editable && (
            <button type="button" class="studio-tool" disabled={loading} onClick={() => void handleRun()}>
              Perbarui
            </button>
          )}
        </div>
      )}

      {!review && editable && (
        <div class="kai-starter-box">
          <p>Evaluasi keselarasan tema, kualitas observasi, variasi aktivitas, ritme, dan daftar cek lapangan tanpa skor tunggal yang menyesatkan.</p>
        </div>
      )}

      {review && (
        <>
          <div class="kai-ev-badges">
            <span class="rb-badge">{kelanaModeLabel(review.mode, review.fallbackReason)}</span>
            <span class="rb-badge">r{review.draftRevision}</span>
          </div>

          <div class={compact ? "kai-readiness-compact" : "kai-readiness-strip"} data-testid="kelana-readiness-separation">
            <div class="kai-readiness-box" data-ok={review.readinessSeparation.structural.status === "passed" ? "true" : "false"}>
              <div class="kai-readiness-row">
                <small>1. Struktur</small>
                <strong>
                  {review.readinessSeparation.structural.status === "passed"
                    ? "✓ Valid"
                    : `◆ ${review.readinessSeparation.structural.errorCount} wajib`}
                </strong>
              </div>
              <small class="kai-muted">{review.readinessSeparation.structural.summary}</small>
            </div>
            <div class="kai-readiness-box" data-ok={review.readinessSeparation.privatePlaytest.eligible ? "true" : "false"}>
              <div class="kai-readiness-row">
                <small>2. Uji Coba Privat</small>
                <strong>{review.readinessSeparation.privatePlaytest.eligible ? "✓ Siap" : "▲ Masih tertahan"}</strong>
              </div>
              <small class="kai-muted">{review.readinessSeparation.privatePlaytest.reasons[0]}</small>
            </div>
            <div class="kai-readiness-box" data-ok={review.readinessSeparation.publishing.eligible ? "true" : "false"}>
              <div class="kai-readiness-row">
                <small>3. Publikasi</small>
                <strong>{review.readinessSeparation.publishing.eligible ? "○ Siap diajukan" : "▲ Terpisah"}</strong>
              </div>
              <small class="kai-muted">{review.readinessSeparation.publishing.reasons[0]}</small>
            </div>
          </div>

          <div class="kai-subtabs" role="tablist" aria-label="Bagian tinjauan pengalaman">
            <button
              type="button"
              role="tab"
              class="kai-subtab"
              aria-selected={activeTab === "findings"}
              onClick={() => setActiveTab("findings")}
            >
              Temuan ({review.findings.length})
            </button>
            <button
              type="button"
              role="tab"
              class="kai-subtab"
              aria-selected={activeTab === "dimensions"}
              onClick={() => setActiveTab("dimensions")}
            >
              7 Dimensi
            </button>
            <button
              type="button"
              role="tab"
              class="kai-subtab"
              aria-selected={activeTab === "survey"}
              data-testid="kelana-survey-tab"
              onClick={() => setActiveTab("survey")}
            >
              Survei ({review.surveyPlan.length})
            </button>
          </div>

          {activeTab === "findings" && (
            <div class="kai-review-list">
              <div class="kai-filter-row" aria-label="Filter jenis temuan">
                {([
                  ["all", `Semua (${review.findings.length})`],
                  ["hard_gate", `Wajib (${review.findings.filter((f) => f.kind === "hard_gate").length})`],
                  ["evidence_gap", `Bukti (${review.findings.filter((f) => f.kind === "evidence_gap").length})`],
                  ["advisory", `Saran (${review.findings.filter((f) => f.kind === "advisory").length})`],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    class="kai-mini-pill"
                    aria-pressed={filterKind === key}
                    onClick={() => setFilterKind(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {filteredFindings.length === 0 ? (
                <p class="kai-empty-note">Tidak ada temuan pada filter ini.</p>
              ) : (
                filteredFindings.map((f, idx) => (
                  <details
                    key={f.findingId}
                    class="kai-finding-compact"
                    data-kind={f.kind}
                    data-state={f.state}
                    data-finding-id={f.findingId}
                    open={idx < 2}
                  >
                    <summary>
                      <span
                        class="kai-ev-pill"
                        data-tone={f.kind === "hard_gate" ? "err" : f.kind === "evidence_gap" ? "warn" : "neutral"}
                      >
                        {kindLabel(f.kind)}
                      </span>
                      <span class="kai-finding-title">{f.title}</span>
                    </summary>
                    <div class="kai-finding-body">
                      <div class="kai-ev-badges">
                        <span class="kai-ev-pill">Prioritas: {f.priority}</span>
                        <span class="kai-ev-pill">{f.evidenceSource === "deterministic" ? "Deterministik" : "AI"}</span>
                        {f.state !== "open" && <span class="kai-ev-pill">{f.state === "acknowledged" ? "Dicatat" : "Diabaikan"}</span>}
                      </div>
                      {f.affectedLabels.length > 0 && (
                        <small>
                          <strong>Terdampak:</strong> {f.affectedLabels.slice(0, 4).join(", ")}
                          {f.affectedLabels.length > 4 ? ` (+${f.affectedLabels.length - 4})` : ""}
                        </small>
                      )}
                      <p>{f.observedEvidence}</p>
                      <p class="kai-muted">
                        <strong>Saran:</strong> {f.recommendedAction}
                      </p>
                      <small class="kai-muted">
                        <em>{f.uncertainty}</em>
                      </small>
                      <div class="kai-card-actions">
                        {f.canProposeEdit && editable && (
                          <button
                            type="button"
                            class="primary kai-sm-btn"
                            data-finding-improve={f.findingId}
                            onClick={() =>
                              onProposeImprovement({
                                targetIds: f.affectedIds,
                                action: f.suggestedEditAction ?? "improve_observation",
                                prompt: f.suggestedEditPrompt ?? f.recommendedAction,
                                findingId: f.findingId,
                              })
                            }
                          >
                            ✦ Perbaiki di Chat
                          </button>
                        )}
                        {f.jumpTarget && (
                          <button
                            type="button"
                            class="secondary kai-sm-btn"
                            data-finding-jump={f.findingId}
                            onClick={() => onJump(f.jumpTarget!)}
                          >
                            {f.jumpTarget.label} ↗
                          </button>
                        )}
                        {editable && (
                          <button
                            type="button"
                            class="studio-tool kai-sm-btn"
                            disabled={loading}
                            onClick={() => void handleRun([f.findingId])}
                          >
                            Cek ulang
                          </button>
                        )}
                        {editable && f.kind === "advisory" && (
                          <>
                            <button
                              type="button"
                              class="studio-tool kai-sm-btn"
                              data-finding-ack={f.findingId}
                              aria-pressed={f.state === "acknowledged"}
                              onClick={() =>
                                void handleFindingDecision(f.findingId, f.state === "acknowledged" ? "open" : "acknowledged")
                              }
                            >
                              {f.state === "acknowledged" ? "✓ Dicatat" : "Catat"}
                            </button>
                            <button
                              type="button"
                              class="studio-tool kai-sm-btn"
                              data-finding-dismiss={f.findingId}
                              aria-pressed={f.state === "dismissed"}
                              onClick={() =>
                                void handleFindingDecision(f.findingId, f.state === "dismissed" ? "open" : "dismissed")
                              }
                            >
                              {f.state === "dismissed" ? "Aktifkan" : "Abaikan"}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </details>
                ))
              )}
            </div>
          )}

          {activeTab === "dimensions" && (
            <div class="kai-review-list" data-testid="kelana-review-dimensions">
              {review.dimensions.map((dim) => (
                <details key={dim.id} class="kai-finding-compact">
                  <summary>
                    <span class="kai-ev-pill" data-tone={dimStatusTone(dim.status)}>
                      {dimStatusLabel(dim.status)}
                    </span>
                    <span class="kai-finding-title">{dim.label}</span>
                  </summary>
                  <div class="kai-finding-body">
                    <p>{dim.summary}</p>
                    <div class="kai-ev-badges">
                      {dim.metrics.map((m) => (
                        <span key={m.label} class="kai-ev-pill">
                          {m.label}: {m.value}
                        </span>
                      ))}
                    </div>
                    <small class="kai-muted">{dim.uncertainty}</small>
                  </div>
                </details>
              ))}
            </div>
          )}

          {activeTab === "survey" && (
            <div class="kai-review-list" data-testid="kelana-survey-plan">
              <p class="kai-privacy-note" style="background:#fdf3dc; border-color:#dfc071;">
                <strong>Catatan:</strong> {review.surveyDisclaimer}
              </p>
              {review.surveyPlan.map((item) => (
                <div key={item.id} class="kai-cand-card">
                  <div class="kai-brief-field-head">
                    <strong style="font-size:0.84rem;">{item.targetName}</strong>
                    <span class="kai-ev-pill" data-tone={item.alreadyFieldVerified ? "ok" : "warn"}>
                      {item.alreadyFieldVerified ? "✓ Sudah dicek" : "Belum terverifikasi lapangan"}
                    </span>
                  </div>
                  {item.checks.map((c) => (
                    <label key={c.key} class="kai-survey-check">
                      <input
                        type="checkbox"
                        checked={c.doneInPlan}
                        disabled={!editable}
                        data-survey-check={`${item.targetId}:${c.key}`}
                        onChange={(e) => void handleToggleSurvey(item.targetId, c.key, e.currentTarget.checked)}
                      />
                      <span>
                        <strong>{c.label}</strong>
                        <small>{c.why}</small>
                      </span>
                    </label>
                  ))}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
