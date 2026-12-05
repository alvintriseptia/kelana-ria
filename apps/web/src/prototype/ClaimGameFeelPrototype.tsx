import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { animate, press } from "motion";
import "../ui/game-frames.css";
import "./claim-feel.css";
import { GameBottomSheet } from "../ui/GameBottomSheet";
import { RollingClock, RollingNumber } from "../ui/RollingNumber";
import { createGameFxController, GameFxOverlay } from "../game-fx-overlay";
import { animatePop, animateShake, motionEaseOut, motionPresets } from "../game-motion";
import blokMMap from "./blok-m-map.svg";
import parkIcon from "../assets/map-tokens/park.svg";
import landmarkIcon from "../assets/map-tokens/landmark.svg";
import stationIcon from "../assets/map-tokens/station.svg";
import pavilionIcon from "../assets/map-tokens/literasi-pavilion.svg";

export type FeelCurseKind = "fog" | "detour" | "empty-pocket" | "silent-hand" | "open-hand";

export interface ClaimFeelEventBus {
  role: "captain" | "member";
  reducedMotion: boolean;
  xray: boolean;
  tickSignal: number;
  rivalClaimSignal: number;
  resetSignal: number;
  curseCommand?: { seq: number; kind: FeelCurseKind | "safe-passage" | "counter" | "wiretap" };
  queueCommand?: { seq: number; action: "decision" | "promote" | "grace" | "handover" | "captain-lock" };
}

type LandmarkState = "unclaimed" | "claimed" | "protected" | "locked" | "cooldown";
type TeamId = "none" | "biru" | "hijau" | "emas";

interface FeelLandmark {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  y: number;
  icon: string;
  state: LandmarkState;
  owner: TeamId;
  protectedSecs: number;
  cooldownSecs: number;
  detoured?: boolean;
  stakeout?: boolean;
  effortLabel: string;
  rewardSummary: string;
  step1Prompt: string;
  step1Choices: string[];
  step1Answer: string;
  step2Prompt: string;
  step2Answer: string;
  learningNote: string;
}

type CardCategory = "curse" | "defense" | "power" | "espionage";

interface FeelCard {
  instanceId: string;
  cardType:
    | "shield"
    | "counter"
    | "detour"
    | "fog"
    | "second-chance"
    | "sacrifice-master"
    | "double-agent"
    | "stakeout"
    | "extra-draw"
    | "safe-passage";
  name: string;
  category: CardCategory;
  categoryLabel: string;
  glyph: string;
  sacrificeCost: 0 | 1 | 2;
  targetKind: "none" | "own-landmark" | "cooldown-landmark" | "any-unlocked-landmark" | "opponent-team";
  effect: string;
}

interface PendingOffer {
  id: string;
  landmarkName: string;
  expiresSecs: number;
  keepLimit: 1 | 2;
  seen: boolean;
  cards: FeelCard[];
}

interface QueueState {
  landmarkId: string;
  landmarkName: string;
  phase: "decision" | "queued";
  decisionSecs: number;
  order: { id: string; name: string; own?: boolean }[];
  graceSecs: number | null;
}

interface BeamFx {
  id: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
}

interface HexBurstFx {
  id: string;
  xPct: number;
  yPct: number;
  kind?: "hex" | "ring";
}

const CARD_AUG: Record<CardCategory, string> = {
  curse: "tl-2-clip-x br-2-clip-x tr-rect bl-rect border inlay",
  defense: "t-clip-x bl-clip br-clip border inlay",
  power: "tl-clip br-clip l-scoop-y r-scoop-y border inlay",
  espionage: "tr-clip bl-clip t-rect-x border inlay",
};

const LANDMARK_AUG: Record<LandmarkState, string> = {
  unclaimed: "tl-clip br-clip border inlay",
  claimed: "tl-clip br-clip border inlay",
  protected: "t-clip-x b-clip-x border inlay",
  locked: "tl-2-clip-x br-2-clip-x border inlay",
  cooldown: "tl-scoop tr-scoop bl-scoop br-scoop border inlay",
};

const TEAM_META: Record<Exclude<TeamId, "none">, { name: string; color: string; emblem: string }> = {
  biru: { name: "Tim Biru", color: "#1c4888", emblem: "B" },
  hijau: { name: "Tim Hijau", color: "#104a40", emblem: "H" },
  emas: { name: "Tim Emas", color: "#8a6400", emblem: "E" },
};

const STATE_LABEL: Record<LandmarkState, string> = {
  unclaimed: "◇ Belum dikuasai",
  claimed: "⚑ Dikuasai (Terbuka)",
  protected: "⬟ Terlindungi",
  locked: "⬢ Terkunci Permanen",
  cooldown: "⧖ Jeda Ulang 20m",
};

function initialLandmarks(): FeelLandmark[] {
  return [
    {
      id: "taman-literasi",
      name: "Taman Literasi",
      subtitle: "Martha Christina Tiahahu · Blok M",
      x: 56,
      y: 44,
      icon: parkIcon,
      state: "unclaimed",
      owner: "none",
      protectedSecs: 0,
      cooldownSecs: 0,
      effortLabel: "5–6 mnt · Tarik 2, Simpan 1",
      rewardSummary: "2 kartu ditawarkan, simpan 1",
      step1Prompt: "Berapa jumlah lantai paviliun baca utama di sisi utara kolam?",
      step1Choices: ["1 lantai", "2 lantai", "3 lantai"],
      step1Answer: "2 lantai",
      step2Prompt: "Tuliskan angka lantai paviliun baca utama.",
      step2Answer: "2",
      learningNote: "Paviliun baca 2 lantai ini menjadi pusat literasi publik setelah revitalisasi Blok M 2022.",
    },
    {
      id: "mrt-blok-m",
      name: "Stasiun MRT Blok M",
      subtitle: "Pintu Selatan · Jalur Transit",
      x: 52,
      y: 17,
      icon: stationIcon,
      state: "protected",
      owner: "hijau",
      protectedSecs: 38,
      cooldownSecs: 0,
      effortLabel: "7–8 mnt · Tarik 3, Simpan 2",
      rewardSummary: "3 kartu ditawarkan, simpan hingga 2",
      step1Prompt: "Apa warna penanda jalur pedestrian menuju plaza utama?",
      step1Choices: ["Kuning", "Biru", "Merah"],
      step1Answer: "Kuning",
      step2Prompt: "Ketik warna jalur pedestrian utama (huruf kecil/besar bebas).",
      step2Answer: "kuning",
      learningNote: "Jalur kuning menghubungkan gerbang MRT langsung ke kawasan pejalan kaki Blok M.",
    },
    {
      id: "blok-m-square",
      name: "Blok M Square",
      subtitle: "Pintu Melawai · Zona Kuliner",
      x: 82,
      y: 40,
      icon: landmarkIcon,
      state: "claimed",
      owner: "biru",
      protectedSecs: 0,
      cooldownSecs: 0,
      effortLabel: "3–4 mnt · Tarik 1, Simpan 1",
      rewardSummary: "Milik Tim Biru (siap Kunci Permanen / Shield)",
      step1Prompt: "Di lantai mana sentra buku bekas legendaris Blok M Square berada?",
      step1Choices: ["Basement", "Lantai 1", "Lantai 3"],
      step1Answer: "Basement",
      step2Prompt: "Tulis nama lantai sentra buku bekas tersebut.",
      step2Answer: "basement",
      learningNote: "Sentra buku bekas basement Blok M Square mewarisi pedagang buku legendaris Kwitang.",
    },
    {
      id: "m-bloc",
      name: "M Bloc Space",
      subtitle: "Jl. Panglima Polim No. 37",
      x: 21,
      y: 41,
      icon: pavilionIcon,
      state: "cooldown",
      owner: "none",
      protectedSecs: 0,
      cooldownSecs: 1120,
      effortLabel: "5–6 mnt · Tarik 2, Simpan 1",
      rewardSummary: "Sedang jeda ulang — bisa dibuka dengan Second Chance",
      step1Prompt: "Gedung utama M Bloc Space dulunya rumah dinas instansi apa?",
      step1Choices: ["Peruri", "Pos Indonesia", "PNRI"],
      step1Answer: "Peruri",
      step2Prompt: "Ketik nama instansi pemilik asli bangunan ini.",
      step2Answer: "peruri",
      learningNote: "Kompleks ini dulunya perumahan dinas dan gudang Peruri dari era 1950-an.",
    },
    {
      id: "pasaraya-grande",
      name: "Pasaraya Grande",
      subtitle: "Koridor Iskandarsyah · Blok M",
      x: 78,
      y: 74,
      icon: landmarkIcon,
      state: "locked",
      owner: "emas",
      protectedSecs: 0,
      cooldownSecs: 0,
      effortLabel: "Terkunci permanen oleh Tim Emas",
      rewardSummary: "Tidak ada kartu yang menembus Kunci Permanen",
      step1Prompt: "",
      step1Choices: [],
      step1Answer: "",
      step2Prompt: "",
      step2Answer: "",
      learningNote: "Terkunci permanen hingga akhir ronde.",
    },
  ];
}

function initialHand(): FeelCard[] {
  return [
    {
      instanceId: "detour-1",
      cardType: "detour",
      name: "Detour",
      category: "curse",
      categoryLabel: "CURSE · MAJOR",
      glyph: "ϟ",
      sacrificeCost: 2,
      targetKind: "any-unlocked-landmark",
      effect: "Blokir 1 landmark lawan hingga 5m. Butuh 2 korban atau 1 Sacrifice Master.",
    },
    {
      instanceId: "master-1",
      cardType: "sacrifice-master",
      name: "Sacrifice Master",
      category: "power",
      categoryLabel: "POWER-UP",
      glyph: "✦",
      sacrificeCost: 0,
      targetKind: "none",
      effect: "Lunasi seluruh biaya korban Minor/Major Curse (hingga 2 slot sekaligus).",
    },
    {
      instanceId: "shield-1",
      cardType: "shield",
      name: "Shield",
      category: "defense",
      categoryLabel: "DEFENSE",
      glyph: "⬟",
      sacrificeCost: 0,
      targetKind: "own-landmark",
      effect: "Tambah +2 menit perlindungan aktif di landmark milik tim di lokasi.",
    },
    {
      instanceId: "double-agent-1",
      cardType: "double-agent",
      name: "Double Agent",
      category: "espionage",
      categoryLabel: "ESPIONAGE",
      glyph: "◉",
      sacrificeCost: 0,
      targetKind: "opponent-team",
      effect: "Pindai instan YA/TIDAK apakah lawan memegang jenis kartu tertentu.",
    },
    {
      instanceId: "second-chance-1",
      cardType: "second-chance",
      name: "Second Chance",
      category: "power",
      categoryLabel: "POWER-UP",
      glyph: "✦",
      sacrificeCost: 0,
      targetKind: "cooldown-landmark",
      effect: "Hapus jeda percobaan ulang 20 menit pada 1 landmark yang memenuhi syarat.",
    },
  ];
}

function initialOffers(): PendingOffer[] {
  return [
    {
      id: "offer-initial",
      landmarkName: "Blok M Square",
      expiresSecs: 56,
      keepLimit: 2,
      seen: false,
      cards: [
        {
          instanceId: "offer-counter",
          cardType: "counter",
          name: "Counter",
          category: "defense",
          categoryLabel: "DEFENSE",
          glyph: "⬟",
          sacrificeCost: 0,
          targetKind: "none",
          effect: "Akhiri Curse yang sedang memengaruhi tim seketika.",
        },
        {
          instanceId: "offer-stakeout",
          cardType: "stakeout",
          name: "Stakeout",
          category: "espionage",
          categoryLabel: "ESPIONAGE",
          glyph: "◉",
          sacrificeCost: 0,
          targetKind: "any-unlocked-landmark",
          effect: "Pantau 1 landmark selama 15m untuk kabar aktivitas lawan pertama.",
        },
        {
          instanceId: "offer-extra",
          cardType: "extra-draw",
          name: "Extra Draw",
          category: "power",
          categoryLabel: "POWER-UP",
          glyph: "✦",
          sacrificeCost: 0,
          targetKind: "none",
          effect: "Tambah +1 kartu pada hadiah penemuan berikutnya (maks 4).",
        },
      ],
    },
  ];
}

/* ==================== Mechanical Push-Switch Component ==================== */

