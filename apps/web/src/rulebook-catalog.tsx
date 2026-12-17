import { RushTitle, rushPack } from "./rush/online";
import type {
  ActiveRulebookRoomPhase,
  ActiveRulebookRoomSummary,
  AuthMeReply,
  ClaimTeamRules,
  CommunityBrand,
  HideSeekCardCategory,
  HideSeekQuestionFamily,
  HideSeekRepeatCostMode,
  PackOrderSummary,
  PublicMatchRecapSummary,
  RulebookEntitlementSummary,
  RulebookFormat,
  RulebookPlayMode,
  TransitMode,
} from "@kelana-ria/contracts";
import { useSignal } from "@preact/signals";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import {
  dismissActiveRoom,
  readStoredActiveRoom,
  reconcileActiveRoomsFromServer,
  saveActiveRoom,
} from "./active-room-storage";
import {
  getCachedAuth,
  hydrateAuthFromCatalog,
  onAuthChange,
  openAuthModal,
  openHostSignIn,
} from "./auth-modal";
import { readRememberedGuestName } from "./guest-name";
import { openJoinRoomModal } from "./join-room-modal";
import { ClaimFieldSetup } from "./claim/ClaimFieldSetup";
import { sendTabletop, tabletopError, tabletopLink } from "./claim/tabletop-api";
import { fetchApiJson, resolvePlayerError, type PlayerErrorTone } from "./player-errors";
import { createPlayerToast } from "./player-toast";
import { mountPwaInstallPrompt } from "./pwa-install";
import { questionRepeatRules } from "./seek/types";
import { AccountChip } from "./ui/AccountChip";
import { InlineAlert } from "./ui/InlineAlert";
import { PageHeader } from "./ui/PageHeader";
import { mountPreact } from "./ui/mount";
import {
  CatalogListings, EditionCover, EditionFacts, EditionNameplate, catalogBackHref, catalogLink,
  editionTitle, formatNames, playerRange, price, editionKey,
} from "./arena-catalog";
import { PracticeGuide } from "./practice-guide";
import "./arena-catalog.css";
import "./rulebook-catalog.css";

type CatalogMotionApi = Pick<
  typeof import("./game-motion"),
  "motionAllowed" | "attachPress" | "animateStaggerIn" | "animatePop"
>;

let cachedCatalogMotion: CatalogMotionApi | null = null;
let loadingCatalogMotion: Promise<CatalogMotionApi | null> | null = null;

function loadCatalogMotion(): Promise<CatalogMotionApi | null> {
  if (cachedCatalogMotion) return Promise.resolve(cachedCatalogMotion);
  if (!loadingCatalogMotion) {
    loadingCatalogMotion = import("./game-motion")
      .then((mod) => {
        cachedCatalogMotion = mod;
        return mod;
      })
      .catch(() => null);
  }
  return loadingCatalogMotion;
}

const endpoint = "/api/rulebooks/catalog";
const cacheKey = "kelana-rulebook-catalog";
const transitModeNames: Record<TransitMode, string> = {
  walk: "Jalan kaki",
  mrt: "MRT",
  krl: "KRL",
  transjakarta: "Transjakarta",
  lrt: "LRT",
  other: "Lainnya",
};
const resumePhaseLabels: Record<ActiveRulebookRoomPhase, string> = {
  lobby: "Ruang Tunggu",
  active: "Ronde Aktif",
  head_start: "Waktu Sembunyi",
  seeking: "Fase Cari",
  regroup: "Berkumpul Kembali",
};
const recapDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" });
const gameOverviews = {
  "claim-the-city":
    "Jelajahi landmark di peta bersama tim. Check-in di lokasi, selesaikan tantangan, dan manfaatkan kartu untuk menguasai landmark terbanyak.",
  "hide-and-seek":
    "Bergantian jadi penyembunyi dan pencari. Ajukan pertanyaan untuk mempersempit area pencarian.",
} satisfies Record<RulebookFormat, string>;
export const clueNames: Record<HideSeekQuestionFamily, string> = {
  radar: "Radar",
  thermometer: "Termometer",
  matching: "Cocokkan",
  measuring: "Bandingkan",
  tentacles: "Tempat Terdekat",
  photo: "Foto",
};

export type PracticeCardExample = {
  title: string;
  description: string;
  kind: HideSeekCardCategory | "tactical";
};
export const cardKindNames: Record<PracticeCardExample["kind"], string> = {
  time_bonus: "Bonus Waktu",
  powerup: "Powerup",
  curse: "Kutukan",
  tactical: "Kartu",
};

export type CatalogEdition = {
  packId: string;
  version: number;
  isOfficial: boolean;
  archived?: boolean;
  title: string;
  byline: string;
  community?: CommunityBrand;
  summary: string;
  cityLabel: string;
  priceIdr: number;
  minPlayers: number;
  maxPlayers: number;
  startName: string;
  cardExamples?: PracticeCardExample[];
} & (
  | {
      format: "claim-the-city";
      schemaVersion?: "claim-city-rulebook-v1" | "claim-city-rulebook-v2";
      zoneFree?: boolean;
      inviteLobby?: true;
      ownershipPolicy?: ClaimTeamRules["ownershipPolicy"];
      startPolicy?: ClaimTeamRules["startPolicy"];
      durationMinutes: number;
      durationMs?: number;
      checkInRadiusMeters: number;
      minTeams?: number;
      maxTeams?: number;
      minTeamSize?: number;
      maxTeamSize?: number;
      allowedTransitModes?: TransitMode[];
      landmarkCount?: number;
      claimWeight?: number;
      lockWeight?: number;
      soloTargets: { lockedLandmarks: number; distinctZones: number } | null;
      tacticalDeckSummary?: {
        enabled: boolean;
        totalCards: number;
        maxHandSize: number;
        claimRewardDrawCount?: number;
        drawTriggers?: { onLock: boolean; onSteal: boolean; onBoldChallenge: boolean };
      };
    }
  | {
      format: "hide-and-seek";
      stationCount?: number;
      headStartMinutes: number;
      searchLimitMinutes: number;
      regroupMinutes: number;
      headStartMs?: number;
      searchLimitMs?: number;
      objectiveResponseMs: number;
      photoResponseMs: number;
      drawDecisionMs?: number;
      repeatCostMode: HideSeekRepeatCostMode;
      questionFamilies: { family: HideSeekQuestionFamily; drawCount: number; keepCount: number }[];
      deckSummary?: { totalCards: number; baseHandLimit: number };
    }
);
type Edition = CatalogEdition;

type ClaimTeamPreview = {
  packId: string;
  version: number;
  edition: string;
  stage: "private-candidate" | "synthetic-fixture";
  format: "claim-the-city";
  schemaVersion: "claim-city-rulebook-v2";
  isOfficial: true;
  zoneFree: true;
  teamMode: "teams";
  ownershipPolicy?: ClaimTeamRules["ownershipPolicy"];
  startPolicy?: ClaimTeamRules["startPolicy"];
  title: string;
  byline: string;
  cityLabel: string;
  difficulty: string;
  priceIdr: number;
  durationMinutes: number;
  durationMs: number;
  minTeams: number;
  maxTeams: number;
  minTeamSize: number;
  maxTeamSize: number;
  minPlayers: number;
  maxPlayers: number;
  checkInRadiusMeters: number;
  allowedTransitModes: TransitMode[];
  startName: string;
  landmarkCount: number;
  challengePrimitives: string[];
  tacticalDeckSummary: { enabled: true; totalCards: number; maxHandSize: number };
  hasTabletopPreset: boolean;
  unverifiedLabel: string;
  studioHref: string;
  tabletopHref: string;
};

