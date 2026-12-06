import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import * as api from "../dist/index.js";
import { createRoomActivity } from "../dist/rulebook-activity.js";
import { serializeLiveSession } from "../dist/rulebook-session-codec.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";
import { buildSyntheticLegacyClaimFixture } from "./fixtures/legacy-claim-fixture.mjs";

const T0 = 1_800_000_000_000;
const route = "/api/rulebooks";
const compactClaim = buildSyntheticLegacyClaimFixture({ packId: "qa-presence-claim" });
const fixAt = ({ latitude, longitude }, timestamp = T0) => ({ latitude, longitude, accuracy: 12, timestamp });
const hash = credential => createHash("sha256").update(credential).digest("hex");

test("Claim presence cannot expose or mutate a stored prototype room or a Seek room", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-presence-"));
  const databasePath = join(dir, "rulebooks.sqlite");
  const roomCode = "RC-ABC123";
  const hostToken = "h".repeat(43);
  const rivalToken = "r".repeat(43);
  const { pack, snapshot } = compactClaim;
  const fix = fixAt(snapshot.startPoint);
  let server;
  try {
    api.rulebookStore(databasePath).close();
    const match = api.createClaimEngineMatch({
      pack, snapshot, code: roomCode, mode: "group",
      hostSeatId: "seat-1", hostName: "Host", hostCredentialHash: hash(hostToken),
    });
    assert.ok(api.joinClaimEngineMatch(match, { seatId: "seat-2", name: "Rival", credentialHash: hash(rivalToken) }).ok);
    let actionSequence = 0;
    const act = (seatId, action) => {
      const result = api.applyClaimEngineAction(match, seatId, { ...action, actionId: `presence-fixture-${++actionSequence}` }, T0);
      assert.equal(result.error, undefined);
      return result.room;
    };
    for (const seatId of ["seat-1", "seat-2"]) {
      act(seatId, { type: "check-in-start", fix });
      act(seatId, { type: "ready", ready: true });
    }
    assert.equal(act("seat-1", { type: "start" }).phase, "active");
    const pass = {
      passId: "prototype-presence-pass", orderId: null, roomCode, packId: pack.meta.packId, version: pack.meta.version,
      mode: "group", hostCredentialHash: hash(hostToken), paid: false, createdAt: T0, maxPlayers: pack.session.maxPlayers,
    };
    const record = serializeLiveSession({
      format: "claim-the-city", match, pass,
      photos: new Map(), seatPositions: new Map(), activity: createRoomActivity(), stateRev: 7,
    });
    const payload = JSON.stringify(record);
    const seed = new DatabaseSync(databasePath);
    try {
      seed.prepare("INSERT INTO rulebook_passes VALUES (?, ?, ?, ?)").run(pass.passId, null, roomCode, JSON.stringify(pass));
      seed.prepare("INSERT INTO rulebook_live_rooms VALUES (?, ?, ?, ?, ?, ?)")
        .run(roomCode, "claim-the-city", 7, T0, 1, payload);
    } finally {
      seed.close();
    }

    server = api.createSoloServer({ databasePath, now: () => T0, allowSandboxAuthOtp: true });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const client = makeClient(`http://127.0.0.1:${server.address().port}`);
    const members = [hostToken, rivalToken, "x".repeat(43)];
    for (const token of members) {
      const result = await client.post(`${route}/rooms/${roomCode}/presence`, { fix }, { cookie: `kelana_rulebook=${token}` });
      assert.equal(result.status, 404);
      assert.deepEqual(result.body, { error: "room-not-found" });
    }
    const signedOut = await client.post(`${route}/rooms/${roomCode}/presence`, { fix });
    assert.equal(signedOut.status, 404);
    assert.deepEqual(signedOut.body, { error: "room-not-found" });

    const seek = api.loadOfficialSeekPacks().find(({ pack }) => pack.meta.packId === "official-jakarta-compact-seek");
    await signInWithSandboxOtp(client, "presence-host@kelana.test");
    const created = await client.post(route, {
      type: "create-free-room", packId: seek.pack.meta.packId, version: seek.pack.meta.version, hostName: "Hider",
    });
    assert.equal(created.status, 200);
    const seekRoomPath = `${route}/rooms/${created.body.roomCode}`;
    const before = await client.get(seekRoomPath);
    const denied = await client.post(`${seekRoomPath}/presence`, { fix: fixAt(seek.snapshot.startPoint) });
    assert.equal(denied.status, 404);
    assert.deepEqual(denied.body, { error: "room-not-found" });
    const after = await client.get(seekRoomPath);
    assert.equal(after.body.stateRev, before.body.stateRev);
    assert.equal(after.headers.get("etag"), before.headers.get("etag"));
    assert.equal(after.body.room.seatPositions, undefined);

    const inspect = new DatabaseSync(databasePath);
    try {
      const saved = inspect.prepare("SELECT state_rev, payload FROM rulebook_live_rooms WHERE room_code = ?").get(roomCode);
      assert.equal(saved.state_rev, 7);
      assert.equal(saved.payload, payload);
    } finally {
      inspect.close();
    }
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Claim GPS fix validation rejects invalid coordinates, stale timestamps, and inaccurate readings", () => {
  const { pack, snapshot } = compactClaim;
  const fix = fixAt(snapshot.startPoint);
  const verify = reading => api.verifyGpsFreshAndAccurate(reading, T0, pack.geography);
  assert.deepEqual(verify(fix), { ok: true });
  assert.deepEqual(verify({ ...fix, latitude: 999 }), { ok: false, error: "invalid-fix" });
  assert.deepEqual(verify({ ...fix, timestamp: T0 - pack.geography.maxGpsFixAgeMs - 1 }), { ok: false, error: "stale-fix" });
  assert.deepEqual(verify({ ...fix, accuracy: pack.geography.maxGpsAccuracyMeters + 1 }), { ok: false, error: "inaccurate-fix" });
});

test("Claim rulebook validator accepts valid opponentTracking config and rejects invalid modes or intervals", () => {
  const { pack, snapshot } = buildSyntheticLegacyClaimFixture({ packId: "qa-tracking-claim" });

  const validPack = structuredClone(pack);
  validPack.session.opponentTracking = { mode: "periodic_gps", intervalMs: 12_000 };
  const okRes = api.validateClaimRulebook(validPack, snapshot);
  assert.equal(okRes.ok, true);

  const badModePack = structuredClone(pack);
  badModePack.session.opponentTracking = { mode: "always_stalk" };
  const badModeRes = api.validateClaimRulebook(badModePack, snapshot);
  assert.equal(badModeRes.ok, false);
  assert.ok(badModeRes.errors.some((e) => e.code === "invalid-opponent-tracking"));

  const badIntervalPack = structuredClone(pack);
  badIntervalPack.session.opponentTracking = { mode: "periodic_gps", intervalMs: 500 };
  const badIntervalRes = api.validateClaimRulebook(badIntervalPack, snapshot);
  assert.equal(badIntervalRes.ok, false);
  assert.ok(badIntervalRes.errors.some((e) => e.code === "invalid-opponent-tracking"));
});
