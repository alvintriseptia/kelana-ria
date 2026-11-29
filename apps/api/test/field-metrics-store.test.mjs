import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createFieldMetricsStore } from "../dist/field-metrics-store.js";
import { createFieldMetricsRecorder, fieldParticipantId } from "../dist/field-metrics-events.js";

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

test("suppresses breakdowns that would reveal small remainders or sparse challenge results", t => {
  const { store } = fixture(t);
  cohort(store, claim);
  cohort(store, seek);

  const observations = [
    { type: "check-in", kind: "landmark", landmarkId: "east", outcome: "verified", participantId: "first" },
    { type: "check-in", kind: "landmark", landmarkId: "east", outcome: "verified", participantId: "first" },
    { type: "check-in", kind: "landmark", landmarkId: "east", outcome: "rejected", participantId: "second" },
    { type: "check-in", kind: "landmark", landmarkId: "east", outcome: "verified", participantId: "third" },
    { type: "challenge", landmarkId: "east", outcome: "attempted", participantId: "first" },
    { type: "challenge", landmarkId: "east", outcome: "attempted", participantId: "first" },
    { type: "challenge", landmarkId: "east", outcome: "rejected", participantId: "second" },
    { type: "check-in", kind: "landmark", landmarkId: "south", outcome: "verified", participantId: "first" },
    { type: "challenge", landmarkId: "south", outcome: "attempted", participantId: "first" },
    { type: "challenge", landmarkId: "south", outcome: "completed", participantId: "second" },
    { type: "challenge", landmarkId: "south", outcome: "rejected", participantId: "third" },
    { type: "check-in", kind: "landmark", landmarkId: "north", outcome: "verified", participantId: "third" },
    { type: "check-in", kind: "landmark", outcome: "rejected", participantId: "third" },
  ];
  for (const [index, observation] of observations.entries()) {
    record(store, claim, `observation-${index}`, observation);
    record(store, seek, `observation-${index}`, observation);
  }
  const result = store.summary(claim, true, start);
  assert.deepEqual(result.landmarkContext, { available: true, entries: [] });
  assert.deepEqual(result.counts.checkIns.landmark, { verified: 5, rejected: 2 });
  assert.deepEqual(result.counts.challenges, { attempted: 3, completed: 1, rejected: 2 });
  assert.equal(Object.hasOwn(store.summary(seek, true, start), "landmarkContext"), false);
  assert.equal(Object.hasOwn(store.summary(claim, true, start, false), "landmarkContext"), false);

  for (const [landmarkId, participantIds] of [
    ["south", ["second", "third"]], ["north", ["first", "second"]], [undefined, ["first", "second"]],
  ]) {
    for (const participantId of participantIds) {
      record(store, claim, `additional-check-${landmarkId}-${participantId}`, {
        type: "check-in", kind: "landmark", landmarkId, participantId, outcome: "verified",
      });
    }
  }
  for (const landmarkId of ["east", "south"]) {
    for (const participantId of ["second", "third"]) {
      record(store, claim, `additional-attempt-${landmarkId}-${participantId}`, {
        type: "challenge", landmarkId, participantId, outcome: "attempted",
      });
    }
  }
  assert.deepEqual(store.summary(claim, true, start).landmarkContext, {
    available: true,
    entries: [
      { landmarkId: "east", checkIns: { verified: 3, rejected: 1 }, challengeStarts: 4 },
      { landmarkId: "north", checkIns: { verified: 3, rejected: 0 } },
      { landmarkId: "south", checkIns: { verified: 3, rejected: 0 }, challengeStarts: 3 },
    ],
  });

  const otherScope = { ...claim, testId: "other-claim-iteration", iteration: 4 };
  cohort(store, otherScope);
  record(store, otherScope, "first-visit", observations[0]);
  assert.deepEqual(store.summary(otherScope, true, start).landmarkContext, { available: true, entries: [] });
});

