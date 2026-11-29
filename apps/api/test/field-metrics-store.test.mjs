import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createFieldMetricsStore } from "../dist/field-metrics-store.js";
import { createFieldMetricsRecorder } from "../dist/field-metrics-events.js";

const start = 1_800_000_000_000;
const thirtyDays = 30 * 24 * 60 * 60_000;
const claim = {
  testId: "claim-test", packId: "claim-pack", packVersion: 2, iteration: 3,
  snapshotHash: "frozen-claim-snapshot", format: "claim-the-city",
};
const seek = {
  testId: "seek-test", packId: "seek-pack", packVersion: 1, iteration: 1,
  snapshotHash: "frozen-seek-snapshot", format: "hide-and-seek",
};

function fixture(t, path = ":memory:") {
  const db = new DatabaseSync(path);
  t.after(() => db.close());
  return { db, store: createFieldMetricsStore(db) };
}

function record(store, scope, key, details, now = start) {
  store.record(key, { version: 1, testId: scope.testId, roomCode: "room-one", source: "server", at: start, ...details }, now);
}

function cohort(store, scope, at = start) {
  for (const participantId of ["first", "second", "third"]) {
    record(store, scope, `join-${participantId}`, { type: "participant-start", participantId, at }, at);
  }
}

test("suppresses every count until three distinct participant starts are present", t => {
  const { store } = fixture(t);
  const alice = { type: "participant-start", participantId: "first" };
  record(store, claim, "first-join", alice);
  record(store, claim, "first-reconnect", alice);
  record(store, claim, "second-join", { type: "participant-start", participantId: "second" });
  record(store, claim, "third-interacts", { type: "check-in", participantId: "third", kind: "landmark", outcome: "verified" });
  const metadata = { version: 1, source: "field", ...claim, minimumCohort: 3, retentionDays: 30 };
  assert.deepEqual(store.summary(claim, true, start), { ...metadata, state: "insufficient-cohort" });
  assert.deepEqual(store.summary(claim, false, start), { ...metadata, state: "not-collected" });

  record(store, claim, "third-join", { type: "participant-start", participantId: "third" });
  const summary = store.summary(claim, true, start);
  assert.equal(summary.state, "available");
  assert.equal(summary.counts.participantsStarted, 3);
  assert.equal(summary.counts.checkIns.landmark.verified, 1);
});

test("deduplicates immutable retries per iteration and retains only projected event fields", t => {
  const { db, store } = fixture(t);
  const otherIteration = { ...claim, testId: "other-claim-test", packVersion: 3, iteration: 4, snapshotHash: "another-snapshot" };
  cohort(store, claim);
  cohort(store, otherIteration);
  const retry = "secret-value-in-retry-key";
  const checkIn = {
    type: "check-in", participantId: "first", kind: "start", outcome: "verified",
    gps: { latitude: 12.34567, longitude: 23.45678 }, answer: "secret-answer", email: "private@example.test",
  };
  record(store, claim, retry, checkIn);
  record(store, claim, retry, { ...checkIn, outcome: "rejected" });
  record(store, otherIteration, retry, { ...checkIn, outcome: "rejected" });

  const first = store.summary(claim, true, start);
  const second = store.summary(otherIteration, true, start);
  assert.deepEqual(first.counts.checkIns.start, { verified: 1, rejected: 0 });
  assert.deepEqual(second.counts.checkIns.start, { verified: 0, rejected: 1 });
  assert.equal(second.snapshotHash, "another-snapshot");
  assert.equal(second.packVersion, 3);
  const stored = JSON.stringify(db.prepare("SELECT * FROM field_metric_events").all());
  for (const secret of [retry, "12.34567", "23.45678", "secret-answer", "private@example.test"]) {
    assert.equal(stored.includes(secret), false);
  }
});

test("guest and account starts across rooms count as one person after sign-in", t => {
  const { store } = fixture(t);
  cohort(store, claim);
  cohort(store, seek);
  store.reconcileParticipants(testId => ({
    from: testId === claim.testId ? "first" : "unused-guest",
    to: "second",
  }));
  assert.equal(store.summary(claim, true, start).state, "insufficient-cohort");
  assert.equal(store.summary(seek, true, start).counts.participantsStarted, 3);
});

test("only engine-verified location actions count as successful check-ins", t => {
  const { store } = fixture(t);
  cohort(store, seek);
  const recorder = createFieldMetricsRecorder(store, write => write());
  const session = { pass: { fieldTestId: seek.testId, fieldMetricsVersion: 1, roomCode: "room-one" } };
  const action = (key, type, reply) => recorder.action(session, "seat-1", "credential", key, type, reply, false, start);
  action("anywhere", "regroup-check-in", {});
  action("phase", "regroup-check-in", { error: "wrong-phase" });
  action("verified", "regroup-check-in", { distanceMeters: 4 });
  action("outside", "regroup-check-in", { distanceMeters: 120, error: "outside-radius" });
  action("position", "seeker-check-in", {});
  assert.deepEqual(store.summary(seek, true, start).counts.checkIns, {
    start: { verified: 0, rejected: 0 },
    landmark: { verified: 0, rejected: 0 },
    regroup: { verified: 1, rejected: 1 },
    "seek-position": { verified: 1, rejected: 0 },
  });
});

