import type { FieldFeedbackReason } from "@kelana-ria/contracts";

export const fieldFeedbackReasons: Record<FieldFeedbackReason, string> = {
  inaccessible: "Lokasi sulit diakses",
  gps: "GPS bermasalah",
  "confusing-clue": "Petunjuk membingungkan",
  "challenge-difficulty": "Tantangan terlalu sulit",
  safety: "Kendala keselamatan",
  other: "Kendala lain",
};

export const surveyQuestions = {
  discovered: "Menemukan tempat baru?",
  learned: "Belajar sesuatu yang baru?",
  exploreFurther: "Ingin menjelajahi area ini lagi?",
  joinAgain: "Mau ikut permainan lagi?",
} as const;
