import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

const api = "/api/rulebooks";
const field = api + "/field-tests";
const readiness = {
  publicAccess: true, openingHours: true, startAndRegroup: true,
  organizerContact: "Kontak privat uji", weatherPlan: "Berteduh jika hujan", stopPlan: "Pulang lewat titik aman",
};

for (const [format, mode] of [["claim-the-city", "claim"], ["hide-and-seek", "seek"]]) {
  test(`compares authorized frozen ${format} iterations and appends a retry-safe history`, async t => {
    let now = Date.UTC(2026, 10, 29);
    const directory = await mkdtemp(join(tmpdir(), "kelana-field-compare-"));
    const options = { databasePath: join(directory, "comparison.sqlite"), now: () => now, allowSandboxAuthOtp: true };
    let server = createSoloServer(options);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(async () => {
      await new Promise(resolve => server.close(resolve));
      await rm(directory, { recursive: true, force: true });
    });
    const client = () => makeClient(`http://127.0.0.1:${server.address().port}`);
    const owner = client(), stranger = client(), guest = client(), guest2 = client();
    await signInWithSandboxOtp(owner, "compare-owner@kelana.test", "Koordinator");
    await signInWithSandboxOtp(stranger, "compare-outsider@kelana.test", "Tamu");
    assert.equal((await owner.post(api + "/communities", {
      type: "create", slug: "uji-band", name: "Kelana", isPublic: false,
    })).status, 200);
    const clone = slug => owner.post(api, {
      type: "clone-official", packId: slug, templatePackId: `official-jakarta-compact-${mode}`,
      communitySlug: "uji-band", title: "Draf pengujian", byline: "Kelana", priceIdr: 0,
    });
    const { body: { record: first } } = await clone(`uji-band-${mode}`);
    const { packId, version } = first;
    let { pack, snapshot } = first;
    if (mode === "seek") {
      const seed = structuredClone(snapshot);
      seed.stations.at(-1).eligibleHidingAnchor = false;
      const saved = await owner.post(api, { type: "save-draft", pack, snapshot: seed, rehashSnapshot: true });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      ({ pack, snapshot } = saved.body.record);
    }
    const make = (label, selectedVersion = version, plan, selectedPack = packId) =>
      owner.post(field, { type: "create", packId: selectedPack, version: selectedVersion, label, readiness, plan });
    const originalPlan = { hypothesis: "<p>Rute lebih mudah</p>", changeSummary: "Uji awal", conditions: "Pagi cerah", participantCount: 3 };
    const { status, body: { test: baseline } } = await make("Acuan", version, originalPlan);
    assert.equal(status, 200);
    assert.equal((await make("Jumlah keliru", version, { participantCount: -1 })).status, 400);
    assert.equal((await make("Isi keliru", version, { participantCount: 4, photos: ["hidden"] })).status, 400);
    assert.equal((await owner.post(field, {
      type: "add-iteration-note", testId: baseline.id, noteId: "open-note", kind: "next-action", text: "Tunggu penutupan",
    })).status, 409);
    if (mode === "seek") {
      const variant = structuredClone(snapshot);
      const station = variant.stations.at(-1);
      station.attributes = { ...station.attributes, "fixture-kind": "underground" };
      station.name += " Barat";
      const saved = await owner.post(api, { type: "save-draft", pack, snapshot: variant, rehashSnapshot: true });
      assert.equal(saved.status, 200);
    }
    const { body: { test: aligned } } = await make("Kondisi pembanding");

    const changed = { ...pack, geography: { ...pack.geography, checkInRadiusMeters: pack.geography.checkInRadiusMeters + 1 } };
    if (mode === "claim") changed.geography.landmarks = pack.geography.landmarks.map((landmark, index) =>
      index === 0 ? { ...landmark, latitude: landmark.latitude + 0.0001 } : landmark);
    assert.equal((await owner.post(api, { type: "save-draft", pack: changed, snapshot })).status, 200);
    const { body: { test: sameVersion } } = await make("Uji kedua", version, { conditions: "Hujan ringan", participantCount: 2 });
    const newer = { ...changed, meta: { ...changed.meta, version: version + 1, title: "Versi berikutnya" } };
    assert.equal((await owner.post(api, { type: "save-draft", pack: newer, snapshot })).status, 200);
    const { body: { test: nextVersion } } = await make("Versi berikutnya", version + 1);
    const unrelatedPack = `uji-beda-${mode}`;
    assert.equal((await clone(unrelatedPack)).status, 200);
    const { body: { test: unrelated } } = await make("Pengalaman lain", version, undefined, unrelatedPack);
    const compare = (actor, ...ids) => actor.get(field + "/compare?" + new URLSearchParams(ids.map(id => ["testId", id])));
    assert.equal((await compare(client(), baseline.id, sameVersion.id)).status, 401);
    assert.equal((await compare(stranger, baseline.id, sameVersion.id)).status, 403);
    assert.equal((await compare(owner, baseline.id, baseline.id)).status, 400);
    assert.equal((await compare(owner, baseline.id)).status, 400);
    assert.equal((await compare(owner, baseline.id, unrelated.id)).status, 400);

    async function run(testId, mode, guests, elapsed) {
      const opened = await owner.post(field, { type: "open-room", testId, mode });
      assert.equal(opened.status, 200);
      const { roomCode, token } = opened.body.invitation;
      for (const guest of guests) {
        assert.equal((await guest.post(field, { type: "join", token, consent: true, name: "Peserta privat" })).status, 200);
      }
      const act = (actor, type, details = {}) => actor.post(api, {
        type: "room-action", roomCode, action: { type, actionId: `compare-${type}`, ...details },
      });
      const fix = { latitude: snapshot.startPoint.latitude, longitude: snapshot.startPoint.longitude, accuracy: 8, timestamp: now };
      for (const actor of [owner, ...guests]) {
        assert.equal((await act(actor, "check-in-start", { fix })).body.error, undefined);
        assert.equal((await act(actor, "ready", { ready: true })).body.error, undefined);
      }
      assert.equal((await act(owner, "start")).body.error, undefined);
      now += elapsed;
      assert.equal((await owner.post(field, { type: "stop", testId })).status, 200);
      return roomCode;
    }
    await run(baseline.id, "group", [guest, guest2], 90_000);
    await run(sameVersion.id, mode === "claim" ? "solo" : "group", mode === "claim" ? [] : [guest], 150_000);
    if (mode === "claim") {
      const { body: { invitation } } = await owner.post(field, { type: "open-room", testId: aligned.id, mode: "solo" });
      const denied = await owner.post(api, {
        type: "room-action", roomCode: invitation.roomCode, action: {
          type: "check-in-start", actionId: "solo-lobby-rejected", fix: { latitude: snapshot.startPoint.latitude,
            longitude: snapshot.startPoint.longitude, accuracy: 999, timestamp: now },
        },
      });
      assert.equal(denied.body.error, "inaccurate-fix");
    }
    await run(aligned.id, "group", [guest, guest2], 120_000);
    const checked = (await compare(owner, baseline.id, aligned.id)).body.comparison;
    assert.deepEqual(checked.iterations.map(item => item.modes), [["group"], ["group"]]);
    if (mode === "claim") {
      assert.deepEqual(checked.iterations.map(item => item.checkInModes), [["group"], ["group", "solo"]]);
      assert.deepEqual(checked.changes, [["check-in-modes", "conditions"]]);
      assert.deepEqual(checked.metrics.find(row => row.id === "verified-check-ins").deltas, [{ state: "incompatible" }]);
      assert.deepEqual(checked.metrics.find(row => row.id === "duration").deltas, [{ state: "available", value: 0.5 }]);
    } else {
      assert.deepEqual(checked.changes, [["snapshot", "targets", "conditions"]]);
      assert.deepEqual(checked.metrics.find(row => row.id === "duration").deltas, [{ state: "incompatible" }]);
    }
    const note = { type: "add-iteration-note", testId: baseline.id, noteId: "next-dd1", kind: "next-action", text: "<b>Uji ulang pada sore hari</b>" };
    assert.equal((await stranger.post(field, note)).status, 403);
    const noteCreated = await owner.post(field, note);
    assert.equal(noteCreated.status, 200, JSON.stringify(noteCreated.body));
    now += 2_000;
    const noteRetry = await owner.post(field, note);
    assert.deepEqual(noteRetry.body.note, noteCreated.body.note);
    assert.equal((await owner.post(field, { ...note, text: "Jangan timpa" })).status, 409);
    assert.equal((await owner.post(field, { ...note, noteId: "next-dd2", kind: "observation", text: "Rute padat" })).status, 200);

    const compared = await compare(owner, baseline.id, sameVersion.id, nextVersion.id);
    assert.equal(compared.status, 200, JSON.stringify(compared.body));
    assert.match(compared.headers.get("cache-control"), /private.*no-store/);
    const { comparison } = compared.body;
    assert.equal(comparison.format, format);
    assert.deepEqual(comparison.iterations.map(iteration => iteration.packVersion), [version, version, version + 1]);
    assert.equal(comparison.iterations[0].snapshotHash, baseline.snapshotHash);
    assert.equal(comparison.iterations[0].plan.hypothesis, "Rute lebih mudah");
    assert.deepEqual(comparison.iterations[0].notes.map(note => note.text), ["Uji ulang pada sore hari", "Rute padat"]);
    assert.deepEqual(comparison.iterations[0].modes, ["group"]);
    assert.equal(comparison.iterations[0].participantCount, 3);
    assert.equal(comparison.iterations[1].participantCount, null);
    assert.ok(comparison.changes[0].includes("rules"));
    assert.ok(comparison.changes[0].includes("conditions"));
    if (mode === "claim") {
      assert.deepEqual(comparison.iterations[1].modes, ["solo"]);
      assert.ok(comparison.changes[0].includes("modes"));
      assert.ok(comparison.changes[0].includes("targets"));
    }
    assert.ok(comparison.changes[1].includes("version"));
    const duration = comparison.metrics.find(row => row.id === "duration");
    assert.equal(duration.unit, "minutes");
    assert.deepEqual(duration.values[0], { state: "available", value: 1.5, denominator: 1 });
    assert.equal(duration.values[1].state, "withheld");
    assert.equal(duration.values[2].state, "pending");
    assert.equal(duration.deltas[1].state, "incomplete");
    assert.doesNotMatch(JSON.stringify(comparison), /roomCode|participantId|Kontak privat|Peserta privat|latitude|longitude/);
    const cookie = [...owner.cookies].map(([key, value]) => `${key}=${value}`).join("; ");
    await new Promise(resolve => server.close(resolve));
    server = createSoloServer(options);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const restored = client();
    const afterRestart = await compare({ get: path => restored.get(path, { cookie }) }, baseline.id, sameVersion.id, nextVersion.id);
    assert.deepEqual(afterRestart.body.comparison, comparison);
  });
}
