import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";
import { useGameDockMotion } from "../ui/game-dock-motion";
import type { SeekPanel } from "./types";

export function SeekDockSheet({ panel, open, children }: {
  panel: SeekPanel | null;
  open: boolean;
  children: ComponentChildren;
}) {
  const sheet = useRef<HTMLElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const recordScroll = useGameDockMotion(panel, open, sheet, ghost);

  return <>
    {open && <section ref={sheet} class="sg-sheet" aria-label="Panel permainan"
      onScroll={event => recordScroll(event.currentTarget.scrollTop)}>
      {children}
    </section>}
    <div ref={ghost} class="sg-sheet-exit" aria-hidden="true" />
  </>;
}
