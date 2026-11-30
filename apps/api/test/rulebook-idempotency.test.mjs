import assert from "node:assert/strict";
import test from "node:test";
import * as api from "../dist/index.js";
import { makeClient, signInWithSandboxOtp, TEST_ADMIN } from "./auth-client.mjs";

const T0 = 1_800_000_000_000;
const compactSeek = api.loadOfficialSeekPacks().find(({ pack }) => pack.meta.packId === "official-jakarta-compact-seek").pack.meta;

async function startServer(nowRef) {
  const server = api.createSoloServer({
    databasePath: ":memory:",
    now: () => nowRef.now,
    midtrans: api.createRecordedMidtransAdapter(),
    allowRulebookSandboxCheckout: true,
    allowHideSeekQa: true,
    allowSandboxAuthOtp: true,
    adminEmails: [TEST_ADMIN.email],
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { server, baseUrl };
}

test("POST /api/rulebooks create-free-room and create-order deduplicate retries by requestId", async () => {
  const clock = { now: T0 };
  const { server, baseUrl } = await startServer(clock);
  try {
    const client = makeClient(baseUrl);
    const freeReq = "req-free-room-retry-0001";
    const r1 = await client.post("/api/rulebooks", {
      type: "create-free-room",
      packId: compactSeek.packId,
      version: compactSeek.version,
      hostName: "Raka",
      requestId: freeReq,
    });
    const r2 = await client.post("/api/rulebooks", {
      type: "create-free-room",
      packId: compactSeek.packId,
      version: compactSeek.version,
      hostName: "Raka",
      requestId: freeReq,
    });
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r1.body.roomCode, r2.body.roomCode, "Retried create-free-room must not create a second room");

    // Sign in before Studio authoring and paid checkout
    await signInWithSandboxOtp(client, "idemp@kelana.test");

    // Publish a paid pack and confirm create-order deduplicates by requestId
    const cloned = await client.post("/api/rulebooks", {
      type: "clone-official",
      templatePackId: compactSeek.packId,
      packId: "paid-retry-seek",
      title: "Paid Retry Hide & Seek",
      byline: "QA",
      priceIdr: 25_000,
    });
    assert.equal(cloned.status, 200);
    const submitted = await client.post("/api/rulebooks", {
      type: "submit-draft",
      packId: "paid-retry-seek",
      version: 1,
    });
    assert.equal(submitted.status, 200);
    const admin = makeClient(baseUrl);
    await signInWithSandboxOtp(admin, TEST_ADMIN.email);
    const published = await admin.post(
      "/api/rulebooks",
      { type: "publish-version", packId: "paid-retry-seek", version: 1 },
    );
    assert.equal(published.status, 200);

    const orderReq = "req-paid-order-retry-0001";
    const o1 = await client.post("/api/rulebooks", {
      type: "create-order",
      packId: "paid-retry-seek",
      version: 1,
      requestId: orderReq,
    });
    const o2 = await client.post("/api/rulebooks", {
      type: "create-order",
      packId: "paid-retry-seek",
      version: 1,
      requestId: orderReq,
    });
    assert.equal(o1.status, 200);
    assert.equal(o2.status, 200);
    assert.equal(o1.body.order.orderId, o2.body.order.orderId, "Retried create-order must not create a second order");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Hide & Seek deck-action and play-card deduplicate retries by actionId without double-applying", async () => {
  const clock = { now: T0 };
  const { server, baseUrl } = await startServer(clock);
  try {
    const hider = makeClient(baseUrl);
    const seeker = makeClient(baseUrl);

    const seekList = await hider.get("/api/rulebooks?format=hide-and-seek");
    const compactSeek = seekList.body.listings.find((item) => item.packId === "official-jakarta-compact-seek");
    assert.ok(compactSeek);

    const created = await hider.post("/api/rulebooks", {
      type: "create-free-room",
      packId: compactSeek.packId,
      version: compactSeek.version,
      hostName: "Hider",
      qa: true,
      requestId: "req-seek-qa-room-0001",
    });
    assert.equal(created.status, 200);
    const code = created.body.roomCode;

    const joined = await seeker.post("/api/rulebooks", { type: "join-room", roomCode: code, name: "Seeker" });
    assert.equal(joined.status, 200);

    const view1 = await hider.get(`/api/rulebooks/rooms/${code}`);
    const startPoint = view1.body.room.turnStartPoint;
    const fix = { latitude: startPoint.latitude, longitude: startPoint.longitude, accuracy: 10, timestamp: clock.now };

    for (const [idx, c] of [hider, seeker].entries()) {
      assert.equal((await c.post("/api/rulebooks", {
        type: "room-action", roomCode: code, action: { type: "check-in-start", actionId: `start-${idx}`, fix },
      })).status, 200);
      assert.equal((await c.post("/api/rulebooks", {
        type: "room-action", roomCode: code, action: { type: "ready", actionId: `ready-${idx}`, ready: true },
      })).status, 200);
    }
    assert.equal((await hider.post("/api/rulebooks", {
      type: "room-action", roomCode: code, action: { type: "start", actionId: "start-match" },
    })).status, 200);

    const headStartView = await hider.get(`/api/rulebooks/rooms/${code}`);
    const anchor = headStartView.body.publicBoard.stations[0];
    assert.equal((await hider.post("/api/rulebooks", {
      type: "room-action",
      roomCode: code,
      action: {
        type: "lock-anchor",
        actionId: "lock-anchor-1",
        stationId: anchor.id,
        fix: { latitude: anchor.latitude, longitude: anchor.longitude, accuracy: 10, timestamp: clock.now },
      },
    })).status, 200);

    // Advance past head start into seeking phase
    assert.equal((await hider.post("/api/rulebooks", {
      type: "seek-qa-advance",
      roomCode: code,
      step: "phase-end",
      expectedDeadline: headStartView.body.room.phaseEndsAt,
      actionId: "qa-end-head-start",
    })).status, 200);

    const seekingSeekerView = await seeker.get(`/api/rulebooks/rooms/${code}`);
    const radarItem = seekingSeekerView.body.room.menu.find((m) => m.family === "radar" && !m.isCustomRadius);
    const seekerFix = { latitude: startPoint.latitude, longitude: startPoint.longitude, accuracy: 10, timestamp: seekingSeekerView.body.room.now };
    assert.equal((await seeker.post("/api/rulebooks", {
      type: "room-action",
      roomCode: code,
      action: { type: "ask", actionId: "ask-radar-1", family: "radar", itemId: radarItem.itemId, fix: seekerFix },
    })).status, 200);

    const hiderPending = await hider.get(`/api/rulebooks/rooms/${code}`);
    const q = hiderPending.body.room.questions.find((item) => item.status === "pending");
    assert.ok(q && q.privateComputedAnswer);
    assert.equal((await hider.post("/api/rulebooks", {
      type: "room-action",
      roomCode: code,
      action: { type: "answer-question", actionId: "ans-1", questionId: q.id, answerCode: q.privateComputedAnswer.code },
    })).status, 200);

    // Hider now has an activeDraw -> replay choose-draw with same actionId must succeed idempotently
    const drawView = await hider.get(`/api/rulebooks/rooms/${code}`);
    const activeDraw = drawView.body.deck.activeDraw;
    assert.ok(activeDraw && activeDraw.cards.length > 0);
    const keepIds = activeDraw.cards.slice(0, activeDraw.keepCount).map((c) => c.instanceId);

    const d1 = await hider.post("/api/rulebooks", {
      type: "deck-action",
      roomCode: code,
      action: { kind: "choose-draw", actionId: "draw-retry-001", keepInstanceIds: keepIds },
    });
    const d2 = await hider.post("/api/rulebooks", {
      type: "deck-action",
      roomCode: code,
      action: { kind: "choose-draw", actionId: "draw-retry-001", keepInstanceIds: keepIds },
    });
    assert.equal(d1.status, 200);
    assert.equal(d2.status, 200);
    assert.equal(d1.body.ok, true);
    assert.equal(d2.body.ok, true);

    // Verify hand has exact kept cards once (not duplicated)
    const afterDraw = await hider.get(`/api/rulebooks/rooms/${code}`);
    assert.equal(afterDraw.body.deck.hand.length, keepIds.length);

    // GET /api/rulebooks/catalog includes activeRooms for both hider and seeker while seeking
    const hiderCat = await hider.get("/api/rulebooks/catalog");
    assert.equal(hiderCat.status, 200);
    assert.equal(hiderCat.body.activeRooms.length, 1);
    assert.equal(hiderCat.body.activeRooms[0].roomCode, code);
    assert.equal(hiderCat.body.activeRooms[0].format, "hide-and-seek");
    assert.equal(hiderCat.body.activeRooms[0].phase, "seeking");
    assert.equal(hiderCat.body.activeRooms[0].role, "hider");

    const seekerCat = await seeker.get("/api/rulebooks/catalog");
    assert.equal(seekerCat.body.activeRooms.length, 1);
    assert.equal(seekerCat.body.activeRooms[0].roomCode, code);
    assert.equal(seekerCat.body.activeRooms[0].phase, "seeking");
    assert.equal(seekerCat.body.activeRooms[0].role, "seeker");

    // Anonymous visitor gets empty activeRooms
    const anon = makeClient(baseUrl);
    const anonCat = await anon.get("/api/rulebooks/catalog");
    assert.deepEqual(anonCat.body.activeRooms, []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("GET /api/rulebooks/catalog tracks a Hide & Seek room from lobby to play and clears once finished", async () => {
  const clock = { now: T0 };
  const { server, baseUrl } = await startServer(clock);
  try {
    const player = makeClient(baseUrl);
    const created = await player.post("/api/rulebooks/catalog", {
      type: "play",
      edition: compactSeek.packId,
      version: compactSeek.version,
      mode: "group",
      requestId: "req-resume-seek-0001",
    });
    assert.equal(created.status, 200);
    const roomCode = created.body.roomCode;
    assert.ok(roomCode);

    const lobbyCat = await player.get("/api/rulebooks/catalog");
    assert.equal(lobbyCat.body.activeRooms.length, 1);
    assert.equal(lobbyCat.body.activeRooms[0].roomCode, roomCode);
    assert.equal(lobbyCat.body.activeRooms[0].format, "hide-and-seek");
    assert.equal(lobbyCat.body.activeRooms[0].phase, "lobby");
    assert.equal(lobbyCat.body.activeRooms[0].role, "lobby");

    const guest = makeClient(baseUrl);
    assert.equal((await guest.post("/api/rulebooks", {
      type: "join-room", roomCode, name: "Seeker",
    })).status, 200);
    const roomView = await player.get(`/api/rulebooks/rooms/${roomCode}`);
    const { latitude, longitude } = roomView.body.room.turnStartPoint;
    const fix = { latitude, longitude, accuracy: 10, timestamp: clock.now };
    for (const [index, client] of [player, guest].entries()) {
      assert.equal((await client.post("/api/rulebooks", {
        type: "room-action", roomCode,
        action: { type: "check-in-start", actionId: `resume-ci-${index}`, fix },
      })).status, 200);
      assert.equal((await client.post("/api/rulebooks", {
        type: "room-action", roomCode,
        action: { type: "ready", actionId: `resume-ready-${index}`, ready: true },
      })).status, 200);
    }
    assert.equal((await player.post("/api/rulebooks", {
      type: "room-action", roomCode,
      action: { type: "start", actionId: "resume-start" },
    })).status, 200);

    const activeCat = await player.get("/api/rulebooks/catalog");
    assert.equal(activeCat.body.activeRooms.length, 1);
    assert.equal(activeCat.body.activeRooms[0].roomCode, roomCode);
    assert.equal(activeCat.body.activeRooms[0].phase, "head_start");

    // Without an anchor lock, reaching the head-start deadline ends the room.
    const headStart = await player.get(`/api/rulebooks/rooms/${roomCode}`);
    clock.now = headStart.body.room.phaseEndsAt;
    const finishedCat = await player.get("/api/rulebooks/catalog");
    assert.deepEqual(finishedCat.body.activeRooms, []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

