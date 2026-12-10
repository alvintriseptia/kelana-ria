import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as api from "../dist/index.js";
import { claimMatchRecap } from "../dist/rulebook-recaps.js";
import { createTestCommunity, TEST_ADMIN } from "./auth-client.mjs";
import { buildSyntheticLegacyClaimFixture } from "./fixtures/legacy-claim-fixture.mjs";

const T0 = 1_800_100_000_000;
const compactSeek = api.loadOfficialSeekPacks().find(({ pack }) => pack.meta.packId === "official-jakarta-compact-seek").pack.meta;

function makeClient(baseUrl) {
  const cookies = new Map();
  function mergeCookies(res) {
    const rawList = typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : res.headers.get("set-cookie")
        ? [res.headers.get("set-cookie")]
        : [];
    for (const raw of rawList) {
      const [pair] = raw.split(";");
      const eq = pair.indexOf("=");
      if (eq < 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!value || /Max-Age=0/i.test(raw)) cookies.delete(name);
      else cookies.set(name, value);
    }
  }
  function cookieHeader() {
    return [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  return {
    cookieHeader,
    async get(path, extraHeaders = {}) {
      const hdr = cookieHeader();
      const res = await fetch(`${baseUrl}${path}`, {
        headers: { ...(hdr ? { cookie: hdr } : {}), ...extraHeaders },
      });
      mergeCookies(res);
      return { status: res.status, headers: res.headers, body: await res.json() };
    },
    async post(path, body, extraHeaders = {}) {
      const hdr = cookieHeader();
      const res = await fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(hdr ? { cookie: hdr } : {}),
          ...extraHeaders,
        },
        body: JSON.stringify(body),
      });
      mergeCookies(res);
      return { status: res.status, headers: res.headers, body: await res.json() };
    },
  };
}

async function signIn(client, email, displayName) {
  const req = await client.post("/api/auth/request-otp", { email });
  assert.equal(req.status, 200, JSON.stringify(req.body));
  const ver = await client.post("/api/auth/verify-otp", {
    challengeId: req.body.challengeId,
    code: req.body.sandboxCode,
    displayName,
  });
  assert.equal(ver.status, 200, JSON.stringify(ver.body));
  return ver.body;
}

async function openSseReader(baseUrl, path, cookieHeader) {
  const controller = new AbortController();
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { cookie: cookieHeader },
    signal: controller.signal,
  });
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  async function nextEvent(timeoutMs = 3000) {
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      while (true) {
        const sep = buffer.indexOf("\n\n");
        if (sep >= 0) {
          const chunk = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          if (chunk.startsWith(":")) continue;
          let event = "message";
          let data = "";
          for (const line of chunk.split("\n")) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            else if (line.startsWith("data:")) data += line.slice(5).trim();
          }
          return { event, data: data ? JSON.parse(data) : null };
        }
        const { value, done } = await reader.read();
        if (done) return null;
        buffer += decoder.decode(value, { stream: true });
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    nextEvent,
    close() {
      controller.abort();
    },
  };
}

