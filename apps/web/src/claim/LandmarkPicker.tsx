import type { BoardMapPoint } from "../board-map";
import { cityArt, cityScene } from "./city-art";

/** Text equivalents for overlapping tokens, using only the marker's authorized label. */
export function LandmarkPicker({ packId, points, select }: {
  packId: string;
  points: BoardMapPoint[];
  select: (id: string, source: HTMLElement) => void;
}) {
  return <details class="claim-map-picker" onKeyDown={event => {
    if (event.key === "Escape" && event.currentTarget.open) {
      event.preventDefault();
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }
  }}>
    <summary>Pilih landmark <span>{points.length}</span></summary>
    <div class="claim-map-strip" role="group" aria-label="Pilihan landmark">
      {points.map(point => {
        const scene = cityScene(packId, point.id);
        return <button key={point.id} type="button" onClick={event => select(point.id, event.currentTarget)}>
          <img src={scene ?? cityArt(point.name)} data-scene={scene ? "true" : undefined} alt="" loading="lazy" />
          <strong>{point.name}</strong>
          <span>{point.label}</span>
        </button>;
      })}
    </div>
  </details>;
}
