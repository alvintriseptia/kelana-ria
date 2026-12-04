import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { SeekEngineOutcome, SeekEngineTurnResult } from "@kelana-ria/contracts";
import { FieldFeedbackButton } from "../field-feedback-entry";
import { PostMatchActions } from "../lobby-ui";
import { PlayerResults, ResultOutcome, resultClock, type ResultTab } from "../player-results";
import { DraftStudioLink } from "../ui/DraftStudioLink";
import { answerText, isDraftPlaytest, type SeekInlineError, type SeekRoomPayload } from "./types";

const turnReasons: Record<SeekEngineTurnResult["reason"], string> = {
  found: "Ditemukan",
  timeout: "Waktu mencari habis",
  missed_lock: "Batas kunci terlewat",
  forfeit: "Giliran berakhir lebih awal",
};
const matchReasons: Record<SeekEngineOutcome["reason"], string> = {
  scored: "Pertandingan selesai",
  forfeit: "Selesai lebih awal",
  missed_lock: "Batas kunci terlewat",
  regroup_timeout: "Waktu berkumpul habis",
  canceled: "Ruang ditutup",
};
const finishedAt = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta", timeZoneName: "short" });

function describeOutcome(outcome: SeekEngineOutcome, turns: readonly SeekEngineTurnResult[], player: (id: string) => string) {
  const { reason, winnerSeatId } = outcome;
  const winner = winnerSeatId && player(winnerSeatId);
  if (reason === "missed_lock") return {
    title: "Batas kunci terlewat",
    description: "Waktu bersiap berakhir sebelum titik sembunyi dikunci. Pertandingan dibatalkan.",
  };
  if (reason === "regroup_timeout") return {
    title: "Waktu berkumpul habis",
    description: "Pertandingan belum lengkap. Skor giliran yang selesai tetap tercatat.",
  };
  if (reason === "canceled") return { title: "Pertandingan dibatalkan", description: "Ruang ditutup." };
  if (reason === "forfeit") return {
    title: winner ? `${winner} menang` : "Pertandingan berakhir lebih awal",
    description: "Seorang pemain mengakhiri pertandingan lebih awal. Skor sebelumnya tetap tercatat.",
  };
  if (!winnerSeatId) return { title: "Seri", description: "Skor akhir dan waktu sembunyi dasar sama." };
  // The server supplies the winner. The archived scores explain its decision.
  const scores = new Map<string, number>();
  for (const turn of turns) {
    scores.set(turn.hiderSeatId, (scores.get(turn.hiderSeatId) ?? 0) + turn.adjustedMs);
  }
  const winningScore = scores.get(winnerSeatId);
  const rivals = [...scores].filter(([id]) => id !== winnerSeatId).map(([, score]) => score);
  const title = `${winner} menang`;
  if (winningScore !== undefined && rivals.includes(winningScore)) return {
    title,
    description: `Skor akhir sama. ${winner} unggul pada waktu sembunyi dasar.`,
  };
  const margin = winningScore !== undefined && rivals.length ? winningScore - Math.max(...rivals) : 0;
  return {
    title,
    description: `${winner} memperoleh skor waktu sembunyi akhir tertinggi.`,
    ...(margin > 0 ? { detail: `Selisih ${resultClock(margin)}` } : {}),
  };
}

function TurnScore({ turn, name }: { turn: SeekEngineTurnResult; name: string }) {
  return <>
    <div class="player-result-row">
      <div><strong>{name}</strong><small>Giliran {turn.turnNumber} · {turnReasons[turn.reason]}</small></div>
      <div class="player-result-total"><small>Skor akhir</small>
        <strong class="player-result-number">{resultClock(turn.adjustedMs)}</strong></div>
    </div>
    <div class="player-result-breakdown">
      <span>Waktu dasar {resultClock(turn.rawHidingMs)}</span>
      {turn.bonusMs > 0 && <span>Bonus +{resultClock(turn.bonusMs)}</span>}
      {turn.trapBonusMs > 0 && <span>Bonus jebakan +{resultClock(turn.trapBonusMs)}</span>}
      {turn.penaltyMs > 0 && <span>Penalti −{resultClock(turn.penaltyMs)}</span>}
    </div>
  </>;
}

