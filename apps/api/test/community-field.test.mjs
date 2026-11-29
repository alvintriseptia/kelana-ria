import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

const basePath = "/api/rulebooks";
const fieldPath = basePath + "/field-tests";
const ready = {
  publicAccess: true, openingHours: true, startAndRegroup: true,
  organizerContact: "Koordinator di titik mulai",
  weatherPlan: "Tunda jika cuaca buruk atau akses ditutup.",
  stopPlan: "Keluar dari permainan dan hubungi koordinator.",
};

for (const [format, tag] of [["claim-the-city", "claim"], ["hide-and-seek", "seek"]]) {
  test(`Private ${format} field rooms enforce consent, freeze a saved draft, and reject QA controls`, async t => {
    const dir = await mkdtemp(join(tmpdir(), "kelana-field-test-"));
    let now = Date.UTC(2026, 10, 29, 3);
    const create = () => createSoloServer({
      databasePath: join(dir, "field.sqlite"),
      now: () => now,
      allowSandboxAuthOtp: true,
      allowHideSeekQa: true,
      allowSandboxCheckout: true,
    });
    let server = create();
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    t.after(async () => {
      await new Promise(resolve => server.close(resolve));
      await rm(dir, { recursive: true, force: true });
    });
    const client = () => {
      const connected = makeClient(`http://127.0.0.1:${port}`);
      // This fixture restarts the server on the same port with existing session cookies.
      return {
        ...connected,
        get: path => connected.get(path, { connection: "close" }),
        post: (path, body) => connected.post(path, body, { connection: "close" }),
      };
    };
    const owner = client();
    const outsider = client();
    const guest = client();
    await signInWithSandboxOtp(owner, "field-organizer@kelana.test", "Koordinator");
    await signInWithSandboxOtp(outsider, "field-outsider@kelana.test", "Tamu");
    assert.equal((await guest.get(fieldPath)).status, 401);
    const slug = "kelana-lapangan";
    assert.equal((await owner.post(basePath + "/communities", { type: "create", slug, name: "Kelana Lapangan", isPublic: false })).status, 200);
    const clone = await owner.post(basePath, {
      type: "clone-official", packId: `uji-lapangan-${tag}`, templatePackId: `official-jakarta-compact-${tag}`,
      title: "Versi rute awal", byline: "Kelana Lapangan", priceIdr: 0, communitySlug: slug,
    });
    assert.equal(clone.status, 200, JSON.stringify(clone.body));
    const { packId, version, pack, snapshot } = clone.body.record;
    const createTest = { type: "create", packId, version, label: "Putaran lapangan", readiness: ready };
    assert.equal((await outsider.post(fieldPath, createTest)).status, 403);
    assert.equal((await owner.post(fieldPath, { ...createTest, readiness: { ...ready, publicAccess: false } })).status, 400);
    const invalidDraft = await owner.post(basePath, {
      type: "save-draft", pack, snapshot: { ...snapshot, boundaryPolygon: [] },
    });
    assert.equal(invalidDraft.status, 200);
    assert.equal(invalidDraft.body.validation.ok, false);
    assert.equal((await owner.post(fieldPath, createTest)).body.error, "validation-failed");
    assert.equal((await owner.post(basePath, { type: "save-draft", pack, snapshot })).status, 200);

    const created = await owner.post(fieldPath, createTest);
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const testId = created.body.test.id;
    assert.equal(created.body.test.snapshotHash, snapshot.hash);
    assert.equal(created.body.test.version, version);
    assert.equal(created.body.test.iteration, 1);
    assert.equal((await owner.post(basePath, { type: "delete-draft", packId, version })).body.error, "field-tests-open");
    assert.deepEqual((await outsider.get(fieldPath)).body.tests, []);
    assert.equal((await outsider.post(fieldPath, { type: "open-room", testId })).status, 403);
    const open = async () => {
      const result = await owner.post(fieldPath, { type: "open-room", testId, mode: "group" });
      assert.equal(result.status, 200, JSON.stringify(result.body));
      return result.body.invitation;
    };
    const first = await open();
    const second = await open();
    assert.notEqual(first.roomCode, second.roomCode);
    assert.notEqual(first.token, second.token);
    assert.equal((await guest.post(basePath, { type: "join-room", roomCode: first.roomCode })).status, 400);
    const preview = await guest.post(fieldPath, { type: "preview-invite", token: first.token });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    assert.equal(preview.body.invitation.title, "Versi rute awal");
    assert.equal(preview.body.invitation.stopPlan, ready.stopPlan);
    assert.equal((await guest.post(fieldPath, { type: "join", token: first.token, name: "Peserta" })).status, 400);
    assert.equal((await guest.post(fieldPath, { type: "join", token: first.token, name: "Peserta", consent: true })).status, 200);
    const roomPath = `${basePath}/rooms/${first.roomCode}`;
    const room = await guest.get(roomPath);
    assert.equal(room.status, 200);
    assert.equal(room.body.fieldPlaytest, true);
    assert.equal(room.body.fieldSafety.stopPlan, ready.stopPlan);
    assert.equal(room.body.qa, undefined);
    assert.equal((await outsider.get(roomPath)).status, 404);
    assert.notEqual((await owner.post(basePath, { type: "qa-advance", roomCode: first.roomCode, step: "minute", actionId: "qa-clock" })).status, 200);
    assert.notEqual((await owner.post(basePath, {
      type: "room-action", roomCode: first.roomCode,
      action: { type: "check-in-start", actionId: "qa-location", fix: { qaLocationId: snapshot.startPoint.id } },
    })).status, 200);
    const organizer = (await owner.get(fieldPath)).body.tests[0];
    assert.equal(organizer.rooms.length, 2);
    const firstRollup = organizer.rooms.find(item => item.roomCode === first.roomCode);
    assert.equal(firstRollup.players, 2);
    assert.equal(firstRollup.canOpen, true);
    assert.ok(!JSON.stringify(organizer).includes("latitude"));
    assert.ok(!JSON.stringify(organizer).includes(first.token));

    const secondRollup = organizer.rooms.find(room => room.roomCode === second.roomCode);
    for (let seat = 1; seat < secondRollup.capacity; seat++) {
      const result = await client().post(fieldPath, { type: "join", token: second.token, consent: true, name: `Peserta ${seat}` });
      assert.equal(result.status, 200, JSON.stringify(result.body));
    }
    const full = await client().post(fieldPath, { type: "join", token: second.token, consent: true, name: "Peserta tambahan" });
    assert.equal(full.status, 400);
    assert.equal((await owner.get(fieldPath)).body.tests[0].rooms.find(room => room.roomCode === first.roomCode).players, 2);

    assert.equal((await owner.post(fieldPath, { type: "revoke-invite", testId, roomCode: second.roomCode })).status, 200);
    assert.equal((await guest.post(fieldPath, { type: "preview-invite", token: second.token })).status, 404);
    const renewal = await owner.post(fieldPath, { type: "renew-invite", testId, roomCode: second.roomCode });
    assert.equal(renewal.status, 200);
    assert.notEqual(renewal.body.invitation.token, second.token);
    now = renewal.body.invitation.expiresAt;
    assert.equal((await guest.post(fieldPath, { type: "preview-invite", token: renewal.body.invitation.token })).status, 404);

    const edited = structuredClone(pack);
    edited.meta.title = "Versi rute berikutnya";
    assert.equal((await owner.post(basePath, { type: "save-draft", pack: edited, snapshot })).status, 200);
    const later = await owner.post(fieldPath, createTest);
    assert.equal(later.status, 200);
    assert.equal(later.body.test.iteration, 2);
    assert.equal(later.body.test.title, edited.meta.title);
    await new Promise(resolve => server.close(resolve));
    server = create();
    await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
    assert.equal((await guest.get(roomPath)).body.room.packMeta.title, "Versi rute awal");
    const leave = await guest.post(basePath, {
      type: "room-action", roomCode: first.roomCode, action: { type: "leave", actionId: "field-safe-leave" },
    });
    assert.equal(leave.status, 200, JSON.stringify(leave.body));
    assert.equal((await owner.post(fieldPath, { type: "stop", testId })).status, 200);
    const stoppedRoom = await owner.get(roomPath);
    assert.equal(stoppedRoom.status, 200);
    assert.ok(stoppedRoom.body.room.outcome);
    assert.equal((await guest.post(fieldPath, { type: "preview-invite", token: first.token })).status, 404);
    assert.equal((await guest.get(`${basePath}/catalog`)).body.editions.some(edition => edition.packId === packId), false);
    assert.equal((await guest.get(`${basePath}/shared`)).body.recaps.length, 0);
    assert.deepEqual((await owner.get(`${basePath}?role=writer`)).body.earnings, []);
  });
}

