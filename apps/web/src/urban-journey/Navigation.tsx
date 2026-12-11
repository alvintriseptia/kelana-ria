import { useRef, useState } from "preact/hooks";
import { Icon, Wordmark, type ProductActions } from "./shared";

const navigation = [
  ["#misi", "Coba petunjuk"],
  ["#dunia", "Jelajahi kota"],
  ["#jalur", "Pilih edisi"],
] as const;

export function Navigation({ actions, onClue }: { actions: ProductActions; onClue: () => void }) {
  const menu = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  function close() {
    menu.current?.close();
  }

  function follow(event: MouseEvent) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    close();
    if ((event.currentTarget as HTMLAnchorElement).hash === "#misi") onClue();
  }

  function act(callback: () => void) {
    close();
    callback();
  }

  return (
    <>
      <a class="uj-skip" href="#pembuka">Langsung ke konten</a>
      <header class="uj-mast">
        <div class="uj-container uj-mast-inner">
          <a href="#pembuka" class="uj-brand" aria-label="Kelana Ria, kembali ke pembuka"><Wordmark /></a>
          <nav class="uj-nav-links" aria-label="Navigasi utama">
            {navigation.map(([href, label]) => <a key={href} href={href} onClick={follow}>{label}</a>)}
          </nav>
          <div class="uj-nav-tools">
            <button type="button" class="uj-join" onClick={actions.join}><Icon name="ticket" /> Punya kode?</button>
            <button
              type="button"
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
            </button>
          </div>
        </div>
      </header>
      <dialog
        ref={menu}
        class="uj-menu"
        aria-labelledby="uj-menu-title"
        onClose={() => setOpen(false)}
        onClick={(event) => { if (event.target === menu.current) close(); }}
      >
        <div class="uj-menu-body">
          <div class="uj-menu-head">
            <h2 id="uj-menu-title">Menu</h2>
            <button type="button" autoFocus aria-label="Tutup menu" onClick={close}><Icon name="close" /></button>
          </div>
          <nav aria-label="Jelajahi halaman">
            {navigation.map(([href, label]) => <a key={href} href={href} onClick={follow}>{label}<Icon name="arrow" /></a>)}
          </nav>
          <nav class="uj-menu-products" aria-label="Kelana Ria">
            {actions.resume && <a href={actions.resume.href}>Lanjutkan sesi</a>}
            <button type="button" onClick={() => act(actions.join)}>Gabung dengan kode</button>
            <button type="button" onClick={() => act(actions.account)}>{actions.accountLabel}</button>
            <a href="/?recaps=1">Riwayat &amp; rekap</a>
            <a href="/?play=rulebook-studio">Buka Studio Kreator</a>
            <button type="button" onClick={() => act(actions.about)}>Tentang Kelana Ria</button>
          </nav>
        </div>
      </dialog>
    </>
  );
}
