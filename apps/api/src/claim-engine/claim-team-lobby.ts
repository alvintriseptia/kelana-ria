import { isClaimTeamColor, type ClaimTeamColor, type ClaimTeamLobbyView, type ClaimTeamRoster, type ClaimTeamRules } from "@kelana-ria/contracts";

type LobbyTeam = ClaimTeamRoster & { ready: boolean; captainRevision: number; color?: ClaimTeamColor };
export type ClaimTeamLobbyState = LobbyTeam[];

export function createClaimTeamLobby(
  rules: ClaimTeamRules, roster: unknown, hasAccount: (id: string) => boolean, restored?: ClaimTeamLobbyState,
) {
  if (!Array.isArray(roster) || roster.length < rules.minTeams || roster.length > rules.maxTeams) return;
  const teams = new Map<string, LobbyTeam>();
  const members = new Map<string, LobbyTeam>();
  const captainTransfers = new Set<(teamId: string) => string | undefined>();
  for (const item of roster) {
    if (!item || typeof item.teamId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(item.teamId) ||
        typeof item.captainId !== "string" || Object.hasOwn(item, "captainIds") || teams.has(item.teamId) || !Array.isArray(item.memberIds) ||
        !item.memberIds.includes(item.captainId) || item.memberIds.length < rules.minTeamSize ||
        item.memberIds.length > rules.maxTeamSize) return;

    const state = restored?.find(team => team.teamId === item.teamId);
    const team: LobbyTeam = {
      teamId: item.teamId, memberIds: [...item.memberIds], captainId: item.captainId,
      ready: state?.ready ?? false, captainRevision: state?.captainRevision ?? 0,
      ...(state?.color && { color: state.color }),
    };
    teams.set(team.teamId, team);
    for (const member of team.memberIds) {
      if (typeof member !== "string" || !hasAccount(member) || members.has(member)) return;
      members.set(member, team);
    }
  }

  function view(packId: string, version: number, actor: string, organizer: boolean): ClaimTeamLobbyView | undefined {
    const team = members.get(actor);
    if (!team && !organizer) return;
    return {
      packId, version, isOrganizer: organizer,
      teamId: team?.teamId ?? null,
      isCaptain: team?.captainId === actor,
      teams: [...teams.values()].map(({ teamId, memberIds, ready, color }) => ({
        teamId, memberCount: memberIds.length, ready, ...(color && { color }),
      })),
      roster: [...teams.values()].filter(candidate => organizer || candidate === team)
        .map(({ teamId, memberIds, captainId }) => ({ teamId, memberIds: [...memberIds], captainId })),
    };
  }

  function setReady(actor: string, ready: unknown) {
    const team = members.get(actor);
    if (!team || team.captainId !== actor) return "captain-only";
    if (typeof ready !== "boolean") return "invalid-ready";
    team.ready = ready;
  }

  function setColor(actor: string, color: unknown) {
    const team = members.get(actor);
    if (!team || team.captainId !== actor) return "captain-only";
    if (!isClaimTeamColor(color)) return "invalid-team-color";
    team.color = color;
  }

  function transfer(actor: string, organizer: boolean, teamId: unknown, memberId: unknown) {
    const team = typeof teamId === "string" ? teams.get(teamId) : undefined;
    if (!team || (!organizer && team.captainId !== actor)) return "transfer-forbidden";
    if (typeof memberId !== "string" || members.get(memberId) !== team || memberId === team.captainId) {
      return "invalid-captain";
    }
    for (const onTransfer of captainTransfers) {
      const error = onTransfer(team.teamId);
      if (error) return error;
    }
    team.captainId = memberId;
    team.captainRevision++;
  }

  function memberAuthority(actor: string) {
    const team = members.get(actor);
    return team && {
      teamId: team.teamId,
      isCaptain: team.captainId === actor,
      captainRevision: team.captainRevision,
    };
  }

  function beforeCaptainTransfer(callback: (teamId: string) => string | undefined) {
    captainTransfers.add(callback);
  }

  return {
    view, setReady, setColor, transfer, memberAuthority, beforeCaptainTransfer,
    teamIds: [...teams.keys()],
    allReady: () => [...teams.values()].every(team => team.ready),
    snapshot: (): ClaimTeamLobbyState => structuredClone([...teams.values()]),
  };
}
