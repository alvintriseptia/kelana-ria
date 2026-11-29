import type {
  FieldFeedbackContext, FieldFeedbackMine, FieldFeedbackReason, FieldFeedbackReport, FieldFeedbackReportInput,
  FieldFeedbackSurveyInput,
} from "@kelana-ria/contracts";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { FieldFeedbackMode, FieldFeedbackTarget } from "./field-feedback-entry";
import { fieldFeedbackReasons, surveyQuestions } from "./field-feedback-copy";
import { fetchApiJson } from "./player-errors";
import { mountPreactOverlay } from "./ui/mount";
import "./field-feedback.css";

type Options = {
  roomCode: string; mode: FieldFeedbackMode; targets?: FieldFeedbackTarget[];
  manageOnly: boolean; restoreFocus: HTMLElement;
};
type ApiReply = { feedback?: FieldFeedbackMine; error?: string };
const endpoint = "/api/rulebooks/field-tests/feedback";
const contextKey = (context?: FieldFeedbackContext) => context ? JSON.stringify([context.kind, context.id]) : "";
const saveErrors: Record<string, string> = {
  "feedback-stale": "Masukan sudah berubah. Muat ulang untuk melihat isian terbaru.",
  "feedback-context-unavailable": "Titik atau tantangan ini sudah tidak tersedia.",
  "feedback-limit": "Batas laporan tercapai. Kamu masih bisa memperbarui laporan yang sudah ada.",
  "report-not-available": "Sesi ini sudah ditutup. Kamu masih bisa mengubah laporan yang pernah dikirim.",
  "survey-not-available": "Survei belum tersedia atau masa pengisiannya sudah habis.",
};

