import type { RulebookFormat } from "@kelana-ria/contracts";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  dismissActiveRoom,
  readStoredActiveRoom,
} from "../../active-room-storage";
import {
  getCachedAuth,
  hydrateAuthFromCatalog,
  onAuthChange,
  openAuthModal,
} from "../../auth-modal";
import { openJoinRoomModal } from "../../join-room-modal";
import { fetchApiJson } from "../../player-errors";
import {
  initPwaInstallCapture,
  mountPwaInstallPrompt,
} from "../../pwa-install";
import {
  getCachedDemoVideoYoutubeId,
  resolveDemoVideoYoutubeId,
} from "../../runtime-config";
import type { CatalogEdition } from "../../rulebook-catalog";
import { mountPreact } from "../../ui/mount";
import { Journey } from "../../urban-journey/Journey";
import type { EditionLink } from "../../urban-journey/shared";
import { reviewArt } from "./art";
import "../../style.css";
import "../../rulebook-catalog.css";

function roomHref(format: RulebookFormat, room: string) {
  return (
    "/?" +
    new URLSearchParams({
      play: format === "hide-and-seek" ? "rulebook-seek" : "rulebook-claim",
      room,
    })
  );
}

// Internal Lab adapter. The seven chapters only receive read models, artwork and actions.
function Review({ signal }: { signal: AbortSignal }) {
  const [auth, setAuth] = useState(getCachedAuth);
  const [room, setRoom] = useState(readStoredActiveRoom);
  const [online, setOnline] = useState(navigator.onLine);
  const [video, setVideo] = useState(getCachedDemoVideoYoutubeId);
  const [editions, setEditions] = useState<EditionLink[]>();
  const [catalogFailed, setCatalogFailed] = useState(false);
  const retry = useRef(0);
  const about = useRef<HTMLDialogElement>(null);
  const install = useRef((el: HTMLElement | null) => {
    if (el) mountPwaInstallPrompt(el, signal);
  });
  async function loadCatalog() {
    const attempt = ++retry.current;
    setCatalogFailed(false);
    try {
      const reply = await fetchApiJson<{
        editions: CatalogEdition[];
        auth?: NonNullable<typeof auth>;
      }>("/api/rulebooks/catalog", { signal });
      if (!reply.ok || !Array.isArray(reply.data.editions)) throw Error();
      if (signal.aborted || attempt !== retry.current) return;
      hydrateAuthFromCatalog(reply.data.auth);
      setEditions(
        reply.data.editions.map((e) => ({
          format: e.format,
          title: e.title,
          href:
            "/catalog?" +
            new URLSearchParams({
              edition: e.packId,
              version: String(e.version),
            }),
        })),
      );
    } catch {
      if (!signal.aborted && attempt === retry.current) {
        setEditions(undefined);
        setCatalogFailed(true);
      }
    }
  }
  useEffect(() => {
    onAuthChange(setAuth, signal);
    void loadCatalog();
    void resolveDemoVideoYoutubeId(signal).then((value) => {
      if (!signal.aborted) setVideo(value);
    });
    window.addEventListener(
      "online",
      () => {
        setOnline(true);
        void loadCatalog();
      },
      { signal },
    );
    window.addEventListener(
      "offline",
      () => {
        setOnline(false);
        ++retry.current;
        setEditions(undefined);
        setCatalogFailed(true);
      },
      { signal },
    );
  }, []);
  return (
    <>
      <Journey
        art={reviewArt}
        actions={{
          editions,
          catalogFailed,
          online,
          video,
          retryCatalog: loadCatalog,
          accountLabel: auth?.authenticated ? "Akun saya" : "Masuk ke akun",
          account: () =>
            openAuthModal({
              mode: auth?.authenticated ? "account" : undefined,
            }),
          join: () =>
            openJoinRoomModal({
              authState: auth,
              signal,
              onJoined: (fmt, code) => location.assign(roomHref(fmt, code)),
            }),
          about: () => about.current?.showModal(),
          resume: room && {
            title: room.title + " · " + room.roomCode,
            href: roomHref(room.format, room.roomCode),
            dismiss: () => {
              dismissActiveRoom(room.roomCode);
              setRoom(undefined);
            },
          },
          install: install.current,
        }}
      />
      <dialog ref={about} aria-labelledby="about-title">
        <div class="dialog-body">
          <h2 id="about-title">Tentang Kelana Ria</h2>
          <p>
            Pilih sebuah edisi dan buka <strong>Coba Panduan</strong> untuk
            berlatih sesuai aturan edisi tersebut.
          </p>
          <p class="credit">
            Terinspirasi oleh{" "}
            <a href="https://nebula.tv/jetlag">Jet Lag: The Game</a> dan{" "}
            <a href="https://jetlagoxford.co.uk/">aturan komunitas</a>. Kelana
            Ria adalah proyek independen.
          </p>
          <form method="dialog">
            <button class="secondary">Tutup</button>
          </form>
        </div>
      </dialog>
    </>
  );
}
initPwaInstallCapture();
const lifetime = new AbortController();
const unmount = mountPreact(document.getElementById("journey-lab")!, () => (
  <Review signal={lifetime.signal} />
));
function dispose() {
  lifetime.abort();
  unmount();
}
window.addEventListener(
  "pagehide",
  (event) => {
    if (!event.persisted) dispose();
  },
  { signal: lifetime.signal },
);
if (import.meta.hot) import.meta.hot.dispose(dispose);
