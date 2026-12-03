import { useEffect, useRef, useState } from "preact/hooks";
import {
  chapters,
  Icon,
  Lead,
  Mark,
  Picture,
  useJourneyMotion,
  Wordmark,
  type Artwork,
  type ProductActions,
} from "./shared";
import { Navigation, Trail } from "./Navigation";
import { Crossroads, Mission, World } from "./Explore";
import { Opening } from "./Opening";
import "./journey.css";
import "./opening.css";

const memories = [
  [
    "Di lorong terminal",
    "Di antara orang yang pulang, luangkan waktu untuk memperhatikan satu detail kecil.",
  ],
  [
    "Menyusuri gang",
    "Ambil jalan yang belum dikenal. Kadang cerita terbaik ditemukan di sela dua tujuan.",
  ],
  [
    "Berhenti sejenak",
    "Sisihkan satu jeda untuk bertukar dugaan sebelum menentukan arah berikutnya.",
  ],
] as const;
function Journal({ art }: { art: Artwork }) {
  const [page, setPage] = useState(0);
  return (
    <section
      id="jurnal"
      tabIndex={-1}
      class="uj-journal uj-block"
      aria-labelledby="uj-journal-title"
    >
      <div>
        <Lead n="05" text="Jurnal petualangan" />
        <h2 id="uj-journal-title">
          Cerita dari <em>jalan pulang.</em>
        </h2>
        <p>Buka lembar jurnal untuk melihat kota lewat mata teman seperjalanan.</p>
        <div class="uj-journal-nav">
          <button
            aria-label="Foto sebelumnya"
            onClick={() => setPage((page + 2) % 3)}
          >
            <Icon name="back" />
          </button>
          <span>0{page + 1} / 03</span>
          <button
            aria-label="Foto berikutnya"
            onClick={() => setPage((page + 1) % 3)}
          >
            <Icon name="arrow" />
          </button>
        </div>
      </div>
      <div class="uj-journal-spread">
        <div class="uj-notebook" aria-hidden="true" />
        <figure key={page}>
          <Picture src={art.memories[page]} alt={memories[page][0]} />
          <figcaption aria-live="polite">
            <strong>{memories[page][0]}</strong>
            {memories[page][1]}
          </figcaption>
        </figure>
        <small>Foto ilustrasi kehidupan kota</small>
      </div>
    </section>
  );
}
function Studio({ art }: { art: Artwork }) {
  const [sketch, setSketch] = useState(false);
  return (
    <section
      id="studio"
      tabIndex={-1}
      class="uj-studio"
      aria-labelledby="uj-studio-title"
    >
      <div class="uj-studio-photo">
        <Picture
          src={art.workshop}
          alt="Buku sketsa terbuka dengan model arsitektur di atas halamannya."
        />
        <div class="uj-studio-seal" aria-hidden="true">
          <Mark />
        </div>
        {sketch && (
          <div class="uj-sketch-sheet">
            <Icon name="book" />
            <h3>Sketsa lokasi</h3>
            <svg viewBox="0 0 260 190" aria-hidden="true">
              <g fill="none" stroke="currentColor" stroke-width="1.3">
                <path d="m9 151 104-52 119 43-103 45ZM47 153l68-32 67 22-65 31ZM104 125l6-69 8 2 2 64M104 56l-8-4 12-5 17 3-7 8M109 47q-4-8 6-22-1 10 3 14l-2 8M17 92l57 26M160 89l52 22" />
                <path
                  d="M17 169Q49 104 84 116t79-33 77-27"
                  stroke-dasharray="4 4"
                />
              </g>
            </svg>
            <p>Lokasi → detail yang bisa diamati → pertanyaan misi</p>
          </div>
        )}
        <button
          class="uj-studio-switch"
          aria-pressed={sketch}
          onClick={() => setSketch(!sketch)}
        >
          <Icon name="book" />
          {sketch ? "Lihat miniatur" : "Buka sketsa"}
        </button>
      </div>
      <div class="uj-studio-copy">
        <Lead n="06" text="Studio Kreator" />
        <h2 id="uj-studio-title">
          Tempat mana yang <em>kamu hafal?</em>
        </h2>
        <p>
          Tandai lokasi yang kamu kenal, tulis misinya, lalu ajak teman
          mengujinya. Ajukan edisi untuk ditinjau sebelum diterbitkan.
        </p>
        <a class="uj-btn" href="/?play=rulebook-studio">
          Buka Studio Kreator <Icon name="northeast" />
        </a>
      </div>
    </section>
  );
}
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
            src={
              "https://www.youtube-nocookie.com/embed/" +
              id +
              "?autoplay=1&playsinline=1"
            }
            allow="autoplay; fullscreen"
            allowFullScreen
          />
        )}
        <div>
          <a
            href={"https://www.youtube.com/watch?v=" + id}
            target="_blank"
            rel="noopener noreferrer"
          >
            Buka di YouTube ↗
          </a>
          <button onClick={() => dialog.current?.close()}>Tutup video</button>
        </div>
      </dialog>
    </>
  );
}
export function Journey({
  art,
  actions,
}: {
  art: Artwork;
  actions: ProductActions;
}) {
  const root = useJourneyMotion();
  const [active, setActive] = useState(0);
  useEffect(() => {
    const sections = chapters.map(([id]) => document.getElementById(id)!);
    let frame = 0;
    function sync() {
      frame = 0;
      let current = 0;
      sections.forEach((section, index) => {
        if (
          section.getBoundingClientRect().top <=
          Math.min(160, innerHeight * 0.25)
        )
          current = index;
      });
      if (
        Math.ceil(scrollY + innerHeight) >=
        document.documentElement.scrollHeight - 1
      )
        current = sections.length - 1;
      setActive(current);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(sync);
    }
    sync();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
  return (
    <div ref={root} class="uj">
      <Navigation active={active} actions={actions} />
      <main>
        {actions.resume && (
          <aside class="uj-resume" aria-label="Sesi yang sedang berlangsung" data-testid="resume-room-banner">
            <strong>{actions.resume.title} · Ruang {actions.resume.code}</strong>
            <a href={actions.resume.href}>
              Lanjutkan sesi <Icon name="arrow" />
            </a>
            <button onClick={actions.resume.dismiss}>
              Tutup sesi tersimpan
            </button>
          </aside>
        )}
        <Opening art={art} editions={actions.editions} />
        <Trail active={active} />
        <World art={art} />
        <Mission art={art} />
        <Crossroads actions={actions} art={art} />
        <Journal art={art} />
        <Studio art={art} />
        <section
          class="uj-closing"
          id="cakrawala"
          tabIndex={-1}
          aria-labelledby="uj-closing-title"
        >
          <Picture src={art.closing} />
          <div class="uj-closing-copy">
            <Lead n="07" text="Cakrawala baru" />
            <h2 id="uj-closing-title">
              Sudah tahu mau<br /> <em>ajak siapa?</em>
            </h2>
            <a class="uj-btn" href="/catalog">
              Lihat semua edisi <Icon name="arrow" />
            </a>
          </div>
        </section>
      </main>
      <footer class="uj-footer">
        <div>
          <Wordmark />
          <p>Berkelana dengan Ria.</p>
        </div>
        <nav aria-label="Tautan lainnya">
          <a href="/catalog">Katalog</a>
          <button onClick={actions.join}>Gabung dengan kode</button>
          <a href="/?recaps=1">Riwayat</a>
          <button onClick={actions.about}>Tentang</button>
          {actions.video && (
            <DemoVideo id={actions.video} online={actions.online} />
          )}
        </nav>
        <div class="uj-install" ref={actions.install} hidden />
      </footer>
    </div>
  );
}
