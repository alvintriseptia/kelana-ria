import type {
  CommunityFieldTest, FieldComparisonChange, FieldComparisonDelta, FieldComparisonIteration,
  FieldComparisonMetric, FieldComparisonMetricId, FieldComparisonValue, FieldIterationComparison, FieldIterationNote,
} from "@kelana-ria/contracts";
import { escapeText } from "./escape-text";
import { fetchApiJson } from "./player-errors";

const endpoint = "/api/rulebooks/field-tests";
const number = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1, signDisplay: "exceptZero" });
const date = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" });
type NoteDraft = { id: string; text: string; kind: FieldIterationNote["kind"] };
const labels: Record<FieldComparisonMetricId, string> = {
  completion: "Sesi selesai",
  duration: "Rata-rata durasi",
  enjoyment: "Keseruan menurut peserta",
  response: "Tingkat respons",
  discovered: "Menemukan tempat baru",
  learned: "Belajar sesuatu yang baru",
  "explore-further": "Ingin menjelajahi lagi",
  "join-again": "Mau ikut lagi",
  "verified-check-ins": "Check-in terverifikasi",
};
const changes: Record<FieldComparisonChange, string> = {
  version: "Versi draf berbeda",
  snapshot: "Peta tersimpan berbeda",
  modes: "Mode yang dimainkan berbeda",
  "check-in-modes": "Mode yang tercatat dalam check-in berbeda",
  rules: "Aturan berbeda",
  targets: "Titik yang memenuhi syarat berbeda",
  survey: "Definisi survei berbeda",
  conditions: "Catatan kondisi berbeda atau belum lengkap",
  cohort: "Jumlah peserta berbeda",
};
const states = {
  pending: "Uji masih terbuka",
  withheld: "Sampel terlalu kecil",
  "no-data": "Belum ada data",
  unavailable: "Data tidak tersedia",
} as const;
const errors: Record<string, string> = {
  "field-comparison-scope": "Pilih putaran dari pengalaman yang sama.",
  "invalid-field-comparison": "Pilih satu acuan dan 1–3 putaran pembanding yang berbeda.",
  "field-test-not-found": "Putaran tidak ditemukan. Segarkan daftar uji.",
  "field-test-still-open": "Hentikan uji sebelum menambah catatan.",
  "field-note-conflict": "Catatan ini sudah tersimpan dengan isi berbeda. Muat ulang perbandingan.",
  "invalid-field-note": "Isi catatan sebelum menyimpan.",
  forbidden: "Akses komunitas diperlukan untuk membuka putaran ini.",
};

function optionText(test: CommunityFieldTest) {
  return `${escapeText(test.label)} · versi ${test.version}, iterasi ${test.iteration}${test.stoppedAt === null ? " · terbuka" : ""}`;
}

function labelNotes(note: FieldIterationNote) {
  return `<li data-iteration-note-id="${escapeText(note.id)}"><strong>${note.kind === "next-action" ? "Langkah berikutnya" : "Observasi"}</strong>
    <time datetime="${new Date(note.at).toISOString()}">${date.format(note.at)}</time>
    <p>${escapeText(note.text)}</p></li>`;
}

