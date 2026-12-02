import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { cpus, availableParallelism, platform, release, tmpdir, totalmem } from "node:os";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import * as api from "../dist/index.js";
import { createBackup, restoreBackup } from "./sqlite-recovery.mjs";
import { makeClient, signInWithSandboxOtp, TEST_ADMIN } from "../test/auth-client.mjs";

const fixtureDir = new URL("../../../docs/qa/claim-tabletop/", import.meta.url);
const [draft, routes, challenges] = await Promise.all(["draft", "routes", "challenges"].map(async name =>
  JSON.parse(await readFile(new URL(name + ".json", fixtureDir), "utf8"))));
const web = fileURLToPath(new URL("../../web/dist/", import.meta.url));
const levels = [4, 8, 12];
const seatsPerRoom = 4;
const minute = 60_000;
const durationMs = 8 * 60 * minute;
const speed = 4;
const seekPack = "official-jakarta-compact-seek";
const gameApi = "/api/rulebooks";
const metricsPath = "/api/ops/metrics";
const database = await mkdtemp(join(tmpdir(), "kelana-ops-rehearsal-"));
const original = join(database, "game.sqlite");
const restored = join(database, "restored.sqlite");
const authorization = { Authorization: `Bearer ${randomBytes(32).toString("base64url")}` };
const midtrans = api.createRecordedMidtransAdapter();
const email = api.createRecordedEmailOtpAdapter();
let paymentOutage = false;
let clock = Date.UTC(2026, 8, 1, 6);
let server;
let port = 0;
const connections = new Set();
const cookie = client => [...client.cookies].map(([name, value]) => `${name}=${value}`).join("; ");

