import copy from "./locales/id.json" with { type: "json" };
import { initPwaInstallCapture } from "./pwa-install";
import type { FieldExit } from "./field-feedback-entry";

export type { GameConfiguration } from "@kelana-ria/contracts";

initPwaInstallCapture();

const guide = document.querySelector<HTMLDialogElement>("#guide")!;
const roomPractice = document.querySelector<HTMLDialogElement>("#edition-practice")!;
const landing = document.getElementById("landing-root")!;
const app = document.getElementById("app-main")!;
const mast = document.querySelector<HTMLElement>("header.mast")!;
const mastSlot = document.getElementById("mast-slot")!;
const setup = document.getElementById("setup")!;
const play = document.getElementById("play")!;
let unmountPlay: (() => void) | undefined;
let navigation = 0;
let landingLocation = "";
let routeEvents = new AbortController();

function navigateRoute(href: string, fromArenaListing = false) {
  history.pushState(fromArenaListing ? { fromArenaListing } : null, "", href);
  history.scrollRestoration = "auto";
  if (fromArenaListing) window.scrollTo({ top: 0, behavior: "instant" });
  void showRoute(true);
}

function returnToSetup(fieldExit?: FieldExit) {
  history.replaceState(fieldExit?.surveyRoomCode ? { surveyRoomCode: fieldExit.surveyRoomCode } : null, "", "/catalog");
  void showRoute(true);
}

function openRoom(format: "claim-the-city" | "hide-and-seek", code: string) {
  const query = new URLSearchParams({
    play: format === "hide-and-seek" ? "rulebook-seek" : "rulebook-claim",
    room: code,
  });
  history.pushState({ resumeRoom: code }, "", `/?${query}`);
  void showRoute();
}

function openStudio() {
  history.pushState({ fromChooser: true }, "", "/?play=rulebook-studio");
  void showRoute();
}