function renderIteration(iteration: FieldComparisonIteration, index: number, flags: FieldComparisonChange[] = [], draft?: NoteDraft) {
  const plan = iteration.plan;
  const recorded = iteration.participantCount === null ? "Belum tersedia" : number.format(iteration.participantCount);
  const modes = (values: FieldComparisonIteration["modes"]) =>
    values.length ? values.map(mode => mode === "solo" ? "Solo" : "Grup").join(", ") : "Data mode tidak tersedia";
  return `<section class="studio-comparison-iteration" aria-label="${escapeText(iteration.label)}">
    <h6>${escapeText(iteration.label)}</h6>
    <p>Versi ${iteration.packVersion} · Iterasi ${iteration.iteration}
      ${index === 0 ? " · Acuan" : ""} · ${iteration.stoppedAt === null ? "Terbuka" : "Dihentikan"}</p>
    <dl class="studio-comparison-context">
      <div><dt>Salinan peta</dt><dd title="${escapeText(iteration.snapshotHash)}">${escapeText(iteration.snapshotHash.slice(0, 12))}</dd></div>
      <div><dt>Mode yang dimainkan</dt><dd>${modes(iteration.modes)}</dd></div>
      ${iteration.checkInModes && iteration.checkInModes.join() !== iteration.modes.join()
        ? `<div><dt>Mode pada check-in</dt><dd>${modes(iteration.checkInModes)}</dd></div>` : ""}
      <div><dt>Peserta tercatat</dt><dd>${recorded}</dd></div>
      ${plan?.participantCount !== undefined ? `<div><dt>Jumlah menurut penyelenggara</dt><dd>${number.format(plan.participantCount)}</dd></div>` : ""}
      ${plan?.hypothesis ? `<div><dt>Hipotesis</dt><dd>${escapeText(plan.hypothesis)}</dd></div>` : ""}
      ${plan?.changeSummary ? `<div><dt>Perubahan yang diuji</dt><dd>${escapeText(plan.changeSummary)}</dd></div>` : ""}
      <div><dt>Kondisi lapangan</dt><dd>${plan?.conditions ? escapeText(plan.conditions) : "Belum dicatat"}</dd></div>
    </dl>
    ${flags.length ? `<ul class="studio-comparison-flags" aria-label="Perbedaan terhadap acuan">${flags.map(flag => `<li>${changes[flag]}</li>`).join("")}</ul>` : ""}
    <details class="studio-comparison-notes" ${draft ? "open" : ""}><summary>Riwayat catatan</summary>
      <ol data-iteration-notes>${iteration.notes.map(labelNotes).join("")}</ol>
      ${iteration.stoppedAt !== null ? `<form data-compare-note="${escapeText(iteration.testId)}">
        <label class="rb-field"><span>Jenis catatan</span><select name="kind"><option value="next-action">Langkah berikutnya</option><option value="observation" ${draft?.kind === "observation" ? "selected" : ""}>Observasi</option></select></label>
        <label class="rb-field"><span>Catatan untuk iterasi ini</span><textarea name="text" required rows="2" maxlength="500">${escapeText(draft?.text ?? "")}</textarea></label>
        <button class="secondary" type="submit">Tambahkan catatan</button>
        <p role="status" data-note-status></p>
      </form>` : "<p>Catatan riwayat terbuka setelah uji dihentikan.</p>"}
    </details>
  </section>`;
}

function renderValue(metric: FieldComparisonMetric, value: FieldComparisonValue) {
  if (value.state !== "available") return `<span class="studio-comparison-empty">${states[value.state]}</span>`;
  const suffix = metric.unit === "minutes" ? " menit" : metric.unit === "rating-points" ? "/5" : "%";
  const samples = value.numerator !== undefined
    ? `${number.format(value.numerator)} dari ${number.format(value.denominator)}`
    : `${number.format(value.denominator)} ${metric.id === "duration" ? "sesi" : "jawaban"}`;
  return `<strong>${number.format(value.value)}${suffix}</strong>
    <small>${samples}${value.skipped === undefined ? "" : ` · ${number.format(value.skipped)} dilewati`}</small>`;
}

function renderDelta(metric: FieldComparisonMetric, delta: FieldComparisonDelta) {
  if (delta.state !== "available") {
    const label = delta.state === "incompatible" ? "Tidak sebanding"
      : delta.state === "unknown-mode" ? "Mode tidak diketahui"
      : delta.state === "incomplete" ? "Uji belum ditutup" : "Selisih belum tersedia";
    return `<small class="studio-comparison-delta">${label}</small>`;
  }
  const suffix = metric.unit === "minutes" ? " menit" : metric.unit === "rating-points" ? " poin nilai" : " poin persentase";
  return `<small class="studio-comparison-delta">Selisih ${signed.format(delta.value)}${suffix}</small>`;
}

