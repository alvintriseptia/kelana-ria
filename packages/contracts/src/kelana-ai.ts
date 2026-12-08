import type {
  GeoAttribution,
  GeoCoordinate,
  GeoPoi,
  GeoStation,
  HideSeekQuestionFamily,
  RulebookDifficulty,
  RulebookFormat,
  RulebookValidationIssue,
} from "./rulebook.js";
import type {
  ClaimChallengeItem,
  ClaimTeamChallenge,
  ClaimTeamLandmarkDefinition,
} from "./rulebook-claim.js";
import type {
  StudioKnowledgeDocSummary,
  StudioObservationPattern,
  StudioPoiCategory,
  StudioResolvedPinpoint,
} from "./studio-cocreator.js";

export type KelanaAiMode = "live" | "recorded-rehearsal" | "template-fallback";

export type KelanaAiQuotaSummary = {
  mode: KelanaAiMode;
  accountUsed: number;
  accountLimit: number;
  accountRemaining: number;
  dailyUsed: number;
  dailyLimit: number;
  dailyRemaining: number;
  active: number;
  concurrentLimit: number;
  resetsAtUtc: string;
  isElevatedTier?: boolean;
  tokensToday?: {
    prompt: number;
    completion: number;
    total: number;
  };
};

export type KelanaFieldOrigin = "creator" | "suggested" | "undecided" | "approved";

export type KelanaBriefField<T> = {
  value: T;
  origin: KelanaFieldOrigin;
  note?: string;
};

export type KelanaFormatChoice = "undecided" | RulebookFormat;

export type KelanaIntensity = "santai" | "sedang" | "intensif";

export type KelanaMobility =
  | "jalan_kaki"
  | "transit_dan_jalan"
  | "aksesibel_ramah_kursi_roda";

export type KelanaOpenDecision = {
  id: string;
  field: string;
  question: string;
  consequentialReason: string;
  options: Array<{
    label: string;
    value: string;
    description?: string;
  }>;
};

export type KelanaDirectionOption = {
  id: string;
  title: string;
  subtitle: string;
  themeDirection: string;
  tone: string;
  suggestedFormat: RulebookFormat;
  note: string;
};

export type KelanaLivingBrief = {
  briefRevision: number;
  intent: KelanaBriefField<string>;
  areaLabel: KelanaBriefField<string>;
  areaPresetId?: string;
  boundaryPolygon?: GeoCoordinate[];
  startHint?: GeoCoordinate;
  format: KelanaBriefField<KelanaFormatChoice>;
  themeDirection: KelanaBriefField<string>;
  tone: KelanaBriefField<string>;
  audience: KelanaBriefField<string>;
  durationMinutes: KelanaBriefField<number>;
  teamCount: KelanaBriefField<number>;
  teamSizeLabel: KelanaBriefField<string>;
  intensity: KelanaBriefField<KelanaIntensity>;
  mobility: KelanaBriefField<KelanaMobility>;
  constraints: KelanaBriefField<string[]>;
  guideDocIds: string[];
  openDecisions: KelanaOpenDecision[];
  conflicts: string[];
  readyForPlan: boolean;
  directions: KelanaDirectionOption[];
};

export type KelanaBriefTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: string;
  mode?: KelanaAiMode;
  fallbackReason?: string;
  privateGuideLocalOnly?: boolean;
};

export type KelanaNarrativeTheme = {
  id: string;
  name: string;
  description: string;
  nonZoneNote: string;
};

export type KelanaChallengeMixItem = {
  pattern: StudioObservationPattern | "clue_family";
  label: string;
  targetCount: number;
  rationale: string;
};

export type KelanaPlanDiffEntry = {
  section: string;
  label: string;
  before: string;
  after: string;
};

