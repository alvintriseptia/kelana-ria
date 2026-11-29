export type FieldTerminalOutcome = "completed" | "abandoned" | "canceled" | "time-limit";
export type FieldCheckInKind = "start" | "landmark" | "regroup" | "seek-position";
export type FieldTechnicalError = "gps-denied" | "gps-unavailable" | "gps-timeout" | "connection";

type Participant = { participantId: string };

export type FieldMetricEventV1 = {
  version: 1;
  // Identity is scoped to one field iteration. No account, name, or device ID is stored.
  testId: string;
  roomCode: string;
  at: number;
} & (
  | { type: "session-start"; source: "server" }
  | { type: "session-end"; source: "server"; outcome: FieldTerminalOutcome; durationMs?: number }
  | ({ type: "participant-start" | "participant-leave"; source: "server" } & Participant)
  | ({ type: "check-in"; source: "server"; kind: FieldCheckInKind; outcome: "verified" | "rejected"; landmarkId?: string } & Participant)
  | ({ type: "challenge"; source: "server"; outcome: "attempted" | "completed" | "rejected"; landmarkId?: string } & Participant)
  | ({ type: "clue"; source: "server"; outcome: "asked" | "answered" } & Participant)
  | ({ type: "technical-error"; source: "server" | "client"; error: FieldTechnicalError } & Participant)
);

export type FieldMetricCounts = {
  participantsStarted: number;
  participantsLeft: number;
  sessionsStarted: number;
  sessionsEnded: Record<FieldTerminalOutcome, number>;
  completion: { numerator: number; denominator: number };
  duration: { sampleCount: number; meanMs: number | null };
  checkIns: Record<FieldCheckInKind, { verified: number; rejected: number }>;
  challenges: { attempted: number; completed: number; rejected: number };
  clues: { asked: number; answered: number };
  technicalErrors: Record<"client" | "server", Record<FieldTechnicalError, number>>;
};

export type FieldLandmarkMetrics = {
  landmarkId: string;
  checkIns?: FieldMetricCounts["checkIns"]["landmark"];
  challengeStarts?: number;
  challengeResults?: Pick<FieldMetricCounts["challenges"], "completed" | "rejected">;
};

export type FieldMetricsSummary = {
  version: 1;
  source: "field";
  testId: string;
  packId: string;
  packVersion: number;
  iteration: number;
  snapshotHash: string;
  format: "claim-the-city" | "hide-and-seek";
  minimumCohort: number;
  retentionDays: number;
} & (
  | { state: "not-collected" | "in-progress" | "insufficient-cohort" | "deleted" }
  | { state: "available"; counts: FieldMetricCounts; landmarkContext?: { available: true; entries: FieldLandmarkMetrics[] } }
);
