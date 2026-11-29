import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

const api = "/api/rulebooks";
const field = api + "/field-tests";
const feedback = field + "/feedback";
const readiness = {
  publicAccess: true, openingHours: true, startAndRegroup: true,
  organizerContact: "Koordinator di titik awal",
  weatherPlan: "Tunda jika hujan",
  stopPlan: "Pergi ke titik aman",
};

for (const [format, mode] of [["claim-the-city", "claim"], ["hide-and-seek", "seek"]]) {
  test(`field feedback stays participant-scoped in ${format} and accepts surveys from early leavers`, async t => {
    let now = Date.UTC(2026, 10, 29);
    const directory = await mkdtemp(join(tmpdir(), "kelana-feedback-test-"));
    const options = { databasePath: join(directory, "feedback.sqlite"), now: () => now, allowSandboxAuthOtp: true };
    let server = createSoloServer(options);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(async () => {
      await new Promise(resolve => server.close(resolve));
      await rm(directory, { recursive: true, force: true });
    });
    const fresh = () => makeClient(`http://127.0.0.1:${server.address().port}`);
    let host = fresh(), guest = fresh();
    const other = fresh(), outsider = fresh();
    await signInWithSandboxOtp(host, "feedback-organizer@kelana.test", "Kelana QA");
    await signInWithSandboxOtp(outsider, "feedback-outsider@kelana.test", "Di luar tim");
    const communitySlug = "uji-masukan";
    assert.equal((await host.post(api + "/communities", {
      type: "create", slug: communitySlug, name: "Kelana", isPublic: false,
    })).status, 200);
    const cloned = await host.post(api, {
      type: "clone-official", packId: `uji-masukan-${mode}`, templatePackId: `official-jakarta-compact-${mode}`,
      title: "Draf masukan", byline: "Kelana", priceIdr: 0, communitySlug,
    });
    assert.equal(cloned.status, 200, JSON.stringify(cloned.body));
    const { packId, version, pack, snapshot } = cloned.body.record;
    const simulated = await host.post(api, { type: "start-draft-playtest", packId, version });
    assert.equal(simulated.status, 200);
    assert.equal((await host.get(feedback + "?roomCode=" + simulated.body.roomCode)).status, 404);
    const created = await host.post(field, { type: "create", packId, version, label: "Putaran pertama", readiness });
    assert.equal(created.status, 200);
    const { id: testId } = created.body.test;
    const opened = await host.post(field, { type: "open-room", testId, mode: "group" });
    assert.equal(opened.status, 200);
    const { roomCode, token } = opened.body.invitation;
    const mineUrl = feedback + "?roomCode=" + roomCode;
    const resultsUrl = feedback + "?testId=" + testId;
    assert.equal((await outsider.get(mineUrl)).status, 404);
    assert.equal((await outsider.get(resultsUrl)).status, 403);
    assert.equal((await fresh().get(resultsUrl)).status, 401);
    for (const who of [guest, other]) {
      assert.equal((await who.post(field, { type: "join", token, consent: true, name: "Nama peserta tersembunyi" })).status, 200);
    }
    const post = (who, input) => who.post(feedback, { roomCode, ...input });
    const getMine = async who => {
      const result = await who.get(mineUrl);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      return result.body.feedback;
    };
    const report = {
      reason: "inaccessible", note: "<b>Gerbang tertutup</b>",
      context: { kind: "landmark", id: mode === "claim" ? pack.geography.landmarks[0].id : snapshot.pois[0].id },
    };
    assert.equal((await post(guest, { type: "report", report: {
      ...report, context: { kind: "landmark", id: "hidden-or-invented" },
    }, revision: 0 })).status, 400);
    assert.equal((await post(guest, { type: "report", report: {
      ...report, context: { kind: "challenge", id: "private-unseen-challenge" },
    }, revision: 0 })).status, 400);
    assert.equal((await post(guest, { type: "report", report, revision: 0 })).status, 200);
    assert.equal((await post(guest, { type: "report", report, revision: 0 })).status, 200);
    const first = await getMine(guest);
    assert.equal(first.reports.length, 1);
    assert.doesNotMatch(first.reports[0].note, /[<>]/);
    assert.equal((await getMine(other)).reports.length, 0);
    assert.equal((await post(guest, { type: "survey", response: { enjoyment: 4 }, revision: 0 })).status, 409);
    const revised = { ...report, note: "Gerbang sisi barat tertutup" };
    assert.equal((await post(guest, { type: "report", report: revised, revision: first.reports[0].revision })).status, 200);
    await signInWithSandboxOtp(guest, "feedback-former-guest@kelana.test", "Peserta terdaftar");
    const afterSignIn = await getMine(guest);
    assert.equal(afterSignIn.reports[0].note, revised.note);
    const action = (who, type, actionId, properties = {}) =>
      who.post(api, { type: "room-action", roomCode, action: { type, actionId, ...properties } });
    const lobbyReport = { reason: "gps", note: "Sinyal berhenti di pintu masuk" };
    assert.equal((await post(other, { type: "report", report: lobbyReport, revision: 0 })).status, 200);
    assert.equal((await action(other, "leave", "lobby-exit")).body.error, undefined);
    const departedLobby = await getMine(other);
    assert.equal(departedLobby.surveyEligible, false);
    assert.equal(departedLobby.reports.length, 1);
    assert.equal((await post(other, { type: "report", report: lobbyReport, revision: departedLobby.reports[0].revision, withdraw: true })).status, 200);
    assert.equal((await post(other, { type: "report", report: { reason: "other" }, revision: 0 })).status, 409);
    assert.equal((await other.post(field, { type: "join", token, consent: true, name: "Tamu kembali" })).status, 200);
    const fix = { latitude: snapshot.startPoint.latitude, longitude: snapshot.startPoint.longitude, accuracy: 8, timestamp: now };
    for (const who of [host, guest, other]) {
      assert.equal((await action(who, "check-in-start", "in", { fix })).body.error, undefined);
      assert.equal((await action(who, "ready", "ready", { ready: true })).body.error, undefined);
    }
    assert.equal((await action(host, "start", "start")).body.error, undefined);
    now += 25_000;
    assert.equal((await action(guest, "leave", "exit")).body.error, undefined);
    if (mode === "claim") assert.equal((await guest.get(`${api}/rooms/${roomCode}`)).status, 404);
    assert.ok((await getMine(guest)).surveyEligible);
    const survey = { type: "survey", response: { enjoyment: 4, discovered: true, learned: false }, revision: 0 };
    assert.equal((await post(guest, survey)).status, 200);
    assert.equal((await post(guest, survey)).status, 200);
    assert.equal((await host.post(field, { type: "stop", testId })).status, 200);
    assert.ok((await getMine(host)).surveyEligible);
    await new Promise(resolve => server.close(resolve));
    server = createSoloServer(options);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const restore = client => {
      const next = fresh();
      const cookie = [...client.cookies].map(([key, value]) => `${key}=${value}`).join("; ");
      return { get: path => next.get(path, { cookie }), post: (path, body) => next.post(path, body, { cookie }) };
    };
    host = restore(host);
    guest = restore(guest);
    assert.equal((await guest.get(`${api}/rooms/${roomCode}`)).status, 404);
    assert.equal((await getMine(guest)).survey.response.enjoyment, 4);
    const summary = (await host.get(resultsUrl)).body.summary;
    assert.equal(summary.snapshotHash, snapshot.hash);
    assert.equal(summary.eligibleParticipants, 3);
    assert.equal(summary.distinctRespondents, 1);
    assert.equal(summary.answeredSurveys, 1);
    assert.equal(summary.responseRate, 1 / 3);
    assert.deepEqual(summary.missing, { enjoyment: 0, discovered: 0, learned: 0, exploreFurther: 1, joinAgain: 1 });
    assert.doesNotMatch(JSON.stringify(summary), /Peserta terdaftar|latitude|longitude|participantId|credentials/);
    const mine = await getMine(guest);
    assert.equal((await post(guest, { type: "survey", revision: mine.survey.revision, withdraw: true })).status, 200);
    assert.equal((await post(guest, survey)).status, 409);
    assert.equal((await post(guest, { type: "report", report: revised, revision: mine.reports[0].revision, withdraw: true })).status, 200);
    const after = (await host.get(resultsUrl)).body.summary;
    assert.equal(after.answeredSurveys, 0);
    assert.equal(after.reports.length, 0);
    assert.equal(after.distinctRespondents, 0);
    now += 30 * 24 * 60 * 60_000;
    const accountAfterRetention = fresh();
    await signInWithSandboxOtp(accountAfterRetention, "feedback-former-guest@kelana.test", "Peserta terdaftar");
    assert.equal((await post(accountAfterRetention, survey)).status, 404);
  });
}
