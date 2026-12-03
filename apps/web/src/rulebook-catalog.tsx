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
import { useEffect, useRef } from "preact/hooks";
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
import { mountPreact } from "./ui/mount";
import jakartaCover from "./assets/jakarta.webp";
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
const formatNames = { "claim-the-city": "Claim the City", "hide-and-seek": "Hide & Seek" } as const;
const formatSubtitles: Record<RulebookFormat, string> = {
  "claim-the-city": "Rebut & kunci landmark nyata bersama tim untuk kuasai kota.",
  "hide-and-seek": "Sembunyi di stasiun transit; pencari melacak lewat radar & petunjuk.",
};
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
  navigate: (href: string) => void;
  openRoom: (format: RulebookFormat, code: string) => void;
  openPractice: (edition: Edition, mode: RulebookPlayMode) => Promise<void>;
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

function detailHref(item: Edition) {
  return `/catalog?${new URLSearchParams({ edition: item.packId, version: String(item.version) })}`;
}

function price(item: Edition) {
  return item.priceIdr === 0 ? "Gratis" : `Rp${item.priceIdr.toLocaleString("id-ID")}`;
}

export function playerRange(minimum: number, maximum: number) {
  return `${minimum === maximum ? minimum : `${minimum}–${maximum}`} pemain`;
}

function roundTime(item: Edition) {
  return item.format === "claim-the-city"
    ? `${item.durationMinutes} mnt`
    : `${item.searchLimitMinutes} mnt/pencarian`;
}

function cleanTitle(title: string, format: RulebookFormat) {
  const separator = ` · ${formatNames[format]}`;
  const index = title.lastIndexOf(separator);
  const suffix = title.slice(index + separator.length);
  return index > 0 && (suffix === "" || /^ \([^)]+\)$/.test(suffix))
    ? title.slice(0, index) + suffix
    : title;
}

function editionTitle(item: Edition) {
  return cleanTitle(item.title, item.format);
}

function isJakartaCover(item: Edition) {
  return item.cityLabel.toLocaleLowerCase("id-ID").includes("jakarta");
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

function OwnedBadge({ extraClass = "" }: { extraClass?: string }) {
  return (
    <span class={extraClass ? `cat-owned-badge ${extraClass}` : "cat-owned-badge"} data-testid="owned-badge">
      <span class="cat-owned-mark" aria-hidden="true">
        ✓
      </span>{" "}
      Dimiliki
    </span>
  );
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
  const title = cleanTitle(room.title, room.format);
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
          Lanjutkan Permainan
        </button>
      </div>
    </section>
  );
}

