import type { FieldFeedbackContext } from "@kelana-ria/contracts";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import "./field-feedback-entry.css";

export type FieldFeedbackTarget = FieldFeedbackContext & { label: string };
export type FieldFeedbackMode = "report" | "survey";
export type FieldExit = { surveyRoomCode: string };

export function FieldFeedbackButton({ roomCode, targets, mode = "report" }: {
  roomCode: string;
  targets?: FieldFeedbackTarget[];
  mode?: FieldFeedbackMode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const closeDialog = useRef<(() => void) | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);
  const label = mode === "survey" ? "Isi survei singkat" : "Laporkan kendala";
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
      closeDialog.current = showFieldFeedback({ roomCode, mode, targets, restoreFocus });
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

export function mountFieldExitOffer(roomCode: string, signal: AbortSignal, onSkip: () => void) {
  if (signal.aborted) return;
  const host = document.createElement("section");
  host.className = "rb-card field-feedback-exit-offer";
  host.setAttribute("aria-label", "Survei uji lapangan");
  const remove = () => {
    signal.removeEventListener("abort", remove);
    render(null, host);
    host.remove();
  };
  document.body.append(host);
  render(
    <>
      <p role="status">Kamu sudah keluar. Mau berbagi pengalaman uji lapangan?</p>
      <div>
        <FieldFeedbackButton roomCode={roomCode} mode="survey" />
        <button type="button" class="secondary" onClick={() => { onSkip(); remove(); }}>Lewati</button>
      </div>
    </>,
    host,
  );
  signal.addEventListener("abort", remove, { once: true });
}