export type KelanaDesignPlan = {
  planVersion: number;
  briefRevision: number;
  ruleset: "claim-city-rulebook-v2" | "hide-seek-rulebook-v1";
  format: RulebookFormat;
  title: string;
  subtitle: string;
  status: "draft" | "approved" | "stale";
  approvedAt?: string;
  approvalSnapshotHash?: string;
  createdAt: string;
  updatedAt: string;
  mode: KelanaAiMode;
  fallbackReason?: string;
  privateGuideLocalOnly: boolean;
  experienceObjective: {
    summary: string;
    emotionalIntent: string;
    targetAudience: string;
    playerTakeaway: string;
    origin: KelanaFieldOrigin;
  };
  narrativeThemes: KelanaNarrativeTheme[];
  spatialStrategy: {
    areaLabel: string;
    boundaryPolygon: GeoCoordinate[];
    startAreaHint: string;
    startPoint: GeoCoordinate;
    targetCandidateCount: number;
    initialBatchTarget: number;
    categories: StudioPoiCategory[];
    clusteringNotes: string;
    dataSources: string[];
  };
  gameplayComposition: {
    format: RulebookFormat;
    rulesetLabel: string;
    supportedPrimitives: string[];
    challengeMix: KelanaChallengeMixItem[];
    deckPresetOrFamilies: string;
    ownershipLabel: string;
  };
  pacingAssumptions: {
    durationMinutes: number;
    teamCount: number;
    minTeamSize: number;
    maxTeamSize: number;
    estimatedStopMinutes: number;
    estimatedWalkMinutesPerHop: number;
    illustrativeCapacityRange: string;
    illustrativeCapacityNote: string;
    queueAssumptions: string;
    isGuarantee: false;
  };
  feasibilityEvidence: {
    limitations: string[];
    assumptions: Array<{ text: string; origin: KelanaFieldOrigin }>;
    requiredSurveyChecks: string[];
    fieldVerified: false;
  };
  revisionDiff: KelanaPlanDiffEntry[];
};

export type KelanaEvidenceDimensions = {
  sourceGrounded: boolean;
  aiAssisted: boolean;
  structurallyValid: boolean;
  fieldVerified: false;
};

export type KelanaFieldDiff = {
  field: string;
  label: string;
  before: string;
  after: string;
};

export type KelanaOperationAlternative = {
  id: string;
  label: string;
  summary: string;
  diffs: KelanaFieldDiff[];
  claimV2Challenge?: ClaimTeamChallenge;
  claimV1Challenge?: ClaimChallengeItem;
  seekQuestionItem?: Record<string, unknown>;
};

export type KelanaChangeOperationPayload =
  | {
      kind: "update_meta";
      title?: string;
      summary?: string;
      cityLabel?: string;
      difficulty?: RulebookDifficulty;
    }
  | {
      kind: "set_boundary";
      boundaryPolygon: GeoCoordinate[];
      startPoint?: {
        id: string;
        name: string;
        latitude: number;
        longitude: number;
        accessNotes: string;
      };
    }
  | {
      kind: "add_claim_v2_landmark";
      tempId: string;
      themeName?: string;
      landmark: ClaimTeamLandmarkDefinition;
    }
  | {
      kind: "set_claim_v2_challenge";
      targetLandmarkId: string;
      targetLandmarkName: string;
      challenge: ClaimTeamChallenge;
      discoveryObjective: string;
      insightNote: string;
    }
  | {
      kind: "update_claim_v2_landmark";
      targetLandmarkId: string;
      targetLandmarkName: string;
      patch: {
        name?: string;
        accessNotes?: string;
        publicHours?: string;
        transitSummary?: string;
        district?: string;
        challenge?: ClaimTeamChallenge;
      };
    }
  | {
      kind: "add_claim_v1_zone";
      zone: {
        id: string;
        name: string;
        label: string;
        color?: string;
        polygon?: GeoCoordinate[];
      };
    }
  | {
      kind: "add_claim_v1_landmark";
      tempId: string;
      landmark: Record<string, unknown>;
    }
  | {
      kind: "add_claim_v1_poi";
      tempId: string;
      poi: GeoPoi;
    }
  | {
      kind: "add_claim_v1_challenge";
      targetKey: string;
      targetLandmarkName: string;
      challenge: ClaimChallengeItem;
    }
  | {
      kind: "update_claim_v1_challenge";
      targetKey: string;
      challengeId: string;
      challengeTitle: string;
      updatedChallenge: ClaimChallengeItem;
    }
  | {
      kind: "add_seek_poi";
      tempId: string;
      poi: GeoPoi;
    }
  | {
      kind: "add_seek_station";
      tempId: string;
      station: GeoStation;
    }
  | {
      kind: "add_seek_question";
      family: Extract<HideSeekQuestionFamily, "photo" | "matching" | "measuring" | "tentacles">;
      item: Record<string, unknown>;
    }
  | {
      kind: "update_seek_question";
      family: Extract<HideSeekQuestionFamily, "photo" | "matching" | "measuring" | "tentacles">;
      itemId: string;
      item: Record<string, unknown>;
    };

