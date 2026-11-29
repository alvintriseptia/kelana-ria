import type { RulebookFormat, RulebookPlayMode } from "./rulebook.js";

export type FieldIterationPlan = {
  hypothesis?: string;
  changeSummary?: string;
  conditions?: string;
  participantCount?: number;
};

export type FieldIterationNote = { id: string; kind: "observation" | "next-action"; text: string; at: number };

export type FieldComparisonIteration = {
  testId: string;
  label: string;
  packVersion: number;
  iteration: number;
  snapshotHash: string;
  stoppedAt: number | null;
  modes: RulebookPlayMode[];
  checkInModes?: RulebookPlayMode[];
  participantCount: number | null;
  plan?: FieldIterationPlan;
  notes: FieldIterationNote[];
};

export type FieldComparisonMetricId =
  | "completion" | "duration" | "enjoyment" | "response"
  | "discovered" | "learned" | "explore-further" | "join-again" | "verified-check-ins";

export type FieldComparisonChange =
  | "version" | "snapshot" | "modes" | "check-in-modes" | "rules" | "targets" | "survey" | "conditions" | "cohort";

export type FieldComparisonValue =
  | { state: "pending" | "withheld" | "no-data" | "unavailable" }
  | { state: "available"; value: number; denominator: number; numerator?: number; skipped?: number };

export type FieldComparisonDelta =
  | { state: "incomplete" | "incompatible" | "unknown-mode" | "no-data" }
  | { state: "available"; value: number };

export type FieldComparisonMetric = {
  id: FieldComparisonMetricId;
  unit: "percentage-points" | "minutes" | "rating-points";
  values: FieldComparisonValue[];
  deltas: FieldComparisonDelta[];
};

export type FieldIterationComparison = {
  packId: string;
  format: RulebookFormat;
  iterations: FieldComparisonIteration[];
  changes: FieldComparisonChange[][];
  metrics: FieldComparisonMetric[];
};