const previewsEndpoint = "/api/rulebooks/catalog/previews";

function isRedesignedClaim(item: { format: RulebookFormat; schemaVersion?: string; zoneFree?: boolean }) {
  return item.format === "claim-the-city" && (item.zoneFree === true || item.schemaVersion === "claim-city-rulebook-v2");
}

function formatTransitModes(modes?: TransitMode[]) {
  if (!modes?.length) return "";
  return modes.map(mode => transitModeNames[mode] ?? mode).join(", ");
}

function previewHref(item: Pick<ClaimTeamPreview, "packId" | "version">) {
  return `/catalog?${new URLSearchParams({ preview: item.packId, version: String(item.version) })}`;
}

type Catalog = {
  editions: Edition[];
  sharedRecaps?: PublicMatchRecapSummary[];
  activeRooms?: ActiveRulebookRoomSummary[];
  ownedPackIds?: string[];
  entitlements?: RulebookEntitlementSummary[];
  allowSandboxCheckout: boolean;
  productionCheckout?: { packId: string; version: number }[];
  auth?: AuthMeReply;
};
type Attempt = { id: string; buyerAccountId?: string; order?: PackOrderSummary; requiresReconciliation?: boolean };
type CheckoutReply = {
  error?: string;
  roomCode?: string;
  order?: PackOrderSummary;
  pass?: { roomCode: string; entitlementId?: string };
  entitlement?: RulebookEntitlementSummary;
};
type Options = {
  mastSlot: HTMLElement;
  navigate: (href: string, fromArenaListing?: boolean) => void;
  openRoom: (format: RulebookFormat, code: string) => void;
  openStudio: () => void;
};

function readStored<T>(key: string): T | undefined {
  try {
    const value = sessionStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : undefined;
  } catch {
    return undefined;
  }
}

function store(key: string, value: unknown) {
  try {
    if (value === undefined) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Browsing still works if the browser blocks storage.
  }
}

function playMode(item: Edition, requested: RulebookPlayMode = "solo"): RulebookPlayMode {
  if (item.format === "hide-and-seek" || item.minPlayers > 1) return "group";
  return item.maxPlayers === 1 ? "solo" : requested;
}

function claimFieldEdition(item: Edition) {
  if (item.format !== "claim-the-city" || item.inviteLobby || !isRedesignedClaim(item) ||
      !item.minTeams || !item.maxTeams || !item.minTeamSize || !item.maxTeamSize || !item.durationMs) return;
  return {
    packId: item.packId, version: item.version, minTeams: item.minTeams, maxTeams: item.maxTeams,
    minTeamSize: item.minTeamSize, maxTeamSize: item.maxTeamSize, durationMs: item.durationMs,
    ...(item.startPolicy !== "dispersed" && { startName: item.startName }),
  };
}

function objective(item: Edition, mode: RulebookPlayMode) {
  if (item.format === "hide-and-seek") return "Waktu sembunyi akhir terlama menang.";
  if (isRedesignedClaim(item)) {
    if (item.ownershipPolicy === "first-claim") {
      return "Kuasai landmark terbanyak sebelum waktu habis. Klaim pertama bersifat permanen. Jika seri, tim berbagi kemenangan.";
    }
    return "Kuasai landmark terbanyak bersama tim sebelum waktu habis. Penemuan unik menjadi penentu jika seri.";
  }
  if (mode === "solo" && item.soloTargets) {
    return `Kunci ${item.soloTargets.lockedLandmarks} landmark di setidaknya ${item.soloTargets.distinctZones} zona sebelum waktu habis.`;
  }
  return "Kuasai landmark terbanyak sebelum waktu habis.";
}

function buildFacts(item: Edition, mode: RulebookPlayMode, owned: boolean): [string, string][] {
  if (item.format === "claim-the-city" && isRedesignedClaim(item)) {
    const teamText =
      item.minTeams && item.maxTeams && item.minTeamSize && item.maxTeamSize
        ? `${item.minTeams}–${item.maxTeams} tim (${item.minTeamSize}–${item.maxTeamSize} pemain/tim)`
        : playerRange(Math.max(2, item.minPlayers), item.maxPlayers);
    const travel = formatTransitModes(item.allowedTransitModes);
    const priceFact =
      item.priceIdr === 0
        ? "Gratis"
        : owned
          ? `${price(item)} · Dimiliki`
          : `${price(item)} · Beli sekali`;
    return [
      ["Titik awal", item.startPolicy === "dispersed" ? "Berangkat dari lokasi masing-masing" : item.startName],
      ["Tim", item.inviteLobby ? `Disarankan ${teamText}` : teamText],
      ...(item.landmarkCount ? [["Landmark", `${item.landmarkCount} lokasi · tanpa zona`] as [string, string]] : []),
      ...(travel ? [["Moda perjalanan", travel] as [string, string]] : []),
      ["Durasi ronde", `${item.durationMinutes} menit`],
      ["Dek", `${item.tacticalDeckSummary?.totalCards ?? 60} kartu · maks. ${item.tacticalDeckSummary?.maxHandSize ?? 5}/tim`],
      ["Harga paket", priceFact],
    ];
  }
  const players =
    mode === "solo"
      ? "1 pemain · Solo"
      : playerRange(Math.max(2, item.minPlayers), item.maxPlayers);
  const durations: [string, string][] =
    item.format === "claim-the-city"
      ? [["Durasi ronde", `${item.durationMinutes} menit`]]
      : [
          ["Waktu sembunyi", `${item.headStartMinutes} menit`],
          ["Batas mencari", `${item.searchLimitMinutes} menit`],
          ["Waktu berkumpul", `${item.regroupMinutes} menit`],
        ];
  const deck =
    item.format === "claim-the-city"
      ? item.tacticalDeckSummary?.enabled
        ? item.tacticalDeckSummary.totalCards
        : 0
      : item.deckSummary?.totalCards;
  const mechanics: [string, string][] = [];
  if (deck) mechanics.push(["Dek", `${deck} kartu`]);
  if (deck && item.cardExamples?.length) {
    mechanics.push([
      "Jenis kartu",
      item.cardExamples.map((card) => cardKindNames[card.kind]).join(", "),
    ]);
  }
  if (item.format === "hide-and-seek" && item.questionFamilies?.length) {
    mechanics.push([
      "Petunjuk",
      item.questionFamilies
        .map(({ family }) => clueNames[family])
        .filter(Boolean)
        .join(", "),
    ]);
  }
  const priceFact =
    item.priceIdr === 0
      ? "Gratis"
      : owned
        ? `${price(item)} · Dimiliki`
        : `${price(item)} · Beli sekali`;
  return [
    ["Titik awal", item.startName],
    ["Pemain", players],
    ...durations,
    ...mechanics,
    ["Harga paket", priceFact],
  ];
}