function FeedbackDialog({ roomCode, mode, targets = [], manageOnly, onClose }: Omit<Options, "restoreFocus"> & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const titleId = useId();
  const [mine, setMine] = useState<FieldFeedbackMine>();
  const [editing, setEditing] = useState<FieldFeedbackReport>();
  const [formKey, setFormKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const survey = mode === "survey";

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const lifetime = new AbortController();
    request.current = lifetime;
    void load();
    return () => lifetime.abort();
  }, []);

  async function load() {
    const signal = request.current?.signal;
    setError("");
    try {
      const { ok, data } = await fetchApiJson<ApiReply>(endpoint + "?" + new URLSearchParams({ roomCode }), { signal });
      if (signal?.aborted) return;
      if (!ok || !data.feedback) throw new Error("feedback-unavailable");
      setMine(data.feedback);
      setEditing(undefined);
      setFormKey(value => value + 1);
    } catch {
      if (!signal?.aborted) setError("Masukan belum bisa dimuat. Periksa koneksi lalu coba lagi.");
    }
  }

  async function save(body: Record<string, unknown>, withdraw = false) {
    if (saving) return;
    const signal = request.current?.signal;
    setSaving(true);
    setStatus("");
    setError("");
    try {
      const { ok, data } = await fetchApiJson<ApiReply>(endpoint, { signal, body: { roomCode, ...body, withdraw } });
      if (signal?.aborted) return;
      if (!ok || !data.feedback) {
        setError(saveErrors[data.error ?? ""] ?? "Masukan belum tersimpan. Coba lagi.");
        return;
      }
      setMine(data.feedback);
      setEditing(undefined);
      setFormKey(value => value + 1);
      setStatus(withdraw ? "Masukan ditarik." : survey ? "Survei tersimpan. Terima kasih!" : "Laporan tersimpan. Terima kasih!");
    } catch {
      if (!signal?.aborted) setError("Masukan belum tersimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      if (!signal?.aborted) setSaving(false);
    }
  }

  function reportForm(event: Event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget as HTMLFormElement);
    const reason = editing?.reason ?? fields.get("reason") as FieldFeedbackReason;
    const context = editing?.context ?? targets.find(target => contextKey(target) === fields.get("context"));
    const note = String(fields.get("note") ?? "").trim();
    const report: FieldFeedbackReportInput = {
      reason,
      ...(context ? { context: { kind: context.kind, id: context.id } } : {}),
      ...(note ? { note } : {}),
    };
    const existing = mine?.reports.find(item => item.reason === reason && contextKey(item.context) === contextKey(context));
    void save({ type: "report", report, revision: existing?.revision ?? 0 });
  }

  function surveyForm(event: Event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget as HTMLFormElement);
    const response: FieldFeedbackSurveyInput = {};
    const rating = fields.get("enjoyment");
    if (rating) response.enjoyment = Number(rating) as FieldFeedbackSurveyInput["enjoyment"];
    for (const key of Object.keys(surveyQuestions) as (keyof typeof surveyQuestions)[]) {
      const answer = fields.get(key);
      if (answer === "yes" || answer === "no") response[key] = answer === "yes";
    }
    const note = String(fields.get("note") ?? "").trim();
    if (note) response.note = note;
    if (!Object.keys(response).length) {
      setError("Isi satu jawaban atau pilih Lewati.");
      return;
    }
    void save({ type: "survey", response, revision: mine?.survey.revision ?? 0 });
  }

  return (
    <dialog ref={dialog} class="field-feedback-dialog" aria-labelledby={titleId} onCancel={event => {
      event.preventDefault();
      onClose();
    }}>
      <header>
        <h2 id={titleId}>{survey ? "Survei uji lapangan" : manageOnly ? "Kelola laporan" : "Laporkan kendala"}</h2>
        <button class="secondary" type="button" aria-label="Tutup formulir" onClick={onClose}>×</button>
      </header>
      <p>Opsional. Penyelenggara uji dapat membaca masukan ini selama 30 hari. Hindari nama, nomor kontak, dan lokasi persembunyian.</p>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      {error && <button class="secondary" type="button" onClick={() => void load()} disabled={saving}>Muat ulang masukan</button>}
      {!mine && !error && <p role="status">Memuat masukan…</p>}
      {mine && survey && (mine.surveyEligible ? (
        <form key={formKey} onSubmit={surveyForm}>
          <label><span>Seberapa seru permainannya?</span>
            <select name="enjoyment">
              <option value="" selected={mine.survey.response?.enjoyment === undefined}>Lewati pertanyaan</option>
              {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}
                selected={value === mine.survey.response?.enjoyment}>
                {value === 1 ? "1 · Kurang seru" : value === 5 ? "5 · Seru sekali" : value}
              </option>)}
            </select>
          </label>
          {Object.entries(surveyQuestions).map(([key, label]) => {
            const answer = mine.survey.response?.[key as keyof typeof surveyQuestions];
            return <label key={key}><span>{label}</span>
              <select name={key}>
                <option value="" selected={answer === undefined}>Lewati pertanyaan</option>
                <option value="yes" selected={answer === true}>Ya</option>
                <option value="no" selected={answer === false}>Tidak</option>
              </select>
            </label>;
          })}
          <label><span>Catatan (opsional)</span><textarea name="note" maxLength={500} rows={2} defaultValue={mine.survey.response?.note ?? ""} /></label>
          <div class="field-feedback-actions">
            <button type="submit" class="primary" disabled={saving}>{mine.survey.response ? "Perbarui survei" : "Kirim survei"}</button>
            {mine.survey.response && <button type="button" class="secondary" disabled={saving} onClick={() => void save({
              type: "survey", revision: mine.survey.revision,
            }, true)}>Tarik survei</button>}
            <button type="button" class="secondary" onClick={onClose}>{mine.survey.response ? "Selesai" : "Lewati"}</button>
          </div>
        </form>
      ) : <p>Survei tersedia setelah permainan selesai atau setelah kamu keluar dari ronde.</p>)}
      {mine && !survey && (
        <>
          {!manageOnly && <p>Untuk segera keluar, gunakan rencana lapangan dan tombol keluar di menu ruang.</p>}
          {(!manageOnly || editing) && <form key={formKey} onSubmit={reportForm}>
            <label><span>Jenis kendala</span>
              <select name="reason" required disabled={Boolean(editing)}>
                <option value="" selected={!editing}>Pilih kendala</option>
                {Object.entries(fieldFeedbackReasons).map(([key, label]) => <option key={key} value={key} selected={editing?.reason === key}>{label}</option>)}
              </select>
            </label>
            {!editing && targets.length > 0 && <label><span>Titik atau tantangan (opsional)</span>
              <select name="context">
                <option value="">Tanpa titik tertentu</option>
                {targets.map(target => <option key={contextKey(target)} value={contextKey(target)}>{target.label}</option>)}
              </select>
            </label>}
            <label><span>Catatan (opsional)</span><textarea name="note" maxLength={500} rows={3} defaultValue={editing?.note ?? ""} /></label>
            <div class="field-feedback-actions">
              <button type="submit" class="primary" disabled={saving}>{editing ? "Perbarui laporan" : "Kirim laporan"}</button>
              <button type="button" class="secondary" onClick={editing ? () => { setEditing(undefined); setFormKey(value => value + 1); } : onClose}>
                {editing ? "Batalkan perubahan" : "Tutup"}
              </button>
            </div>
          </form>}
          {manageOnly && !mine.reports.some(report => !report.withdrawn) && <p>Belum ada laporan yang bisa diubah.</p>}
          {mine.reports.some(report => !report.withdrawn) && <ul class="field-feedback-reports" aria-label="Laporanmu">
            {mine.reports.filter(report => !report.withdrawn).map(report => {
              const label = targets.find(target => contextKey(target) === contextKey(report.context))?.label ?? report.context?.id;
              return <li key={report.reason + contextKey(report.context)}>
                <strong>{fieldFeedbackReasons[report.reason]}{label ? ` · ${label}` : ""}</strong>
                {report.note && <p>{report.note}</p>}
                <div class="field-feedback-actions">
                  <button type="button" class="secondary" disabled={saving} onClick={() => { setEditing(report); setFormKey(value => value + 1); }}>Ubah</button>
                  <button type="button" class="secondary" disabled={saving} onClick={() => void save({
                    type: "report", report: { reason: report.reason, context: report.context }, revision: report.revision,
                  }, true)}>Tarik laporan</button>
                </div>
              </li>;
            })}
          </ul>}
        </>
      )}
    </dialog>
  );
}

let closeActive: (() => void) | undefined;

export function showFieldFeedback({ restoreFocus, ...options }: Options) {
  closeActive?.();
  const dispose = mountPreactOverlay(close => (
    <FeedbackDialog {...options} onClose={() => {
      closeActive = undefined;
      close(false);
      if (restoreFocus.isConnected) restoreFocus.focus({ preventScroll: true });
    }} />
  ));
  closeActive = dispose;
  return () => {
    dispose();
    if (closeActive === dispose) closeActive = undefined;
  };
}