test("monotonic seat IDs avoid seat-taken collision on lobby leave and rejoin, and join-room normalizes Hide & Seek codes", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-lobby-seats-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const clock = { now: T0 };
  const server = api.createSoloServer({
    databasePath: join(dir, "db.sqlite"),
    now: () => clock.now,
    allowSandboxAuthOtp: true,
    allowRulebookSandboxCheckout: true,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const seekHost = makeClient(baseUrl);
  const s2 = makeClient(baseUrl);
  const s3 = makeClient(baseUrl);
  const s4 = makeClient(baseUrl);
  await signIn(seekHost, "seek-host@kelana.test", "Host");
  const createdSeek = await seekHost.post("/api/rulebooks/catalog", {
    type: "play",
    edition: compactSeek.packId,
    version: compactSeek.version,
    mode: "group",
    requestId: "req-seek-monotonic-0001",
  });
  assert.equal(createdSeek.status, 200, JSON.stringify(createdSeek.body));
  const seekCode = createdSeek.body.roomCode;
  assert.match(seekCode, /^RB-/);
  assert.equal(createdSeek.body.room.seats[0].name, "Host");

  const messySeekCode = ` ${seekCode.toLowerCase().replace("-", " - ")} `;
  const sj2 = await s2.post("/api/rulebooks", { type: "join-room", roomCode: messySeekCode, name: "Eko" });
  assert.equal(sj2.status, 200, JSON.stringify(sj2.body));
  assert.equal(sj2.body.format, "hide-and-seek");
  assert.equal(sj2.body.roomCode, seekCode);
  assert.equal(sj2.body.seatId, "seat-2");

  const sj3 = await s3.post("/api/rulebooks", { type: "join-room", roomCode: seekCode, name: "Fani" });
  assert.equal(sj3.status, 200);
  assert.equal(sj3.body.seatId, "seat-3");

  const sLeave2 = await s2.post("/api/rulebooks", {
    type: "room-action",
    roomCode: seekCode,
    action: { type: "leave", actionId: "seek-leave-2" },
  });
  assert.equal(sLeave2.status, 200);
  assert.deepEqual(sLeave2.body.room.seats.map((s) => s.seatId), ["seat-1", "seat-3"]);

  const sj4 = await s4.post("/api/rulebooks", { type: "join-room", roomCode: seekCode, name: "Gita" });
  assert.equal(sj4.status, 200, JSON.stringify(sj4.body));
  assert.equal(sj4.body.seatId, "seat-4");
  assert.deepEqual(sj4.body.room.seats.map((s) => s.seatId), ["seat-1", "seat-3", "seat-4"]);
});

test("hostName defaults to signed-in displayName and lobby rename-seat validates names in Hide & Seek", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-rename-seat-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const clock = { now: T0 };
  const server = api.createSoloServer({
    databasePath: join(dir, "db.sqlite"),
    now: () => clock.now,
    allowSandboxAuthOtp: true,
    allowRulebookSandboxCheckout: true,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const host = makeClient(baseUrl);
  await signIn(host, "alvin@kelana.test", "Alvin Senayan");

  // Catalog play defaults hostName to signed-in displayName
  const defaultRoom = await host.post("/api/rulebooks/catalog", {
    type: "play",
    edition: compactSeek.packId,
    version: compactSeek.version,
    mode: "group",
    requestId: "req-host-displayname-01",
  });
  assert.equal(defaultRoom.status, 200);
  assert.equal(defaultRoom.body.room.seats[0].name, "Alvin Senayan");
  const defaultRoomCode = defaultRoom.body.roomCode;

  // rename-seat rejects empty, whitespace, and >32 chars
  const emptyRename = await host.post("/api/rulebooks", {
    type: "room-action",
    roomCode: defaultRoomCode,
    action: { type: "rename-seat", name: "   ", actionId: "ren-empty" },
  });
  assert.equal(emptyRename.body.error, "invalid-seat-name");

  const longRename = await host.post("/api/rulebooks", {
    type: "room-action",
    roomCode: defaultRoomCode,
    action: { type: "rename-seat", name: "A".repeat(33), actionId: "ren-long" },
  });
  assert.equal(longRename.body.error, "invalid-seat-name");

  const okRename = await host.post("/api/rulebooks", {
    type: "room-action",
    roomCode: defaultRoomCode,
    action: { type: "rename-seat", name: "  Kapten   Blok M  ", actionId: "ren-ok" },
  });
  assert.equal(okRename.body.error, undefined);
  assert.equal(okRename.body.room.seats[0].name, "Kapten Blok M");

  // Explicit hostName overrides signed-in displayName in Seek
  const seekRes = await host.post("/api/rulebooks/catalog", {
    type: "play",
    edition: compactSeek.packId,
    version: compactSeek.version,
    mode: "group",
    hostName: "Custom Seek Host",
    requestId: "req-host-custom-seek-01",
  });
  assert.equal(seekRes.status, 200);
  assert.equal(seekRes.body.room.seats[0].name, "Custom Seek Host");
  const seekCode = seekRes.body.roomCode;

  const seekBadRename = await host.post("/api/rulebooks", {
    type: "room-action",
    roomCode: seekCode,
    action: { type: "rename-seat", name: "", actionId: "seek-ren-bad" },
  });
  assert.equal(seekBadRename.body.error, "invalid-seat-name");

  const seekOkRename = await host.post("/api/rulebooks", {
    type: "room-action",
    roomCode: seekCode,
    action: { type: "rename-seat", name: "Pemburu MRT", actionId: "seek-ren-ok" },
  });
  assert.equal(seekOkRename.body.error, undefined);
  assert.equal(seekOkRename.body.room.seats[0].name, "Pemburu MRT");
});

test("Host canceling paid-pack lobby via leave notifies guests over SSE and frees 1-active-room slot immediately", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-paid-cancel-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const clock = { now: T0 };
  const server = api.createSoloServer({
    databasePath: join(dir, "db.sqlite"),
    now: () => clock.now,
    allowSandboxAuthOtp: true,
    allowRulebookSandboxCheckout: true,
    adminEmails: [TEST_ADMIN.email],
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const creator = makeClient(baseUrl);
  await signIn(creator, "creator-141@kelana.test", "Kreator 141");
  const cloned = await creator.post("/api/rulebooks", {
    communitySlug: await createTestCommunity(creator),
    type: "clone-official",
    templatePackId: compactSeek.packId,
    packId: "pack-paid-cancel-141",
    title: "Paid Cancel Test",
    byline: "Kreator 141",
    priceIdr: 25_000,
  });
  assert.equal(cloned.status, 200, JSON.stringify(cloned.body));
  assert.equal((await creator.post("/api/rulebooks", { type: "submit-draft", packId: "pack-paid-cancel-141", version: 1 })).status, 200);
  const admin = makeClient(baseUrl);
  await signIn(admin, TEST_ADMIN.email);
  assert.equal(
    (await admin.post(
      "/api/rulebooks",
      { type: "publish-version", packId: "pack-paid-cancel-141", version: 1 },
    )).status,
    200,
  );

  // Buyer buys paid pack in group mode -> settlement defaults hostName to signed-in displayName
  const buyer = makeClient(baseUrl);
  await signIn(buyer, "buyer-141@kelana.test", "Pembeli Grup");
  const reqId = "req-paid-cancel-order-01";
  assert.equal((await buyer.post("/api/rulebooks/catalog", {
    type: "buy",
    edition: "pack-paid-cancel-141",
    version: 1,
    mode: "group",
    requestId: reqId,
  })).status, 200);
  const settled = await buyer.post("/api/rulebooks/catalog", {
    type: "simulate-payment",
    edition: "pack-paid-cancel-141",
    version: 1,
    mode: "group",
    requestId: reqId,
  });
  assert.equal(settled.status, 200, JSON.stringify(settled.body));
  const room1 = settled.body.pass.roomCode;
  const room1View = await buyer.get(`/api/rulebooks/rooms/${room1}`);
  assert.equal(room1View.body.room.seats[0].name, "Pembeli Grup");

  // Guest joins room1 and opens SSE stream
  const guest = makeClient(baseUrl);
  assert.equal((await guest.post("/api/rulebooks", { type: "join-room", roomCode: room1, name: "Tamu SSE" })).status, 200);
  const sse = await openSseReader(baseUrl, `/api/rulebooks/rooms/${room1}/events`, guest.cookieHeader());
  t.after(() => sse.close());
  const initialRev = await sse.nextEvent();
  assert.equal(initialRev.event, "rev");

  // While room1 is active, Host cannot open a 2nd room on the same owned pack
  const blockedSecond = await buyer.post("/api/rulebooks/catalog", {
    type: "play",
    edition: "pack-paid-cancel-141",
    version: 1,
    mode: "group",
    requestId: "req-paid-second-blocked",
  });
  assert.equal(blockedSecond.status, 409);
  assert.equal(blockedSecond.body.error, "entitlement-active-room-exists");

  // Host cancels room1 via lobby leave -> guest receives SSE rev -> sees phase === "canceled"
  const cancelRes = await buyer.post("/api/rulebooks", {
    type: "room-action",
    roomCode: room1,
    action: { type: "leave", actionId: "host-cancel-lobby" },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.room.phase, "canceled");
  assert.equal(cancelRes.body.room.outcome.reason, "canceled");

  const nextRev = await sse.nextEvent();
  assert.equal(nextRev.event, "rev");
  assert.ok(nextRev.data.stateRev > initialRev.data.stateRev);
  const guestViewAfter = await guest.get(`/api/rulebooks/rooms/${room1}`);
  assert.equal(guestViewAfter.body.room.phase, "canceled");

  // Host's 1-active-room entitlement slot is immediately freed and opens room2 cleanly
  const openSecond = await buyer.post("/api/rulebooks/catalog", {
    type: "play",
    edition: "pack-paid-cancel-141",
    version: 1,
    mode: "group",
    requestId: "req-paid-second-allowed",
  });
  assert.equal(openSecond.status, 200, JSON.stringify(openSecond.body));
  assert.ok(openSecond.body.roomCode && openSecond.body.roomCode !== room1);
});

test("Claim engine assigns teams, resets readiness, and preserves participation and claims after departures", () => {
  const { pack, snapshot } = buildSyntheticLegacyClaimFixture({ packId: "qa-lobby-teams-claim" });
  const seats = ["seat-1", "seat-2", "seat-3", "seat-4"];
  const [host, player2, player3, player4] = seats;
  const match = api.createClaimEngineMatch({
    code: "CLAIM-ENGINE-TEAMS", mode: "group", pack, snapshot,
    hostSeatId: host, hostName: "Andi", hostCredentialHash: "hash-1",
  });
  for (const [index, name] of ["Bela", "Ciko", "Dewi"].entries()) {
    assert.ok(api.joinClaimEngineMatch(match, {
      seatId: seats[index + 1], name, credentialHash: `hash-${index + 2}`,
    }).ok);
  }

  let now = T0;
  let sequence = 0;
  const fixAt = ({ latitude, longitude }) => ({ latitude, longitude, accuracy: 8, timestamp: now });
  const act = (seatId, action) => api.applyClaimEngineAction(
    match, seatId, { actionId: `teams-${++sequence}`, ...action }, now,
  );
  const readyAll = () => {
    for (const seatId of seats) assert.equal(act(seatId, { type: "ready", ready: true }).error, undefined);
  };
  for (const seatId of seats) {
    assert.equal(act(seatId, { type: "check-in-start", fix: fixAt(snapshot.startPoint) }).error, undefined);
  }
  readyAll();

  assert.equal(act(player2, { type: "set-team", teamId: "team-1", targetSeatId: player3 }).error, "host-only");
  const moved2 = act(player2, { type: "set-team", teamId: "team-1" });
  assert.equal(moved2.error, undefined);
  assert.ok(moved2.room.seats.every((seat) => !seat.ready), "Changing teams must reset readiness");
  for (const targetSeatId of [host, player3, player4]) {
    assert.equal(act(host, { type: "set-team", teamId: "team-1", targetSeatId }).error, undefined);
  }
  readyAll();
  assert.equal(act(host, { type: "start" }).error, "not-enough-teams");

  assert.equal(act(player3, { type: "set-team", teamId: "team-2" }).error, undefined);
  assert.equal(act(host, { type: "set-team", teamId: "team-3", targetSeatId: player4 }).error, undefined);
  readyAll();
  const started = act(host, { type: "start" });
  assert.equal(started.error, undefined);
  assert.equal(started.room.phase, "active");

  const [firstLandmark, secondLandmark] = pack.geography.landmarks;
  const claim4 = act(player4, { type: "check-in-landmark", landmarkId: firstLandmark.id, fix: fixAt(firstLandmark) });
  assert.equal(claim4.error, undefined);

  now += 5000;
  const leave4 = act(player4, { type: "leave" });
  assert.equal(leave4.error, undefined);
  assert.equal(leave4.room.phase, "active", "The match continues with two active teams");
  assert.equal(leave4.room.outcome, null);
  const seat4 = leave4.room.seats.find((seat) => seat.seatId === player4);
  assert.equal(seat4.leftAt, now);
  assert.equal(seat4.name, "Dewi");
  assert.equal(leave4.room.landmarks.find(({ landmarkId }) => landmarkId === firstLandmark.id).ownerTeamId, "team-3");
  assert.equal(act(player4, {
    type: "check-in-landmark", landmarkId: secondLandmark.id, fix: fixAt(secondLandmark),
  }).error, "player-left");

  now += 5000;
  const leave1 = act(host, { type: "leave" });
  assert.equal(leave1.error, undefined);
  assert.equal(leave1.room.phase, "active", "Team 1 still has a player");

  now += 5000;
  const leave3 = act(player3, { type: "leave" });
  assert.equal(leave3.error, undefined);
  assert.equal(leave3.room.phase, "finished");
  assert.equal(leave3.room.outcome.reason, "forfeit");
  assert.equal(leave3.room.outcome.winnerTeamId, "team-1");

  const terminal = api.viewClaimEngineMatch(match, player2, now);
  const landmarkNames = new Map(pack.geography.landmarks.map(({ id, name }) => [id, name]));
  const recap = claimMatchRecap(terminal, landmarkNames);
  assert.equal(recap.players.length, 4);
  assert.ok(recap.players.some((player) => player.seatId === player4 && player.name === "Dewi"));
});
