import { RushTitle, rushPack } from "./rush/online";
import type { RulebookFormat } from "@kelana-ria/contracts";
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { animateSheetIn } from "./game-motion";
import { PageHeader } from "./ui/PageHeader";
import jakarta from "./assets/lobby/jakarta-edition-lobby.webp";
import starter from "./assets/lobby/jakarta-selatan-starter-lobby.webp";
import wide from "./assets/edition-covers/jakarta-transit-hunt-wide.webp";
import blokM from "./rush/hero.webp";
import "./player-lobby.css";

const covers = new Map([
  ["official-jakarta-compact-seek", starter],
  ["official-jakarta-wide-seek", wide],
  ["official-jakarta-edition", jakarta],
  ["official-rediscover-blok-m", blokM],
]);

export function PlayerLobby({
  format, title, packId, context, actions, children, headingId = "player-lobby-heading", compact = false,
}: {
  format: RulebookFormat;
  title: string;
  packId?: string;
  context: string;
  actions?: ComponentChildren;
  children: ComponentChildren;
  headingId?: string;
  compact?: boolean;
}) {
  const cover = packId && covers.get(packId);
  const formatLabel = format === "hide-and-seek" ? "Hide & Seek" : "Claim the City";
  const subtitle = compact && title.endsWith(` · ${formatLabel}`) ? context : `${formatLabel} · ${context}`;
  return (
    <section class={`player-lobby ${format}${compact ? " player-lobby-compact" : ""}`} aria-labelledby={headingId}>
      <PageHeader title={title} id={headingId} actions={actions} />
      <div class="player-lobby-frame">
        <div class="player-lobby-hero">
          {cover && <img src={cover} alt="" decoding="async" />}
          {packId === rushPack && <RushTitle />}
          <div class="player-lobby-name"><p>{subtitle}</p></div>
        </div>
        <div class="player-lobby-content">{children}</div>
      </div>
    </section>
  );
}

export function LobbySheet({ id, title, open, onClose, headerAction, children }: {
  id: string;
  title: string;
  open: boolean;
  onClose: () => void;
  headerAction?: ComponentChildren;
  children: ComponentChildren;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const focusReturn = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open) {
      focusReturn.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      element.showModal();
      closeButton.current?.focus({ preventScroll: true });
      element.querySelector("[data-lobby-selected]")?.scrollIntoView({ block: "nearest" });
      return animateSheetIn(element, { offsetY: 14, fromScale: 1, preset: "sheet" });
    }
    if (element.open) {
      element.close();
      focusReturn.current?.focus({ preventScroll: true });
    }
  }, [open]);

  return <dialog ref={dialog} id={id} class="player-lobby-sheet" aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) onClose();
    }}>
    <header class="player-lobby-sheet-head">
      <h2 id={`${id}-title`}>{title}</h2>
      {headerAction}
      <button ref={closeButton} class="secondary" type="button" aria-label={`Tutup ${title}`} onClick={onClose}>×</button>
    </header>
    <div class="player-lobby-sheet-content">{children}</div>
  </dialog>;
}

export function LobbyTokens({ label, items, sheetId, onOpen }: {
  label: string;
  items: { id: string; name: string; symbol: string; status: string; ready: boolean; own?: boolean }[];
  sheetId: string;
  onOpen: (id?: string) => void;
}) {
  const leading = items.slice(0, items.length > 4 ? 3 : 4);
  const own = items.find(item => item.own);
  if (own && !leading.includes(own)) leading[leading.length - 1] = own;
  return <section class="player-lobby-roster" aria-label={label}>
    <button class="player-lobby-text-button" type="button" aria-haspopup="dialog" aria-controls={sheetId}
      onClick={() => onOpen()}>{label} <span aria-hidden="true">›</span></button>
    <div class="player-lobby-tokens">
      {leading.map(item => <button key={item.id} type="button" class="player-lobby-token" data-own={item.own || undefined}
        aria-label={`${item.name}${item.own ? ", kamu" : ""}, ${item.status}`} aria-haspopup="dialog" aria-controls={sheetId}
        onClick={() => onOpen(item.id)}>
        <span class="player-lobby-token-emblem" aria-hidden="true">{item.symbol}
          <span class="player-lobby-token-state" data-ready={item.ready}>{item.ready ? "✓" : "○"}</span>
        </span>
        <span class="player-lobby-token-name">{item.name}</span>
      </button>)}
      {items.length > leading.length && <button type="button" class="player-lobby-token"
        aria-label={`${items.length - leading.length} lainnya · ${label}`} aria-haspopup="dialog" aria-controls={sheetId}
        onClick={() => onOpen()}><span class="player-lobby-token-emblem">+{items.length - leading.length}</span></button>}
    </div>
  </section>;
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
