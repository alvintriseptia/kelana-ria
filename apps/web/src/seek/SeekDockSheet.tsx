import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";
import { GameBottomSheet } from "../ui/GameBottomSheet";
import { useGameDockMotion } from "../ui/game-dock-motion";
import type { SeekPanel } from "./types";

export function SeekDockSheet({ panel, open, locked = false, accentColor = "#104a40", onClose, children }: {
  panel: SeekPanel | null;
  open: boolean;
  locked?: boolean;
  accentColor?: string;
  onClose?: () => void;
  children: ComponentChildren;
}) {
  const sheet = useRef<HTMLElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const recordScroll = useGameDockMotion(panel, open, sheet, ghost);

  return <>
    <GameBottomSheet
      open={open}
      surface="docked"
      ariaLabel="Panel permainan"
      peekMapInteractive
      manageFocus={false}
      locked={locked || !onClose}
      accentColor={accentColor}
      onClose={onClose}
    >
      <section ref={sheet} class="sg-sheet" aria-label="Panel permainan"
        onScroll={event => recordScroll(event.currentTarget.scrollTop)}>
        {children}
      </section>
    </GameBottomSheet>
    <div ref={ghost} class="sg-sheet-exit" aria-hidden="true" />
  </>;
}
