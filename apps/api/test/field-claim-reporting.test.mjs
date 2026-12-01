import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createCommunityFieldStore } from "../dist/community-field-store.js";
import { createFieldFeedbackStore } from "../dist/field-feedback-store.js";
import { createFieldMetricsStore } from "../dist/field-metrics-store.js";
import { createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";
import { buildSyntheticLegacyClaimFixture } from "./fixtures/legacy-claim-fixture.mjs";

const api = "/api/rulebooks";
const field = api + "/field-tests";
const startedAt = Date.UTC(2026, 10, 29);
const now = startedAt + 24 * 60 * 60_000;
const readiness = {
  publicAccess: true, openingHours: true, startAndRegroup: true,
  organizerContact: "Kontak privat uji", weatherPlan: "Tunda jika hujan", stopPlan: "Kembali ke titik awal",
};

async function reportingFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "kelana-claim-field-reporting-"));
  const databasePath = join(directory, "reporting.sqlite");
  const server = createSoloServer({ databasePath, now: () => now, allowSandboxAuthOtp: true });
  const db = new DatabaseSync(databasePath);
  t.after(async () => {
    db.close();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const client = () => makeClient(`http://127.0.0.1:${server.address().port}`);
  const owner = client(), outsider = client(), guest = client();
  const { body: { user } } = await signInWithSandboxOtp(owner, "claim-field-owner@kelana.test", "Koordinator");
  await signInWithSandboxOtp(outsider, "claim-field-outsider@kelana.test", "Tamu");
  const communitySlug = "uji-arsip-klaim";
  assert.equal((await owner.post(api + "/communities", {
    type: "create", slug: communitySlug, name: "Kelana", isPublic: false,
  })).status, 200);
  const fixture = buildSyntheticLegacyClaimFixture({
    packId: "arsip-klaim", title: "Rute awal", byline: "Kelana", priceIdr: 0,
  });
  const cloned = await owner.post(api, {
    type: "save-draft", pack: fixture.pack, snapshot: fixture.snapshot, communitySlug,
  });
  assert.equal(cloned.status, 200, JSON.stringify(cloned.body));
  const { pack, snapshot, packId, version } = cloned.body.record;
  const iterations = createCommunityFieldStore(db);
  const metrics = createFieldMetricsStore(db);
  const feedback = createFieldFeedbackStore(db);

  // Restore historical field records without instantiating a prototype room.
  function restoreIteration(label, frozenPack = pack, plan) {
    return iterations.createTest(
      { communitySlug, packId, creatorUserId: user.userId, createdAt: startedAt - 1_000 },
      { label, title: frozenPack.meta.title, version: frozenPack.meta.version, format: "claim-the-city",
        modes: ["group", "solo"], snapshotHash: snapshot.hash, readiness, metricsVersion: 1, surveyDefinition: 1, plan },
      { pack: frozenPack, snapshot },
    );
  }

  function eventsFor(testId, roomCode) {
    return (key, event) => metrics.record(`${roomCode}:${key}`, {
      version: 1, testId, roomCode, at: startedAt, source: "server", ...event,
    }, now);
  }

  function recordFinishedRoom(testId, roomCode, participantCount, durationMs, outcome) {
    const participants = Array.from({ length: participantCount }, (_, i) => ({
      seatId: `seat-${i + 1}`, participantId: `private-pseudonym-${i + 1}`, surveyAt: startedAt + durationMs,
    }));
    iterations.addRoom(testId, roomCode, participantCount === 1 ? 1 : 4);
    if (outcome === "canceled") iterations.updateRoom(roomCode, "stopped", 0);
    else iterations.updateRoom(roomCode, "finished", participantCount);
    feedback.recordParticipants(testId, roomCode, startedAt, participants, now);
    const record = eventsFor(testId, roomCode);
    record("start", { type: "session-start" });
    for (const { participantId } of participants) {
      record(`start-${participantId}`, { type: "participant-start", participantId });
      record(`check-${participantId}`, { type: "check-in", participantId, kind: "start", outcome: "verified" });
    }
    record("end", { type: "session-end", at: startedAt + durationMs, durationMs, outcome });
    return { participants, record };
  }

  return { owner, outsider, guest, pack, snapshot, packId, version, iterations, feedback, restoreIteration, eventsFor, recordFinishedRoom };
}

test("authorized Claim reporting aggregates retained starts, outcomes, feedback, and frozen landmark names", async t => {
  const { owner, outsider, guest, pack, snapshot, packId, version, iterations, feedback, restoreIteration, eventsFor, recordFinishedRoom } =
    await reportingFixture(t);
  const { id: testId } = restoreIteration("Putaran sebelumnya");
  const landmark = pack.geography.landmarks[0];
  const currentPack = structuredClone(pack);
  currentPack.geography.landmarks[0].name = "Nama setelah salinan uji";
  const saved = await owner.post(api, { type: "save-draft", pack: currentPack, snapshot });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.record.pack.geography.landmarks[0].name, "Nama setelah salinan uji");
  const roomCode = "CLAIM-GROUP";
  const durationMs = pack.session.durationMs;
  const { participants, record } = recordFinishedRoom(testId, roomCode, 4, durationMs, "time-limit");
  iterations.addRoom(testId, "CLAIM-LOBBY", 4);
  iterations.updateRoom("CLAIM-LOBBY", "canceled", 1);
  eventsFor(testId, "CLAIM-LOBBY")("end", { type: "session-end", outcome: "canceled" });
  for (const [i, { participantId }] of participants.entries()) {
    record(`landmark-verified-${i}`, { type: "check-in", participantId, kind: "landmark", outcome: "verified", landmarkId: landmark.id });
    record(`landmark-rejected-${i}`, { type: "check-in", participantId, kind: "landmark", outcome: "rejected", landmarkId: landmark.id });
    record(`challenge-start-${i}`, { type: "challenge", participantId, outcome: "attempted", landmarkId: landmark.id });
    record(`challenge-result-${i}`, { type: "challenge", participantId, outcome: i === 0 ? "completed" : "rejected", landmarkId: landmark.id });
    if (i < 3) {
      const scope = { testId, roomCode, participantId };
      const response = { enjoyment: 3 + i, discovered: i !== 1, ...(i === 0 ? { learned: false } : {}) };
      assert.equal(feedback.setSurvey(scope, response, 0, now), "ok");
      assert.equal(feedback.setReport(scope, { reason: "gps", note: "Catatan privat uji" }, 0, false, now), "ok");
    }
  }
  const participantId = participants[0].participantId;
  record("early-leave", { type: "participant-leave", participantId, at: startedAt + 21_000 });
  record("failed-start-check", { type: "check-in", participantId, kind: "start", outcome: "rejected" });
  record("unusable-fix", { type: "technical-error", participantId, error: "gps-unavailable" });
  const clientError = { type: "technical-error", source: "client", participantId, error: "gps-denied" };
  record("client-error", clientError);
  record("client-error", clientError);

  const query = endpoint => field + "/" + endpoint + "?" + new URLSearchParams({ testId });
  for (const endpoint of ["metrics", "analytics", "feedback"]) {
    assert.equal((await guest.get(query(endpoint))).status, 401);
    assert.equal((await outsider.get(query(endpoint))).status, 403);
  }
  assert.equal((await owner.get(query("analytics"))).body.analytics.gameplay.state, "in-progress");
  assert.equal((await owner.post(field, { type: "stop", testId })).status, 200);

  const organizerFeedback = await owner.get(query("feedback"));
  assert.equal(organizerFeedback.status, 200, JSON.stringify(organizerFeedback.body));
  assert.equal(organizerFeedback.body.summary.eligibleParticipants, 4);
  assert.equal(organizerFeedback.body.summary.answeredSurveys, 3);

  const metrics = await owner.get(query("metrics"));
  assert.equal(metrics.status, 200, JSON.stringify(metrics.body));
  assert.match(metrics.headers.get("cache-control"), /private.*no-store/);
  const { summary } = metrics.body;
  assert.equal(summary.state, "available");
  assert.equal(summary.format, "claim-the-city");
  assert.equal(summary.snapshotHash, snapshot.hash);
  assert.equal(summary.counts.sessionsStarted, 1);
  assert.deepEqual(summary.counts.sessionsEnded, { completed: 0, abandoned: 0, canceled: 1, "time-limit": 1 });
  assert.equal(summary.counts.participantsLeft, 1);
  assert.equal(summary.counts.participantsStarted, 4);
  assert.deepEqual(summary.counts.checkIns.start, { verified: 4, rejected: 1 });
  assert.equal(summary.counts.technicalErrors.client["gps-denied"], 1);
  assert.equal(summary.counts.technicalErrors.server["gps-unavailable"], 1);
  assert.deepEqual(summary.counts.completion, { numerator: 1, denominator: 1 });
  assert.deepEqual(summary.counts.duration, { sampleCount: 1, meanMs: durationMs });
  assert.equal(Object.hasOwn(summary, "landmarkContext"), false);

  const result = await owner.get(query("analytics"));
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.match(result.headers.get("cache-control"), /private.*no-store/);
  const { analytics } = result.body;
  assert.equal(analytics.packId, packId);
  assert.equal(analytics.packVersion, version);
  assert.equal(analytics.snapshotHash, snapshot.hash);
  assert.equal(analytics.format, "claim-the-city");
  assert.equal(analytics.gameplay.state, "available");
  assert.deepEqual(analytics.gameplay.counts.completion, { numerator: 1, denominator: 1 });
  assert.deepEqual(analytics.gameplay.counts.duration, { sampleCount: 1, meanMs: durationMs });
  assert.deepEqual(analytics.gameplay.counts.checkIns.landmark, { verified: 4, rejected: 4 });
  assert.equal(Object.hasOwn(analytics.gameplay.counts, "challenges"), false);
  assert.deepEqual(analytics.landmarks, {
    state: "available",
    values: [{
      landmarkId: landmark.id, name: landmark.name, checkIns: { verified: 4, rejected: 4 },
      challengeStarts: 4, challengeResults: { completed: 1, rejected: 3 },
    }],
  });
  assert.deepEqual(analytics.surveys.enjoyment, { state: "available", values: { mean: 4, answered: 3, skipped: 0 } });
  assert.deepEqual(analytics.surveys.exploration.discovered, { state: "available", values: { yes: 2, no: 1, skipped: 0 } });
  assert.deepEqual(analytics.surveys.exploration.learned, { state: "insufficient-cohort" });
  assert.deepEqual(analytics.surveys.exploration.joinAgain, { state: "no-data" });
  assert.equal(analytics.surveys.eligibleParticipants, 4);
  assert.equal(analytics.surveys.distinctRespondents, 3);
  assert.equal(analytics.surveys.submittedSurveys, 3);
  assert.equal(analytics.surveys.responseRate, 0.75);
  assert.deepEqual(analytics.reports, { state: "available", publishedReports: 3, byReason: { gps: 3 } });
  assert.doesNotMatch(JSON.stringify([summary, analytics]),
    /CLAIM-GROUP|private-pseudonym|participantId|Kontak privat|Catatan privat|latitude|longitude/);

  assert.equal((await outsider.post(field, { type: "delete-metrics", testId })).status, 403);
  assert.equal((await owner.post(field, { type: "delete-metrics", testId })).status, 200);
  assert.equal((await owner.get(query("metrics"))).body.summary.state, "deleted");
  assert.deepEqual((await owner.get(query("analytics"))).body.analytics.landmarks, { state: "deleted" });
});

