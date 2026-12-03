import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef } from "preact/hooks";
import type { ClaimObservationInputPayload } from "@kelana-ria/contracts";
import type { animateSheetIn, attachPress } from "../game-motion";
import { GameMoveHeader } from "../ui/GameMoveHeader";
import "./experience.css";

export type MissionState = "brief" | "answer" | "pending" | "rejected" | "confirmed";

type MissionMotion = { press: typeof attachPress; reveal: typeof animateSheetIn };

export interface MissionView {
  location: string;
  status: string;
  art?: string;
  preview: string;
  phase: MissionState;
  canStart: boolean;
  step?: Pick<ClaimObservationInputPayload, "prompt" | "inputMode"> & { title: string };
  response: string;
  message: string;
  ownership?: string;
  onStart(): void;
  onResponse(value: string): void;
  onSubmit(): void;
  onReturn(): void;
  onReward?(): void;
}

function Primary({ children, onClick, disabled, press, type = "button" }: {
  children: ComponentChildren;
  onClick?: () => void;
  disabled?: boolean;
  press?: MissionMotion["press"];
  type?: "button" | "submit";
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!disabled) return press?.(button.current);
  }, [disabled, press]);
  return <button ref={button} class="exp-primary" type={type} onClick={onClick} disabled={disabled}>{children}</button>;
}

export function MissionPanel({ mission: m, visible, motion }: {
  mission: MissionView;
  visible: boolean;
  motion?: MissionMotion;
}) {
  const panel = useRef<HTMLElement>(null);
  const previous = useRef(m.phase);
  const feedbackId = useId();
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = m.phase;
    if (!visible || m.phase === before || !panel.current) return;
    const active = document.activeElement;
    const section = panel.current;
    if (active !== document.body && !section.closest(".exp-play")?.contains(active)) return;
    if (m.phase === "answer") {
      section.querySelector("input")?.focus();
      if (before === "brief" && motion) {
        const stop = motion.reveal(section);
        return () => {
          stop();
          section.style.removeProperty("transform");
          section.style.removeProperty("opacity");
        };
      }
    } else if (m.phase !== "pending") {
      section.querySelector("h2")?.focus();
    }
  }, [m.phase, motion, visible]);
  if (m.phase === "brief")
    return (
      <section ref={panel} hidden={!visible} class="exp-brief">
        {m.art && <img src={m.art} alt="" />}
        <div>
          <small>{m.status}</small>
          <h2 tabIndex={-1}>{m.location}</h2>
          {m.preview && <p>{m.preview}</p>}
        </div>
        {m.canStart && <Primary press={motion?.press} onClick={m.onStart}>Buka misi <span aria-hidden="true">›</span></Primary>}
      </section>
    );
  if (m.phase === "confirmed" || m.phase === "rejected")
    return (
      <section ref={panel} hidden={!visible} class="exp-sheet exp-result" data-outcome={m.phase}>
        <span class="exp-outcome-mark" aria-hidden="true">{m.phase === "confirmed" ? "✓" : "×"}</span>
        <small>{m.location}</small>
        <h2 tabIndex={-1}>{m.phase === "confirmed" ? "Misi selesai" : "Belum berhasil"}</h2>
        <div role="status">
          <p>{m.message}</p>
          {m.ownership && <p class="exp-ownership">{m.ownership}</p>}
        </div>
        {m.onReward && <button class="exp-card-quiet" type="button" onClick={m.onReward}>Lihat hadiah</button>}
        <Primary press={motion?.press} onClick={m.onReturn}>Kembali ke peta <span aria-hidden="true">›</span></Primary>
      </section>
    );
  if (!m.step) return null;
  return (
    <section ref={panel} hidden={!visible} class="exp-sheet exp-mission">
      {m.art && <div class="exp-mission-art"><img src={m.art} alt="" /></div>}
      <GameMoveHeader symbol="◎" context={m.location} title={m.step.title} />
      <p>{m.step.prompt}</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (m.phase !== "pending" && m.response.trim()) m.onSubmit();
      }}>
        <label>
          Jawaban observasi
          <input
            value={m.response}
            inputMode={m.step.inputMode === "number" ? "decimal" : "text"}
            readOnly={m.phase === "pending"}
            aria-describedby={feedbackId}
            onInput={(event) => m.onResponse(event.currentTarget.value)}
            autoComplete="off"
          />
        </label>
        <p class="exp-feedback" role="status" id={feedbackId}>{m.message}</p>
        <Primary press={motion?.press} type="submit" disabled={!m.response.trim() || m.phase === "pending"}>
          {m.phase === "pending" ? "Menunggu konfirmasi…" : "Kirim jawaban"}
          {m.phase !== "pending" && <span aria-hidden="true">›</span>}
        </Primary>
      </form>
    </section>
  );
}
