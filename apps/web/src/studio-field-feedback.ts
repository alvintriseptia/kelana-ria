import type { FieldFeedbackSummary } from "@kelana-ria/contracts";
import { escapeText } from "./escape-text";
import { fieldFeedbackReasons, surveyQuestions } from "./field-feedback-copy";
import { fetchApiJson } from "./player-errors";

const percentage = new Intl.NumberFormat("id-ID", { style: "percent", maximumFractionDigits: 0 });
const surveyLabels = { enjoyment: "Seberapa seru permainannya?", ...surveyQuestions };

function renderSummary(summary: FieldFeedbackSummary) {
  const { reports, surveys, missing, eligibleParticipants, distinctRespondents, responseRate } = summary;
  return `<h6>Masukan peserta</h6>
    <p>${distinctRespondents} peserta mengirim survei dari ${eligibleParticipants} yang memulai.${responseRate === null ? "" : ` Tingkat respons ${percentage.format(responseRate)}.`}</p>
    <p>Masukan bersifat privat dan tersedia hingga 30 hari.</p>
    <details>
      <summary>Laporan kendala (${reports.length})</summary>
      ${reports.length ? `<ul>${reports.map(report => `<li>
        <strong>${fieldFeedbackReasons[report.reason]}</strong>
        <span>Ruang ${escapeText(report.roomCode)}${report.context ? ` · ${report.context.kind === "landmark" ? "Titik" : "Tantangan"} ${escapeText(report.context.id)}` : ""}</span>
        ${report.note ? `<p>${escapeText(report.note)}</p>` : ""}
      </li>`).join("")}</ul>` : "<p>Belum ada laporan.</p>"}
    </details>
    <details>
      <summary>Jawaban survei (${surveys.length})</summary>
      ${surveys.length ? `<ul>${surveys.map(survey => `<li>
        <dl>${Object.entries(surveyLabels).map(([key, label]) => {
          const value = survey[key as keyof typeof surveyLabels];
          return `<div><dt>${label}</dt><dd>${value === undefined ? "Dilewati" : typeof value === "boolean" ? value ? "Ya" : "Tidak" : `${value}/5`}</dd></div>`;
        }).join("")}</dl>
        ${survey.note ? `<p>${escapeText(survey.note)}</p>` : ""}
      </li>`).join("")}</ul>
      <p>Pertanyaan yang dilewati</p><ul>${Object.entries(missing).map(([key, count]) => `<li>${surveyLabels[key as keyof typeof surveyLabels]} ${count}</li>`).join("")}</ul>` : "<p>Belum ada jawaban.</p>"}
    </details>`;
}

export async function loadStudioFieldFeedback(target: HTMLElement, testId: string, signal: AbortSignal) {
  target.innerHTML = '<p role="status">Memuat masukan peserta…</p>';
  try {
    const url = "/api/rulebooks/field-tests/feedback?" + new URLSearchParams({ testId });
    const { ok, data } = await fetchApiJson<{ summary?: FieldFeedbackSummary }>(url, { signal, cache: "no-store" });
    if (signal.aborted || !target.isConnected) return;
    if (!ok || !data.summary) throw new Error("feedback-unavailable");
    target.innerHTML = renderSummary(data.summary);
  } catch {
    if (!signal.aborted && target.isConnected) {
      target.innerHTML = '<p role="alert">Masukan belum bisa dimuat. Tutup bagian ini dan buka kembali untuk mencoba lagi.</p>';
    }
  }
}