test("authorized Claim comparisons distinguish played modes from the modes used for check-ins", async t => {
  const { owner, outsider, guest, pack, iterations, restoreIteration, eventsFor, recordFinishedRoom } = await reportingFixture(t);
  const baseline = restoreIteration("Acuan", pack, { conditions: "Pagi cerah" });
  const aligned = restoreIteration("Kondisi pembanding");
  const changed = structuredClone(pack);
  changed.geography.checkInRadiusMeters += 1;
  changed.geography.landmarks[0].latitude += 0.0001;
  const sparse = restoreIteration("Putaran solo", changed, { conditions: "Hujan ringan" });
  recordFinishedRoom(baseline.id, "CLAIM-BASELINE", 3, 90_000, "canceled");
  recordFinishedRoom(aligned.id, "CLAIM-ALIGNED", 3, 120_000, "canceled");
  recordFinishedRoom(sparse.id, "CLAIM-SOLO", 1, 150_000, "canceled");
  iterations.addRoom(aligned.id, "CLAIM-SOLO-LOBBY", 1);
  eventsFor(aligned.id, "CLAIM-SOLO-LOBBY")("rejected-check", {
    type: "check-in", kind: "start", outcome: "rejected", participantId: "lobby-pseudonym",
  });
  for (const { id } of [baseline, aligned, sparse]) {
    assert.equal((await owner.post(field, { type: "stop", testId: id })).status, 200);
  }

  const query = field + "/compare?" + new URLSearchParams([baseline.id, aligned.id, sparse.id].map(id => ["testId", id]));
  assert.equal((await guest.get(query)).status, 401);
  assert.equal((await outsider.get(query)).status, 403);
  const result = await owner.get(query);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.match(result.headers.get("cache-control"), /private.*no-store/);
  const { comparison } = result.body;
  assert.equal(comparison.format, "claim-the-city");
  assert.deepEqual(comparison.iterations.map(item => item.modes), [["group"], ["group"], ["solo"]]);
  assert.deepEqual(comparison.iterations.map(item => item.participantCount), [3, 3, null]);
  assert.deepEqual(comparison.iterations.slice(0, 2).map(item => item.checkInModes), [["group"], ["group", "solo"]]);
  assert.deepEqual(comparison.changes[0], ["check-in-modes", "conditions"]);
  for (const change of ["modes", "rules", "targets", "conditions"]) assert.ok(comparison.changes[1].includes(change));
  const verified = comparison.metrics.find(row => row.id === "verified-check-ins");
  assert.deepEqual(verified.deltas[0], { state: "incompatible" });
  const duration = comparison.metrics.find(row => row.id === "duration");
  assert.deepEqual(duration.values[0], { state: "available", value: 1.5, denominator: 1 });
  assert.deepEqual(duration.deltas[0], { state: "available", value: 0.5 });
  assert.deepEqual(duration.values[2], { state: "withheld" });
  assert.doesNotMatch(JSON.stringify(comparison), /roomCode|participantId|Kontak privat|latitude|longitude/);
});
