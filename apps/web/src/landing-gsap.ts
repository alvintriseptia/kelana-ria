import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

let registered = false;

function ensurePluginsRegistered() {
  if (registered) return;
  gsap.registerPlugin(ScrollTrigger);
  registered = true;
}

export type LandingGsapContextArgs = {
  gsap: typeof gsap;
  ScrollTrigger: typeof ScrollTrigger;
  root: HTMLElement;
  reducedMotion: boolean;
};

export type LandingGsapSetup = (args: LandingGsapContextArgs) => void | (() => void);

export type LandingGsapHandle = { revert: () => void };

export function mountLandingGsap(
  root: HTMLElement,
  setup: LandingGsapSetup,
): LandingGsapHandle {
  ensurePluginsRegistered();
  const media = gsap.matchMedia(root);
  media.add(
    {
      reduceMotion: "(prefers-reduced-motion: reduce)",
      motion: "(prefers-reduced-motion: no-preference)",
    },
    (context) => {
      const reducedMotion = Boolean(context.conditions?.reduceMotion);
      root.dataset.landingGsap = reducedMotion ? "reduced" : "active";
      return setup({ gsap, ScrollTrigger, root, reducedMotion });
    },
  );
  return {
    revert() {
      media.revert();
      delete root.dataset.landingGsap;
    },
  };
}
