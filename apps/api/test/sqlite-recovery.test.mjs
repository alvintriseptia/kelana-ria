import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import * as api from "../dist/index.js";
import { createBackup, restoreBackup } from "../scripts/sqlite-recovery.mjs";
import { TEST_ADMIN } from "./auth-client.mjs";

const now = 1_800_000_000_000;
const revision = "8".repeat(40);

test("SQLite recovery restores a consistent live snapshot, omits evidence, and replays payment safely", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "kelana-sqlite-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const database = join(directory, "live.sqlite");
  const destination = join(directory, "operator-mount");
  await mkdir(destination);
  const target = join(directory, "restored.sqlite");
  const key = randomBytes(32);
  api.authStore(database).close();
  let clock = now;
  const store = api.rulebookStore(database, { midtrans: api.createRecordedMidtransAdapter(), now: () => clock });
  t.after(() => store.close());
  const packId = "recovery-paid-seek";
  const creator = "backup-creator";
  const buyer = "backup-buyer";
  assert.ok(store.cloneOfficialTemplate("official-jakarta-compact-seek", creator, {
    packId, title: "Recovery rehearsal", byline: "Fixture", priceIdr: 30_000,
  }, clock).ok);
  assert.ok(store.submitDraft(creator, packId, 1, clock).ok);
  assert.ok(store.reviewVersion(packId, 1, { action: "publish" }, TEST_ADMIN, clock).ok);
  const seek = store.listPublicListings("hide-and-seek").find(listing => listing.packId === "official-jakarta-compact-seek");
  const host = "recovery-hider";
  const member = "recovery-seeker";
  const created = store.createFreeRoomFromRulebook(seek.packId, seek.version, host, "Hider", clock, false, "group");
  assert.ok(created.ok);
  const code = created.roomCode;
  assert.ok(store.joinRoom(code, member, "Seeker", clock).ok);
  const board = store.viewRoom(code, host, clock).publicBoard;
  const fix = (point) => ({ latitude: point.latitude, longitude: point.longitude, accuracy: 10, timestamp: clock });
  let actionId = 0;
  const act = (who, action) => store.actInRoom(code, who, { ...action, actionId: "backup-" + ++actionId }, clock);
  for (const player of [host, member]) {
    assert.equal(act(player, { type: "check-in-start", fix: fix(board.startPoint) }).error, undefined);
    assert.equal(act(player, { type: "ready", ready: true }).error, undefined);
  }
  const started = act(host, { type: "start" });
  const anchor = board.stations[0];
  assert.equal(act(host, { type: "lock-anchor", stationId: anchor.id, fix: fix(anchor) }).error, undefined);
  clock = started.room.releaseAt + 1;
  const seekView = store.viewRoom(code, host, clock);
  assert.equal(seekView.room.phase, "seeking");
  const deadline = seekView.room.phaseEndsAt;
  const pending = await store.createOrder(buyer, packId, 1, clock, "group", "recovery-order-0001");
  assert.ok(pending.ok);

  const writer = new DatabaseSync(database);
  const photo = Buffer.from("synthetic-private-photo-source");
  const guide = "synthetic deleted guide must never restore";
  try {
    writer.prepare("INSERT INTO rulebook_room_photos VALUES (?, ?, ?, ?)").run(code, "photo-test", photo, clock);
    writer.prepare("INSERT INTO studio_guide_docs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run("guide-test", "owner-test", packId, 1, "hash-test", "Guide", 1, guide.length, "[]", clock);
    writer.prepare("INSERT INTO studio_guide_chunks (doc_id, title, body) VALUES (?, ?, ?)")
      .run("guide-test", "Section", guide);
    writer.exec("BEGIN IMMEDIATE");
    writer.prepare("UPDATE rulebook_live_rooms SET payload = ? WHERE room_code = ?").run("UNCOMMITTED", code);

    const backupStart = performance.now();
    const createdBackup = await createBackup({ database, destination, key, revision, now: clock });
    const backupMs = Math.round(performance.now() - backupStart);
    const archive = join(destination, createdBackup.archiveName);
    writer.exec("ROLLBACK");
    assert.equal(writer.prepare("SELECT count(*) AS count FROM rulebook_room_photos").get().count, 1);
    writer.exec("DELETE FROM studio_guide_docs");
    const restoreOptions = { archive, target, key, revision, confirm: target, now: clock + 10 };
    await assert.rejects(restoreBackup({ ...restoreOptions, confirm: database }), /Confirm the exact/);
    await assert.rejects(restoreBackup({ ...restoreOptions, target: database, confirm: database }), /new database path/);
    await assert.rejects(restoreBackup({ ...restoreOptions, revision: "9".repeat(40) }), /incompatible/);
    await assert.rejects(restoreBackup({ ...restoreOptions, maxAgeHours: 1, now: clock + 3_600_000 }), /restore age/);
    await assert.rejects(restoreBackup({ ...restoreOptions, key: randomBytes(32) }), /authentication/);

    const restoreStart = performance.now();
    await restoreBackup(restoreOptions);
    const restoreMs = Math.round(performance.now() - restoreStart);
    t.diagnostic(`Synthetic snapshot ${backupMs} ms, validated restore ${restoreMs} ms`);
    const raw = await readFile(target);
    assert.equal(raw.includes(photo), false);
    assert.equal(raw.includes(Buffer.from(guide)), false);

    const restoredDb = new DatabaseSync(target, { readOnly: true });
    try {
      for (const table of ["rulebook_room_photos", "claim_team_photos", "studio_guide_docs", "studio_guide_chunks"]) {
        assert.equal(restoredDb.prepare(`SELECT count(*) AS count FROM ${table}`).get().count, 0);
      }
      assert.notEqual(restoredDb.prepare("SELECT payload FROM rulebook_live_rooms WHERE room_code=?").get(code).payload, "UNCOMMITTED");
    } finally {
      restoredDb.close();
    }
    const ciphertextPath = join(archive, "database.enc");
    const broken = await readFile(ciphertextPath);
    broken[0] ^= 1;
    await writeFile(ciphertextPath, broken);
    const unused = join(directory, "corrupted.sqlite");
    await assert.rejects(restoreBackup({ ...restoreOptions, target: unused, confirm: unused }), /checksum mismatch/);

    const provider = api.createRecordedMidtransAdapter();
    const restored = api.rulebookStore(target, { midtrans: provider, now: () => clock + 10 });
    try {
      assert.equal(restored.viewRoom(code, host, clock + 10).room.phaseEndsAt, deadline);
      assert.equal(restored.viewRoom(code, host, deadline).room.phase, "regroup");
      const orderId = pending.order.orderId;
      provider.setOrderState(orderId, { transactionStatus: "settlement", statusCode: "200", grossAmountIdr: 30_000, currency: "IDR" });
      const notice = provider.signNotification({ orderId, transactionStatus: "settlement", grossAmount: "30000.00" });
      const result = await restored.settleVerifiedOrder(orderId, undefined, "Host", notice, clock + 10);
      assert.ok(result.ok, JSON.stringify(result));
      const duplicate = await restored.settleVerifiedOrder(orderId, undefined, "Host", notice, clock + 11);
      assert.ok(duplicate.ok && duplicate.duplicate);
      assert.equal(restored.listEarnings().length, 1);
      assert.equal(restored.viewRoom(result.pass.roomCode, buyer, clock + 11).pass.orderId, orderId);
    } finally {
      restored.close();
    }
  } finally {
    writer.close();
  }
});