async function startServer(databasePath) {
  server = api.createSoloServer({
    databasePath, staticDir: web, now: () => clock, allowSandboxAuthOtp: true,
    allowRulebookSandboxCheckout: true, emailAdapter: email,
    midtrans: {
      ...midtrans,
      async fetchTransactionStatus(orderId) {
        if (paymentOutage) throw new Error("Synthetic payment provider outage");
        return midtrans.fetchTransactionStatus(orderId);
      },
    },
    opsMetricsToken: authorization.Authorization.slice(7),
    studioAi: {
      enabled: true, mode: "recorded-rehearsal", accountId: "synthetic-ai-account", apiToken: "synthetic-ai-token",
      limits: { dailyAttempts: 1, accountDailyAttempts: 1, concurrentAttempts: 1 },
      fetchImpl: async () => new Response("Synthetic outage", { status: 503 }),
    },
    mapProxy: {
      geoapifyApiKey: "synthetic-rehearsal-map-key", dailyCreditLimit: 1,
      fetchImpl: async () => new Response("Synthetic outage", { status: 503 }),
    },
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  port = server.address().port;
}

async function stopServer() {
  const current = server;
  server = undefined;
  if (current) await new Promise((resolve, reject) => current.close(error => error ? reject(error) : resolve()));
}

const origin = () => `http://127.0.0.1:${port}`;
const probe = async () => {
  const response = await fetch(origin() + metricsPath, { headers: authorization, signal: AbortSignal.timeout(10_000) });
  assert.equal(response.status, 200);
  return response.json();
};

async function openStream(path, client, lastId, canSkipInitialRevision = false) {
  const controller = new AbortController();
  connections.add(controller);
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await fetch(origin() + path, {
      headers: { Cookie: cookie(client), ...(lastId !== undefined ? { "Last-Event-ID": lastId } : {}) },
      signal: controller.signal,
    });
    assert.equal(response.status, 200);
    const stream = { id: lastId, controller, reader: response.body.getReader(), decoder: new TextDecoder(), buffer: "" };
    const frame = await receiveFrame(stream, frame =>
      revisionOf(frame) !== null || (canSkipInitialRevision && lastId !== undefined && frame.startsWith("retry:")));
    const revision = revisionOf(frame);
    if (revision !== null) stream.id = String(revision);
    const data = frame.match(/^data: (.+)$/m)?.[1];
    stream.initial = data ? JSON.parse(data) : undefined;
    assert.ok(stream.id);
    return stream;
  } finally {
    clearTimeout(timeout);
  }
}

function revisionOf(frame) {
  if (!/^event: rev$/m.test(frame)) return null;
  const id = frame.match(/^id: (\d+)$/m)?.[1];
  return id === undefined ? null : Number(id);
}

async function receiveFrame(stream, keep) {
  const timeout = setTimeout(() => stream.controller.abort(), 5_000);
  try {
    while (true) {
      const boundary = stream.buffer.indexOf("\n\n");
      if (boundary >= 0) {
        const frame = stream.buffer.slice(0, boundary);
        stream.buffer = stream.buffer.slice(boundary + 2);
        if (keep(frame)) return frame;
        continue;
      }
      const chunk = await stream.reader.read();
      assert.equal(chunk.done, false);
      stream.buffer += stream.decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function receiveRevision(stream, minimum) {
  const frame = await receiveFrame(stream, frame => {
    const revision = revisionOf(frame);
    return revision !== null && revision >= minimum;
  });
  stream.id = String(revisionOf(frame));
}

function closeStreams() {
  for (const client of connections) client.abort();
  connections.clear();
}

async function verifyActiveStreams(kind, active) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const count = (await probe()).streams[kind].active;
    if (count === active) return;
    await delay(25);
  }
  assert.equal((await probe()).streams[kind].active, active);
}

function latency(samples) {
  samples.sort((left, right) => left - right);
  const percentile = ratio => Number(samples[Math.ceil(samples.length * ratio) - 1].toFixed(1));
  return { samples: samples.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95), maxMs: percentile(1) };
}

async function measure(samples, run) {
  const begin = performance.now();
  const result = await run();
  samples.push(performance.now() - begin);
  return result;
}

function diskPressure({ mode, freeBytes, totalBytes }) {
  if (mode !== "file" || !Number.isFinite(freeBytes) || !Number.isFinite(totalBytes) || totalBytes <= 0) return "unknown";
  const freeShare = freeBytes / totalBytes;
  if (freeShare <= 0.05) return "critical";
  return freeShare <= 0.15 ? "warning" : "normal";
}

async function post(client, path, body, status = 200) {
  const reply = await client.post(path, body);
  assert.equal(reply.status, status, `${body.type ?? path} yielded ${reply.body.error ?? reply.status}`);
  return reply.body;
}

function send(client, packId, type, fields = {}) {
  return post(client, gameApi, { type, packId, version: 1, roomMode: "competitive-tabletop", ...fields });
}

function paidDrafts() {
  api.authStore(original).close();
  const store = api.rulebookStore(original, { midtrans });
  try {
    for (const count of levels) {
      const packId = `ops-paid-seek-${count}`;
      assert.ok(store.cloneOfficialTemplate(seekPack, "ops-fixture-creator", {
        packId, title: "Synthetic paid Seek", byline: "Kelana QA", priceIdr: 30_000,
      }, clock).ok);
      assert.ok(store.submitDraft("ops-fixture-creator", packId, 1, clock).ok);
      assert.ok(store.reviewVersion(packId, 1, { action: "publish" }, TEST_ADMIN, clock).ok);
    }
  } finally {
    store.close();
  }
}

const buildRevision = /^[a-f\d]{40}$/.test(process.env.KELANA_REHEARSAL_REVISION ?? "")
  ? process.env.KELANA_REHEARSAL_REVISION : null;
const cgroupValue = path => readFile(path, "utf8").then(value => value.trim(), () => null);
const report = { mode: "local-synthetic", revision: buildRevision, node: process.version, host: {
  os: platform(), kernel: release(), cpu: cpus()[0]?.model, parallelism: availableParallelism(), memoryBytes: totalmem(),
  cpuQuota: await cgroupValue("/sys/fs/cgroup/cpu.max"), memoryLimit: await cgroupValue("/sys/fs/cgroup/memory.max"),
}, levels: [] };
try {
  paidDrafts();
  await startServer(original);
  const appShell = await (await fetch(origin() + "/catalog")).text();
  const appScript = appShell.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(appScript);
  assert.ok((await (await fetch(origin() + appScript)).arrayBuffer()).byteLength > 0);
  assert.match(await (await fetch(origin() + "/sw.js")).text(), /kelana-ria-shell-/);
  const actors = [];
  for (let index = 0; index < levels.at(-1) * seatsPerRoom; index++) {
    // Let each synthetic IP-rate window elapse while preparing fixture accounts.
    if (index > 0 && index % 5 === 0) clock += 16 * minute;
    const emailAddress = `ops-${index}@kelana.test`;
    const client = makeClient(origin());
    const signed = await signInWithSandboxOtp(client, emailAddress, "Synthetic player");
    actors.push({ client, id: signed.body.user.userId, emailAddress });
  }
  const manifest = {
    starts: [{ teamId: "east", landmarkId: "garden" }, { teamId: "west", landmarkId: "hall" }],
    routes, challenges: challenges.map(challenge => ({ ...challenge, successProbability: 1 })),
  };
  const seekHost = makeClient(origin());
  const seek = await post(seekHost, gameApi, { type: "create-free-room", packId: seekPack, version: 3, mode: "group" });
  const seekStreamPath = `/api/rulebooks/rooms/${seek.roomCode}/events`;
  const firstSeek = await openStream(seekStreamPath, seekHost);
  const rooms = [];
  const anchor = clock;
  for (let index = 0; index < levels.at(-1); index++) {
    const packId = `ops-claim-${index}`;
    const roomActors = actors.slice(index * seatsPerRoom, (index + 1) * seatsPerRoom);
    const [east, eastMember, west, westMember] = roomActors;
    const roster = [
      { teamId: "east", captainId: east.id, memberIds: [east.id, eastMember.id] },
      { teamId: "west", captainId: west.id, memberIds: [west.id, westMember.id] },
    ];
    const bundle = structuredClone(draft);
    bundle.pack.meta.packId = packId;
    bundle.pack.session.durationMs = durationMs;
    await send(east.client, packId, "save-draft", { ...bundle, rehashSnapshot: true });
    await send(east.client, packId, "create-claim-team-lobby", { speed, roster, manifest });
    await send(east.client, packId, "set-claim-team-ready", { ready: true });
    await send(west.client, packId, "set-claim-team-ready", { ready: true });
    rooms.push({
      packId, actors: roomActors,
      captains: [{ actor: east, point: "garden", opposite: "tower" }, { actor: west, point: "hall", opposite: "garden" }],
      streamPath: `/api/rulebooks/claim-team/tabletop/${packId}/1/events`,
    });
  }

  let priorStreams = [];
  let startedRooms = 0;
  let settledOrder;
  for (const roomsUnderLoad of levels) {
    const activeRooms = rooms.slice(0, roomsUnderLoad);
    await Promise.all(activeRooms.slice(startedRooms).map(async room => {
      room.anchor = clock;
      const start = await send(room.captains[0].actor.client, room.packId, "start-claim-team-match");
      assert.equal(start.match.deadline, room.anchor + durationMs);
    }));
    startedRooms = roomsUnderLoad;
    const streamSamples = [];
    for (const stream of priorStreams) { stream.controller.abort(); connections.delete(stream.controller); }
    await verifyActiveStreams("claim", 0);
    priorStreams = await Promise.all(activeRooms.flatMap((room, roomIndex) => room.actors.map(({ client }, actorIndex) =>
      measure(streamSamples, () => openStream(room.streamPath, client, priorStreams[roomIndex * seatsPerRoom + actorIndex]?.id, true)))));
    await verifyActiveStreams("claim", roomsUnderLoad * seatsPerRoom);

    const paidPack = `ops-paid-seek-${roomsUnderLoad}`;
    const buyers = activeRooms.map(room => room.actors[0].client);
    const orders = await Promise.all(buyers.map((client, index) => post(client, gameApi, {
      type: "create-order", packId: paidPack, version: 1, mode: "group", requestId: `ops-order-${roomsUnderLoad}-${index}`,
    })));
    const checkout = index => ({ type: "verify-settlement", orderId: orders[index].order.orderId, transactionStatus: "settlement" });
    if (roomsUnderLoad === levels[0]) {
      paymentOutage = true;
      const declined = await post(buyers[0], gameApi, checkout(0), 400);
      assert.equal(declined.error, "payment-provider-unavailable");
      paymentOutage = false;
    }
    const sessionSamples = [];
    const actionSamples = [];
    const revisionSamples = [];
    const checkoutSamples = [];
    const resourceSamples = [];
    const burstStart = performance.now();
    const written = activeRooms.map(({ packId, captains }) => Promise.all(captains.map(({ actor, opposite }) =>
      measure(actionSamples, () => send(actor.client, packId, "claim-team-match-action", {
        action: { type: "travel", landmarkId: opposite, actionId: `rehearsal-travel-${roomsUnderLoad}` },
      })))).then(results => Math.max(...results.map(result => result.revision))));
    const pending = [
      Promise.all(priorStreams.map((stream, index) => measure(revisionSamples, async () => {
        const minimum = await written[Math.floor(index / seatsPerRoom)];
        assert.ok(Number.isSafeInteger(minimum));
        await receiveRevision(stream, minimum);
      }))),
      Promise.all(activeRooms.flatMap(room => room.actors.map(({ client }) =>
        measure(sessionSamples, async () => {
          const state = await send(client, room.packId, "read-claim-team-match");
          assert.equal(state.match.deadline, room.anchor + durationMs);
        })))),
      Promise.all(buyers.map(async (client, index) => {
        const completed = await Promise.all([0, 1].map(() => measure(checkoutSamples, () => post(client, gameApi, checkout(index)))));
        assert.equal(completed.filter(result => !result.duplicate).length, 1);
        assert.equal(completed[0].pass.roomCode, completed[1].pass.roomCode);
        if (roomsUnderLoad === levels[0] && index === 0) settledOrder = { request: checkout(0), room: completed[0].pass.roomCode };
      })),
      Promise.all(activeRooms.map(() => measure(resourceSamples, async () => {
        const response = await fetch(origin() + "/catalog", { signal: AbortSignal.timeout(10_000) });
        assert.equal(response.status, 200);
        assert.match(await response.text(), /Kelana Ria/);
      }))),
    ];
    await Promise.all(pending);
    const elapsedMs = Number((performance.now() - burstStart).toFixed(1));
    const metrics = await probe();
    const dataBytes = (await stat(original)).size + (await stat(original + "-wal")).size;
    report.levels.push({
      concurrentRooms: roomsUnderLoad, teams: roomsUnderLoad * 2, accounts: roomsUnderLoad * seatsPerRoom,
      claimStreams: metrics.streams.claim.active, paidOrders: buyers.length,
      seekStreams: metrics.streams.seek.active, burstMs: elapsedMs, connect: latency(streamSamples),
      roomRead: latency(sessionSamples), roomAction: latency(actionSamples), streamRevision: latency(revisionSamples),
      settlement: latency(checkoutSamples), catalog: latency(resourceSamples),
      rssMiB: Number((metrics.process.rssBytes / (1024 * 1024)).toFixed(1)), dataBytes,
    });
    const arrivals = await Promise.all(activeRooms.flatMap(room => room.captains.map(async captain => {
      const result = await send(captain.actor.client, room.packId, "read-claim-team-match");
      const travel = result.tabletop.movement.travel;
      assert.equal(travel.landmarkId, captain.opposite);
      [captain.point, captain.opposite] = [captain.opposite, captain.point];
      return room.anchor + Math.ceil((travel.arrivesAt - room.anchor) / speed);
    })));
    clock = Math.max(...arrivals);
  }

  const firstRoom = rooms[0];
  const east = firstRoom.captains[0].actor;
  await Promise.all(rooms.map(({ packId, captains: [captain] }) => send(captain.actor.client, packId, "claim-team-match-action", {
    action: { type: "start", landmarkId: captain.point, actionId: "rehearsal-start" },
  })));
  clock += 60_000 / speed;
  await Promise.all(rooms.map(async ({ packId, captains: [captain] }) => {
    const { match } = await send(captain.actor.client, packId, "read-claim-team-match");
    assert.equal(match.discoveries.length, 1, "A challenge should complete once");
  }));
  const otpClient = makeClient(origin());
  email.setFailNext(true);
  await post(otpClient, "/api/auth/request-otp", { email: "ops-outage@kelana.test" }, 503);
  await post(otpClient, "/api/auth/request-otp", { email: "ops-outage@kelana.test" });
  await post(otpClient, "/api/auth/request-otp", { email: "ops-outage@kelana.test" }, 429);
  for (const status of [502, 502, 502, 502, 429]) {
    assert.equal((await fetch(origin() + "/api/map/style.json")).status, status);
  }
  const suggestInput = {
    format: "claim-the-city", cityLabel: "Peta Uji", count: 1, primitive: "observation_mcq", pattern: "compare_features",
    landmark: {
      id: "garden", name: "Taman Uji", zoneName: "Area Uji", accessNotes: "Dari trotoar.",
      publicHours: "07.00–17.00", transitSummary: "Jalan kaki dari halte.",
    },
  };
  assert.equal((await post(east.client, "/api/rulebooks/studio/ai-suggest", suggestInput)).fallbackReason, "http-error");
  assert.equal((await post(east.client, "/api/rulebooks/studio/ai-suggest", suggestInput)).fallbackReason, "quota");
  const before = await probe();
  assert.equal(before.counters.emailFailures, 1);
  assert.equal(before.counters.otpQuota, 1);
  assert.equal(before.counters.mapQuota, 1);
  assert.equal(before.counters.studioQuota, 1);
  assert.equal(before.counters.studioProviderFailures, 1);
  assert.equal(before.counters.paymentReconciliationFailures, 1);

  const archiveKey = randomBytes(32);
  const revision = buildRevision ?? "0".repeat(40);
  const recovery = {};
  const archiveSamples = [];
  await stopServer();
  closeStreams();
  await assert.rejects(fetch(origin() + "/api/health", { signal: AbortSignal.timeout(2_000) }));
  const archive = await measure(archiveSamples, () => createBackup({
    database: original, destination: database, key: archiveKey, revision, now: clock,
  }));
  clock = anchor + (4 * 60 * minute / speed);
  await measure(archiveSamples, () => startServer(original));
  assert.equal((await (await fetch(origin() + "/api/health")).json()).ok, true);
  const seekAgain = await openStream(seekStreamPath, seekHost, firstSeek.id);
  assert.equal(seekAgain.initial.now, clock);
  const { packId, streamPath } = firstRoom;
  await openStream(streamPath, east.client, priorStreams[0].id, true);
  const restarted = await send(east.client, packId, "read-claim-team-match");
  assert.equal(restarted.match.deadline, anchor + durationMs);
  assert.equal(restarted.match.discoveries.length, 1);
  assert.equal((await probe()).streams.seek.withLastEventId, 1);
  assert.equal((await probe()).counters.claimRoomsRecovered >= 1, true);
  await stopServer();
  closeStreams();
  await measure(archiveSamples, () => restoreBackup({
    target: restored, confirm: restored, archive: join(database, archive.archiveName), key: archiveKey, revision, now: clock,
  }));
  await startServer(restored);
  assert.equal((await seekHost.get(`/api/rulebooks/rooms/${seek.roomCode}`)).status, 200);
  assert.equal((await east.client.post(gameApi, {
    type: "read-claim-team-match", packId, version: 1, roomMode: "competitive-tabletop",
  })).status, 401, "Restoring a backup requires a new sign-in");
  await signInWithSandboxOtp(east.client, east.emailAddress, "Synthetic player");
  const receipt = await post(east.client, gameApi, settledOrder.request);
  assert.equal(receipt.duplicate, true);
  assert.equal(receipt.pass.roomCode, settledOrder.room);
  clock = anchor + (durationMs / speed) - 1;
  const justBefore = await send(east.client, packId, "read-claim-team-match");
  assert.equal(justBefore.match.deadline, anchor + durationMs);
  assert.equal(justBefore.match.result, null);
  clock++;
  const final = await send(east.client, packId, "read-claim-team-match");
  assert.equal(final.match.result.endedAt, anchor + durationMs);
  assert.equal(final.match.discoveries.length, 1);
  [recovery.backupMs, recovery.restartMs, recovery.restoreMs] = archiveSamples.map(value => Number(value.toFixed(1)));
  report.recovery = {
    ...recovery, gameHours: 8, speed, healthUnavailableDuringStop: true,
    renewedAccountSession: true, seekResumed: true, settlementReplayed: true,
  };
  const diskSample = { mode: "file", totalBytes: 1000 };
  report.simulatedAlerts = {
    emailDelivery: before.counters.emailFailures > 0, otpRateLimit: before.counters.otpQuota > 0,
    mapCreditsExhausted: before.counters.mapQuota > 0, studioAttemptsExhausted: before.counters.studioQuota > 0,
    paymentVerificationOutage: before.counters.paymentReconciliationFailures > 0,
    diskThresholds:
      diskPressure({ ...diskSample, freeBytes: 151 }) === "normal" &&
      diskPressure({ ...diskSample, freeBytes: 150 }) === "warning" &&
      diskPressure({ ...diskSample, freeBytes: 50 }) === "critical" &&
      diskPressure({ mode: "unavailable", freeBytes: null, totalBytes: null }) === "unknown",
  };
  assert.ok(Object.values(report.simulatedAlerts).every(Boolean));
  console.log(JSON.stringify(report, null, 2));
} finally {
  closeStreams();
  await stopServer();
  await rm(database, { recursive: true, force: true });
}
