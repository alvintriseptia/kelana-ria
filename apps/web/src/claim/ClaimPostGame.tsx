import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { animate } from "motion";
import type { ClaimTabletopMap, ClaimTeamHistoryEvent, ClaimTeamChallengeView, ClaimTeamMatchResult, ClaimTeamPhotoSummary, ClaimTeamStanding } from "@kelana-ria/contracts";
import { motionAllowed, motionPresets } from "../game-motion";
import { PlayerResults, ResultOutcome, type ResultTab } from "../player-results";

import { CityRematch } from "./CityRematch";
import { CityReplay } from "./CityReplay";
import { CityPassport } from "./CityPassport";
import { CitySouvenir } from "./CitySouvenir";
import "./city-results.css";

const list = new Intl.ListFormat("id", { type: "conjunction" });
const finishedAt = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta", timeZoneName: "short" });
const expiresAt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta", timeZoneName: "short" });

export function ClaimStandings({ standings, firstClaim, teamId, teamName, winners, final = false }: {
  standings: readonly ClaimTeamStanding[];
  firstClaim: boolean;
  teamId?: string;
  teamName: (id: string) => string;
  winners?: readonly string[];
  final?: boolean;
}) {
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const prevTops = useRef<Map<string, number>>(new Map());
  const orderKey = standings.map(row => `${row.teamId}:${row.rank}`).join("|");

  useLayoutEffect(() => {
    if (final) return;
    const nextTops = new Map<string, number>();
    const stops: (() => void)[] = [];
    for (const row of standings) {
      const el = rowRefs.current.get(row.teamId);
      if (!el) continue;
      const top = el.getBoundingClientRect().top;
      nextTops.set(row.teamId, top);
      const prior = prevTops.current.get(row.teamId);
      if (motionAllowed() && prior !== undefined && Math.abs(prior - top) > 2) {
        const ctrl = animate(el, { y: [prior - top, 0] }, motionPresets.tactile);
        stops.push(() => ctrl.stop());
      }
    }
    prevTops.current = nextTops;
    return () => { for (const stop of stops) stop(); };
  }, [orderKey, final]);

  return <table aria-label="Klasemen tim" class={final ? "player-result-table" : "claim-player-standings"}>
    <thead><tr><th scope="col">Peringkat</th><th scope="col">Tim</th>
      <th scope="col">{firstClaim ? "Poin" : "Dikuasai"}</th>{!firstClaim && <th scope="col">Penemuan</th>}</tr></thead>
    <tbody>{standings.map(row => {
      const tied = standings.some(other => other.teamId !== row.teamId && other.rank === row.rank);
      const own = row.teamId === teamId;
      return <tr key={row.teamId} ref={node => {
        if (node) rowRefs.current.set(row.teamId, node);
        else rowRefs.current.delete(row.teamId);
      }} data-rank={row.rank} data-own={own || undefined}
        data-winner={winners?.includes(row.teamId) || undefined}>
        <td><strong>{row.rank}</strong>{tied && <small>Seri</small>}</td>
        <th scope="row">{teamName(row.teamId)}{own && <small>Tim kamu</small>}</th>
        <td><strong>{row.ownedLandmarks}</strong></td>{!firstClaim && <td>{row.uniqueDiscoveries}</td>}
      </tr>;
    })}</tbody>
  </table>;
}

function explainResult(result: ClaimTeamMatchResult, firstClaim: boolean, teamName: (id: string) => string) {
  const { winnerTeamIds, standings } = result;
  const winner = standings.find(row => winnerTeamIds.includes(row.teamId));
  const runnerUp = standings.find(row => !winnerTeamIds.includes(row.teamId));
  if (!winner) return { title: "Hasil akhir", reason: "Waktu pertandingan habis. Klasemen sudah dikunci." };
  const names = list.format(winnerTeamIds.map(teamName));
  const metric = firstClaim ? "poin" : "landmark";
  if (winnerTeamIds.length > 1) return {
    title: `${names} menang bersama`,
    reason: firstClaim ? `Masing-masing memperoleh ${winner.ownedLandmarks} poin.`
      : `Masing-masing menguasai ${winner.ownedLandmarks} landmark dan mencatat ${winner.uniqueDiscoveries} penemuan unik.`,
  };
  const title = `${names} menang`;
  if (!firstClaim && winner.ownedLandmarks === runnerUp?.ownedLandmarks) return {
    title, reason: `Kepemilikan sama. ${names} unggul pada penemuan unik.`,
    score: `${winner.uniqueDiscoveries}–${runnerUp.uniqueDiscoveries} penemuan`,
  };
  return {
    title, reason: firstClaim ? `${names} memperoleh poin terbanyak.` : `${names} menguasai landmark terbanyak.`,
    score: `${winner.ownedLandmarks}${runnerUp ? `–${runnerUp.ownedLandmarks}` : ""} ${metric}`,
  };
}

