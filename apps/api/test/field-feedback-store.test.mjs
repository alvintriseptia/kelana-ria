import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createFieldFeedbackStore, normalizeFieldReport, normalizeFieldSurvey } from "../dist/field-feedback-store.js";

const now = 1_800_000_000_000;
const thirtyDays = 30 * 24 * 60 * 60_000;
const iteration = { testId: "field-one", packVersion: 4, iteration: 2, snapshotHash: "frozen-version" };
const participant = { testId: iteration.testId, roomCode: "ROOM-ONE", participantId: "guest-pseudonym" };
const report = { reason: "inaccessible", context: { kind: "landmark", id: "node/184" }, note: "Gate closed" };

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  return { db, store: createFieldFeedbackStore(db) };
}

test("projects plain report and survey answers and removes markup and controls", () => {
  assert.deepEqual(normalizeFieldReport({ ...report, note: "  <strong>Gate</strong>\u0000 closed\u202e  " }), report);
  assert.deepEqual(normalizeFieldReport({ reason: "gps", note: "<i></i>" }), { reason: "gps" });
  assert.deepEqual(normalizeFieldSurvey({ note: "  <i>Met a friend.</i>  " }), { note: "Met a friend." });
  assert.deepEqual(normalizeFieldSurvey({ enjoyment: 5, discovered: false }), { enjoyment: 5, discovered: false });
  assert.equal(normalizeFieldSurvey({ note: "a".repeat(501) }).note, "a".repeat(500));
});

test("rejects malformed inputs, hidden context fields, and empty surveys", () => {
  for (const value of [null, [], { reason: "typo" }, { ...report, note: {} }, { ...report, role: "hider" },
    { ...report, context: { kind: "poi", id: "one" } }, { ...report, context: { kind: "landmark", id: " " } },
    { ...report, context: { kind: "landmark", id: "<b>" } }, { ...report, context: { kind: "landmark", id: "x\u0000" } },
    { ...report, context: { ...report.context, proof: { photoId: "private" } } }]) {
    assert.equal(normalizeFieldReport(value), undefined);
  }
  for (const value of [[], {}, { note: " <br> " }, { enjoyment: 6 }, { enjoyment: 1.5 }, { learned: "false" },
    { discovered: null }, { exploreFurther: 0 }, { joinAgain: {} }, { note: [], learned: true },
    { learned: true, location: { latitude: 20 } }]) {
    assert.equal(normalizeFieldSurvey(value), undefined);
  }
});

test("retries a report write harmlessly and guards withdrawal against stale writes", t => {
  const { db, store } = fixture(t);
  assert.deepEqual(store.mine(participant, true), { reports: [], survey: { revision: 0 }, surveyEligible: true });
  assert.equal(store.setReport(participant, report, 0, false, now), "ok");
  assert.equal(store.setReport(participant, report, 0, false, now + 1), "ok");
  assert.equal(store.setReport(participant, { ...report, note: "Stale edit" }, 0, false, now + 2), "stale");
  assert.deepEqual(store.mine(participant, false).reports, [{ ...report, revision: 1, withdrawn: false }]);

  const corrected = { ...report, note: "Entrance locked" };
  assert.equal(store.setReport(participant, corrected, 1, false, now + 3), "ok");
  assert.equal(store.setReport(participant, corrected, 2, false, now + 4), "ok");
  assert.equal(store.setReport(participant, corrected, 2, true, now + 5), "ok");
  assert.equal(store.setReport(participant, corrected, 2, true, now + 6), "ok");
  assert.equal(store.setReport(participant, corrected, 2, false, now + 7), "stale");
  assert.equal(store.setReport(participant, report, 0, false, now + 8), "stale");

  assert.deepEqual(store.mine(participant, false).reports, [{
    reason: "inaccessible", context: { kind: "landmark", id: "node/184" }, revision: 3, withdrawn: true,
  }]);
  assert.deepEqual(store.summary(iteration, new Set()).reports, []);
  const retained = JSON.stringify(db.prepare("SELECT * FROM field_feedback").all());
  assert.equal(retained.includes("Entrance locked"), false);
  assert.equal(retained.includes("Gate closed"), false);
});

