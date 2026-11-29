import assert from "node:assert/strict";
import { test } from "node:test";

import { compareFieldIterations } from "../dist/field-comparison.js";

const sample = (yes, no, skipped = 0) => ({ state: "available", values: { yes, no, skipped } });
const noData = { state: "no-data" };
const smallCohort = { state: "insufficient-cohort" };
const available = value => ({ state: "available", value });
const ratio = (value, numerator, denominator, skipped) => ({
  ...available(value), numerator, denominator, ...(skipped === undefined ? {} : { skipped }),
});

function input(id, { iteration: changes, format = "claim-the-city", counts, surveys, ...signatures } = {}) {
  const iteration = {
    testId: id, label: id, packVersion: 1, iteration: 1, snapshotHash: "first-snapshot", stoppedAt: 7,
    modes: ["group"], participantCount: null, notes: [], ...changes,
  };
  return {
    iteration,
    report: {
      testId: id, packId: "edition", packVersion: iteration.packVersion, iteration: iteration.iteration,
      snapshotHash: iteration.snapshotHash, format, minimumCohort: 3,
      gameplay: {
        state: "available",
        counts: {
          completion: { numerator: 3, denominator: 4 },
          duration: { meanMs: 1_200_000, sampleCount: 4 },
          sessionsEnded: { completed: 3, abandoned: 1, canceled: 0, "time-limit": 0 },
          checkIns: {
            start: { verified: 5, rejected: 1 }, landmark: { verified: 3, rejected: 1 },
            regroup: { verified: 1, rejected: 4 }, "seek-position": { verified: 2, rejected: 3 },
          },
          technicalErrors: {
            client: { "gps-denied": 0, "gps-unavailable": 0, "gps-timeout": 0, connection: 0 },
            server: { "gps-denied": 0, "gps-unavailable": 0, "gps-timeout": 0, connection: 0 },
          },
          ...counts,
        },
      },
      surveys: surveys ?? {
        state: "available", eligibleParticipants: 8, distinctRespondents: 4, submittedSurveys: 4, responseRate: 0.5,
        enjoyment: { state: "available", values: { mean: 4.25, answered: 4, skipped: 0 } },
        exploration: { discovered: sample(3, 1), learned: sample(2, 2), exploreFurther: sample(3, 0, 1), joinAgain: sample(3, 0, 1) },
      },
      reports: { state: "no-data" },
      landmarks: noData,
    },
    ruleSignature: "first-private-rule", targetSignature: "first-private-target", surveyDefinition: 1, ...signatures,
  };
}

const metric = (comparison, id) => comparison.metrics.find(row => row.id === id);

test("keeps the selected baseline for each candidate and uses the measurement's own scale", () => {
  const first = input("selected-first", { iteration: { iteration: 3 } });
  const second = input("selected-second", {
    iteration: { packVersion: 2, snapshotHash: "next-snapshot", iteration: 1 },
    counts: { completion: { numerator: 4, denominator: 8 }, duration: { meanMs: 1_500_000, sampleCount: 7 } },
    surveys: {
      state: "available", eligibleParticipants: 10, distinctRespondents: 7, submittedSurveys: 8, responseRate: 0.7,
      enjoyment: { state: "available", values: { mean: 3.75, answered: 4, skipped: 4 } },
      exploration: { discovered: sample(4, 4), learned: sample(3, 3, 2), exploreFurther: sample(3, 3, 2), joinAgain: sample(7, 1) },
    },
  });
  const third = input("selected-third", {
    iteration: { iteration: 2 },
    counts: { completion: { numerator: 4, denominator: 4 }, duration: { meanMs: 900_000, sampleCount: 4 } },
  });
  const comparison = compareFieldIterations([first, second, third]);
  assert.deepEqual(comparison.iterations.map(({ testId }) => testId), ["selected-first", "selected-second", "selected-third"]);
  assert.deepEqual(comparison.changes, [["version", "snapshot", "cohort"], []]);
  assert.deepEqual(comparison.metrics.map(({ id, unit, deltas }) => [id, unit, ...deltas.map(delta => delta.value)]), [
    ["completion", "percentage-points", -25, 25], ["duration", "minutes", 5, -5],
    ["enjoyment", "rating-points", -0.5, 0], ["response", "percentage-points", 20, 0],
    ["discovered", "percentage-points", -25, 0], ["learned", "percentage-points", 0, 0],
    ["explore-further", "percentage-points", -50, 0], ["join-again", "percentage-points", -12.5, 0],
    ["verified-check-ins", "percentage-points", 0, 0],
  ]);
  assert.deepEqual(metric(comparison, "completion").values, [ratio(75, 3, 4), ratio(50, 4, 8), ratio(100, 4, 4)]);
  assert.deepEqual(metric(comparison, "duration").values[1], { ...available(25), denominator: 7 });
  assert.deepEqual(metric(comparison, "enjoyment").values[1], { ...available(3.75), denominator: 4, skipped: 4 });
  assert.deepEqual(metric(comparison, "response").values[1], ratio(70, 7, 10));
  assert.deepEqual(metric(comparison, "explore-further").values[1], ratio(50, 3, 6, 2));
});

