import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { mountPreact } from "../ui/mount";
import { createGameFxController } from "../game-fx-overlay";
import { ExperienceBoard, LandmarkDirectory } from "../experience/ExperienceBoard";
import { ClaimExperience, type Destination, type MissionState } from "../experience/ClaimExperience";
import { labMap } from "./city";
import {
  answerOutcome, camera, claimEvent, landmarkFixture, missionId, missionStates,
  observation, origin, ownId, teamFixture,
} from "./fixtures";
import { previews } from "./registry";
import { useEntryPreview } from "./entry-fixture";
import { useResultPreview } from "./result-fixture";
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
  const timer = useRef<number | undefined>(undefined);
  const sequence = useRef(0);
  const replay = useRef(0);
  const fx = useMemo(createGameFxController, []);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => { if (motion.matches) fx.clear(); };
    motion.addEventListener("change", syncMotion);
    return () => {
      motion.removeEventListener("change", syncMotion);
      window.clearTimeout(timer.current);
      fx.destroy();
    };
  }, [fx]);

  function clearPending() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }
  function eventKey() {
    const fact = claimEvent(sequence.current);
    return "fixture-ownership-" + fact.sequence;
  }
  function showClaimFeedback(key = eventKey()) {
    fx.emitStamp(key, { label: "Klaim dikonfirmasi", badge: "▲", tone: "claim", xPct: 70, yPct: 63 });
  }
  function inspect(next: MissionState) {
    sequence.current++;
    clearPending();
    fx.clear();
    if (next === "confirmed") fx.seedSeen([eventKey()]);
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
  }
  function reconnect() {
    clearPending();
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
      if (result === "confirmed") showClaimFeedback();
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
  const points = useMemo(() => landmarkFixture(claimed, outcome === "rejected", rows), [outcome, claimed, rows]);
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

  return (
    <main class="lab-layout">
      <aside class="lab-controls" aria-label="Kontrol Design Lab">
        <h1>Design Lab</h1>
        <p>Blok M · Simulasi lokal</p>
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
        edition="Rediscover Blok M"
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
        inventory={<p>Belum ada kartu di tangan.</p>}
        mission={{
          location: landmark.name,
          status: landmark.label!,
          art: landmark.art,
          preview: landmark.preview,
          phase, response, message,
          ownership: phase === "confirmed" ? "Klaim dikonfirmasi. Tim kamu menguasai landmark ini dan mendapat perlindungan selama 5 menit." : undefined,
          step: phase === "answer" || phase === "pending" ? observation : undefined,
          canStart: mode !== "loading" && Boolean(landmark.eligible),
          onStart: () => setPhase("answer"),
          onResponse: setResponse,
          onSubmit: submit,
          onReturn: () => setPhase("brief"),
        }}
      />}
    </main>
  );
}
mountPreact(document.getElementById("lab")!, () => <Lab />);