function MechanicalSwitch({
  children,
  tone = "forest",
  disabled,
  pending,
  reducedMotion,
  type = "button",
  onClick,
  ariaLabel,
}: {
  children: ComponentChildren;
  tone?: "forest" | "gold" | "navy" | "terra";
  disabled?: boolean;
  pending?: boolean;
  reducedMotion: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
  ariaLabel?: string;
}) {
  const wrapRef = useRef<HTMLButtonElement>(null);
  const faceRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const face = faceRef.current;
    if (!wrap || !face || disabled || pending || reducedMotion) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    return press(wrap, () => {
      const down = animate(
        face,
        { y: 3, "--aug-border-b": "2px" } as Record<string, unknown>,
        { duration: 0.075, ease: "easeOut" },
      );
      return () => {
        down.stop();
        animate(
          face,
          { y: 0, "--aug-border-b": "5px" } as Record<string, unknown>,
          motionPresets.snappy,
        );
      };
    });
  }, [disabled, pending, reducedMotion]);

  return (
    <button
      ref={wrapRef}
      type={type}
      class="cf-switch-wrap"
      disabled={disabled || pending}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      <span
        ref={faceRef}
        class={`cf-switch cf-switch--${tone}`}
        data-augmented-ui="tl-clip br-clip border inlay"
        data-pending={pending || undefined}
        data-lib="augmented-ui"
      >
        {children}
      </span>
    </button>
  );
}

/* ==================== Single Tap-and-Press Permanent Lock Control ==================== */

function PermanentLockControl({
  landmarkName,
  reducedMotion,
  busy,
  onCommit,
}: {
  landmarkName: string;
  reducedMotion: boolean;
  busy: boolean;
  onCommit: () => void;
}) {
  const hexRef = useRef<HTMLSpanElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming || reducedMotion) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (hexRef.current) {
      animate(hexRef.current, { scale: [0.92, 1.08, 1] }, motionPresets.tactile);
    }
    if (confirmRef.current) {
      animate(confirmRef.current, { opacity: [0, 1], y: [6, 0] }, motionPresets.snappy);
    }
  }, [confirming, reducedMotion]);

  return (
    <section
      class="cf-lock-bay"
      data-augmented-ui="tl-2-clip-x br-2-clip-x border inlay"
      data-armed={confirming || undefined}
      aria-label="Token Kunci Permanen"
    >
      <div class="cf-lock-bay-top">
        <span ref={hexRef} class="cf-lock-hex-big" data-augmented-ui="all-hex border inlay" aria-hidden="true">
          ⬢
        </span>
        <div style={{ minWidth: 0 }}>
          <strong style={{ display: "block", fontSize: "0.86rem", color: "#efc16c" }}>
            {confirming ? `Kunci Permanen ${landmarkName}?` : "1 Token Kunci Permanen · Tersedia"}
          </strong>
          <small style={{ display: "block", fontSize: "0.72rem", opacity: 0.9 }}>
            {confirming
              ? "Token (1/1) akan habis, antrean lawan dibatalkan, dan tidak dapat diurungkan."
              : `Lindungi ${landmarkName} hingga akhir ronde. Membatalkan antrean & tidak dapat dibatalkan.`}
          </small>
        </div>
      </div>

      {!confirming ? (
        <MechanicalSwitch
          tone="gold"
          pending={busy}
          reducedMotion={reducedMotion}
          onClick={() => setConfirming(true)}
        >
          <span>{busy ? "Mengunci landmark…" : "Kunci Permanen Landmark"}</span>
          <span aria-hidden="true">⬢</span>
        </MechanicalSwitch>
      ) : (
        <div ref={confirmRef} style={{ display: "grid", gridTemplateColumns: "1.45fr 0.75fr", gap: "7px" }}>
          <MechanicalSwitch
            tone="gold"
            pending={busy}
            reducedMotion={reducedMotion}
            onClick={() => {
              setConfirming(false);
              onCommit();
            }}
          >
            <span>{busy ? "Mengunci…" : "Ya, Kunci Permanen"}</span>
            <span aria-hidden="true">⬢</span>
          </MechanicalSwitch>
          <button
            type="button"
            class="cf-quiet-btn"
            disabled={busy}
            style={{ background: "transparent", color: "#f5f2e9", borderColor: "rgba(239,193,108,0.55)" }}
            onClick={() => setConfirming(false)}
          >
            Batal
          </button>
        </div>
      )}
    </section>
  );
}

/* ==================== Main Claim Game-Feel Prototype ==================== */

