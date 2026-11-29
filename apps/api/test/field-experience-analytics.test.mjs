import assert from "node:assert/strict";
import { test } from "node:test";
import { createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

const api = "/api/rulebooks";
const field = api + "/field-tests";
const readiness = {
  publicAccess: true, openingHours: true, startAndRegroup: true,
  organizerContact: "Kontak privat pengujian",
  weatherPlan: "Berteduh jika hujan",
  stopPlan: "Kembali ke titik awal",
};

for (const [format, slug] of [["claim-the-city", "claim"], ["hide-and-seek", "seek"]]) {
  test(`creator analytics combines frozen ${format} outcomes with eligible self-reported answers`, async t => {
    let now = Date.UTC(2026, 10, 29);
    const server = createSoloServer({ databasePath: ":memory:", now: () => now, allowSandboxAuthOtp: true });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const client = () => makeClient(`http://127.0.0.1:${server.address().port}`);
    const owner = client(), otherCommunity = client(), guests = [client(), client(), client()];
    const participants = [owner, ...guests];
    await signInWithSandboxOtp(owner, "analytics-owner@kelana.test", "Pemilik privat");
    await signInWithSandboxOtp(otherCommunity, "outside-owner@kelana.test", "Komunitas lain");
    for (const [actor, slug] of [[owner, "uji-analitik"], [otherCommunity, "bukan-uji-analitik"]]) {
      assert.equal((await actor.post(api + "/communities", { type: "create", slug, name: "Kelana", isPublic: false })).status, 200);
    }
    const cloned = await owner.post(api, {
      type: "clone-official", packId: `uji-analitik-${slug}`, templatePackId: `official-jakarta-compact-${slug}`,
      communitySlug: "uji-analitik", title: "Draf lama", byline: "Tim kreator", priceIdr: 0,
    });
    assert.equal(cloned.status, 200);
    const { packId, version, pack, snapshot } = cloned.body.record;
    const create = (label, editionVersion = version) =>
      owner.post(field, { type: "create", packId, version: editionVersion, label, readiness });
    const { body: { test: iteration } } = await create("Putaran pertama");
    const editedPack = { ...pack, meta: { ...pack.meta, title: "Draf telah disunting" } };
    if (slug === "claim") {
      editedPack.geography = { ...pack.geography, landmarks: pack.geography.landmarks.map((landmark, index) =>
        index === 0 ? { ...landmark, name: "Nama setelah salinan uji" } : landmark) };
    }
    assert.equal((await owner.post(api, { type: "save-draft", pack: editedPack, snapshot })).status, 200);
    const nextPack = { ...editedPack, meta: { ...editedPack.meta, version: version + 1, title: "Draf versi berikutnya" } };
    const saved = await owner.post(api, { type: "save-draft", pack: nextPack, snapshot });
    assert.equal(saved.status, 200);
    const { body: { test: otherIteration } } = await create("Putaran versi baru", version + 1);
    const query = testId => field + "/analytics?" + new URLSearchParams({ testId });
    assert.equal((await client().get(query(iteration.id))).status, 401);
    assert.equal((await otherCommunity.get(query(iteration.id))).status, 403);
    assert.equal((await owner.get(query(iteration.id))).body.analytics.gameplay.state, "in-progress");
    const open = async testId => {
      const result = await owner.post(field, { type: "open-room", testId, mode: "group" });
      assert.equal(result.status, 200);
      return result.body.invitation;
    };
    const { roomCode: lobbyCode } = await open(iteration.id);
    const action = (who, roomCode, type, properties = {}) => who.post(api, {
      type: "room-action", roomCode, action: { type, actionId: `fixture-${type}`, ...properties },
    });
    assert.equal((await action(owner, lobbyCode, "leave")).body.error, undefined);
    const { roomCode, token } = await open(iteration.id);
    for (const guest of guests) {
      assert.equal((await guest.post(field, { type: "join", token, consent: true, name: "Nama privat pengujian" })).status, 200);
    }
    const fix = { latitude: snapshot.startPoint.latitude, longitude: snapshot.startPoint.longitude, accuracy: 8, timestamp: now };
    const feedback = (who, input) => who.post(field + "/feedback", { roomCode, revision: 0, ...input });
    for (const [i, who] of participants.entries()) {
      if (i < 3) assert.equal((await feedback(who, { type: "report", report: { reason: "gps", note: "Catatan privat uji" } })).status, 200);
      assert.equal((await action(who, roomCode, "check-in-start", { fix })).body.error, undefined);
      assert.equal((await action(who, roomCode, "ready", { ready: true })).body.error, undefined);
    }
    assert.equal((await feedback(owner, { type: "report", report: { reason: "safety" } })).status, 200);
    assert.equal((await action(owner, roomCode, "start")).body.error, undefined);
    const openReport = (await owner.get(query(iteration.id))).body.analytics;
    assert.equal(openReport.surveys.state, "in-progress");
    assert.equal(openReport.reports.state, "in-progress");

    const landmark = slug === "claim" ? pack.geography.landmarks[0] : undefined;
    if (landmark) {
      const landmarkFix = { latitude: landmark.latitude, longitude: landmark.longitude, accuracy: 8, timestamp: now };
      for (const who of participants) {
        const denied = await action(who, roomCode, "check-in-landmark", {
          actionId: "fixture-rejected-fix", landmarkId: landmark.id, fix: { ...landmarkFix, accuracy: 999 },
        });
        assert.equal(denied.body.error, "inaccurate-fix");
        assert.equal((await action(who, roomCode, "check-in-landmark", { landmarkId: landmark.id, fix: landmarkFix })).body.error, undefined);
        assert.equal((await action(who, roomCode, "bail-challenge", { landmarkId: landmark.id })).body.error, undefined);
      }
      now += pack.session.durationMs + 1_000;
    } else {
      now += 20_000;
      assert.equal((await action(guests[0], roomCode, "leave")).body.error, undefined);
    }
    assert.equal((await owner.post(field, { type: "stop", testId: iteration.id })).status, 200);
    const finishedRoom = (await owner.get(`${api}/rooms/${roomCode}`)).body.room;
    assert.equal(finishedRoom.outcome.reason, slug === "claim" ? "time" : "forfeit");
    for (let i = 0; i < 3; i++) {
      const response = { enjoyment: 3 + i, discovered: i !== 1, ...(i === 0 ? { learned: false } : {}), note: "Jangan ekspor catatan" };
      assert.equal((await feedback(participants[i], { type: "survey", response })).status, 200);
    }

    const result = await owner.get(query(iteration.id));
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.match(result.headers.get("cache-control"), /private.*no-store/);
    const { analytics } = result.body;
    assert.equal(analytics.packId, packId);
    assert.equal(analytics.packVersion, version);
    assert.equal(analytics.snapshotHash, snapshot.hash);
    assert.equal(analytics.format, format);
    assert.equal(analytics.gameplay.state, "available");
    assert.deepEqual(analytics.gameplay.counts.completion, { numerator: slug === "claim" ? 1 : 0, denominator: 1 });
    assert.deepEqual(analytics.gameplay.counts.duration,
      { meanMs: finishedRoom.outcome.at - finishedRoom.startedAt, sampleCount: 1 });
    assert.equal(analytics.gameplay.counts.sessionsEnded.canceled, 1);
    assert.deepEqual(analytics.gameplay.counts.checkIns.start, { verified: 4, rejected: 0 });
    assert.equal("challenges" in analytics.gameplay.counts, false);
    assert.deepEqual(analytics.surveys.enjoyment, { state: "available", values: { mean: 4, answered: 3, skipped: 0 } });
    assert.deepEqual(analytics.surveys.exploration.discovered,
      { state: "available", values: { yes: 2, no: 1, skipped: 0 } });
    assert.deepEqual(analytics.surveys.exploration.learned, { state: "insufficient-cohort" });
    assert.deepEqual(analytics.surveys.exploration.joinAgain, { state: "no-data" });
    assert.equal(analytics.surveys.responseRate, 0.75);
    assert.equal(analytics.surveys.eligibleParticipants, 4);
    assert.equal(analytics.surveys.distinctRespondents, 3);
    assert.equal(analytics.surveys.submittedSurveys, 3);
    assert.deepEqual(analytics.reports, { state: "available", publishedReports: 3, byReason: { gps: 3 } });
    assert.deepEqual(analytics.landmarks, landmark ? {
      state: "available",
      values: [{
        landmarkId: landmark.id, name: landmark.name, checkIns: { verified: 4, rejected: 4 },
        challengeStarts: 4, challengeResults: { completed: 0, rejected: 4 },
      }],
    } : { state: "unsupported" });
    assert.doesNotMatch(JSON.stringify(analytics), /Nama privat|Kontak privat|Catatan privat|ekspor catatan|latitude|longitude|participantId/);
    assert.equal((await owner.get(query(otherIteration.id))).body.analytics.gameplay.state, "in-progress");
    const smallRoom = await open(otherIteration.id);
    assert.equal((await guests[0].post(field, { type: "join", token: smallRoom.token, consent: true, name: "Tamu" })).status, 200);
    for (const who of [owner, guests[0]]) {
      assert.equal((await action(who, smallRoom.roomCode, "check-in-start", { fix: { ...fix, timestamp: now } })).body.error, undefined);
      assert.equal((await action(who, smallRoom.roomCode, "ready", { ready: true })).body.error, undefined);
    }
    assert.equal((await action(owner, smallRoom.roomCode, "start")).body.error, undefined);
    assert.equal((await owner.post(field, { type: "stop", testId: otherIteration.id })).status, 200);
    const sparse = (await owner.get(query(otherIteration.id))).body.analytics;
    assert.equal(sparse.packId, packId);
    assert.equal(sparse.packVersion, version + 1);
    assert.deepEqual(sparse.gameplay, { state: "insufficient-cohort" });
    assert.deepEqual(sparse.surveys, { state: "insufficient-cohort" });
    assert.deepEqual(sparse.reports, { state: "no-data" });
  });
}
