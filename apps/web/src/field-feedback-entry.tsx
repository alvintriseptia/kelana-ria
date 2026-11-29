import type { FieldFeedbackContext, FieldFeedbackMine } from "@kelana-ria/contracts";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { fetchApiJson } from "./player-errors";
import "./field-feedback-entry.css";

export type FieldFeedbackTarget = FieldFeedbackContext & { label: string };
export type FieldFeedbackMode = "report" | "survey";
export type FieldExit = { surveyRoomCode: string };

export function FieldFeedbackButton({ roomCode, targets, mode = "report", manageOnly = false }: {
  roomCode: string;
  targets?: FieldFeedbackTarget[];
  mode?: FieldFeedbackMode;
  manageOnly?: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const closeDialog = useRef<(() => void) | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);
  const label = mode === "survey" ? "Isi survei singkat" : manageOnly ? "Kelola laporan" : "Laporkan kendala";
  useEffect(() => () => closeDialog.current?.(), []);

  async function open() {
    const button = trigger.current;
    if (!button || opening) return;
    setOpening(true);
    setError(false);
    try {
      const { showFieldFeedback } = await import("./field-feedback-dialog");
      if (!button.isConnected) return;
      const menu = button.closest<HTMLDetailsElement>(".sg-room-menu");
      const restoreFocus = menu?.querySelector<HTMLElement>("summary") ?? button;
      if (menu) menu.open = false;
      closeDialog.current = showFieldFeedback({ roomCode, mode, targets, manageOnly, restoreFocus });
    } catch {
      if (button.isConnected) setError(true);
    } finally {
      if (button.isConnected) setOpening(false);
    }
  }

  return (
    <>
      <button ref={trigger} class="secondary field-feedback-trigger" type="button" onClick={open} disabled={opening}>
        {opening ? "Membuka…" : label}
      </button>
      {error && <small role="alert">Formulir gagal dibuka. Coba lagi.</small>}
    </>
  );
}

export type FieldFeedbackAvailability = { survey: boolean; reports: boolean };

export async function fieldFeedbackAvailability(roomCode: string, signal: AbortSignal): Promise<FieldFeedbackAvailability | undefined> {
  try {
    const url = "/api/rulebooks/field-tests/feedback?" + new URLSearchParams({ roomCode });
    const { ok, data } = await fetchApiJson<{ feedback?: FieldFeedbackMine }>(url, { signal, cache: "no-store" });
    if (!ok || !data.feedback || signal.aborted) return;
    return { survey: data.feedback.surveyEligible, reports: data.feedback.reports.some(report => !report.withdrawn) };
  } catch {
    return undefined;
  }
}

export function FieldFeedbackActions({ roomCode, survey, reports }: FieldFeedbackAvailability & { roomCode: string }) {
  return (
    <>
      {survey && <FieldFeedbackButton roomCode={roomCode} mode="survey" />}
      {reports && <FieldFeedbackButton roomCode={roomCode} manageOnly />}
    </>
  );
}

export async function mountFieldExitOffer(roomCode: string, signal: AbortSignal, onSkip: () => void) {
  const available = await fieldFeedbackAvailability(roomCode, signal);
  if (signal.aborted || (!available?.survey && !available?.reports)) return;
  const host = document.createElement("section");
  host.className = "rb-card field-feedback-exit-offer";
  host.setAttribute("aria-label", "Masukan uji lapangan");
  const remove = () => {
    signal.removeEventListener("abort", remove);
    render(null, host);
    host.remove();
  };
  document.body.append(host);
  render(
    <>
      <p role="status">Masukan uji lapangan masih bisa dibuka.</p>
      <div>
        <FieldFeedbackActions roomCode={roomCode} {...available} />
        <button type="button" class="secondary" onClick={() => { onSkip(); remove(); }}>Lewati</button>
      </div>
    </>,
    host,
  );
  signal.addEventListener("abort", remove, { once: true });
}
