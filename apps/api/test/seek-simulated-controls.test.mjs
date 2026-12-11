import assert from "node:assert/strict";
import { test } from "node:test";
import { createSoloServer } from "../dist/index.js";
import { makeClient } from "./auth-client.mjs";

const T0 = 1_800_000_000_000;
const PACK_ID = "official-jakarta-compact-seek";

async function startSeekServer(clockRef, allowSimulatedLocation) {
  const otpByEmail = new Map();
  const server = createSoloServer({
    databasePath: ":memory:",
    now: () => clockRef.now,
    allowSimulatedLocation,
    allowSandboxAuthOtp: false,
    emailAdapter: {
      mode: "http-transactional",
      async sendOtp({ toEmail, code }) {
        otpByEmail.set(toEmail.toLowerCase(), code);
        return { ok: true };
      },
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  async function signIn(client, email, displayName) {
    const req = await client.post("/api/auth/request-otp", { email });
    assert.equal(req.status, 200, JSON.stringify(req.body));
    const code = otpByEmail.get(email.toLowerCase());
    assert.match(code ?? "", /^\d{6}$/);
    const ver = await client.post("/api/auth/verify-otp", { challengeId: req.body.challengeId, code, displayName });
    assert.equal(ver.status, 200, JSON.stringify(ver.body));
  }
  return { server, baseUrl, signIn };
}

async function openTwoPlayerRoom(baseUrl, signIn) {
  const listing = await makeClient(baseUrl).get("/api/rulebooks?format=hide-and-seek");
  assert.equal(listing.status, 200);
  assert.equal("allowHideSeekQa" in listing.body, false);
  const compact = listing.body.listings.find((item) => item.packId === PACK_ID);
  assert.ok(compact, "compact official Hide & Seek edition must exist");

  const host = makeClient(baseUrl);
  const guest = makeClient(baseUrl);
  await signIn(host, "host-sim@kelana.test", "Host Sim");

  const rejectedQa = await host.post("/api/rulebooks", {
    type: "create-free-room",
    packId: compact.packId,
    version: compact.version,
    qa: true,
  });
  assert.equal(rejectedQa.status, 403);
  assert.equal(rejectedQa.body.error, "qa-studio-only");

  const created = await host.post("/api/rulebooks", {
    type: "create-free-room",
    packId: compact.packId,
    version: compact.version,
    hostName: "Host Sim",
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const roomCode = created.body.roomCode;
  const joined = await guest.post("/api/rulebooks", { type: "join-room", roomCode, name: "Guest Sim" });
  assert.equal(joined.status, 200, JSON.stringify(joined.body));
  return { host, guest, roomCode };
}

test("ALLOW_SIMULATED_LOCATION enables Hide & Seek location selection and host-only clock skip without sandbox overrides", async (t) => {
  const clock = { now: T0 };
  const { server, baseUrl, signIn } = await startSeekServer(clock, true);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { host, guest, roomCode } = await openTwoPlayerRoom(baseUrl, signIn);

  const initialHost = await host.get(`/api/rulebooks/rooms/${roomCode}`);
  assert.equal(initialHost.status, 200);
  assert.equal(initialHost.body.simulatedControls, true);
  assert.equal(initialHost.body.qa, undefined);
  assert.equal(initialHost.body.draftPlaytest, undefined);
  assert.equal(initialHost.body.playtest, undefined);

  const startId = initialHost.body.publicBoard.startPoint.id;
  const hideStationId = initialHost.body.publicBoard.stations[0].id;

  // Both seats check in using qaLocationId and ready up.
  for (const [label, client] of [["host", host], ["guest", guest]]) {
    const checkIn = await client.post("/api/rulebooks", {
      type: "room-action",
      roomCode,
      action: { type: "check-in-start", actionId: `${label}-ci`, fix: { qaLocationId: startId } },
    });
    assert.equal(checkIn.status, 200, JSON.stringify(checkIn.body));
    const ready = await client.post("/api/rulebooks", {
      type: "room-action",
      roomCode,
      action: { type: "ready", actionId: `${label}-ready`, ready: true },
    });
    assert.equal(ready.status, 200, JSON.stringify(ready.body));
  }

  const started = await host.post("/api/rulebooks", {
    type: "room-action",
    roomCode,
    action: { type: "start", actionId: "start-1" },
  });
  assert.equal(started.status, 200, JSON.stringify(started.body));

  const headStartHost = await host.get(`/api/rulebooks/rooms/${roomCode}`);
  assert.equal(headStartHost.body.room.phase, "head_start");
  const initialDeadline = headStartHost.body.room.phaseEndsAt;
  assert.equal(typeof initialDeadline, "number");

  // Hider locks anchor using qaLocationId.
  const locked = await host.post("/api/rulebooks", {
    type: "room-action",
    roomCode,
    action: { type: "lock-anchor", actionId: "lock-1", stationId: hideStationId, fix: { qaLocationId: hideStationId } },
  });
  assert.equal(locked.status, 200, JSON.stringify(locked.body));

  // Non-host cannot skip the clock.
  const guestSkip = await guest.post("/api/rulebooks", {
    type: "seek-qa-advance",
    roomCode,
    step: "minute",
    actionId: "guest-skip-1",
  });
  assert.equal(guestSkip.status, 403);
  assert.equal(guestSkip.body.error, "qa-host-only");

  const guestCustomSkip = await guest.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode,
    actionId: "guest-skip-2",
    action: { type: "advance", durationMs: 30_000 },
  });
  assert.equal(guestCustomSkip.status, 403);
  assert.equal(guestCustomSkip.body.error, "qa-host-only");

  // Pause, resume, and grant-card remain blocked even for the host.
  for (const [idx, action] of [
    { type: "pause" },
    { type: "resume" },
    { type: "grant-card", instanceId: "any-card" },
  ].entries()) {
    const blocked = await host.post("/api/rulebooks", {
      type: "seek-sandbox-control",
      roomCode,
      actionId: `blocked-${idx}`,
      action,
    });
    assert.equal(blocked.status, 403, JSON.stringify(blocked.body));
    assert.equal(blocked.body.error, "qa-sandbox-only");
  }

  // Host skips +1 minute (idempotent on duplicate actionId).
  const skipMinute = await host.post("/api/rulebooks", {
    type: "seek-qa-advance",
    roomCode,
    step: "minute",
    actionId: "skip-min-1",
  });
  assert.equal(skipMinute.status, 200, JSON.stringify(skipMinute.body));
  const replaySkip = await host.post("/api/rulebooks", {
    type: "seek-qa-advance",
    roomCode,
    step: "minute",
    actionId: "skip-min-1",
  });
  assert.equal(replaySkip.status, 200, JSON.stringify(replaySkip.body));

  // Room stays reachable with allowSandboxAuthOtp=false and still listed in activeRooms.
  const afterMinHost = await host.get(`/api/rulebooks/rooms/${roomCode}`);
  const afterMinGuest = await guest.get(`/api/rulebooks/rooms/${roomCode}`);
  assert.equal(afterMinHost.status, 200);
  assert.equal(afterMinGuest.status, 200);
  assert.equal(afterMinHost.body.room.now, T0 + 60_000);
  assert.equal(afterMinGuest.body.room.now, T0 + 60_000);
  assert.equal(afterMinHost.body.playtest, undefined);
  assert.equal(afterMinHost.body.simulatedControls, true);
  assert.equal(afterMinGuest.body.room.ownAnchorStationId, undefined);
  assert.equal(afterMinGuest.body.room.foundCode, undefined);

  const catalog = await host.get("/api/rulebooks/catalog");
  assert.equal(catalog.status, 200);
  assert.ok(catalog.body.activeRooms.some((entry) => entry.roomCode === roomCode));

  // Host skips custom duration (+45s).
  const skipCustom = await host.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode,
    actionId: "skip-custom-45",
    action: { type: "advance", durationMs: 45_000 },
  });
  assert.equal(skipCustom.status, 200, JSON.stringify(skipCustom.body));
  assert.equal((await host.get(`/api/rulebooks/rooms/${roomCode}`)).body.room.now, T0 + 105_000);

  // Stale expectedDeadline is rejected on phase-end; exact expectedDeadline transitions to seeking.
  const stalePhaseEnd = await host.post("/api/rulebooks", {
    type: "seek-qa-advance",
    roomCode,
    step: "phase-end",
    expectedDeadline: initialDeadline - 1,
    actionId: "skip-phase-stale",
  });
  assert.equal(stalePhaseEnd.status, 400);
  assert.equal(stalePhaseEnd.body.error, "qa-deadline-changed");

  const phaseEnd = await host.post("/api/rulebooks", {
    type: "seek-qa-advance",
    roomCode,
    step: "phase-end",
    expectedDeadline: initialDeadline,
    actionId: "skip-phase-1",
  });
  assert.equal(phaseEnd.status, 200, JSON.stringify(phaseEnd.body));

  const seekingGuest = await guest.get(`/api/rulebooks/rooms/${roomCode}`);
  assert.equal(seekingGuest.body.room.phase, "seeking");
  assert.equal(seekingGuest.body.room.ownAnchorStationId, undefined);
  assert.equal(seekingGuest.body.room.foundCode, undefined);

  // Seeker can preview a question with qaLocationId.
  const radar = seekingGuest.body.room.menu.find((entry) => entry.family === "radar" && entry.availableInCurrentPhase);
  assert.ok(radar, "expected an available radar question");
  const preview = await guest.post("/api/rulebooks/question-preview", {
    roomCode,
    family: "radar",
    itemId: radar.itemId,
    fix: { qaLocationId: startId },
  });
  assert.equal(preview.status, 200, JSON.stringify(preview.body));

  // Verify wall clock keeps ticking from the skipped offset.
  clock.now += 5_000;
  assert.equal((await guest.get(`/api/rulebooks/rooms/${roomCode}`)).body.room.now, initialDeadline + 5_000);

  // Skip to end of match and ensure the saved recap is tagged simulated.
  const seekEnd = await host.post("/api/rulebooks", {
    type: "seek-qa-advance",
    roomCode,
    step: "phase-end",
    expectedDeadline: seekingGuest.body.room.phaseEndsAt,
    actionId: "skip-seek-end",
  });
  assert.equal(seekEnd.status, 200, JSON.stringify(seekEnd.body));
  const afterTurn1 = await host.get(`/api/rulebooks/rooms/${roomCode}`);
  assert.equal(afterTurn1.body.room.phase, "regroup");
  const regroupEnd = await host.post("/api/rulebooks", {
    type: "seek-qa-advance",
    roomCode,
    step: "phase-end",
    expectedDeadline: afterTurn1.body.room.phaseEndsAt,
    actionId: "skip-regroup-end",
  });
  assert.equal(regroupEnd.status, 200, JSON.stringify(regroupEnd.body));

  const recaps = await host.get("/api/rulebooks/recaps");
  assert.equal(recaps.status, 200, JSON.stringify(recaps.body));
  const matchRecap = recaps.body.recaps?.find((entry) => entry.roomCode === roomCode || entry.packId === PACK_ID);
  assert.ok(matchRecap, JSON.stringify(recaps.body));
  assert.equal(matchRecap.simulated, true);
});

test("Hide & Seek rejects simulated location selection and clock skip when allowSimulatedLocation is false", async (t) => {
  const clock = { now: T0 };
  const { server, baseUrl, signIn } = await startSeekServer(clock, false);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { host, roomCode } = await openTwoPlayerRoom(baseUrl, signIn);
  const view = await host.get(`/api/rulebooks/rooms/${roomCode}`);
  assert.equal(view.status, 200);
  assert.equal(view.body.simulatedControls, undefined);

  const badCheckIn = await host.post("/api/rulebooks", {
    type: "room-action",
    roomCode,
    action: { type: "check-in-start", actionId: "no-sim-ci", fix: { qaLocationId: view.body.publicBoard.startPoint.id } },
  });
  assert.equal(badCheckIn.status, 400);
  assert.equal(badCheckIn.body.error, "invalid-qa-location");

  const badSkip = await host.post("/api/rulebooks", {
    type: "seek-qa-advance",
    roomCode,
    step: "minute",
    actionId: "no-sim-skip",
  });
  assert.equal(badSkip.status, 403);
  assert.equal(badSkip.body.error, "qa-playtest-only");

  const badAdvance = await host.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode,
    actionId: "no-sim-adv",
    action: { type: "advance", durationMs: 30_000 },
  });
  assert.equal(badAdvance.status, 403);
  assert.equal(badAdvance.body.error, "qa-playtest-only");
});
