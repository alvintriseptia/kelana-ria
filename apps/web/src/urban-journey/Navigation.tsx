import { useRef, useState, useEffect } from "preact/hooks";
import { chapters, Icon, Wordmark, type ProductActions } from "./shared";

export function Navigation({
  actions,
  active,
}: {
  actions: ProductActions;
  active: number;
}) {
  const menu = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const sync = () => setScrolled(window.scrollY > 35);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    return () => window.removeEventListener("scroll", sync);
  }, []);
  function close() {
    menu.current?.close();
    opener.current?.focus({ preventScroll: true });
  }
  function act(callback: () => void) {
    close();
    callback();
  }
  return (
    <>
      <a class="uj-skip" href="#pembuka">
        Langsung ke cerita
      </a>
      <header class={"uj-mast" + (scrolled || active ? " uj-solid" : "")}>
        <a
          href="#pembuka"
          class="uj-brand"
          aria-label="Kelana Ria, kembali ke pembuka"
        >
          <Wordmark />
          <span class="uj-tagline">Berkelana dengan Ria</span>
        </a>
        <nav class="uj-nav-links" aria-label="Navigasi utama">
          <a href="#dunia">Dunia Kelana</a>
          <a href="#misi">Cara Bermain</a>
          <a href="#jurnal">Jurnal</a>
        </nav>
        <div class="uj-nav-tools">
          {scrolled && (
            <small
              class="uj-status"
              aria-label={"Bab " + (active + 1) + " dari 7"}
            >
              0{active + 1}/07
            </small>
          )}
          <a class="uj-catalog" href="/catalog">
            Katalog <Icon name="northeast" />
          </a>
          <button
            ref={opener}
            class="uj-menu-toggle"
            aria-label="Buka menu"
            aria-expanded={open}
            aria-haspopup="dialog"
            onClick={() => {
              menu.current?.showModal();
              setOpen(true);
            }}
          >
            <Icon name="menu" />
            <span>Menu</span>
          </button>
        </div>
      </header>
      <dialog
        ref={menu}
        class="uj-menu"
        aria-labelledby="uj-menu-title"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === menu.current) close();
        }}
      >
        <div class="uj-menu-body">
          <div class="uj-menu-head">
            <h2 id="uj-menu-title">Menu perjalanan</h2>
            <button autoFocus aria-label="Tutup menu" onClick={close}>
              <Icon name="close" />
            </button>
          </div>
          <nav aria-label="Pilih bab">
            {chapters.map(([id, title], i) => (
              <a
                key={id}
                href={"#" + id}
                aria-current={i === active ? "step" : undefined}
                onClick={() => {
                  close();
                  document.getElementById(id)?.focus({ preventScroll: true });
                }}
              >
                <small>0{i + 1}</small>
                {title}
                <Icon name="arrow" />
              </a>
            ))}
          </nav>
          <div class="uj-menu-products">
            <a href="/catalog">Katalog permainan</a>
            <button onClick={() => act(actions.join)}>
              Gabung dengan kode
            </button>
            <button onClick={() => act(actions.account)}>
              {actions.accountLabel}
            </button>
            <a href="/?recaps=1">Riwayat &amp; rekap</a>
            <a href="/?play=rulebook-studio">Buka Studio Kreator</a>
            <button onClick={() => act(actions.about)}>
              Tentang Kelana Ria
            </button>
            {actions.resume && (
              <a href={actions.resume.href}>Lanjutkan permainan</a>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
export function Trail({ active }: { active: number }) {
  return (
    <nav class="uj-trail" aria-label="Jejak perjalanan">
      <div class="uj-trail-label">
        <Icon name="compass" /> Jejak perjalanan
      </div>
      <div class="uj-stations">
        {chapters.map(([id, label], i) => (
          <a
            key={id}
            href={"#" + id}
            aria-label={"Bab 0" + (i + 1) + " · " + label}
            aria-current={active === i ? "step" : undefined}
          >
            <i />
            <span>{label}</span>
          </a>
        ))}
      </div>
      <small>
        0{active + 1} <b>/ 07</b>
      </small>
    </nav>
  );
}
