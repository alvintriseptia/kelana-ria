export type FieldFeedbackReason = "inaccessible" | "gps" | "confusing-clue" | "challenge-difficulty" | "safety" | "other";

export type FieldFeedbackContext = { kind: "landmark" | "challenge"; id: string };

export type FieldFeedbackReportInput = {
  reason: FieldFeedbackReason;
  context?: FieldFeedbackContext;
  note?: string;
};

export type FieldFeedbackSurveyInput = {
  enjoyment?: 1 | 2 | 3 | 4 | 5;
  discovered?: boolean;
  learned?: boolean;
  exploreFurther?: boolean;
  joinAgain?: boolean;
  note?: string;
};

export type FieldFeedbackReport = FieldFeedbackReportInput & { revision: number; withdrawn: boolean };
export type FieldFeedbackSurvey = { revision: number; response?: FieldFeedbackSurveyInput };
export type FieldFeedbackMine = { reports: FieldFeedbackReport[]; survey: FieldFeedbackSurvey; surveyEligible: boolean };

export type FieldFeedbackSummary = {
  testId: string;
  packVersion: number;
  iteration: number;
  snapshotHash: string;
  eligibleParticipants: number;
  distinctRespondents: number;
  answeredSurveys: number;
  responseRate: number | null;
  missing: Record<"enjoyment" | "discovered" | "learned" | "exploreFurther" | "joinAgain", number>;
  reports: (FieldFeedbackReportInput & { roomCode: string })[];
  surveys: FieldFeedbackSurveyInput[];
};
