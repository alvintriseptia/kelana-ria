import { tabletopLink } from "./claim/tabletop-api";
import type { ActiveRulebookRoomSummary, RulebookFormat } from "@kelana-ria/contracts";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  dismissActiveRoom,
  reconcileActiveRoomsFromServer,
} from "./active-room-storage";
import {
  getCachedAuth,
  hydrateAuthFromCatalog,
  onAuthChange,
  openAuthModal,
} from "./auth-modal";
import { openJoinRoomModal } from "./join-room-modal";
import { fetchApiJson } from "./player-errors";
import { mountPwaInstallPrompt } from "./pwa-install";
import {
  getCachedDemoVideoYoutubeId,
  resolveDemoVideoYoutubeId,
} from "./runtime-config";
import type { CatalogEdition } from "./rulebook-catalog";
import { mountPreact } from "./ui/mount";
import { Journey } from "./urban-journey/Journey";
import type { EditionLink } from "./urban-journey/shared";
import "./rulebook-catalog.css";

const legacyAnchors = new Map([
  ["#jurnal", "#dunia"],
  ["#cakrawala", "#jalur"],
]);

function roomHref(format: RulebookFormat, room: string) {
  return (
    "/?" +
    new URLSearchParams({
      play: format === "hide-and-seek" ? "rulebook-seek" : "rulebook-claim",
      room,
      resume: "1",
    })
  );
}

type LandingOptions = {
  navigate: (href: string) => void;
  openRoom: (format: RulebookFormat, code: string) => void;
  openAbout: () => void;
};

function LandingPage({ options, signal }: { options: LandingOptions; signal: AbortSignal }) {
  const [auth, setAuth] = useState(getCachedAuth);
  const [room, setRoom] = useState<ActiveRulebookRoomSummary>();
  const [online, setOnline] = useState(navigator.onLine);
  const [video, setVideo] = useState(getCachedDemoVideoYoutubeId);
  const [editions, setEditions] = useState<EditionLink[]>();
  const [catalogFailed, setCatalogFailed] = useState(false);
  const retry = useRef(0);
  const account = useRef(auth?.user?.userId);
  const install = useRef((el: HTMLElement | null) => {
    if (el) mountPwaInstallPrompt(el, signal);
  });
  async function loadCatalog() {
    const attempt = ++retry.current;
    setCatalogFailed(false);
    try {
      const reply = await fetchApiJson<{
        editions: CatalogEdition[];
        activeRooms?: ActiveRulebookRoomSummary[];
        auth?: NonNullable<typeof auth>;
      }>("/api/rulebooks/catalog", { signal });
      if (!reply.ok || !Array.isArray(reply.data.editions)) throw Error();
      if (signal.aborted || attempt !== retry.current) return;
      const verifiedAuth = hydrateAuthFromCatalog(reply.data.auth);
      account.current = verifiedAuth?.user?.userId;
      setAuth(verifiedAuth);
      setRoom(reconcileActiveRoomsFromServer(reply.data.activeRooms ?? []));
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
    onAuthChange(next => {
      setAuth(next);
      if (account.current === next.user?.userId) return;
      account.current = next.user?.userId;
      setRoom(undefined);
      void loadCatalog();
    }, signal);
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
    <Journey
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
            onJoined: options.openRoom,
            onClaimInvite: options.navigate,
          }),
        about: options.openAbout,
        resume: room && {
          title: room.title,
          code: room.roomCode,
          href: room.roomKind === "claim-team" ? tabletopLink({ ...room, publicRoom: room.roomCode }) : roomHref(room.format, room.roomCode),
          dismiss: () => {
            dismissActiveRoom(room.roomCode);
            setRoom(undefined);
          },
        },
        install: install.current,
      }}
    />
  );
}

export function mountLandingPage(root: HTMLElement, options: LandingOptions): () => void {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const unmount = mountPreact(root, () => <LandingPage options={options} signal={signal} />);

  function focusSection(hash: string, scroll: boolean) {
    const target = document.getElementById((legacyAnchors.get(hash) ?? hash).slice(1));
    if (!target || !root.contains(target)) return;
    if (scroll) target.scrollIntoView();
    target.focus({ preventScroll: true });
  }

  focusSection(location.hash, true);
  window.addEventListener("hashchange", () => {
    if (legacyAnchors.has(location.hash)) focusSection(location.hash, true);
  }, { signal });
  root.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
    if (!link || link.origin !== location.origin || link.target || link.hasAttribute("download")) return;
    const href = link.getAttribute("href")!;
    if (href.startsWith("#")) {
      focusSection(href, false);
      return;
    }
    if (!href.startsWith("/")) return;
    event.preventDefault();
    options.navigate(link.href);
  }, { signal });
  return () => {
    lifetime.abort();
    unmount();
  };
}
