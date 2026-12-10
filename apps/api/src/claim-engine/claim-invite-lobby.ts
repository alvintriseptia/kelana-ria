import { createHash } from "node:crypto";
import { isClaimTeamColor, type ClaimTeamColor, type ClaimTeamLobbyView, type ClaimTeamRules } from "@kelana-ria/contracts";
import type { ClaimTeamLobbyState } from "./claim-team-lobby.js";

type Player = { id: string; name: string };
type Team = { teamId: string; name: string; captainId: string | null; ready: boolean; players: Player[]; color?: ClaimTeamColor };
type Capacity = Pick<ClaimTeamRules, "maxTeams" | "maxTeamSize">;
export type ClaimInviteLobby = {
  code: string;
  nextTeam: number;
  teams: Team[];
  addRequests: { id: string; name: string }[];
  capacity?: Capacity;
  fixedTeams?: true;
};
type Minimums = Pick<ClaimTeamRules, "minTeams" | "minTeamSize">;

function defaultTeam(number: number): Team {
  return { teamId: `team-${number}`, name: `Tim ${number}`, captainId: null, ready: false, players: [] };
}

export function createClaimInviteLobby(code: string, minTeams: number, capacity?: Capacity, fixedTeams?: true): ClaimInviteLobby {
  return { code, nextTeam: minTeams + 1, teams: Array.from({ length: minTeams }, (_, i) => defaultTeam(i + 1)),
    addRequests: [], ...(capacity && { capacity }), ...(fixedTeams && { fixedTeams }) };
}

export function invitePlayerId(roomId: string, credential: string) {
  return createHash("sha256").update(JSON.stringify([roomId, credential])).digest("base64url");
}

function cleanName(value: unknown) {
  if (typeof value !== "string") return "";
  const name = value.replace(/[\u0000-\u001F\u007F]/g, " ").trim().replace(/\s+/g, " ");
  return name.length <= 32 ? name : "";
}

const summary = (team: Team) => ({ teamId: team.teamId, name: team.name, memberCount: team.players.length });
const normalized = (name: string) => name.normalize("NFKC").toLocaleLowerCase("id");
export const findInviteTeam = (lobby: ClaimInviteLobby, playerId: string) =>
  lobby.teams.find(team => team.players.some(player => player.id === playerId));

export function invitation<T extends { packId: string; version: number; title: string }>(lobby: ClaimInviteLobby, key: T) {
  return { ...key, teams: lobby.teams.map(summary), ...(lobby.capacity && { maxTeamSize: lobby.capacity.maxTeamSize }) };
}

export function inviteLobbyView(lobby: ClaimInviteLobby, key: Pick<ClaimTeamLobbyView, "packId" | "version">,
  title: string, rules: Minimums, actor: string, organizer: boolean, startedView?: ClaimTeamLobbyView): ClaimTeamLobbyView {
  const own = findInviteTeam(lobby, actor);
  const visible = lobby.teams.filter(team => organizer || team === own);
  const names = Object.fromEntries(visible.flatMap(team => team.players.map(player => [player.id, player.name])));
  const view = startedView ?? {
    packId: key.packId, version: key.version, isOrganizer: organizer, teamId: own?.teamId ?? null,
    isCaptain: own?.captainId === actor,
    teams: lobby.teams.map(team => ({ ...summary(team), ready: team.ready, ...(team.color && { color: team.color }) })),
    roster: visible.flatMap(team => team.captainId ? [{
      teamId: team.teamId, captainId: team.captainId, memberIds: team.players.map(player => player.id),
    }] : []),
  };
  const teamNames = new Map(lobby.teams.map(team => [team.teamId, team.name]));
  return { ...view, teams: view.teams.map(team => ({ ...team, name: teamNames.get(team.teamId) })),
    invite: { code: lobby.code, title, minTeams: rules.minTeams, minTeamSize: rules.minTeamSize,
    names, playerId: own ? actor : null, ...lobby.capacity, ...(lobby.fixedTeams && { fixedTeams: lobby.fixedTeams }) } };
}

export function inviteMatchRoster(lobby: ClaimInviteLobby, rules: Minimums): ClaimTeamLobbyState | undefined {
  if (lobby.teams.length < rules.minTeams || (lobby.capacity && lobby.teams.length > lobby.capacity.maxTeams)) return;
  const roster: ClaimTeamLobbyState = [];
  for (const team of lobby.teams) {
    if (!team.ready || !team.captainId || team.players.length < rules.minTeamSize ||
        (lobby.capacity && team.players.length > lobby.capacity.maxTeamSize)) return;
    roster.push({ teamId: team.teamId, captainId: team.captainId, memberIds: team.players.map(player => player.id),
      ready: true, captainRevision: 0, ...(team.color && { color: team.color }) });
  }
  return roster;
}