function renderReport(report: FieldIterationComparison, drafts: ReadonlyMap<string, NoteDraft>) {
  return `<article class="studio-comparison-report" aria-label="Hasil perbandingan">
    <p>Selisih dihitung dari putaran acuan. Kondisi, aturan, dan jumlah peserta membantu menafsirkan perubahan.</p>
    <p class="studio-comparison-scroll-hint">Geser tabel untuk melihat putaran berikutnya.</p>
    <div class="studio-comparison-table" tabindex="0" role="region" aria-label="Tabel perbandingan uji">
      <table data-testid="field-comparison-table">
        <thead><tr><th scope="col">Ukuran</th>${report.iterations.map((item, index) =>
          `<th scope="col">${escapeText(item.label)}<small>v${item.packVersion} · Iterasi ${item.iteration}${index === 0 ? " · Acuan" : ""}</small></th>`).join("")}</tr></thead>
        <tbody>${report.metrics.map(metric => `<tr data-comparison-metric="${metric.id}">
          <th scope="row">${labels[metric.id]}</th>${metric.values.map((value, index) => `<td>
            ${renderValue(metric, value)}${index === 0 || value.state === "pending" ? "" : renderDelta(metric, metric.deltas[index - 1])}
          </td>`).join("")}</tr>`).join("")}</tbody>
      </table>
    </div>
    <div class="studio-comparison-history">${report.iterations.map((iteration, index) =>
      renderIteration(iteration, index, report.changes[index - 1], drafts.get(iteration.testId))).join("")}</div>
  </article>`;
}

