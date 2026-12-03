import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { mountPreact } from "../ui/mount";
import { createGameFxController } from "../game-fx-overlay";
import { ExperienceBoard, LandmarkDirectory } from "../experience/ExperienceBoard";
import { ClaimExperience, type Destination, type ExperienceNotice, type MissionState } from "../experience/ClaimExperience";
import { ExperienceCards } from "../experience/ExperienceCards";
import { labMap } from "./city";
import { createLabCues } from "./cues";
import {
  answerOutcome, camera, claimEvent, landmarkFixture, missionId, missionStates,
  observation, origin, ownId, teamFixture,
} from "./fixtures";
import { previews } from "./registry";
import { useEntryPreview } from "./entry-fixture";
import { useResultPreview } from "./result-fixture";
import { activateShield, createRewardFixture, expireReward, settleReward, type LabRewards, type RewardMode } from "./rewards";
import "./lab.css";

type MapStatus = "ready" | "loading" | "error";
type Metrics = "all" | "no-rank" | "no-clock" | "no-score" | "none";

function Lab() {
  const [count, setCount] = useState(5);
  const [showResults, setShowResults] = useState(false);
  const [longNames, setLongNames] = useState(false);
  const [metrics, setMetrics] = useState<Metrics>("all");
  const [list, setList] = useState(false);
  const [mapStatus, setMapStatus] = useState<MapStatus>("ready");
  const [mapError, setMapError] = useState(false);
  const [phase, setPhase] = useState<MissionState>("brief");
  const [outcome, setOutcome] = useState<"rejected" | "confirmed">();
  const [selected, setSelected] = useState(missionId);
  const [tab, setTab] = useState<Destination>("Peta");
  const [response, setResponse] = useState("");
  const [theme, setTheme] = useState("blok-m");
  const [sound, setSound] = useState(false);
  const [haptics, setHaptics] = useState(false);
  const [rewardMode, setRewardMode] = useState<RewardMode>("standard");
  const [rewards, setRewards] = useState<LabRewards>();
  const [spending, setSpending] = useState<"reward" | "shield">();
  const [cardFeedback, setCardFeedback] = useState<{ text: string; tone: "error" | "confirmed" }>();
  const [deal, setDeal] = useState(false);
  const [now, setNow] = useState(Date.now);
  const timer = useRef<number | undefined>(undefined);
  const rewardTimer = useRef<number | undefined>(undefined);
  const rewardSequence = useRef(0);
  const rejectReward = useRef(false);
  const sequence = useRef(0);
  const replay = useRef(0);
  const fx = useMemo(createGameFxController, []);
  const cues = useMemo(createLabCues, []);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => { if (motion.matches) fx.clear(); };
    motion.addEventListener("change", syncMotion);
    return () => {
      motion.removeEventListener("change", syncMotion);
      window.clearTimeout(timer.current);
      window.clearTimeout(rewardTimer.current);
      cues.destroy();
      fx.destroy();
    };
  }, [cues, fx]);
  useEffect(() => {
    if (!rewards) return;
    const tick = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      setRewards(state => state && expireReward(state, time));
    }, 250);
    return () => window.clearInterval(tick);
  }, [rewards?.offer.id]);

  function clearPending() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }
  function clearSpending() {
    window.clearTimeout(rewardTimer.current);
    rewardTimer.current = undefined;
    setSpending(undefined);
  }
  function issueReward(mode: RewardMode, animate: boolean) {
    clearSpending();
    const time = Date.now();
    setNow(time);
    setRewards(createRewardFixture(++rewardSequence.current, time, mode));
    setDeal(animate && mode !== "expired");
    setCardFeedback(undefined);
    rejectReward.current = mode === "reject";
  }
  function spend(kind: "reward" | "shield", resolve: (state: LabRewards, time: number) => LabRewards | undefined) {
    if (!rewards || rewardTimer.current !== undefined) return;
    const snapshot = rewards;
    setSpending(kind);
    setCardFeedback(undefined);
    rewardTimer.current = window.setTimeout(() => {
      clearSpending();
      const time = Date.now();
      const current = expireReward(snapshot, time);
      const reject = kind === "reward" && rejectReward.current;
      if (reject) rejectReward.current = false;
      const committed = reject ? undefined : resolve(current, time);
      setRewards(committed ?? current);
      if (!committed) {
        setCardFeedback({ tone: "error", text: kind === "reward" ? "Pilihan belum dikonfirmasi. Periksa hadiah lalu coba lagi." : "Shield belum dikonfirmasi. Periksa perlindungan lalu coba lagi." });
        return;
      }
      cues.play();
      if (kind === "shield") {
        setCardFeedback({ tone: "confirmed", text: "Shield digunakan · Perlindungan bertambah 2 menit." });
        showShieldFeedback("fixture-shield-" + snapshot.offer.id);
      } else if (committed.offer.status === "confirmed") {
        setCardFeedback({ tone: "confirmed", text: "Pilihan disimpan di inventaris tim." });
      }
    }, 420);
  }
  function eventKey() {
    const fact = claimEvent(sequence.current);
    return "fixture-ownership-" + fact.sequence;
  }
  function showClaimFeedback(key = eventKey()) {
    fx.emitStamp(key, { label: "Klaim dikonfirmasi", badge: "▲", tone: "claim", xPct: 70, yPct: 63 });
  }
  function showShieldFeedback(key: string) {
    fx.emitStamp(key, { label: "+2 menit", badge: "⬟", tone: "role", xPct: 62, yPct: 45, durationMs: 1000 });
  }
  function inspect(next: MissionState) {
    sequence.current++;
    clearPending();
    fx.clear();
    clearSpending();
    setCardFeedback(undefined);
    if (next === "confirmed") {
      fx.seedSeen([eventKey()]);
      issueReward(rewardMode, false);
    } else {
      setRewards(undefined);
      setDeal(false);
    }
    setOutcome(next === "rejected" || next === "confirmed" ? next : undefined);
    setSelected(missionId);
    setTab("Peta");
    setPhase(next);
    setResponse(next === "pending" || next === "confirmed" ? "LITERASI" : next === "rejected" ? "TAMAN" : "");
  }
  function reset() {
    inspect("brief");
    setCount(5);
    setLongNames(false);
    setMetrics("all");
    setList(false);
    setMapStatus("ready");
    entry.reset();
    setShowResults(false);
    setTheme("blok-m");
    setRewardMode("standard");
  }
  function reconnect() {
    clearPending();
    if (spending) {
      clearSpending();
      setCardFeedback({ tone: "error", text: "Sambungan pulih. Periksa pilihan dan kirim kembali." });
    }
    setDeal(false);
    // An uncommitted request restores the input. A committed outcome restores state without an effect.
    if (phase === "pending") setPhase("answer");
    if (outcome === "confirmed") fx.seedSeen([eventKey()]);
    fx.clear();
  }
  function submit() {
    if (phase !== "answer" || timer.current !== undefined || !response.trim()) return;
    setPhase("pending");
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      const result = answerOutcome(response);
      setOutcome(result);
      setPhase(result);
      if (result === "confirmed") {
        issueReward(rewardMode, true);
        showClaimFeedback();
        cues.play();
      }
    }, 550);
  }

  const claimed = outcome === "confirmed";
  const rows = useMemo(() => teamFixture(count, claimed, longNames), [count, claimed, longNames]);
  const entry = useEntryPreview(rows, () => setShowResults(false));
  const results = useResultPreview(rows, metrics, showResults, setShowResults);
  const own = rows.find((team) => team.id === ownId)!;
  const teams = rows.map((team) => ({
    ...team,
    standing: {
      rank: metrics === "none" || metrics === "no-rank" ? undefined : team.standing.rank,
      ownedLandmarks: metrics === "none" || metrics === "no-score" ? undefined : team.standing.ownedLandmarks,
      uniqueDiscoveries: metrics === "none" || metrics === "no-score" ? undefined : team.standing.uniqueDiscoveries,
    },
  }));
  const protectionActive = Boolean(rewards && now < rewards.protectedUntil);
  const points = useMemo(() => landmarkFixture(claimed, protectionActive, outcome === "rejected", rows), [outcome, claimed, protectionActive, rows]);
  const onMapError = useCallback(() => setMapError(true), []);
  const view = useMemo(() => ({
    start: origin, camera, checkpoints: points, selectedId: selected, onSelect: setSelected, onError: onMapError,
  }), [points, selected, onMapError]);
  const landmark = points.find((point) => point.id === selected)!;
  const mode = mapError || mapStatus === "error" ? "error" : mapStatus === "loading" ? "loading" : list ? "list" : "map";
  const message = phase === "rejected"
    ? "Jawaban belum cocok. Percobaan selesai dan tim dapat mencoba lagi di sini setelah jeda 20 menit."
    : phase === "pending"
      ? "Jawaban sedang diperiksa."
      : phase === "confirmed" ? "Penemuan Taman Literasi tercatat." : "";
  const notices: ExperienceNotice[] = [
    ...(rewards?.shieldUsed ? [{ kind: "direct" as const, text: "Shield menambah 2 menit perlindungan Taman Literasi." }] : []),
    ...(claimed && metrics !== "no-rank" && metrics !== "none"
      ? [{ kind: "momentum" as const, text: `Peringkat ${own.standing.rank} bersama.` }] : []),
    ...(metrics !== "no-score" && metrics !== "none"
      ? [{ kind: "ambient" as const, text: `${rows[0].name} menguasai ${rows[0].standing.ownedLandmarks} landmark.` }] : []),
  ];

  return (
    <main class="lab-layout">
      <aside class="lab-controls" aria-label="Kontrol Design Lab">
        <h1>Design Lab</h1>
        <p>Peta Blok M · Simulasi lokal</p>
        <label>Tema visual
          <select value={theme} onChange={event => setTheme(event.currentTarget.value)}>
            <option value="blok-m">Rediscover Blok M</option><option value="arunika">Kota Arunika</option>
          </select>
        </label>
        <label>Contoh hadiah
          <select value={rewardMode} onChange={event => {
            const next = event.currentTarget.value as RewardMode;
            setRewardMode(next);
            if (claimed) issueReward(next, false);
          }}>
            <option value="standard">Tiga kartu</option><option value="full">Inventaris penuh</option>
            <option value="reject">Gagal lalu coba lagi</option><option value="expired">Kedaluwarsa</option>
          </select>
        </label>
        <label><input type="checkbox" checked={sound} disabled={!cues.soundSupported} onChange={async event => {
          setSound(await cues.enableSound(event.currentTarget.checked));
        }} /> Bunyi konfirmasi{!cues.soundSupported && " · tidak tersedia"}</label>
        <label><input type="checkbox" checked={haptics} disabled={!cues.hapticsSupported} onChange={event => {
          setHaptics(event.currentTarget.checked);
          cues.enableHaptics(event.currentTarget.checked);
        }} /> Getaran konfirmasi{!cues.hapticsSupported && " · tidak tersedia"}</label>
        <label>Jumlah tim
          <select value={count} onChange={(event) => setCount(Number(event.currentTarget.value))}>
            {[2, 3, 5, 6, 10].map((size) => <option key={size}>{size}</option>)}
          </select>
        </label>
        <label>Status misi
          <select value={phase} onChange={(event) => inspect(event.currentTarget.value as MissionState)}>
            {Object.entries(missionStates).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={longNames} onChange={(event) => setLongNames(event.currentTarget.checked)} />
          Nama tim panjang
        </label>
        <label>Data HUD
          <select value={metrics} onChange={(event) => setMetrics(event.currentTarget.value as Metrics)}>
            <option value="all">Lengkap</option>
            <option value="no-rank">Tanpa peringkat</option>
            <option value="no-clock">Tanpa waktu</option>
            <option value="no-score">Tanpa skor</option>
            <option value="none">Hanya identitas</option>
          </select>
        </label>
        <label>Status peta
          <select value={mapStatus} onChange={(event) => setMapStatus(event.currentTarget.value as MapStatus)}>
            <option value="ready">Tersedia</option>
            <option value="loading">Memuat</option>
            <option value="error">Gagal</option>
          </select>
        </label>
        <button disabled={!claimed} onClick={() => {
          fx.clear();
          showClaimFeedback("fixture-replay-" + ++replay.current);
        }}>Putar ulang efek klaim</button>
        <button disabled={!claimed} onClick={() => showClaimFeedback()}>Kirim ulang peristiwa klaim</button>
        <button disabled={!rewards?.shieldUsed} onClick={() => {
          if (rewards) showShieldFeedback("fixture-shield-" + rewards.offer.id);
        }}>Kirim ulang peristiwa Shield</button>
        <button disabled={!rewards?.shieldUsed} onClick={() => {
          fx.clear();
          showShieldFeedback("fixture-shield-replay-" + ++replay.current);
        }}>Putar ulang efek Shield</button>
        <button onClick={reconnect}>Simulasikan sambung ulang</button>
        <button onClick={reset}>Ulangi simulasi</button>
        {entry.controls}
        {results.controls}
        <details>
          <summary>Indeks pratinjau</summary>
          <a href="/design-lab/landing/">Landing · Berkelana dengan Ria</a>
          <dl>
            {previews.map(({ group, component, state }) => (
              <div key={group}><dt>{group}</dt><dd><code>{component}</code><br />{state}</dd></div>
            ))}
          </dl>
        </details>
      </aside>
      {results.preview ?? entry.preview ?? <ClaimExperience
        edition={theme === "arunika" ? "Kota Arunika" : "Rediscover Blok M"}
        theme={theme}
        remaining={metrics === "none" || metrics === "no-clock" ? undefined : "24:08"}
        teams={teams}
        own={teams.find((team) => team.id === own.id)!}
        leader={metrics === "none" || metrics === "no-rank" ? undefined : claimed ? "Peringkat 1 bersama" : rows[0].name + " memimpin"}
        tab={tab}
        onTab={setTab}
        fx={fx}
        board={
          <div class="exp-map-host" inert={mode !== "map"} aria-hidden={mode !== "map"}>
            <ExperienceBoard source={labMap} view={view} />
          </div>
        }
        directory={<LandmarkDirectory points={points} selectedId={selected} mode={mode} onToggle={() => setList(!list)} onSelect={setSelected} />}
        inventory={<ExperienceCards hand={rewards?.hand ?? []} offer={rewards?.offer} now={now} visible={tab === "Kartu"}
          location="Taman Literasi" pending={spending} deal={deal} canShield={protectionActive && !rewards?.shieldUsed}
          feedback={cardFeedback} onPresented={() => setDeal(false)}
          onSettle={(keep, replace) => spend("reward", (state, time) => settleReward(state, keep, replace, time))}
          onShield={instanceId => spend("shield", (state, time) => activateShield(state, instanceId, time))} />}
        hasReward={rewards?.offer.status === "pending"}
        notices={notices}
        mission={{
          location: landmark.name,
          status: landmark.label!,
          art: landmark.art,
          preview: landmark.preview,
          phase, response, message,
          ownership: phase === "confirmed" ? `Klaim dikonfirmasi. Tim kamu menguasai landmark ini. ${protectionActive
            ? `Perlindungan ${rewards?.shieldUsed ? 7 : 5} menit aktif sejak klaim.` : "Perlindungan sudah berakhir."}` : undefined,
          step: phase === "answer" || phase === "pending" ? observation : undefined,
          canStart: mode !== "loading" && Boolean(landmark.eligible),
          onStart: () => setPhase("answer"),
          onResponse: setResponse,
          onSubmit: submit,
          onReturn: () => setPhase("brief"),
          onReward: phase === "confirmed" && rewards?.offer.status === "pending" ? () => setTab("Kartu") : undefined,
        }}
      />}
    </main>
  );
}
mountPreact(document.getElementById("lab")!, () => <Lab />);
