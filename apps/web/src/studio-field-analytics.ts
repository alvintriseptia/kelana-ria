import type { FieldAnalyticsSample, FieldExperienceAnalytics, FieldExperienceGameplayCounts } from "@kelana-ria/contracts";
import { escapeText } from "./escape-text";
import { fieldFeedbackReasons, surveyQuestions } from "./field-feedback-copy";
import { fetchApiJson } from "./player-errors";

const percent = new Intl.NumberFormat("id-ID", { style: "percent", maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat("id-ID");
const outcomes = { completed: "Selesai", "time-limit": "Batas waktu", abandoned: "Ditinggalkan", canceled: "Dibatalkan" } as const;
const checkInLabels = { start: "Titik awal", landmark: "Landmark", regroup: "Titik kumpul", "seek-position": "Posisi pencari" } as const;
const errorLabels = { "gps-denied": "Izin GPS ditolak", "gps-unavailable": "GPS tidak tersedia", "gps-timeout": "GPS terlalu lama", connection: "Koneksi" } as const;

function stateText(state: string, minimum: number) {
  switch (state) {
    case "in-progress": return "Ringkasan terbuka setelah penyelenggara menghentikan uji.";
    case "insufficient-cohort": return `Tersembunyi sampai ada data dari ${minimum} peserta berbeda.`;
    case "not-collected": return "Uji ini dibuat sebelum pencatatan aktivitas tersedia.";
    case "unavailable-context": return "Catatan lama tersedia di ringkasan uji tanpa rincian per landmark.";
    case "deleted": return "Catatan aktivitas uji ini sudah dihapus.";
    case "unavailable": return "Data belum bisa dimuat.";
    case "unsupported": return "Hide & Seek mencatat check-in dan petunjuk tanpa rincian lokasi persembunyian.";
    default: return "Belum ada data.";
  }
}

function empty(state: string, minimum: number) {
  return `<p class="studio-analytics-state">${stateText(state, minimum)}</p>`;
}

function duration(meanMs: number, sampleCount: number) {
  const seconds = Math.round(meanMs / 1_000);
  const reading = seconds >= 60 ? `${decimal.format(seconds / 60)} menit` : `${integer.format(seconds)} detik`;
  return `${reading} <small>dari ${integer.format(sampleCount)} sesi</small>`;
}

function ratio(numerator: number, denominator: number) {
  return `${integer.format(numerator)}/${integer.format(denominator)}`;
}

function fillRatio(numerator: number, denominator: number) {
  if (!denominator) return "Belum ada percobaan";
  return `${ratio(numerator, denominator)} <small>· ${percent.format(numerator / denominator)}</small>`;
}

function renderGameplay(report: FieldExperienceAnalytics) {
  const { gameplay, surveys, minimumCohort, format } = report;
  const enjoyment = surveys.state === "available" ? surveys.enjoyment : surveys;
  const rating = enjoyment.state === "available"
    ? `${decimal.format(enjoyment.values.mean)}/5 <small>${integer.format(enjoyment.values.answered)} jawaban · ${integer.format(enjoyment.values.skipped)} dilewati</small>`
    : stateText(enjoyment.state, minimumCohort);
  if (gameplay.state !== "available") {
    return `${empty(gameplay.state, minimumCohort)}
      ${enjoyment.state === "available" ? `<dl><div><dt>Keseruan menurut peserta</dt><dd>${rating}</dd></div></dl>` : ""}`;
  }
  const counts = gameplay.counts;
  const { numerator, denominator } = counts.completion;
  return `<dl class="studio-analytics-quality">
    <div><dt>Sesi selesai</dt><dd>${denominator ? fillRatio(numerator, denominator) : "Belum ada sesi dimulai"}</dd></div>
    <div><dt>Rata-rata durasi</dt><dd>${counts.duration.meanMs === null ? "Belum ada sesi berakhir" : duration(counts.duration.meanMs, counts.duration.sampleCount)}</dd></div>
    <div><dt>Keseruan menurut peserta</dt><dd>${rating}</dd></div>
  </dl>
  <p class="studio-analytics-state">${format === "claim-the-city" ? "Batas waktu normal Claim dihitung sebagai selesai. " : "Batas waktu Hide & Seek dihitung sebagai belum tuntas. "}Sesi yang dibatalkan sebelum mulai tercatat di hasil akhir.</p>
  <ul class="studio-analytics-outcomes" aria-label="Hasil akhir sesi">
    ${Object.entries(outcomes).map(([key, label]) => `<li><strong>${integer.format(counts.sessionsEnded[key as keyof typeof outcomes])}</strong> ${label}</li>`).join("")}
  </ul>`;
}

function surveyAnswer(value: FieldAnalyticsSample<{ yes: number; no: number; skipped: number }>, minimum: number) {
  if (value.state !== "available") return stateText(value.state, minimum);
  const { yes, no, skipped } = value.values;
  return `${ratio(yes, yes + no)} Ya <small>· ${integer.format(no)} Tidak · ${integer.format(skipped)} dilewati</small>`;
}

function renderExploration(report: FieldExperienceAnalytics) {
  const { surveys, minimumCohort } = report;
  if (surveys.state !== "available") return empty(surveys.state, minimumCohort);
  return `<p><strong>${percent.format(surveys.responseRate)}</strong> respons ·
    ${ratio(surveys.distinctRespondents, surveys.eligibleParticipants)} peserta · ${integer.format(surveys.submittedSurveys)} survei</p>
    <dl class="studio-analytics-lines">
      ${Object.entries(surveyQuestions).map(([key, label]) => `<div><dt>${label}</dt><dd>${
        surveyAnswer(surveys.exploration[key as keyof typeof surveyQuestions], minimumCohort)}</dd></div>`).join("")}
    </dl>`;
}

function renderOperations(report: FieldExperienceAnalytics) {
  const { gameplay, reports, landmarks, minimumCohort, format } = report;
  const checks = gameplay.state === "available" ? renderDeviceChecks(gameplay.counts, format) : empty(gameplay.state, minimumCohort);
  const reportTags = reports.state === "available"
    ? `<p>${integer.format(reports.publishedReports)} laporan pada kategori yang ditampilkan. Jenis dengan kurang dari ${minimumCohort} pelapor tetap tersembunyi.</p>
       <dl class="studio-analytics-lines">${Object.entries(reports.byReason).map(([key, count]) => `<div><dt>${
         fieldFeedbackReasons[key as keyof typeof fieldFeedbackReasons]}</dt><dd>${integer.format(count)}</dd></div>`).join("")}</dl>`
    : empty(reports.state, minimumCohort);
  const landmarkRows = landmarks.state === "available" ? `<p class="studio-analytics-state">Rincian mengikuti jumlah peserta dan cakupan catatan.</p>
  <dl class="studio-analytics-lines">
    ${landmarks.values.map(({ name, checkIns, challengeStarts, challengeResults }) => `<div><dt>${escapeText(name)}</dt><dd>
      ${checkIns ? `<span>Check-in terverifikasi ${fillRatio(checkIns.verified, checkIns.verified + checkIns.rejected)}</span>` : ""}
      ${challengeStarts !== undefined ? `<span>${integer.format(challengeStarts)} tantangan dimulai</span>` : ""}
      ${challengeResults ? `<span>${challengeResults.completed + challengeResults.rejected
        ? `Tantangan berhasil ${fillRatio(challengeResults.completed, challengeResults.completed + challengeResults.rejected)}`
        : "Belum ada tantangan berakhir"}</span>` : ""}
    </dd></div>`).join("")}</dl>`
    : empty(landmarks.state, minimumCohort);
  return `${checks}
    <details class="studio-analytics-fold"><summary>Jenis laporan peserta</summary>${reportTags}</details>
    <details class="studio-analytics-fold"><summary>Titik dan tantangan</summary>${landmarkRows}</details>`;
}

function renderDeviceChecks(counts: FieldExperienceGameplayCounts, format: FieldExperienceAnalytics["format"]) {
  const kinds = format === "claim-the-city" ? ["start", "landmark"] as const : ["start", "regroup", "seek-position"] as const;
  return `<dl class="studio-analytics-lines" aria-label="Check-in terverifikasi dari percobaan">
    ${kinds.map(kind => {
      const { verified, rejected } = counts.checkIns[kind];
      const value = verified + rejected ? `${fillRatio(verified, verified + rejected)} <small>terverifikasi</small>` : "Belum ada check-in";
      return `<div><dt>${checkInLabels[kind]}</dt><dd>${value}</dd></div>`;
    }).join("")}
  </dl>
  <details class="studio-analytics-fold"><summary>Gangguan GPS dan koneksi</summary>
    <dl class="studio-analytics-lines">${Object.entries(errorLabels).map(([key, label]) => {
      const code = key as keyof typeof errorLabels;
      return `<div><dt>${label}</dt><dd>${integer.format(counts.technicalErrors.server[code])} tercatat server · ${
        integer.format(counts.technicalErrors.client[code])} dilaporkan perangkat</dd></div>`;
    }).join("")}</dl>
  </details>`;
}

function renderAnalytics(report: FieldExperienceAnalytics) {
  const shareable = report.gameplay.state === "available" || report.surveys.state === "available" || report.reports.state === "available";
  return `<article class="studio-analytics" aria-label="Analitik uji lapangan" data-testid="studio-field-analytics">
    <header class="studio-analytics-header">
      <p>Draf versi ${report.packVersion} · Iterasi ${report.iteration}</p>
      ${shareable ? '<button type="button" class="secondary" data-field-export>Unduh ringkasan JSON</button>' : ""}
    </header>
    <section><h6>Kualitas permainan</h6>${renderGameplay(report)}</section>
    <section><h6>Eksplorasi menurut peserta</h6>${renderExploration(report)}</section>
    <section><h6>Kendala lapangan</h6>${renderOperations(report)}</section>
  </article>`;
}

function downloadAnalytics(report: FieldExperienceAnalytics) {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `analitik-${report.packId}-v${report.packVersion}-uji-${report.iteration}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function loadStudioFieldAnalytics(target: HTMLElement, testId: string, signal: AbortSignal) {
  target.innerHTML = '<p role="status" class="studio-analytics-loading">Memuat analitik…</p>';
  try {
    const path = "/api/rulebooks/field-tests/analytics?" + new URLSearchParams({ testId });
    const { ok, data } = await fetchApiJson<{ analytics?: FieldExperienceAnalytics }>(path, { signal, cache: "no-store" });
    if (signal.aborted || !target.isConnected) return;
    if (!ok || !data.analytics) throw new Error("analytics-unavailable");
    const report = data.analytics;
    target.innerHTML = renderAnalytics(report);
    target.querySelector<HTMLButtonElement>("[data-field-export]")?.addEventListener("click", () => downloadAnalytics(report), { signal });
  } catch {
    if (signal.aborted || !target.isConnected) return;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "secondary";
    retry.textContent = "Coba muat lagi";
    retry.addEventListener("click", () => void loadStudioFieldAnalytics(target, testId, signal), { once: true, signal });
    target.innerHTML = '<p role="alert">Analitik belum bisa dimuat. Periksa koneksi lalu coba lagi.</p>';
    target.append(retry);
    retry.focus();
  }
}