test("uses only the check-in kinds relevant to the game", () => {
  for (const [format, expected] of [["claim-the-city", ratio(80, 8, 10)], ["hide-and-seek", ratio(50, 8, 16)]]) {
    const comparison = compareFieldIterations([input("first", { format }), input("second", { format })]);
    assert.equal(comparison.format, format);
    assert.deepEqual(metric(comparison, "verified-check-ins").values, [expected, expected]);
  }
});

test("keeps genuine zeros distinct from empty, withheld and unavailable samples", () => {
  const zero = input("zero", {
    counts: { completion: { numerator: 0, denominator: 4 }, duration: { meanMs: null, sampleCount: 0 } },
    surveys: {
      state: "available", eligibleParticipants: 8, distinctRespondents: 0, submittedSurveys: 0, responseRate: 0,
      enjoyment: noData,
      exploration: { discovered: noData, learned: noData, exploreFurther: noData, joinAgain: noData },
    },
  });
  const partial = input("partial");
  partial.report.surveys.exploration.learned = smallCohort;
  partial.report.surveys.exploration.joinAgain = sample(0, 4);
  const old = input("old");
  old.report.gameplay = { state: "not-collected" };
  old.report.surveys = { state: "unavailable" };
  const withheld = input("withheld");
  withheld.report.gameplay = smallCohort;
  withheld.report.surveys = smallCohort;
  const comparison = compareFieldIterations([zero, partial, old, withheld]);
  const unavailable = { state: "unavailable" };
  const suppressed = { state: "withheld" };
  assert.deepEqual(metric(comparison, "completion").values, [ratio(0, 0, 4), ratio(75, 3, 4), unavailable, suppressed]);
  assert.deepEqual(metric(comparison, "duration").values[0], noData);
  assert.deepEqual(metric(comparison, "response").values, [ratio(0, 0, 8), ratio(50, 4, 8), unavailable, suppressed]);
  assert.deepEqual(metric(comparison, "response").deltas, [available(50), noData, noData]);
  assert.deepEqual(metric(comparison, "learned").values, [noData, suppressed, unavailable, suppressed]);
  assert.deepEqual(metric(comparison, "join-again").values[1], ratio(0, 0, 4, 0));
  assert.deepEqual(metric(comparison, "join-again").deltas, [noData, noData, noData]);
  assert.deepEqual(comparison.changes, [[], [], []]);
});

test("labels values as pending and deltas as incomplete while either iteration is open", () => {
  const open = input("open", { iteration: { stoppedAt: null, modes: [] }, surveys: { state: "in-progress" } });
  open.report.gameplay = { state: "in-progress" };
  const closed = input("closed", { surveyDefinition: 2 });
  for (const inputs of [[open, closed], [closed, open]]) {
    const comparison = compareFieldIterations(inputs);
    for (const row of comparison.metrics) {
      assert.deepEqual(row.values[inputs.indexOf(open)], { state: "pending" });
      assert.deepEqual(row.deltas, [{ state: "incomplete" }]);
    }
  }
});

