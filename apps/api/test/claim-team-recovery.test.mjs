import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import sharp from "sharp";
import { createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const minute = 60_000;
const second = 1_000;
const api = "/api/rulebooks";
const challenge = {
  timeLimitMs: 3 * minute, effortMinutes: 4, learningExplanation: "Discovery-only explanation.",
  steps: [{ primitive: "observation_input", prompt: "Private active instruction.", inputMode: "text", acceptedAnswers: ["bridge"] }],
};
const png = (await sharp({ create: { width: 2, height: 2, channels: 3, background: "blue" } }).png().toBuffer()).toString("base64");

async function fixture(t, { photo = false, stageReal = true } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "kelana-claim-team-"));
  const databasePath = join(directory, "claim.sqlite");
  let clock = 1_800_000_000_000;
  let server;
  let port = 0;
  function startServer() {
    server = createSoloServer({ databasePath, allowSandboxAuthOtp: true, now: () => clock });
    return new Promise(resolve => server.listen(port, "127.0.0.1", () => {
      port = server.address().port;
      resolve();
    }));
  }
  async function stopServer() {
    if (!server) return;
    const previous = server;
    server = undefined;
    await new Promise((resolve, reject) => previous.close(error => error ? reject(error) : resolve()));
  }
  t.after(async () => {
    await stopServer();
    await rm(directory, { recursive: true, force: true });
  });
  await startServer();
  const origin = `http://127.0.0.1:${port}`;
  const accounts = {};
  for (const name of ["host", "a", "a2", "b", "b2", "c", "c2", "outsider"]) {
    clock += 16 * minute;
    const client = makeClient(origin);
    const { body } = await signInWithSandboxOtp(client, `${name}@kelana.test`, name);
    accounts[name] = { client, id: body.user.userId };
  }
  const packId = "qa-recovery-claim";
  const version = 1;
  const bundle = claimTeamDraft(packId);
  const first = bundle.pack.geography.landmarks[0];
  Object.assign(first, { id: "L1", challenge: photo ? {
    ...challenge, steps: [...challenge.steps, { primitive: "photo_proof", prompt: "Private photo step." }],
  } : challenge });
  const secondPoint = { ...first, id: "L2", name: "Jembatan Uji", latitude: first.latitude - 0.002, challenge };
  bundle.pack.geography.landmarks.push(secondPoint);
  const roster = ["a", "b", "c"].map(actor => ({
    teamId: actor.toUpperCase(), captainId: accounts[actor].id,
    memberIds: [accounts[actor].id, accounts[actor + "2"].id],
  }));
  const send = (actor, type, extra = {}) => accounts[actor].client.post(
    api, { type, packId, version, ...extra }, { connection: "close" },
  );
  assert.equal((await send("host", "save-draft", { ...bundle, rehashSnapshot: true })).status, 200);
  if (stageReal) assert.equal((await send("host", "create-claim-team-lobby", { roster })).status, 200);
  const ready = actor => send(actor, "set-claim-team-ready", { ready: true });
  const lobby = actor => send(actor, "read-claim-team-lobby");
  const begin = () => send("host", "start-claim-team-match");
  const view = actor => send(actor, "read-claim-team-match");
  const history = (actor, extra) => send(actor, "read-claim-team-history", extra);
  const action = (actor, type, extra = {}) => send(actor, "claim-team-match-action", { action: { type, ...extra } });
  let serial = 0;
  const fix = (id = "L1", overrides = {}) => {
    const { latitude, longitude } = bundle.pack.geography.landmarks.find(point => point.id === id);
    return { latitude, longitude, accuracy: 20, timestamp: clock, rawGpsTestProbe: "must-not-be-stored", ...overrides };
  };
  const start = (actor, id = "L1") => action(actor, "start", { landmarkId: id, actionId: `start-${++serial}`, fix: fix(id) });
  const submit = (actor, attemptId, id = "L1", inputValue = "bridge", actionId = `submit-${++serial}`) =>
    action(actor, "submit", {
      attemptId, actionId, fix: fix(id), responses: [{ inputValue }, ...(photo && id === "L1" ? [{ photoBase64: png }] : [])],
    });
  async function discover(actor, id = "L1") {
    const started = await start(actor, id);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const submitted = await submit(actor, started.body.attemptId, id);
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
    return submitted.body;
  }
  const database = fn => {
    const db = new DatabaseSync(databasePath);
    try { return fn(db); } finally { db.close(); }
  };
  return {
    accounts, send, ready, lobby, begin, view, history, action, start, submit, discover, fix, database, origin, packId, bundle, roster,
    time: () => clock,
    at(at) { assert.ok(at >= clock); clock = at; },
    async restart(at = clock + 1) {
      await stopServer();
      clock = at;
      await startServer();
    },
  };
}

