import { useLayoutEffect, useRef } from "preact/hooks";
import type { LandingGsapHandle } from "../landing-gsap";

export function useJourneyMotion() {
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = container.current;
    const scene = root?.querySelector<HTMLElement>(".uj-world-model");
    if (!root || !scene || typeof IntersectionObserver === "undefined") return;
    let cancelled = false;
    let handle: LandingGsapHandle | undefined;

    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void import("../landing-gsap").then(({ mountLandingGsap }) => {
        if (cancelled) return;
        handle = mountLandingGsap(root, ({ gsap, reducedMotion }) => {
          if (reducedMotion) return;
          const timeline = gsap.timeline({
            defaults: { duration: 1, ease: "none" },
            scrollTrigger: {
              trigger: scene,
              start: "top 92%",
              end: "bottom 38%",
              scrub: true,
              invalidateOnRefresh: true,
            },
          });
          timeline.fromTo(".uj-world-model .uj-picture", { scale: 1.06 }, { scale: 1 }, 0);
          timeline.fromTo(".uj-route-trace", { strokeDashoffset: 1 }, { strokeDashoffset: 0 }, 0);

          // Clue reflow can move the scene after the first timeline has mounted.
          const mission = root.querySelector("#misi");
          const resize = mission && new ResizeObserver(() => timeline.scrollTrigger?.refresh());
          if (mission && resize) resize.observe(mission);
          return () => resize?.disconnect();
        });
      }).catch(() => {
        // The route and all landmarks are visible in the static composition.
      });
    });
    observer.observe(scene);

    return () => {
      cancelled = true;
      observer.disconnect();
      handle?.revert();
    };
  }, []);
  return container;
}
