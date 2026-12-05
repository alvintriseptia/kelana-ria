import { useEffect, useRef, useState } from "preact/hooks";
import "../ui/game-frames.css";
import { GameBottomSheet } from "../ui/GameBottomSheet";
import { RollingClock, RollingNumber } from "../ui/RollingNumber";
import blokMMap from "./blok-m-map.svg";
import parkIcon from "../assets/map-tokens/park.svg";
import landmarkIcon from "../assets/map-tokens/landmark.svg";
import stationIcon from "../assets/map-tokens/station.svg";
import pavilionIcon from "../assets/map-tokens/literasi-pavilion.svg";
import { useClaimChallengePreview, type ClaimScenario, type PreviewLandmark } from "./ClaimChallengePreview";

export type PrototypeGame = "claim" | "seek";
export type SeekRole = "seeker" | "hider";

export interface PrototypeConfig {
  game: PrototypeGame;
  claimScenario: ClaimScenario;
  seekRole: SeekRole;
  reducedMotion: boolean;
  xray: boolean;
  tickSignal: number;
  rivalClaimSignal: number;
  resetSignal: number;
}

interface TacticalCard {
  id: string;
  name: string;
  category: "power" | "defense" | "curse" | "time";
  categoryLabel: string;
  aug: string;
  glyph: string;
  effect: string;
}

const INITIAL_LANDMARKS: PreviewLandmark[] = [
  {
    id: "taman-literasi",
    name: "Taman Literasi",
    subtitle: "Taman Literasi Martha Christina Tiahahu · Blok M",
    x: 56,
    y: 44,
    icon: parkIcon,
    owner: "none",
    prompt: "Berapa jumlah lantai paviliun baca utama di sisi utara kolam?",
    choices: ["1 lantai", "2 lantai", "3 lantai"],
    answer: "2 lantai",
  },
  {
    id: "mrt-blok-m",
    name: "Stasiun MRT Blok M",
    subtitle: "Pintu Selatan · Jalur Transit",
    x: 53,
    y: 17,
    icon: stationIcon,
    owner: "hijau",
    prompt: "Apa warna penanda jalur pedestrian menuju plaza utama?",
    choices: ["Kuning", "Biru", "Merah"],
    answer: "Kuning",
  },
  {
    id: "m-bloc",
    name: "M Bloc Space",
    subtitle: "Jl. Panglima Polim No. 37",
    x: 20,
    y: 38,
    icon: pavilionIcon,
    owner: "none",
    prompt: "Gedung utama M Bloc Space dulunya merupakan rumah dinas instansi apa?",
    choices: ["Peruri", "Pos Indonesia", "PNRI"],
    answer: "Peruri",
  },
  {
    id: "blok-m-square",
    name: "Blok M Square",
    subtitle: "Pintu Melawai · Zona Kuliner",
    x: 84,
    y: 36,
    icon: landmarkIcon,
    owner: "hijau",
    prompt: "Di lantai mana sentra buku bekas legendaris Blok M Square berada?",
    choices: ["Basement", "Lantai 1", "Lantai 3"],
    answer: "Basement",
  },
];

const CLAIM_OFFER_CARDS: TacticalCard[] = [
  {
    id: "extra-draw",
    name: "Extra Draw",
    category: "power",
    categoryLabel: "POWER-UP",
    aug: "tl-clip br-clip border inlay",
    glyph: "✦",
    effect: "Tarik 1 kartu tambahan pada penemuan berikutnya, hingga 4 kartu.",
  },
  {
    id: "counter",
    name: "Counter",
    category: "defense",
    categoryLabel: "DEFENSE",
    aug: "bl-clip br-clip border inlay",
    glyph: "⬠",
    effect: "Akhiri efek Curse yang sedang memengaruhi tim kamu seketika.",
  },
];

const SEEK_OFFER_CARDS: TacticalCard[] = [
  {
    id: "time-bonus-15",
    name: "Bonus +15 Menit",
    category: "time",
    categoryLabel: "TIME BONUS",
    aug: "tr-clip bl-clip border inlay",
    glyph: "⧖",
    effect: "Menambah 15 menit pada catatan waktu bertahan Penyembunyi di akhir giliran.",
  },
  {
    id: "curse-detour",
    name: "Curse · Jalur Memutar",
    category: "curse",
    categoryLabel: "CURSE",
    aug: "tl-clip tr-clip bl-clip br-clip border inlay",
    glyph: "▲",
    effect: "Pencari wajib check-in 1 halte tambahan sebelum bertanya lagi.",
  },
];

const INITIAL_CLAIM_HAND: TacticalCard[] = [
  {
    id: "shield-1",
    name: "Perisai Klaim",
    category: "defense",
    categoryLabel: "DEFENSE",
    aug: "bl-clip br-clip border inlay",
    glyph: "⬠",
    effect: "Lindungi 1 landmark milik tim selama 10 menit dari perebutan lawan.",
  },
  {
    id: "fog-1",
    name: "Kabut Kota",
    category: "curse",
    categoryLabel: "CURSE",
    aug: "tl-clip tr-clip bl-clip br-clip border inlay",
    glyph: "▲",
    effect: "Sembunyikan pergerakan tim kamu dari radar lawan selama 5 menit.",
  },
];