test("C02/C13 durable private lobby, active attempt, cooldown, captain authority, lock and frozen history", async t => {
  const f = await fixture(t);
  assert.equal((await f.begin()).body.error, "teams-not-ready");
  assert.equal((await f.ready("a")).status, 200);
  await f.restart();
  assert.equal((await f.lobby("a2")).body.lobby.teams[0].ready, true);
  assert.equal((await f.lobby("outsider")).status, 404);
  assert.equal((await f.ready("b")).status, 200);
  assert.equal((await f.ready("c")).status, 200);
  const begun = await f.begin();
  assert.equal(begun.status, 200);
  assert.equal(begun.body.scope, "organizer");
  const deadline = begun.body.match.deadline;
  assert.equal((await f.begin()).body.match.deadline, deadline);
  assert.equal((await f.history("a2")).status, 409);
  assert.equal((await f.start("a2")).status, 403);
  assert.equal((await f.start("outsider")).status, 404);
  assert.equal((await f.accounts.outsider.client.get(`${api}/claim-team/${f.packId}/1/events`)).status, 404);
  assert.doesNotMatch(JSON.stringify((await f.view("a2")).body), /Private active instruction|Discovery-only explanation|bridge/);
  const active = await f.start("a");
  const attemptId = active.body.attemptId;
  const attempt = (await f.view("a2")).body.match.attempt;
  assert.equal(attempt.id, attemptId);
  assert.match(JSON.stringify(attempt), /Private active instruction/);
  assert.doesNotMatch(JSON.stringify((await f.view("host")).body), /Private active instruction|Discovery-only explanation|bridge/);
  assert.doesNotMatch(JSON.stringify((await f.view("b")).body), /Private active instruction|Discovery-only explanation|bridge/);
  const wrong = (await f.start("c", "L2")).body.attemptId;
  assert.equal((await f.submit("c", wrong, "L2", "wrong")).body.error, "wrong-answer");
  const cooldown = (await f.view("c")).body.match.landmarks[1].cooldown;
  const transferred = await f.send("host", "transfer-claim-captain", { teamId: "A", memberId: f.accounts.a2.id });
  assert.equal(transferred.status, 200);
  await f.restart();
  assert.deepEqual((await f.view("a2")).body.match.attempt, attempt);
  assert.deepEqual((await f.view("c2")).body.match.landmarks[1].cooldown, cooldown);
  assert.equal((await f.submit("a", attemptId)).status, 403);
  const one = () => f.submit("a2", attemptId, "L1", "bridge", "same-final");
  const [accepted, replay] = await Promise.all([one(), one()]);
  assert.equal(accepted.body.ownership, "acquired");
  assert.deepEqual(accepted.body, replay.body);
  assert.equal((await f.view("a")).body.match.discoveries.length, 1);
  assert.equal((await f.action("a2", "permanent-lock", { landmarkId: "L1", actionId: "lock", fix: f.fix() })).status, 200);
  await f.restart();
  assert.deepEqual((await f.view("a")).body.match.landmarks[0].ownership, { status: "locked", ownerTeamId: "A" });
  assert.equal((await f.view("a")).body.match.permanentLockToken.status, "spent");
  assert.equal((await f.start("b")).body.error, "landmark-locked");
  await f.restart(deadline + minute);
  const result = (await f.view("b2")).body.match.result;
  assert.deepEqual(result.winnerTeamIds, ["A"]);
  assert.equal(result.endedAt, deadline);
  assert.equal((await one()).body.ownership, "acquired");
  const { body: { events } } = await f.history("host");
  assert.deepEqual(events.map(event => event.sequence), events.map((_, i) => i + 1));
  assert.ok(events.every((event, index) => index === 0 || event.at >= events[index - 1].at));
  assert.equal(events.filter(event => event.kind === "succeeded").length, 1);
  assert.equal(events.filter(event => event.kind === "locked").length, 1);
  assert.equal(events.at(-1).kind, "ended");
  const filtered = (await f.history("b2", { teamId: "A", activity: "challenge" })).body.events;
  assert.deepEqual(filtered.map(event => event.kind), ["started", "succeeded"]);
  assert.doesNotMatch(JSON.stringify(events), /Private|bridge|latitude|longitude|attemptId|actionId|rawGpsTestProbe/);
  assert.equal((await f.history("outsider")).status, 404);
  assert.equal((await f.send("host", "close-claim-team-lobby")).status, 409);
  f.database(db => {
    const { payload } = db.prepare("SELECT payload FROM claim_team_rooms").get();
    assert.doesNotMatch(payload, /rawGpsTestProbe|photoBase64/);
  });
  await f.restart();
  assert.deepEqual((await f.view("a")).body.match.result, result);
  assert.deepEqual((await f.history("host")).body.events, events);
});