test("migrates pre-context metrics without backfilling landmark observations", t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE field_metric_events (
      test_id TEXT NOT NULL, event_key TEXT NOT NULL, version INTEGER NOT NULL, room_code TEXT NOT NULL,
      at INTEGER NOT NULL, type TEXT NOT NULL, source TEXT NOT NULL, participant_id TEXT, outcome TEXT,
      duration_ms INTEGER, kind TEXT, error TEXT, PRIMARY KEY (test_id, event_key)
    );
  `);
  const oldRow = db.prepare(`
    INSERT INTO field_metric_events (test_id, event_key, version, room_code, at, type, source, participant_id, outcome, kind)
    VALUES (?, ?, 1, 'room-one', ?, ?, 'server', ?, ?, ?)
  `);
  for (const participantId of ["first", "second", "third"]) {
    oldRow.run(claim.testId, participantId, start, "participant-start", participantId, null, null);
    oldRow.run(claim.testId, `check-${participantId}`, start, "check-in", participantId, "verified", "landmark");
  }

  const store = createFieldMetricsStore(db);
  const historical = store.summary(claim, true, start);
  assert.deepEqual(historical.counts.checkIns.landmark, { verified: 3, rejected: 0 });
  assert.equal(Object.hasOwn(historical, "landmarkContext"), false);
  record(store, claim, "new-visit", {
    type: "check-in", kind: "landmark", landmarkId: "station", participantId: "first", outcome: "verified",
  });

  const restored = createFieldMetricsStore(db).summary(claim, true, start);
  assert.deepEqual(restored.counts.checkIns.landmark, { verified: 4, rejected: 0 });
  assert.deepEqual(restored.landmarkContext, { available: true, entries: [] });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM field_metric_events WHERE landmark_id IS NULL").get().n, 6);
});

test("projects Claim landmark attempts only against the frozen pack geography", t => {
  const { db, store } = fixture(t);
  const recorder = createFieldMetricsRecorder(store, write => write());
  const session = {
    format: "claim-the-city",
    pass: { fieldTestId: claim.testId, fieldMetricsVersion: 1, roomCode: "room-one" },
    match: { pack: { geography: { landmarks: [{ id: "station" }] } } },
  };
  const action = (id, type, reply, beganChallenge, landmarkId, room = session) =>
    recorder.action(room, "seat-1", "credential", id, type, reply, beganChallenge, start, landmarkId);
  action("verified", "check-in-landmark", { distanceMeters: 4 }, true, "station");
  action("rejected", "check-in-landmark", { error: "stale-fix" }, false, "station");
  action("private", "check-in-landmark", { distanceMeters: 4 }, true, "private-input");
  action("start", "check-in-start", { distanceMeters: 4 }, false, "station");
  action("seek", "seeker-check-in", {}, false, "station", { ...session, format: "hide-and-seek" });
  action("simulated", "check-in-landmark", { distanceMeters: 4 }, true, "station", { ...session, qa: {} });
  action("disabled", "check-in-landmark", { distanceMeters: 4 }, true, "station",
    { ...session, pass: { ...session.pass, fieldMetricsVersion: undefined } });

  const events = db.prepare("SELECT type, outcome, landmark_id FROM field_metric_events ORDER BY rowid").all()
    .map(row => [row.type, row.outcome, row.landmark_id]);
  assert.deepEqual(events, [
    ["check-in", "verified", "station"],
    ["challenge", "attempted", "station"],
    ["check-in", "rejected", "station"],
    ["technical-error", null, null],
    ["check-in", "verified", null],
    ["challenge", "attempted", null],
    ["check-in", "verified", null],
    ["check-in", "verified", null],
  ]);
});

test("projects challenge results from authoritative Claim events and skips instant lock", t => {
  const { db, store } = fixture(t);
  const recorder = createFieldMetricsRecorder(store, write => write());
  const result = (type, landmarkId, at, extra) => ({ type, landmarkId, at, seatId: "seat-1", ...extra });
  const session = {
    format: "claim-the-city",
    pass: { fieldTestId: claim.testId, fieldMetricsVersion: 1, roomCode: "room-one" },
    match: {
      pack: { geography: { landmarks: [{ id: "station" }, { id: "museum" }] } },
      startedAt: null,
      seats: [{ seatId: "seat-1", credentialHash: "credential" }],
      events: [
        result("claimed", "station", start),
        result("challenge_failed", "station", start + 1, { detail: "private-answer" }),
        result("locked", "museum", start + 2),
        result("stolen", "station", start + 3),
        result("card_played", "station", start + 4, { detail: "instant_lock" }),
        result("locked", "station", start + 4),
        result("challenge_failed", "private-id", start + 5),
        result("locked", undefined, start + 6),
      ],
    },
  };
  recorder.lifecycle(session, start + 6);
  recorder.lifecycle(session, start + 7);
  const events = db.prepare("SELECT * FROM field_metric_events ORDER BY rowid").all();
  assert.deepEqual(events.map(row => [row.outcome, row.landmark_id]), [
    ["rejected", "station"], ["completed", "museum"], ["completed", "station"],
    ["rejected", null], ["completed", null],
  ]);
  assert.equal(JSON.stringify(events).includes("private-answer"), false);
});

test("a recorder canonicalizes every participant observation before storage", t => {
  const { db, store } = fixture(t);
  const guest = fieldParticipantId(claim.testId, "guest-credential");
  const account = fieldParticipantId(claim.testId, "account-credential");
  const recorder = createFieldMetricsRecorder(store, write => write(), (testId, participantId) =>
    testId === claim.testId && participantId === guest ? account : participantId);
  const session = {
    format: "claim-the-city",
    pass: { fieldTestId: claim.testId, fieldMetricsVersion: 1, roomCode: "room-one" },
    match: {
      startedAt: start,
      seats: [{ seatId: "seat-1", credentialHash: "guest-credential" }],
      pack: { geography: { landmarks: [{ id: "station" }] } },
      events: [{ type: "locked", at: start, seatId: "seat-1", landmarkId: "station" }],
    },
  };
  recorder.lifecycle(session, start);
  recorder.action(session, "seat-1", "guest-credential", "visit", "check-in-landmark", { distanceMeters: 5 }, true, start,
    "station");
  recorder.clientError(session, "seat-1", "guest-credential", "gps", "gps-denied", start);
  const participants = db.prepare("SELECT type, participant_id FROM field_metric_events WHERE participant_id IS NOT NULL ORDER BY rowid").all();
  assert.deepEqual(participants.map(row => [row.type, row.participant_id]), [
    ["participant-start", account], ["challenge", account], ["check-in", account], ["challenge", account], ["technical-error", account],
  ]);
});

test("excludes events at the exact retention cutoff and prunes expired rows", t => {
  const { db, store } = fixture(t);
  cohort(store, claim);
  cohort(store, seek, start + 1);
  const laterClaim = { ...claim, testId: "later-claim" };
  cohort(store, laterClaim, start + 1);
  record(store, laterClaim, "first-visit", {
    type: "check-in", kind: "landmark", landmarkId: "station", participantId: "first", outcome: "verified",
  });
  const cutoff = start + thirtyDays;
  assert.equal(store.summary(claim, true, cutoff - 1).state, "available");
  assert.deepEqual(store.summary(laterClaim, true, cutoff - 1).landmarkContext, { available: true, entries: [] });
  assert.equal(store.summary(claim, true, cutoff).state, "insufficient-cohort");
  assert.equal(store.summary(seek, true, cutoff).state, "available");
  assert.equal(Object.hasOwn(store.summary(laterClaim, true, cutoff), "landmarkContext"), false);

  store.prune(cutoff);
  record(store, claim, "late-delivery", { type: "participant-start", participantId: "first" }, cutoff);
  const eventTests = db.prepare("SELECT DISTINCT test_id FROM field_metric_events ORDER BY test_id").all().map(row => row.test_id);
  assert.deepEqual(eventTests, [laterClaim.testId, seek.testId]);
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
