import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { RulebookFormat } from "@kelana-ria/contracts";

export const chapters = [
  ["pembuka", "Pembuka"],
  ["dunia", "Dunia Kelana"],
  ["misi", "Misi pertama"],
  ["jalur", "Petualangan"],
  ["jurnal", "Jurnal"],
  ["studio", "Studio Kreator"],
  ["cakrawala", "Cakrawala"],
] as const;

export type Artwork = {
  opening: string;
  openingMobile: string;
  diorama: string;
  dioramaMobile: string;
  monument: string;
  landmarkModel: string;
  train: string;
  memories: [string, string, string];
  workshop: string;
  closing: string;
};
export type EditionLink = {
  format: RulebookFormat;
  title: string;
  href: string;
};
export type ProductActions = {
  editions: EditionLink[] | undefined;
  catalogFailed: boolean;
  online: boolean;
  retryCatalog: () => void;
  video: string | null;
  accountLabel: string;
  account: () => void;
  join: () => void;
  about: () => void;
  resume?: { title: string; href: string; dismiss: () => void };
  install: (el: HTMLElement | null) => void;
};

const paths = {
  arrow: "M4 12h15m-6-6 6 6-6 6",
  northeast: "M5 19 19 5M6 5h13v13",
  menu: "M3 8h18M3 15h18",
  down: "M12 3v17m-6-6 6 6 6-6",
  play: "m8 5 11 7-11 7z",
  close: "m5 5 14 14M19 5 5 19",
  pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
  compass: "m19 5-4 10-10 4 4-10zM9 9l6 6",
  book: "M12 6Q7 3 3 5v14q5-2 9 1 4-3 9-1V5q-5-2-9 1v14",
  back: "M20 12H5m6-6-6 6 6 6",
  plus: "M12 5v14M5 12h14",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width="38" height="38">
      <path
        fill="currentColor"
        d="m24 0 4.1 14.2L39 9l-5.2 10.9L48 24l-14.2 4.1L39 39l-10.9-5.2L24 48l-4.1-14.2L9 39l5.2-10.9L0 24l14.2-4.1L9 9l10.9 5.2Z"
      />
      <path fill="#104a40" d="m30.3 17.7-3.7 8.9-8.9 3.7 3.7-8.9Z" />
    </svg>
  );
}
export function Wordmark() {
  return (
    <span class="uj-wordmark">
      <Mark />
      Kelana Ria<span class="uj-word-dot">.</span>
    </span>
  );
}
export function Lead({ n, text }: { n: string; text: string }) {
  return (
    <div class="uj-lead">
      <span>Bab {n}</span>
      <i aria-hidden="true" />
      {text}
    </div>
  );
}
export function Picture({
  src,
  mobile,
  eager = false,
  alt = "",
  className = "",
}: {
  src: string;
  mobile?: string;
  eager?: boolean;
  alt?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <picture class={"uj-picture " + className} data-failed={failed}>
      {mobile && <source media="(max-width: 640px)" srcSet={mobile} />}
      <img
        src={src}
        alt={alt}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : "auto"}
        decoding="async"
        onLoad={() => setFailed(false)}
        onError={() => setFailed(true)}
      />
    </picture>
  );
}
export function useJourneyMotion() {
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    let cancelled = false;
    let handle: import("../landing-gsap").LandingGsapHandle | undefined;
    // The static composition is complete. Fetch the existing engine only on approach to motion.
    function start() {
      window.removeEventListener("scroll", start);
      void import("../landing-gsap")
        .then(({ mountLandingGsap }) => {
          if (cancelled) return;
          handle = mountLandingGsap(root!, ({ gsap, reducedMotion }) => {
            if (reducedMotion) return;
            const exposure = root?.querySelector<HTMLElement>(
              ".uj-miniature-exposure",
            );
            if (exposure) {
              const scene = matchMedia("(max-width:640px)").matches
                ? exposure.dataset.mobileModel
                : exposure.dataset.model;
              exposure.style.backgroundImage = `url("${scene}")`;
              gsap.fromTo(
                exposure,
                { opacity: 0 },
                {
                  opacity: 0.95,
                  ease: "none",
                  scrollTrigger: {
                    trigger: ".uj-opening",
                    start: "18% top",
                    end: "85% top",
                    scrub: true,
                  },
                },
              );
            }
            gsap.to(".uj-opening .uj-picture", {
              yPercent: 7,
              scale: 1.045,
              ease: "none",
              scrollTrigger: {
                trigger: ".uj-opening",
                start: "top top",
                end: "bottom top",
                scrub: true,
              },
            });
            gsap.fromTo(
              ".uj-world-model .uj-picture",
              { scale: 1.065 },
              {
                scale: 1,
                ease: "none",
                scrollTrigger: {
                  trigger: ".uj-world-model",
                  start: "top bottom",
                  end: "center center",
                  scrub: true,
                },
              },
            );
            gsap.fromTo(
              ".uj-model-route path",
              { strokeDashoffset: 1 },
              {
                strokeDashoffset: 0,
                ease: "none",
                scrollTrigger: {
                  trigger: ".uj-world-model",
                  start: "top 90%",
                  end: "center 55%",
                  scrub: true,
                },
              },
            );
          });
        })
        .catch(() => {});
    }
    window.addEventListener("scroll", start, { passive: true, once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("scroll", start);
      handle?.revert();
    };
  }, []);
  return container;
}
