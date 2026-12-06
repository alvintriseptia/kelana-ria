import type {
  SeekPlaytestControlCounts,
  SeekPlaytestMode,
  SeekPlaytestReport,
  SeekPlaytestSpeed,
  SeekSandboxAuditEntry,
} from "@kelana-ria/contracts";
import type { SeekEngineMatch } from "./seek-engine.js";

export type SeekPlaytestStats = {
  cardActivations: number;
  cursesApplied: number;
};

export type SeekPlaytestReportInput = {
  roomCode: string;
  mode: SeekPlaytestMode;
  speed: SeekPlaytestSpeed;
  match: SeekEngineMatch;
  audit: readonly SeekSandboxAuditEntry[];
  stats: SeekPlaytestStats;
};

export function buildSeekPlaytestReport(
  mode: SeekPlaytestMode,
  input?: SeekPlaytestReportInput,
): SeekPlaytestReport {
  if (!input || input.match.startedAt === null) {
    return {
      mode,
      state: "no-data",
      ...(input ? { roomCode: input.roomCode } : {}),
    };
  }
  const startedAt = input.match.startedAt;
  const { match, roomCode, speed, audit, stats } = input;
  if (!match.outcome) {
    return {
      mode,
      state: "in-progress",
      roomCode,
    };
  }

  const allQuestions = [
    ...match.turns.flatMap((turn) => turn.clues),
    ...match.questions.filter((q) => !match.turns.some((turn) => turn.clues.some((c) => c.id === q.id))),
  ];
  const questions = {
    asked: allQuestions.length,
    answered: 0,
    vetoed: 0,
    timedOut: 0,
  };
  for (const question of allQuestions) {
    if (question.status === "answered") questions.answered++;
    else if (question.status === "vetoed") questions.vetoed++;
    else if (question.status === "timeout") questions.timedOut++;
  }

  const controls: SeekPlaytestControlCounts = {
    pause: 0,
    resume: 0,
    advance: 0,
    "phase-end": 0,
    "grant-card": 0,
  };
  for (const entry of audit) {
    controls[entry.action.type]++;
  }

  const totalPlannedTurns = match.pack.session.turnMode === "everyone_hides_once"
    ? match.seats.length
    : Math.max(1, match.pack.session.fixedTurnCount ?? match.seats.length);

  return {
    mode,
    state: "available",
    roomCode,
    speed,
    playersCount: match.seats.length,
    turnsCompleted: match.turns.length,
    totalPlannedTurns,
    outcomeReason: match.outcome.reason,
    durationGameMs: Math.max(0, match.outcome.at - startedAt),
    questions,
    cardActivations: stats.cardActivations,
    cursesApplied: stats.cursesApplied,
    turns: match.turns.map((turn) => ({
      turnNumber: turn.turnNumber,
      reason: turn.reason,
      rawHidingMs: turn.rawHidingMs,
      adjustedMs: turn.adjustedMs,
    })),
    ...(mode === "sandbox" ? { controls } : {}),
  };
}
