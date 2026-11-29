import type {
  FieldAnalyticsSample, FieldCheckInKind, FieldComparisonChange, FieldComparisonDelta, FieldComparisonIteration,
  FieldComparisonMetric, FieldComparisonMetricId, FieldComparisonValue, FieldExperienceAnalytics,
  FieldExperienceGameplayCounts, FieldIterationComparison, FieldSurveyAnalytics, RulebookFormat, RulebookPlayMode,
} from "@kelana-ria/contracts";

export type FieldComparisonInput = {
  iteration: FieldComparisonIteration;
  report: FieldExperienceAnalytics;
  ruleSignature: string;
  targetSignature: string;
  surveyDefinition: number;
};

const metricDefinitions = [
  { id: "completion", unit: "percentage-points", source: "gameplay" },
  { id: "duration", unit: "minutes", source: "gameplay" },
  { id: "enjoyment", unit: "rating-points", source: "survey" },
  { id: "response", unit: "percentage-points", source: "survey" },
  { id: "discovered", unit: "percentage-points", source: "survey" },
  { id: "learned", unit: "percentage-points", source: "survey" },
  { id: "explore-further", unit: "percentage-points", source: "survey" },
  { id: "join-again", unit: "percentage-points", source: "survey" },
  { id: "verified-check-ins", unit: "percentage-points", source: "gameplay" },
] as const satisfies readonly (Pick<FieldComparisonMetric, "id" | "unit"> & { source: "gameplay" | "survey" })[];

const checkInKinds: Record<RulebookFormat, readonly FieldCheckInKind[]> = {
  "claim-the-city": ["start", "landmark"],
  "hide-and-seek": ["start", "regroup", "seek-position"],
};

type MissingSourceState = Exclude<
  FieldExperienceAnalytics["gameplay"]["state"] | FieldExperienceAnalytics["surveys"]["state"]
  | FieldAnalyticsSample<unknown>["state"], "available"
>;

function missingValue(state: MissingSourceState): FieldComparisonValue {
  switch (state) {
    case "in-progress": return { state: "pending" };
    case "insufficient-cohort": return { state: "withheld" };
    case "no-data": return { state: "no-data" };
    case "deleted":
    case "not-collected":
    case "unavailable": return { state: "unavailable" };
  }
}

function ratio(numerator: number, denominator: number, skipped?: number): FieldComparisonValue {
  if (denominator <= 0) return { state: "no-data" };
  return {
    state: "available", value: numerator / denominator * 100, numerator, denominator,
    ...(skipped === undefined ? {} : { skipped }),
  };
}

function checkInValue(checkIns: FieldExperienceGameplayCounts["checkIns"], format: RulebookFormat): FieldComparisonValue {
  let verified = 0;
  let attempted = 0;
  for (const kind of checkInKinds[format]) {
    verified += checkIns[kind].verified;
    attempted += checkIns[kind].verified + checkIns[kind].rejected;
  }
  return ratio(verified, attempted);
}

function enjoymentValue(sample: Extract<FieldSurveyAnalytics, { state: "available" }>["enjoyment"]): FieldComparisonValue {
  if (sample.state !== "available") return missingValue(sample.state);
  const { mean, answered, skipped } = sample.values;
  return answered > 0 ? { state: "available", value: mean, denominator: answered, skipped } : { state: "no-data" };
}

function explorationValue(sample: FieldAnalyticsSample<{ yes: number; no: number; skipped: number }>): FieldComparisonValue {
  if (sample.state !== "available") return missingValue(sample.state);
  const { yes, no, skipped } = sample.values;
  return ratio(yes, yes + no, skipped);
}

function gameplayValues(
  gameplay: FieldExperienceAnalytics["gameplay"], format: RulebookFormat,
): Record<"completion" | "duration" | "verified-check-ins", FieldComparisonValue> {
  if (gameplay.state !== "available") return {
    completion: missingValue(gameplay.state),
    duration: missingValue(gameplay.state),
    "verified-check-ins": missingValue(gameplay.state),
  };
  const { completion, duration, checkIns } = gameplay.counts;
  return {
    completion: ratio(completion.numerator, completion.denominator),
    duration: duration.meanMs !== null && duration.sampleCount > 0
      ? { state: "available", value: duration.meanMs / 60_000, denominator: duration.sampleCount }
      : { state: "no-data" },
    "verified-check-ins": checkInValue(checkIns, format),
  };
}