test("flags context in stable order and withholds only deltas for affected measurements", () => {
  const first = input("first", { iteration: { modes: ["solo", "group"], participantCount: 10, plan: { conditions: " Dry " } } });
  const allChanges = input("all", {
    iteration: { packVersion: 2, snapshotHash: "other", modes: ["group"], participantCount: 12, plan: { conditions: "Rain" } },
    ruleSignature: "other-private-rule", targetSignature: "other-private-target", surveyDefinition: 2,
  });
  const targets = input("targets", {
    iteration: { modes: ["group", "solo"], participantCount: 10, plan: { conditions: "Dry" } },
    targetSignature: "other-private-target",
  });
  const survey = input("survey", {
    iteration: { modes: ["group", "solo"], participantCount: 11, plan: { conditions: "Rain" } },
    surveyDefinition: 2,
  });
  const comparison = compareFieldIterations([first, allChanges, targets, survey]);
  assert.deepEqual(comparison.changes, [
    ["version", "snapshot", "modes", "rules", "targets", "survey", "conditions", "cohort"],
    ["targets"], ["survey", "conditions", "cohort"],
  ]);
  for (const row of comparison.metrics) {
    const incompatible = { state: "incompatible" };
    const isGameplay = ["completion", "duration", "verified-check-ins"].includes(row.id);
    assert.deepEqual(row.deltas, [incompatible, isGameplay ? incompatible : available(0), isGameplay ? available(0) : incompatible]);
    assert.equal(row.values[1].state, "available");
  }
});

test("requires played-mode evidence for gameplay deltas even when sets are both empty", () => {
  const first = input("first", { iteration: { modes: [] } });
  const second = input("second", { iteration: { modes: [] } });
  const comparison = compareFieldIterations([first, second]);
  assert.deepEqual(comparison.changes, [[]]);
  for (const id of ["completion", "duration", "verified-check-ins"]) {
    assert.deepEqual(metric(comparison, id).deltas, [{ state: "unknown-mode" }]);
  }
  assert.deepEqual(metric(comparison, "enjoyment").deltas, [available(0)]);
});

test("compares creator-reported cohort sizes separately from measured counts", () => {
  const reportedOnly = input("first", {
    iteration: { plan: { participantCount: 5 } }, surveys: smallCohort,
  });
  const measuredOnly = input("second");
  const otherReport = input("third", { iteration: { plan: { participantCount: 8 } } });
  assert.deepEqual(compareFieldIterations([reportedOnly, measuredOnly, otherReport]).changes, [[], ["cohort"]]);

  const reportedAndMeasured = input("fourth", { iteration: { plan: { participantCount: 5 } } });
  assert.deepEqual(compareFieldIterations([reportedAndMeasured, otherReport]).changes, [["cohort"]]);
});

test("preserves supplied iteration context and returns independent metadata", () => {
  const iterations = [input("first", { iteration: {
    plan: { hypothesis: "More exploration", conditions: "Dry" },
    notes: [{ id: "next", kind: "next-action", text: "Try a new start", at: 10 }],
  } }), input("second")];
  const original = structuredClone(iterations);
  const comparison = compareFieldIterations(iterations);
  assert.deepEqual(comparison.iterations, original.map(({ iteration }) => iteration));
  assert.equal(comparison.packId, "edition");
  assert.doesNotMatch(JSON.stringify(comparison), /private-rule|private-target|submittedSurveys|technicalErrors/);
  comparison.iterations[0].modes.push("solo");
  comparison.iterations[0].plan.conditions = "Rain";
  comparison.iterations[0].notes[0].text = "Different action";
  assert.deepEqual(iterations, original);
});
