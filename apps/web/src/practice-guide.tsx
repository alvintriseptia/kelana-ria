import type { RulebookPlayMode } from "@kelana-ria/contracts";
import { useEffect, useRef, useState } from "preact/hooks";
import type { CatalogEdition } from "./rulebook-catalog";

export function PracticeGuide({ edition, mode }: { edition: CatalogEdition; mode: RulebookPlayMode }) {
  const [opened, setOpened] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const toggle = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLDivElement>(null);

  function close() {
    setOpened(false);
    toggle.current?.focus();
  }

  useEffect(() => {
    const container = host.current;
    if (!opened || !container) return;
    let active = true;
    let unmount: (() => void) | undefined;
    setLoading(true);
    setFailed(false);
    void import("./edition-practice").then(({ mountInlineEditionPractice }) => {
      if (active) unmount = mountInlineEditionPractice(container, edition, mode, close);
    }).catch(() => {
      if (active) setFailed(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      unmount?.();
    };
  }, [opened, attempt]);

  return (
    <div class="arena-guide" onKeyDown={event => {
      if (opened && event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    }}>
      <button class="arena-button" type="button" data-cat-action="practice" ref={toggle}
        aria-expanded={opened} aria-controls="edition-guide" onClick={() => opened ? close() : setOpened(true)}>
        {opened ? "Tutup panduan" : "Coba Panduan"}
      </button>
      <div id="edition-guide" hidden={!opened}>
        {opened && <>
          {loading && <p role="status">Memuat panduan…</p>}
          {failed && <div class="arena-state">
            <p role="alert">Panduan belum bisa dibuka. Periksa koneksimu, lalu coba lagi.</p>
            <button class="arena-button" type="button" onClick={() => setAttempt(attempt + 1)}>Coba lagi</button>
          </div>}
          <div class="arena-practice" data-testid="edition-practice" ref={host} />
        </>}
      </div>
    </div>
  );
}