test("C14 Competitive Tabletop freezes configuration, survives restart and never enters live or public paths", async t => {
  const f = await fixture(t, { stageReal: false });
  const roster = f.roster.slice(0, 2).map(team => ({ ...team, memberIds: [team.captainId] }));
  const mode = "competitive-tabletop";
  const stage = (actor, fields) => f.send(actor, "create-claim-team-lobby", { roomMode: mode, roster, ...fields });
  const send = (actor, type, fields) => f.send(actor, type, { roomMode: mode, ...fields });
  const manifest = {
    starts: [{ teamId: "A", landmarkId: "L1" }, { teamId: "B", landmarkId: "L2" }],
    routes: [{ from: "L1", to: "L2", path: [f.fix("L1"), f.fix("L2")] }],
    challenges: [{ landmarkId: "L1", durationMs: 2 * minute, successProbability: 0.75 }],
  };
  assert.equal((await stage("outsider", { speed: 4, manifest })).status, 404);
  assert.equal((await stage("host", { speed: 3, manifest })).body.error, "invalid-tabletop-speed");
  assert.equal((await stage("host", { speed: 4, manifest: { ...manifest, starts: [] } })).body.error, "invalid-tabletop-manifest");
  assert.equal((await stage("host", { speed: 4, manifest, seed: "client-seed" })).status, 400);
  assert.equal((await f.send("host", "create-claim-team-lobby", { roster })).body.error, "invalid-team-roster");
  const created = await stage("host", { speed: 4, manifest });
  assert.deepEqual(created.body.room, { mode, speed: 4, coreOnly: true, virtualGameplayAvailable: false });
  assert.equal((await send("outsider", "read-claim-team-lobby")).status, 404);
  assert.equal((await f.lobby("a")).status, 404);
  assert.equal((await send("host", "start-claim-team-match")).body.error, "teams-not-ready");
  assert.equal((await send("a", "set-claim-team-ready", { ready: true })).status, 200);
  assert.equal((await send("b", "set-claim-team-ready", { ready: true })).status, 200);
  const edited = structuredClone(f.bundle);
  edited.pack.geography.landmarks[0].name = "Edited later";
  assert.equal((await f.send("host", "save-draft", { ...edited, rehashSnapshot: true })).status, 200);
  const anchor = f.time();
  const begun = await send("host", "start-claim-team-match");
  assert.equal(begun.body.match.deadline, anchor + f.bundle.pack.session.durationMs);
  assert.notEqual(begun.body.match.landmarks[0].name, "Edited later");
  assert.equal((await send("host", "start-claim-team-match", { speed: 1 })).status, 400);
  for (const type of ["travel", "force-result", "teleport", "pause", "advance"]) {
    assert.equal((await send("a", "claim-team-match-action", { action: { type } })).status, 400);
  }
  assert.equal((await f.send("host", "create-claim-team-lobby", { roster: f.roster })).status, 200);
  for (const actor of ["a", "b", "c"]) await f.ready(actor);
  await f.begin();
  assert.equal((await f.action("a", "travel", { landmarkId: "L1" })).status, 400);
  assert.equal((await f.action("a", "start", { actionId: "virtual-fix", landmarkId: "L1", fix: f.fix("L1", { source: "virtual" }) })).status, 400);
  assert.equal((await f.action("a", "start", { actionId: "forced", landmarkId: "L1", fix: f.fix(), outcome: "success" })).status, 400);
  await f.restart(anchor + 2 * second);
  assert.equal((await send("a", "read-claim-team-match")).body.match.now, anchor + 8 * second);
  assert.equal((await f.view("a")).body.match.now, anchor + 2 * second);
  assert.deepEqual((await send("a", "read-claim-team-match")).body.room, created.body.room);
  assert.equal((await f.send("host", "create-free-room", { mode: "group" })).body.error, "pack-unavailable");
  assert.equal((await f.send("host", "create-owned-room", { mode: "group" })).body.error, "pack-unavailable");
  f.at(anchor + f.bundle.pack.session.durationMs / 4);
  const finished = await send("a", "read-claim-team-history");
  assert.equal(finished.body.room.mode, mode);
  assert.equal(finished.body.events.at(-1).at, begun.body.match.deadline);
  f.database(db => {
    const { payload } = db.prepare("SELECT payload FROM claim_team_rooms WHERE json_type(payload, '$.tabletop') IS NOT NULL").get();
    const frozen = JSON.parse(payload).tabletop;
    assert.match(frozen.seed, /^[a-f0-9]{32}$/);
    assert.ok(frozen.manifest.routes[0].distanceMeters > 200);
    assert.doesNotMatch(JSON.stringify(frozen), /rawGpsTestProbe/);
    assert.equal(db.prepare("SELECT count(*) AS total FROM rulebook_passes").get().total, 0);
    assert.equal(db.prepare("SELECT count(*) AS total FROM claim_team_photos").get().total, 0);
  });
});

