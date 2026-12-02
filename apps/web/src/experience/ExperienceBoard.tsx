import { useEffect, useRef } from "preact/hooks";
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
