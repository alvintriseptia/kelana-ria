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
  onJump: (target: NonNullable<KelanaReviewFinding["jumpTarget"]>) => void;
  onProposeImprovement: (input: {
    targetIds: string[];
    action: KelanaEditAction;
    prompt: string;
    findingId: string;
  }) => void;
}): JSX.Element {
  const { record, editable, onJump, onProposeImprovement } = props;
  const currentRev = record.revision ?? 1;
  const [review, setReview] = useState<KelanaExperienceReview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterKind, setFilterKind] = useState<"all" | KelanaReviewFindingKind>("all");
  const [activeTab, setActiveTab] = useState<"findings" | "dimensions" | "survey">("findings");

  useEffect(() => {
    let alive = true;
    void kelanaApi.getReview(record.packId, record.version).then((res) => {
      if (alive) setReview(res.review);
    }).catch(() => {});
    return () => { alive = false; };
  }, [record.packId, record.version, currentRev]);

  const handleRun = async (findingIds?: string[]) => {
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
    if (!review) return;
    setError(null);
    try {
      const res = await kelanaApi.updateFinding(review.reviewId, findingId, state);
      setReview(res.review);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan keputusan temuan.");
    }
  };

  const handleToggleSurvey = async (targetId: string, checkKey: string, doneInPlan: boolean) => {
    if (!review) return;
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
    kind === "hard_gate" ? "◆ Gerbang wajib" : kind === "evidence_gap" ? "▲ Celah bukti" : "◇ Saran desain";

  const dimStatusLabel = (status: string) =>
    status === "kuat" ? "✓ Kuat" : status === "perlu_perhatian" ? "▲ Perlu perhatian" : "○ Bukti belum lengkap";

  const dimStatusTone = (status: string) =>
    status === "kuat" ? "ok" : status === "perlu_perhatian" ? "warn" : "neutral";

  return (
    <section class="kai-review-card" data-testid="kelana-experience-review" aria-label="Tinjauan Pengalaman Kelana AI">
      <div class="kai-brief-field-head">
        <div>
          <p class="kai-eyebrow kai-eyebrow-dark">KELANA AI · TINJAUAN PENGALAMAN</p>
          <h4 style="margin:0.1rem 0 0;">Evaluasi Desain &amp; Rencana Survei</h4>
        </div>
        <button
          type="button"
          class="secondary"
          data-testid="kelana-run-review-btn"
          disabled={loading}
          onClick={() => void handleRun()}
        >
          {loading ? "Meninjau…" : review ? "Jalankan Ulang Tinjauan" : "Jalankan Tinjauan Pengalaman"}
        </button>
      </div>

      <p class="kai-privacy-note">
        Terpisah dari gerbang validasi wajib di atas. Tinjauan ini menilai 7 dimensi pengalaman tanpa skor tunggal yang menyesatkan, serta tidak menggantikan cek lapangan atau peninjauan manusia.
      </p>

      {error && <p role="alert" class="rb-errors">{error}</p>}

      {review?.stale && (
        <div class="kai-banner-applied" style="background:#fdf3dc; border-color:#c2872b;" data-testid="kelana-review-stale">
          <span>
            ▲ Draf telah disunting sejak tinjauan terakhir (r{review.draftRevision} → r{review.currentDraftRevision}). Jalankan ulang agar temuan selaras.
          </span>
          <button type="button" class="studio-tool" disabled={loading} onClick={() => void handleRun()}>
            Tinjau ulang
          </button>
        </div>
      )}

      {review && (
        <>
          <div class="kai-ev-badges">
            <span class="rb-badge">{kelanaModeLabel(review.mode, review.fallbackReason)}</span>
            <span class="rb-badge">Revisi ditinjau: r{review.draftRevision}</span>
            {review.privateGuideLocalOnly && <span class="rb-badge">Panduan diproses lokal</span>}
          </div>

          <div class="kai-readiness-strip" data-testid="kelana-readiness-separation">
            <div class="kai-readiness-box" data-ok={review.readinessSeparation.structural.status === "passed" ? "true" : "false"}>
              <small><strong>1. Struktur</strong></small>
              <strong>{review.readinessSeparation.structural.status === "passed" ? "✓ Valid" : `◆ ${review.readinessSeparation.structural.errorCount} error wajib`}</strong>
              <small>{review.readinessSeparation.structural.summary}</small>
            </div>
            <div class="kai-readiness-box" data-ok={review.readinessSeparation.privatePlaytest.eligible ? "true" : "false"}>
              <small><strong>2. Uji Coba Privat</strong></small>
              <strong>{review.readinessSeparation.privatePlaytest.eligible ? "✓ Memenuhi syarat" : "▲ Masih tertahan"}</strong>
              <small>{review.readinessSeparation.privatePlaytest.reasons[0]}</small>
            </div>
            <div class="kai-readiness-box" data-ok={review.readinessSeparation.publishing.eligible ? "true" : "false"}>
              <small><strong>3. Publikasi</strong></small>
              <strong>{review.readinessSeparation.publishing.eligible ? "○ Siap diajukan" : "▲ Gerbang terpisah"}</strong>
              <small>{review.readinessSeparation.publishing.reasons[0]}</small>
            </div>
          </div>

          <div class="kai-chip-row" role="tablist" aria-label="Bagian tinjauan pengalaman">
            <button type="button" role="tab" class="kai-chip" aria-selected={activeTab === "findings"} aria-pressed={activeTab === "findings"} onClick={() => setActiveTab("findings")}>
              Temuan ({review.findings.length})
            </button>
            <button type="button" role="tab" class="kai-chip" aria-selected={activeTab === "dimensions"} aria-pressed={activeTab === "dimensions"} onClick={() => setActiveTab("dimensions")}>
              7 Dimensi
            </button>
            <button type="button" role="tab" class="kai-chip" aria-selected={activeTab === "survey"} aria-pressed={activeTab === "survey"} data-testid="kelana-survey-tab" onClick={() => setActiveTab("survey")}>
              Rencana Survei ({review.surveyPlan.length})
            </button>
          </div>

          {activeTab === "findings" && (
            <div style="display:grid; gap:0.55rem;">
              <div class="kai-chip-row" aria-label="Filter jenis temuan">
                {([
                  ["all", `Semua (${review.findings.length})`],
                  ["hard_gate", `Gerbang wajib (${review.findings.filter((f) => f.kind === "hard_gate").length})`],
                  ["evidence_gap", `Celah bukti (${review.findings.filter((f) => f.kind === "evidence_gap").length})`],
                  ["advisory", `Saran desain (${review.findings.filter((f) => f.kind === "advisory").length})`],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    class="studio-tool"
                    aria-pressed={filterKind === key}
                    onClick={() => setFilterKind(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {filteredFindings.length === 0 ? (
                <p style="margin:0; font-size:0.88rem;">Tidak ada temuan pada filter ini.</p>
              ) : (
                filteredFindings.map((f) => (
                  <article
                    key={f.findingId}
                    class="kai-finding-card"
                    data-kind={f.kind}
                    data-state={f.state}
                    data-finding-id={f.findingId}
                  >
                    <div class="kai-brief-field-head">
                      <strong>{f.title}</strong>
                      <div class="kai-ev-badges">
                        <span class="kai-ev-pill" data-tone={f.kind === "hard_gate" ? "err" : f.kind === "evidence_gap" ? "warn" : "neutral"}>
                          {kindLabel(f.kind)}
                        </span>
                        <span class="kai-ev-pill">Prioritas: {f.priority}</span>
                        <span class="kai-ev-pill">{f.evidenceSource === "deterministic" ? "Deterministik" : "Interpretasi AI"}</span>
                      </div>
                    </div>
                    {f.affectedLabels.length > 0 && (
                      <small><strong>Terdampak:</strong> {f.affectedLabels.slice(0, 5).join(", ")}{f.affectedLabels.length > 5 ? ` (+${f.affectedLabels.length - 5} lainnya)` : ""}</small>
                    )}
                    <p style="margin:0; font-size:0.85rem;"><strong>Bukti teramati:</strong> {f.observedEvidence}</p>
                    <p style="margin:0; font-size:0.84rem;"><strong>Dampak potensial:</strong> {f.possibleImpact}</p>
                    <p style="margin:0; font-size:0.84rem;"><strong>Saran tindakan:</strong> {f.recommendedAction}</p>
                    <small style="color:#4f6457;"><em>Ketidakpastian: {f.uncertainty}</em></small>
                    <div class="kai-chip-row">
                      {f.jumpTarget && (
                        <button
                          type="button"
                          class="studio-tool"
                          data-finding-jump={f.findingId}
                          onClick={() => onJump(f.jumpTarget!)}
                        >
                          {f.jumpTarget.label} →
                        </button>
                      )}
                      {f.canProposeEdit && editable && (
                        <button
                          type="button"
                          class="secondary"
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
                          Usulkan perbaikan AI
                        </button>
                      )}
                      <button
                        type="button"
                        class="studio-tool"
                        disabled={loading}
                        onClick={() => void handleRun([f.findingId])}
                      >
                        Periksa ulang temuan ini
                      </button>
                      {f.kind === "advisory" ? (
                        <>
                          <button
                            type="button"
                            class="studio-tool"
                            data-finding-ack={f.findingId}
                            aria-pressed={f.state === "acknowledged"}
                            onClick={() => void handleFindingDecision(f.findingId, f.state === "acknowledged" ? "open" : "acknowledged")}
                          >
                            {f.state === "acknowledged" ? "✓ Dicatat" : "Catat"}
                          </button>
                          <button
                            type="button"
                            class="studio-tool"
                            data-finding-dismiss={f.findingId}
                            aria-pressed={f.state === "dismissed"}
                            onClick={() => void handleFindingDecision(f.findingId, f.state === "dismissed" ? "open" : "dismissed")}
                          >
                            {f.state === "dismissed" ? "Aktifkan kembali" : "Abaikan saran"}
                          </button>
                        </>
                      ) : (
                        <small style="align-self:center; color:#6b4704;">Wajib diperiksa di draf (tidak dapat diabaikan).</small>
                      )}
                    </div>
                  </article>
                ))
              )}
            </div>
          )}

          {activeTab === "dimensions" && (
            <div class="kai-dim-grid" data-testid="kelana-review-dimensions">
              {review.dimensions.map((dim) => (
                <div key={dim.id} class="kai-dim-card">
                  <div class="kai-brief-field-head">
                    <strong>{dim.label}</strong>
                    <span class="kai-ev-pill" data-tone={dimStatusTone(dim.status)}>{dimStatusLabel(dim.status)}</span>
                  </div>
                  <p style="margin:0; font-size:0.83rem;">{dim.summary}</p>
                  <div class="kai-ev-badges">
                    {dim.metrics.map((m) => (
                      <span key={m.label} class="kai-ev-pill">{m.label}: {m.value}</span>
                    ))}
                  </div>
                  <small style="color:#4f6457;">{dim.uncertainty}</small>
                </div>
              ))}
            </div>
          )}

          {activeTab === "survey" && (
            <div style="display:grid; gap:0.55rem;" data-testid="kelana-survey-plan">
              <p class="kai-privacy-note" style="background:#fdf3dc; border-color:#dfc071;">
                <strong>Perhatian:</strong> {review.surveyDisclaimer}
              </p>
              {review.surveyPlan.map((item) => (
                <div key={item.id} class="kai-cand-card">
                  <div class="kai-brief-field-head">
                    <strong>{item.targetName}</strong>
                    <span class="kai-ev-pill" data-tone={item.alreadyFieldVerified ? "ok" : "warn"}>
                      {item.alreadyFieldVerified ? "✓ Sudah dicek di draf" : "Belum terverifikasi lapangan"}
                    </span>
                  </div>
                  {item.checks.map((c) => (
                    <label key={c.key} style="display:flex; gap:0.45rem; align-items:flex-start; font-size:0.84rem; cursor:pointer;">
                      <input
                        type="checkbox"
                        checked={c.doneInPlan}
                        data-survey-check={`${item.targetId}:${c.key}`}
                        onChange={(e) => void handleToggleSurvey(item.targetId, c.key, e.currentTarget.checked)}
                      />
                      <span>
                        <strong>{c.label}</strong>
                        <br />
                        <small style="color:#4f6457;">Mengapa: {c.why}</small>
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