export type KelanaOperationPointPreview = {
  latitude: number;
  longitude: number;
  name: string;
  kind: "landmark" | "poi" | "station";
};

export type KelanaOperationJumpTarget = {
  step: 1 | 2 | 3 | 4;
  kind: "meta" | "boundary" | "zone" | "landmark" | "poi" | "station" | "challenge" | "question";
  id?: string;
  family?: Extract<HideSeekQuestionFamily, "photo" | "matching" | "measuring" | "tentacles">;
  targetKey?: string;
  label: string;
};

export type KelanaChangeOperation = {
  opId: string;
  kind: KelanaChangeOperationPayload["kind"];
  label: string;
  targetId?: string;
  groupId?: string;
  dependsOnOpIds: string[];
  selectedByDefault: boolean;
  rationale: string;
  evidenceState: KelanaEvidenceDimensions;
  invalidatesProof: boolean;
  proofImpact?: string;
  diffs: KelanaFieldDiff[];
  alternatives?: KelanaOperationAlternative[];
  unknowns: string[];
  surveyTasks: string[];
  pointPreview?: KelanaOperationPointPreview;
  jumpTarget?: KelanaOperationJumpTarget;
  payload: KelanaChangeOperationPayload;
};

export type KelanaChangeSet = {
  changesetId: string;
  scope: "generation" | "object" | "batch" | "pack";
  format: RulebookFormat;
  ruleset: "claim-city-rulebook-v2" | "claim-city-rulebook-v1" | "hide-seek-rulebook-v1";
  sessionId?: string;
  threadId?: string;
  packId?: string;
  version?: number;
  targetRevision?: number;
  planVersion?: number;
  planSnapshotHash?: string;
  summary: string;
  mode: KelanaAiMode;
  fallbackReason?: string;
  privateGuideLocalOnly: boolean;
  attribution?: GeoAttribution;
  unresolvedPlaces?: StudioResolvedPinpoint[];
  createdAt: string;
  appliedAt?: string;
  appliedRevision?: number;
  applyId?: string;
  appliedOpIds?: string[];
  skippedOpIds?: string[];
  supersededAt?: string;
  undoneAt?: string;
  operations: KelanaChangeOperation[];
};

export type KelanaGenerationStageId =
  | "discover"
  | "filter"
  | "curate"
  | "challenges"
  | "validate";

export type KelanaGenerationStageStatus =
  | "pending"
  | "running"
  | "done"
  | "partial"
  | "failed"
  | "cancelled";

export type KelanaGenerationStage = {
  id: KelanaGenerationStageId;
  label: string;
  status: KelanaGenerationStageStatus;
  startedAt?: string;
  completedAt?: string;
  message?: string;
  counts?: Record<string, number>;
  errorCode?: string;
  retryCount: number;
};

export type KelanaCandidateStatus =
  | "curated"
  | "unresolved"
  | "outside_boundary"
  | "duplicate"
  | "rejected";

export type KelanaCandidateItem = {
  id: string;
  name: string;
  kind: "landmark" | "poi" | "station";
  status: KelanaCandidateStatus;
  reason: string;
  source: "osm-overpass" | "osm-place-resolver" | "jakarta-transit" | "local-guide";
  osmId?: string;
  category?: string;
  latitude?: number;
  longitude?: number;
  openingHours?: string;
  publicAccessHint?: string;
  wheelchair?: string;
  themeId?: string;
  themeName?: string;
  discoveryValue?: string;
  sourceExcerpt?: string;
  linkedOpId?: string;
  challengeOpId?: string;
  unknowns: string[];
  surveyTasks: string[];
  evidenceState: KelanaEvidenceDimensions;
};

export type KelanaJobEvent = {
  seq: number;
  at: string;
  stage: KelanaGenerationStageId | "job";
  kind: "stage" | "candidate" | "challenge" | "warning" | "error" | "checkpoint";
  text: string;
};