export function ClaimPostGame({ title, packId, result, firstClaim, teamId, teamName, history, loadHistory, refresh,
  connection, onArena, studioHref, loadPhotos, photoHref, placeName, queueEnded, modeLabel, map, colors, events, team, editionVersion }: {
  map: ClaimTabletopMap;
  colors: Map<string, string>;
  events: ClaimTeamHistoryEvent[] | null;
  team: ClaimTeamChallengeView | null;
  editionVersion?: number;
  title: string;
  packId: string;
  result: ClaimTeamMatchResult | null;
  firstClaim: boolean;
  teamId?: string;
  teamName: (id: string) => string;
  history: ComponentChildren | null;
  loadHistory: () => Promise<boolean | undefined>;
  refresh: () => void;
  connection?: string;
  onArena: () => void;
  studioHref?: string;
  loadPhotos?: () => Promise<ClaimTeamPhotoSummary[] | undefined>;
  photoHref: (photo: ClaimTeamPhotoSummary) => string;
  placeName: (id: string) => string;
  queueEnded?: boolean;
  modeLabel?: string;
}) {
  const [tab, setTab] = useState<ResultTab>("result");
  const [historyState, setHistoryState] = useState<"idle" | "loading" | "error">("idle");
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const replayHeading = useRef<HTMLHeadingElement>(null);
  const passportHeading = useRef<HTMLHeadingElement>(null);
  const headings = { result: resultHeading, history: historyHeading, replay: replayHeading, passport: passportHeading };
  const own = result?.standings.find(row => row.teamId === teamId);
  const decision = result && explainResult(result, firstClaim, teamName);
  const exit = studioHref ? <a class="secondary" href={studioHref}>Kembali ke Studio</a>
    : <button type="button" class="secondary" onClick={onArena}>Kembali ke Arena</button>;
  useLayoutEffect(() => {
    if (result) resultHeading.current?.focus();
  }, [result?.endedAt]);

  async function requestHistory() {
    setHistoryState("loading");
    setHistoryState(await loadHistory() ? "idle" : "error");
  }

  const historyNotice = historyState === "loading" ? <p role="status">Memuat riwayat…</p>
    : historyState === "error" && <>
      <p role="alert">Riwayat belum dimuat. Hasil akhir tetap tersedia di Hasil.</p>
      <div class="player-result-actions"><button type="button" class="secondary" onClick={() => void requestHistory()}>Coba muat ulang</button></div>
    </>;

  return <PlayerResults passport={Boolean(team)} format="claim-the-city" title={title} packId={packId} tab={tab}
    headingRef={headings[tab]} onTab={next => {
      setTab(next);
      if ((next === "history" || next === "replay") && history === null && historyState === "idle") void requestHistory();
    }}>
    <section hidden={tab !== "result"} aria-label="Hasil akhir">
      {result && decision ? <>
        <ResultOutcome headingRef={resultHeading} label={modeLabel ? `Hasil akhir · ${modeLabel}` : "Hasil akhir · Ronde selesai"}
          title={decision.title} description={decision.reason}>
          {decision.score && <strong>{decision.score}</strong>}
          <time dateTime={new Date(result.endedAt).toISOString()}>Selesai {finishedAt.format(result.endedAt)}</time>
        </ResultOutcome>
        <div class="city-finish" aria-label="Bendera pemenang">
          {result.winnerTeamIds.map(id => <span key={id} style={{ background: colors.get(id) }}>
            <b aria-hidden="true">★</b> {teamName(id)}</span>)}
        </div>
        <div class="player-result-panel">
          <h3>Klasemen akhir</h3>
          <ClaimStandings standings={result.standings} firstClaim={firstClaim} teamId={teamId} teamName={teamName}
            winners={result.winnerTeamIds} final />
          {queueEnded && <p>Antrean ditutup saat ronde berakhir. Penemuan dan hak hadiah tetap tercatat.</p>}
          {own && editionVersion && <CitySouvenir row={own} color={colors.get(own.teamId) ?? "#104a40"}
            firstClaim={firstClaim} shared={result.winnerTeamIds.length > 1} />}
          {editionVersion && <CityRematch packId={packId} version={editionVersion} />}
          <div class="player-result-actions">
            {editionVersion && <a class="secondary player-result-link" href="/?recaps=1">Koleksi paspor</a>}
            {exit}
          </div>
        </div>
      </> : <div class="player-result-panel" aria-busy={!connection}>
        <h2 ref={resultHeading} tabIndex={-1}>{connection ? "Hasil belum dimuat" : "Memuat hasil akhir…"}</h2>
        {connection ? <p role="alert">{connection}</p> : <p role="status">Menunggu hasil pertandingan terkonfirmasi.</p>}
        <div class="player-result-actions">
          <button type="button" class="secondary" onClick={refresh}>Muat ulang hasil</button>
          {exit}
        </div>
      </div>}
    </section>
    {tab === "replay" && <section class="player-result-panel city-replay" aria-label="Replay privat">
      <h2 ref={replayHeading} tabIndex={-1}>Replay pertandingan</h2>
      {historyNotice}
      {events && result && <CityReplay map={map} events={events} result={result} colors={colors}
        teamName={teamName} firstClaim={firstClaim} />}
    </section>}
    {tab === "passport" && team && <section class="player-result-panel" aria-label="Paspor tim">
      <h2 ref={passportHeading} tabIndex={-1}>Paspor kota</h2>
      <CityPassport packId={packId} team={team} name={placeName} />
      {loadPhotos && <p>Foto privat yang masih tersedia bisa dibuka di Riwayat.</p>}
    </section>}
    <section hidden={tab !== "history"} class="player-result-panel" aria-label="Riwayat privat">
      <h2 ref={historyHeading} tabIndex={-1}>Riwayat pertandingan</h2>
      <p>Privat · Waktu dihitung sejak pertandingan dimulai.</p>
      {tab === "history" && historyNotice}
      {history}
      {tab === "history" && history !== null && loadPhotos && <ClaimPhotoArchive load={loadPhotos} photoHref={photoHref} placeName={placeName} />}
    </section>
  </PlayerResults>;
}