function ResumeRoomBanner({
  room,
  onResume,
  onDismiss,
}: {
  room: ActiveRulebookRoomSummary;
  onResume: (format: RulebookFormat, code: string) => void;
  onDismiss: (code: string) => void;
}) {
  const title = editionTitle(room);
  const meta = [
    `v${room.version}`,
    room.format === "claim-the-city"
      ? room.role === "solo"
        ? "Solo"
        : "Grup"
      : room.turnNumber && room.totalPlannedTurns
        ? `Giliran ${room.turnNumber}/${room.totalPlannedTurns}`
        : "",
    room.role === "hider" ? "Penyembunyi" : room.role === "seeker" ? "Pencari" : "",
    room.role !== "solo" && room.playerCount && room.maxPlayers
      ? `${room.playerCount}/${room.maxPlayers} pemain`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section
      class="cat-resume"
      aria-label="Permainan sedang berlangsung"
      data-testid="resume-room-banner"
      data-room-code={room.roomCode}
      data-format={room.format}
    >
      <div class="cat-resume-head">
        <div class="cat-resume-badges">
          <span class={`cat-resume-format ${room.format}`}>
            <span aria-hidden="true">{room.format === "claim-the-city" ? "◆" : "◎"}</span>{" "}
            {formatNames[room.format]}
          </span>
          <span class="cat-resume-badge">Ruang {room.roomCode}</span>
          <span class="cat-resume-badge">{resumePhaseLabels[room.phase]}</span>
        </div>
        <button
          type="button"
          class="secondary cat-resume-dismiss"
          data-cat-action="dismiss-resume"
          data-room-code={room.roomCode}
          aria-label={`Tutup sesi ${room.roomCode}`}
          onClick={() => onDismiss(room.roomCode)}
        >
          Tutup
        </button>
      </div>
      <div class="cat-resume-body">
        <div class="cat-resume-copy">
          <h2>{title}</h2>
          <p>{meta}</p>
        </div>
        <button
          type="button"
          class="primary cat-resume-cta"
          data-cat-action="resume-room"
          data-room-code={room.roomCode}
          data-format={room.format}
          onClick={() => onResume(room.format, room.roomCode)}
        >
          Lanjutkan permainan
        </button>
      </div>
    </section>
  );
}