test("a field join rolls back on failed persistence and leaving ends access to live positions", async () => {
  const { rulebookStore } = await import("../dist/rulebook-store.js");
  const now = Date.UTC(2026, 10, 29);
  const dir = await mkdtemp(join(tmpdir(), "kelana-field-rollback-"));
  const database = join(dir, "rollbacks.sqlite");
  const store = rulebookStore(database, { now: () => now });
  const databaseProbe = new DatabaseSync(database);
  const host = "user:field-host";
  const participants = [host, "field-guest", "field-teammate"];
  try {
    store.communities.change({
      userId: "field-host", email: "host@kelana.test", displayName: "Koordinator",
    }, { type: "create", slug: "komunitas-uji", name: "Komunitas Uji", isPublic: false }, now);
    const draft = store.cloneOfficialTemplate("official-jakarta-compact-claim", host, {
      packId: "uji-claim-private", title: "Zona Uji", byline: "Komunitas Uji", priceIdr: 0,
      communitySlug: "komunitas-uji",
    }, now);
    assert.equal(draft.ok, true);
    const { packId, version, snapshot } = draft.record;
    const created = store.createFieldTest(host, { packId, version, label: "Tiga pemain", readiness: ready }, now);
    assert.equal(created.ok, true);
    const opened = store.openFieldRoom(host, created.test.id, "Koordinator", now, "group");
    assert.equal(opened.ok, true);
    const { roomCode, token } = opened.invitation;
    databaseProbe.exec(`CREATE TRIGGER fail_join BEFORE UPDATE ON rulebook_live_rooms
      BEGIN SELECT RAISE(ABORT, 'recording fixture failure'); END;`);
    assert.throws(() => store.joinFieldTest(token, participants[1], "Peserta", now), /recording fixture failure/);
    assert.equal(Boolean(store.viewRoom(roomCode, participants[1], now)), false);
    assert.equal(store.listFieldTests(host)[0].rooms[0].players, 1);
    databaseProbe.exec("DROP TRIGGER fail_join");
    for (const participant of participants.slice(1)) {
      assert.equal(store.joinFieldTest(token, participant, participant, now).ok, true);
    }
    for (const participant of participants) {
      const coord = snapshot.startPoint;
      assert.equal(store.actInRoom(roomCode, participant, {
        type: "check-in-start", actionId: "start-check", fix: { latitude: coord.latitude, longitude: coord.longitude, accuracy: 10, timestamp: now },
      }, now).error, undefined);
      assert.equal(store.actInRoom(roomCode, participant, { type: "ready", actionId: "ready", ready: true }, now).error, undefined);
    }
    assert.equal(store.actInRoom(roomCode, host, { type: "start", actionId: "start" }, now).error, undefined);
    let closed = false;
    assert.equal(store.subscribeRoom(roomCode, participants[1], now, () => {}, () => { closed = true; }).ok, true);
    const left = store.actInRoom(roomCode, participants[1], { type: "leave", actionId: "leave" }, now);
    assert.equal(left.error, undefined);
    assert.equal(store.viewRoom(roomCode, host, now).room.phase, "active");
    assert.equal(store.viewRoom(roomCode, participants[1], now), undefined);
    assert.equal(store.subscribeRoom(roomCode, participants[1], now, () => {}).ok, false);
    assert.equal(closed, true);
  } finally {
    databaseProbe.close();
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