function EditionCard({
  item,
  owned,
  onNavigate,
}: {
  item: Edition;
  owned: boolean;
  onNavigate: (href: string) => void;
}) {
  const footerPrice =
    item.priceIdr === 0 ? "Gratis" : owned ? "Dimiliki" : `${price(item)} · Beli sekali`;
  const href = detailHref(item);
  return (
    <a
      class="cat-card"
      href={href}
      data-catalog-link
      data-pack-id={item.packId}
      data-version={item.version}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onNavigate(new URL(href, location.origin).href);
      }}
    >
      <div class={`cat-cover ${item.format}`}>
        {isJakartaCover(item) && <img src={jakartaCover} alt="" width={800} height={550} />}
        <div class="cat-cover-tags">
          <span class="cat-cover-city">{item.cityLabel}</span>
          {item.priceIdr > 0 && owned && <OwnedBadge />}
        </div>
      </div>
      <div class="cat-card-copy">
        <h3>{editionTitle(item)}</h3>
        <p>
          v{item.version} · {item.format === "claim-the-city" && item.inviteLobby ? "Tim fleksibel" : playerRange(item.minPlayers, item.maxPlayers)}
        </p>
        {item.community && <p class="cat-community-brand">{item.community.name}</p>}
        <div class="cat-card-footer">
          <span>{roundTime(item)}</span>
          <strong>
            {footerPrice} <span aria-hidden="true">›</span>
          </strong>
        </div>
      </div>
    </a>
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
  const pack = params.get("edition");
  const previewPack = params.get("preview");
  const requestedVersion = params.get("version");
  const version = requestedVersion === null ? NaN : Number(requestedVersion);

  const initialCatalog = readStored<Catalog>(cacheKey);
  const catalogSig = useSignal<Catalog | undefined>(initialCatalog);
  const previewsSig = useSignal<ClaimTeamPreview[]>([]);
  const previewsLoadingSig = useSignal(false);
  const previewsCheckedSig = useSignal(false);
  const authSig = useSignal<AuthMeReply | null>(
    hydrateAuthFromCatalog(initialCatalog?.auth) ?? getCachedAuth(),
  );
  const activeRoomSig = useSignal<ActiveRulebookRoomSummary | undefined>(
    readStoredActiveRoom() ??
      (initialCatalog?.activeRooms
        ? reconcileActiveRoomsFromServer(initialCatalog.activeRooms)
        : undefined),
  );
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

  const attemptKey = (m = modeSig.value) =>
    `kelana-catalog-attempt:${JSON.stringify([pack, selectedEdition()?.version ?? version, m])}`;
  const getAttempt = (m = modeSig.value) => {
    const attempt = attemptsRef.current.get(attemptKey(m)) ?? readStored<Attempt>(attemptKey(m));
    return attempt?.buyerAccountId && attempt.buyerAccountId !== authSig.value?.user?.userId ? undefined : attempt;
  };
  const setAttempt = (value?: Attempt, m = modeSig.value) => {
    const key = attemptKey(m);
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
      void loadPreviews(Boolean(data.auth?.authenticated ?? authSig.value?.authenticated));
    } catch {
      if (signal.aborted || sequence !== loadSeqRef.current) return;
      failedSig.value = true;
      freshSig.value = false;
    }
    loadingSig.value = false;
  }

  function applyCatalogError(input: unknown, item: Edition, type: string) {
    const surface = item.priceIdr > 0 ? "checkout" : "catalog";
    const resolved = resolvePlayerError(input, {
      surface,
      action: type,
      target: `${item.packId}@${item.version}`,
    });
    if (resolved.endedPayment) setAttempt();
    if (resolved.placement === "toast") {
      inlineErrorSig.value = null;
      toastRef.current?.show(resolved);
    } else {
      toastRef.current?.clear();
      const area = item.priceIdr > 0 && Boolean(getAttempt()?.order) ? "payment" : "screen";
      inlineErrorSig.value = { message: resolved.message, tone: resolved.tone, area };
    }
  }

  function promptCheckoutSignIn(item: Edition) {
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
          setAttempt();
          await load();
          if (signal.aborted) return;
          const latest = selectedEdition();
          if (latest && latest.packId === item.packId && !isOwned(latest.packId)) {
            void submit("buy", latest);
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

  async function submit(type: string, item: Edition) {
    if (!freshSig.value || busySig.value) return;
    if (
      (type === "buy" || type === "check-payment" || type === "simulate-payment") &&
      !authSig.value?.authenticated
    ) {
      promptCheckoutSignIn(item);
      return;
    }
    let attempt = getAttempt();
    if (!attempt) {
      attempt = { id: crypto.randomUUID(), ...(type !== "play" && { buyerAccountId: authSig.value?.user?.userId }) };
      setAttempt(attempt);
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
          mode: modeSig.value,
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
        promptCheckoutSignIn(item);
        return;
      }
      if (reply.error || !ok) {
        if (reply.error === "pack-already-owned") setAttempt();
        if (reply.error === "payment-reconciliation-required" && attempt.order?.paymentMode === "midtrans-production") {
          setAttempt({ ...attempt, requiresReconciliation: true });
        }
        applyCatalogError({ error: reply.error, status }, item, type);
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
        setAttempt();
        saveActiveRoom({
          roomCode: code,
          format: item.format,
          packId: item.packId,
          version: item.version,
          title: item.title,
          phase: "lobby",
          role: item.format === "claim-the-city" ? modeSig.value : "none",
        });
        options.openRoom(item.format, code);
      } else if (reply.order) {
        setAttempt({ ...attempt, order: reply.order });
      }
    } catch (error) {
      if (!signal.aborted) {
        applyCatalogError(error, item, type);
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
      authSig.value = next;
      if (handlingSignInRef.current) return;
      setAttempt();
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
  let effectiveMode: RulebookPlayMode = modeSig.value;
  if (item?.format === "hide-and-seek" || (item && item.minPlayers > 1)) effectiveMode = "group";
  if (item?.maxPlayers === 1) effectiveMode = "solo";
  if (effectiveMode !== modeSig.value) {
    modeSig.value = effectiveMode;
  }

  // Subscribe to attempt changes
  void attemptVersionSig.value;
  const currentAttempt = getAttempt(effectiveMode);
  const owned = item ? isOwned(item.packId) : false;

  useEffect(() => {
    document.title = pack
      ? item
        ? `${item.title} · Kelana Ria`
        : "Edisi · Kelana Ria"
      : "Pilih permainan · Kelana Ria";
  }, [pack, item?.title]);

  useEffect(() => {
    if (!pendingFocusHeadingRef.current) return;
    if (pack && !item && loadingSig.value) return;
    pendingFocusHeadingRef.current = false;
    const heading = root.querySelector<HTMLElement>("h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }, [pack, item?.packId, loadingSig.value]);

  useEffect(() => {
    if (pack || !catalogSig.value?.editions || !location.hash || scrolledHashRef.current) return;
    const targetId = location.hash.slice(1);
    const anchor = targetId ? document.getElementById(targetId) : null;
    if (anchor) {
      scrolledHashRef.current = true;
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      anchor.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    }
  }, [pack, catalogSig.value?.editions?.length]);

  const motionApiSig = useSignal<CatalogMotionApi | null>(cachedCatalogMotion);
  const animatedRouteKeyRef = useRef<string | null>(null);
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
      ".cat-card, .cat-actions button, .cat-modes button, .cat-resume-banner button",
    );
    return api.attachPress(targets, { scale: 0.97, preset: "snappy" });
  }, [motionApiSig.value, pack, item?.packId, catalogSig.value?.editions?.length, Boolean(activeRoomSig.value)]);

  useEffect(() => {
    const api = motionApiSig.value;
    if (!api || !api.motionAllowed()) return;
    const routeKey = pack && item ? `detail:${item.packId}@${item.version}` : !pack && catalogSig.value?.editions?.length ? "grid" : null;
    if (!routeKey || animatedRouteKeyRef.current === routeKey) return;
    animatedRouteKeyRef.current = routeKey;
    if (routeKey.startsWith("detail:")) {
      const blocks = root.querySelectorAll(
        ".cat-detail > .cat-hero, .cat-detail > .cat-modes, .cat-detail > .cat-box, .cat-detail > .cat-rules, .cat-detail > .cat-actions",
      );
      return api.animateStaggerIn(blocks, { offsetY: 10, delayStep: 0.04, preset: "snappy" });
    }
    const cards = root.querySelectorAll(".cat-card");
    return api.animateStaggerIn(cards, { offsetY: 10, delayStep: 0.04, preset: "tactile" });
  }, [motionApiSig.value, pack, item?.packId, item?.version, catalogSig.value?.editions?.length]);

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
        openAuthModal({ onSignedIn: user => void createInviteRoom(item, user.userId) });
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
          <div class="catalog-top">
            {backLink}
            <AccountChip auth={authSig.value} onOpenAccount={openAccount} onOpenAuth={openSignIn} />
          </div>
          <h1>Pratinjau privat lokal</h1>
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
          <div class="catalog-top">
            {backLink}
            <AccountChip auth={authSig.value} onOpenAccount={openAccount} onOpenAuth={openSignIn} />
          </div>
          <h1>Pratinjau privat lokal</h1>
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
        <div class="catalog-top">
          {backLink}
          <AccountChip auth={authSig.value} onOpenAccount={openAccount} onOpenAuth={openSignIn} />
        </div>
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
            <h1>{editionTitle(selectedPreview as unknown as Edition)}</h1>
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

    if (!item) {
      return (
        <article class="cat-detail">
          {backLink}
          <h1>Edisi permainan</h1>
          {loadingSig.value ? (
            <p role="status">Memuat edisi…</p>
          ) : (
            offlineNode ?? (
              <InlineAlert
                message="Edisi ini tidak tersedia. Pilih edisi lain dari katalog."
                tone="warn"
              />
            )
          )}
        </article>
      );
    }

    const entitlement = entitlementFor(item.packId);
    const inviteLobby = item.format === "claim-the-city" && item.inviteLobby;
    const claimEdition = !inviteLobby && item.format === "claim-the-city" && isRedesignedClaim(item) &&
      item.minTeams && item.maxTeams && item.minTeamSize && item.maxTeamSize && item.durationMs ? {
        packId: item.packId, version: item.version, minTeams: item.minTeams, maxTeams: item.maxTeams,
        minTeamSize: item.minTeamSize, maxTeamSize: item.maxTeamSize, durationMs: item.durationMs,
        ...(item.startPolicy !== "dispersed" && { startName: item.startName }),
      } : undefined;
    const editionKey = `${item.packId}@${item.version}`;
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
      <article class="cat-detail" aria-label="Detail edisi">
        <div class="catalog-top">
          {backLink}
          <AccountChip auth={authSig.value} onOpenAccount={openAccount} onOpenAuth={openSignIn} />
        </div>

        {inviteLobby && <div class="cat-actions" aria-busy={busySig.value}>
          <button type="button" class="primary" data-cat-action="play" disabled={busySig.value || !freshSig.value}
            onClick={() => {
              const user = authSig.value?.user;
              if (user) void createInviteRoom(item, user.userId);
              else openAuthModal({ reason: "Masuk dengan email untuk membuat ruang. Teman bisa bergabung sebagai tamu.",
                onSignedIn: user => void createInviteRoom(item, user.userId) });
            }}>{busySig.value ? "Membuat ruang…" : "Buat Ruang Gratis"}</button>
          <button type="button" class="secondary" onClick={joinRoom}>Gabung Ruang</button>
          {screenAlert}
        </div>}
        <div class={`cat-cover cat-hero ${item.format}`}>
          {isJakartaCover(item) && <img src={jakartaCover} alt="" width={800} height={550} />}
          <div class="cat-hero-copy">
            <div class="cat-hero-badges">
              <span class="cat-hero-tag">
                {formatNames[item.format]} · v{item.version}
              </span>
              {item.priceIdr > 0 && owned && <OwnedBadge extraClass="cat-owned-badge--hero" />}
            </div>
            <h1>{editionTitle(item)}</h1>
            <p>{item.cityLabel}</p>
          </div>
        </div>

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

        <section class="cat-box">
          <h2>Cara bermain</h2>
          <p>{gameOverviews[item.format]}</p>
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

        {offlineNode}
        {!inviteLobby && screenAlert}

        <div class="cat-actions" aria-busy={busySig.value}>
          <button
            type="button"
            class="secondary"
            data-cat-action="practice"
            disabled={busySig.value}
            onClick={() => {
              void options.openPractice(item, effectiveMode).catch((error) => {
                if (signal.aborted) return;
                const resolved = resolvePlayerError(
                  {
                    code: "practice-load-failed",
                    detail: error instanceof Error ? error.message : undefined,
                  },
                  {
                    surface: "catalog",
                    action: "practice",
                    target: item.packId,
                  },
                );
                toastRef.current?.show(resolved);
              });
            }}
          >
            Coba Panduan
          </button>

          {inviteLobby ? null : item.priceIdr === 0 ? (
            <button
              type="button"
              class="primary"
              data-cat-action="play"
              disabled={busySig.value || !freshSig.value}
              onClick={() => {
                if (!claimEdition) {
                  void submit("play", item);
                  return;
                }
                claimSetupSig.value = editionKey;
                if (!authSig.value?.authenticated) openSignIn();
              }}
            >
              {effectiveMode === "solo" ? "Main Solo" : "Main Grup"}
            </button>
          ) : owned ? (
            entitlement?.activeRoomCode ? (
              <button
                type="button"
                class="primary"
                data-cat-action="resume-room"
                data-room-code={entitlement.activeRoomCode}
                data-format={item.format}
                disabled={busySig.value || !freshSig.value}
                onClick={() => options.openRoom(item.format, entitlement.activeRoomCode!)}
              >
                Lanjutkan Ruang ({entitlement.activeRoomCode})
              </button>
            ) : (
              <button
                type="button"
                class="primary"
                data-cat-action="play"
                disabled={busySig.value || !freshSig.value}
                onClick={() => void submit("play", item)}
              >
                {effectiveMode === "solo" ? "Main Solo" : "Main Grup"}
              </button>
            )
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

        {claimEdition && claimSetupSig.value === editionKey && authSig.value?.user && freshSig.value &&
          <ClaimFieldSetup key={`${editionKey}:${authSig.value.user.userId}`} edition={claimEdition} accountId={authSig.value.user.userId} />}

        <CommunityResultsStrip
          item={item}
          sharedRecaps={catalogSig.value?.sharedRecaps}
          onNavigate={options.navigate}
        />
      </article>
    );
  }

  const editions = catalogSig.value?.editions;
  return (
    <>
      <div class="catalog-top">
        <div>
          <h1>Pilih permainan</h1>
          <p class="intro">Jelajahi kota lewat misi dan kartu.</p>
        </div>
        <div class="catalog-links">
          <button
            type="button"
            class="secondary"
            data-cat-action="open-join-modal"
            data-testid="home-join-room-btn"
            onClick={joinRoom}
          >
            Gabung Ruang
          </button>
          <a class="cat-link" href="/?recaps=1">
            Riwayat pertandingan
          </a>
          <AccountChip auth={authSig.value} onOpenAccount={openAccount} onOpenAuth={openSignIn} />
          <button
            type="button"
            id="chooser-studio"
            class="secondary"
            data-cat-action="studio"
            onClick={() => {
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
            }}
          >
            Studio Kreator
          </button>
        </div>
      </div>

      {activeRoomSig.value && (
        <ResumeRoomBanner
          room={activeRoomSig.value}
          onResume={(fmt, code) => options.openRoom(fmt, code)}
          onDismiss={(code) => {
            dismissActiveRoom(code);
            activeRoomSig.value = catalogSig.value?.activeRooms
              ? reconcileActiveRoomsFromServer(catalogSig.value.activeRooms)
              : readStoredActiveRoom();
            if (catalogSig.value) store(cacheKey, catalogSig.value);
          }}
        />
      )}

      <PwaInstallHost signal={signal} />
      {offlineNode}

      {editions ? (
        editions.length ? (
          (Object.keys(formatNames) as RulebookFormat[]).map((format) => {
            const cards = editions.filter((edition) => edition.format === format);
            if (!cards.length) return null;
            return (
              <section key={format} class="catalog-group" aria-labelledby={`catalog-${format}`}>
                <div class="catalog-group-head">
                  <h2 id={`catalog-${format}`}>
                    <span aria-hidden="true" class={`cat-mark ${format}`}>
                      {format === "claim-the-city" ? "◆" : "◎"}
                    </span>
                    {formatNames[format]}
                  </h2>
                  <p class="catalog-group-sub" data-testid={`catalog-subtitle-${format}`}>
                    {formatSubtitles[format]}
                  </p>
                </div>
                <div class="catalog-grid">
                  {cards.map((edition) => (
                    <EditionCard
                      key={`${edition.packId}@${edition.version}`}
                      item={edition}
                      owned={isOwned(edition.packId)}
                      onNavigate={options.navigate}
                    />
                  ))}
                </div>
              </section>
            );
          })
        ) : (
          <p role="status">Belum ada edisi yang bisa dimainkan.</p>
        )
      ) : loadingSig.value ? (
        <p class="catalog-loading" role="status">
          Memuat katalog…
        </p>
      ) : null}

      {previewsSig.value.length > 0 && (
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
            {previewsSig.value.map((preview) => {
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
                    <h3>{editionTitle(preview as unknown as Edition)}</h3>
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