export function SeekPostGame({ payload, busy, canPlayAgain, allowNextRoom, error, onPlayAgain, onJoin, onArena, refresh }: {
  payload: SeekRoomPayload;
  busy: boolean;
  canPlayAgain: boolean;
  allowNextRoom: boolean;
  error: SeekInlineError;
  onPlayAgain: () => void;
  onJoin: () => void;
  onArena: () => void;
  refresh: () => void;
}) {
  const { room, pass } = payload;
  const { outcome } = room;
  const [tab, setTab] = useState<ResultTab>("result");
  const [turnNumber, selectTurn] = useState<number>();
  const [replay, setReplay] = useState(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const turnHeading = useRef<HTMLHeadingElement>(null);
  const replayHeading = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const focusHistoryList = useRef(false);
  const player = (id: string) => room.seats.find(seat => seat.seatId === id)?.name ?? "Pemain";
  const explanation = outcome && describeOutcome(outcome, room.turns, player);
  const completed = room.turns.filter(turn => turn.reason === "found" || turn.reason === "timeout");
  const selected = room.turns.find(turn => turn.turnNumber === turnNumber);
  const anchor = selected?.anchorStationId && payload.publicBoard.stations.find(point => point.id === selected.anchorStationId);
  const draft = isDraftPlaytest(payload);
  const share = Boolean(outcome && room.startedAt !== null && !draft);
  const failure = error?.slot === "lobby" ? error : undefined;

  useLayoutEffect(() => { resultHeading.current?.focus(); }, [room.code, outcome?.reason]);
  useLayoutEffect(() => {
    if (selected) turnHeading.current?.focus();
    else if (focusHistoryList.current) {
      focusHistoryList.current = false;
      historyHeading.current?.focus();
    }
  }, [selected?.turnNumber]);
  useLayoutEffect(() => {
    if (replay) replayHeading.current?.focus();
    else if (returnTo.current?.isConnected) {
      returnTo.current.focus();
      returnTo.current = null;
    }
  }, [replay]);

  return <PlayerResults format="hide-and-seek" title={room.packMeta.title} packId={pass.packId} tab={tab}
    headingRef={tab === "result" ? resultHeading : selected ? turnHeading : historyHeading} onTab={setTab}>
    <section hidden={tab !== "result"} aria-label="Hasil permainan" data-testid="seek-outcome">
      {outcome && explanation ? <>
        <ResultOutcome headingRef={resultHeading} label={matchReasons[outcome.reason]} title={explanation.title} description={explanation.description}>
          {explanation.detail && <strong>{explanation.detail}</strong>}
          <time dateTime={new Date(outcome.at).toISOString()}>Selesai {finishedAt.format(outcome.at)}</time>
        </ResultOutcome>
        <div class="player-result-panel">
          <h3>Skor sembunyi</h3>
          {completed.length ? <ul class="player-result-list" role="list" aria-label="Skor giliran">
            {completed.map(turn => <li key={turn.turnNumber} data-winner={turn.hiderSeatId === outcome.winnerSeatId || undefined}>
              <TurnScore turn={turn} name={player(turn.hiderSeatId)} />
            </li>)}
          </ul> : <p>Belum ada giliran sembunyi yang selesai.</p>}
          {outcome.reason === "regroup_timeout" && <p>{completed.length} dari {room.totalPlannedTurns} giliran selesai.</p>}
          {payload.fieldPlaytest && room.startedAt !== null && <FieldFeedbackButton roomCode={room.code} mode="survey" />}
          {replay && <div class="player-result-panel player-result-evidence" aria-busy={busy}>
            <h3 ref={replayHeading} tabIndex={-1}>Buat ruang baru?</h3>
            <p>Gunakan edisi yang sama. Bagikan undangan baru dari lobi.</p>
            {busy && <p role="status">Membuat ruang baru…</p>}
            {failure && <p class="player-result-error" role="alert">{failure.message}</p>}
            <div class="player-result-actions">
              <button type="button" class="primary" disabled={busy} onClick={onPlayAgain}>Buat ruang</button>
              <button type="button" class="secondary" disabled={busy} onClick={() => setReplay(false)}>Kembali ke hasil</button>
              {failure?.code === "pack-unavailable" && <button type="button" class="secondary" onClick={onArena}>Lihat Arena</button>}
            </div>
          </div>}
          {allowNextRoom && !canPlayAgain && <p>Gunakan undangan dari host untuk bergabung ke ruang baru.</p>}
          {allowNextRoom ? <PostMatchActions roomCode={room.code} packId={pass.packId} version={pass.version} started={false}
            canPlayAgain={canPlayAgain} busy={busy}
            arenaLabel="Kembali ke Arena"
            onPlayAgain={() => { returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setReplay(true); }}
            onJoinNewRoom={onJoin} onBackToCatalog={onArena} />
            : <div class="player-result-actions">
              <button type="button" class="secondary" onClick={onArena}>Kembali ke Arena</button>
              {draft && !payload.fieldPlaytest && <DraftStudioLink format="hide-and-seek" pass={pass} />}
            </div>}
        </div>
      </> : <div class="player-result-panel" aria-busy={!error}>
        <h2 ref={resultHeading} tabIndex={-1}>{error ? "Hasil belum dimuat" : "Memuat hasil akhir…"}</h2>
        <p role={error ? "alert" : "status"}>{error?.message ?? "Menunggu hasil pertandingan terkonfirmasi."}</p>
        <div class="player-result-actions">
          <button type="button" class="secondary" onClick={refresh}>Muat ulang hasil</button>
          <button type="button" class="secondary" onClick={onArena}>Kembali ke Arena</button>
        </div>
      </div>}
    </section>
    <section hidden={tab !== "history"} class="player-result-panel" aria-label="Riwayat privat">
      {selected ? <>
        <h2 tabIndex={-1} ref={turnHeading}>Giliran {selected.turnNumber} · {player(selected.hiderSeatId)}</h2>
        <TurnScore turn={selected} name={player(selected.hiderSeatId)} />
        {anchor && <p>{selected.reason === "found" ? "Temuan terkonfirmasi" : "Titik sembunyi"} · {anchor.name}</p>}
        {!anchor && selected.reason === "timeout" && selected.hiderSeatId !== room.seatId && <p>Lokasi sembunyi tetap privat.</p>}
        <h3>Petunjuk terkonfirmasi</h3>
        <SeekTurnClues turn={selected} />
        <div class="player-result-actions"><button type="button" class="secondary" onClick={() => {
          focusHistoryList.current = true;
          selectTurn(undefined);
        }}>Kembali ke riwayat</button></div>
      </> : <>
        <h2 tabIndex={-1} ref={historyHeading}>Riwayat pertandingan</h2>
        <p>Privat · Skor, hasil giliran, dan petunjuk yang dapat dilihat pemain.</p>
        {room.turns.length ? <ul class="player-result-list" role="list">
          {room.turns.map(turn => <li key={turn.turnNumber}>
            <TurnScore turn={turn} name={player(turn.hiderSeatId)} />
            <button type="button" class="secondary" onClick={() => selectTurn(turn.turnNumber)}>Lihat giliran {turn.turnNumber}</button>
          </li>)}
        </ul> : <p role="status">Belum ada giliran untuk ditampilkan.</p>}
        {share && <div class="player-result-actions"><a class="secondary player-result-link" data-testid="postmatch-recap-link"
          href={`/?recap=${encodeURIComponent(room.code)}&from=seek-result#bagikan`}>Pratinjau ringkasan publik</a></div>}
      </>}
    </section>
  </PlayerResults>;
}

function SeekTurnClues({ turn }: { turn: SeekEngineTurnResult }) {
  const confirmed = turn.clues.filter(clue =>
    clue.status === "answered" || (clue.status === "timeout" && Boolean(clue.answerLabel)));
  if (!confirmed.length) return <p role="status">Belum ada petunjuk terkonfirmasi.</p>;
  return <ol class="player-result-list">
    {confirmed.map(clue => <li key={clue.id}>
      <strong>{clue.label}</strong>
      <p>{clue.answerLabel ? answerText(clue.answerLabel)
        : clue.family === "photo" ? "Foto diterima. Bukti foto berakhir bersama pertandingan." : "Jawaban terkonfirmasi."}</p>
    </li>)}
  </ol>;
}
