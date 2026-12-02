import { useState } from "preact/hooks";
import type { ClaimTeamLobbyView } from "@kelana-ria/contracts";
import { RoomPreparation, TeamRosterLobby, type EntryRoom, type PreparationTask } from "../experience/EntryExperience";
import type { TeamRow } from "../experience/ClaimExperience";
import artwork from "../assets/map-tokens/literasi-pavilion.svg";
import { ownId } from "./fixtures";

const names = ["Ayu", "Bagas", "Citra", "Damar", "Eka", "Faris", "Gita", "Hana"];
const labels = { session: "Sesi tim", board: "Papan permainan" };
type Scenario = "instant" | "slow" | "failed";

function projectedRoom(teams: TeamRow[], roster: "full" | "own" | "empty"): EntryRoom {
  const visibleTeams = roster === "empty" ? [] : roster === "own" ? teams.filter((team) => team.id === ownId) : teams;
  const lobby: ClaimTeamLobbyView = {
    packId: "fixture-blok-m",
    version: 1,
    isOrganizer: false,
    teamId: ownId,
    isCaptain: false,
    teams: visibleTeams.map((team, index) => ({
      teamId: team.id, memberCount: team.id === ownId ? names.length : index === 2 ? 0 : 3,
      ready: team.id !== ownId && index !== 2,
    })),
    roster: visibleTeams.map((team, index) => ({
      teamId: team.id, captainId: team.id + "-0",
      memberIds: names.slice(0, team.id === ownId ? names.length : index === 2 ? 0 : 3).map((_, n) => team.id + "-" + n),
    })),
  };
  return {
    edition: "Rediscover Blok M", art: artwork, roomCode: "SIM-BLOK-M", ownTeamId: lobby.teamId,
    teams: visibleTeams.map((team, index) => {
      const summary = lobby.teams[index];
      const roster = lobby.roster[index];
      return {
        ...team, ...summary,
        members: roster.memberIds.map((id, n) => ({
          id, name: names[n], captain: id === roster.captainId, viewer: team.id === ownId && n === 1,
        })),
      };
    }),
  };
}

export function useEntryPreview(teams: TeamRow[], onOpen: () => void) {
  const [surface, setSurface] = useState<"board" | "lobby" | "prep">("board");
  const [scenario, setScenario] = useState<Scenario>("instant");
  const [roster, setRoster] = useState<"full" | "own" | "empty">("full");
  const [connected, setConnected] = useState(true);
  const [decorate, setDecorate] = useState(false);
  const [tasks, setTasks] = useState<PreparationTask[]>([]);

  function start(next: Scenario) {
    onOpen();
    setScenario(next);
    setConnected(true);
    const boardStatus = next === "instant" ? "ready" : next === "failed" ? "failed" : "waiting";
    setTasks([
      { id: "session", label: labels.session, status: "ready" },
      { id: "board", label: labels.board, status: boardStatus },
    ]);
    setDecorate(next !== "instant");
    setSurface("prep");
  }

  const room = projectedRoom(teams, roster);
  const active = surface === "prep" && connected && tasks.every((task) => task.status === "ready") ? "board" : surface;
  const controls = <>
    <label>Cakupan daftar tim
      <select value={roster} onChange={(event) => setRoster(event.currentTarget.value as typeof roster)}>
        <option value="full">Semua tim</option><option value="own">Tim kamu</option><option value="empty">Kosong</option>
      </select>
    </label>
    <button type="button" onClick={() => { onOpen(); setConnected(true); setSurface("lobby"); }}>Pratinjau lobi tim</button>
    <label>Kesiapan sesi
      <select value={scenario} onChange={(event) => setScenario(event.currentTarget.value as Scenario)}>
        <option value="instant">Sudah siap</option><option value="slow">Masih memuat</option><option value="failed">Peta gagal</option>
      </select>
    </label>
    <button type="button" onClick={() => start(scenario)}>Pratinjau persiapan</button>
    {active === "prep" && <button type="button" disabled={tasks.some((task) => task.status === "failed") || !connected}
      onClick={() => setTasks((current) => current.map((task) => task.id === "board" ? { ...task, status: "ready" } : task))}>Papan siap dalam simulasi</button>}
    {active !== "board" && <button type="button" onClick={() => {
      setConnected(!connected);
      setDecorate(false);
    }}>Simulasikan koneksi ruang</button>}
    {active !== "board" && <button type="button" onClick={() => setSurface("board")}>Pratinjau papan</button>}
  </>;
  const preview = active === "lobby"
    ? <TeamRosterLobby room={room} connection={connected ? "connected" : "reconnecting"} />
    : active === "prep"
      ? <RoomPreparation room={room} mission="Jelajahi Blok M dan temukan landmark." tasks={tasks} reconnecting={!connected} decorate={decorate}
          onSkip={() => setDecorate(false)} onRetry={(id) => {
            setTasks(tasks.map((task) => task.id === id ? { ...task, status: "waiting" } : task));
            setDecorate(false);
          }} />
      : null;
  return { controls, preview, reset: () => {
    setSurface("board");
    setScenario("instant");
    setRoster("full");
  } };
}
