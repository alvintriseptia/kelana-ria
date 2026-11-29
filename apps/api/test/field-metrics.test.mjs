import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

const api = "/api/rulebooks";
const field = api + "/field-tests";
const readiness = {
  publicAccess: true, openingHours: true, startAndRegroup: true,
  organizerContact: "Nomor tokoh rahasia pengujian",
  weatherPlan: "Tunda jika hujan deras",
  stopPlan: "Hubungi panitia dari titik aman",
};

for (const [format, mode] of [["claim-the-city", "claim"], ["hide-and-seek", "seek"]]) {
  test(`field metrics for ${format} count started rooms once and contain no participant inputs`, async t => {
    let now = Date.UTC(2026, 10, 29);
    const server = createSoloServer({
      databasePath: ":memory:", now: () => now, allowSandboxAuthOtp: true, allowHideSeekQa: true,
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const client = () => makeClient(`http://127.0.0.1:${server.address().port}`);
    const host = client(), outsider = client();
    const guests = [client(), client()];
    const participants = [host, ...guests];
    await signInWithSandboxOtp(host, "metrics-organizer@kelana.test", "Koordinator rahasia");
    await signInWithSandboxOtp(outsider, "metrics-outsider@kelana.test", "Tamu");
    const communitySlug = "uji-metrik";
    await host.post(api + "/communities", { type: "create", slug: communitySlug, name: "Kelana", isPublic: false });
    const clone = await host.post(api, {
      type: "clone-official", packId: `uji-metrik-${mode}`, templatePackId: `official-jakarta-compact-${mode}`,
      title: "Draf metrik", byline: "Kelana", priceIdr: 0, communitySlug,
    });
    assert.equal(clone.status, 200, JSON.stringify(clone.body));
    const { packId, version, pack, snapshot } = clone.body.record;
    const simulation = await host.post(api, { type: "start-draft-playtest", packId, version });
    assert.equal(simulation.body.qa, true);
    assert.equal((await host.post(field, {
      type: "record-error", roomCode: simulation.body.roomCode, actionId: "simulation-error", error: "gps-denied",
    })).status, 404);
    const start = snapshot.startPoint;
    const { body: created, status } = await host.post(field, {
      type: "create", packId, version, label: "Putaran kota", readiness,
    });
    assert.equal(status, 200, JSON.stringify(created));
    const testId = created.test.id;
    const url = field + "/metrics?" + new URLSearchParams({ testId });
    assert.equal((await client().get(url)).status, 401);
    assert.equal((await outsider.get(url)).status, 403);
    const { summary: before } = (await host.get(url)).body;
    assert.equal(before.state, "in-progress");
    assert.equal(before.counts, undefined);
    const { body: opened } = await host.post(field, { type: "open-room", testId, mode: "group" });
    const { roomCode, token } = opened.invitation;
    const invite = await client().post(field, { type: "preview-invite", token });
    assert.equal(invite.body.invitation.metricsVersion, 1);
    for (const guest of guests) {
      assert.equal((await guest.post(field, { type: "join", token, consent: true, name: "Nama peserta rahasia" })).status, 200);
    }

    const action = (who, type, actionId, properties = {}) =>
      who.post(api, { type: "room-action", roomCode, action: { type, actionId, ...properties } });
    const coords = { latitude: start.latitude, longitude: start.longitude, accuracy: 8, timestamp: now };
    const rejected = await action(guests[0], "check-in-start", "not-verified", { fix: { ...coords, accuracy: 999 } });
    assert.ok(rejected.body.error);
    for (const who of participants) {
      assert.equal((await action(who, "check-in-start", "verified", { fix: coords })).body.error, undefined);
      assert.equal((await action(who, "ready", "ready", { ready: true })).body.error, undefined);
    }
    assert.equal((await action(guests[0], "check-in-start", "verified", { fix: coords })).body.error, undefined);
    assert.equal((await action(host, "start", "start")).body.error, undefined);
    await guests[0].get(`${api}/rooms/${roomCode}`);
    assert.equal((await action(host, "start", "start")).body.error, undefined);
    const signal = { type: "record-error", roomCode, actionId: "error-1", error: "gps-denied" };
    assert.equal((await outsider.post(field, signal)).status, 404);
    assert.equal((await guests[0].post(field, { ...signal, error: "raw-client-content" })).status, 400);
    assert.equal((await guests[0].post(field, signal)).status, 200);
    assert.equal((await guests[0].post(field, signal)).status, 200);
    const { summary: live } = (await host.get(url)).body;
    assert.equal(live.state, "in-progress");
    assert.equal(live.counts, undefined);
    await signInWithSandboxOtp(guests[0], "metrics-former-guest@kelana.test", "Peserta terdaftar");

    now += 21_000;
    if (mode === "claim") {
      assert.equal((await action(guests[0], "leave", "left-active")).body.error, undefined);
      assert.equal((await guests[0].post(field, signal)).status, 404);
      now += pack.session.durationMs;
    }
    assert.equal((await host.post(field, { type: "stop", testId })).status, 200);
    const { summary } = (await host.get(url)).body;
    assert.equal(summary.state, "available");
    assert.equal(summary.version, 1);
    assert.equal(summary.format, format);
    assert.equal(summary.snapshotHash, snapshot.hash);
    assert.equal(summary.counts.sessionsStarted, 1);
    assert.equal(summary.counts.sessionsEnded[mode === "claim" ? "time-limit" : "canceled"], 1);
    assert.equal(summary.counts.participantsLeft, mode === "claim" ? 1 : 0);
    assert.equal(summary.counts.participantsStarted, 3);
    assert.deepEqual(summary.counts.checkIns.start, { verified: 3, rejected: 1 });
    assert.equal(summary.counts.technicalErrors.client["gps-denied"], 1);
    assert.equal(summary.counts.technicalErrors.server["gps-unavailable"], 1);
    assert.deepEqual(summary.counts.completion, { numerator: mode === "claim" ? 1 : 0, denominator: 1 });
    assert.deepEqual(summary.counts.duration, { sampleCount: 1, meanMs: mode === "claim" ? pack.session.durationMs : 21_000 });
    const raw = JSON.stringify(summary);
    for (const privateValue of ["Koordinator rahasia", "Nomor tokoh", "Nama peserta", "latitude", "longitude", "answerCode", token]) {
      assert.equal(raw.includes(privateValue), false);
    }
    const later = await host.post(field, { type: "create", packId, version, label: "Iterasi berikutnya", readiness });
    assert.equal(later.body.test.iteration, 2);
    assert.equal((await host.get(field + "/metrics?" + new URLSearchParams({ testId: later.body.test.id }))).body.summary.state, "in-progress");
    assert.equal((await outsider.post(field, { type: "delete-metrics", testId })).status, 403);
    assert.equal((await host.post(field, { type: "delete-metrics", testId })).status, 200);
    assert.equal((await host.get(url)).body.summary.state, "deleted");
  });
}

test("a failed metrics write leaves the committed field game playable", async () => {
  const { rulebookStore } = await import("../dist/rulebook-store.js");
  const dir = await mkdtemp(join(tmpdir(), "kelana-field-metrics-"));
  const path = join(dir, "playtest.sqlite");
  const now = Date.UTC(2026, 10, 29);
  const store = rulebookStore(path, { now: () => now });
  const probe = new DatabaseSync(path);
  const principal = "user:field-host";
  try {
    store.communities.change({
      userId: "field-host", email: "host@kelana.test", displayName: "Koordinator",
    }, { type: "create", slug: "uji-privat", name: "Uji Privat", isPublic: false }, now);
    const cloned = store.cloneOfficialTemplate("official-jakarta-compact-claim", principal, {
      packId: "draf-privat", title: "Rute Uji", byline: "Uji Privat", priceIdr: 0, communitySlug: "uji-privat",
    }, now);
    assert.equal(cloned.ok, true);
    const { packId, version, snapshot } = cloned.record;
    const created = store.createFieldTest(principal, { packId, version, label: "Uji Gangguan", readiness }, now);
    assert.equal(created.ok, true);
    const room = store.openFieldRoom(principal, created.test.id, "Koordinator", now, "solo");
    assert.equal(room.ok, true);
    const roomCode = room.test.rooms[0].roomCode;
    probe.exec(`CREATE TRIGGER fail_record BEFORE INSERT ON field_metric_events
      BEGIN SELECT RAISE(ABORT, 'metrics storage fixture failure'); END;`);
    const fix = { latitude: snapshot.startPoint.latitude, longitude: snapshot.startPoint.longitude, accuracy: 8, timestamp: now };
    assert.equal(store.actInRoom(roomCode, principal, { type: "check-in-start", actionId: "check", fix }, now).error, undefined);
    assert.equal(store.actInRoom(roomCode, principal, { type: "ready", actionId: "ready", ready: true }, now).error, undefined);
    assert.equal(store.actInRoom(roomCode, principal, { type: "start", actionId: "start" }, now).error, undefined);
    assert.equal(store.viewRoom(roomCode, principal, now).room.phase, "active");
    assert.equal(probe.prepare("SELECT count(*) AS total FROM field_metric_events").get().total, 0);
  } finally {
    probe.close();
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
