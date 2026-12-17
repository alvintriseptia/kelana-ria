import { RushTitle, rushPack } from "./rush/online";
import type { RulebookFormat } from "@kelana-ria/contracts";
import type { ComponentChildren, RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { PageHeader } from "./ui/PageHeader";
import jakarta from "./assets/lobby/jakarta-edition-lobby.webp";
import starter from "./assets/lobby/jakarta-selatan-starter-lobby.webp";
import wide from "./assets/edition-covers/jakarta-transit-hunt-wide.webp";
import blokM from "./rush/hero.webp";
import "./player-results.css";

const covers = new Map([
  ["official-jakarta-compact-seek", starter],
  ["official-jakarta-wide-seek", wide],
  ["official-jakarta-edition", jakarta],
  ["official-rediscover-blok-m", blokM],
]);

export type ResultTab = "result" | "history" | "replay" | "passport";

export function PlayerResults({ format, title, packId, tab, onTab, headingRef, passport, children }: {
  format: RulebookFormat;
  title: string;
  packId: string;
  tab: ResultTab;
  passport?: boolean;
  onTab: (tab: ResultTab) => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
  children: ComponentChildren;
}) {
  const cover = covers.get(packId);
  const focusPanel = useRef(false);
  useLayoutEffect(() => {
    if (!focusPanel.current) return;
    focusPanel.current = false;
    headingRef.current?.focus();
  }, [tab, headingRef]);
  function select(next: ResultTab) {
    if (next === tab) return;
    focusPanel.current = true;
    onTab(next);
  }
  return <section class="player-results" data-result-format={format} aria-label="Hasil dan riwayat pertandingan">
    <PageHeader title={title} />
    <div class="player-results-frame">
      <div class="player-results-header">
        {cover && <img src={cover} alt="" decoding="async" />}
          {packId === rushPack && <RushTitle />}
        <p>{format === "claim-the-city" ? "Claim the City" : "Hide & Seek"}</p>
      </div>
      <div class="player-results-content">{children}</div>
      <nav class="player-result-tabs" aria-label="Tampilan setelah pertandingan">
        <button type="button" class="secondary" aria-pressed={tab === "result"} onClick={() => select("result")}>Hasil</button>
        {format === "claim-the-city" && <button type="button" class="secondary"
          aria-pressed={tab === "replay"} onClick={() => select("replay")}>Replay</button>}
        {passport && <button type="button" class="secondary"
          aria-pressed={tab === "passport"} onClick={() => select("passport")}>Paspor</button>}
        <button type="button" class="secondary" aria-pressed={tab === "history"} onClick={() => select("history")}>Riwayat</button>
      </nav>
    </div>
  </section>;
}

export function ResultOutcome({ headingRef, label, title, description, children }: {
  headingRef?: RefObject<HTMLHeadingElement | null>;
  label: string;
  title: string;
  description: string;
  children?: ComponentChildren;
}) {
  return <header class="player-result-outcome">
    <p class="player-result-label">{label}</p>
    <h2 ref={headingRef} tabIndex={-1}>{title}</h2>
    <p>{description}</p>
    {children && <div class="player-result-facts">{children}</div>}
  </header>;
}

export function resultClock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const milliseconds = ms % 1000;
  return milliseconds ? `${clock},${String(milliseconds).padStart(3, "0")}` : clock;
}