function PrivatePhoto({ href, alt, expiresAt }: { href: string; alt: string; expiresAt: number }) {
  const [visible, setVisible] = useState(false);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const close = () => setVisible(false);
    const timeout = setTimeout(close, Math.min(86_400_000, Math.max(0, expiresAt - Date.now())));
    document.addEventListener("visibilitychange", close);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", close);
    };
  }, [visible, expiresAt]);
  return <>
    <button type="button" class="secondary" aria-expanded={visible} onClick={() => setVisible(!visible)}>
      {visible ? "Tutup pratinjau" : "Pratinjau foto"}
    </button>
    {visible && (missing ? <p role="status">Foto tidak tersedia. Perbarui daftar foto.</p>
      : <img class="city-print" src={href} alt={alt} referrerPolicy="no-referrer" onError={() => setMissing(true)} />)}
  </>;
}

function ClaimPhotoArchive({ load, photoHref, placeName }: {
  load: () => Promise<ClaimTeamPhotoSummary[] | undefined>;
  photoHref: (photo: ClaimTeamPhotoSummary) => string;
  placeName: (id: string) => string;
}) {
  const [state, setState] = useState<
    { kind: "idle" | "loading" | "error" } | { kind: "ready"; photos: ClaimTeamPhotoSummary[] }
  >({ kind: "idle" });
  async function request() {
    setState({ kind: "loading" });
    const photos = await load();
    setState(photos ? { kind: "ready", photos } : { kind: "error" });
  }
  const photos = state.kind === "ready" ? state.photos : [];
  return <section class="player-result-panel player-result-evidence" aria-label="Bukti foto privat">
    <h3>Bukti foto privat</h3>
    <p>Foto tersedia untuk tim pengirim dan penyelenggara hingga 24 jam setelah pertandingan.</p>
    {state.kind === "loading" && <p role="status">Memeriksa ketersediaan foto…</p>}
    {state.kind === "error" && <p role="alert">Daftar foto belum dapat dimuat.</p>}
    {state.kind === "ready" && (photos.length ? <ul class="player-result-list" role="list">
      {photos.map(photo => <li key={`${photo.attemptId}/${photo.photoIndex}`}>
        <strong>{placeName(photo.landmarkId)}</strong>
        <p>Hingga <time dateTime={new Date(photo.expiresAt).toISOString()}>{expiresAt.format(photo.expiresAt)}</time></p>
        <PrivatePhoto href={photoHref(photo)} alt={placeName(photo.landmarkId)} expiresAt={photo.expiresAt} />
        <a class="secondary player-result-link" href={photoHref(photo)} target="_blank" rel="noopener"
          aria-label={`Buka foto ${photo.photoIndex + 1} · ${placeName(photo.landmarkId)} (tab baru)`}>Buka foto</a>
      </li>)}
    </ul> : <p role="status">Tidak ada foto yang tersedia untuk ditampilkan.</p>)}
    <div class="player-result-actions"><button type="button" class="secondary" disabled={state.kind === "loading"}
      onClick={() => void request()}>{state.kind === "ready" ? "Perbarui daftar foto" : "Lihat foto yang tersedia"}</button></div>
  </section>;
}
