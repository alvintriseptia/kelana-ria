import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { MapHost } from "../ui/MapHost";
import {
  mountBoardMap,
  type BoardMapHandle,
  type BoardMapOptions,
  type BoardMapUpdateOptions,
} from "../board-map";

/** Change the component key only when entering a different board. */
export function ExperienceBoard({
  source,
  view,
}: {
  source: Pick<BoardMapOptions, "config" | "localBasemap">;
  view: BoardMapUpdateOptions;
}) {
  const board = useRef<BoardMapHandle | null>(null);
  useEffect(() => board.current?.update(view), [view]);
  return (
    <MapHost
      className="exp-board"
      ariaLabel="Peta landmark"
      onMount={(container) => {
        const handle = mountBoardMap({
          ...source,
          ...view,
          container,
          theme: "player",
        });
        board.current = handle;
        return () => {
          board.current = null;
          handle.destroy();
        };
      }}
    />
  );
}

/** Equivalent landmark selection for players who cannot use the map. */
export function LandmarkDirectory({ points, selectedId, mode, onToggle, onSelect }: {
  points: BoardMapUpdateOptions["checkpoints"];
  selectedId: string;
  mode: "map" | "list" | "loading" | "error";
  onToggle(): void;
  onSelect(id: string): void;
}) {
  const directory = useRef<HTMLDivElement>(null);
  const focusOnToggle = useRef(false);
  const open = mode === "list" || mode === "error";
  useLayoutEffect(() => {
    if (!focusOnToggle.current) return;
    focusOnToggle.current = false;
    directory.current?.querySelector<HTMLButtonElement>(open ? "[aria-pressed=true]" : "button")?.focus();
  }, [open]);
  if (mode === "loading") return <p class="exp-map-loading" role="status">Menyiapkan peta…</p>;
  return (
    <div ref={directory} class={open ? "exp-directory is-open" : "exp-directory"}>
      {open && (
        <>
          <h2>Landmark</h2>
          {mode === "error" && <p role="status">Peta tidak tersedia. Pilih lokasi dari daftar.</p>}
          {points.map((point) => (
            <button key={point.id} type="button" disabled={!point.selectable} onClick={() => onSelect(point.id)} aria-pressed={selectedId === point.id}>
              <strong>{point.name}</strong>
              {point.label && <small>{point.label}</small>}
            </button>
          ))}
        </>
      )}
      {mode !== "error" && (
        <button type="button" aria-expanded={open} onClick={() => {
          focusOnToggle.current = true;
          onToggle();
        }}>{open ? "Tutup daftar" : "Daftar lokasi"}</button>
      )}
    </div>
  );
}
