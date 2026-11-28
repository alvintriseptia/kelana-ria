import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { animate } from "motion";
import { animateSheetIn, motionAllowed, motionPresets } from "../game-motion";

export function useGameDockMotion<Panel>(
  panel: Panel,
  open: boolean,
  sheet: RefObject<HTMLElement | null>,
  ghost: RefObject<HTMLDivElement | null>,
  roomCode?: string,
) {
  const extent = useRef<DOMRect | null>(null);
  const positions = useRef(new Map<Panel, number>());
  const rememberedRoom = useRef(roomCode);

  useLayoutEffect(() => {
    if (rememberedRoom.current !== roomCode) {
      rememberedRoom.current = roomCode;
      positions.current.clear();
      extent.current = null;
    }
    const node = open ? sheet.current : null;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    if (node) {
      node.scrollTop = positions.current.get(panel) ?? 0;
      const wasOpen = extent.current !== null;
      const measure = () => { extent.current = node.getBoundingClientRect(); };
      measure();
      const resize = new ResizeObserver(measure);
      resize.observe(node);
      const cancel = animateSheetIn(node, { offsetY: wasOpen ? 6 : 16, fromScale: 1 });
      const stop = () => {
        cancel();
        node.style.removeProperty("transform");
        node.style.removeProperty("opacity");
      };
      preference.addEventListener("change", stop, { once: true });
      return () => {
        preference.removeEventListener("change", stop);
        resize.disconnect();
        if (node.isConnected && !node.hidden) measure();
        stop();
      };
    }

    const bounds = extent.current;
    extent.current = null;
    const exit = ghost.current;
    if (!bounds || !exit || !motionAllowed()) return;
    Object.assign(exit.style, {
      display: "block", top: `${bounds.top}px`, left: `${bounds.left}px`,
      width: `${bounds.width}px`, height: `${bounds.height}px`,
    });
    const control = animate(exit, { opacity: [0.65, 0], y: [0, 18] }, motionPresets.sheet);
    const hide = () => { exit.style.display = "none"; };
    const stop = () => { control.stop(); hide(); };
    void control.finished.then(hide, hide);
    preference.addEventListener("change", stop, { once: true });
    return () => {
      preference.removeEventListener("change", stop);
      stop();
    };
  }, [panel, open, roomCode]);

  return (scrollTop: number) => positions.current.set(panel, scrollTop);
}
