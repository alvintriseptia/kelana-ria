import type { RulebookFormat } from "@kelana-ria/contracts";
import type { ComponentChildren } from "preact";
import jakarta from "./assets/lobby/jakarta-edition-lobby.webp";
import starter from "./assets/lobby/jakarta-selatan-starter-lobby.webp";
import wide from "./assets/edition-covers/jakarta-transit-hunt-wide.webp";
import blokM from "./assets/edition-covers/rediscover-blok-m.webp";
import "./player-lobby.css";

const covers = new Map([
  ["official-jakarta-compact-seek", starter],
  ["official-jakarta-wide-seek", wide],
  ["official-jakarta-edition", jakarta],
  ["official-rediscover-blok-m", blokM],
]);

export function PlayerLobby({
  format, title, packId, context, actions, children, headingId = "player-lobby-heading",
}: {
  format: RulebookFormat;
  title: string;
  packId?: string;
  context: string;
  actions?: ComponentChildren;
  children: ComponentChildren;
  headingId?: string;
}) {
  const cover = packId && covers.get(packId);
  return (
    <section class={`player-lobby ${format}`} aria-labelledby={headingId}>
      {actions && <div class="player-lobby-tools">{actions}</div>}
      <header class="player-lobby-hero">
        {cover && <img src={cover} alt="" decoding="async" />}
        <div class="player-lobby-name">
          <h1 id={headingId} tabIndex={-1}>{title}</h1>
          <p>{format === "hide-and-seek" ? "Hide & Seek" : "Claim the City"} · {context}</p>
        </div>
      </header>
      <div class="player-lobby-content">{children}</div>
    </section>
  );
}

export function LobbyNextAction({ label, reason, error, children }: {
  label?: string;
  reason?: string;
  error?: string;
  children?: ComponentChildren;
}) {
  return (
    <section class="player-lobby-next" aria-label="Langkah berikutnya">
      {(label || reason) && <div class="player-lobby-status" role="status">
        {label && <strong>{label}</strong>}
        {reason && <p>{reason}</p>}
      </div>}
      {error && <p class="player-lobby-error" role="alert">{error}</p>}
      {children && <div class="player-lobby-actions">{children}</div>}
    </section>
  );
}