test("limits each room participant to 12 report keys and keeps withdrawn keys in the count", t => {
  const { store } = fixture(t);
  for (let i = 0; i < 12; i++) {
    assert.equal(store.setReport(participant, { reason: "other", context: { kind: "challenge", id: `challenge-${i}` } },
      0, false, now), "ok");
  }
  const first = { reason: "other", context: { kind: "challenge", id: "challenge-0" } };
  assert.equal(store.setReport(participant, first, 1, true, now), "ok");
  assert.equal(store.setReport(participant, report, 0, false, now), "limit");
  assert.equal(store.setReport(participant, first, 2, false, now), "ok");
  assert.equal(store.setReport({ ...participant, roomCode: "ROOM-TWO" }, report, 0, false, now), "ok");
  assert.equal(store.setReport({ ...participant, participantId: "another" }, report, 0, false, now), "ok");
});

test("preserves survey revision and removes withdrawn answers from both views", t => {
  const { db, store } = fixture(t);
  const survey = { enjoyment: 3, learned: false, note: "Private survey body" };
  assert.equal(store.setSurvey(participant, survey, 0, now), "ok");
  assert.equal(store.setSurvey(participant, { note: survey.note, learned: false, enjoyment: 3 }, 0, now + 1), "ok");
  assert.equal(store.setSurvey(participant, { discovered: false }, 0, now + 2), "stale");
  assert.deepEqual(store.mine(participant, true).survey, { revision: 1, response: survey });
  assert.equal(store.setSurvey(participant, undefined, 1, now + 3), "ok");
  assert.equal(store.setSurvey(participant, undefined, 1, now + 4), "ok");
  assert.equal(store.setSurvey(participant, survey, 1, now + 5), "stale");
  assert.deepEqual(store.mine(participant, true).survey, { revision: 2 });
  assert.deepEqual(store.summary(iteration, new Set([participant.participantId])).surveys, []);
  const retained = JSON.stringify(db.prepare("SELECT * FROM field_feedback").all());
  assert.equal(retained.includes(survey.note), false);
});

test("scopes organizer feedback and counts submitted answers separately from eligible respondents", t => {
  const { store } = fixture(t);
  const otherRoom = { ...participant, roomCode: "ROOM-TWO" };
  const ineligible = { ...participant, participantId: "ineligible-pseudonym" };
  const otherIteration = { ...participant, testId: "field-two" };
  const eligible = new Set([participant.participantId, "no-response"]);

  assert.equal(store.setReport(participant, report, 0, false, now), "ok");
  assert.equal(store.setReport(otherIteration, { reason: "other", note: "Outside this iteration" }, 0, false, now), "ok");
  assert.equal(store.setReport(participant, { ...report, role: "hider" }, 1, false, now), "stale");
  assert.equal(store.setSurvey(participant, { enjoyment: 5, discovered: false }, 0, now), "ok");
  assert.equal(store.setSurvey(otherRoom, { learned: true, exploreFurther: false, joinAgain: true }, 0, now + 1), "ok");
  assert.equal(store.setSurvey(ineligible, { note: "Only a note" }, 0, now + 2), "ok");
  assert.equal(store.setSurvey(otherIteration, { enjoyment: 1 }, 0, now + 3), "ok");
  assert.equal(store.setSurvey(otherRoom, { learned: "true" }, 1, now + 4), "stale");
  assert.equal(store.setSurvey(otherRoom, { learned: true, coordinates: [1, 2] }, 1, now + 5), "stale");

  assert.deepEqual(store.summary(iteration, eligible), {
    ...iteration,
    eligibleParticipants: 2,
    distinctRespondents: 1,
    answeredSurveys: 3,
    responseRate: 0.5,
    missing: { enjoyment: 2, discovered: 2, learned: 2, exploreFurther: 2, joinAgain: 2 },
    reports: [{ ...report, roomCode: participant.roomCode }],
    surveys: [
      { enjoyment: 5, discovered: false },
      { learned: true, exploreFurther: false, joinAgain: true },
      { note: "Only a note" },
    ],
  });
  assert.equal(store.summary(iteration, new Set()).responseRate, null);
  assert.deepEqual(store.mine(otherRoom, true).reports, []);
});