export type KelanaGenerationJob = {
  jobId: string;
  sessionId: string;
  planVersion: number;
  planSnapshotHash: string;
  format: RulebookFormat;
  status: "queued" | "running" | "partial" | "completed" | "cancelled" | "failed";
  batchOffset: number;
  batchLimit: number;
  stages: KelanaGenerationStage[];
  budgetUsed: {
    providerCalls: number;
    osmCalls: number;
    maxProviderCalls: number;
    maxRetriesPerStage: number;
  };
  mode: KelanaAiMode;
  fallbackReason?: string;
  privateGuideLocalOnly: boolean;
  attribution?: GeoAttribution;
  shortfallNote?: string;
  canExtendBatch: boolean;
  candidates: KelanaCandidateItem[];
  validationPreview?: {
    structuralOk: boolean;
    structuralErrors: RulebookValidationIssue[];
    fieldCheckPendingCount: number;
    privatePlaytestEligible: boolean;
  };
  stagedChangeset?: KelanaChangeSet;
  events: KelanaJobEvent[];
  createdAt: string;
  updatedAt: string;
};

export type KelanaCreationSessionSummary = {
  sessionId: string;
  title: string;
  areaLabel: string;
  format: KelanaFormatChoice;
  stage: "imagine" | "brief" | "plan" | "build" | "applied";
  briefRevision: number;
  planVersion: number;
  planStatus?: KelanaDesignPlan["status"];
  activeJobId?: string;
  activeJobStatus?: KelanaGenerationJob["status"];
  linkedPackId?: string;
  linkedVersion?: number;
  communitySlug?: string;
  guideCount: number;
  updatedAt: string;
  createdAt: string;
};

export type KelanaCreationSession = {
  sessionId: string;
  communitySlug?: string;
  stage: "imagine" | "brief" | "plan" | "build" | "applied";
  initialPrompt: string;
  brief: KelanaLivingBrief;
  turns: KelanaBriefTurn[];
  plan?: KelanaDesignPlan;
  planHistory: Array<{
    planVersion: number;
    briefRevision: number;
    status: KelanaDesignPlan["status"];
    title: string;
    approvedAt?: string;
    updatedAt: string;
  }>;
  activeJobId?: string;
  linkedPackId?: string;
  linkedVersion?: number;
  docs: StudioKnowledgeDocSummary[];
  mode: KelanaAiMode;
  fallbackReason?: string;
  privateGuideLocalOnly: boolean;
  createdAt: string;
  updatedAt: string;
};

export type KelanaEditAction =
  | "improve_observation"
  | "alternate_challenge"
  | "simplify"
  | "adjust_effort"
  | "review_evidence"
  | "fix_trivia"
  | "custom";

export type KelanaReviewDimensionId =
  | "creative_alignment"
  | "discovery_quality"
  | "gameplay_variety"
  | "spatial_design"
  | "pacing_difficulty"
  | "accessibility_safety"
  | "evidence_readiness";

export type KelanaReviewDimensionStatus =
  | "kuat"
  | "perlu_perhatian"
  | "bukti_belum_lengkap";

export type KelanaReviewDimension = {
  id: KelanaReviewDimensionId;
  label: string;
  status: KelanaReviewDimensionStatus;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  uncertainty: string;
};

export type KelanaReviewFindingKind = "advisory" | "evidence_gap" | "hard_gate";
export type KelanaReviewFindingPriority = "tinggi" | "sedang" | "rendah";
export type KelanaReviewFindingState = "open" | "acknowledged" | "dismissed" | "resolved";

export type KelanaReviewFinding = {
  findingId: string;
  dimension: KelanaReviewDimensionId;
  kind: KelanaReviewFindingKind;
  priority: KelanaReviewFindingPriority;
  title: string;
  affectedIds: string[];
  affectedLabels: string[];
  jumpTarget?: {
    step: 1 | 2 | 3 | 4;
    kind?: "landmark" | "poi" | "station" | "challenge" | "question" | "meta" | "boundary" | "validation";
    id?: string;
    label: string;
  };
  observedEvidence: string;
  evidenceSource: "deterministic" | "ai-interpretation";
  possibleImpact: string;
  recommendedAction: string;
  canProposeEdit: boolean;
  suggestedEditAction?: KelanaEditAction;
  suggestedEditPrompt?: string;
  uncertainty: string;
  draftRevision: number;
  state: KelanaReviewFindingState;
};