async function showRoute(focusHeading = false) {
  const currentNavigation = ++navigation;
  routeEvents.abort();
  routeEvents = new AbortController();
  unmountPlay?.();
  unmountPlay = undefined;
  if (roomPractice.open) roomPractice.close();
  landingLocation = "";
  landing.hidden = true;
  app.hidden = false;
  mast.hidden = false;
  const url = new URL(location.href);
  const params = url.searchParams;
  if (params.has("field-test")) {
    setup.hidden = false;
    play.hidden = true;
    setup.innerHTML = '<p role="status">Membuka undangan uji lapangan…</p>';
    try {
      const { mountFieldTestInvite } = await import("./field-test-invite");
      if (currentNavigation === navigation) {
        await mountFieldTestInvite(setup, { token: url.hash.slice(1), openRoom, signal: routeEvents.signal });
      }
    } catch {
      if (currentNavigation === navigation) {
        setup.innerHTML = '<p role="alert">Undangan belum bisa dibuka.</p><a href="/catalog">Kembali ke katalog</a>';
      }
    }
    return;
  }
  const community = /^\/komunitas\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(url.pathname);
  if (community) {
    setup.hidden = false;
    play.hidden = true;
    setup.innerHTML = '<p role="status">Membuka komunitas…</p>';
    try {
      const { mountCommunityPage } = await import("./community-page");
      if (currentNavigation === navigation) {
        await mountCommunityPage(setup, community[1], routeEvents.signal, focusHeading);
      }
    } catch {
      if (currentNavigation === navigation) {
        setup.innerHTML = '<p role="alert">Profil belum bisa dimuat.</p><a href="/catalog">Kembali ke katalog</a>';
      }
    }
    return;
  }
  if (params.has("recap") || params.has("recaps") || params.has("shared")) {
    setup.hidden = true;
    play.hidden = false;
    const sharedId = params.get("shared");
    play.innerHTML = `<p role="status">${sharedId ? "Membuka ringkasan komunitas…" : "Membuka riwayat…"}</p>`;
    try {
      const { mountRulebookRecap } = await import("./rulebook-recap");
      if (currentNavigation === navigation) {
        mountRulebookRecap(play, {
          mastSlot,
          matchId: params.get("recap"),
          sharedId,
          signal: routeEvents.signal,
        });
      }
    } catch {
      if (currentNavigation === navigation) {
        play.innerHTML = '<p role="alert">Ringkasan belum bisa dibuka. Muat ulang untuk mencoba lagi.</p><a href="/catalog">Kembali ke katalog</a>';
      }
    }
    return;
  }
  const mode = params.get("play");
  const roomCode = params.get("room");
  const hasRoomCode = Boolean(roomCode?.trim());
  const rulebookSeek = mode === "rulebook-seek" && hasRoomCode;
  const rulebookClaim = mode === "rulebook-claim" && hasRoomCode;
  const claimTabletop = mode === "claim-tabletop" || mode === "claim-sandbox" || mode === "claim-field-preview" || mode === "claim-field";
  const rulebookStudio = mode === "rulebook-studio";
  const playing = rulebookSeek || rulebookClaim || claimTabletop || rulebookStudio;
  if (!playing && params.has("play")) {
    const legacyFormat = mode === "rulebook-seek"
      ? "hide-and-seek"
      : mode === "rulebook-claim"
        ? "claim-the-city"
        : undefined;
    const legacyPack = legacyFormat ? params.get("pack")?.trim() : undefined;
    params.delete("play");
    params.delete("room");
    params.delete("resume");
    params.delete("pack");
    params.delete("launch");
    params.delete("adminPlaytest");
    if (legacyPack && !params.has("edition")) {
      params.set("edition", legacyPack);
    } else if (legacyFormat && !params.has("format") && !params.has("edition")) {
      params.set("format", legacyFormat);
    }
    url.pathname = "/catalog";
    history.replaceState(history.state, "", url);
  }
  setup.hidden = playing;
  play.hidden = !playing;
  if (!playing) {
    play.replaceChildren();
    const isCatalogPath =
      url.pathname === "/catalog" ||
      url.pathname === "/catalog/" ||
      params.has("edition");
    if (isCatalogPath && url.pathname !== "/catalog") {
      url.pathname = "/catalog";
      history.replaceState(history.state, "", url);
    }
    try {
      if (isCatalogPath) {
        const { mountRulebookCatalog } = await import("./rulebook-catalog");
        if (currentNavigation !== navigation) return;
        unmountPlay = mountRulebookCatalog(setup, {
          mastSlot,
          navigate: navigateRoute,
          openRoom,
          openStudio,
        }, focusHeading);
        const surveyRoomCode = history.state?.surveyRoomCode as unknown;
        if (typeof surveyRoomCode === "string") {
          const signal = routeEvents.signal;
          void import("./field-feedback-entry")
            .then(({ mountFieldExitOffer }) => mountFieldExitOffer(surveyRoomCode, signal, () => {
              if (history.state?.surveyRoomCode === surveyRoomCode) history.replaceState(null, "");
            }))
            .catch(() => {});
        }
      } else {
        if (!document.head.querySelector('link[data-landing-poster]')) {
          const poster = window.matchMedia("(max-width: 640px)").matches
            ? new URL("./urban-journey/art/jakarta-adventure-980.webp", import.meta.url)
            : new URL("./urban-journey/art/jakarta-adventure-1774.webp", import.meta.url);
          const preload = document.createElement("link");
          preload.rel = "preload";
          preload.as = "image";
          preload.href = poster.href;
          preload.fetchPriority = "high";
          preload.dataset.landingPoster = "";
          document.head.append(preload);
        }
        const { mountLandingPage } = await import("./landing-page");
        if (currentNavigation !== navigation) return;
        document.title = "Kelana Ria · Jelajahi Kota";
        landing.hidden = false;
        app.hidden = true;
        mast.hidden = true;
        try {
          unmountPlay = mountLandingPage(landing, {
            navigate: navigateRoute,
            openRoom,
            openAbout: () => guide.showModal(),
          });
        } catch (error) {
          landing.hidden = true;
          app.hidden = false;
          mast.hidden = false;
          throw error;
        }
        landingLocation = url.pathname + url.search;
        if (focusHeading && !location.hash) {
          const heading = landing.querySelector<HTMLElement>("h1");
          heading?.focus();
        }
      }
    } catch {
      if (currentNavigation !== navigation) return;
      setup.innerHTML = `<header class="page-header"><h1 class="page-title" tabindex="-1">${isCatalogPath ? "Arena" : "Kelana Ria"}</h1></header>
        <p class="intro" role="alert">Halaman belum bisa dibuka. Periksa koneksi lalu coba lagi.</p>
        <button id="setup-reload" class="secondary" type="button">Coba lagi</button>`;
      const { signal } = routeEvents;
      const retry = () => location.reload();
      setup.querySelector<HTMLButtonElement>("#setup-reload")?.addEventListener("click", retry, { signal });
      window.addEventListener("online", retry, { once: true, signal });
    }
    return;
  }
  setup.replaceChildren();
  async function mountGame(gameMode: string | null) {
    const studio = gameMode === "rulebook-studio";
    const format = gameMode === "rulebook-seek" ? "Hide & Seek" : "Claim the City";
    document.title = studio ? "Studio Kreator · Kelana Ria" : `${format} · Kelana Ria`;
    play.innerHTML = '<p class="catalog-loading" role="status">Membuka permainan…</p>';
    try {
      if (studio) {
        const { mountRulebookStudio } = await import("./rulebook-studio");
        if (currentNavigation === navigation) unmountPlay = mountRulebookStudio(play, returnToSetup, mastSlot);
        return;
      }
      const mount = gameMode === "rulebook-seek"
        ? (await import("./rulebook-seek-play")).mountRulebookSeekPlay
        : gameMode === "rulebook-claim"
          ? (await import("./rulebook-claim-play")).mountRulebookClaimPlay
          : (await import("./claim/ClaimTabletop")).mountClaimTabletop;
      if (currentNavigation === navigation) unmountPlay = mount(play, returnToSetup);
    } catch {
      if (currentNavigation !== navigation) return;
      play.innerHTML = `<header class="page-header"><h1 class="page-title" tabindex="-1">${studio ? "Studio Kreator" : format}</h1></header>
        <p class="intro" role="alert">Permainan belum bisa dibuka. Periksa koneksi lalu coba lagi.</p>
        <button id="play-reload" class="secondary" type="button">Coba lagi</button>
        <button id="play-back" class="secondary" type="button">Kembali ke katalog</button>`;
      const { signal } = routeEvents;
      const retry = () => location.reload();
      play.querySelector<HTMLButtonElement>("#play-reload")!.addEventListener("click", retry, { signal });
      play.querySelector<HTMLButtonElement>("#play-back")!.addEventListener("click", () => returnToSetup(), { signal });
      window.addEventListener("online", retry, { once: true, signal });
    }
  }

  const resume = params.get("resume") === "1" || history.state?.resumeRoom === roomCode;
  if (roomCode === null || resume || rulebookStudio || claimTabletop) {
    await mountGame(mode);
    return;
  }
  document.title = "Undangan bermain · Kelana Ria";
  play.innerHTML = '<p class="catalog-loading" role="status">Memeriksa undangan…</p>';
  try {
    const { mountRulebookInvite } = await import("./rulebook-invite");
    if (currentNavigation !== navigation) return;
    unmountPlay = mountRulebookInvite(play, {
      roomCode,
      format: rulebookSeek ? "hide-and-seek" : "claim-the-city",
      open(format, code) {
        if (currentNavigation !== navigation) return;
        unmountPlay?.();
        unmountPlay = undefined;
        const selected = format === "hide-and-seek" ? "rulebook-seek" : "rulebook-claim";
        params.set("play", selected);
        params.set("room", code);
        params.delete("launch");
        params.delete("pack");
        history.replaceState({ ...history.state, resumeRoom: code }, "", url);
        void mountGame(selected);
      },
      cancel: returnToSetup,
    });
  } catch {
    if (currentNavigation !== navigation) return;
    play.innerHTML = '<p role="alert">Undangan belum bisa dibuka.</p><a href="/catalog">Kembali ke katalog</a>';
  }
}

for (const [key, value] of Object.entries(copy)) {
  document.querySelectorAll<HTMLElement>(`[data-copy="${key}"]`).forEach(el => { el.textContent = value; });
}
document.querySelector<HTMLAnchorElement>("a.brand")?.addEventListener("click", event => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (location.pathname !== "/" || location.search !== "" || location.hash !== "") {
    navigateRoute("/");
  } else {
    void showRoute(true);
  }
});
document.getElementById("guide-open")!.addEventListener("click", () => guide.showModal());
window.addEventListener("popstate", () => {
  if (landingLocation && landingLocation === location.pathname + location.search) return;
  void showRoute();
});
void showRoute();
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(error => console.warn("PWA offline setup:", error));
  });
}