test("alias collisions keep the newest action and invalidate each old revision", t => {
  const { store } = fixture(t);
  const signedIn = { ...participant, participantId: "account-pseudonym" };
  const guestOtherRoom = { ...participant, roomCode: "ROOM-TWO" };
  const accountOtherRoom = { ...signedIn, roomCode: "ROOM-TWO" };
  const mergedNote = { learned: false };
  assert.equal(store.setReport(signedIn, report, 0, false, now), "ok");
  assert.equal(store.setReport(participant, report, 0, false, now + 1), "ok");
  assert.equal(store.setReport(signedIn, { ...report, note: "Account edit" }, 1, false, now + 2), "ok");
  assert.equal(store.setReport(participant, report, 1, true, now + 2), "ok");
  assert.equal(store.setSurvey(signedIn, { learned: true }, 0, now + 2), "ok");
  assert.equal(store.setSurvey(participant, mergedNote, 0, now + 3), "ok");
  assert.equal(store.setSurvey(guestOtherRoom, { joinAgain: true }, 0, now), "ok");

  store.reconcileParticipants(() => ({ from: participant.participantId, to: signedIn.participantId }));

  assert.deepEqual(store.mine(participant, true), { reports: [], survey: { revision: 0 }, surveyEligible: true });
  assert.deepEqual(store.mine(signedIn, true), {
    reports: [{ reason: report.reason, context: report.context, revision: 3, withdrawn: true }],
    survey: { revision: 2, response: mergedNote },
    surveyEligible: true,
  });
  assert.deepEqual(store.mine(accountOtherRoom, true).survey.response, { joinAgain: true });
  assert.equal(store.setSurvey(signedIn, mergedNote, 1, now + 4), "stale");
  assert.equal(store.setReport(signedIn, report, 2, false, now + 4), "stale");
  assert.equal(store.summary(iteration, new Set([signedIn.participantId])).distinctRespondents, 1);
});

test("prunes records and tombstones 30 days from their last actual change", t => {
  const { store } = fixture(t);
  const secondReport = { reason: "safety" };
  assert.equal(store.setReport(participant, report, 0, false, now), "ok");
  assert.equal(store.setReport(participant, report, 0, false, now + 20), "ok");
  assert.equal(store.setReport(participant, secondReport, 0, false, now), "ok");
  assert.equal(store.setReport(participant, secondReport, 1, true, now + 1), "ok");
  assert.equal(store.setSurvey(participant, { learned: true }, 0, now), "ok");
  assert.equal(store.setSurvey(participant, { learned: true }, 1, now + 20), "ok");

  store.prune(now + thirtyDays);
  assert.deepEqual(store.mine(participant, false), {
    reports: [{ ...secondReport, revision: 2, withdrawn: true }], survey: { revision: 0 }, surveyEligible: false,
  });
  store.prune(now + thirtyDays + 1);
  assert.deepEqual(store.mine(participant, false).reports, []);
});