export type KelanaSurveyPlanItem = {
  id: string;
  targetId: string;
  targetName: string;
  targetKind: "landmark" | "poi" | "station" | "photo_question";
  alreadyFieldVerified: boolean;
  fieldVerified: false;
  checks: Array<{
    key: string;
    label: string;
    why: string;
    doneInPlan: boolean;
  }>;
};

export type KelanaExperienceReview = {
  reviewId: string;
  packId: string;
  version: number;
  draftRevision: number;
  currentDraftRevision: number;
  stale: boolean;
  format: RulebookFormat;
  generatedAt: string;
  mode: KelanaAiMode;
  fallbackReason?: string;
  privateGuideLocalOnly: boolean;
  readinessSeparation: {
    structural: {
      status: "passed" | "needs-fixes";
      errorCount: number;
      warningCount: number;
      summary: string;
    };
    privatePlaytest: {
      eligible: boolean;
      reasons: string[];
    };
    publishing: {
      eligible: boolean;
      reasons: string[];
    };
  };
  dimensions: KelanaReviewDimension[];
  findings: KelanaReviewFinding[];
  surveyPlan: KelanaSurveyPlanItem[];
  surveyDisclaimer: string;
};

export type KelanaAreaPreset = {
  id: string;
  label: string;
  cityLabel: string;
  summary: string;
  startPoint: GeoCoordinate;
  startName: string;
  boundaryPolygon: GeoCoordinate[];
};

export type KelanaApplyHistorySummary = {
  applyId: string;
  changesetId: string;
  summary: string;
  scope: KelanaChangeSet["scope"];
  baseRevision: number;
  appliedRevision: number;
  appliedCount: number;
  createdAt: string;
  undoneAt?: string;
};

export type KelanaChatScope = "pack" | "object" | "batch";

export type KelanaChatStageId = "context" | "draft" | "places" | "validate";

export type KelanaChatStageStatus =
  | "pending"
  | "running"
  | "done"
  | "skipped"
  | "failed"
  | "cancelled";

export type KelanaChatStage = {
  id: KelanaChatStageId;
  label: string;
  status: KelanaChatStageStatus;
  detail?: string;
  startedAt?: string;
  completedAt?: string;
};

export type KelanaChatRunEvent = {
  seq: number;
  at: string;
  stage: KelanaChatStageId | "run";
  kind: "stage" | "note" | "complete" | "error" | "cancelled";
  text: string;
};

export type KelanaChatTargetRef = {
  id: string;
  label: string;
  kind: "landmark" | "poi" | "station" | "challenge" | "question";
  family?: Extract<HideSeekQuestionFamily, "photo" | "matching" | "measuring" | "tentacles">;
  targetKey?: string;
};

export type KelanaChatMessage = {
  messageId: string;
  role: "user" | "assistant";
  content: string;
  at: string;
  action?: KelanaEditAction;
  mode?: KelanaAiMode;
  fallbackReason?: string;
  stages?: KelanaChatStage[];
  changesetId?: string;
  changeset?: KelanaChangeSet;
  superseded?: boolean;
  runId?: string;
  runStatus?: "running" | "completed" | "failed" | "cancelled";
  errorMessage?: string;
};

export type KelanaChatThreadSummary = {
  threadId: string;
  packId: string;
  version: number;
  title: string;
  scope: KelanaChatScope;
  targetIds: string[];
  targetLabels: string[];
  targetsMissing: boolean;
  fromFindingId?: string;
  messageCount: number;
  pendingProposalCount: number;
  activeRunId?: string;
  createdAt: string;
  updatedAt: string;
};

export type KelanaChatThread = KelanaChatThreadSummary & {
  targets: KelanaChatTargetRef[];
  messages: KelanaChatMessage[];
};

export type KelanaChatRun = {
  runId: string;
  threadId: string;
  packId: string;
  version: number;
  messageId: string;
  status: "running" | "completed" | "failed" | "cancelled";
  stages: KelanaChatStage[];
  events: KelanaChatRunEvent[];
  thread?: KelanaChatThread;
  error?: string;
  createdAt: string;
  updatedAt: string;
};
