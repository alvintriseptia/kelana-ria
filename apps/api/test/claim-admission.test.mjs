import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createClaimEngineMatch, createRecordedMidtransAdapter, rulebookStore } from "../dist/index.js";
import { createCommunityFieldStore } from "../dist/community-field-store.js";
import { createRoomActivity } from "../dist/rulebook-activity.js";
import { serializeLiveSession } from "../dist/rulebook-session-codec.js";
import { TEST_ADMIN } from "./auth-client.mjs";
import { buildSyntheticLegacyClaimFixture } from "./fixtures/legacy-claim-fixture.mjs";

test("a published legacy Claim pack cannot create a checkout", async () => {
  const now = 1_800_000_000_000;
  const midtrans = createRecordedMidtransAdapter();
  let providerCalls = 0;
  const store = rulebookStore(":memory:", {
    now: () => now,
    midtrans: {
      ...midtrans,
      async createSnapTransaction(input) {
        providerCalls++;
        return midtrans.createSnapTransaction(input);
      },
    },
  });
  try {
    const packId = "legacy-claim-admission-fixture";
    const creator = "admission-test-creator";
    const fixture = buildSyntheticLegacyClaimFixture({
      packId, title: "Legacy checkout fixture", byline: "Kelana QA", priceIdr: 30_000,
    });
    const cloned = store.saveDraft(creator, fixture.pack, fixture.snapshot, now);
    assert.ok(cloned.ok);
    assert.ok(store.submitDraft(creator, packId, 1, now).ok);
    assert.ok(store.reviewVersion(packId, 1, { action: "publish" }, TEST_ADMIN, now).ok);
    for (const mode of ["solo", "group"]) {
      const response = await store.createOrder("admission-test-buyer", packId, 1, now, mode, "legacy-claim-request");
      assert.deepEqual(response, { ok: false, error: "pack-unavailable" });
    }
    assert.equal(providerCalls, 0);
    assert.deepEqual(store.listOrders(), []);
    assert.deepEqual(store.listEarnings(), []);
  } finally {
    store.close();
  }
});

const now = 1_800_000_000_000;
const author = { ...TEST_ADMIN, role: "admin", createdAt: now };
const principal = `user:${author.userId}`;
const slug = "admission-fixture";
const packId = "legacy-claim-draft";
const official = "official-jakarta-compact-claim";
const readiness = {
  publicAccess: true, openingHours: true, startAndRegroup: true,
  organizerContact: "Fixture organizer", weatherPlan: "Shelter", stopPlan: "Regroup",
};

function cloneClaimDraft(store) {
  assert.equal(store.communities.change(author, { type: "create", slug, name: "Claim fixture", isPublic: false }, now).status, 200);
  const fixture = buildSyntheticLegacyClaimFixture({
    packId, title: "Claim draft fixture", byline: "Kelana QA", priceIdr: 0,
  });
  const result = store.saveDraft(principal, fixture.pack, fixture.snapshot, now, { communitySlug: slug });
  assert.ok(result.ok);
  return result.record;
}

test("legacy Claim admission rejects public rooms, Studio playtests and new field tests", () => {
  const store = rulebookStore(":memory:", { now: () => now });
  try {
    for (const mode of ["solo", "group"]) {
      assert.deepEqual(store.createFreeRoomFromRulebook(official, 1, principal, "Host", now, false, mode),
        { ok: false, error: "pack-unavailable" });
    }
    cloneClaimDraft(store);
    const unavailable = { ok: false, status: 400, error: "pack-unavailable" };
    assert.deepEqual(store.startPlaytest("creator", principal, packId, 1, "Host", now), unavailable);
    assert.deepEqual(store.startPlaytest("creator", "unrelated", packId, 1, "Host", now),
      { ok: false, status: 403, error: "forbidden" });
    assert.deepEqual(store.createFieldTest(principal, { packId, version: 1, label: "Fixture", readiness }, now), unavailable);
    assert.ok(store.submitDraft(principal, packId, 1, now).ok);
    assert.deepEqual(store.startPlaytest("admin", principal, packId, 1, "Host", now, "group"), unavailable);
    assert.deepEqual(store.listActiveRooms(principal, now), []);
    assert.deepEqual(store.listFieldTests(principal), []);
  } finally {
    store.close();
  }
});