export function ClaimGameFeelPrototype({ bus }: { bus: ClaimFeelEventBus }) {
  const reduced = bus.reducedMotion || (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const animated = !reduced;
  const isCaptain = bus.role === "captain";

  const fxController = useMemo(() => createGameFxController(), []);
  useEffect(() => () => fxController.destroy(), [fxController]);
  const fxSeqRef = useRef(1);

  const [tab, setTab] = useState<"peta" | "kartu" | "skor">("peta");
  const [roundSecs, setRoundSecs] = useState(5420); // 01:30:20
  const [landmarks, setLandmarks] = useState<FeelLandmark[]>(initialLandmarks);
  const [selectedLandmarkId, setSelectedLandmarkId] = useState<string | null>(null);
  const [lockTokenAvailable, setLockTokenAvailable] = useState(true);
  const [lockBusy, setLockBusy] = useState(false);

  // Challenge sheet state
  const [challengePhase, setChallengePhase] = useState<"brief" | "checking" | "step1" | "step2" | "submitting" | "verdict">("brief");
  const [step1Pick, setStep1Pick] = useState("");
  const [step2Text, setStep2Text] = useState("");
  const [verdict, setVerdict] = useState<{ confirmed: boolean; title: string; detail: string; note?: string } | null>(null);

  // Queue state (Slice B)
  const [queue, setQueue] = useState<QueueState | null>(null);

  // Cards, offers, sacrifice slotting & conditions (Slice C)
  const [hand, setHand] = useState<FeelCard[]>(initialHand);
  const [offers, setOffers] = useState<PendingOffer[]>(initialOffers);
  const [activeOfferId, setActiveOfferId] = useState<string>("offer-initial");
  const [offerKeepIds, setOfferKeepIds] = useState<string[]>([]);
  const [offerReplaceIds, setOfferReplaceIds] = useState<string[]>([]);
  const [inspectedCardId, setInspectedCardId] = useState<string | null>(null);
  const [sacrificeIds, setSacrificeIds] = useState<string[]>([]);
  const [cardTargetId, setCardTargetId] = useState<string>("");
  const [cardCasting, setCardCasting] = useState(false);

  const [activeCurses, setActiveCurses] = useState<FeelCurseKind[]>([]);
  const [safePassageSecs, setSafePassageSecs] = useState(0);
  const [interceptStrip, setInterceptStrip] = useState<{ kind: string; text: string } | null>(null);
  const [doubleAgentResult, setDoubleAgentResult] = useState<{
    teamName: string;
    cardQuery: string;
    found: boolean;
    scanning: boolean;
  } | null>(null);
  const [statusAnnouncement, setStatusAnnouncement] = useState("");

  // Standings extra & post-game hero
  const [rivalExtra, setRivalExtra] = useState(0);
  const [showPostGame, setShowPostGame] = useState(false);

  // Custom FX refs & overlays
  const [beams, setBeams] = useState<BeamFx[]>([]);
  const [hexBursts, setHexBursts] = useState<HexBurstFx[]>([]);
  const cleanseWaveRef = useRef<HTMLDivElement>(null);
  const kartuTabRef = useRef<HTMLButtonElement>(null);
  const reticleRef = useRef<HTMLDivElement>(null);
  const victoryHeroRef = useRef<HTMLDivElement>(null);
  const victorySweepRef = useRef<HTMLSpanElement>(null);
  const dossierScanRef = useRef<HTMLSpanElement>(null);
  const stateCardRef = useRef<HTMLDivElement>(null);
  const handGridRef = useRef<HTMLDivElement>(null);
  const offerCardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const pinBadgeRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const ladderRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevLadderRects = useRef<Map<string, DOMRect>>(new Map());
  const standingRowRefs = useRef<Map<string, HTMLLIElement>>(new Map());
  const prevStandingTops = useRef<Map<string, number>>(new Map());

  const fogActive = activeCurses.includes("fog");
  const emptyPocketActive = activeCurses.includes("empty-pocket");
  const silentHandActive = activeCurses.includes("silent-hand");
  const openHandActive = activeCurses.includes("open-hand");

  const nextFxKey = (prefix: string) => `${prefix}:${++fxSeqRef.current}`;

  function launchBeamToLandmark(lm: FeelLandmark, color: string) {
    if (!animated) return;
    const id = nextFxKey("beam");
    setBeams((prev) => [...prev, { id, fromX: 50, fromY: 88, toX: lm.x, toY: lm.y, color }]);
    window.setTimeout(() => {
      setBeams((prev) => prev.filter((item) => item.id !== id));
    }, 440);
  }

  function launchHexBurst(lm: FeelLandmark, kind: "hex" | "ring" = "hex") {
    if (!animated) return;
    const id = nextFxKey(kind);
    setHexBursts((prev) => [...prev, { id, xPct: lm.x, yPct: lm.y, kind }]);
    window.setTimeout(() => {
      setHexBursts((prev) => prev.filter((item) => item.id !== id));
    }, 680);
  }

  function showSingleBanner(options: {
    keyPrefix: string;
    title: string;
    subtitle?: string;
    badge?: string;
    tone?: "claim" | "lock" | "steal" | "zone" | "time" | "role" | "danger";
    durationMs?: number;
  }) {
    fxController.clear();
    fxController.emitBanner(nextFxKey(options.keyPrefix), {
      title: options.title,
      subtitle: options.subtitle,
      badge: options.badge,
      tone: options.tone ?? "claim",
      durationMs: options.durationMs ?? 2800,
    });
  }

  function playCleanseWave() {
    const wave = cleanseWaveRef.current;
    if (!wave || !animated) return;
    animate(
      wave,
      { opacity: [0, 0.95, 0], x: ["-100%", "10%", "110%"] },
      { duration: 0.42, ease: motionEaseOut },
    );
  }

  function popStateCardBorder() {
    const el = stateCardRef.current;
    if (!el || !animated) return;
    animate(
      el,
      { "--aug-border-all": ["2px", "5px", "3px"] } as Record<string, unknown>,
      { duration: 0.42, ease: motionEaseOut },
    );
  }

  // Standings computed & sorted
  const ownOwned = landmarks.filter((l) => l.owner === "biru").length;
  const hijauOwned = landmarks.filter((l) => l.owner === "hijau").length + rivalExtra;
  const emasOwned = landmarks.filter((l) => l.owner === "emas").length;

  const teams = useMemo(
    () =>
      [
        { id: "biru", ...TEAM_META.biru, owned: ownOwned, discoveries: ownOwned + 1 },
        { id: "hijau", ...TEAM_META.hijau, owned: hijauOwned, discoveries: hijauOwned + 2 },
        { id: "emas", ...TEAM_META.emas, owned: emasOwned, discoveries: emasOwned + 1 },
      ].sort((a, b) => b.owned - a.owned || b.discoveries - a.discoveries),
    [ownOwned, hijauOwned, emasOwned],
  );
  const ownRank = teams.findIndex((t) => t.id === "biru") + 1;
  const standingsOrderKey = teams.map((t) => t.id).join(",");

  // FLIP animate Standings rows when ranks overtake!
  useLayoutEffect(() => {
    if (tab !== "skor") {
      prevStandingTops.current.clear();
      return;
    }
    const nextTops = new Map<string, number>();
    for (const team of teams) {
      const el = standingRowRefs.current.get(team.id);
      if (!el) continue;
      const top = el.getBoundingClientRect().top;
      nextTops.set(team.id, top);
      const prevTop = prevStandingTops.current.get(team.id);
      if (animated && prevTop !== undefined && Math.abs(prevTop - top) > 2) {
        animate(el, { y: [prevTop - top, 0] }, motionPresets.tactile);
      }
    }
    prevStandingTops.current = nextTops;
  }, [standingsOrderKey, tab, animated]);

  // FLIP animate Queue Ladder tiles when positions advance!
  const queueOrderKey = queue?.order.map((o) => o.id).join(",") ?? "";
  useLayoutEffect(() => {
    if (!queue || queue.phase !== "queued") {
      prevLadderRects.current.clear();
      return;
    }
    const nextRects = new Map<string, DOMRect>();
    for (const entry of queue.order) {
      const el = ladderRefs.current.get(entry.id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      nextRects.set(entry.id, rect);
      const prev = prevLadderRects.current.get(entry.id);
      if (animated && prev && (Math.abs(prev.left - rect.left) > 2 || Math.abs(prev.top - rect.top) > 2)) {
        animate(
          el,
          { x: [prev.left - rect.left, 0], y: [prev.top - rect.top, 0], scale: entry.own ? [0.94, 1.05, 1] : [0.98, 1] },
          motionPresets.tactile,
        );
      }
    }
    prevLadderRects.current = nextRects;
  }, [queueOrderKey, queue?.phase, animated]);

  // Fog flip animation on opponent pin badges
  useEffect(() => {
    if (!animated) return;
    let idx = 0;
    for (const [id, badge] of pinBadgeRefs.current.entries()) {
      const lm = landmarks.find((l) => l.id === id);
      if (!lm || lm.owner === "none" || lm.owner === "biru") continue;
      animate(
        badge,
        { transformPerspective: 320, rotateY: [90, 0] },
        { duration: 0.28, delay: idx * 0.05, ease: motionEaseOut },
      );
      idx++;
    }
  }, [fogActive, animated]);

  // Staggered Deal + 2.5D Flip when opening Kartu with an unseen offer
  const currentOffer = offers.find((o) => o.id === activeOfferId) ?? offers[0] ?? null;
  useEffect(() => {
    if (tab !== "kartu" || !currentOffer || currentOffer.seen) return;
    setOffers((prev) => prev.map((o) => (o.id === currentOffer.id ? { ...o, seen: true } : o)));
    if (!animated) return;
    currentOffer.cards.forEach((card, index) => {
      const el = offerCardRefs.current.get(card.instanceId);
      if (!el) return;
      animate(
        el,
        {
          transformPerspective: 520,
          opacity: [0, 1],
          y: [-16, 0],
          rotateY: [-82, 0],
          scale: [0.9, 1],
        },
        { ...motionPresets.tactile, delay: index * 0.065 },
      );
    });
  }, [tab, currentOffer?.id, currentOffer?.seen, animated]);

  // Live 1s countdown loop (match clock, protection, cooldown, offer expiry, queue decision & grace)
  useEffect(() => {
    const id = window.setInterval(() => {
      setRoundSecs((s) => (s > 0 ? s - 1 : 0));
      setSafePassageSecs((s) => (s > 0 ? s - 1 : 0));
      setLandmarks((prev) =>
        prev.map((lm) => {
          if (lm.state === "protected" && lm.protectedSecs > 0) {
            const next = lm.protectedSecs - 1;
            return next === 0 ? { ...lm, protectedSecs: 0, state: "claimed" } : { ...lm, protectedSecs: next };
          }
          if (lm.state === "cooldown" && lm.cooldownSecs > 0) {
            const next = lm.cooldownSecs - 1;
            return next === 0 ? { ...lm, cooldownSecs: 0, state: "unclaimed" } : { ...lm, cooldownSecs: next };
          }
          return lm;
        }),
      );
      setOffers((prev) =>
        prev
          .map((o) => ({ ...o, expiresSecs: Math.max(0, o.expiresSecs - 1) }))
          .filter((o) => o.expiresSecs > 0),
      );
      setQueue((prev) => {
        if (!prev) return null;
        if (prev.phase === "decision") {
          const nextSecs = Math.max(0, prev.decisionSecs - 1);
          if (nextSecs === 0) {
            setStatusAnnouncement("Waktu keputusan antrean habis. Penemuan dan hak hadiah tetap tercatat.");
            return null;
          }
          return { ...prev, decisionSecs: nextSecs };
        }
        if (prev.graceSecs !== null) {
          const nextGrace = Math.max(0, prev.graceSecs - 1);
          return { ...prev, graceSecs: nextGrace };
        }
        return prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Reset from Lab sidebar
  useEffect(() => {
    if (bus.resetSignal === 0) return;
    fxController.clear();
    setTab("peta");
    setRoundSecs(5420);
    setLandmarks(initialLandmarks());
    setSelectedLandmarkId(null);
    setLockTokenAvailable(true);
    setLockBusy(false);
    setChallengePhase("brief");
    setStep1Pick("");
    setStep2Text("");
    setVerdict(null);
    setQueue(null);
    setHand(initialHand());
    setOffers(initialOffers());
    setActiveOfferId("offer-initial");
    setOfferKeepIds([]);
    setOfferReplaceIds([]);
    setInspectedCardId(null);
    setSacrificeIds([]);
    setCardTargetId("");
    setCardCasting(false);
    setActiveCurses([]);
    setSafePassageSecs(0);
    setInterceptStrip(null);
    setDoubleAgentResult(null);
    setRivalExtra(0);
    setShowPostGame(false);
    setStatusAnnouncement("State simulasi direset ke awal.");
  }, [bus.resetSignal]);

  // Sidebar Tick -1m
  useEffect(() => {
    if (bus.tickSignal === 0) return;
    setRoundSecs((s) => Math.max(0, s - 60));
  }, [bus.tickSignal]);

  // Sidebar Rival Claim +1
  useEffect(() => {
    if (bus.rivalClaimSignal === 0) return;
    setRivalExtra((n) => n + 1);
    showSingleBanner({
      keyPrefix: "rival",
      title: "Tim Hijau merebut landmark!",
      subtitle: "Cek papan Skor untuk melihat perubahan peringkat",
      tone: "steal",
    });
    setStatusAnnouncement("Tim Hijau merebut satu landmark.");
  }, [bus.rivalClaimSignal]);

  // Sidebar Curse / Condition Commands
  useEffect(() => {
    if (!bus.curseCommand) return;
    const { kind } = bus.curseCommand;
    if (kind === "counter") {
      playCleanseWave();
      setActiveCurses([]);
      setLandmarks((prev) => prev.map((l) => (l.detoured ? { ...l, detoured: false } : l)));
      showSingleBanner({
        keyPrefix: "counter",
        title: "Curse Dibersihkan!",
        subtitle: "Counter mengembalikan kondisi HUD normal",
        badge: "⬟",
        tone: "claim",
      });
      setStatusAnnouncement("Curse aktif telah diakhiri oleh Counter.");
      return;
    }
    if (kind === "safe-passage") {
      setSafePassageSecs(300);
      showSingleBanner({
        keyPrefix: "safe",
        title: "Safe Passage Aktif (5:00)",
        subtitle: "Tim kebal dari Curse baru",
        badge: "⬟",
        tone: "claim",
      });
      setStatusAnnouncement("Safe Passage aktif selama 5 menit.");
      return;
    }
    if (kind === "wiretap") {
      fxController.clear();
      setInterceptStrip({
        kind: "WIRETAP · INTEL TAKTIS",
        text: "Tim Hijau mengaktifkan Shield pada landmark mereka (target lokasi dirahasiakan · D16).",
      });
      setStatusAnnouncement("Wiretap mendeteksi Tim Hijau memakai kartu Shield.");
      return;
    }
    if (safePassageSecs > 0) {
      showSingleBanner({
        keyPrefix: "blocked-curse",
        title: "Curse Ditangkis Safe Passage!",
        subtitle: "Perlindungan anti-Curse masih aktif",
        badge: "⬟",
        tone: "claim",
      });
      return;
    }
    setActiveCurses((prev) => (prev.includes(kind) ? prev : [...prev, kind]));
    if (kind === "detour") {
      setLandmarks((prev) => prev.map((l) => (l.id === "taman-literasi" ? { ...l, detoured: true } : l)));
    }
    const labels: Record<FeelCurseKind, { title: string; sub: string }> = {
      fog: { title: "Curse: Fog (8:00)", sub: "Identitas pemilik lawan disamarkan menjadi ?" },
      detour: { title: "Curse: Detour (5:00)", sub: "Taman Literasi dibarikade hingga sukses di titik lain" },
      "empty-pocket": { title: "Curse: Empty Pocket (10:00)", sub: "Hadiah penemuan berikutnya dibatasi simpan 1" },
      "silent-hand": { title: "Curse: Silent Hand (5:00)", sub: "Aktivasi Curse baru dikunci di Kartu" },
      "open-hand": { title: "Curse: Open Hand (4:00)", sub: "Tangan tim terlihat lawan · tanda TEREKSPOS aktif" },
    };
    setInterceptStrip(null);
    showSingleBanner({
      keyPrefix: `curse-${kind}`,
      title: labels[kind].title,
      subtitle: labels[kind].sub,
      badge: "ϟ",
      tone: "danger",
    });
    setStatusAnnouncement(`${labels[kind].title}: ${labels[kind].sub}`);
  }, [bus.curseCommand?.seq]);

  // Sidebar Queue / Co-op Captain Commands
  useEffect(() => {
    if (!bus.queueCommand) return;
    const { action } = bus.queueCommand;
    if (action === "decision") {
      setTab("peta");
      setSelectedLandmarkId(null);
      setQueue({
        landmarkId: "mrt-blok-m",
        landmarkName: "Stasiun MRT Blok M",
        phase: "decision",
        decisionSecs: 30,
        order: [
          { id: "emas", name: "Tim Emas" },
          { id: "biru", name: "Tim Biru", own: true },
          { id: "merah", name: "Tim Merah" },
        ],
        graceSecs: null,
      });
      setStatusAnnouncement("Penemuan tercatat di Stasiun MRT Blok M. 30 detik untuk memilih ikut antrean.");
    } else if (action === "promote") {
      setQueue((prev) => {
        if (!prev) {
          return {
            landmarkId: "mrt-blok-m",
            landmarkName: "Stasiun MRT Blok M",
            phase: "queued",
            decisionSecs: 0,
            order: [
              { id: "biru", name: "Tim Biru", own: true },
              { id: "emas", name: "Tim Emas" },
              { id: "merah", name: "Tim Merah" },
            ],
            graceSecs: null,
          };
        }
        return {
          ...prev,
          phase: "queued",
          order: [
            { id: "biru", name: "Tim Biru", own: true },
            ...prev.order.filter((o) => !o.own),
          ],
        };
      });
      setStatusAnnouncement("Tim Biru naik ke Posisi Antrean #1 (Berikutnya!).");
    } else if (action === "grace") {
      setQueue((prev) => {
        const base: QueueState = prev ?? {
          landmarkId: "mrt-blok-m",
          landmarkName: "Stasiun MRT Blok M",
          phase: "queued",
          decisionSecs: 0,
          order: [
            { id: "biru", name: "Tim Biru", own: true },
            { id: "emas", name: "Tim Emas" },
            { id: "merah", name: "Tim Merah" },
          ],
          graceSecs: 60,
        };
        return { ...base, phase: "queued", graceSecs: 60 };
      });
      setStatusAnnouncement("GPS antrean perlu verifikasi ulang. Menahan posisi #1 selama 60 detik.");
    } else if (action === "handover") {
      triggerAutoHandover("mrt-blok-m");
    } else if (action === "captain-lock") {
      commitPermanentLock("blok-m-square");
    }
  }, [bus.queueCommand?.seq]);

  const selectedLandmark = landmarks.find((l) => l.id === selectedLandmarkId) ?? null;

  function openLandmark(lm: FeelLandmark) {
    fxController.clear();
    setSelectedLandmarkId(lm.id);
    setChallengePhase("brief");
    setStep1Pick("");
    setStep2Text("");
    setVerdict(null);
  }

  function startGpsCheckIn() {
    if (!selectedLandmark || !isCaptain) return;
    setChallengePhase("checking");
    if (animated && reticleRef.current) {
      animate(
        reticleRef.current,
        { scale: [1.05, 0.96, 1], opacity: [0.65, 1] },
        { duration: 0.42, ease: motionEaseOut },
      );
    }
    window.setTimeout(() => {
      setChallengePhase("step1");
    }, animated ? 440 : 60);
  }

  function submitChallenge() {
    if (!selectedLandmark || !isCaptain) return;
    setChallengePhase("submitting");
    const target = selectedLandmark;
    window.setTimeout(() => {
      const ok =
        step1Pick === target.step1Answer &&
        step2Text.trim().toLowerCase() === target.step2Answer.toLowerCase();
      if (!ok) {
        setVerdict({
          confirmed: false,
          title: "Jawaban belum tepat",
          detail: "Jeda percobaan ulang 20 menit aktif di landmark ini. Gunakan Second Chance di Kartu bila perlu.",
        });
        setLandmarks((prev) =>
          prev.map((l) => (l.id === target.id ? { ...l, state: "cooldown", cooldownSecs: 1200 } : l)),
        );
        setChallengePhase("verdict");
        window.requestAnimationFrame(() => {
          if (animated) animateShake(victoryHeroRef.current);
        });
        setStatusAnnouncement(`Jawaban di ${target.name} belum tepat. Jeda 20 menit dimulai.`);
        return;
      }

      // Add a new private reward offer (multiple independent offers supported!)
      const newOfferId = `offer-${Date.now()}`;
      const keepLimit: 1 | 2 = emptyPocketActive ? 1 : 2;
      setOffers((prev) => [
        ...prev,
        {
          id: newOfferId,
          landmarkName: target.name,
          expiresSecs: 60,
          keepLimit,
          seen: false,
          cards: [
            {
              instanceId: `${newOfferId}-c1`,
              cardType: "counter",
              name: "Counter",
              category: "defense",
              categoryLabel: "DEFENSE",
              glyph: "⬟",
              sacrificeCost: 0,
              targetKind: "none",
              effect: "Akhiri Curse aktif yang memengaruhi tim seketika.",
            },
            {
              instanceId: `${newOfferId}-c2`,
              cardType: "fog",
              name: "Fog",
              category: "curse",
              categoryLabel: "CURSE · MINOR",
              glyph: "ϟ",
              sacrificeCost: 1,
              targetKind: "opponent-team",
              effect: "Sembunyikan identitas pemilik peta lawan 8m (butuh 1 korban).",
            },
          ],
        },
      ]);
      setActiveOfferId(newOfferId);
      if (emptyPocketActive) {
        setActiveCurses((prev) => prev.filter((c) => c !== "empty-pocket"));
      }
      if (animated) animatePop(kartuTabRef.current, { fromScale: 0.86, preset: "bouncy" });

      if (target.state === "protected") {
        // Priority rule UX02/UX03: Protected success hands off immediately to 30s Decision Gate!
        setSelectedLandmarkId(null);
        setChallengePhase("brief");
        setQueue({
          landmarkId: target.id,
          landmarkName: target.name,
          phase: "decision",
          decisionSecs: 30,
          order: [
            { id: "emas", name: "Tim Emas" },
            { id: "biru", name: "Tim Biru", own: true },
            { id: "merah", name: "Tim Merah" },
          ],
          graceSecs: null,
        });
        launchHexBurst(target, "ring");
        setStatusAnnouncement(`Penemuan di ${target.name} tercatat! 30 detik untuk memilih ikut antrean.`);
        return;
      }

      // Immediate claim + clear Detour if active elsewhere!
      setLandmarks((prev) =>
        prev.map((l) => {
          if (l.id === target.id) {
            return { ...l, owner: "biru", state: "protected", protectedSecs: 300, detoured: false };
          }
          return l.detoured ? { ...l, detoured: false } : l;
        }),
      );
      setActiveCurses((prev) => prev.filter((c) => c !== "detour"));
      setVerdict({
        confirmed: true,
        title: "Penemuan & Klaim Terkonfirmasi!",
        detail: `${target.name} kini dikuasai Tim Biru dengan 5:00 perlindungan aktif. Hadiah siap dibuka di Kartu.`,
        note: target.learningNote,
      });
      setChallengePhase("verdict");
      launchHexBurst(target, "ring");
      window.requestAnimationFrame(() => {
        if (!animated) return;
        if (victoryHeroRef.current) {
          animate(victoryHeroRef.current, { opacity: [0, 1], scale: [0.92, 1], y: [12, 0] }, motionPresets.dramatic);
        }
        if (victorySweepRef.current) {
          animate(victorySweepRef.current, { opacity: [0, 0.9, 0], x: ["-90%", "120%"] }, { duration: 0.55, delay: 0.14, ease: motionEaseOut });
        }
      });
      setStatusAnnouncement(`${target.name} berhasil diklaim Tim Biru.`);
    }, animated ? 500 : 60);
  }

  function triggerAutoHandover(landmarkId: string) {
    const target = landmarks.find((l) => l.id === landmarkId) ?? landmarks[1];
    setQueue(null);
    setInterceptStrip(null);
    setLandmarks((prev) =>
      prev.map((l) => (l.id === target.id ? { ...l, owner: "biru", state: "protected", protectedSecs: 300 } : l)),
    );
    launchHexBurst(target, "ring");
    showSingleBanner({
      keyPrefix: "handover-banner",
      title: `Klaim Berpindah · ${target.name}`,
      subtitle: "Tim Biru menguasai landmark (+1 · 5:00 perlindungan)",
      badge: "⬟",
      tone: "claim",
      durationMs: 3000,
    });
    setStatusAnnouncement(`Kepemilikan ${target.name} otomatis berpindah ke Tim Biru.`);
  }

  function commitPermanentLock(landmarkId: string) {
    if (!lockTokenAvailable || lockBusy) return;
    const target = landmarks.find((l) => l.id === landmarkId);
    if (!target || target.owner !== "biru" || target.state === "locked") return;
    setLockBusy(true);
    window.setTimeout(() => {
      setLockBusy(false);
      setLockTokenAvailable(false);
      setInterceptStrip(null);
      setLandmarks((prev) =>
        prev.map((l) => (l.id === target.id ? { ...l, state: "locked", protectedSecs: 0 } : l)),
      );
      launchHexBurst(target, "hex");
      popStateCardBorder();
      showSingleBanner({
        keyPrefix: "lock-banner",
        title: `${target.name} Terkunci Permanen`,
        subtitle: "Milik Tim Biru hingga akhir ronde · Token habis (0/1)",
        badge: "⬢",
        tone: "lock",
        durationMs: 3000,
      });
      setStatusAnnouncement(`${target.name} telah dikunci permanen oleh Tim Biru.`);
    }, animated ? 340 : 50);
  }

  /* ==================== Reward Offer & Card Casting ==================== */

  function toggleOfferKeep(instanceId: string) {
    if (!currentOffer) return;
    const effectiveKeepLimit = emptyPocketActive ? 1 : currentOffer.keepLimit;
    setOfferKeepIds((prev) => {
      const next = prev.includes(instanceId)
        ? prev.filter((id) => id !== instanceId)
        : prev.length < effectiveKeepLimit
          ? [...prev, instanceId]
          : prev;
      const neededReplace = Math.max(0, hand.length + next.length - 5);
      setOfferReplaceIds((old) => old.slice(0, neededReplace));
      return next;
    });
  }

  function confirmRewardOffer() {
    if (!currentOffer || offerKeepIds.length === 0) return;
    const keptCards = currentOffer.cards.filter((c) => offerKeepIds.includes(c.instanceId));
    const neededReplace = Math.max(0, hand.length + keptCards.length - 5);
    if (offerReplaceIds.length !== neededReplace) return;

    // Discard sweep animation for unkept cards
    if (animated) {
      for (const card of currentOffer.cards) {
        if (!offerKeepIds.includes(card.instanceId)) {
          const el = offerCardRefs.current.get(card.instanceId);
          if (el) animate(el, { x: 26, opacity: 0, scale: 0.92 }, { duration: 0.18, ease: "easeIn" });
        }
      }
    }

    window.setTimeout(() => {
      setHand((prev) => [
        ...prev.filter((c) => !offerReplaceIds.includes(c.instanceId)),
        ...keptCards.map((c) => ({ ...c, instanceId: `${c.cardType}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` })),
      ]);
      setOffers((prev) => prev.filter((o) => o.id !== currentOffer.id));
      setOfferKeepIds([]);
      setOfferReplaceIds([]);
      if (animated) animatePop(handGridRef.current, { fromScale: 0.96, preset: "tactile" });
      showSingleBanner({
        keyPrefix: "offer-kept",
        title: `${keptCards.length} Kartu Disimpan!`,
        subtitle: keptCards.map((c) => c.name).join(" · "),
        badge: "✦",
        tone: "claim",
        durationMs: 2400,
      });
      setStatusAnnouncement(`${keptCards.length} kartu hadiah tersimpan ke tangan tim.`);
    }, animated ? 170 : 10);
  }

  const inspectedCard = hand.find((c) => c.instanceId === inspectedCardId) ?? null;
  const masterCardInHand = hand.find((c) => c.cardType === "sacrifice-master" && c.instanceId !== inspectedCard?.instanceId);
  const usingMasterSacrifice = Boolean(
    masterCardInHand && sacrificeIds.length === 1 && sacrificeIds[0] === masterCardInHand.instanceId,
  );

  function legalTargetsFor(card: FeelCard): { id: string; label: string }[] {
    if (card.targetKind === "own-landmark") {
      return landmarks
        .filter((l) => l.owner === "biru" && l.state !== "locked")
        .map((l) => ({ id: l.id, label: l.name }));
    }
    if (card.targetKind === "cooldown-landmark") {
      return landmarks
        .filter((l) => l.state === "cooldown")
        .map((l) => ({ id: l.id, label: `${l.name} (Jeda 20m)` }));
    }
    if (card.targetKind === "any-unlocked-landmark") {
      return landmarks
        .filter((l) => l.state !== "locked")
        .map((l) => ({ id: l.id, label: l.name }));
    }
    if (card.targetKind === "opponent-team") {
      return [
        { id: "hijau", label: "Tim Hijau" },
        { id: "emas", label: "Tim Emas" },
      ];
    }
    return [];
  }

  function toggleSacrifice(id: string) {
    if (!inspectedCard) return;
    if (masterCardInHand && id === masterCardInHand.instanceId) {
      setSacrificeIds((prev) => (prev[0] === id ? [] : [id]));
      return;
    }
    setSacrificeIds((prev) => {
      const cleaned = prev.filter((item) => item !== masterCardInHand?.instanceId);
      if (cleaned.includes(id)) return cleaned.filter((item) => item !== id);
      if (cleaned.length >= inspectedCard.sacrificeCost) return cleaned;
      return [...cleaned, id];
    });
  }

  function castInspectedCard() {
    if (!inspectedCard || !isCaptain || cardCasting) return;
    const card = inspectedCard;
    if (card.cardType === "sacrifice-master") return;
    if (card.category === "curse" && silentHandActive) return;

    const sacrificeSatisfied =
      card.sacrificeCost === 0 ||
      usingMasterSacrifice ||
      sacrificeIds.length === card.sacrificeCost;
    if (!sacrificeSatisfied) return;

    const targets = legalTargetsFor(card);
    const chosenTargetId = cardTargetId || targets[0]?.id || "";
    if (targets.length > 0 && !chosenTargetId) return;

    setCardCasting(true);
    const consumedIds = new Set([card.instanceId, ...sacrificeIds]);

    window.setTimeout(() => {
      setCardCasting(false);
      setHand((prev) => prev.filter((c) => !consumedIds.has(c.instanceId)));
      setInspectedCardId(null);
      setSacrificeIds([]);
      setCardTargetId("");

      if (card.cardType === "counter") {
        playCleanseWave();
        setActiveCurses([]);
        setLandmarks((prev) => prev.map((l) => (l.detoured ? { ...l, detoured: false } : l)));
        showSingleBanner({
          keyPrefix: "cast-counter",
          title: "Counter Aktif!",
          subtitle: "Seluruh Curse aktif telah dibersihkan",
          badge: "⬟",
          tone: "claim",
          durationMs: 2600,
        });
        setStatusAnnouncement("Counter aktif. Curse dibersihkan.");
        return;
      }

      if (card.cardType === "double-agent") {
        const teamName = chosenTargetId === "emas" ? "Tim Emas" : "Tim Hijau";
        const found = chosenTargetId === "hijau";
        setDoubleAgentResult({ teamName, cardQuery: "Shield", found, scanning: animated });
        if (animated) {
          window.requestAnimationFrame(() => {
            if (dossierScanRef.current) {
              animate(dossierScanRef.current, { opacity: [0, 1, 0], x: ["-90%", "120%"] }, { duration: 0.65, ease: motionEaseOut });
            }
          });
          window.setTimeout(() => {
            setDoubleAgentResult((prev) => (prev ? { ...prev, scanning: false } : null));
          }, 640);
        }
        setStatusAnnouncement(`Double Agent: ${teamName} ${found ? "memegang" : "tidak memegang"} Shield.`);
        return;
      }

      // Map-targeted card casts switch to Peta and fire coordinate-projected FX arc!
      const targetLm = landmarks.find((l) => l.id === chosenTargetId);
      if (targetLm) {
        setTab("peta");
        window.setTimeout(() => {
          fxController.clear();
          if (card.cardType === "shield") {
            launchBeamToLandmark(targetLm, "#104a40");
            setLandmarks((prev) =>
              prev.map((l) =>
                l.id === targetLm.id
                  ? { ...l, state: "protected", protectedSecs: Math.max(120, l.protectedSecs + 120) }
                  : l,
              ),
            );
            fxController.emitStamp(nextFxKey("cast-shield"), {
              label: "Shield +2:00!",
              badge: "⬟",
              tone: "claim",
              xPct: targetLm.x,
              yPct: targetLm.y,
              durationMs: 1200,
            });
            setStatusAnnouncement(`Shield aktif di ${targetLm.name} (+2 menit perlindungan).`);
          } else if (card.cardType === "second-chance") {
            launchBeamToLandmark(targetLm, "#efc16c");
            setLandmarks((prev) =>
              prev.map((l) => (l.id === targetLm.id ? { ...l, state: "unclaimed", cooldownSecs: 0 } : l)),
            );
            fxController.emitStamp(nextFxKey("cast-sc"), {
              label: "Jeda Dibuka!",
              badge: "✦",
              tone: "zone",
              xPct: targetLm.x,
              yPct: targetLm.y,
              durationMs: 1150,
            });
            setStatusAnnouncement(`Second Chance menghapus jeda 20 menit di ${targetLm.name}.`);
          } else if (card.cardType === "detour") {
            launchBeamToLandmark(targetLm, "#9e3b2b");
            setLandmarks((prev) =>
              prev.map((l) => (l.id === targetLm.id ? { ...l, detoured: true } : l)),
            );
            fxController.emitStamp(nextFxKey("cast-detour"), {
              label: "Detour Dipasang!",
              badge: "ϟ",
              tone: "danger",
              xPct: targetLm.x,
              yPct: targetLm.y,
              durationMs: 1200,
            });
            setStatusAnnouncement(`Detour dipasang pada ${targetLm.name}.`);
          } else if (card.cardType === "stakeout") {
            launchBeamToLandmark(targetLm, "#104a40");
            setLandmarks((prev) =>
              prev.map((l) => (l.id === targetLm.id ? { ...l, stakeout: true } : l)),
            );
            fxController.emitStamp(nextFxKey("cast-stakeout"), {
              label: "Stakeout 15m",
              badge: "◉",
              tone: "role",
              xPct: targetLm.x,
              yPct: targetLm.y,
              durationMs: 1150,
            });
            setStatusAnnouncement(`Stakeout mengawasi ${targetLm.name} selama 15 menit.`);
          }
        }, 80);
      } else {
        showSingleBanner({
          keyPrefix: "cast-generic",
          title: `${card.name} Diaktifkan`,
          subtitle: card.effect,
          badge: card.glyph,
          tone: "role",
          durationMs: 2600,
        });
      }
    }, animated ? 320 : 40);
  }

  const effectiveOfferKeepLimit = currentOffer ? (emptyPocketActive ? 1 : currentOffer.keepLimit) : 1;
  const offerNeededReplace = currentOffer ? Math.max(0, hand.length + offerKeepIds.length - 5) : 0;

  return (
    <div class="cf-app" data-reduced={reduced || undefined} data-xray={bus.xray}>
      <span class="sr-only" role="status" aria-live="polite" style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden" }}>
        {statusAnnouncement}
      </span>

      {/* ==================== Header + Peripheral Curse Chips ==================== */}
      <header class="cf-header" data-curse={fogActive ? "fog" : undefined}>
        <div class="cf-header-top">
          <div class="cf-header-brand">
            <span
              class="cf-crest"
              data-augmented-ui="all-hex border inlay"
              data-safe-passage={safePassageSecs > 0 || undefined}
              data-lib="augmented-ui"
              aria-hidden="true"
            >
              {safePassageSecs > 0 ? "⬟" : "B"}
            </span>
            <div style={{ minWidth: 0 }}>
              <h1>Rediscover Blok M</h1>
              <p class="cf-header-sub">
                <span>Claim the City v1.1</span>
                <span>·</span>
                <span>Tim Biru</span>
              </p>
            </div>
          </div>
          <span
            class="cf-role-chip"
            data-role={bus.role}
            data-augmented-ui="tl-clip br-clip border inlay"
            data-lib="augmented-ui"
          >
            {isCaptain ? "Kapten" : "Anggota"}
          </span>
        </div>

        {(activeCurses.length > 0 || safePassageSecs > 0) && (
          <div class="cf-condition-bar" aria-label="Kondisi aktif tim">
            {safePassageSecs > 0 && (
              <span class="cf-cond-chip cf-cond-chip--safe" data-augmented-ui="tr-clip bl-clip border inlay">
                ⬟ Safe Passage · <RollingClock seconds={safePassageSecs} animated={animated} />
              </span>
            )}
            {activeCurses.map((curse) => (
              <span key={curse} class="cf-cond-chip" data-augmented-ui="tr-clip bl-clip border inlay">
                ϟ {curse.replace("-", " ").toUpperCase()}
              </span>
            ))}
          </div>
        )}
      </header>

      {/* ==================== ContextScore Strip + Lock Token Hex ==================== */}
      <section class="cf-hud-strip" data-curse={fogActive ? "fog" : undefined} aria-label="Ringkasan tim">
        <div class="cf-hud-cell" data-lib="number-flow">
          <div class="cf-hud-val">
            <RollingClock seconds={roundSecs} showHours animated={animated} ariaLabel="Sisa waktu ronde" />
          </div>
          <small>Sisa ronde</small>
        </div>
        <div class="cf-hud-cell" data-lib="number-flow">
          <div class="cf-hud-val">
            <RollingNumber value={ownRank} prefix="#" animated={animated} ariaLabel="Peringkat tim" />
          </div>
          <small>Peringkat</small>
        </div>
        <div class="cf-hud-cell" data-lib="number-flow">
          <div class="cf-hud-val">
            <RollingNumber value={ownOwned} animated={animated} ariaLabel="Landmark dikuasai" />
            <span style={{ fontSize: "0.75rem", fontStyle: "normal", color: "var(--cf-muted)" }}>titik</span>
          </div>
          <small>Dikuasai</small>
        </div>
        <button
          type="button"
          class="cf-lock-token-btn"
          title={lockTokenAvailable ? "1 Token Kunci Permanen tersedia — buka landmark milikmu" : "Token Kunci Permanen sudah digunakan"}
          aria-label={lockTokenAvailable ? "Token Kunci Permanen tersedia" : "Token Kunci Permanen sudah digunakan"}
          onClick={() => {
            setTab("peta");
            const ownUnlocked = landmarks.find((l) => l.owner === "biru" && l.state !== "locked");
            if (ownUnlocked) openLandmark(ownUnlocked);
          }}
        >
          <span
            class="cf-lock-hex-mini"
            data-augmented-ui="all-hex border inlay"
            data-spent={!lockTokenAvailable || undefined}
            data-lib="augmented-ui"
          >
            {lockTokenAvailable ? "⬢1" : "⬢0"}
          </span>
        </button>
      </section>

      {/* ==================== Main Stage ==================== */}
      <main class="cf-main">
        {/* Non-blocking Espionage Intercept Strip */}
        {interceptStrip && (
          <div class="cf-intercept-strip" data-augmented-ui="l-clip-y r-clip-y border inlay" role="status">
            <div>
              <small>{interceptStrip.kind}</small>
              <strong>{interceptStrip.text}</strong>
            </div>
            <button
              type="button"
              class="cf-intercept-close"
              aria-label="Tutup kabar intel"
              onClick={() => setInterceptStrip(null)}
            >
              ×
            </button>
          </div>
        )}

        {/* Non-Blocking Persistent FIFO Claim Queue Strip (Slice B) */}
        {queue && (
          <section
            class="cf-queue-strip"
            data-grace={queue.graceSecs !== null || undefined}
            aria-label="Antrean klaim"
            data-lib="motion"
          >
            <div class="cf-queue-head">
              <h2>
                {queue.phase === "decision"
                  ? `Penemuan Tercatat · ${queue.landmarkName}`
                  : `Antrean #${queue.order.findIndex((o) => o.own) + 1} · ${queue.landmarkName}`}
              </h2>
              <strong style={{ fontFamily: '"Barlow Condensed", sans-serif', fontSize: "1.15rem", fontVariantNumeric: "tabular-nums" }}>
                {queue.phase === "decision" ? (
                  <RollingNumber value={queue.decisionSecs} suffix=" dtk" animated={animated} />
                ) : queue.graceSecs !== null ? (
                  <RollingNumber value={queue.graceSecs} prefix="GPS " suffix=" dtk" animated={animated} />
                ) : (
                  <RollingClock
                    seconds={landmarks.find((l) => l.id === queue.landmarkId)?.protectedSecs ?? 0}
                    animated={animated}
                  />
                )}
              </strong>
            </div>

            {queue.phase === "decision" ? (
              <>
                <div class="cf-queue-timer-rail" aria-hidden="true">
                  <div
                    class="cf-queue-timer-fill"
                    data-urgent={queue.decisionSecs <= 10 || undefined}
                    style={{ transform: `scaleX(${queue.decisionSecs / 30})` }}
                  />
                </div>
                <p style={{ margin: 0, fontSize: "0.76rem", lineHeight: 1.3 }}>
                  Landmark masih terlindungi Tim Hijau. Perkiraan posisi #2. Melepas antrean tidak menghapus penemuan atau hadiah.
                </p>
                {isCaptain ? (
                  <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "7px" }}>
                    <MechanicalSwitch
                      tone="forest"
                      reducedMotion={reduced}
                      onClick={() => setQueue((prev) => (prev ? { ...prev, phase: "queued" } : null))}
                    >
                      <span>Ikut antrean</span>
                      <span aria-hidden="true">›</span>
                    </MechanicalSwitch>
                    <button type="button" class="cf-quiet-btn" onClick={() => setQueue(null)}>
                      Lanjut eksplorasi
                    </button>
                  </div>
                ) : (
                  <small style={{ fontWeight: 700, color: "var(--cf-muted)" }}>Menunggu keputusan Kapten…</small>
                )}
              </>
            ) : (
              <>
                <div class="cf-queue-ladder" aria-label="Urutan antrean FIFO">
                  {queue.order.map((entry, idx) => (
                    <div
                      key={entry.id}
                      ref={(node) => {
                        if (node) ladderRefs.current.set(entry.id, node);
                        else ladderRefs.current.delete(entry.id);
                      }}
                      class="cf-ladder-tile"
                      data-augmented-ui="tl-clip br-clip border inlay"
                      data-own={entry.own || undefined}
                      data-grace={(entry.own && queue.graceSecs !== null) || undefined}
                    >
                      <b>#{idx + 1}</b>
                      <span>{entry.own ? "Tim Biru" : entry.name}</span>
                    </div>
                  ))}
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {queue.graceSecs !== null && isCaptain && (
                    <button
                      type="button"
                      class="cf-quiet-btn"
                      style={{ flex: 1, background: "#efc16c", borderColor: "#7a580f" }}
                      onClick={() => {
                        setQueue((prev) => (prev ? { ...prev, graceSecs: null } : null));
                        setStatusAnnouncement("GPS terverifikasi ulang. Posisi antrean aman.");
                      }}
                    >
                      Perbarui posisi GPS
                    </button>
                  )}
                  {queue.order[0]?.own && queue.graceSecs === null ? (
                    <button
                      type="button"
                      class="cf-quiet-btn"
                      style={{ flex: 1, background: "#104a40", color: "#d9f181", borderColor: "#0b352d" }}
                      onClick={() => triggerAutoHandover(queue.landmarkId)}
                    >
                      Simulasi Handover 00:00 ›
                    </button>
                  ) : (
                    <button
                      type="button"
                      class="cf-quiet-btn"
                      style={{ flex: 1 }}
                      onClick={() =>
                        setQueue((prev) =>
                          prev
                            ? {
                                ...prev,
                                order: [
                                  { id: "biru", name: "Tim Biru", own: true },
                                  ...prev.order.filter((o) => !o.own),
                                ],
                              }
                            : null,
                        )
                      }
                    >
                      Majukan #2 → #1 (FLIP)
                    </button>
                  )}
                  {isCaptain && (
                    <button type="button" class="cf-quiet-btn" onClick={() => setQueue(null)}>
                      Keluar
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {/* ==================== TAB 1: PETA (Always Mounted!) ==================== */}
        <div class="cf-map" hidden={tab !== "peta"}>
          <img class="cf-map-img" src={blokMMap} alt="Peta Blok M" />
          <div class="cf-map-legend">
            <span class="cf-map-chip" data-augmented-ui="tl-clip br-clip border inlay">
              Blok M · 5 Status Landmark
            </span>
            {fogActive && (
              <span class="cf-map-chip" data-augmented-ui="tl-clip br-clip border inlay" style={{ "--aug-inlay-bg": "#27404d", color: "#d9f181" } as Record<string, string>}>
                ϟ Fog · Pemilik lawan = ?
              </span>
            )}
          </div>

          {landmarks.map((lm) => {
            const isSelected = selectedLandmarkId === lm.id;
            const teamColor = lm.owner !== "none" ? TEAM_META[lm.owner].color : "#46685f";
            const pinAug = lm.detoured
              ? "tl-rect tr-rect bl-rect br-rect border inlay"
              : lm.state === "locked"
                ? "all-hex border inlay"
                : lm.state === "protected"
                  ? "bl-clip br-clip border inlay"
                  : LANDMARK_AUG[lm.state];
            const isOpponent = lm.owner !== "none" && lm.owner !== "biru";
            const badgeText =
              lm.state === "locked"
                ? "⬢"
                : lm.state === "cooldown"
                  ? "⧖"
                  : lm.owner === "none"
                    ? ""
                    : fogActive && isOpponent
                      ? "?"
                      : lm.state === "protected"
                        ? "⬟"
                        : TEAM_META[lm.owner].emblem;

            return (
              <button
                key={lm.id}
                type="button"
                class="cf-pin-wrap"
                style={{ left: `${lm.x}%`, top: `${lm.y}%` }}
                data-selected={isSelected || undefined}
                aria-label={`${lm.name} · ${STATE_LABEL[lm.state]}`}
                onClick={() => openLandmark(lm)}
              >
                {lm.stakeout && <span class="cf-pin-stakeout" aria-hidden="true" />}
                {isSelected && <span class="cf-pin-name">{lm.name}</span>}
                <span
                  class="cf-pin-body"
                  data-augmented-ui={pinAug}
                  data-state={lm.state}
                  data-detour={lm.detoured || undefined}
                  data-lib="augmented-ui"
                  style={{ "--pin-team": teamColor } as Record<string, string>}
                >
                  <img src={lm.icon} alt="" />
                </span>
                {badgeText && (
                  <span
                    ref={(node) => {
                      if (node) pinBadgeRefs.current.set(lm.id, node);
                      else pinBadgeRefs.current.delete(lm.id);
                    }}
                    class="cf-pin-badge"
                    data-augmented-ui="all-hex border inlay"
                    data-fogged={(fogActive && isOpponent) || undefined}
                    style={{ "--pin-team": teamColor } as Record<string, string>}
                    aria-hidden="true"
                  >
                    {badgeText}
                  </span>
                )}
              </button>
            );
          })}

          {/* Landmark 5-State Contextual Sheet */}
          <GameBottomSheet
            open={tab === "peta" && selectedLandmark !== null}
            ariaLabel={selectedLandmark ? selectedLandmark.name : "Detail landmark"}
            mountHost={false}
            maxHeight="min(72dvh, 520px)"
            peekMapInteractive={challengePhase === "brief"}
            reducedMotion={reduced}
            accentColor="#104a40"
            dockOffsetPx={64}
            onClose={() => {
              setSelectedLandmarkId(null);
              setChallengePhase("brief");
            }}
          >
            {selectedLandmark && (
              <div style={{ display: "grid", gap: "10px" }}>
                {/* 5-State Morphing Frame */}
                <div
                  ref={stateCardRef}
                  class="cf-state-card"
                  data-augmented-ui={
                    selectedLandmark.detoured
                      ? "tl-rect tr-rect bl-rect br-rect border inlay"
                      : LANDMARK_AUG[selectedLandmark.state]
                  }
                  data-state={selectedLandmark.state}
                  data-detour={selectedLandmark.detoured || undefined}
                  data-lib="augmented-ui"
                  style={{
                    "--card-team":
                      selectedLandmark.owner !== "none" ? TEAM_META[selectedLandmark.owner].color : "#46685f",
                  } as Record<string, string>}
                >
                  <div class="cf-state-head">
                    <span class="cf-state-pill">
                      {selectedLandmark.detoured ? "ϟ Diblokir Detour" : STATE_LABEL[selectedLandmark.state]}
                    </span>
                    {selectedLandmark.state === "protected" && (
                      <strong style={{ fontFamily: '"Barlow Condensed", sans-serif', fontSize: "1.15rem", fontVariantNumeric: "tabular-nums" }}>
                        <RollingClock seconds={selectedLandmark.protectedSecs} animated={animated} />
                      </strong>
                    )}
                    {selectedLandmark.state === "cooldown" && (
                      <strong style={{ fontFamily: '"Barlow Condensed", sans-serif', fontSize: "1.1rem", fontVariantNumeric: "tabular-nums" }}>
                        <RollingClock seconds={selectedLandmark.cooldownSecs} animated={animated} />
                      </strong>
                    )}
                  </div>
                  <h2>{selectedLandmark.name}</h2>
                  <p class="cf-state-meta">
                    {selectedLandmark.subtitle}
                    {selectedLandmark.owner !== "none" && (
                      <>
                        {" · "}
                        {fogActive && selectedLandmark.owner !== "biru"
                          ? "Pemilik disamarkan (Fog)"
                          : `Pemilik: ${TEAM_META[selectedLandmark.owner].name}`}
                      </>
                    )}
                  </p>
                  <small style={{ fontWeight: 700, opacity: 0.85 }}>{selectedLandmark.effortLabel}</small>
                </div>

                {/* BRIEF / CHECK-IN PHASE */}
                {(challengePhase === "brief" || challengePhase === "checking") && (
                  <>
                    {selectedLandmark.state === "locked" ? (
                      <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--cf-muted)" }}>
                        Landmark ini terkunci permanen hingga akhir ronde. Tidak ada tantangan ulang atau kartu yang dapat membukanya.
                      </p>
                    ) : selectedLandmark.state === "cooldown" ? (
                      <div style={{ display: "grid", gap: "8px" }}>
                        <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--cf-muted)" }}>
                          Tim berada dalam masa jeda percobaan ulang 20 menit. Gunakan kartu <strong>Second Chance</strong> di tab Kartu untuk membuka kembali seketika.
                        </p>
                        <MechanicalSwitch
                          tone="navy"
                          reducedMotion={reduced}
                          onClick={() => {
                            setSelectedLandmarkId(null);
                            setTab("kartu");
                            const sc = hand.find((c) => c.cardType === "second-chance");
                            if (sc) setInspectedCardId(sc.instanceId);
                          }}
                        >
                          <span>Buka Kartu · Pakai Second Chance</span>
                          <span aria-hidden="true">›</span>
                        </MechanicalSwitch>
                      </div>
                    ) : selectedLandmark.detoured ? (
                      <p style={{ margin: 0, fontSize: "0.82rem", color: "#8c2f1f", fontWeight: 700 }}>
                        Barikade Detour aktif di titik ini. Selesaikan tantangan di landmark lain atau pakai Counter di Kartu untuk membukanya.
                      </p>
                    ) : selectedLandmark.owner === "biru" ? (
                      <div style={{ display: "grid", gap: "8px" }}>
                        {isCaptain && lockTokenAvailable ? (
                          <PermanentLockControl
                            landmarkName={selectedLandmark.name}
                            reducedMotion={reduced}
                            busy={lockBusy}
                            onCommit={() => commitPermanentLock(selectedLandmark.id)}
                          />
                        ) : (
                          <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--cf-muted)" }}>
                            {!isCaptain
                              ? "Hanya Kapten yang dapat menggunakan Token Kunci Permanen."
                              : "Token Kunci Permanen tim sudah terpakai (0/1)."}
                          </p>
                        )}
                        <button
                          type="button"
                          class="cf-quiet-btn"
                          onClick={() => {
                            setSelectedLandmarkId(null);
                            setTab("kartu");
                            const sh = hand.find((c) => c.cardType === "shield");
                            if (sh) setInspectedCardId(sh.instanceId);
                          }}
                        >
                          Buka Kartu · Tambah Shield (+2:00) ›
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: "grid", gap: "8px" }}>
                        <div class="cf-reticle-box" data-augmented-ui="tl-clip br-clip border inlay">
                          <div ref={reticleRef} class="cf-reticle-brackets" aria-hidden="true" />
                          <img src={selectedLandmark.icon} alt="" style={{ width: "36px", height: "36px" }} />
                          <div style={{ fontSize: "0.78rem", lineHeight: 1.3 }}>
                            <strong>{challengePhase === "checking" ? "Mengunci posisi GPS…" : "Siap check-in di lokasi"}</strong>
                            <div style={{ color: "var(--cf-muted)" }}>
                              Instruksi &amp; soal terbuka setelah Kapten terverifikasi di radius landmark.
                            </div>
                          </div>
                        </div>
                        {isCaptain ? (
                          <MechanicalSwitch
                            tone="forest"
                            pending={challengePhase === "checking"}
                            reducedMotion={reduced}
                            onClick={startGpsCheckIn}
                          >
                            <span>{challengePhase === "checking" ? "Memverifikasi kedatangan…" : "Periksa posisi & mulai misi"}</span>
                            <span aria-hidden="true">›</span>
                          </MechanicalSwitch>
                        ) : (
                          <p style={{ margin: 0, fontSize: "0.8rem", fontWeight: 700, color: "var(--cf-muted)" }}>
                            Mode Anggota · Kapten memulai check-in untuk tim.
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* STEP 1 / STEP 2 / SUBMITTING */}
                {(challengePhase === "step1" || challengePhase === "step2" || challengePhase === "submitting") && (
                  <div style={{ display: "grid", gap: "9px" }}>
                    <div class="cf-stepper" aria-label="Progres langkah tantangan">
                      <span
                        class="cf-step-seg"
                        data-augmented-ui="tl-clip br-clip border inlay"
                        data-status={challengePhase === "step1" ? "current" : "done"}
                      >
                        1 · Pengamatan
                      </span>
                      <span
                        class="cf-step-seg"
                        data-augmented-ui="tl-clip br-clip border inlay"
                        data-status={challengePhase === "step2" || challengePhase === "submitting" ? "current" : "next"}
                      >
                        2 · Verifikasi Angka/Teks
                      </span>
                    </div>

                    {challengePhase === "step1" ? (
                      <>
                        <p style={{ margin: 0, fontWeight: 800, fontSize: "0.86rem" }}>{selectedLandmark.step1Prompt}</p>
                        <div style={{ display: "grid", gap: "6px" }}>
                          {selectedLandmark.step1Choices.map((choice) => (
                            <button
                              key={choice}
                              type="button"
                              class="cf-mcq-opt"
                              aria-pressed={step1Pick === choice}
                              onClick={() => setStep1Pick(choice)}
                            >
                              <span class="cf-mcq-frame" data-augmented-ui="tl-clip br-clip border inlay">
                                <span>{choice}</span>
                                <span aria-hidden="true">{step1Pick === choice ? "✓" : "○"}</span>
                              </span>
                            </button>
                          ))}
                        </div>
                        <MechanicalSwitch
                          tone="gold"
                          disabled={!step1Pick}
                          reducedMotion={reduced}
                          onClick={() => setChallengePhase("step2")}
                        >
                          <span>Lanjut ke langkah 2</span>
                          <span aria-hidden="true">›</span>
                        </MechanicalSwitch>
                      </>
                    ) : (
                      <>
                        <label style={{ display: "grid", gap: "5px", fontSize: "0.84rem", fontWeight: 800 }}>
                          {selectedLandmark.step2Prompt}
                          <input
                            type="text"
                            value={step2Text}
                            readOnly={challengePhase === "submitting"}
                            placeholder={`Contoh benar: ${selectedLandmark.step2Answer}`}
                            style={{
                              minHeight: "44px",
                              padding: "8px 11px",
                              border: "2px solid var(--cf-navy)",
                              background: "#fff",
                              fontSize: "0.9rem",
                            }}
                            onInput={(e) => setStep2Text(e.currentTarget.value)}
                          />
                        </label>
                        <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "7px" }}>
                          <button
                            type="button"
                            class="cf-quiet-btn"
                            disabled={challengePhase === "submitting"}
                            onClick={() => setChallengePhase("step1")}
                          >
                            ‹ Kembali
                          </button>
                          <MechanicalSwitch
                            tone="forest"
                            disabled={!step2Text.trim()}
                            pending={challengePhase === "submitting"}
                            reducedMotion={reduced}
                            onClick={submitChallenge}
                          >
                            <span>{challengePhase === "submitting" ? "Mengirim jawaban…" : "Kirim jawaban"}</span>
                            <span aria-hidden="true">›</span>
                          </MechanicalSwitch>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* VERDICT HERO (D3 Dark High-Contrast) */}
                {challengePhase === "verdict" && verdict && (
                  <div style={{ display: "grid", gap: "9px" }}>
                    <section
                      ref={victoryHeroRef}
                      class="cf-victory-hero"
                      data-confirmed={verdict.confirmed}
                      data-augmented-ui={verdict.confirmed ? "tl-clip br-clip border inlay" : "tl-scoop tr-scoop bl-scoop br-scoop border inlay"}
                      role="status"
                    >
                      <span ref={victorySweepRef} class="cf-light-sweep" aria-hidden="true" />
                      <small style={{ color: verdict.confirmed ? "#d9f181" : "#ffd6c8", fontWeight: 900, letterSpacing: "0.08em" }}>
                        {verdict.confirmed ? "✓ PENEMUAN TERKONFIRMASI" : "⧖ JEDA ULANG 20 MENIT"}
                      </small>
                      <h3 style={{ margin: 0, fontFamily: '"Barlow Condensed", sans-serif', fontStyle: "italic", fontSize: "1.55rem", lineHeight: 1.02 }}>
                        {verdict.title}
                      </h3>
                      <p style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.38 }}>{verdict.detail}</p>
                      {verdict.note && (
                        <p style={{ margin: 0, fontSize: "0.75rem", padding: "7px 9px", background: "rgba(255,255,255,0.09)" }}>
                          <strong>Catatan kota:</strong> {verdict.note}
                        </p>
                      )}
                    </section>
                    <div style={{ display: "grid", gap: "6px" }}>
                      {verdict.confirmed && (
                        <MechanicalSwitch
                          tone="gold"
                          reducedMotion={reduced}
                          onClick={() => {
                            setSelectedLandmarkId(null);
                            setChallengePhase("brief");
                            setTab("kartu");
                          }}
                        >
                          <span>Buka hadiah di Kartu ({offers.length})</span>
                          <span aria-hidden="true">›</span>
                        </MechanicalSwitch>
                      )}
                      <button
                        type="button"
                        class="cf-quiet-btn"
                        onClick={() => {
                          setSelectedLandmarkId(null);
                          setChallengePhase("brief");
                        }}
                      >
                        Kembali ke peta
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </GameBottomSheet>
        </div>

        {/* ==================== TAB 2: KARTU (4 Silhouettes, Deal, Sacrifice Slotting, Double Agent) ==================== */}
        {tab === "kartu" && (
          <div class="tab-scroll">
            {openHandActive && (
              <div class="cf-empty-pocket-clamp" data-augmented-ui="tr-clip bl-clip border inlay" role="status">
                ◉ Open Hand Aktif · Tangan tim sedang terlihat oleh lawan
              </div>
            )}

            {/* Double Agent 0.7s Dossier Scan Result */}
            {doubleAgentResult && (
              <section class="cf-dossier-scan" data-augmented-ui="tr-clip bl-clip border inlay" role="status" data-lib="motion">
                <span ref={dossierScanRef} class="cf-scan-beam" aria-hidden="true" />
                <small style={{ color: "#d9f181", fontWeight: 900, letterSpacing: "0.08em" }}>
                  ◉ DOUBLE AGENT · PEMINDAIAN INSTAN
                </small>
                <strong style={{ fontSize: "1.02rem" }}>
                  {doubleAgentResult.scanning
                    ? `Memindai tangan ${doubleAgentResult.teamName}…`
                    : `${doubleAgentResult.teamName} ${doubleAgentResult.found ? "MEMEGANG (✓)" : "TIDAK MEMEGANG (×)"} kartu ${doubleAgentResult.cardQuery}`}
                </strong>
                <button
                  type="button"
                  class="cf-quiet-btn"
                  style={{ minHeight: "36px", padding: "5px 10px", fontSize: "0.74rem", justifySelf: "start" }}
                  onClick={() => setDoubleAgentResult(null)}
                >
                  Tutup hasil
                </button>
              </section>
            )}

            {/* Multi-Offer Pending Reward Stack */}
            {currentOffer && (
              <section style={{ display: "grid", gap: "8px" }} aria-label="Penawaran hadiah">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                  <h2 style={{ margin: 0, fontFamily: '"Barlow Condensed", sans-serif', fontStyle: "italic", fontSize: "1.42rem" }}>
                    Hadiah {currentOffer.landmarkName}
                  </h2>
                  <strong style={{ fontFamily: '"Barlow Condensed", sans-serif', fontSize: "1.12rem", color: "#9e3b2b", fontVariantNumeric: "tabular-nums" }}>
                    <RollingNumber value={currentOffer.expiresSecs} suffix=" dtk" animated={animated} />
                  </strong>
                </div>

                {offers.length > 1 && (
                  <div style={{ display: "flex", gap: "5px", flexWrap: "wrap" }}>
                    {offers.map((offer, idx) => (
                      <button
                        key={offer.id}
                        type="button"
                        class="cf-quiet-btn"
                        aria-pressed={offer.id === currentOffer.id}
                        style={{
                          minHeight: "36px",
                          padding: "4px 9px",
                          fontSize: "0.72rem",
                          background: offer.id === currentOffer.id ? "#104a40" : "#fffdf6",
                          color: offer.id === currentOffer.id ? "#d9f181" : "#192b35",
                        }}
                        onClick={() => {
                          setActiveOfferId(offer.id);
                          setOfferKeepIds([]);
                          setOfferReplaceIds([]);
                        }}
                      >
                        Hadiah #{idx + 1} ({offer.expiresSecs}d)
                      </button>
                    ))}
                  </div>
                )}

                {emptyPocketActive && (
                  <div class="cf-empty-pocket-clamp" data-augmented-ui="tr-clip bl-clip border inlay">
                    ϟ Empty Pocket · Slot simpan ke-2 dijepit (maks 1 kartu)
                  </div>
                )}

                <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--cf-muted)" }}>
                  Pilih hingga <strong>{effectiveOfferKeepLimit}</strong> kartu · Dipilih {offerKeepIds.length}/{effectiveOfferKeepLimit}
                </p>

                <div class="cf-card-grid">
                  {currentOffer.cards.map((card) => {
                    const selected = offerKeepIds.includes(card.instanceId);
                    const disabled = !selected && offerKeepIds.length >= effectiveOfferKeepLimit;
                    return (
                      <button
                        key={card.instanceId}
                        type="button"
                        class="cf-card-btn"
                        disabled={!isCaptain || disabled}
                        aria-pressed={selected}
                        onClick={() => toggleOfferKeep(card.instanceId)}
                      >
                        <div
                          ref={(node) => {
                            if (node) offerCardRefs.current.set(card.instanceId, node);
                            else offerCardRefs.current.delete(card.instanceId);
                          }}
                          class="cf-card"
                          data-augmented-ui={CARD_AUG[card.category]}
                          data-category={card.category}
                          data-selected={selected || undefined}
                          data-lib="augmented-ui"
                        >
                          <div class="cf-card-head">
                            <span class="cf-card-tag">{card.categoryLabel}</span>
                            <span aria-hidden="true">{card.glyph}</span>
                          </div>
                          <strong>{card.name}</strong>
                          <p>{card.effect}</p>
                          <span class="cf-card-foot">
                            <span>{selected ? "✓ Dipilih" : "Pilih"}</span>
                            <span>{card.sacrificeCost > 0 ? `+${card.sacrificeCost} korban` : "0 korban"}</span>
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* 5/5 Cap Replacement Tray */}
                {offerNeededReplace > 0 && (
                  <div class="cf-sacrifice-tray">
                    <strong style={{ fontSize: "0.76rem", color: "#7a2315" }}>
                      Tangan penuh (5/5) · Pilih {offerNeededReplace} kartu untuk diganti ({offerReplaceIds.length}/{offerNeededReplace}):
                    </strong>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                      {hand.map((c) => {
                        const marked = offerReplaceIds.includes(c.instanceId);
                        return (
                          <button
                            key={c.instanceId}
                            type="button"
                            class="cf-quiet-btn"
                            aria-pressed={marked}
                            style={{
                              minHeight: "38px",
                              padding: "5px 9px",
                              fontSize: "0.74rem",
                              background: marked ? "#9e3b2b" : "#fff",
                              color: marked ? "#fff" : "#192b35",
                            }}
                            onClick={() =>
                              setOfferReplaceIds((prev) =>
                                prev.includes(c.instanceId)
                                  ? prev.filter((id) => id !== c.instanceId)
                                  : prev.length < offerNeededReplace
                                    ? [...prev, c.instanceId]
                                    : prev,
                              )
                            }
                          >
                            {marked ? `× ${c.name}` : c.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {isCaptain && (
                  <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: "7px" }}>
                    <MechanicalSwitch
                      tone="forest"
                      disabled={offerKeepIds.length === 0 || offerReplaceIds.length !== offerNeededReplace}
                      reducedMotion={reduced}
                      onClick={confirmRewardOffer}
                    >
                      <span>Simpan {offerKeepIds.length || 1} Kartu</span>
                      <span aria-hidden="true">›</span>
                    </MechanicalSwitch>
                    <button
                      type="button"
                      class="cf-quiet-btn"
                      onClick={() => {
                        setOffers((prev) => prev.filter((o) => o.id !== currentOffer.id));
                        setOfferKeepIds([]);
                        setOfferReplaceIds([]);
                      }}
                    >
                      Lewati
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Team Hand Grid (4 Distinct augmented-ui Silhouettes) */}
            <section style={{ display: "grid", gap: "8px" }} aria-label="Tangan tim">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <h2 style={{ margin: 0, fontFamily: '"Barlow Condensed", sans-serif', fontStyle: "italic", fontSize: "1.4rem" }}>
                  Tangan tim
                </h2>
                <strong style={{ fontFamily: '"Barlow Condensed", sans-serif', fontSize: "1.2rem" }} data-lib="number-flow">
                  <RollingNumber value={hand.length} animated={animated} /> / 5
                </strong>
              </div>

              <div ref={handGridRef} class="cf-card-grid">
                {hand.map((card) => {
                  const blocked = card.category === "curse" && silentHandActive;
                  return (
                    <button
                      key={card.instanceId}
                      type="button"
                      class="cf-card-btn"
                      onClick={() => {
                        setInspectedCardId(card.instanceId);
                        setSacrificeIds([]);
                        const targets = legalTargetsFor(card);
                        setCardTargetId(targets[0]?.id ?? "");
                      }}
                    >
                      <div
                        class="cf-card"
                        data-augmented-ui={CARD_AUG[card.category]}
                        data-category={card.category}
                        data-blocked={blocked || undefined}
                        data-lib="augmented-ui"
                      >
                        <div class="cf-card-head">
                          <span class="cf-card-tag">{card.categoryLabel}</span>
                          <span aria-hidden="true">{card.glyph}</span>
                        </div>
                        <strong>{card.name}</strong>
                        <p>{card.effect}</p>
                        <span class="cf-card-foot">
                          <span>{blocked ? "🔒 Silent Hand" : "Periksa ›"}</span>
                          <span>{card.sacrificeCost > 0 ? `+${card.sacrificeCost} korban` : ""}</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Focused Card Inspection + Curse Sacrifice Slotting Sheet */}
            <GameBottomSheet
              open={inspectedCard !== null}
              ariaLabel={inspectedCard ? `Periksa ${inspectedCard.name}` : "Periksa kartu"}
              mountHost={false}
              maxHeight="min(74dvh, 540px)"
              peekMapInteractive={false}
              reducedMotion={reduced}
              accentColor="#104a40"
              dockOffsetPx={64}
              onClose={() => {
                setInspectedCardId(null);
                setSacrificeIds([]);
              }}
            >
              {inspectedCard && (
                <div style={{ display: "grid", gap: "10px" }}>
                  <div
                    class="cf-card"
                    data-augmented-ui={CARD_AUG[inspectedCard.category]}
                    data-category={inspectedCard.category}
                    data-lib="augmented-ui"
                  >
                    <div class="cf-card-head">
                      <span class="cf-card-tag">{inspectedCard.categoryLabel}</span>
                      <span>{inspectedCard.glyph}</span>
                    </div>
                    <strong style={{ fontSize: "1.08rem" }}>{inspectedCard.name}</strong>
                    <p style={{ fontSize: "0.8rem" }}>{inspectedCard.effect}</p>
                  </div>

                  {inspectedCard.cardType === "sacrifice-master" ? (
                    <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--cf-muted)" }}>
                      <strong>Aturan D11:</strong> Sacrifice Master tidak dipakai mandiri. Buka kartu Curse (misalnya <strong>Detour</strong>), lalu masukkan Sacrifice Master untuk melunasi seluruh biaya korban sekaligus.
                    </p>
                  ) : (
                    <>
                      {inspectedCard.category === "curse" && silentHandActive && (
                        <div class="cf-empty-pocket-clamp" data-augmented-ui="tr-clip bl-clip border inlay">
                          🔒 Silent Hand aktif · Aktivasi Curse baru sedang terkunci
                        </div>
                      )}

                      {/* Concave Sacrifice Sockets (Minor = 1, Major = 2, or Sacrifice Master Bridge!) */}
                      {inspectedCard.sacrificeCost > 0 && (
                        <div class="cf-sacrifice-tray" data-lib="augmented-ui">
                          <strong style={{ fontSize: "0.78rem", color: "#7a2315" }}>
                            Slot Korban ({inspectedCard.sacrificeCost === 2 ? "Major · 2 slot" : "Minor · 1 slot"}):
                          </strong>
                          <div class="cf-socket-row">
                            {usingMasterSacrifice ? (
                              <div
                                class="cf-socket cf-socket--master"
                                data-augmented-ui="tl-clip br-clip border inlay"
                                data-filled="true"
                              >
                                ✦ SACRIFICE MASTER · Melunasi {inspectedCard.sacrificeCost} Slot Sekaligus!
                              </div>
                            ) : (
                              Array.from({ length: inspectedCard.sacrificeCost }).map((_, slotIdx) => {
                                const filledId = sacrificeIds[slotIdx];
                                const filledCard = hand.find((c) => c.instanceId === filledId);
                                return (
                                  <div
                                    key={slotIdx}
                                    class="cf-socket"
                                    data-augmented-ui="tl-scoop tr-scoop bl-scoop br-scoop border inlay"
                                    data-filled={Boolean(filledCard) || undefined}
                                  >
                                    {filledCard ? `✓ ${filledCard.name}` : `Slot ${slotIdx + 1} Kosong`}
                                  </div>
                                );
                              })
                            )}
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                            {hand
                              .filter((c) => c.instanceId !== inspectedCard.instanceId)
                              .map((c) => {
                                const isMaster = c.cardType === "sacrifice-master";
                                const selected = sacrificeIds.includes(c.instanceId);
                                return (
                                  <button
                                    key={c.instanceId}
                                    type="button"
                                    class="cf-quiet-btn"
                                    aria-pressed={selected}
                                    style={{
                                      minHeight: "38px",
                                      padding: "5px 9px",
                                      fontSize: "0.74rem",
                                      background: selected ? (isMaster ? "#efc16c" : "#9e3b2b") : "#fff",
                                      color: selected ? (isMaster ? "#192b35" : "#fff") : "#192b35",
                                      borderColor: isMaster ? "#8a6400" : "#192b35",
                                    }}
                                    onClick={() => toggleSacrifice(c.instanceId)}
                                  >
                                    {isMaster ? "✦ Sacrifice Master (2 slot)" : c.name}
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}

                      {/* Legal Targets */}
                      {legalTargetsFor(inspectedCard).length > 0 && (
                        <div style={{ display: "grid", gap: "5px" }}>
                          <small style={{ fontWeight: 800, color: "var(--cf-forest)" }}>Target sah:</small>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                            {legalTargetsFor(inspectedCard).map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                class="cf-quiet-btn"
                                aria-pressed={cardTargetId === t.id}
                                style={{
                                  minHeight: "40px",
                                  padding: "6px 10px",
                                  fontSize: "0.76rem",
                                  background: cardTargetId === t.id ? "#104a40" : "#fff",
                                  color: cardTargetId === t.id ? "#d9f181" : "#192b35",
                                }}
                                onClick={() => setCardTargetId(t.id)}
                              >
                                {t.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {isCaptain ? (
                        <MechanicalSwitch
                          tone={inspectedCard.category === "curse" ? "terra" : "forest"}
                          pending={cardCasting}
                          disabled={
                            (inspectedCard.category === "curse" && silentHandActive) ||
                            (inspectedCard.sacrificeCost > 0 &&
                              !usingMasterSacrifice &&
                              sacrificeIds.length < inspectedCard.sacrificeCost) ||
                            (inspectedCard.targetKind !== "none" && legalTargetsFor(inspectedCard).length === 0)
                          }
                          reducedMotion={reduced}
                          onClick={castInspectedCard}
                        >
                          <span>
                            {cardCasting ? "Mengaktifkan kartu…" : `Aktifkan ${inspectedCard.name}`}
                          </span>
                          <span aria-hidden="true">›</span>
                        </MechanicalSwitch>
                      ) : (
                        <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--cf-muted)", fontWeight: 700 }}>
                          Mode Anggota · Hanya Kapten yang dapat mengaktifkan kartu.
                        </p>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    class="cf-quiet-btn"
                    onClick={() => {
                      setInspectedCardId(null);
                      setSacrificeIds([]);
                    }}
                  >
                    Kembali ke Kartu
                  </button>
                </div>
              )}
            </GameBottomSheet>
          </div>
        )}

        {/* ==================== TAB 3: SKOR (FLIP Overtakes + Post-Game Hero) ==================== */}
        {tab === "skor" && (
          <div class="tab-scroll">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <h2 style={{ margin: 0, fontFamily: '"Barlow Condensed", sans-serif', fontStyle: "italic", fontSize: "1.45rem" }}>
                Klasemen Langsung
              </h2>
              <button
                type="button"
                class="cf-quiet-btn"
                style={{ minHeight: "38px", padding: "5px 10px", fontSize: "0.74rem" }}
                aria-pressed={showPostGame}
                onClick={() => setShowPostGame((v) => !v)}
              >
                {showPostGame ? "Tutup Hero Akhir" : "Pratinjau Cutoff"}
              </button>
            </div>

            {showPostGame && (
              <section class="cf-victory-hero" data-augmented-ui="tl-clip br-clip border inlay">
                <small style={{ color: "#d9f181", fontWeight: 900, letterSpacing: "0.08em" }}>
                  HASIL AKHIR · BATAS WAKTU RONDE
                </small>
                <h3 style={{ margin: 0, fontFamily: '"Barlow Condensed", sans-serif', fontStyle: "italic", fontSize: "1.75rem", lineHeight: 1 }}>
                  {teams[0].name} Memimpin Papan Kota!
                </h3>
                <p style={{ margin: 0, fontSize: "0.78rem" }}>
                  {teams[0].owned} landmark dikuasai · {teams[0].discoveries} penemuan unik tercatat.
                </p>
              </section>
            )}

            <ol class="cf-standings" data-lib="motion">
              {teams.map((team, idx) => (
                <li
                  key={team.id}
                  ref={(node) => {
                    if (node) standingRowRefs.current.set(team.id, node);
                    else standingRowRefs.current.delete(team.id);
                  }}
                  class="cf-standing-row"
                  data-augmented-ui="tl-clip br-clip border inlay"
                  data-own={team.id === "biru" || undefined}
                >
                  <strong style={{ fontFamily: '"Barlow Condensed", sans-serif', fontStyle: "italic", fontSize: "1.35rem" }}>
                    <RollingNumber value={idx + 1} prefix="#" animated={animated} />
                  </strong>
                  <span
                    class="cf-crest"
                    data-augmented-ui="all-hex border inlay"
                    style={{
                      "--aug-inlay-bg": team.color,
                      "--aug-border-bg": "#192b35",
                      color: "#fff",
                    } as Record<string, string>}
                    aria-hidden="true"
                  >
                    {team.emblem}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: "block", fontSize: "0.9rem" }}>{team.name}</strong>
                    <small style={{ fontSize: "0.72rem", color: "var(--cf-muted)" }}>
                      {team.id === "biru" ? "Tim kamu" : "Tim lawan"}
                    </small>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <strong style={{ display: "block", fontFamily: '"Barlow Condensed", sans-serif', fontSize: "1.22rem" }}>
                      <RollingNumber value={team.owned} animated={animated} /> titik
                    </strong>
                    <small style={{ fontSize: "0.7rem", color: "var(--cf-muted)" }}>{team.discoveries} penemuan</small>
                  </div>
                </li>
              ))}
            </ol>

            <MechanicalSwitch
              tone="navy"
              reducedMotion={reduced}
              onClick={() => {
                const candidate = landmarks.find((l) => l.owner !== "biru" && l.state !== "locked");
                if (candidate) {
                  setLandmarks((prev) =>
                    prev.map((l) =>
                      l.id === candidate.id ? { ...l, owner: "biru", state: "protected", protectedSecs: 300 } : l,
                    ),
                  );
                } else {
                  setRivalExtra((n) => n + 1);
                }
              }}
            >
              <span>Simulasikan Overtake Peringkat (FLIP)</span>
              <span aria-hidden="true">▲</span>
            </MechanicalSwitch>
          </div>
        )}

        {/* ==================== Persistent FX Layer (Beams, Hex Burst, Cleanse Wave, GameFxOverlay) ==================== */}
        <div class="cf-fx-stage" aria-hidden="true">
          <div ref={cleanseWaveRef} class="cf-cleanse-wave" />

          {beams.length > 0 && (
            <svg class="cf-beam-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
              {beams.map((beam) => (
                <BeamPath key={beam.id} beam={beam} />
              ))}
            </svg>
          )}

          {hexBursts.map((burst) => (
            <HexShockwave key={burst.id} burst={burst} />
          ))}
        </div>
        <GameFxOverlay controller={fxController} />
      </main>

      {/* ==================== Persistent 3-Tab Dock ==================== */}
      <nav class="cf-dock" aria-label="Navigasi Claim the City">
        <button
          type="button"
          class="cf-dock-btn"
          aria-current={tab === "peta" ? "page" : undefined}
          onClick={() => setTab("peta")}
        >
          <span aria-hidden="true">⌖</span>
          <span>Peta</span>
        </button>
        <button
          ref={kartuTabRef}
          type="button"
          class="cf-dock-btn"
          aria-current={tab === "kartu" ? "page" : undefined}
          onClick={() => setTab("kartu")}
        >
          <span aria-hidden="true">▱</span>
          <span>Kartu</span>
          {offers.length > 0 && (
            <span class="cf-dock-stack" aria-label={`${offers.length} hadiah siap`}>
              {offers.length}
            </span>
          )}
          {openHandActive && (
            <span class="cf-dock-eye" data-augmented-ui="tl-clip br-clip border inlay" aria-hidden="true">
              ◉
            </span>
          )}
        </button>
        <button
          type="button"
          class="cf-dock-btn"
          aria-current={tab === "skor" ? "page" : undefined}
          onClick={() => setTab("skor")}
        >
          <span aria-hidden="true">▥</span>
          <span>Skor</span>
        </button>
      </nav>
    </div>
  );
}

/* ==================== Motion Sub-Effects (SVG Arc Beam + Hex Vault Shockwave) ==================== */

function BeamPath({ beam }: { beam: BeamFx }) {
  const pathRef = useRef<SVGPathElement>(null);
  const cx = (beam.fromX + beam.toX) / 2 + (beam.toX > 50 ? -12 : 12);
  const cy = Math.min(beam.fromY, beam.toY) - 10;
  const d = `M ${beam.fromX} ${beam.fromY} Q ${cx} ${cy} ${beam.toX} ${beam.toY}`;

  useEffect(() => {
    const path = pathRef.current;
    if (!path) return;
    const len = path.getTotalLength();
    path.style.strokeDasharray = `${len}`;
    path.style.strokeDashoffset = `${len}`;
    const ctrl = animate(
      path,
      { strokeDashoffset: [len, 0], opacity: [0.95, 1, 0] },
      { duration: 0.42, ease: motionEaseOut },
    );
    return () => ctrl.stop();
  }, [beam.id]);

  return (
    <path
      ref={pathRef}
      d={d}
      fill="none"
      stroke={beam.color}
      stroke-width="1.6"
      stroke-linecap="round"
    />
  );
}

function HexShockwave({ burst }: { burst: HexBurstFx }) {
  const ref = useRef<HTMLDivElement>(null);
  const isRing = burst.kind === "ring";
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ctrl = animate(
      el,
      isRing
        ? { scale: [0.55, 1.85], opacity: [0.9, 0] }
        : { scale: [0.4, 1.55], opacity: [0.95, 0], rotate: [0, 30] },
      { duration: 0.62, ease: motionEaseOut },
    );
    return () => ctrl.stop();
  }, [burst.id, isRing]);

  return isRing ? (
    <div
      ref={ref}
      class="cf-pin-ring-burst"
      style={{ left: `${burst.xPct}%`, top: `${burst.yPct}%` }}
    />
  ) : (
    <div
      ref={ref}
      class="cf-hex-burst"
      data-augmented-ui="all-hex border inlay"
      style={{ left: `${burst.xPct}%`, top: `${burst.yPct}%` }}
    />
  );
}
