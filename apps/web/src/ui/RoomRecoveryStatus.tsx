import { useLayoutEffect, useRef } from "preact/hooks";
import type { RoomConnectionState } from "../room-events";

export function RoomRecoveryStatus({ state, notice, onRetry }: {
  state: RoomConnectionState;
  notice?: string;
  onRetry: () => void;
}) {
  const region = useRef<HTMLDivElement>(null);
  const hadRetryFocus = useRef(false);
  const text = state === "offline" ? "Sambungan terputus. Waktu permainan tetap berjalan."
    : state === "checking" ? "Memeriksa ruang dan aksi terakhir…"
    : notice;
  useLayoutEffect(() => {
    if (state !== "connected" || !hadRetryFocus.current) return;
    hadRetryFocus.current = false;
    if (document.activeElement !== document.body) return;
    const target = text ? region.current : region.current?.closest("section")?.querySelector<HTMLElement>("h1");
    if (target) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
  }, [state, text]);

  return <div ref={region} class={text ? "room-recovery" : "sr-only"} data-recovery={state} tabIndex={-1}>
    <p role="status" aria-atomic="true">
      {text && <span aria-hidden="true">{state === "connected" ? "◆" : "◈"} </span>}{text}
    </p>
    {state !== "connected" && <button type="button" class="secondary"
      onFocus={() => { hadRetryFocus.current = true; }}
      onBlur={event => { if (event.relatedTarget) hadRetryFocus.current = false; }}
      aria-disabled={state === "checking"} onClick={() => { if (state !== "checking") onRetry(); }}>Periksa sambungan</button>}
  </div>;
}