const SEEK_STATIONS = [
  { id: "csw", name: "CSW-ASEAN", x: 56, y: 17 },
  { id: "kejagung", name: "Halte Kejaksaan Agung", x: 53, y: 40 },
  { id: "blok-m", name: "Terminal Blok M", x: 24, y: 46 },
];

export function GameplayPrototype({ config }: { config: PrototypeConfig }) {
  useEffect(() => {
    document.body.dataset.xray = String(config.xray);
  }, [config.xray]);

  return config.game === "claim" ? (
    <ClaimPrototype key={config.claimScenario} config={config} />
  ) : (
    <SeekPrototype config={config} />
  );
}

/* ==================== CLAIM THE CITY PROTOTYPE ==================== */

function ClaimPrototype({ config }: { config: PrototypeConfig }) {
  const animated = !config.reducedMotion;
  const [tab, setTab] = useState<"peta" | "kartu" | "skor">("peta");
  const [roundSecs, setRoundSecs] = useState(7060); // 01:57:40
  const [offerSecs, setOfferSecs] = useState(58);
  const [landmarks, setLandmarks] = useState<PreviewLandmark[]>(INITIAL_LANDMARKS);
  const [selectedId, setSelectedId] = useState<string>("taman-literasi");

  const [pendingOffer, setPendingOffer] = useState(false);
  const [rewardLandmarkId, setRewardLandmarkId] = useState("taman-literasi");
  const [selectedOfferId, setSelectedOfferId] = useState<string>("extra-draw");
  const cardsTab = useRef<HTMLButtonElement>(null);
  const [hand, setHand] = useState<TacticalCard[]>(INITIAL_CLAIM_HAND);
  const [inspectedCard, setInspectedCard] = useState<TacticalCard | null>(null);
  const [activeNotice, setActiveNotice] = useState<string | null>(null);

  const [rivalExtra, setRivalExtra] = useState(0);
  const [showPostGame, setShowPostGame] = useState(false);
  const challenge = useClaimChallengePreview({
    scenario: config.claimScenario, roundSeconds: roundSecs, reducedMotion: config.reducedMotion,
    onConfirmed: (id, acquired) => {
      if (acquired) setLandmarks(previous => previous.map(point => point.id === id ? { ...point, owner: "biru" } : point));
      setRewardLandmarkId(id);
      setPendingOffer(true);
      setOfferSecs(60);
    },
  });

  // Reset when Lab Reset button is clicked
  useEffect(() => {
    if (config.resetSignal === 0) return;
    setTab("peta");
    setRoundSecs(7060);
    setOfferSecs(58);
    setLandmarks(INITIAL_LANDMARKS);
    setSelectedId("taman-literasi");
    challenge.reset();
    setPendingOffer(false);
    setRewardLandmarkId("taman-literasi");
    setSelectedOfferId("extra-draw");
    setHand(INITIAL_CLAIM_HAND);
    setInspectedCard(null);
    setActiveNotice(null);
    setRivalExtra(0);
    setShowPostGame(false);
  }, [config.resetSignal]);

  // Simulate rival claim from Lab
  useEffect(() => {
    if (config.rivalClaimSignal === 0) return;
    setRivalExtra((n) => n + 1);
  }, [config.rivalClaimSignal]);

  // Jump clock from Lab
  useEffect(() => {
    if (config.tickSignal === 0) return;
    setRoundSecs((s) => Math.max(0, s - 60));
    setOfferSecs((s) => Math.max(0, s - 10));
  }, [config.tickSignal]);

  // Live 1s countdown
  useEffect(() => {
    const id = window.setInterval(() => {
      setRoundSecs((s) => (s > 0 ? s - 1 : 0));
      setOfferSecs((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const ownOwned = landmarks.filter((l) => l.owner === "biru").length;
  const greenOwned = landmarks.filter((l) => l.owner === "hijau").length + rivalExtra;
  const teams = [
    { id: "hijau", name: "Tim Hijau", color: "#104a40", emblem: "H", owned: greenOwned, discoveries: greenOwned + 1 },
    { id: "biru", name: "Tim Biru", color: "#1c4888", emblem: "B", owned: ownOwned, discoveries: ownOwned + 1 },
    { id: "emas", name: "Tim Emas", color: "#9c6d00", emblem: "E", owned: 1, discoveries: 2 },
  ].sort((a, b) => b.owned - a.owned || b.discoveries - a.discoveries);

  const ownRank = teams.findIndex((t) => t.id === "biru") + 1;
  const selectedLandmark = landmarks.find((l) => l.id === selectedId) ?? landmarks[0];
  const rewardLandmark = landmarks.find(point => point.id === rewardLandmarkId);
  const activeLandmarkId = challenge.activeId;

  function selectPin(id: string) {
    setSelectedId(id);
    challenge.open();
  }

  function saveRewardOffer() {
    const chosen = CLAIM_OFFER_CARDS.find((c) => c.id === selectedOfferId);
    if (!chosen) return;
    setHand((prev) => [...prev.slice(0, 4), { ...chosen, id: `${chosen.id}-${Date.now()}` }]);
    setPendingOffer(false);
    setActiveNotice(`${chosen.name} tersimpan ke tangan tim.`);
  }

  function useInspectedCard() {
    if (!inspectedCard) return;
    setHand((prev) => prev.filter((c) => c.id !== inspectedCard.id));
    setActiveNotice(`${inspectedCard.name} diaktifkan untuk Tim Biru.`);
    setInspectedCard(null);
  }

  return (
    <div class="phone-app" data-xray={config.xray}>
      <header class="game-head game-head--claim">
        <div class="game-head-id">
          <div class="xray-tag" data-lib="augmented-ui">
            <span
              class="kr-aug-role kr-aug-role--claim"
              data-augmented-ui="tl-clip br-clip border inlay"
              aria-hidden="true"
            >
              ◆
            </span>
          </div>
          <div>
            <h1>Rediscover Blok M</h1>
            <p class="game-head-sub">Claim the City · Tim Biru</p>
          </div>
        </div>
        <div class="xray-tag" data-lib="augmented-ui">
          <span
            class="kr-aug-pill"
            data-augmented-ui="tl-clip br-clip border inlay"
          >
            {config.claimScenario === "member" ? "Anggota" : "Kapten"}
          </span>
        </div>
      </header>

      <section class="claim-strip" aria-label="Status ronde">
        <div class="claim-metric xray-tag" data-lib="number-flow">
          <div class="claim-metric-val">
            <RollingClock seconds={roundSecs} showHours animated={animated} ariaLabel="Sisa ronde" />
          </div>
          <small>Sisa ronde</small>
        </div>
        <div class="claim-metric xray-tag" data-lib="number-flow">
          <div class="claim-metric-val">
            <RollingNumber value={ownRank} prefix="#" animated={animated} ariaLabel="Peringkat tim" />
          </div>
          <small>Peringkat</small>
        </div>
        <div class="claim-metric xray-tag" data-lib="number-flow">
          <div class="claim-metric-val">
            <RollingNumber value={ownOwned} animated={animated} ariaLabel="Landmark dikuasai" />
          </div>
          <small>Landmark dikuasai</small>
        </div>
      </section>

      <main class="game-main">
        {tab === "peta" && challenge.queuePanel}
        {config.claimScenario === "list" ? (
          <div class="tab-scroll preview-claim-list" hidden={tab !== "peta"}>
            <h2>Daftar landmark</h2>
            <p>Peta belum dapat dibuka. Pilih landmark dari daftar.</p>
            {landmarks.map(point => <button type="button" class="quiet-btn" key={point.id}
              onClick={() => selectPin(point.id)}><img src={point.icon} alt="" />{point.name}</button>)}
            {activeLandmarkId && <button type="button" class="quiet-btn" onClick={() => selectPin(activeLandmarkId)}>
              Lanjutkan tantangan
            </button>}
          </div>
        ) : (
          <div class="map-canvas preview-claim-map" hidden={tab !== "peta"}>
            <img class="map-img" src={blokMMap} alt="Peta Blok M" />
            <span class="map-chip">Blok M</span>
            <span class="map-attr">© OpenStreetMap contributors</span>

            {landmarks.map((lm) => {
              const selected = lm.id === selectedLandmark.id;
              return (
                <button
                  key={lm.id}
                  type="button"
                  class="map-pin"
                  style={{ left: `${lm.x}%`, top: `${lm.y}%` }}
                  data-selected={selected}
                  data-owner={lm.owner}
                  aria-label={`${lm.name} (${lm.owner === "none" ? "Belum dikuasai" : "Dikuasai tim " + lm.owner})`}
                  onClick={() => selectPin(lm.id)}
                >
                  {selected && <span class="map-pin-label">{lm.name}</span>}
                  <img src={lm.icon} alt="" />
                  {lm.owner !== "none" && (
                    <span class="map-pin-badge" aria-hidden="true">
                      {lm.owner === "biru" ? "✓" : "H"}
                    </span>
                  )}
                </button>
              );
            })}

            {activeLandmarkId && (
              <div class="map-open-hint">
                <button type="button" class="kr-aug-btn-wrap" onClick={() => selectPin(activeLandmarkId)}>
                  <span class="kr-aug-cta" data-augmented-ui="tl-clip br-clip border inlay">
                    Lanjutkan tantangan <span aria-hidden="true">›</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {tab === "kartu" && (
          <div class="tab-scroll">
            {activeNotice && (
              <div class="kr-aug-notice" data-augmented-ui="tr-clip bl-clip border inlay" role="status">
                <strong style={{ fontSize: "0.82rem" }}>{activeNotice}</strong>
              </div>
            )}

            {pendingOffer && (
              <section style={{ display: "grid", gap: "10px" }} aria-label="Penawaran hadiah">
                <div class="section-head">
                  <h2>Kartu tim</h2>
                  <span class="timer-pill xray-tag" data-lib="number-flow">
                    <RollingClock seconds={offerSecs} animated={animated} ariaLabel="Sisa waktu memilih hadiah" />
                    <span>tersisa</span>
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--kr-muted)" }}>
                  {rewardLandmark?.name} · 2 kartu ditarik · Simpan hingga 1 (bentuk sudut membedakan kategori)
                </p>
                <div class="card-grid">
                  {CLAIM_OFFER_CARDS.map((card) => {
                    const chosen = selectedOfferId === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        class="card-btn"
                        aria-pressed={chosen}
                        onClick={() => setSelectedOfferId(card.id)}
                      >
                        <div
                          class="kr-aug-card xray-tag"
                          data-augmented-ui={card.aug}
                          data-category={card.category}
                          data-selected={chosen}
                          data-lib="augmented-ui"
                        >
                          <div class="card-top" data-category={card.category}>
                            <span class="card-cat">{card.categoryLabel}</span>
                            <span class="card-glyph" aria-hidden="true">{card.glyph}</span>
                          </div>
                          <div class="card-body">
                            <strong>{card.name}</strong>
                            <p>{card.effect}</p>
                            <span class="card-foot">{chosen ? "✓ Dipilih" : "Pilih kartu"}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div class="sheet-actions">
                  <button type="button" class="kr-aug-btn-wrap" onClick={saveRewardOffer}>
                    <span class="kr-aug-cta" data-augmented-ui="tl-clip br-clip border inlay">
                      <span>Simpan pilihan</span>
                      <span aria-hidden="true">›</span>
                    </span>
                  </button>
                  <button type="button" class="quiet-btn" onClick={() => setPendingOffer(false)}>
                    Lewati
                  </button>
                </div>
              </section>
            )}

            <section style={{ display: "grid", gap: "8px" }} aria-label="Tangan tim">
              <div class="section-head">
                <h2 style={{ fontSize: "1.35rem" }}>Tangan tim</h2>
                <span class="count-pill xray-tag" data-lib="number-flow">
                  <RollingNumber value={hand.length} animated={animated} />
                  <span>/ 5</span>
                </span>
              </div>
              <div class="hand-slots" aria-hidden="true">
                {[0, 1, 2, 3, 4].map((slot) => (
                  <span key={slot} class={`hand-slot${slot < hand.length ? " hand-slot--filled" : ""}`}>
                    {slot < hand.length ? "◆" : "·"}
                  </span>
                ))}
              </div>
              <div class="card-grid">
                {hand.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    class="card-btn"
                    onClick={() => setInspectedCard(card)}
                  >
                    <div
                      class="kr-aug-card"
                      data-augmented-ui={card.aug}
                      data-category={card.category}
                    >
                      <div class="card-top" data-category={card.category}>
                        <span class="card-cat">{card.categoryLabel}</span>
                        <span class="card-glyph" aria-hidden="true">{card.glyph}</span>
                      </div>
                      <div class="card-body">
                        <strong>{card.name}</strong>
                        <p>{card.effect}</p>
                        <span class="card-foot">Periksa ›</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>

            <GameBottomSheet
              open={inspectedCard !== null}
              ariaLabel={inspectedCard ? `Periksa ${inspectedCard.name}` : "Periksa kartu"}
              maxHeight="min(64dvh, 500px)"
              peekMapInteractive={false}
              reducedMotion={config.reducedMotion}
              accentColor="#104a40"
              dockOffsetPx={64}
              onClose={() => setInspectedCard(null)}
            >
              {inspectedCard && (
                <div class="sheet-stack">
                  <div class="sheet-head">
                    <div>
                      <small style={{ fontWeight: 800, color: "var(--kr-forest)" }}>
                        {inspectedCard.categoryLabel}
                      </small>
                      <h2>Gunakan {inspectedCard.name}?</h2>
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: "0.86rem", lineHeight: 1.4 }}>{inspectedCard.effect}</p>
                  <div class="kr-aug-notice kr-aug-notice--info" data-augmented-ui="tr-clip bl-clip border inlay">
                    <strong style={{ fontSize: "0.78rem" }}>Biaya · 1 {inspectedCard.name}</strong>
                    <div style={{ fontSize: "0.74rem" }}>Kartu keluar dari tangan tim saat pemakaian dikonfirmasi.</div>
                  </div>
                  <div class="sheet-actions">
                    <button type="button" class="kr-aug-btn-wrap" onClick={useInspectedCard}>
                      <span class="kr-aug-cta" data-augmented-ui="tl-clip br-clip border inlay">
                        <span>Gunakan 1 {inspectedCard.name}</span>
                        <span aria-hidden="true">›</span>
                      </span>
                    </button>
                    <button type="button" class="quiet-btn" onClick={() => setInspectedCard(null)}>
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </GameBottomSheet>
          </div>
        )}

        {tab === "skor" && (
          <div class="tab-scroll">
            <div class="section-head">
              <h2>Klasemen</h2>
              <button
                type="button"
                class="quiet-btn"
                style={{ minHeight: "36px", padding: "5px 10px", fontSize: "0.76rem" }}
                aria-pressed={showPostGame}
                onClick={() => setShowPostGame((v) => !v)}
              >
                {showPostGame ? "Sembunyikan hero hasil" : "Pratinjau hero hasil"}
              </button>
            </div>

            {showPostGame && (
              <div
                class="kr-aug-hero xray-tag"
                data-augmented-ui="tl-clip br-clip border inlay"
                data-lib="augmented-ui"
              >
                <small style={{ color: "#d9f181", fontWeight: 800, letterSpacing: "0.08em" }}>
                  HASIL AKHIR · REDISCOVER BLOK M
                </small>
                <div style={{ fontFamily: '"Barlow Condensed", sans-serif', fontStyle: "italic", fontWeight: 800, fontSize: "1.9rem", marginTop: "4px" }}>
                  {teams[0].name} memimpin papan kota!
                </div>
                <p style={{ margin: "4px 0 0", fontSize: "0.78rem", opacity: 0.9 }}>
                  {teams[0].owned} landmark dikuasai · {teams[0].discoveries} penemuan unik tercatat.
                </p>
              </div>
            )}

            <ol class="standings-list">
              {teams.map((team, idx) => (
                <li
                  key={team.id}
                  class={`standing-row${team.id === "biru" ? " standing-row--own" : ""}`}
                >
                  <span class="standing-rank xray-tag" data-lib="number-flow">
                    <RollingNumber value={idx + 1} prefix="#" animated={animated} />
                  </span>
                  <span
                    class="kr-aug-emblem xray-tag"
                    data-augmented-ui="bl-clip br-clip border inlay"
                    data-lib="augmented-ui"
                    style={{ "--team-color": team.color }}
                    aria-hidden="true"
                  >
                    {team.emblem}
                  </span>
                  <div>
                    <strong style={{ display: "block", fontSize: "0.92rem" }}>{team.name}</strong>
                    <small style={{ color: "var(--kr-muted)", fontSize: "0.74rem" }}>
                      {team.id === "biru" ? "Tim kamu" : "Tim lawan"}
                    </small>
                  </div>
                  <div class="standing-score xray-tag" data-lib="number-flow">
                    <strong>
                      <RollingNumber value={team.owned} animated={animated} />
                      <span>landmark</span>
                    </strong>
                    <span>{team.discoveries} penemuan</span>
                  </div>
                </li>
              ))}
            </ol>

            <button
              type="button"
              class="kr-aug-btn-wrap"
              onClick={() => {
                const unclaimed = landmarks.find((l) => l.owner !== "biru");
                if (unclaimed) {
                  setLandmarks((prev) =>
                    prev.map((l) => (l.id === unclaimed.id ? { ...l, owner: "biru" } : l)),
                  );
                }
              }}
            >
              <span class="kr-aug-cta kr-aug-cta--navy" data-augmented-ui="tl-clip br-clip border inlay">
                <span>Simulasikan +1 klaim Tim Biru</span>
                <span aria-hidden="true">+1</span>
              </span>
            </button>
          </div>
        )}
      </main>

      <nav class="game-dock" aria-label="Navigasi Claim the City">
        <button
          type="button"
          class="dock-btn"
          aria-current={tab === "peta" ? "page" : undefined}
          onClick={() => setTab("peta")}
        >
          Peta
        </button>
        <button
          type="button"
          class="dock-btn"
          aria-current={tab === "kartu" ? "page" : undefined}
          ref={cardsTab}
          onClick={() => setTab("kartu")}
        >
          <span>Kartu</span>
          {pendingOffer && (
            <span class="count-pill" style={{ padding: "1px 6px", fontSize: "0.7rem", borderColor: "currentColor", background: "transparent", color: "inherit" }}>
              · 1
            </span>
          )}
        </button>
        <button
          type="button"
          class="dock-btn"
          aria-current={tab === "skor" ? "page" : undefined}
          onClick={() => setTab("skor")}
        >
          Skor
        </button>
      </nav>
      {challenge.screen(selectedLandmark, pendingOffer && offerSecs > 0 && rewardLandmarkId === selectedId ? () => {
        setTab("kartu");
        requestAnimationFrame(() => cardsTab.current?.focus());
      } : undefined)}
    </div>
  );
}

/* ==================== HIDE & SEEK PROTOTYPE ==================== */

function SeekPrototype({ config }: { config: PrototypeConfig }) {
  const animated = !config.reducedMotion;
  const isHider = config.seekRole === "hider";

  const [clockSecs, setClockSecs] = useState(3440); // 57:20
  const [answerSecs, setAnswerSecs] = useState(156); // 02:36
  const [dockPanel, setDockPanel] = useState<"action" | "kartu" | "riwayat" | "titik">("action");
  const [sheetOpen, setSheetOpen] = useState(true);

  // Seeker radar state
  const [radarRadius, setRadarRadius] = useState<300 | 500 | 800>(500);
  const [radarConfirmed, setRadarConfirmed] = useState(false);

  // Hider answer + private reward state
  const [hiderChoice, setHiderChoice] = useState<"in" | "out" | null>(null);
  const [hiderAnswered, setHiderAnswered] = useState(false);
  const [hiderOfferOpen, setHiderOfferOpen] = useState(false);
  const [hiderPickedOffer, setHiderPickedOffer] = useState<string>("time-bonus-15");
  const [hiderHand, setHiderHand] = useState<TacticalCard[]>([]);
  const [selectedStation, setSelectedStation] = useState("kejagung");

  useEffect(() => {
    setDockPanel("action");
    setSheetOpen(true);
  }, [config.seekRole]);

  useEffect(() => {
    if (config.resetSignal === 0) return;
    setClockSecs(3440);
    setAnswerSecs(156);
    setDockPanel("action");
    setSheetOpen(true);
    setRadarRadius(500);
    setRadarConfirmed(false);
    setHiderChoice(null);
    setHiderAnswered(false);
    setHiderOfferOpen(false);
    setHiderHand([]);
  }, [config.resetSignal]);

  useEffect(() => {
    if (config.tickSignal === 0) return;
    setClockSecs((s) => Math.max(0, s - 60));
    setAnswerSecs((s) => Math.max(0, s - 15));
  }, [config.tickSignal]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockSecs((s) => (s > 0 ? s - 1 : 0));
      setAnswerSecs((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const radarVisualRadius = radarRadius === 300 ? 74 : radarRadius === 500 ? 112 : 148;

  function confirmHiderAnswer() {
    if (!hiderChoice) return;
    setHiderAnswered(true);
    setHiderOfferOpen(true);
  }

  function saveHiderCard() {
    const card = SEEK_OFFER_CARDS.find((c) => c.id === hiderPickedOffer);
    if (!card) return;
    setHiderHand((prev) => [...prev, { ...card, id: `${card.id}-${Date.now()}` }]);
    setHiderOfferOpen(false);
  }

  const showMap = dockPanel === "action" || dockPanel === "titik";

  return (
    <div class="phone-app phone-app--seek" data-xray={config.xray}>
      <header class={`game-head ${isHider ? "game-head--hider" : "game-head--seeker"}`}>
        <div class="game-head-id">
          <div class="xray-tag" data-lib="augmented-ui">
            <span
              class={`kr-aug-role ${isHider ? "kr-aug-role--hider" : "kr-aug-role--seeker"}`}
              data-augmented-ui={isHider ? "tl-clip tr-clip bl-clip br-clip border inlay" : "tr-clip bl-clip border inlay"}
              aria-hidden="true"
            >
              {isHider ? "◆" : "◎"}
            </span>
          </div>
          <div>
            <h1>{isHider ? "Penyembunyi" : "Pencari"}</h1>
            <p class="game-head-sub">Pencarian · Giliran 1 dari 2</p>
          </div>
        </div>
        <div class="game-head-clock xray-tag" data-lib="number-flow">
          <div class="game-head-clock-num">
            <RollingClock seconds={clockSecs} animated={animated} ariaLabel="Sisa waktu pencarian" />
          </div>
          <small>Sisa pencarian</small>
        </div>
      </header>

      <div class={`seek-band ${isHider ? "seek-band--hider" : "seek-band--seeker"}`}>
        <strong>Jakarta Selatan Starter</strong>
        <span>Hide &amp; Seek</span>
      </div>

      <main class="game-main">
        {showMap && (
          <div class="map-canvas">
            <img class="map-img" src={blokMMap} alt="Peta Jakarta Selatan Starter" />
            <span class="map-chip">
              {isHider
                ? "Zona sembunyi · privat"
                : radarConfirmed
                  ? "Radar terkonfirmasi"
                  : "Pratinjau Radar"}
            </span>
            <span class="map-attr">© OpenStreetMap contributors</span>

            <svg class="radar-svg" viewBox="0 0 390 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              {isHider ? (
                <circle
                  cx="206"
                  cy="168"
                  r="92"
                  fill="rgba(16, 74, 64, 0.16)"
                  stroke="#104a40"
                  stroke-width="2.5"
                />
              ) : (
                <>
                  {radarConfirmed && (
                    <defs>
                      <mask id="radar-cutout">
                        <rect width="390" height="420" fill="white" />
                        <circle cx="206" cy="168" r={radarVisualRadius} fill="black" />
                      </mask>
                    </defs>
                  )}
                  {radarConfirmed && (
                    <rect
                      width="390"
                      height="420"
                      fill="rgba(20, 34, 59, 0.18)"
                      mask="url(#radar-cutout)"
                    />
                  )}
                  <circle
                    cx="206"
                    cy="168"
                    r={radarVisualRadius}
                    fill={radarConfirmed ? "rgba(16, 74, 64, 0.12)" : "rgba(28, 72, 136, 0.09)"}
                    stroke={radarConfirmed ? "#104a40" : "#1c4888"}
                    stroke-width="3"
                    stroke-dasharray={radarConfirmed ? undefined : "8 6"}
                  />
                </>
              )}
            </svg>

            {SEEK_STATIONS.map((st) => (
              <button
                key={st.id}
                type="button"
                class="map-pin"
                style={{ left: `${st.x}%`, top: `${st.y}%` }}
                data-selected={selectedStation === st.id}
                aria-label={st.name}
                onClick={() => {
                  setSelectedStation(st.id);
                  setSheetOpen(true);
                }}
              >
                <span class="map-pin-label">{st.name}</span>
                <img src={stationIcon} alt="" />
              </button>
            ))}

            {!sheetOpen && (
              <div class="map-open-hint">
                <button type="button" class="kr-aug-btn-wrap" onClick={() => setSheetOpen(true)}>
                  <span
                    class={`kr-aug-cta ${isHider ? "kr-aug-cta--forest" : ""}`}
                    data-augmented-ui="tl-clip br-clip border inlay"
                  >
                    <span>{isHider ? "Buka pertanyaan masuk" : "Buka panel Radar"}</span>
                    <span aria-hidden="true">↑</span>
                  </span>
                </button>
              </div>
            )}

            <GameBottomSheet
              open={sheetOpen}
              ariaLabel={isHider ? "Panel Penyembunyi" : "Panel Pencari"}
              maxHeight="min(48dvh, 420px)"
              peekMapInteractive={true}
              reducedMotion={config.reducedMotion}
              accentColor={isHider ? "#104a40" : "#122b56"}
              dockOffsetPx={64}
              onClose={() => setSheetOpen(false)}
            >
              {!isHider ? (
                <div class="sheet-stack xray-tag" data-lib="GameBottomSheet">
                  <div class="sheet-head">
                    <div>
                      <h2>{radarConfirmed ? `Di dalam radius ${radarRadius} m` : "Tinjau Radar"}</h2>
                      <p class="sheet-sub">
                        {radarConfirmed
                          ? "Jawaban diterima · Area di luar lingkaran tersisih."
                          : "Ubah radius di bawah — garis putus-putus peta berubah langsung."}
                      </p>
                    </div>
                    <span class="count-pill xray-tag" data-lib="number-flow">
                      <RollingNumber value={radarRadius} suffix=" m" animated={animated} />
                    </span>
                  </div>

                  {!radarConfirmed ? (
                    <>
                      <div class="choice-row" role="group" aria-label="Pilih radius Radar">
                        {([300, 500, 800] as const).map((radius) => (
                          <button
                            key={radius}
                            type="button"
                            class="quiet-btn"
                            aria-pressed={radarRadius === radius}
                            onClick={() => setRadarRadius(radius)}
                          >
                            {radius} m
                          </button>
                        ))}
                      </div>
                      <div class="sheet-actions">
                        <button
                          type="button"
                          class="kr-aug-btn-wrap xray-tag"
                          data-lib="augmented-ui"
                          onClick={() => setRadarConfirmed(true)}
                        >
                          <span class="kr-aug-cta" data-augmented-ui="tl-clip br-clip border inlay">
                            <span>Kirim pertanyaan</span>
                            <span aria-hidden="true">›</span>
                          </span>
                        </button>
                        <button type="button" class="quiet-btn" onClick={() => setSheetOpen(false)}>
                          Lihat peta
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div class="kr-aug-notice" data-augmented-ui="tr-clip bl-clip border inlay">
                        <strong style={{ display: "block", fontSize: "0.82rem" }}>Jawaban Radar diterima</strong>
                        <span style={{ fontSize: "0.76rem" }}>
                          Lanjutkan pencarian di dalam lingkaran {radarRadius} m.
                        </span>
                      </div>
                      <div class="sheet-actions">
                        <button
                          type="button"
                          class="kr-aug-btn-wrap"
                          onClick={() => setRadarConfirmed(false)}
                        >
                          <span class="kr-aug-cta" data-augmented-ui="tl-clip br-clip border inlay">
                            <span>Tanya Radar lagi</span>
                            <span aria-hidden="true">›</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          class="quiet-btn"
                          onClick={() => {
                            setSheetOpen(false);
                            setDockPanel("riwayat");
                          }}
                        >
                          Riwayat
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div class="sheet-stack xray-tag" data-lib="GameBottomSheet">
                  <div class="sheet-head">
                    <div>
                      <h2>Jawab Radar {radarRadius} m</h2>
                      <p class="sheet-sub">Acuan GPS pencari · Geser ke bawah untuk cek zona privatmu.</p>
                    </div>
                  </div>

                  <div
                    class="kr-aug-notice kr-aug-notice--urgent xray-tag"
                    data-augmented-ui="tr-clip bl-clip border inlay"
                    data-lib="number-flow"
                    style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
                  >
                    <strong style={{ fontSize: "0.8rem" }}>Waktu menjawab</strong>
                    <RollingClock
                      seconds={answerSecs}
                      animated={animated}
                      ariaLabel="Waktu menjawab"
                      className="claim-metric-val"
                    />
                  </div>

                  {!hiderAnswered ? (
                    <>
                      <p style={{ margin: 0, fontSize: "0.84rem" }}>
                        Apakah titik sembunyimu berada di dalam radius {radarRadius} m?
                      </p>
                      <div class="choice-row choice-row--2" role="group" aria-label="Jawaban Radar">
                        <button
                          type="button"
                          class="quiet-btn"
                          aria-pressed={hiderChoice === "in"}
                          onClick={() => setHiderChoice("in")}
                        >
                          Di dalam
                        </button>
                        <button
                          type="button"
                          class="quiet-btn"
                          aria-pressed={hiderChoice === "out"}
                          onClick={() => setHiderChoice("out")}
                        >
                          Di luar
                        </button>
                      </div>
                      <button
                        type="button"
                        class="kr-aug-btn-wrap"
                        disabled={!hiderChoice}
                        onClick={confirmHiderAnswer}
                      >
                        <span class="kr-aug-cta kr-aug-cta--forest" data-augmented-ui="tl-clip br-clip border inlay">
                          <span>Kirim jawaban &amp; ambil 2 kartu</span>
                          <span aria-hidden="true">›</span>
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <div class="kr-aug-notice" data-augmented-ui="tr-clip bl-clip border inlay">
                        <strong style={{ display: "block", fontSize: "0.82rem" }}>
                          Jawaban ({hiderChoice === "in" ? "Di dalam" : "Di luar"}) terkirim
                        </strong>
                        <span style={{ fontSize: "0.76rem" }}>
                          Penawaran 2 kartu privat terbuka di tab Kartu.
                        </span>
                      </div>
                      <button
                        type="button"
                        class="kr-aug-btn-wrap"
                        onClick={() => {
                          setSheetOpen(false);
                          setDockPanel("kartu");
                        }}
                      >
                        <span class="kr-aug-cta" data-augmented-ui="tl-clip br-clip border inlay">
                          <span>Pilih kartu hadiah di Kartu</span>
                          <span aria-hidden="true">›</span>
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </GameBottomSheet>
          </div>
        )}

        {/* Strictly enforce hidden-information boundary: Hider cards only mount for Hider */}
        {dockPanel === "kartu" && isHider && (
          <div class="tab-scroll">
            <div class="section-head">
              <h2>Kartu Penyembunyi</h2>
              <span class="count-pill xray-tag" data-lib="number-flow">
                <RollingNumber value={hiderHand.length} animated={animated} />
                <span>/ 6</span>
              </span>
            </div>

            {hiderOfferOpen && (
              <section style={{ display: "grid", gap: "10px" }}>
                <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--kr-muted)" }}>
                  Ambil 2 · Simpan 1 kartu privat (Time Bonus vs Curse dibedakan bentuk potongan sudut)
                </p>
                <div class="card-grid">
                  {SEEK_OFFER_CARDS.map((card) => {
                    const chosen = hiderPickedOffer === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        class="card-btn"
                        aria-pressed={chosen}
                        onClick={() => setHiderPickedOffer(card.id)}
                      >
                        <div
                          class="kr-aug-card xray-tag"
                          data-augmented-ui={card.aug}
                          data-category={card.category}
                          data-selected={chosen}
                          data-lib="augmented-ui"
                        >
                          <div class="card-top" data-category={card.category}>
                            <span class="card-cat">{card.categoryLabel}</span>
                            <span class="card-glyph" aria-hidden="true">{card.glyph}</span>
                          </div>
                          <div class="card-body">
                            <strong>{card.name}</strong>
                            <p>{card.effect}</p>
                            <span class="card-foot">{chosen ? "✓ Dipilih" : "Pilih kartu"}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <button type="button" class="kr-aug-btn-wrap" onClick={saveHiderCard}>
                  <span class="kr-aug-cta kr-aug-cta--forest" data-augmented-ui="tl-clip br-clip border inlay">
                    <span>Simpan 1/1 kartu</span>
                    <span aria-hidden="true">›</span>
                  </span>
                </button>
              </section>
            )}

            {hiderHand.length === 0 && !hiderOfferOpen ? (
              <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--kr-muted)" }}>
                Jawab pertanyaan Radar di tab Jawab untuk menarik 2 kartu hadiah privat.
              </p>
            ) : (
              <div class="card-grid">
                {hiderHand.map((card) => (
                  <div
                    key={card.id}
                    class="kr-aug-card"
                    data-augmented-ui={card.aug}
                    data-category={card.category}
                  >
                    <div class="card-top" data-category={card.category}>
                      <span class="card-cat">{card.categoryLabel}</span>
                      <span class="card-glyph" aria-hidden="true">{card.glyph}</span>
                    </div>
                    <div class="card-body">
                      <strong>{card.name}</strong>
                      <p>{card.effect}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {dockPanel === "riwayat" && (
          <div class="tab-scroll">
            <div class="section-head">
              <h2>Riwayat Petunjuk</h2>
            </div>
            <ul class="history-list">
              <li class="history-item">
                <span>
                  <strong>Radar {radarRadius} m</strong> · Acuan GPS Pencari
                </span>
                <span style={{ fontWeight: 800, color: "var(--kr-forest)" }}>
                  {radarConfirmed || hiderAnswered ? "Di dalam" : "Menunggu"}
                </span>
              </li>
              <li class="history-item">
                <span>
                  <strong>Awal sembunyi</strong> · Mulai dari CSW-ASEAN
                </span>
                <span style={{ color: "var(--kr-muted)" }}>Selesai</span>
              </li>
            </ul>
          </div>
        )}
      </main>

      <nav class="game-dock" aria-label="Navigasi Hide and Seek">
        <button
          type="button"
          class={`dock-btn${isHider ? " dock-btn--hider" : ""}`}
          aria-current={dockPanel === "action" ? "page" : undefined}
          onClick={() => {
            setDockPanel("action");
            setSheetOpen(true);
          }}
        >
          {isHider ? "Jawab" : "Tanya"}
        </button>
        {isHider && (
          <button
            type="button"
            class="dock-btn dock-btn--hider"
            aria-current={dockPanel === "kartu" ? "page" : undefined}
            onClick={() => {
              setSheetOpen(false);
              setDockPanel("kartu");
            }}
          >
            <span>Kartu</span>
            <RollingNumber value={hiderHand.length} animated={animated} />
          </button>
        )}
        <button
          type="button"
          class={`dock-btn${isHider ? " dock-btn--hider" : ""}`}
          aria-current={dockPanel === "riwayat" ? "page" : undefined}
          onClick={() => {
            setSheetOpen(false);
            setDockPanel("riwayat");
          }}
        >
          Riwayat
        </button>
        <button
          type="button"
          class={`dock-btn${isHider ? " dock-btn--hider" : ""}`}
          aria-current={dockPanel === "titik" ? "page" : undefined}
          onClick={() => {
            setDockPanel("titik");
            setSheetOpen(false);
          }}
        >
          Titik
        </button>
      </nav>
    </div>
  );
}
