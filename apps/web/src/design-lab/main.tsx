import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { mountPreact } from "../ui/mount";
import { createGameFxController } from "../game-fx-overlay";
import { ExperienceBoard } from "../experience/ExperienceBoard";
import {
  ClaimExperience,
  type Destination,
  type MissionState,
} from "../experience/ClaimExperience";
import { labMap } from "./city";
import {
  camera,
  landmarkFixture,
  origin,
  ownId,
  teamFixture,
} from "./fixtures";
import poster from "../assets/map-tokens/literasi-pavilion.svg";
import "./lab.css";

const stateNames: Record<MissionState, string> = {
  brief: "Eksplorasi",
  answer: "Jawaban",
  pending: "Menunggu",
  rejected: "Ditolak",
  confirmed: "Dikonfirmasi",
};

function Lab() {
  const [count, setCount] = useState(5);
  const [longNames, setLongNames] = useState(false);
  const [metrics, setMetrics] = useState(true);
  const [list, setList] = useState(false);
  const [availability, setAvailability] = useState("ready");
  const [mapError, setMapError] = useState(false);
  const [phase, setPhase] = useState<MissionState>("brief");
  const [cooldown, setCooldown] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const [selected, setSelected] = useState("taman");
  const [tab, setTab] = useState<Destination>("Peta");
  const [response, setResponse] = useState("");
  const timer = useRef<number | undefined>(undefined);
  const seq = useRef(0);
  const fx = useMemo(createGameFxController, []);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      fx.destroy();
    },
    [fx],
  );
  function clearPending() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }
  function inspect(next: MissionState) {
    seq.current++;
    clearPending();
    fx.clear();
    if (next === "confirmed") fx.seedSeen([claimEventKey()]);
    setCooldown(next === "rejected");
    setClaimed(next === "confirmed");
    setSelected("taman");
    setTab("Peta");
    setPhase(next);
    setResponse(
      next === "pending" || next === "confirmed"
        ? "LITERASI"
        : next === "rejected"
          ? "TAMAN"
          : "",
    );
  }
  function reset() {
    inspect("brief");
    setList(false);
    setAvailability("ready");
  }
  function claimEventKey() {
    return "fixture-claim-" + seq.current;
  }
  function showClaimFeedback() {
    fx.emitStamp(claimEventKey(), {
      label: "Klaim dikonfirmasi",
      badge: "▲",
      xPct: 50,
      yPct: 44,
    });
  }
  function select(id: string) {
    setSelected(id);
    setList(false);
  }
  function reconnect() {
    clearPending();
    // The fixture restores an active attempt if the pending request never committed.
    if (phase === "pending") setPhase("answer");
    fx.clear();
  }
  function submit() {
    if (phase === "pending" || timer.current !== undefined || !response.trim())
      return;
    setPhase("pending");
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      if (response.trim().toLocaleUpperCase("id") !== "LITERASI") {
        setCooldown(true);
        setPhase("rejected");
        return;
      }
      setClaimed(true);
      setPhase("confirmed");
      showClaimFeedback();
    }, 550);
  }
  const rows = teamFixture(count, claimed, longNames);
  const teams = metrics
    ? rows
    : rows.map((row) => ({ ...row, standing: undefined }));
  const own = teams.find((t) => t.id === ownId)!;
  const points = useMemo(
    () => landmarkFixture(claimed, cooldown),
    [claimed, cooldown],
  );
  const view = useMemo(
    () => ({
      start: origin,
      camera,
      checkpoints: points,
      selectedId: selected,
      onSelect: select,
      onError: () => setMapError(true),
    }),
    [points, selected],
  );
  const landmark = points.find((point) => point.id === selected)!;
  const failedMap = mapError || availability === "error";
  const loadingMap = availability === "loading";
  const fallback = list || failedMap;
  const message =
    phase === "rejected"
      ? "Jawaban belum cocok. Percobaan ini selesai. Tim dapat mencoba lagi di sini setelah jeda 20 menit."
      : phase === "pending"
        ? "Jawaban sedang diperiksa."
        : phase === "confirmed"
          ? "Taman Literasi kini dikuasai tim kamu dan terlindungi selama 5 menit."
          : "";
  return (
    <main class="lab-layout">
      <aside class="lab-controls" aria-label="Kontrol Design Lab">
        <h1>Design Lab</h1>
        <p>Blok M · Simulasi lokal</p>
        <label>
          Jumlah tim
          <select
            value={count}
            onChange={(e) => setCount(Number(e.currentTarget.value))}
          >
            {[2, 3, 5, 6, 10].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Status misi
          <select
            value={phase}
            onChange={(e) => inspect(e.currentTarget.value as MissionState)}
          >
            {Object.entries(stateNames).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={longNames}
            onChange={(e) => setLongNames(e.currentTarget.checked)}
          />{" "}
          Nama tim panjang
        </label>
        <label>
          <input
            type="checkbox"
            checked={metrics}
            onChange={(e) => setMetrics(e.currentTarget.checked)}
          />{" "}
          Skor dan waktu tersedia
        </label>
        <label>
          Status peta
          <select
            value={availability}
            onChange={(e) => setAvailability(e.currentTarget.value)}
          >
            <option value="ready">Tersedia</option>
            <option value="loading">Memuat</option>
            <option value="error">Gagal</option>
          </select>
        </label>
        <button disabled={!claimed} onClick={showClaimFeedback}>
          Kirim ulang peristiwa klaim
        </button>
        <button onClick={reconnect}>Simulasikan sambung ulang</button>
        <button onClick={reset}>Ulangi simulasi</button>
      </aside>
      <ClaimExperience
        edition="Rediscover Blok M"
        remaining={metrics ? "24:08" : undefined}
        teams={teams}
        own={own}
        leader={
          metrics
            ? claimed
              ? "Peringkat 1 bersama"
              : "Jelajah memimpin"
            : undefined
        }
        tab={tab}
        onTab={setTab}
        fx={fx}
        art={poster}
        board={
          <div
            class="exp-map-host"
            inert={fallback || loadingMap}
            aria-hidden={fallback || loadingMap}
          >
            <ExperienceBoard source={labMap} view={view} />
          </div>
        }
        directory={
          loadingMap ? (
            <p class="exp-map-loading" role="status">
              Menyiapkan peta…
            </p>
          ) : (
            <div class={fallback ? "exp-directory is-open" : "exp-directory"}>
              {fallback && (
                <>
                  <h2>Landmark</h2>
                  {failedMap && (
                    <p role="status">
                      Peta tidak tersedia. Pilih lokasi dari daftar.
                    </p>
                  )}
                  {points.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => select(p.id)}
                      aria-pressed={selected === p.id}
                    >
                      <strong>{p.name}</strong>
                      <small>{p.label}</small>
                    </button>
                  ))}
                </>
              )}
              {!failedMap && (
                <button onClick={() => setList(!list)}>
                  {list ? "Tutup daftar" : "☰  Daftar lokasi"}
                </button>
              )}
            </div>
          )
        }
        inventory={<p>Belum ada kartu di tangan.</p>}
        mission={{
          title: "Baca papan taman",
          location: landmark.name,
          status: landmark.label!,
          phase,
          response,
          message,
          prompt:
            "Amati papan bertuliskan TAMAN LITERASI. Masukkan kata kedua pada papan.",
          canStart:
            !loadingMap && selected === "taman" && !claimed && !cooldown,
          onStart: () => setPhase("answer"),
          onResponse: setResponse,
          onSubmit: submit,
          onReturn: () => setPhase("brief"),
        }}
      />
    </main>
  );
}
mountPreact(document.getElementById("lab")!, () => <Lab />);