test("C12/C13 recovery uses the durable clock for missing presence and preserves a pending decision and existing grace", async t => {
  const f = await fixture(t);
  for (const actor of ["a", "b", "c"]) await f.ready(actor);
  await f.begin();
  const startAt = f.time();
  await f.discover("a");
  f.at(startAt + 4 * minute + 50 * second);
  await f.discover("b");
  const b = (await f.view("b")).body.match.claimRight.id;
  const wait = { rightId: b, actionId: "wait-b", fix: f.fix() };
  assert.equal((await f.action("b", "wait", wait)).status, 200);
  f.at(startAt + 4 * minute + 55 * second);
  await f.discover("c");
  const c = (await f.view("c")).body.match.claimRight;
  assert.equal((await f.action("c", "queue-presence", { rightId: c.id, fix: f.fix("L1", { accuracy: 51 }) })).body.error, "inaccurate-fix");
  const alreadyInGrace = (await f.view("c2")).body.match.claimRight.presence.graceExpiresAt;

  const checked = startAt + 4 * minute + 58 * second;
  f.at(checked);
  await f.view("a");
  const oldFix = f.fix();
  await f.restart(startAt + 5 * minute + second);
  const head = (await f.view("b2")).body.match;
  assert.equal(head.landmarks[0].ownership.ownerTeamId, "A");
  assert.equal(head.landmarks[0].ownership.status, "claimed");
  assert.equal(head.claimRight.position, 1);
  assert.deepEqual(head.claimRight.presence, { status: "unverified", graceExpiresAt: checked + minute });
  const pending = (await f.view("c2")).body.match.claimRight;
  assert.equal(pending.decisionExpiresAt, c.decisionExpiresAt);
  assert.equal(pending.presence.graceExpiresAt, alreadyInGrace);
  assert.equal((await f.action("b", "wait", wait)).status, 200);
  assert.equal((await f.action("b", "queue-presence", { rightId: b, fix: oldFix })).body.error, "stale-fix");
  f.at(f.time() + 1);
  assert.equal((await f.action("c", "wait", { rightId: c.id, actionId: "wait-c", fix: f.fix() })).status, 200);
  assert.equal((await f.view("c2")).body.match.claimRight.position, 2);
  assert.equal((await f.view("a")).body.match.landmarks[0].ownership.ownerTeamId, "A");
  await f.restart(f.time() + second);
  assert.equal((await f.view("b2")).body.match.claimRight.presence.graceExpiresAt, checked + minute);
  f.at(f.time() + 1);
  assert.equal((await f.action("b", "queue-presence", { rightId: b, fix: f.fix() })).status, 200);
  assert.equal((await f.view("a")).body.match.landmarks[0].ownership.ownerTeamId, "B");
  await f.restart();
  const after = (await f.view("b")).body.match;
  assert.equal(after.claimRight, null);
  assert.equal(after.lastClaimRightOutcome.reason, "acquired");
  assert.equal(after.discoveries.length, 1);
  assert.equal((await f.view("c")).body.match.claimRight.position, 1);
});