test("persisted starts keep a single respondent across account aliases and later room updates", t => {
  const { db, store } = fixture(t);
  const account = { ...participant, participantId: "account-pseudonym" };
  const seats = [
    { seatId: "guest-seat", participantId: participant.participantId, surveyAt: null },
    { seatId: "account-seat", participantId: account.participantId, surveyAt: null },
  ];
  store.recordParticipants(participant.testId, participant.roomCode, now, seats, now);
  assert.equal(store.eligibleParticipants(participant.testId).size, 2);
  store.reconcileParticipants(() => ({ from: participant.participantId, to: account.participantId }));
  assert.equal(store.eligibleParticipants(participant.testId).size, 1);

  const restored = createFieldFeedbackStore(db);
  const close = now + 100;
  restored.recordParticipants(participant.testId, participant.roomCode, now, seats.map(seat => ({ ...seat, surveyAt: close })), close);
  assert.deepEqual([...restored.eligibleParticipants(participant.testId)], [account.participantId]);
  assert.equal(restored.surveyAt(participant), null);
  assert.equal(restored.surveyAt(account), close);
  assert.equal(restored.setSurvey(account, { learned: true }, 0, close), "ok");
  assert.equal(restored.summary(iteration, restored.eligibleParticipants(participant.testId)).responseRate, 1);
  restored.prune(close + thirtyDays);
  assert.equal(restored.eligibleParticipants(participant.testId).size, 0);
  assert.equal(restored.surveyAt(account), null);
});

test("retained survey responses keep their full starting cohort", t => {
  const { store } = fixture(t);
  store.recordParticipants(participant.testId, participant.roomCode, now, [
    { seatId: "one", participantId: participant.participantId, surveyAt: now },
    { seatId: "two", participantId: "did-not-answer", surveyAt: now },
  ], now);
  assert.equal(store.setSurvey(participant, { learned: true }, 0, now + 1), "ok");
  store.prune(now + thirtyDays);
  assert.equal(store.summary(iteration, store.eligibleParticipants(participant.testId)).responseRate, 0.5);
  store.prune(now + thirtyDays + 1);
  assert.equal(store.eligibleParticipants(participant.testId).size, 0);
});

test("a guest alias reconciled before start retires the old credential and normalizes future enrollment", t => {
  const { store } = fixture(t);
  const accountId = "account-pseudonym";
  const tests = new Set([participant.testId]);
  store.reconcileParticipants(() => ({ from: participant.participantId, to: accountId }), tests, now);
  store.reconcileParticipants(() => ({ from: participant.participantId, to: "different-account" }), tests, now + 1);
  const delayedStart = now + thirtyDays + 1;
  store.prune(delayedStart, testId => testId === participant.testId);
  assert.equal(store.transferred(participant), true);
  store.recordParticipants(participant.testId, participant.roomCode, delayedStart, [
    { seatId: "old-guest-seat", participantId: participant.participantId, surveyAt: null },
    { seatId: "existing-account-seat", participantId: accountId, surveyAt: null },
  ], delayedStart);
  assert.deepEqual([...store.eligibleParticipants(participant.testId)], [accountId]);
  store.prune(delayedStart + thirtyDays);
  assert.equal(store.transferred(participant), false);
});

test("experience analytics counts skipped questions and distinct respondents across rooms", t => {
  const { store } = fixture(t);
  const participantIds = [participant.participantId, "second", "third", "did-not-reply"];
  store.recordParticipants(participant.testId, participant.roomCode, now,
    participantIds.map(participantId => ({ seatId: participantId, participantId, surveyAt: now })), now);
  for (const [index, participantId] of participantIds.slice(0, 3).entries()) {
    assert.equal(store.setSurvey({ ...participant, participantId }, { discovered: index === 0 }, 0, now), "ok");
  }
  const otherRoom = { ...participant, roomCode: "ROOM-TWO" };
  store.recordParticipants(participant.testId, otherRoom.roomCode, now,
    [{ seatId: "seat", participantId: participant.participantId, surveyAt: now }], now);
  assert.equal(store.setSurvey(otherRoom, { enjoyment: 4 }, 0, now), "ok");

  const { surveys } = store.experienceAnalytics(participant.testId, true, 3);
  assert.equal(surveys.eligibleParticipants, 4);
  assert.equal(surveys.distinctRespondents, 3);
  assert.equal(surveys.submittedSurveys, 4);
  assert.equal(surveys.responseRate, 0.75);
  assert.deepEqual(surveys.exploration.discovered, { state: "available", values: { yes: 1, no: 2, skipped: 1 } });
  assert.deepEqual(surveys.enjoyment, { state: "insufficient-cohort" });
});
