import { useEffect, useRef } from "preact/hooks";
import { motionAllowed } from "../game-motion";

const directions = [[-17, -10], [0, -19], [17, -10], [0, 15]];

export function PlayPressSpark() {
  const hostRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const dock = host?.parentElement;
    if (!host || !dock) return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    let effects: Animation[] = [];
    const cancel = () => {
      for (const effect of effects) effect.cancel();
      effects = [];
    };
    const acknowledge = (event: MouseEvent) => {
      const button = event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>("button[data-press-spark]")
        : null;
      if (!button || button.disabled || button.getAttribute("aria-disabled") === "true" ||
          button.closest('[aria-busy="true"]') || !motionAllowed()) return;
      const bounds = button.getBoundingClientRect();
      const x = event.detail ? event.clientX : bounds.left + bounds.width / 2;
      const y = event.detail ? event.clientY : bounds.top + bounds.height / 2;
      host.style.left = `${x}px`;
      host.style.top = `${y}px`;
      cancel();
      effects = Array.from(host.children, (particle, index) => {
        const [dx, dy] = directions[index];
        return particle.animate([
          { opacity: 0.95, transform: "translate(-50%, -50%) scale(.65)" },
          { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(.4)` },
        ], { duration: 170, easing: "ease-out" });
      });
    };
    dock.addEventListener("click", acknowledge, true);
    preference.addEventListener("change", cancel);
    return () => {
      cancel();
      dock.removeEventListener("click", acknowledge, true);
      preference.removeEventListener("change", cancel);
    };
  }, []);

  return (
    <span ref={hostRef} class="play-press-spark" aria-hidden="true">
      {directions.map((_, index) => <i key={index} />)}
    </span>
  );
}
