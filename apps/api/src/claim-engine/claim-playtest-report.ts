import type {
  ClaimPlaytestReport, ClaimSandboxAuditEntry, ClaimTabletopSpeed, ClaimTeamHistoryEvent, ClaimTeamMatchResult,
} from "@kelana-ria/contracts";

const minimumTeams = 3;

type ReportInput = {
  speed: ClaimTabletopSpeed;
  startedAt?: number;
  result: ClaimTeamMatchResult | null;
  events: readonly ClaimTeamHistoryEvent[];
  audit?: readonly ClaimSandboxAuditEntry[];
};

export function claimPlaytestReport(
  mode: ClaimPlaytestReport["mode"],
  room?: ReportInput,
): ClaimPlaytestReport {
  const metadata = { mode, minimumTeams };
  if (!room || room.startedAt === undefined) return { ...metadata, state: "no-data" };
  if (!room.result) return { ...metadata, state: "in-progress" };
  const { result, startedAt } = room;
  // Use distinct participating teams. An invited account on the roster does not prove participation.
  const teamsStarted = result.standings.length;
  if (teamsStarted < minimumTeams) return { ...metadata, state: "insufficient-cohort" };

  const attempts = { started: 0, succeeded: 0, failed: 0, canceled: 0 };
  const queueWait = { completedWaits: 0, totalGameMs: 0, acquired: 0 };
  const waiting = new Map<string, { landmarkId: string; at: number }>();
  let cardActivations = 0;
  for (const event of room.events) {
    if (event.activity === "challenge") {
      if (event.kind === "started") attempts.started++;
      else if (event.kind === "succeeded") attempts.succeeded++;
      else if (event.reason === "game-ended" || event.reason === "landmark-locked" || event.reason === "landmark-claimed") {
        attempts.canceled++;
      } else {
        attempts.failed++;
      }
    } else if (event.activity === "ownership" && event.kind === "queued") {
      waiting.set(event.teamId, { landmarkId: event.landmarkId, at: event.at });
    } else if (event.activity === "ownership" && event.kind === "right-closed") {
      const entry = waiting.get(event.teamId);
      if (!entry || entry.landmarkId !== event.landmarkId || event.at < entry.at) continue;
      waiting.delete(event.teamId);
      queueWait.completedWaits++;
      queueWait.totalGameMs += event.at - entry.at;
      if (event.reason === "acquired") queueWait.acquired++;
    } else if ((event.activity === "tactical" && event.kind === "activated") ||
        (event.activity === "ownership" && event.kind === "protection-extended")) {
      cardActivations++;
    }
  }

  // Count accepted controls, including commands later superseded or canceled by cutoff.
  const controls = { pause: 0, resume: 0, advance: 0, teleport: 0, "grant-card": 0, "force-outcome": 0 };
  for (const entry of room.audit ?? []) controls[entry.action.type]++;

  return {
    ...metadata,
    state: "available",
    speed: room.speed,
    teamsStarted,
    durationGameMs: result.endedAt - startedAt,
    attempts,
    discoveries: result.standings.reduce((sum, team) => sum + team.uniqueDiscoveries, 0),
    queueWait,
    cardActivations,
    result: {
      ownedLandmarks: result.standings.reduce((sum, team) => sum + team.ownedLandmarks, 0),
      winningTeams: result.winnerTeamIds.length,
    },
    ...(mode === "sandbox" && { controls }),
  };
}