export function editInviteLobby(lobby: ClaimInviteLobby, actor: string, organizer: boolean, rules: Minimums,
  input: Record<string, unknown>): string | undefined {
  const own = findInviteTeam(lobby, actor);
  const team = lobby.teams.find(team => team.teamId === input.teamId);
  switch (input.type) {
    case "join-claim-invite": {
      if (own) return;
      if (!team) return "choose-team";
      if (lobby.capacity && team.players.length >= lobby.capacity.maxTeamSize) return "claim-team-full";
      const name = cleanName(input.name);
      if (!name) return "invalid-player-name";
      if (lobby.teams.some(team => team.players.some(player => normalized(player.name) === normalized(name)))) {
        return "duplicate-player-name";
      }
      team.players.push({ id: actor, name });
      team.captainId ??= actor;
      team.ready = false;
      return;
    }
    case "save-claim-invite-team": {
      if (!organizer) return "organizer-only";
      const name = cleanName(input.name);
      if (!name) return "invalid-team-name";
      const edit = input.teamId !== undefined;
      if (edit && !team) return "choose-team";
      if (!edit && lobby.fixedTeams) return "invalid-request";
      const requestId = input.requestId;
      if (!edit) {
        if (typeof requestId !== "string" || !/^[\w-]{8,100}$/.test(requestId)) return "invalid-request";
        const previous = lobby.addRequests.find(request => request.id === requestId);
        if (previous) return previous.name === name ? undefined : "action-conflict";
        if (lobby.capacity && lobby.teams.length >= lobby.capacity.maxTeams) return "claim-team-limit";
      }
      if (lobby.teams.some(candidate => candidate !== team && normalized(candidate.name) === normalized(name))) {
        return "duplicate-team-name";
      }
      if (team) team.name = name;
      else if (typeof requestId === "string") {
        const added = { ...defaultTeam(lobby.nextTeam++), name };
        lobby.teams.push(added);
        lobby.addRequests.push({ id: requestId, name });
      }
      return;
    }
    case "remove-claim-invite-team":
      if (!organizer) return "organizer-only";
      if (lobby.fixedTeams) return "invalid-request";
      if (!team) return;
      if (team.players.length) return "team-not-empty";
      lobby.teams = lobby.teams.filter(candidate => candidate !== team);
      return;
    case "move-claim-invite-player": {
      const playerId = input.memberId ?? actor;
      if (typeof playerId !== "string" || (!organizer && playerId !== actor)) return "organizer-only";
      if (input.teamId !== null && !team) return "choose-team";
      const from = findInviteTeam(lobby, playerId);
      if (!from) return team ? "choose-team" : undefined;
      if (from === team) return;
      if (team && lobby.capacity && team.players.length >= lobby.capacity.maxTeamSize) return "claim-team-full";
      if (from.captainId === playerId && from.players.length > 1) return "transfer-before-moving";
      const player = from.players.find(candidate => candidate.id === playerId)!;
      from.players = from.players.filter(candidate => candidate !== player);
      if (from.captainId === playerId) from.captainId = null;
      from.ready = false;
      if (team) {
        team.players.push(player);
        team.captainId ??= playerId;
        team.ready = false;
      }
      return;
    }
    case "set-claim-team-color":
      if (!own || own.captainId !== actor) return "captain-only";
      if (!isClaimTeamColor(input.color)) return "invalid-team-color";
      own.color = input.color;
      return;
    case "set-claim-team-ready":
      if (!own || own.captainId !== actor) return "captain-only";
      if (typeof input.ready !== "boolean") return "invalid-ready";
      if (input.ready && own.players.length < rules.minTeamSize) return "team-needs-players";
      own.ready = input.ready;
      return;
    case "transfer-claim-captain":
      if (!team || (!organizer && team.captainId !== actor)) return "transfer-forbidden";
      if (typeof input.memberId !== "string" || team.captainId === input.memberId ||
          !team.players.some(player => player.id === input.memberId)) return "invalid-captain";
      team.captainId = input.memberId;
      team.ready = false;
      return;
    default:
      return "invalid-request";
  }
}