export function mountStudioFieldComparison(root: HTMLElement, signal: AbortSignal) {
  root.innerHTML = `<div class="studio-comparison" data-testid="studio-field-comparison">
    <form data-compare-picker>
      <label class="rb-field"><span>Putaran acuan</span><select name="baseline"></select></label>
      <fieldset><legend>Putaran pembanding</legend><div data-compare-options></div></fieldset>
      <button type="submit" class="primary">Bandingkan putaran</button>
      <p role="status" data-compare-status></p>
    </form>
    <div tabindex="-1" data-compare-report></div>
  </div>`;
  const form = root.querySelector<HTMLFormElement>("[data-compare-picker]")!;
  const baseline = form.elements.namedItem("baseline") as HTMLSelectElement;
  const options = form.querySelector<HTMLElement>("[data-compare-options]")!;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const status = form.querySelector<HTMLElement>("[data-compare-status]")!;
  const report = root.querySelector<HTMLElement>("[data-compare-report]")!;
  const pendingNotes = new Map<string, NoteDraft>();
  const savingNotes = new Set<string>();
  let tests: CommunityFieldTest[] = [];
  let loading = false;

  const selected = () => [...options.querySelectorAll<HTMLInputElement>("input:checked")].map(input => input.value);

  function syncOptions() {
    const count = selected().length;
    baseline.disabled = loading;
    for (const input of options.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
      input.disabled = loading || (!input.checked && count >= 3);
    }
    submit.disabled = loading || savingNotes.size > 0 || !baseline.value || count === 0;
  }

  function renderCandidates(preselected: string[]) {
    options.innerHTML = tests.filter(test => test.id !== baseline.value).map(test => `<label>
      <input type="checkbox" name="candidate" value="${escapeText(test.id)}" ${preselected.includes(test.id) ? "checked" : ""}>
      <span>${optionText(test)}</span></label>`).join("");
    syncOptions();
  }

  function updateIterations(updated: CommunityFieldTest[]) {
    if (signal.aborted) return;
    const previousBaseline = baseline.value;
    const prior = selected();
    tests = [...updated].sort((a, b) => b.iteration - a.iteration);
    baseline.innerHTML = tests.map(test => `<option value="${escapeText(test.id)}">${optionText(test)}</option>`).join("");
    const suggested = tests.filter(test => test.stoppedAt !== null).slice(0, 2);
    const defaultPair = suggested.length === 2 ? suggested : tests.slice(0, 2);
    const oldBaselineExists = tests.some(test => test.id === previousBaseline);
    baseline.value = oldBaselineExists ? previousBaseline : defaultPair[1]?.id ?? defaultPair[0]?.id ?? "";
    renderCandidates(oldBaselineExists ? prior : defaultPair[0] ? [defaultPair[0].id] : []);
  }

  baseline.addEventListener("change", () => renderCandidates(selected()), { signal });
  options.addEventListener("change", syncOptions, { signal });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (loading || submit.disabled) return;
    loading = true;
    syncOptions();
    status.textContent = "Memuat perbandingan…";
    report.replaceChildren();
    try {
      const candidates = new Set(selected());
      const ordered = tests.filter(test => candidates.has(test.id)).reverse().map(test => test.id);
      const params = new URLSearchParams([baseline.value, ...ordered].map(testId => ["testId", testId]));
      const { ok, data } = await fetchApiJson<{ comparison?: FieldIterationComparison; error?: string }>(
        endpoint + "/compare?" + params, { signal, cache: "no-store" });
      if (signal.aborted) return;
      if (!ok || !data.comparison) {
        status.textContent = errors[data.error ?? ""] ?? "Perbandingan belum bisa dimuat.";
        return;
      }
      status.textContent = "";
      report.innerHTML = renderReport(data.comparison, pendingNotes);
      report.focus();
    } catch {
      if (!signal.aborted) status.textContent = "Periksa koneksi lalu bandingkan kembali.";
    } finally {
      loading = false;
      if (!signal.aborted) syncOptions();
    }
  }, { signal });

  report.addEventListener("submit", async event => {
    const noteForm = event.target;
    if (!(noteForm instanceof HTMLFormElement) || !noteForm.dataset.compareNote) return;
    event.preventDefault();
    const testId = noteForm.dataset.compareNote;
    const button = noteForm.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    if (button.disabled) return;
    const noteStatus = noteForm.querySelector<HTMLElement>("[data-note-status]")!;
    const fields = new FormData(noteForm);
    const text = String(fields.get("text") ?? "").trim();
    const kind = fields.get("kind") === "observation" ? "observation" as const : "next-action" as const;
    if (!text) { noteStatus.textContent = "Isi catatan sebelum menyimpan."; return; }
    const existing = pendingNotes.get(testId);
    const id = existing?.text === text && existing.kind === kind ? existing.id : crypto.randomUUID();
    pendingNotes.set(testId, { id, text, kind });
    savingNotes.add(testId);
    syncOptions();
    button.disabled = true;
    noteStatus.textContent = "Menyimpan catatan…";
    try {
      const { ok, data } = await fetchApiJson<{ note?: FieldIterationNote; error?: string }>(endpoint, {
        signal, body: { type: "add-iteration-note", testId, noteId: id, kind, text },
      });
      if (signal.aborted || !noteForm.isConnected) return;
      if (!ok || !data.note) {
        noteStatus.textContent = errors[data.error ?? ""] ?? "Catatan belum bisa disimpan.";
        return;
      }
      pendingNotes.delete(testId);
      const list = noteForm.closest(".studio-comparison-notes")?.querySelector("[data-iteration-notes]");
      const input = noteForm.elements.namedItem("text") as HTMLTextAreaElement;
      if (!list?.querySelector(`[data-iteration-note-id="${CSS.escape(data.note.id)}"]`)) {
        list?.insertAdjacentHTML("beforeend", labelNotes(data.note));
      }
      if (input.value.trim() === text) input.value = "";
      noteStatus.textContent = "Catatan disimpan.";
    } catch {
      if (!signal.aborted && noteForm.isConnected) noteStatus.textContent = "Periksa koneksi, lalu coba simpan lagi.";
    } finally {
      savingNotes.delete(testId);
      if (!signal.aborted) syncOptions();
      if (noteForm.isConnected) button.disabled = false;
    }
  }, { signal });

  return updateIterations;
}