test("aggregates authoritative completion and durations according to the game format", t => {
  const { store } = fixture(t);
  for (const scope of [claim, seek]) {
    cohort(store, scope);
    for (const roomCode of ["one", "two", "three", "still-running"]) {
      record(store, scope, `start-${roomCode}`, { type: "session-start", roomCode });
    }
    record(store, scope, "end-one", { type: "session-end", roomCode: "one", outcome: "completed", durationMs: 3_000 });
    record(store, scope, "end-two", { type: "session-end", roomCode: "two", outcome: "time-limit", durationMs: 9_000 });
    record(store, scope, "end-three", { type: "session-end", roomCode: "three", outcome: "abandoned" });
    record(store, scope, "end-lobby", { type: "session-end", roomCode: "lobby", outcome: "canceled", durationMs: 600 });
  }
  assert.deepEqual(store.summary(claim, true, start).counts.completion, { numerator: 2, denominator: 4 });
  assert.deepEqual(store.summary(seek, true, start).counts.completion, { numerator: 1, denominator: 4 });
  const seekCounts = store.summary(seek, true, start).counts;
  assert.deepEqual(seekCounts.sessionsEnded, { completed: 1, "time-limit": 1, abandoned: 1, canceled: 1 });
  assert.deepEqual(seekCounts.duration, { sampleCount: 2, meanMs: 6_000 });
});

test("aggregates challenge, clue, departure, and technical error events by provenance", t => {
  const { store } = fixture(t);
  cohort(store, claim);
  for (const [key, details] of [
    ["left", { type: "participant-leave" }],
    ["attempt", { type: "challenge", outcome: "attempted" }],
    ["result", { type: "challenge", outcome: "completed" }],
    ["other-result", { type: "challenge", outcome: "rejected" }],
    ["asked", { type: "clue", outcome: "asked" }],
    ["answered", { type: "clue", outcome: "answered" }],
    ["client-error", { type: "technical-error", source: "client", error: "gps-timeout" }],
    ["server-error", { type: "technical-error", source: "server", error: "gps-timeout" }],
    ["server-connection", { type: "technical-error", source: "server", error: "connection" }],
  ]) {
    record(store, claim, key, { participantId: "first", ...details });
  }
  const { counts } = store.summary(claim, true, start);
  assert.equal(counts.participantsLeft, 1);
  assert.deepEqual(counts.challenges, { attempted: 1, completed: 1, rejected: 1 });
  assert.deepEqual(counts.clues, { asked: 1, answered: 1 });
  assert.deepEqual(counts.technicalErrors, {
    client: { "gps-denied": 0, "gps-unavailable": 0, "gps-timeout": 1, connection: 0 },
    server: { "gps-denied": 0, "gps-unavailable": 0, "gps-timeout": 1, connection: 1 },
  });
});

test("excludes events at the exact retention cutoff and prunes expired rows", t => {
  const { db, store } = fixture(t);
  cohort(store, claim);
  cohort(store, seek, start + 1);
  const cutoff = start + thirtyDays;
  assert.equal(store.summary(claim, true, cutoff - 1).state, "available");
  assert.equal(store.summary(claim, true, cutoff).state, "insufficient-cohort");
  assert.equal(store.summary(seek, true, cutoff).state, "available");

  store.prune(cutoff);
  record(store, claim, "late-delivery", { type: "participant-start", participantId: "first" }, cutoff);
  const eventTests = db.prepare("SELECT DISTINCT test_id FROM field_metric_events").all().map(row => row.test_id);
  assert.deepEqual(eventTests, [seek.testId]);
});

test("deletes a single iteration and its tombstone blocks new events after reopening the database", () => {
  const directory = mkdtempSync(join(tmpdir(), "kelana-field-metrics-"));
  const path = join(directory, "metrics.sqlite");
  try {
    using db = new DatabaseSync(path);
    const store = createFieldMetricsStore(db);
    cohort(store, claim);
    cohort(store, seek);
    store.remove(claim.testId, start);
    assert.equal(db.prepare("SELECT COUNT(*) AS events FROM field_metric_events WHERE test_id = ?").get(claim.testId).events, 0);
    assert.equal(store.summary(seek, true, start).state, "available");

    using reopened = new DatabaseSync(path);
    const restored = createFieldMetricsStore(reopened);
    cohort(restored, claim);
    assert.equal(restored.summary(claim, true, start).state, "deleted");
    assert.equal(reopened.prepare("SELECT COUNT(*) AS events FROM field_metric_events WHERE test_id = ?").get(claim.testId).events, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
