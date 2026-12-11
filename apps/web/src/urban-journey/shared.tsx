import { useState } from "preact/hooks";
import type { RulebookFormat } from "@kelana-ria/contracts";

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
  resume?: { title: string; code: string; href: string; dismiss: () => void };
  install: (el: HTMLElement | null) => void;
};

const paths = {
  arrow: "M4 12h15m-6-6 6 6-6 6",
  northeast: "M5 19 19 5M6 5h13v13",
  menu: "M3 8h18M3 15h18",
  close: "m5 5 14 14M19 5 5 19",
  pin: "M20 10c0 5-8 10-8 10S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5.5 5 5",
  ticket: "M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4V5Zm12 0v2m0 4v2m0 4v2",
  check: "m5 12 4.5 4.5L19 7",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" stroke-width="1.7"
      stroke-linecap="round" stroke-linejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span class="uj-wordmark">
      <img src="/icons/icon-192.png" width="34" height="34" alt="" />
      Kelana Ria
    </span>
  );
}

export function Picture({
  src, mobile, eager = false, alt = "", className = "", fallback,
}: {
  src: string;
  mobile?: string;
  eager?: boolean;
  alt?: string;
  className?: string;
  fallback?: string;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span class={`uj-picture ${className}`} data-failed={failed}>
      <picture>
        {mobile && <source media="(max-width: 640px)" srcSet={mobile} />}
        <img
          src={src}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          fetchPriority={eager ? "high" : "low"}
          decoding="async"
          onLoad={() => setFailed(false)}
          onError={() => setFailed(true)}
        />
      </picture>
      {failed && fallback && <span class="uj-art-fallback">{fallback}</span>}
    </span>
  );
}