test("archived Claim orders replay without reviving their room or allowing new fulfillment", async t => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-claim-admission-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = join(dir, "history.sqlite");
  const initial = rulebookStore(dbPath, { now: () => now });
  const draft = cloneClaimDraft(initial);
  const paidPackId = "legacy-claim-paid";
  const paidFixture = buildSyntheticLegacyClaimFixture({
    packId: paidPackId, title: "Paid Claim fixture", byline: "Kelana QA", priceIdr: 30_000,
  });
  const published = initial.saveDraft(principal, paidFixture.pack, paidFixture.snapshot, now);
  assert.ok(published.ok);
  assert.ok(initial.submitDraft(principal, paidPackId, 1, now).ok);
  assert.ok(initial.reviewVersion(paidPackId, 1, { action: "publish" }, TEST_ADMIN, now).ok);
  initial.close();

  const buyer = "admission-history-buyer";
  const buyerHash = createHash("sha256").update(buyer).digest("hex");
  const orderId = "fixture-settled-claim-order";
  const expiredId = "fixture-expired-claim-order";
  const pendingId = "fixture-pending-claim-order";
  const roomCode = "RC-ABC123";
  const entitlementId = "fixture-entitlement";
  const pass = {
    packId: paidPackId, roomCode, orderId, entitlementId, version: 1, passId: "fixture-pass", format: "claim-the-city",
    paid: true, mode: "group", maxPlayers: 4, createdAt: now,
  };
  const earning = {
    earningsEntryId: "fixture-earnings", orderId, packId: paidPackId, version: 1, title: published.record.pack.meta.title,
    byline: "Kelana QA", currency: "IDR", grossAmountIdr: 30_000, platformFeeIdr: 4_500,
    creatorShareIdr: 25_500, settledAt: now, paymentMode: "recorded-sandbox", sandbox: true,
  };
  const order = {
    ...earning, status: "settled", players: 2, mode: "group", createdAt: now - 100,
    expiresAt: now + 100, checkoutReturnedAt: now, passId: pass.passId, roomCode,
  };
  const expired = {
    ...order, orderId: expiredId, status: "expired", expiresAt: now, settledAt: null,
    checkoutReturnedAt: null, passId: null, roomCode: null, earningsEntryId: null,
  };
  const pending = { ...expired, orderId: pendingId, status: "pending", expiresAt: now + 100 };
  const db = new DatabaseSync(dbPath);
  const fieldStore = createCommunityFieldStore(db);
  const field = fieldStore.createTest({ communitySlug: slug, packId, creatorUserId: author.userId, createdAt: now }, {
    version: 1, format: "claim-the-city", title: draft.pack.meta.title, label: "Archived test",
    modes: ["group"], snapshotHash: draft.snapshot.hash, readiness, metricsVersion: 1, surveyDefinition: 1,
  }, { pack: draft.pack, snapshot: draft.snapshot });
  const fieldRoomCode = "RC-DEF456";
  fieldStore.addRoom(field.id, fieldRoomCode, 4);
  const { token } = fieldStore.issueInvite(fieldRoomCode, now);
  const insertOrder = db.prepare("INSERT INTO rulebook_orders VALUES (?, ?, ?, ?, ?)");
  insertOrder.run(orderId, buyerHash, paidPackId, 1, JSON.stringify(order));
  insertOrder.run(expiredId, buyerHash, paidPackId, 1, JSON.stringify(expired));
  insertOrder.run(pendingId, buyerHash, paidPackId, 1, JSON.stringify(pending));
  db.prepare("INSERT INTO rulebook_pending_orders VALUES (?, ?, ?, ?)")
    .run(pendingId, buyerHash, pending.expiresAt, JSON.stringify(pending));
  db.prepare("INSERT INTO rulebook_passes VALUES (?, ?, ?, ?)").run(pass.passId, orderId, roomCode, JSON.stringify(pass));
  db.prepare("INSERT INTO rulebook_entitlements VALUES (?, ?, ?, ?, ?)").run(entitlementId, paidPackId, orderId, buyerHash, now);
  db.prepare("INSERT INTO rulebook_earnings VALUES (?, ?, ?, ?, ?)").run(earning.earningsEntryId, orderId, paidPackId, 1, JSON.stringify(earning));
  const insertRoom = db.prepare("INSERT INTO rulebook_live_rooms VALUES (?, ?, ?, ?, ?, ?)");
  for (const roomPass of [pass, {
    ...pass, packId, roomCode: fieldRoomCode, passId: "fixture-field-pass", orderId: null,
    paid: false, draftPlaytest: true, fieldTestId: field.id, fieldMetricsVersion: 1,
  }]) {
    const { pack, snapshot } = roomPass.fieldTestId ? draft : published.record;
    const match = createClaimEngineMatch({
      code: roomPass.roomCode, mode: "group", pack, snapshot,
      hostSeatId: "seat-1", hostName: "Host", hostCredentialHash: buyerHash,
    });
    const record = serializeLiveSession({
      format: "claim-the-city", pass: roomPass, match,
      photos: new Map(), seatPositions: new Map(), activity: createRoomActivity(), stateRev: 1,
    });
    insertRoom.run(roomPass.roomCode, "claim-the-city", 1, now, 1, JSON.stringify(record));
  }
  const paymentTableCounts = () => Object.fromEntries([
    "rulebook_live_rooms", "rulebook_passes", "rulebook_orders", "rulebook_earnings",
    "rulebook_entitlements", "rulebook_pending_orders", "community_field_rooms",
  ].map(table => [table, db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total]));
  const before = paymentTableCounts();
  db.close();

  const midtrans = createRecordedMidtransAdapter();
  let providerLookups = 0;
  const store = rulebookStore(dbPath, { now: () => now, midtrans: {
    ...midtrans,
    async fetchTransactionStatus(orderId) {
      providerLookups++;
      return midtrans.fetchTransactionStatus(orderId);
    },
  } });
  try {
    const notification = midtrans.signNotification({ orderId, transactionStatus: "settlement", grossAmount: "30000.00" });
    const replies = await Promise.all([
      store.settleVerifiedOrder(orderId, undefined, "Host", notification, now),
      store.settleVerifiedOrder(orderId, buyer, "Host", undefined, now),
    ]);
    for (const reply of replies) assert.deepEqual(reply, { ok: true, duplicate: true, order, pass });
    const invalid = await store.settleVerifiedOrder(orderId, undefined, "Host", { ...notification, signature_key: "wrong" }, now);
    assert.deepEqual(invalid, { ok: false, error: "invalid-signature" });
    assert.deepEqual(await store.settleVerifiedOrder(orderId, "unrelated", "Host", undefined, now),
      { ok: false, error: "order-not-found" });
    const unavailable = { ok: false, error: "pack-unavailable" };
    midtrans.setOrderState(pendingId, {
      transactionStatus: "settlement", grossAmountIdr: pending.grossAmountIdr, currency: "IDR", statusCode: "200",
    });
    const pendingNotification = midtrans.signNotification({
      orderId: pendingId, transactionStatus: "settlement", grossAmount: "30000.00",
    });
    assert.deepEqual(await store.settleVerifiedOrder(pendingId, undefined, "Host", pendingNotification, now), unavailable);
    assert.deepEqual(await store.settleVerifiedOrder(pendingId, buyer, "Host", undefined, now), unavailable);
    assert.deepEqual(await store.settleVerifiedOrder(expiredId, buyer, "Host", undefined, now), unavailable);
    assert.equal(providerLookups, 0);
    const orders = store.listOrders();
    assert.deepEqual(orders.find(item => item.orderId === pendingId), pending);
    assert.deepEqual(orders.find(item => item.orderId === expiredId), expired);
    assert.deepEqual(store.listEntitlements(buyer, now), [{ packId: paidPackId, orderId, purchasedAt: now, activeRoomCode: null }]);
    assert.deepEqual(store.listEarnings(), [earning]);
    assert.deepEqual(store.getPassByRoomCode(roomCode), pass);
    assert.deepEqual(store.createOwnedRoomFromRulebook(paidPackId, 1, buyer, "Host", now, "group"),
      { ok: false, error: "pack-unavailable" });
    assert.equal(store.viewRoom(roomCode, buyer, now), undefined);
    assert.equal(store.viewRoomInvite(roomCode, buyer).status, "closed");
    assert.deepEqual(store.joinRoom(roomCode, buyer, "Host", now), { ok: false, error: "room-not-found" });
    assert.deepEqual(store.openFieldRoom(principal, field.id, "Host", now, "group"),
      { ok: false, status: 400, error: "pack-unavailable" });
    assert.equal(store.previewFieldInvite(token, now), undefined);
    assert.deepEqual(store.joinFieldTest(token, buyer, "Host", now), { ok: false, error: "field-invite-unavailable" });
  } finally {
    store.close();
  }

  const afterDb = new DatabaseSync(dbPath, { readOnly: true });
  try {
    for (const [table, total] of Object.entries(before)) {
      assert.equal(afterDb.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get().total, total);
    }
  } finally {
    afterDb.close();
  }
});