function CommunityResultsStrip({
  item,
  sharedRecaps,
  onNavigate,
}: {
  item: Edition;
  sharedRecaps: PublicMatchRecapSummary[] | undefined;
  onNavigate: (href: string) => void;
}) {
  const matches = (sharedRecaps ?? []).filter(
    (recap) => recap.packId === item.packId && recap.editionVersion === item.version,
  );
  return (
    <section class="cat-community" aria-label="Hasil komunitas">
      <div class="cat-community-head">
        <h2>Hasil komunitas</h2>
        <span>
          v{item.version} · {matches.length} dibagikan
        </span>
      </div>
      {matches.length ? (
        <ul class="cat-community-list">
          {matches.map((entry) => {
            const href = `/?shared=${encodeURIComponent(entry.shareId)}`;
            return (
              <li key={entry.shareId}>
                <a
                  class="cat-recap-card"
                  href={href}
                  data-catalog-link
                  data-share-id={entry.shareId}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    onNavigate(new URL(href, location.origin).href);
                  }}
                >
                  <div class="cat-recap-top">
                    <strong>{entry.outcomeLabel}</strong>
                    <span>
                      {formatNames[entry.format]} · v{entry.editionVersion}
                      {entry.simulated ? " · QA" : ""} · {recapDate.format(entry.completedAt)}
                    </span>
                  </div>
                  <p class="cat-recap-score">{entry.scoreSummary}</p>
                  {entry.topMoment && (
                    <p class="cat-recap-moment">
                      {entry.topMoment.label} · {entry.topMoment.detail}
                    </p>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      ) : (
        <p class="cat-community-empty">
          Belum ada hasil pertandingan yang dibagikan untuk edisi v{item.version}. Selesaikan ronde,
          lalu bagikan dari Riwayat.
        </p>
      )}
    </section>
  );
}

function PwaInstallHost({ signal }: { signal: AbortSignal }) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const slot = slotRef.current;
    if (!slot || signal.aborted) return;
    const ac = new AbortController();
    const onParentAbort = () => ac.abort();
    signal.addEventListener("abort", onParentAbort, { once: true });
    mountPwaInstallPrompt(slot, ac.signal);
    return () => {
      signal.removeEventListener("abort", onParentAbort);
      ac.abort();
    };
  }, [signal]);
  return <div ref={slotRef} class="pwa-install-slot" data-pwa-install-slot hidden />;
}

function CatalogApp({
  root,
  options,
  focusHeadingInitial,
  signal,
}: {
  root: HTMLElement;
  options: Options;
  focusHeadingInitial: boolean;
  signal: AbortSignal;
}) {
  const params = new URLSearchParams(location.search);
  const requestedPack = params.get("edition");
  const previewPack = params.get("preview");

  const requestedVersion = params.get("version");
  const version = requestedVersion === null ? NaN : Number(requestedVersion);

  const initialCatalog = readStored<Catalog>(cacheKey);
  const catalogSig = useSignal<Catalog | undefined>(initialCatalog);
  // Never advertise an unavailable edition or bypass release eligibility.
  const featured = catalogSig.value?.editions.find(entry =>
    entry.isOfficial && entry.packId === rushPack && entry.format === "claim-the-city" &&
    entry.inviteLobby && !entry.archived);
  const pack = requestedPack ?? (params.get("rush") === "1" && !previewPack ? featured?.packId : undefined);
  const communityBrowser = params.get("view") === "community" && !pack;
  const previewsSig = useSignal<ClaimTeamPreview[]>([]);
  const previewsLoadingSig = useSignal(false);
  const previewsCheckedSig = useSignal(false);
  const authSig = useSignal<AuthMeReply | null>(
    hydrateAuthFromCatalog(initialCatalog?.auth) ?? getCachedAuth(),
  );
  const activeRoomSig = useSignal<ActiveRulebookRoomSummary | undefined>(undefined);
  const modeSig = useSignal<RulebookPlayMode>(params.get("mode") === "group" ? "group" : "solo");
  const freshSig = useSignal(false);
  const loadingSig = useSignal(true);
  const busySig = useSignal(false);
  const claimSetupSig = useSignal<string>();
  const failedSig = useSignal(false);
  const inlineErrorSig = useSignal<{
    message: string;
    tone: PlayerErrorTone;
    area: "payment" | "screen";
  } | null>(null);
  const attemptVersionSig = useSignal(0);

  const toastRef = useRef<ReturnType<typeof createPlayerToast> | null>(null);
  const attemptsRef = useRef(new Map<string, Attempt>());
  const loadSeqRef = useRef(0);
  const handlingSignInRef = useRef(false);
  const pendingFocusHeadingRef = useRef(focusHeadingInitial);
  const scrolledHashRef = useRef(false);

  const attemptKey = (item: Edition, mode: RulebookPlayMode) =>
    `kelana-catalog-attempt:${JSON.stringify([item.packId, item.version, mode])}`;
  const getAttempt = (item: Edition, mode: RulebookPlayMode) => {
    const key = attemptKey(item, mode);
    const attempt = attemptsRef.current.get(key) ?? readStored<Attempt>(key);
    return attempt?.buyerAccountId && attempt.buyerAccountId !== authSig.value?.user?.userId ? undefined : attempt;
  };
  const setAttempt = (item: Edition, mode: RulebookPlayMode, value?: Attempt) => {
    const key = attemptKey(item, mode);
    if (value) attemptsRef.current.set(key, value);
    else attemptsRef.current.delete(key);
    store(key, value);
    attemptVersionSig.value += 1;
  };

  function selectedEdition() {
    const editions = catalogSig.value?.editions;
    if (requestedVersion !== null) return editions?.find(item => item.packId === pack && item.version === version);
    return editions?.reduce<Edition | undefined>((latest, item) =>
      item.packId === pack && (!latest || item.version > latest.version) ? item : latest, undefined);
  }
  const isOwned = (packId: string) => Boolean(catalogSig.value?.ownedPackIds?.includes(packId));
  const entitlementFor = (packId: string) =>
    catalogSig.value?.entitlements?.find((entry) => entry.packId === packId);

  async function loadPreviews(authenticated: boolean) {
    if (!authenticated) {
      previewsSig.value = [];
      previewsLoadingSig.value = false;
      previewsCheckedSig.value = true;
      return;
    }
    previewsLoadingSig.value = true;
    try {
      const { ok, data } = await fetchApiJson<{ ok?: boolean; previews?: ClaimTeamPreview[] }>(
        previewsEndpoint,
        { signal, cache: "no-store" },
      );
      if (signal.aborted) return;
      previewsSig.value = ok && Array.isArray(data.previews) ? data.previews : [];
    } catch {
      if (!signal.aborted) previewsSig.value = [];
    } finally {
      if (!signal.aborted) {
        previewsLoadingSig.value = false;
        previewsCheckedSig.value = true;
      }
    }
  }

  async function load() {
    const sequence = ++loadSeqRef.current;
    loadingSig.value = true;
    try {
      const { ok, data } = await fetchApiJson<Catalog>(endpoint, { signal });
      if (!ok || !Array.isArray(data.editions)) throw new Error("catalog-invalid");
      if (signal.aborted || sequence !== loadSeqRef.current) return;
      catalogSig.value = data;
      if (data.auth) {
        authSig.value = hydrateAuthFromCatalog(data.auth);
      }
      if (Array.isArray(data.activeRooms)) {
        activeRoomSig.value = reconcileActiveRoomsFromServer(data.activeRooms);
      }
      freshSig.value = true;
      failedSig.value = false;
      store(cacheKey, data);
      if (!communityBrowser) {
        void loadPreviews(Boolean(data.auth?.authenticated ?? authSig.value?.authenticated));
      }
    } catch {
      if (signal.aborted || sequence !== loadSeqRef.current) return;
      failedSig.value = true;
      freshSig.value = false;
    }
    loadingSig.value = false;
  }

  function applyCatalogError(input: unknown, item: Edition, type: string, mode: RulebookPlayMode) {
    const surface = item.priceIdr > 0 ? "checkout" : "catalog";
    const resolved = resolvePlayerError(input, {
      surface,
      action: type,
      target: `${item.packId}@${item.version}`,
    });
    if (resolved.endedPayment) setAttempt(item, mode);
    if (resolved.placement === "toast") {
      inlineErrorSig.value = null;
      toastRef.current?.show(resolved);
    } else {
      toastRef.current?.clear();
      const area = item.priceIdr > 0 && Boolean(getAttempt(item, mode)?.order) ? "payment" : "screen";
      inlineErrorSig.value = { message: resolved.message, tone: resolved.tone, area };
    }
  }

  function promptCheckoutSignIn(item: Edition, mode: RulebookPlayMode) {
    handlingSignInRef.current = true;
    openAuthModal({
      reason: "Masuk dengan email agar paket tersimpan permanen di akunmu.",
      ownedCount: catalogSig.value?.ownedPackIds?.length ?? 0,
      onSignedIn: async () => {
        if (signal.aborted) {
          handlingSignInRef.current = false;
          return;
        }
        try {
          setAttempt(item, mode);
          await load();
          if (signal.aborted) return;
          const latest = selectedEdition();
          if (latest && latest.packId === item.packId && !isOwned(latest.packId)) {
            void submit("buy", latest, mode);
          }
        } finally {
          handlingSignInRef.current = false;
        }
      },
      onClose: () => {
        if (!authSig.value?.authenticated) handlingSignInRef.current = false;
      },
    });
  }

  async function submit(type: string, item: Edition, mode = playMode(item, modeSig.value)) {
    if (signal.aborted || !freshSig.value || busySig.value) return;
    if (type === "play" && !authSig.value?.authenticated) {
      openHostSignIn(() => void submit(type, item, mode));
      return;
    }
    if (
      (type === "buy" || type === "check-payment" || type === "simulate-payment") &&
      !authSig.value?.authenticated
    ) {
      promptCheckoutSignIn(item, mode);
      return;
    }
    let attempt = getAttempt(item, mode);
    if (!attempt) {
      attempt = { id: crypto.randomUUID(), ...(type !== "play" && { buyerAccountId: authSig.value?.user?.userId }) };
      setAttempt(item, mode, attempt);
    }
    busySig.value = true;
    inlineErrorSig.value = null;
    try {
      const preferredHostName =
        authSig.value?.user?.displayName?.trim() || readRememberedGuestName();
      const { ok, status, data: reply } = await fetchApiJson<CheckoutReply>(endpoint, {
        signal,
        body: {
          type,
          edition: item.packId,
          version: item.version,
          mode,
          requestId: attempt.id,
          ...(preferredHostName ? { hostName: preferredHostName } : {}),
        },
      });
      if (signal.aborted) return;
      if (status === 401 || reply.error === "auth-required") {
        authSig.value = {
          authenticated: false,
          user: null,
          allowSandboxOtp: Boolean(authSig.value?.allowSandboxOtp),
        };
        if (type === "play") openHostSignIn(() => void submit(type, item, mode));
        else promptCheckoutSignIn(item, mode);
        return;
      }
      if (reply.error || !ok) {
        if (reply.error === "pack-already-owned") setAttempt(item, mode);
        if (reply.error === "payment-reconciliation-required" && attempt.order?.paymentMode === "midtrans-production") {
          setAttempt(item, mode, { ...attempt, requiresReconciliation: true });
        }
        applyCatalogError({ error: reply.error, status }, item, type, mode);
        if (
          reply.error === "pack-already-owned" ||
          reply.error === "entitlement-active-room-exists"
        ) {
          void load();
        }
        return;
      }
      toastRef.current?.clear();
      toastRef.current?.resetDedupe();
      const code = reply.roomCode ?? reply.pass?.roomCode ?? reply.order?.roomCode;
      if (code) {
        setAttempt(item, mode);
        saveActiveRoom({
          roomCode: code,
          format: item.format,
          packId: item.packId,
          version: item.version,
          title: item.title,
          phase: "lobby",
          role: item.format === "claim-the-city" ? mode : "none",
        });
        options.openRoom(item.format, code);
      } else if (reply.order?.status === "settled") {
        setAttempt(item, mode);
        await load();
        if (!signal.aborted) {
          toastRef.current?.show({
            message: "Pembayaran berhasil. Paket kini dimiliki — klik Buat ruang untuk mulai.",
            tone: "info",
            dedupeKey: `settled:${reply.order.orderId}`,
          });
        }
      } else if (reply.order) {
        setAttempt(item, mode, { ...attempt, order: reply.order });
      }
    } catch (error) {
      if (!signal.aborted) {
        applyCatalogError(error, item, type, mode);
      }
    } finally {
      if (!signal.aborted) {
        busySig.value = false;
        queueMicrotask(() => {
          (
            root.querySelector<HTMLElement>(`[data-cat-action="${type}"]:not([disabled])`) ??
            root.querySelector<HTMLElement>('[data-cat-action="check-payment"]')
          )?.focus({ preventScroll: true });
        });
      }
    }
  }

  useEffect(() => {
    toastRef.current = createPlayerToast({ signal, layout: "page" });
    onAuthChange((next) => {
      if (authSig.peek()?.user?.userId !== next.user?.userId) {
        activeRoomSig.value = undefined;
        ++loadSeqRef.current;
      }
      authSig.value = next;
      if (handlingSignInRef.current) return;
      const selected = selectedEdition();
      if (selected) setAttempt(selected, playMode(selected, modeSig.value));
      void load();
    }, signal);
    const onOnline = () => {
      if (!freshSig.value || failedSig.value) void load();
    };
    window.addEventListener("online", onOnline, { signal });
    void load();
    return () => {
      toastRef.current?.destroy();
      toastRef.current = null;
    };
  }, []);

  const item = selectedEdition();
  const effectiveMode = item ? playMode(item, modeSig.value) : modeSig.value;
  void attemptVersionSig.value;
  const currentAttempt = item && getAttempt(item, effectiveMode);
  const owned = item ? isOwned(item.packId) : false;

  useEffect(() => {
    document.title = pack
      ? item
        ? `${item.title} · Kelana Ria`
        : "Edisi · Kelana Ria"
      : communityBrowser ? "Edisi komunitas · Kelana Ria" : "Arena · Kelana Ria";
  }, [pack, item?.title]);

  useLayoutEffect(() => {
    if ((!pack && !previewPack) || !pendingFocusHeadingRef.current) return;
    if (pack && !item && loadingSig.value) return;
    pendingFocusHeadingRef.current = false;
    if (document.activeElement !== document.body) return;
    const action = location.hash === "#edition-action" && root.querySelector<HTMLElement>("#edition-action");
    const target = action || root.querySelector<HTMLElement>("h1");
    if (target) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
    if (action) action.scrollIntoView({ block: "center", behavior: "instant" });
  }, [pack, item?.packId, loadingSig.value]);

  useEffect(() => {
    if (pack || communityBrowser || !catalogSig.value?.editions || !location.hash || scrolledHashRef.current) return;
    const targetId = location.hash.slice(1);
    const anchor = targetId ? document.getElementById(targetId) : null;
    if (anchor) {
      scrolledHashRef.current = true;
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      anchor.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    }
  }, [pack, catalogSig.value?.editions?.length]);

  const motionApiSig = useSignal<CatalogMotionApi | null>(cachedCatalogMotion);
  const prevEffectiveModeRef = useRef<RulebookPlayMode | null>(null);

  useEffect(() => {
    if (motionApiSig.value) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const activate = () => {
      void loadCatalogMotion().then((mod) => {
        if (!signal.aborted && mod) {
          motionApiSig.value = mod;
        }
      });
    };
    root.addEventListener("pointerdown", activate, { once: true, passive: true, signal });
    root.addEventListener("keydown", activate, { once: true, passive: true, signal });
    return () => {
      root.removeEventListener("pointerdown", activate);
      root.removeEventListener("keydown", activate);
    };
  }, []);

  useEffect(() => {
    const api = motionApiSig.value;
    if (!api || !api.motionAllowed()) return;
    const targets = root.querySelectorAll(
      ".cat-actions button, .cat-modes button, .cat-resume-banner button",
    );
    return api.attachPress(targets, { scale: 0.97, preset: "snappy" });
  }, [motionApiSig.value, pack, item?.packId, catalogSig.value?.editions?.length, Boolean(activeRoomSig.value)]);

  useEffect(() => {
    const prev = prevEffectiveModeRef.current;
    prevEffectiveModeRef.current = effectiveMode;
    if (!pack || !item || !prev || prev === effectiveMode) return;
    const api = motionApiSig.value;
    if (!api || !api.motionAllowed()) return;
    const activeBtn = root.querySelector<HTMLElement>(`.cat-modes button[data-cat-action="${effectiveMode}"]`);
    const stopPop = api.animatePop(activeBtn, { fromScale: 0.9, preset: "snappy" });
    const facts = root.querySelectorAll(".cat-facts > div");
    const stopFacts = api.animateStaggerIn(facts, { offsetY: 6, delayStep: 0.025, preset: "snappy" });
    return () => {
      stopPop();
      stopFacts();
    };
  }, [effectiveMode, pack, item?.packId]);

  const openAccount = () =>
    openAuthModal({
      mode: "account",
      ownedCount: catalogSig.value?.ownedPackIds?.length ?? 0,
    });
  const openSignIn = () =>
    openAuthModal({
      ownedCount: catalogSig.value?.ownedPackIds?.length ?? 0,
    });

  function openStudio() {
    if (authSig.value && !authSig.value.authenticated) {
      openAuthModal({
        reason: "Masuk dengan email untuk menyimpan draf, publikasi, dan pendapatan kreator.",
        ownedCount: catalogSig.value?.ownedPackIds?.length ?? 0,
        onSignedIn: () => {
          if (!signal.aborted) options.openStudio();
        },
      });
      return;
    }
    options.openStudio();
  }

  useLayoutEffect(() => {
    function CatalogMastActions() {
      return (
        <>
          {!pack && !previewPack && !communityBrowser && (
            <button type="button" id="chooser-studio" class="mast-nav-link" onClick={openStudio}>
              Studio Kreator
            </button>
          )}
          <AccountChip auth={authSig.value} onOpenAccount={openAccount} onOpenAuth={openSignIn} />
        </>
      );
    }

    return mountPreact(options.mastSlot, () => <CatalogMastActions />);
  }, []);

  async function createInviteRoom(item: Edition, accountId: string) {
    if (signal.aborted || busySig.value) return;
    const storageKey = `kelana-claim-invite:${item.packId}:${item.version}:${accountId}`;
    const requestId = readStored<string>(storageKey) ?? crypto.randomUUID();
    store(storageKey, requestId);
    const key = { packId: item.packId, version: item.version, roomMode: "real-gps" as const };
    busySig.value = true;
    inlineErrorSig.value = null;
    try {
      const { ok, status, data } = await sendTabletop(key, "create-public-claim-lobby", { requestId, setup: "invite" }, signal);
      if (signal.aborted) return;
      if (ok && data.publicRoom) {
        store(storageKey, undefined);
        options.navigate(tabletopLink({ ...key, publicRoom: data.publicRoom }, true));
      } else if (status === 401) {
        openHostSignIn(user => void createInviteRoom(item, user.userId));
      } else {
        inlineErrorSig.value = { message: tabletopError(data.error), tone: "error", area: "screen" };
      }
    } catch {
      if (!signal.aborted) inlineErrorSig.value = { message: tabletopError(), tone: "error", area: "screen" };
    } finally {
      busySig.value = false;
    }
  }

  function joinRoom() {
    openJoinRoomModal({ signal, authState: authSig.value, onJoined: options.openRoom, onClaimInvite: options.navigate });
  }

  const offlineNode = failedSig.value ? (
    <div class="cat-message" role="status">
      Katalog belum bisa diperbarui. Periksa koneksi.{" "}
      <button
        type="button"
        class="secondary"
        data-cat-action="retry"
        onClick={() => void load()}
      >
        Coba lagi
      </button>
    </div>
  ) : null;

  if (previewPack) {
    const selectedPreview = previewsSig.value.find(
      (entry) => entry.packId === previewPack && entry.version === version,
    );
    const backLink = (
      <a
        class="cat-back"
        href="/catalog"
        data-catalog-link
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          options.navigate(new URL("/catalog", location.origin).href);
        }}
      >
        ‹ Katalog
      </a>
    );

    if (!authSig.value?.authenticated) {
      return (
        <article class="cat-detail" data-testid="catalog-preview-denied">
          <PageHeader title="Pratinjau privat lokal" actions={backLink} />
          <InlineAlert
            message="Pratinjau kandidat privat hanya tersedia untuk akun penyelenggara lokal yang berwenang."
            tone="warn"
          />
          <div class="cat-actions">
            <button type="button" class="primary" onClick={openSignIn}>
              Masuk dengan Email
            </button>
          </div>
        </article>
      );
    }

    if (!selectedPreview) {
      return (
        <article class="cat-detail" data-testid="catalog-preview-unavailable">
          <PageHeader title="Pratinjau privat lokal" actions={backLink} />
          {loadingSig.value || previewsLoadingSig.value || !previewsCheckedSig.value ? (
            <p role="status">Memuat pratinjau privat…</p>
          ) : (
            <InlineAlert
              message="Pratinjau kandidat privat ini tidak tersedia untuk akunmu atau belum disemai di lingkungan lokal."
              tone="warn"
            />
          )}
        </article>
      );
    }

    const travelText = formatTransitModes(selectedPreview.allowedTransitModes);
    const previewFacts: [string, string][] = [
      ["Status", selectedPreview.unverifiedLabel],
      selectedPreview.startPolicy === "dispersed"
        ? ["Keberangkatan", "Tiap tim memilih titik berangkat sendiri."]
        : ["Titik awal", selectedPreview.startName],
      [
        "Tim",
        `${selectedPreview.minTeams}–${selectedPreview.maxTeams} tim (${selectedPreview.minTeamSize}–${selectedPreview.maxTeamSize} pemain/tim)`,
      ],
      ["Landmark", `${selectedPreview.landmarkCount} lokasi · tanpa zona`],
      ...(travelText ? [["Moda perjalanan", travelText] as [string, string]] : []),
      ["Durasi ronde", `${selectedPreview.durationMinutes} menit`],
      [
        "Dek",
        `${selectedPreview.tacticalDeckSummary.totalCards} kartu · maks. ${selectedPreview.tacticalDeckSummary.maxHandSize}/tim`,
      ],
      ["Harga publik", "Belum ditetapkan · Hanya uji privat"],
    ];

    return (
      <article class="cat-detail" aria-label="Detail pratinjau kandidat privat" data-testid="catalog-preview-detail">
        <PageHeader title={editionTitle(selectedPreview)} actions={backLink} />
        <div class="cat-cover cat-hero claim-the-city cat-preview-hero">
          <div class="cat-hero-copy">
            <div class="cat-hero-badges">
              <span class="cat-hero-tag">
                {formatNames["claim-the-city"]} · v{selectedPreview.version}
              </span>
              <span class="cat-preview-badge" data-testid="preview-unverified-badge">
                {selectedPreview.unverifiedLabel}
              </span>
            </div>
            <p>{selectedPreview.cityLabel}</p>
          </div>
        </div>
        <InlineAlert
          message="Kandidat uji lokal privat (bukan rilis publik dan belum terverifikasi lapangan). Pembelian dan ruang publik Claim the City tetap dinonaktifkan."
          tone="info"
        />
        <section class="cat-box">
          <h2>Cara bermain (Uji Privat)</h2>
          <p>{gameOverviews["claim-the-city"]}</p>
        </section>
        {selectedPreview.byline && <p class="cat-byline">Oleh {selectedPreview.byline}</p>}
        <section class="cat-rules" aria-label="Aturan kandidat edisi">
          <h2>Aturan kandidat edisi</h2>
          <p>{selectedPreview.ownershipPolicy === "first-claim"
            ? "Keberhasilan pertama menguasai landmark secara permanen. Kuasai landmark terbanyak sebelum waktu habis. Jika seri, tim berbagi kemenangan."
            : "Kuasai landmark terbanyak bersama tim sebelum waktu habis. Penemuan unik menjadi penentu jika seri."}</p>
          <dl class="cat-facts">
            {previewFacts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <div class="cat-actions">
          <button
            type="button"
            class="primary"
            data-cat-action="open-preview-studio"
            onClick={() => options.openStudio()}
          >
            Siapkan di Studio Kreator
          </button>
          <a class="secondary cat-link" href={selectedPreview.tabletopHref} data-cat-action="open-preview-tabletop">
            Buka Lobi Tabletop Privat
          </a>
        </div>
      </article>
    );
  }

  function launch(edition: Edition, mode = playMode(edition)) {
    inlineErrorSig.value = null;
    const roomCode = entitlementFor(edition.packId)?.activeRoomCode;
    if (roomCode) {
      options.openRoom(edition.format, roomCode);
    } else if (edition.format === "claim-the-city" && edition.inviteLobby) {
      const user = authSig.value?.user;
      if (user) void createInviteRoom(edition, user.userId);
      else openHostSignIn(user => void createInviteRoom(edition, user.userId));
    } else if ((edition.priceIdr === 0 || isOwned(edition.packId)) && claimFieldEdition(edition)) {
      claimSetupSig.value = editionKey(edition);
      if (!authSig.value?.authenticated) openSignIn();
    } else {
      void submit("play", edition, mode);
    }
  }

  function roomSetup(item: Edition) {
    const key = editionKey(item);
    const user = authSig.value?.user;
    if (claimSetupSig.value !== key || !user || !freshSig.value) return null;
    const edition = claimFieldEdition(item);
    return edition && <ClaimFieldSetup key={`${key}:${user.userId}`} edition={edition} accountId={user.userId} />;
  }

  function playAction(edition: Edition, onClick: () => void) {
    const roomCode = entitlementFor(edition.packId)?.activeRoomCode;
    return <button type="button" class="primary" data-cat-action={roomCode ? "resume-room" : "play"}
      data-room-code={roomCode} data-format={roomCode ? edition.format : undefined}
      disabled={busySig.value || !freshSig.value} onClick={onClick}>
      {busySig.value ? "Membuat ruang…" : roomCode ? `Lanjutkan Ruang (${roomCode})` :
        edition.priceIdr === 0 ? "Buat ruang gratis" : "Buat ruang"}
    </button>;
  }

  function listingAction(edition: Edition, href: string, follow: (href: string) => void) {
    const needsPurchase = edition.priceIdr > 0 && !isOwned(edition.packId);
    const chooseMode = edition.format === "claim-the-city" && !isRedesignedClaim(edition) &&
      edition.minPlayers === 1 && edition.maxPlayers > 1;
    if (!needsPurchase && !chooseMode) return playAction(edition, () => launch(edition));
    const canBuy = catalogSig.value?.allowSandboxCheckout || catalogSig.value?.productionCheckout?.some(product =>
      product.packId === edition.packId && product.version === edition.version);
    if (needsPurchase && (!freshSig.value || !canBuy)) return null;
    return <a class="arena-button arena-primary" href={`${href}#edition-action`}
      onClick={event => catalogLink(event, follow)}>
      {needsPurchase ? `Beli edisi · ${price(edition)}` : edition.priceIdr === 0 ? "Buat ruang gratis" : "Buat ruang"}
    </a>;
  }

  if (pack) {
    const productionCheckout = catalogSig.value?.productionCheckout?.some(product =>
      product.packId === item?.packId && product.version === item?.version);
    const allowCheckout = productionCheckout || catalogSig.value?.allowSandboxCheckout ||
      currentAttempt?.order?.paymentMode === "midtrans-production";
    const hasPaymentOrder = Boolean(
      item &&
        item.priceIdr > 0 &&
        !owned &&
        allowCheckout &&
        currentAttempt?.order,
    );
    const inlineErr = inlineErrorSig.value;
    const screenAlert =
      inlineErr && !(inlineErr.area === "payment" && hasPaymentOrder) ? (
        <InlineAlert message={inlineErr.message} tone={inlineErr.tone} />
      ) : null;

    const backLink = (
      <a class="cat-back" href={catalogBackHref(params)}
        onClick={event => catalogLink(event, href => {
          if (history.state?.fromArenaListing) history.back();
          else options.navigate(href);
        })}>
        {params.get("view") === "community" ? "‹ Kembali ke edisi komunitas" : "‹ Arena"}
      </a>
    );

    if (!item) {
      return (
        <article class="cat-detail">
          <PageHeader title="Edisi permainan" actions={backLink} />
          {loadingSig.value ? (
            <p role="status">Memuat edisi…</p>
          ) : (
            offlineNode ?? (
              <InlineAlert
                message="Edisi sudah tidak tersedia. Kembali ke daftar untuk memilih edisi lain."
                tone="warn"
              />
            )
          )}
        </article>
      );
    }

    const key = editionKey(item);
    const isProductionAttempt = currentAttempt?.order?.paymentMode === "midtrans-production";
    const order = !isProductionAttempt || freshSig.value ? currentAttempt?.order : undefined;
    const redirect = order?.snapRedirectUrl;
    const productionOrder = order?.paymentMode === "midtrans-production";
    const paymentLabel = productionOrder ? "Pembayaran" : "Pembayaran uji";
    const productionExpired = productionOrder && (order.status === "expired" || order.expiresAt <= Date.now());
    const requiresReconciliation = currentAttempt?.requiresReconciliation;
    const paymentStatus = requiresReconciliation ? "Menunggu pemeriksaan operator"
      : productionExpired ? "Waktu pembayaran habis" : "Menunggu konfirmasi pembayaran";
    const showPayLink = !requiresReconciliation && order?.status === "pending" &&
      (!productionOrder || (productionCheckout && !productionExpired)) &&
      (order.paymentMode === "midtrans-sandbox" || productionOrder) && Boolean(redirect?.startsWith("https://"));

    return (
      <article class="cat-detail arena-detail" data-rush={item.isOfficial && item.packId === rushPack || undefined} aria-label="Detail edisi">
        <PageHeader title={editionTitle(item)} actions={<>
          {backLink}
        </>} />

        <div class="arena-detail-hero">
          <EditionCover item={item} detail />
          {item.isOfficial && item.packId === rushPack && <RushTitle />}
          <EditionNameplate item={item} detail owned={owned} />
        </div>
        <EditionFacts item={item} />

        {item.format === "claim-the-city" && !isRedesignedClaim(item) && item.minPlayers === 1 && item.maxPlayers > 1 && (
          <div class="cat-modes" role="group" aria-label="Mode permainan">
            {(["solo", "group"] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                class="secondary"
                data-cat-action={choice}
                aria-pressed={effectiveMode === choice}
                disabled={busySig.value}
                onClick={() => {
                  modeSig.value = choice;
                  const url = new URL(location.href);
                  url.searchParams.set("mode", choice);
                  history.replaceState(history.state, "", url);
                  inlineErrorSig.value = null;
                  toastRef.current?.clear();
                }}
              >
                {choice === "solo" ? "Solo" : "Grup"}
              </button>
            ))}
          </div>
        )}

        {offlineNode}

        {item.archived && owned && (
          <p class="cat-message" role="status">
            Edisi ini diarsipkan dari katalog publik, tetapi kamu tetap dapat memainkannya kembali.
          </p>
        )}

        <div class="cat-actions arena-actions" id="edition-action" aria-busy={busySig.value}>
          {item.priceIdr === 0 || owned ? (
            playAction(item, () => launch(item, effectiveMode))
          ) : !allowCheckout ? (
            freshSig.value ? (
              <p class="cat-message" role="status">
                Edisi berbayar belum bisa dibeli pada uji publik ini.
              </p>
            ) : null
          ) : !order ? (
            <button
              type="button"
              class="primary"
              data-cat-action="buy"
              disabled={busySig.value || !freshSig.value}
              onClick={() => void submit("buy", item)}
            >
              {productionCheckout ? "Beli paket" : "Beli paket · Uji pembayaran"}
            </button>
          ) : (
            <section class="cat-box" aria-label={paymentLabel}>
              <h2>{paymentLabel}</h2>
              <p role="status">{price(item)} · Beli sekali · {paymentStatus}</p>
              {productionOrder && <p>Nomor pesanan <strong>{order.orderId}</strong></p>}
              {inlineErr?.area === "payment" && (
                <InlineAlert
                  message={inlineErr.message}
                  tone={inlineErr.tone}
                  testId="payment-inline-alert"
                />
              )}
              {showPayLink && (
                <a class="cat-link" href={redirect} target="_blank" rel="noopener noreferrer">
                  {productionOrder ? "Buka pembayaran" : "Buka pembayaran uji"}
                </a>
              )}
              <button
                type="button"
                class="secondary"
                data-cat-action="check-payment"
                disabled={busySig.value || !freshSig.value}
                onClick={() => void submit("check-payment", item)}
              >
                Cek status pembayaran
              </button>
              {order.paymentMode === "recorded-sandbox" && (
                <button
                  type="button"
                  class="primary"
                  data-cat-action="simulate-payment"
                  disabled={busySig.value || !freshSig.value}
                  onClick={() => void submit("simulate-payment", item)}
                >
                  Simulasikan pembayaran berhasil
                </button>
              )}
            </section>
          )}
        </div>

        {screenAlert}
        {roomSetup(item)}

        <section class="arena-how" aria-labelledby="edition-how-to">
          <h2 id="edition-how-to">Cara bermain</h2>
          <p>{gameOverviews[item.format]}</p>
          <PracticeGuide key={`${key}:${effectiveMode}`} edition={item} mode={effectiveMode} />
        </section>
        {item.summary && <p class="cat-description">{item.summary}</p>}
        {item.community ? (
          <div class="cat-byline cat-community-byline">
            {item.community.logoUrl && <img src={item.community.logoUrl} alt="" width={36} height={36} referrerPolicy="no-referrer" />}
            <p>
              {item.byline && item.byline !== item.community.name ? `Oleh ${item.byline} bersama ` : "Oleh "}
              <a href={`/komunitas/${encodeURIComponent(item.community.slug)}`}>{item.community.name}</a>
            </p>
          </div>
        ) : item.byline && <p class="cat-byline">Oleh {item.byline}</p>}
        <section class="cat-rules" aria-label="Aturan edisi">
          <h2>Aturan edisi</h2>
          <p>{objective(item, effectiveMode)}</p>
          {item.format === "hide-and-seek" && <p>{questionRepeatRules[item.repeatCostMode]}</p>}
          <dl class="cat-facts">
            {buildFacts(item, effectiveMode, owned).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {item.isOfficial && item.packId === rushPack &&
          <a class="rush-local" href="/play?local=1">Main bergantian di satu HP · 3 lokasi ↗</a>}

        <CommunityResultsStrip
          item={item}
          sharedRecaps={catalogSig.value?.sharedRecaps}
          onNavigate={options.navigate}
        />
      </article>
    );
  }

  const editions = catalogSig.value?.editions;
  const privatePreviews = previewsSig.value.filter(preview => !editions?.some(item =>
    item.format === "claim-the-city" && item.packId === preview.packId && item.version === preview.version && item.inviteLobby));
  return (
    <>
      <PageHeader id="arena-heading" title={communityBrowser ? "Edisi komunitas" : "Arena"} actions={<>
          {communityBrowser && <a class="cat-back" href={params.has("format") ?
            `/catalog?${new URLSearchParams({ format: params.get("format")! })}` : "/catalog"}
            onClick={event => catalogLink(event, href => {
              if (history.state?.fromArenaListing) history.back();
              else options.navigate(href);
            })}>‹ Kembali ke Arena</a>}
          <button
            type="button"
            class="secondary"
            data-cat-action="open-join-modal"
            data-testid="home-join-room-btn"
            onClick={joinRoom}
          >
            Gabung Ruang
          </button>
          {!communityBrowser && <a class="cat-link" href="/?recaps=1">
            Riwayat pertandingan
          </a>}
      </>} />

      {!communityBrowser && !activeRoomSig.value && params.get("format") !== "hide-and-seek" && (
        featured?.format === "claim-the-city" && <a class="arena-rush" href={`/catalog?edition=${featured.packId}`}>
          <span><strong>{featured.title}</strong>{featured.landmarkCount} landmark · Main antartim</span>
          <b>Mulai main →</b>
        </a>
      )}
      {!communityBrowser && activeRoomSig.value && (
        <ResumeRoomBanner
          room={activeRoomSig.value}
          onResume={(fmt, code) => {
            const room = activeRoomSig.peek();
            if (room?.roomKind === "claim-team") options.navigate(tabletopLink({ ...room, publicRoom: code }));
            else options.openRoom(fmt, code);
          }}
          onDismiss={(code) => {
            dismissActiveRoom(code);
            activeRoomSig.value = catalogSig.value?.activeRooms
              ? reconcileActiveRoomsFromServer(catalogSig.value.activeRooms)
              : readStoredActiveRoom();
            if (catalogSig.value) store(cacheKey, catalogSig.value);
          }}
        />
      )}

      {!communityBrowser && <PwaInstallHost signal={signal} />}
      <CatalogListings
        editions={editions}
        community={communityBrowser}
        loading={loadingSig.value}
        failed={failedSig.value}
        fresh={freshSig.value}
        busy={busySig.value}
        isOwned={isOwned}
        navigate={options.navigate}
        focusHeading={focusHeadingInitial}
        retry={() => void load()}
        action={listingAction}
        roomSetup={roomSetup}
        resetAction={() => {
          claimSetupSig.value = undefined;
          inlineErrorSig.value = null;
          toastRef.current?.clear();
        }}
        alert={inlineErrorSig.value && <InlineAlert message={inlineErrorSig.value.message} tone={inlineErrorSig.value.tone} />}
      />

      {!communityBrowser && privatePreviews.length > 0 && (
        <section
          class="catalog-group cat-private-previews"
          aria-labelledby="catalog-private-previews"
          data-testid="catalog-private-previews"
        >
          <div class="catalog-group-head">
            <h2 id="catalog-private-previews">
              <span aria-hidden="true" class="cat-mark claim-the-city">
                ◆
              </span>
              Pratinjau Kandidat Privat (Lokal)
            </h2>
            <p class="catalog-group-sub">
              Hanya terlihat oleh akun penyelenggara di lingkungan uji lokal. Belum terverifikasi lapangan dan tidak tampil di katalog publik.
            </p>
          </div>
          <div class="catalog-grid">
            {privatePreviews.map((preview) => {
              const href = previewHref(preview);
              const travelText = formatTransitModes(preview.allowedTransitModes);
              return (
                <a
                  key={`${preview.packId}@${preview.version}`}
                  class="cat-card cat-preview-card"
                  href={href}
                  data-catalog-link
                  data-preview-pack-id={preview.packId}
                  data-preview-version={preview.version}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    options.navigate(new URL(href, location.origin).href);
                  }}
                >
                  <div class="cat-cover claim-the-city cat-preview-cover">
                    <div class="cat-cover-tags">
                      <span class="cat-cover-city">{preview.cityLabel}</span>
                      <span class="cat-preview-badge">Uji Privat</span>
                    </div>
                  </div>
                  <div class="cat-card-copy">
                    <h3>{editionTitle(preview)}</h3>
                    <p>
                      v{preview.version} · {preview.minTeams}–{preview.maxTeams} tim · {preview.landmarkCount} landmark
                    </p>
                    <p class="cat-preview-note">
                      {preview.unverifiedLabel}
                      {travelText ? ` · ${travelText}` : ""}
                    </p>
                    <div class="cat-card-footer">
                      <span>{preview.durationMinutes} mnt</span>
                      <strong>
                        Pratinjau <span aria-hidden="true">›</span>
                      </strong>
                    </div>
                  </div>
                </a>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

export function mountRulebookCatalog(root: HTMLElement, options: Options, focusHeading = false) {
  const lifetime = new AbortController();
  const unmount = mountPreact(root, () => (
    <CatalogApp
      root={root}
      options={options}
      focusHeadingInitial={focusHeading}
      signal={lifetime.signal}
    />
  ));
  return () => {
    lifetime.abort();
    unmount();
  };
}
