import type { ClaimTeamMatchResult } from "@kelana-ria/contracts";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { animateSheetIn } from "../game-motion";
import type { TeamRow } from "./ClaimExperience";
import "./result.css";

type ObjectiveFact = { sequence: number; name: string; action: "discovered" | "acquired" | "locked" };
export type TeamJourney = { teamId: string; objectives: ObjectiveFact[] };
export type ResultProjection =
  | { status: "pending" | "unavailable" }
  | {
    status: "confirmed";
    outcome: Pick<ClaimTeamMatchResult, "endedAt" | "winnerTeamIds">;
    standings: TeamRow[];
    journeys: TeamJourney[];
  };

function Score({ standing }: Pick<TeamRow, "standing">) {
  return <>
    {standing?.ownedLandmarks !== undefined && <strong>{standing.ownedLandmarks} landmark</strong>}
    {standing?.uniqueDiscoveries !== undefined && <small>{standing.uniqueDiscoveries} penemuan</small>}
  </>;
}

const objectiveLabels: Record<ObjectiveFact["action"], string> = {
  discovered: "Ditemukan",
  acquired: "Dikuasai",
  locked: "Dikunci",
};

export function ResultExperience({ edition, art, ownTeamId, projection, decorate, onRetry, onSkip }: {
  edition: string;
  art: string;
  ownTeamId: string | null;
  projection: ResultProjection;
  decorate: boolean;
  onRetry(): void;
  onSkip(): void;
}) {
  const headline = useRef<HTMLHeadingElement>(null);
  const decoration = useRef<HTMLImageElement>(null);
  const detail = useRef<HTMLHeadingElement>(null);
  const focusDetail = useRef(false);
  const [requestedTeam, setRequestedTeam] = useState<string | null>(ownTeamId);
  const standings = projection.status === "confirmed" ? projection.standings : [];
  const journeys = projection.status === "confirmed" ? projection.journeys : [];
  const available = standings.filter((team) => journeys.some((journey) => journey.teamId === team.id));
  const selected = available.find((team) => team.id === requestedTeam)
    ?? available.find((team) => team.id === ownTeamId)
    ?? available[0];
  const journey = journeys.find((row) => row.teamId === selected?.id);
  const own = standings.find((team) => team.id === ownTeamId);

  useLayoutEffect(() => {
    if (!decorate || !decoration.current) return;
    const image = decoration.current;
    const stop = animateSheetIn(image, { offsetY: 6, fromScale: 1.06, preset: "dramatic" });
    return () => {
      stop();
      image.style.removeProperty("transform");
      image.style.removeProperty("opacity");
    };
  }, [decorate]);

  useLayoutEffect(() => {
    if (focusDetail.current) {
      focusDetail.current = false;
      detail.current?.focus();
    }
  }, [selected?.id]);

  if (projection.status !== "confirmed") return <article class="exp-play result-frame result-waiting" aria-label="Hasil pertandingan">
    <div class="result-scroll">
      <p>{edition}</p>
      <h1 ref={headline} tabIndex={-1}>{projection.status === "pending" ? "Menyiapkan hasil" : "Hasil belum tersedia"}</h1>
      <p role="status">{projection.status === "pending"
        ? "Menunggu konfirmasi hasil akhir pertandingan."
        : "Hasil akhir gagal dimuat. Coba muat kembali."}</p>
      {projection.status === "unavailable" && <button class="exp-primary" type="button" onClick={() => {
        onRetry();
        headline.current?.focus();
      }}>Coba lagi</button>}
    </div>
  </article>;

  const winners = projection.outcome.winnerTeamIds;
  const ownWon = ownTeamId !== null && winners.includes(ownTeamId);
  const headlineText = ownWon ? (winners.length > 1 ? "Menang bersama" : "Tim kamu menang") : "Pertandingan selesai";
  const winnerNames = winners.flatMap((id) => standings.find((team) => team.id === id)?.name ?? []);
  return <article class="exp-play result-frame" aria-label="Hasil pertandingan">
    <div class="result-scroll">
      <header class="result-hero" data-own-won={ownWon}>
        <img ref={decoration} src={art} alt="" />
        <div class="result-hero-copy">
          <p>{edition}</p>
          <h1 ref={headline} tabIndex={-1}>{headlineText}</h1>
          {winnerNames.length > 0 && <p>{winners.length > 1 ? "Pemenang bersama" : "Pemenang"} · {winnerNames.join(", ")}</p>}
          {decorate && <button type="button" onClick={() => {
            onSkip();
            headline.current?.focus();
          }}>Lewati animasi hasil</button>}
        </div>
      </header>
      <div class="result-body">
        {own && <section class="result-own" aria-label="Ringkasan tim kamu">
          <h2>{own.name}</h2>
          <p>Tim kamu</p>
          <Score standing={own.standing} />
        </section>}
        <section aria-label="Peringkat akhir">
          <h2>Peringkat akhir</h2>
          {standings.length ? <ol class="result-standings">
            {standings.map((team) => <li key={team.id}>
              <span class="result-rank">{team.standing?.rank !== undefined ? "#" + team.standing.rank : ""}</span>
              <span class="result-emblem" aria-hidden="true" style={{ "--result-team": team.color }}>{team.emblem}</span>
              <span><strong>{team.name}</strong>{team.id === ownTeamId && <small>Tim kamu</small>}</span>
              <span class="result-score"><Score standing={team.standing} /></span>
            </li>)}
          </ol> : <p>Belum ada peringkat yang tersedia.</p>}
        </section>
        <section aria-label="Perjalanan tim">
          <h2>Perjalanan tim</h2>
          {available.length > 0 && <div class="result-team-picker" role="group" aria-label="Pilih perjalanan">
            {available.map((team) => <button key={team.id} type="button" aria-pressed={team.id === selected?.id}
              onClick={() => {
                if (team.id === selected?.id) detail.current?.focus();
                else {
                  focusDetail.current = true;
                  setRequestedTeam(team.id);
                }
              }}>{team.name}</button>)}
          </div>}
          {selected && <h3 ref={detail} tabIndex={-1}>{selected.name}</h3>}
          {journey?.objectives.length ? <ol class="result-objectives">
            {journey.objectives.map((objective) => <li key={objective.sequence}>
              <span>{objectiveLabels[objective.action]}</span><strong>{objective.name}</strong>
            </li>)}
          </ol> : <p role="status">{selected ? "Belum ada catatan perjalanan tim." : "Riwayat perjalanan tidak tersedia."}</p>}
        </section>
        <p class="result-thanks">Terima kasih sudah menjelajahi kota bersama.</p>
      </div>
    </div>
  </article>;
}