function comparisonValues({ gameplay, surveys, format }: FieldExperienceAnalytics): Record<FieldComparisonMetricId, FieldComparisonValue> {
  const gameplayMetrics = gameplayValues(gameplay, format);
  if (surveys.state !== "available") return {
    ...gameplayMetrics,
    enjoyment: missingValue(surveys.state),
    response: missingValue(surveys.state),
    discovered: missingValue(surveys.state),
    learned: missingValue(surveys.state),
    "explore-further": missingValue(surveys.state),
    "join-again": missingValue(surveys.state),
  };
  return {
    ...gameplayMetrics,
    enjoyment: enjoymentValue(surveys.enjoyment),
    response: ratio(surveys.distinctRespondents, surveys.eligibleParticipants),
    discovered: explorationValue(surveys.exploration.discovered),
    learned: explorationValue(surveys.exploration.learned),
    "explore-further": explorationValue(surveys.exploration.exploreFurther),
    "join-again": explorationValue(surveys.exploration.joinAgain),
  };
}

function measuredParticipantCount({ iteration, report }: FieldComparisonInput): number | null {
  return iteration.participantCount ?? (report.surveys.state === "available" ? report.surveys.eligibleParticipants : null);
}

function countsDiffer(before: number | null, after: number | null): boolean {
  return before !== null && after !== null && before !== after;
}

type ModeComparison = "same" | "different" | "unknown";

function compareModes(before: RulebookPlayMode[], after: RulebookPlayMode[]): ModeComparison {
  if (!before.length || !after.length) return "unknown";
  const right = new Set(after);
  const left = new Set(before);
  return left.size === right.size && [...left].every(mode => right.has(mode)) ? "same" : "different";
}

function comparisonChanges(baseline: FieldComparisonInput, candidate: FieldComparisonInput): FieldComparisonChange[] {
  const before = baseline.iteration;
  const after = candidate.iteration;
  const changes: FieldComparisonChange[] = [];
  if (before.packVersion !== after.packVersion) changes.push("version");
  if (before.snapshotHash !== after.snapshotHash) changes.push("snapshot");
  if (compareModes(before.modes, after.modes) === "different") changes.push("modes");
  if (before.checkInModes && after.checkInModes && compareModes(before.checkInModes, after.checkInModes) === "different") {
    changes.push("check-in-modes");
  }
  if (baseline.ruleSignature !== candidate.ruleSignature) changes.push("rules");
  if (baseline.targetSignature !== candidate.targetSignature) changes.push("targets");
  if (baseline.surveyDefinition !== candidate.surveyDefinition) changes.push("survey");
  if ((before.plan?.conditions?.trim() || null) !== (after.plan?.conditions?.trim() || null)) changes.push("conditions");
  if (countsDiffer(measuredParticipantCount(baseline), measuredParticipantCount(candidate))
    || countsDiffer(before.plan?.participantCount ?? null, after.plan?.participantCount ?? null)) changes.push("cohort");
  return changes;
}

function delta(
  baseline: FieldComparisonValue, candidate: FieldComparisonValue, incomplete: boolean, compatibility: ModeComparison,
): FieldComparisonDelta {
  if (incomplete) return { state: "incomplete" };
  if (baseline.state !== "available" || candidate.state !== "available") return { state: "no-data" };
  if (compatibility === "different") return { state: "incompatible" };
  if (compatibility === "unknown") return { state: "unknown-mode" };
  return { state: "available", value: candidate.value - baseline.value };
}

export function compareFieldIterations(inputs: readonly FieldComparisonInput[]): FieldIterationComparison {
  const [baseline, ...candidates] = inputs;
  const comparisons = candidates.map(candidate => {
    const changes = comparisonChanges(baseline, candidate);
    const changedRulesOrTargets = changes.includes("rules") || changes.includes("targets");
    const before = baseline.iteration;
    const after = candidate.iteration;
    return {
      changes,
      incomplete: baseline.iteration.stoppedAt === null || candidate.iteration.stoppedAt === null,
      gameplay: changedRulesOrTargets ? "different" : compareModes(before.modes, after.modes),
      checkIns: changedRulesOrTargets ? "different" : compareModes(before.checkInModes ?? before.modes, after.checkInModes ?? after.modes),
      survey: changes.includes("survey") ? "different" : "same",
    } satisfies { changes: FieldComparisonChange[]; incomplete: boolean; gameplay: ModeComparison; checkIns: ModeComparison; survey: ModeComparison };
  });
  const values = inputs.map(({ report }) => comparisonValues(report));
  return {
    packId: baseline.report.packId,
    format: baseline.report.format,
    iterations: inputs.map(({ iteration }) => structuredClone(iteration)),
    changes: comparisons.map(({ changes }) => changes),
    metrics: metricDefinitions.map(({ id, unit, source }) => ({
      id, unit,
      values: values.map(value => value[id]),
      deltas: comparisons.map((comparison, index) => delta(
        values[0][id], values[index + 1][id], comparison.incomplete, comparison[id === "verified-check-ins" ? "checkIns" : source],
      )),
    })),
  };
}
