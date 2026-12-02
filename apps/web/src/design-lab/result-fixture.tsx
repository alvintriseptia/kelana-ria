import { useState } from "preact/hooks";
import type { ClaimTeamHistoryEvent, ClaimTeamMatchResult } from "@kelana-ria/contracts";
import { ResultExperience, type ResultProjection, type TeamJourney } from "../experience/ResultExperience";
import type { TeamRow } from "../experience/ClaimExperience";
import art from "../assets/map-tokens/literasi-pavilion.svg";
import { ownId } from "./fixtures";

type Outcome = "win" | "shared" | "loss";
type Scenario = Outcome | "pending" | "unavailable";
type History = "all" | "own" | "empty" | "unavailable";
type Metrics = "all" | "no-rank" | "no-clock" | "no-score" | "none";

function resultFixture(teams: TeamRow[], outcome: Outcome): ClaimTeamMatchResult {
  const rival = teams[0].id;
  const count = (id: string) => {
    if (id === ownId) return outcome === "loss" ? 2 : 3;
    if (id === rival) return outcome === "win" ? 2 : 3;
    return 0;
  };
  return {
    endedAt: 1_800_003_600_000,
    winnerTeamIds: outcome === "win" ? [ownId] : outcome === "shared" ? [rival, ownId] : [rival],
    standings: teams.map((team) => ({
      teamId: team.id,
      rank: team.id === ownId ? (outcome === "loss" ? 2 : 1) : team.id === rival ? (outcome === "win" ? 2 : 1) : 3,
      ownedLandmarks: count(team.id),
      uniqueDiscoveries: count(team.id),
    })).sort((left, right) => left.rank - right.rank),
  };
}

const landmarkNames: Record<string, string> = {
  taman: "Taman Literasi",
  tamanMarta: "Taman Martha",
  pelataran: "Pelataran Selatan",
  galeri: "Galeri Melawai",
  pasar: "Pasar Melawai",
  plaza: "Plaza Blok M",
};

function authorizedJourneys(result: ClaimTeamMatchResult, rival: string, history: History): TeamJourney[] {
  const visible = history === "all" ? result.standings
    : history === "own" || history === "empty" ? result.standings.filter((team) => team.teamId === ownId)
      : [];
  let sequence = 0;
  return visible.map((team) => {
    const landmarks = team.teamId === ownId ? ["pelataran", "tamanMarta", "taman"]
      : team.teamId === rival ? ["galeri", "pasar", "plaza"] : [];
    const allowed = history === "empty" ? [] : landmarks.slice(0, team.uniqueDiscoveries);
    const events = allowed.flatMap((landmarkId): ClaimTeamHistoryEvent[] => [
      { sequence: ++sequence, at: 1_800_000_000_000 + sequence * 1000, activity: "challenge", kind: "succeeded",
        teamId: team.teamId, landmarkId, photoCount: 0 },
      { sequence: ++sequence, at: 1_800_000_000_000 + sequence * 1000, activity: "ownership", kind: "acquired",
        teamId: team.teamId, landmarkId },
    ]);
    return { teamId: team.teamId, objectives: events.flatMap<TeamJourney["objectives"][number]>((event) => {
      if (event.activity === "challenge" && event.kind === "succeeded") {
        return [{ sequence: event.sequence, name: landmarkNames[event.landmarkId], action: "discovered" as const }];
      }
      if (event.activity === "ownership" && event.kind === "acquired") {
        return [{ sequence: event.sequence, name: landmarkNames[event.landmarkId], action: "acquired" as const }];
      }
      return [];
    }) };
  });
}

export function useResultPreview(teams: TeamRow[], metrics: Metrics, open: boolean, setOpen: (open: boolean) => void) {
  const [scenario, setScenario] = useState<Scenario>("shared");
  const [status, setStatus] = useState<Scenario>("shared");
  const [history, setHistory] = useState<History>("all");
  const [decorate, setDecorate] = useState(false);
  const [instance, setInstance] = useState(0);
  let projection: ResultProjection;
  if (status === "pending" || status === "unavailable") projection = { status };
  else {
    const outcome = resultFixture(teams, status);
    projection = {
      status: "confirmed", outcome,
      standings: outcome.standings.flatMap((standing) => {
        const team = teams.find((row) => row.id === standing.teamId);
        if (!team) return [];
        return [{ ...team, standing: {
          rank: metrics === "no-rank" || metrics === "none" ? undefined : standing.rank,
          uniqueDiscoveries: metrics === "no-score" || metrics === "none" ? undefined : standing.uniqueDiscoveries,
          ownedLandmarks: metrics === "no-score" || metrics === "none" ? undefined : standing.ownedLandmarks,
        } }];
      }),
      journeys: authorizedJourneys(outcome, teams[0].id, history),
    };
  }

  return {
    controls: <>
      <label>Keadaan hasil
        <select value={scenario} onChange={(event) => setScenario(event.currentTarget.value as Scenario)}>
          <option value="shared">Menang bersama</option><option value="win">Menang</option>
          <option value="loss">Selesai</option><option value="pending">Menunggu</option><option value="unavailable">Gagal</option>
        </select>
      </label>
      <label>Cakupan riwayat
        <select value={history} onChange={(event) => setHistory(event.currentTarget.value as History)}>
          <option value="all">Semua tim</option><option value="own">Tim kamu</option>
          <option value="empty">Kosong</option><option value="unavailable">Tidak tersedia</option>
        </select>
      </label>
      <button type="button" onClick={() => {
        setStatus(scenario);
        setDecorate(scenario !== "pending" && scenario !== "unavailable");
        setInstance(instance + 1);
        setOpen(true);
      }}>Pratinjau hasil akhir</button>
      {open && <>
        {status === "pending" && <button type="button" onClick={() => setStatus("shared")}>Konfirmasi hasil simulasi</button>}
        <button type="button" onClick={() => setDecorate(false)}>Simulasikan sambung ulang hasil</button>
        <button type="button" onClick={() => setOpen(false)}>Tutup pratinjau hasil</button>
      </>}
    </>,
    preview: open ? <ResultExperience key={instance} edition="Rediscover Blok M" art={art} ownTeamId={ownId}
      projection={projection} decorate={decorate} onRetry={() => setStatus("pending")} onSkip={() => setDecorate(false)} /> : null,
  };
}