test("C12/C13 technical photo write and discovery commit together, then bytes are purged at cutoff", async t => {
  const f = await fixture(t, { photo: true });
  for (const actor of ["a", "b", "c"]) await f.ready(actor);
  const deadline = (await f.begin()).body.match.deadline;
  const attemptId = (await f.start("a")).body.attemptId;
  const attempt = (await f.view("a2")).body.match.attempt;
  const submit = () => f.accounts.a.client.post(`${api}/claim-team/${f.packId}/1/submit`, {
    attemptId, actionId: "photo-final", fix: f.fix(), responses: [{ inputValue: "bridge" }, { photoBase64: png }],
  }, { connection: "close" });
  f.database(db => db.exec(`CREATE TRIGGER reject_claim_update BEFORE UPDATE OF revision ON claim_team_rooms
    BEGIN SELECT RAISE(ABORT, 'synthetic storage failure'); END`));
  assert.equal((await submit()).status, 503);
  assert.deepEqual((await f.view("a")).body.match.attempt, attempt);
  const storedPhotos = () => f.database(db => db.prepare("SELECT count(*) AS total FROM claim_team_photos").get().total);
  assert.equal(storedPhotos(), 0);
  f.database(db => db.exec("DROP TRIGGER reject_claim_update"));
  const [confirmed, duplicate] = await Promise.all([submit(), submit()]);
  assert.equal(confirmed.body.ownership, "acquired");
  assert.deepEqual(duplicate.body, confirmed.body);
  assert.equal(storedPhotos(), 1);
  await f.restart();
  assert.equal((await submit()).body.ownership, "acquired");
  assert.equal(storedPhotos(), 1);
  assert.equal((await f.accounts.b.client.get(`${api}/rooms/${f.packId}/photos/${attemptId}`)).status, 404);
  await f.restart(deadline);
  assert.equal(storedPhotos(), 0);
  const events = (await f.history("b2", { activity: "challenge", teamId: "A" })).body.events;
  assert.equal(events.filter(event => event.kind === "succeeded").length, 1);
  assert.equal(events.find(event => event.kind === "succeeded").photoCount, 1);
  assert.doesNotMatch(JSON.stringify(events), /photoBase64|data:|\/photos\//);
  assert.equal((await f.view("a2")).body.match.discoveries.length, 1);
});
