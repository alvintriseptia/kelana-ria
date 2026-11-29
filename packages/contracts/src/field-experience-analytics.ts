import type { FieldFeedbackReason, FieldFeedbackSurveyInput } from "./field-feedback.js";
import type { FieldLandmarkMetrics, FieldMetricCounts, FieldMetricsSummary } from "./field-metrics.js";
import type { RulebookFormat } from "./rulebook.js";

export type FieldAnalyticsSample<T> =
  | { state: "no-data" | "insufficient-cohort" }
  | { state: "available"; values: T };

export type FieldSurveyAnalytics =
  | { state: "in-progress" | "insufficient-cohort" | "unavailable" }
  | {
      state: "available";
      eligibleParticipants: number;
      distinctRespondents: number;
      submittedSurveys: number;
      responseRate: number;
      enjoyment: FieldAnalyticsSample<{ mean: number; answered: number; skipped: number }>;
      exploration: Record<
        Exclude<keyof FieldFeedbackSurveyInput, "note" | "enjoyment">,
        FieldAnalyticsSample<{ yes: number; no: number; skipped: number }>
      >;
    };

export type FieldReportAnalytics =
  | { state: "in-progress" | "no-data" | "insufficient-cohort" | "unavailable" }
  | { state: "available"; publishedReports: number; byReason: Partial<Record<FieldFeedbackReason, number>> };

export type FieldExperienceGameplayCounts = Pick<FieldMetricCounts,
  "completion" | "duration" | "sessionsEnded" | "checkIns" | "technicalErrors">;

export type FieldExperienceAnalytics = {
  testId: string;
  packId: string;
  packVersion: number;
  iteration: number;
  snapshotHash: string;
  format: RulebookFormat;
  minimumCohort: number;
  gameplay: { state: Exclude<FieldMetricsSummary["state"], "available"> | "unavailable" }
    | { state: "available"; counts: FieldExperienceGameplayCounts };
  surveys: FieldSurveyAnalytics;
  reports: FieldReportAnalytics;
  landmarks: FieldAnalyticsSample<(FieldLandmarkMetrics & { name: string })[]>
    | { state: "unsupported" | "unavailable-context" | "in-progress" | "deleted" | "unavailable" | "not-collected" };
};
