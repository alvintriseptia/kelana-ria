import { useEffect, useRef, useState } from "preact/hooks";
import { Icon, Wordmark, type ProductActions } from "./shared";
import { Navigation } from "./Navigation";
import { Crossroads, World } from "./Explore";
import { Opening, type MissionPhase } from "./Opening";
import { useJourneyMotion } from "./journey-motion";
import "./journey.css";

function DemoVideo({ id, online }: { id: string; online: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!online) {
      dialog.current?.close();
      setPlaying(false);
    }
  }, [online]);
  return (
    <>
      <button
        type="button"
        disabled={!online}
        onClick={() => {
          setPlaying(true);
          dialog.current?.showModal();
        }}
      >
        {online ? "Tonton demo" : "Video demo tersedia saat daring"}
      </button>
      <dialog
        ref={dialog}
        class="uj-video"
        aria-label="Contoh pengalaman Claim the City"
        onClose={() => setPlaying(false)}
      >
        {playing && online && (
          <iframe
            title="Contoh pengalaman Claim the City"
            src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1`}
            allow="autoplay; fullscreen"
            allowFullScreen
          />
        )}
        <div>
          <a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer">
            Buka di YouTube <Icon name="northeast" />
          </a>
          <button type="button" onClick={() => dialog.current?.close()}>Tutup video</button>
        </div>
      </dialog>
    </>
  );
}

export function Journey({ actions }: { actions: ProductActions }) {
  const root = useJourneyMotion();
  const [phase, setPhase] = useState<MissionPhase>("brief");
  return (
    <div ref={root} class="uj">
      <Navigation actions={actions} onClue={() => { if (phase === "brief") setPhase("question"); }} />
      <main>
        {actions.resume && (
          <aside class="uj-resume uj-container" aria-label="Sesi yang sedang berlangsung" data-testid="resume-room-banner">
            <div><strong>{actions.resume.title}</strong> · Ruang {actions.resume.code}</div>
            <a class="uj-text-link" href={actions.resume.href}>Lanjutkan sesi <Icon name="arrow" /></a>
            <button type="button" onClick={actions.resume.dismiss} aria-label="Tutup sesi tersimpan">
              <Icon name="close" />
            </button>
          </aside>
        )}
        <Opening phase={phase} setPhase={setPhase} />
        <World />
        <Crossroads actions={actions} />
      </main>
      <footer class="uj-footer">
        <div class="uj-container uj-footer-inner">
          <a href="#pembuka" class="uj-brand" aria-label="Kelana Ria, kembali ke pembuka"><Wordmark /></a>
          <nav aria-label="Tautan lainnya">
            <a id="studio" href="/?play=rulebook-studio">Studio Kreator</a>
            <a href="/?recaps=1">Riwayat</a>
            <button type="button" onClick={actions.about}>Tentang</button>
            {actions.video && <DemoVideo id={actions.video} online={actions.online} />}
          </nav>
        </div>
        <div class="uj-install uj-container" ref={actions.install} hidden />
      </footer>
    </div>
  );
}
