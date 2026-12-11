import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { createBackup, restoreBackup } from "../scripts/sqlite-recovery.mjs";
import { test } from "node:test";
import sharp from "sharp";
import { createSoloServer } from "../dist/index.js";
import { createClaimTeamTacticalDeck } from "../dist/claim-engine/claim-team-tactical-deck.js";
import { sampleTabletopChallenge } from "../dist/claim-engine/claim-tabletop-sampling.js";
import { createTestCommunity, makeClient, signInWithSandboxOtp } from "./auth-client.mjs";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const minute = 60_000;
const second = 1_000;
const api = "/api/rulebooks";
const challenge = {
  timeLimitMs: 3 * minute, effortMinutes: 4, learningExplanation: "Discovery-only explanation.",
  steps: [{ primitive: "observation_input", prompt: "Private active instruction.", inputMode: "text", acceptedAnswers: ["bridge"] }],
};
const png = (await sharp({ create: { width: 2, height: 2, channels: 3, background: "blue" } }).png().toBuffer()).toString("base64");

async function fixture(t, { photo = false, stageReal = true, secondOffset = 0.002, efforts = [4, 4], extraOffsets = [], ownershipPolicy, tacticalDeckPreset } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "kelana-claim-team-"));
  let databasePath = join(directory, "claim.sqlite");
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
  if (ownershipPolicy) bundle.pack.session.ownershipPolicy = ownershipPolicy;
  if (tacticalDeckPreset) bundle.pack.session.tacticalDeckPreset = tacticalDeckPreset;
  const first = bundle.pack.geography.landmarks[0];
  Object.assign(first, { id: "L1", challenge: photo ? {
    ...challenge, steps: [...challenge.steps, { primitive: "photo_proof", prompt: "Private photo step." }],
  } : { ...challenge, effortMinutes: efforts[0] } });
  const secondPoint = { ...first, id: "L2", name: "Jembatan Uji", latitude: first.latitude - secondOffset,
    challenge: { ...challenge, effortMinutes: efforts[1] } };
  bundle.pack.geography.landmarks.push(secondPoint, ...extraOffsets.map((offset, i) => ({
    ...secondPoint, id: `L${i + 3}`, name: `Landmark ${i + 3}`, latitude: first.latitude - offset,
  })));
  const roster = ["a", "b", "c"].map(actor => ({
    teamId: actor.toUpperCase(), captainId: accounts[actor].id,
    memberIds: [accounts[actor].id, accounts[actor + "2"].id],
  }));
  const send = (actor, type, extra = {}) => accounts[actor].client.post(
    api, { type, packId, version, ...extra }, { connection: "close" },
  );
  assert.equal((await send("host", "save-draft", { ...bundle, rehashSnapshot: true, communitySlug: await createTestCommunity(accounts.host.client) })).status, 200);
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
    get databasePath() { return databasePath; },
    time: () => clock,
    at(at) { assert.ok(at >= clock); clock = at; },
    async recoverFromBackup() {
      const revision = "8".repeat(40);
      const key = randomBytes(32);
      const backup = await createBackup({ database: databasePath, destination: directory, key, revision, now: clock });
      await stopServer();
      const target = join(directory, "restored.sqlite");
      await restoreBackup({ archive: join(directory, backup.archiveName), target, confirm: target, key, revision, now: clock });
      databasePath = target;
      await startServer();
    },
    async restart(at = clock + 1) {
      await stopServer();
      clock = at;
      await startServer();
    },
  };
}

test("J01/J03 private first-claim pins ownership and deck across racing requests and restart", async t => {
  const f = await fixture(t, { ownershipPolicy: "first-claim", tacticalDeckPreset: "no-fog-or-shields", photo: true });
  assert.equal((await f.lobby("a")).body.room.ownershipPolicy, "first-claim");
  const changed = structuredClone(f.bundle);
  changed.pack.session.ownershipPolicy = "contestable";
  changed.pack.session.tacticalDeckPreset = "standard";
  assert.equal((await f.send("host", "save-draft", changed)).body.error, "claim-team-lobby-exists");
  for (const actor of ["a", "b", "c"]) assert.equal((await f.ready(actor)).status, 200);
  assert.equal((await f.begin()).status, 200);
  assert.equal((await f.view("outsider")).status, 404);
  for (const cardType of ["fog", "fragile-shield"]) {
    const request = { cardType, instanceId: "absent", actionId: `excluded-${cardType}`, targetTeamId: "B", sacrificeId: "absent-payment" };
    assert.equal((await f.action("a2", "activate-curse-card", request)).status, 403);
    assert.equal((await f.action("a", "activate-curse-card", request)).body.error, "card-unavailable");
  }
  const attempts = {};
  for (const actor of ["a", "b"]) {
    const started = await f.start(actor);
    assert.equal(started.status, 200);
    attempts[actor] = started.body.attemptId;
  }
  const results = await Promise.all(["a", "b"].map(actor => f.submit(actor, attempts[actor], "L1", "bridge", "submit-" + actor)));
  assert.equal(results.filter(result => result.status === 200).length, 1);
  const winner = results[0].status === 200 ? "a" : "b";
  const rival = winner === "a" ? "b" : "a";
  assert.equal(results.find(result => result.status !== 200).body.error, "landmark-claimed");
  await f.restart();
  const awarded = (await f.view(winner)).body.match;
  const cancelled = (await f.view(rival)).body.match;
  assert.equal(awarded.ownershipPolicy, "first-claim");
  assert.deepEqual(awarded.landmarks[0].ownership, { status: "claimed", ownerTeamId: winner.toUpperCase() });
  assert.equal(awarded.discoveries.length, 1);
  assert.equal(awarded.rewardOffers.length, 1);
  const shield = { landmarkId: "L1", instanceId: "absent", actionId: "excluded-shield", expectedProtectedUntil: f.time(), fix: f.fix() };
  assert.equal((await f.action(winner, "activate-shield", shield)).body.error, "shield-unavailable");
  const deck = f.database(db => {
    const { payload } = db.prepare("SELECT payload FROM claim_team_rooms").get();
    return JSON.parse(payload).match.tacticalDeck;
  });
  assert.equal(deck.cards.length, 49);
  assert.ok(deck.cards.every(card => !["fog", "fragile-shield", "shield"].includes(card.cardType)));
  assert.equal(cancelled.lastAttemptCancellation.attemptId, attempts[rival]);
  assert.equal(cancelled.landmarks[0].cooldown, undefined);
  assert.equal(cancelled.discoveries.length, 0);
  assert.equal((await f.submit(winner, attempts[winner], "L1", "bridge", "submit-" + winner)).status, 200);
  assert.equal((await f.submit(rival, attempts[rival], "L1", "bridge", "submit-" + rival)).body.error, "landmark-claimed");
  const stored = f.database(db => db.prepare("SELECT attempt_id FROM claim_team_photos").all());
  assert.deepEqual(stored.map(row => row.attempt_id), [attempts[winner]]);
});

test("C12/C13 Claim backup restores a live attempt and factual photo outcome without photo bytes or sessions", async t => {
  const f = await fixture(t, { photo: true });
  for (const actor of ["a", "b", "c"]) assert.equal((await f.ready(actor)).status, 200);
  const begun = await f.begin();
  assert.equal(begun.status, 200);
  const deadline = begun.body.match.deadline;
  await f.discover("a");
  assert.equal(f.database(db => db.prepare("SELECT count(*) AS count FROM claim_team_photos").get().count), 1);
  const active = await f.start("b", "L2");
  assert.equal(active.status, 200);
  const before = (await f.view("b")).body.match.attempt;
  await f.recoverFromBackup();
  assert.equal((await f.view("a")).status, 401);
  for (const actor of ["a", "b", "host"]) {
    const { client, id } = f.accounts[actor];
    const session = await signInWithSandboxOtp(client, `${actor}@kelana.test`, actor);
    assert.equal(session.body.user.userId, id);
  }
  const restored = (await f.view("b")).body.match;
  assert.equal(restored.deadline, deadline);
  assert.deepEqual(restored.attempt, before);
  assert.equal(f.database(db => db.prepare("SELECT count(*) AS count FROM claim_team_photos").get().count), 0);
  f.at(deadline);
  const ended = (await f.view("a")).body.match;
  assert.equal(ended.ended, true);
  const history = await f.history("a");
  assert.equal(history.status, 200);
  assert.ok(history.body.events.some(event =>
    event.activity === "challenge" && event.kind === "succeeded" && event.landmarkId === "L1" && event.photoCount === 1));
});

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
  assert.equal((await stage("host", { speed: 4, manifest: { ...manifest, challenges: [
    { landmarkId: "L1", durationMs: minute, successProbability: 1.5 },
  ] } })).body.error, "invalid-tabletop-manifest");
  assert.equal((await stage("host", { speed: 4, manifest, seed: "client-seed" })).status, 400);
  assert.equal((await f.send("host", "create-claim-team-lobby", { roster })).body.error, "invalid-team-roster");
  const created = await stage("host", { speed: 4, manifest });
  assert.deepEqual(created.body.room, { mode, speed: 4, coreOnly: true, virtualGameplayAvailable: true });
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

test("C12/C13/D17 private Claim photo access, pre-submission notice, exact 24h real-time retention, backup exclusion, and erasure", async t => {
  const f = await fixture(t, { photo: true });
  for (const actor of ["a", "b", "c"]) await f.ready(actor);
  const deadline = (await f.begin()).body.match.deadline;
  const viewBefore = (await f.view("a")).body.match;
  assert.match(viewBefore.photoEvidenceNotice ?? "", /24 jam/);
  assert.match(viewBefore.photoEvidenceNotice ?? "", /penyelenggara/i);
  assert.match(viewBefore.photoEvidenceNotice ?? "", /EXIF/i);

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
  // Pre-game-end photo listing and reads are denied (409).
  const photoPath = `/api/rulebooks/claim-team/photos/${f.packId}/1/${attemptId}/0`;
  assert.equal((await f.send("a", "list-claim-team-photos")).status, 409);
  assert.equal((await f.accounts.a.client.get(photoPath)).status, 409);
  assert.equal((await f.accounts.b.client.get(`${api}/rooms/${f.packId}/photos/${attemptId}`)).status, 404);

  // End game at deadline: photo retained for exactly 24 real hours (deadline + 86_400_000 ms).
  const retentionMs = 24 * 60 * 60 * 1000;
  await f.restart(deadline);
  assert.equal(storedPhotos(), 1);

  // Authorized submitting team (a, a2) and current organizer (host) can list and read sanitized JPEG bytes with private, no-store.
  const aList = await f.send("a", "list-claim-team-photos");
  assert.equal(aList.status, 200);
  assert.equal(aList.body.photos.length, 1);
  assert.equal(aList.body.photos[0].attemptId, attemptId);
  assert.equal(aList.body.photos[0].teamId, "A");
  assert.equal(aList.body.photos[0].expiresAt, deadline + retentionMs);
  assert.equal((await f.send("a2", "list-claim-team-photos")).body.photos.length, 1);
  assert.equal((await f.send("host", "list-claim-team-photos")).body.photos.length, 1);

  for (const actor of ["a", "a2", "host"]) {
    const res = await fetch(`${f.origin}${photoPath}`, {
      headers: { cookie: [...f.accounts[actor].client.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ") },
    });
    assert.equal(res.status, 200, `${actor} must access post-game photo`);
    assert.equal(res.headers.get("content-type"), "image/jpeg");
    assert.match(res.headers.get("cache-control") ?? "", /private.*no-store/i);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf[0], 0xff);
    assert.equal(buf[1], 0xd8); // JPEG SOI magic (EXIF-stripped re-encoded JPEG, never raw PNG)
  }

  // Rival team (b, b2), outsider, and unauthenticated/logged-out callers are strictly denied.
  assert.deepEqual((await f.send("b", "list-claim-team-photos")).body.photos, []);
  assert.equal((await f.accounts.b.client.get(photoPath)).status, 403);
  assert.equal((await f.send("outsider", "list-claim-team-photos")).status, 404);
  assert.equal((await f.accounts.outsider.client.get(photoPath)).status, 404);
  assert.equal((await fetch(`${f.origin}${photoPath}`)).status, 401);
  // Logout revokes a2 immediately on the next photo read.
  await f.accounts.a2.client.post("/api/auth/logout", {});
  assert.equal((await f.accounts.a2.client.get(photoPath)).status, 401);

  // Encrypted SQLite backup (#365) excludes claim_team_photos while preserving factual history on restore.
  const backupDir = await mkdtemp(join(tmpdir(), "kelana-d17-backup-"));
  t.after(() => rm(backupDir, { recursive: true, force: true }));
  const archiveDir = join(backupDir, "archive");
  const restoredDb = join(backupDir, "restored.sqlite");
  await mkdir(archiveDir);
  const key = randomBytes(32);
  const revision = "d".repeat(40);
  const created = await createBackup({ database: f.databasePath, destination: archiveDir, key, revision, now: deadline + 1_000 });
  await restoreBackup({
    archive: join(archiveDir, created.archiveName),
    target: restoredDb,
    key,
    revision,
    confirm: restoredDb,
    now: deadline + 2_000,
  });
  const checkRestored = new DatabaseSync(restoredDb, { readOnly: true });
  assert.equal(checkRestored.prepare("SELECT count(*) AS total FROM claim_team_photos").get().total, 0);
  checkRestored.close();

  // Retention survives restart right before 24h real elapsed time, then purges at exact 24h boundary.
  await f.restart(deadline + retentionMs - 1);
  assert.equal(storedPhotos(), 1);
  assert.equal((await f.send("a", "list-claim-team-photos")).body.photos.length, 1);

  await f.restart(deadline + retentionMs);
  assert.equal(storedPhotos(), 0);
  assert.deepEqual((await f.send("a", "list-claim-team-photos")).body.photos, []);
  assert.equal((await f.accounts.a.client.get(photoPath)).status, 404);

  // Fail-closed orphan safeguard: a stale photo row without expires_wall_at on an ended room is purged on startup.
  const roomKeyRow = f.database(db => db.prepare("SELECT room_key FROM claim_team_rooms LIMIT 1").get());
  f.database(db => db.prepare(
    "INSERT INTO claim_team_photos (room_key, attempt_id, photo_index, team_id, landmark_id, bytes, submitted_wall_at, expires_wall_at) VALUES (?, ?, 0, 'A', 'L1', ?, ?, NULL)",
  ).run(roomKeyRow.room_key, "stale-orphan", Buffer.from([0xff, 0xd8, 0xff, 0xd9]), deadline - 1000));
  await f.restart(deadline + retentionMs + 1);
  assert.equal(storedPhotos(), 0);

  // Factual history survives byte purge completely intact and omits photo links/bytes.
  const events = (await f.history("b2", { activity: "challenge", teamId: "A" })).body.events;
  assert.equal(events.filter(event => event.kind === "succeeded").length, 1);
  assert.equal(events.find(event => event.kind === "succeeded").photoCount, 1);
  assert.doesNotMatch(JSON.stringify(events), /photoBase64|data:|\/photos\//);
  assert.equal((await f.view("a")).body.match.discoveries.length, 1);
});

test("D17 early photo erasure, room deletion cascade, and 24h real-time (not scaled game-time) retention", async t => {
  const f = await fixture(t, { photo: true });
  for (const actor of ["a", "b", "c"]) await f.ready(actor);
  const deadline = (await f.begin()).body.match.deadline;
  const attemptId = (await f.start("a")).body.attemptId;
  const sub = await f.accounts.a.client.post(`${api}/claim-team/${f.packId}/1/submit`, {
    attemptId, actionId: "photo-erase", fix: f.fix(), responses: [{ inputValue: "bridge" }, { photoBase64: png }],
  }, { connection: "close" });
  assert.equal(sub.status, 200);
  await f.restart(deadline);
  const storedPhotos = () => f.database(db => db.prepare("SELECT count(*) AS total FROM claim_team_photos").get().total);
  assert.equal(storedPhotos(), 1);

  // Rival cannot erase Team A's photo (403); submitting team member CAN erase it immediately while preserving history.
  assert.equal((await f.send("b", "delete-claim-team-photos", { teamId: "A" })).status, 403);
  assert.equal(storedPhotos(), 1);
  const erased = await f.send("a2", "delete-claim-team-photos");
  assert.equal(erased.status, 200);
  assert.equal(erased.body.deletedCount, 1);
  assert.equal(storedPhotos(), 0);
  assert.equal((await f.history("a", { activity: "challenge", teamId: "A" })).body.events.find(e => e.kind === "succeeded")?.photoCount, 1);

  // Verify room deletion cascades immediately to claim_team_photos and scaled 4× tabletop expiry uses real elapsed time.
  const ft = await tabletopFixture(t, { speed: 4, teams: ["A", "B"] });
  const tRoomKey = ft.database(db => db.prepare("SELECT room_key FROM claim_team_rooms LIMIT 1").get().room_key);
  ft.database(db => db.prepare(
    "INSERT INTO claim_team_photos (room_key, attempt_id, photo_index, team_id, landmark_id, bytes, submitted_wall_at, expires_wall_at) VALUES (?, 'att-4x', 0, 'A', 'L1', ?, ?, NULL)",
  ).run(tRoomKey, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), ft.anchor + 1000));
  // Advance 4× match to deadline: game duration = deadline - anchor, so real wall duration = (deadline - anchor) / 4.
  const endedWallAt = ft.anchor + Math.floor((ft.deadline - ft.anchor) / 4);
  ft.gameAt(ft.deadline);
  assert.equal((await ft.read("a")).match.ended, true);
  const stamped = ft.database(db => db.prepare("SELECT expires_wall_at FROM claim_team_photos WHERE attempt_id = 'att-4x'").get());
  assert.equal(stamped.expires_wall_at, endedWallAt + 24 * 60 * 60 * 1000);
  // 6 real hours after game end (= 24h in 4× game clock!) must NOT purge yet; 24 real hours DOES purge.
  ft.at(endedWallAt + 6 * 60 * 60 * 1000);
  assert.equal((await ft.send("a", "list-claim-team-photos")).body.photos.length, 1);
  // Deleting the room cascades immediately to claim_team_photos.
  ft.database(db => db.prepare("DELETE FROM claim_team_rooms WHERE room_key = ?").run(tRoomKey));
  assert.equal(ft.database(db => db.prepare("SELECT count(*) AS total FROM claim_team_photos").get().total), 0);
});

async function tabletopFixture(t, { speed = 2, teams = ["A", "B"], startAt = () => "L1", challenges = [], geography, links = [["L1", "L2"]] } = {}) {
  const f = await fixture(t, { stageReal: false, ...geography });
  const roomMode = "competitive-tabletop";
  const roster = f.roster.filter(team => teams.includes(team.teamId));
  const manifest = {
    starts: roster.map(({ teamId }) => ({ teamId, landmarkId: startAt(teamId) })),
    routes: links.map(([from, to]) => ({ from, to, path: [f.fix(from), f.fix(to)] })),
    challenges,
  };
  const send = (actor, type, extra) => f.send(actor, type, { roomMode, ...extra });
  const stage = await send("host", "create-claim-team-lobby", { speed, roster, manifest });
  assert.equal(stage.status, 200, JSON.stringify(stage.body));
  for (const actor of teams) await send(actor.toLowerCase(), "set-claim-team-ready", { ready: true });
  const anchor = f.time();
  const start = await send("host", "start-claim-team-match");
  assert.equal(start.status, 200, JSON.stringify(start.body));
  const act = (actor, type, extra) => send(actor, "claim-team-match-action", { action: { type, ...extra } });
  const read = async (actor) => (await send(actor, "read-claim-team-match")).body;
  return {
    ...f, act, read, send, sendReal: f.send, anchor, deadline: start.body.match.deadline,
    gameAt: gameTime => f.at(anchor + Math.ceil((gameTime - anchor) / speed)),
    restartGameAt: gameTime => f.restart(anchor + Math.ceil((gameTime - anchor) / speed)),
  };
}

test("C14 walking follows frozen route distance and reroutes from the middle across restart", async t => {
  const f = await tabletopFixture(t, { startAt: team => team === "A" ? "L1" : "L2" });
  const start = () => f.act("a", "start", { landmarkId: "L2", actionId: "start" });
  assert.equal((await start()).body.error, "outside-radius");
  assert.equal((await f.act("a2", "travel", { landmarkId: "L2", actionId: "member" })).status, 403);
  assert.equal((await f.act("a", "travel", { landmarkId: "bad", actionId: "unknown" })).body.error, "route-unavailable");
  assert.equal((await f.act("a", "travel", { landmarkId: "L2", actionId: "go", coordinates: f.fix("L2") })).status, 400);
  assert.equal((await f.act("a", "travel", { landmarkId: "L2", actionId: "go" })).status, 200);
  const trip = (await f.read("a2")).tabletop.movement.travel;
  assert.equal(trip.arrivesAt - trip.startedAt, Math.ceil(trip.distanceMeters / 0.00125));
  const midpoint = f.anchor + Math.floor((trip.arrivesAt - f.anchor) / 2);
  f.gameAt(midpoint);
  assert.equal((await start()).body.error, "outside-radius");
  const before = (await f.read("a")).tabletop.movement;
  assert.equal(before.atLandmarkId, null);
  assert.ok(before.travel.remainingMeters < trip.distanceMeters && before.travel.remainingMeters > 0);
  await f.restartGameAt(midpoint);
  assert.deepEqual((await f.read("a")).tabletop.movement, before);
  assert.equal((await f.act("a", "cancel-travel", { actionId: "stop" })).status, 200);
  const stopped = (await f.read("a")).tabletop.movement;
  assert.deepEqual(stopped.position, before.position);
  assert.equal(stopped.travel, null);
  assert.equal((await f.act("a", "cancel-travel", { actionId: "stop" })).status, 200);
  assert.equal((await f.act("a", "travel", { landmarkId: "L1", actionId: "reroute" })).status, 200);
  const back = (await f.read("a")).tabletop.movement.travel;
  assert.ok(back.distanceMeters > 0 && back.distanceMeters < trip.distanceMeters);
  f.gameAt(back.arrivesAt);
  assert.equal((await f.read("a")).tabletop.movement.atLandmarkId, "L1");
  assert.equal((await f.read("host")).tabletop.movement, null);
  assert.equal((await f.read("b")).tabletop.movement.atLandmarkId, "L2");
});

test("C14/C15 simultaneous sampled outcomes use accepted start order, preserve rewards, and share FIFO across restart", async t => {
  const durationMs = 4 * minute;
  const f = await tabletopFixture(t, { challenges: [{ landmarkId: "L1", durationMs, successProbability: 1 }] });
  const realRoster = f.roster.slice(0, 2);
  assert.equal((await f.sendReal("host", "create-claim-team-lobby", { roster: realRoster })).status, 200);
  await f.ready("a");
  await f.ready("b");
  await f.begin();
  const realB = (await f.start("b")).body.attemptId;
  const realA = (await f.start("a")).body.attemptId;
  const start = actor => f.act(actor, "start", { landmarkId: "L1", actionId: "sample" });
  const first = await start("b");
  const secondStart = await start("a");
  assert.equal(first.status, 200);
  assert.equal(secondStart.status, 200);
  assert.equal((await start("b")).body.attemptId, first.body.attemptId);
  let view = await f.read("a");
  assert.equal(view.match.attempt.deadline, f.anchor + durationMs);
  assert.equal(view.match.attempt.steps.length, 0);
  assert.doesNotMatch(JSON.stringify(view), /sampled|successProbability|Discovery-only|bridge/);
  assert.equal((await f.act("a", "submit", { attemptId: view.match.attempt.id, outcome: true })).status, 400);
  await f.restartGameAt(f.anchor + durationMs - 2);
  assert.equal((await f.read("b")).match.attempt.id, first.body.attemptId);
  assert.equal((await f.read("a")).match.discoveries.length, 0);
  f.gameAt(f.anchor + durationMs);
  view = await f.read("a");
  assert.equal(view.match.landmarks[0].ownership.ownerTeamId, "B");
  assert.equal(view.match.discoveries[0].ownership, "conditional-right");
  assert.equal((await f.read("b")).match.discoveries[0].ownership, "acquired");
  assert.equal((await f.submit("b", realB)).body.ownership, "acquired");
  assert.equal((await f.submit("a", realA)).body.ownership, view.match.discoveries[0].ownership);
  const equivalent = (await f.view("a")).body.match;
  assert.deepEqual(equivalent.standings, view.match.standings);
  assert.deepEqual(equivalent.discoveries[0].rewardEntitlement, view.match.discoveries[0].rewardEntitlement);
  const [fieldOffer] = equivalent.rewardOffers;
  assert.equal(fieldOffer.drawCount, view.match.rewardOffers[0].drawCount);
  const fieldSelection = { offerId: fieldOffer.id, actionId: "field-confirm", keep: [fieldOffer.cards[0].instanceId], replace: [] };
  assert.equal((await f.action("a2", "resolve-reward", fieldSelection)).status, 403);
  assert.equal((await f.action("a", "resolve-reward", fieldSelection)).status, 200);
  assert.deepEqual((await f.view("a")).body.match.hand, fieldOffer.cards);
  assert.equal((await f.view("a")).body.match.claimRight.status, "decision");
  const { id, decisionExpiresAt } = view.match.claimRight;
  assert.equal(decisionExpiresAt, f.anchor + durationMs + 30 * second);
  assert.equal((await f.act("a", "wait", { rightId: id, actionId: "wait" })).status, 200);
  assert.equal((await f.act("a", "travel", { landmarkId: "L2", actionId: "blocked-go" })).body.error, "team-busy");
  await f.restartGameAt(f.anchor + durationMs + 4 * minute);
  assert.deepEqual((await f.read("a")).match.claimRight.presence, { status: "verified" });
  f.gameAt(f.anchor + durationMs + 5 * minute);
  view = await f.read("a");
  assert.equal(view.match.lastClaimRightOutcome.reason, "acquired");
  assert.equal(view.match.landmarks[0].ownership.ownerTeamId, "A");
  assert.equal(view.match.discoveries[0].rewardEntitlement.effortMinutes, 4);
  assert.equal((await f.read("b")).match.discoveries.length, 1);
});

test("C14/C15 lock cancels an unfinished sample and rights while wrong answers and cutoff use core rules", async t => {
  const f = await tabletopFixture(t, { teams: ["A", "B", "C"], challenges: [
    { landmarkId: "L1", durationMs: minute, successProbability: 1 },
    { landmarkId: "L2", durationMs: minute, successProbability: 0 },
  ] });
  const start = (actor, landmarkId, actionId) => f.act(actor, "start", { landmarkId, actionId });
  await start("a", "L1", "own");
  await start("b", "L1", "right");
  f.gameAt(f.anchor + 2);
  await start("c", "L1", "unfinished");
  f.gameAt(f.anchor + minute);
  const b = await f.read("b");
  assert.ok(b.match.claimRight);
  assert.equal((await f.act("a", "permanent-lock", { landmarkId: "L1", actionId: "lock" })).status, 200);
  assert.equal((await f.read("b")).match.lastClaimRightOutcome.reason, "landmark-locked");
  f.gameAt(f.anchor + 2 * minute);
  const c = await f.read("c");
  assert.equal(c.match.lastAttemptCancellation.reason, "landmark-locked");
  assert.deepEqual(c.match.discoveries, []);
  assert.equal((await start("c", "L1", "no-retry")).body.error, "landmark-locked");
  await f.act("c", "travel", { landmarkId: "L2", actionId: "walk" });
  const travel = (await f.read("c")).tabletop.movement.travel;
  f.gameAt(travel.arrivesAt);
  await start("c", "L2", "wrong");
  const { deadline: attemptDeadline } = (await f.read("c")).match.attempt;
  f.gameAt(attemptDeadline);
  assert.deepEqual((await f.read("c")).match.landmarks[1].cooldown, { reason: "wrong-answer", until: attemptDeadline + 20 * minute });
  f.gameAt(f.deadline - minute);
  await start("c", "L2", "deadline-tie");
  f.gameAt(f.deadline);
  const finished = await f.read("c");
  assert.equal(finished.match.lastAttemptCancellation.reason, "game-ended");
  assert.equal(finished.match.result.endedAt, f.deadline);
  const history = (await f.send("host", "read-claim-team-history")).body;
  assert.equal(history.room.mode, "competitive-tabletop");
  assert.equal(history.events.filter(event => event.kind === "succeeded").length, 2);
  assert.ok(history.events.filter(event => event.kind === "succeeded").every(event => event.photoCount === 0));
  f.database(db => assert.equal(db.prepare("SELECT count(*) AS total FROM claim_team_photos").get().total, 0));
});

test("C14 speeds have identical game-time durations and seeded draws reproduce from saved order", async t => {
  const seed = "0123456789abcdef0123456789abcdef";
  const draws = Array.from({ length: 16 }, (_, i) => sampleTabletopChallenge(seed, i + 1, "L1", 9, { challenges: [] }));
  assert.ok(draws.some(draw => draw.success) && draws.some(draw => !draw.success));
  assert.deepEqual(draws.slice(8), Array.from({ length: 8 }, (_, i) => sampleTabletopChallenge(seed, i + 9, "L1", 9, { challenges: [] })));
  for (const speed of [1, 2, 4]) {
    const f = await tabletopFixture(t, { speed });
    await f.act("a", "start", { landmarkId: "L1", actionId: "default-tier" });
    assert.equal((await f.read("a")).match.attempt.deadline - f.anchor, 210_000);
    f.gameAt(f.anchor + 120_000);
    assert.equal(f.time() - f.anchor, 120_000 / speed);
    assert.equal((await f.read("a")).match.now - f.anchor, 120_000);
  }
});

test("C16/C25 durable deck backfill and restart keep team inventory private and tabletop sampling independent", async t => {
  const f = await tabletopFixture(t);
  function persisted(change) {
    return f.database(db => {
      const { payload } = db.prepare("SELECT payload FROM claim_team_rooms").get();
      const state = JSON.parse(payload);
      if (change) {
        change(state);
        db.prepare("UPDATE claim_team_rooms SET payload = ?, revision = revision + 1").run(JSON.stringify(state));
      }
      return state;
    });
  }
  const original = persisted(state => { delete state.match.tacticalDeck; });
  await f.restartGameAt(f.anchor + 2);
  assert.deepEqual((await f.read("a")).match.hand, []);
  const backfilled = persisted();
  assert.equal(backfilled.tabletop.seed, original.tabletop.seed);
  assert.equal(backfilled.match.deadline, original.match.deadline);
  assert.equal(backfilled.match.tacticalDeck.drawOrder.length, 60);
  const expectedSample = sampleTabletopChallenge(original.tabletop.seed, 1, "L1", 4, original.tabletop.manifest);
  const seeded = persisted(state => {
    const deck = createClaimTeamTacticalDeck(["A", "B"], state.match.tacticalDeck);
    const offer = deck.reserve("A", { reservationId: "private-fixture", count: 2 });
    assert.equal(deck.resolve("A", { reservationId: "private-fixture", keep: [offer.cards[0].instanceId], replace: [] }).ok, true);
    state.match.tacticalDeck = deck.snapshot();
  });
  const hand = createClaimTeamTacticalDeck(["A", "B"], seeded.match.tacticalDeck).hand("A");
  await f.restartGameAt(f.anchor + 4);
  assert.deepEqual((await f.read("a2")).match.hand, hand);
  assert.deepEqual((await f.read("b")).match.hand, []);
  assert.ok(!Object.hasOwn((await f.read("host")).match, "hand"));
  assert.equal((await f.send("outsider", "read-claim-team-match")).status, 404);
  assert.deepEqual(persisted().match.tacticalDeck, seeded.match.tacticalDeck);
  assert.equal((await f.act("a", "grant-card", { cardType: "shield" })).status, 400);
  assert.equal((await f.act("a", "play-card", { instanceId: hand[0].instanceId })).status, 400);
  const started = await f.act("a", "start", { landmarkId: "L1", actionId: "sample-independence" });
  assert.equal(started.status, 200);
  const runtime = persisted();
  const attempt = runtime.match.teams.find(team => team.id === "A").attempt;
  assert.deepEqual(attempt.sampled, { order: expectedSample.order, success: expectedSample.success });
  assert.equal(attempt.deadline - attempt.startedAt, expectedSample.durationMs);
  assert.deepEqual(runtime.match.tacticalDeck, seeded.match.tacticalDeck);
  const view = (await f.read("a")).match;
  assert.deepEqual(view.permanentLockToken, { status: "available" });
  assert.ok(!Object.hasOwn(view, "tacticalDeck"));
  assert.doesNotMatch(JSON.stringify(view), new RegExp(seeded.match.tacticalDeck.seed));
  f.gameAt(f.deadline);
  const history = (await f.send("a", "read-claim-team-history")).body;
  assert.ok(history.ok);
  assert.doesNotMatch(JSON.stringify(history), new RegExp(hand[0].instanceId));
});

test("C16/C25 overlapping virtual reward reservations survive scaled time, restart and concurrent confirmation", async t => {
  const f = await tabletopFixture(t, {
    speed: 4, geography: { secondOffset: 0.0001, efforts: [7, 6] },
    challenges: ["L1", "L2"].map(landmarkId => ({ landmarkId, durationMs: 4_000, successProbability: 1 })),
  });
  f.database(db => {
    const { payload } = db.prepare("SELECT payload FROM claim_team_rooms").get();
    const state = JSON.parse(payload);
    const deck = createClaimTeamTacticalDeck(["A", "B"], state.match.tacticalDeck);
    const reservationId = "test-hand";
    const { cards } = deck.reserve("A", { reservationId, count: 4 });
    assert.equal(deck.resolve("A", { reservationId, keep: cards.map(card => card.instanceId), replace: [] }).ok, true);
    state.match.tacticalDeck = deck.snapshot();
    db.prepare("UPDATE claim_team_rooms SET payload = ?, revision = revision + 1").run(JSON.stringify(state));
  });
  const start = (actor, landmarkId) => f.act(actor, "start", { landmarkId, actionId: `sample-${landmarkId}` });
  assert.equal((await start("a", "L1")).status, 200);
  assert.equal((await start("b", "L1")).status, 200);
  f.gameAt(f.anchor + 4_000);
  const [first] = (await f.read("a")).match.rewardOffers;
  const [rival] = (await f.read("b")).match.rewardOffers;
  assert.equal(first.expiresAt, first.issuedAt + 60_000);
  assert.ok(!rival.cards.some(card => first.cards.some(own => own.instanceId === card.instanceId)));
  assert.equal((await f.act("a", "travel", { landmarkId: "L2", actionId: "walk-with-reward" })).status, 200);
  const { arrivesAt } = (await f.read("a")).tabletop.movement.travel;
  assert.ok(arrivesAt < first.issuedAt + 32_000);
  f.gameAt(first.issuedAt + 32_000);
  assert.equal((await start("a", "L2")).status, 200);
  f.gameAt(first.issuedAt + 36_000);
  const both = (await f.read("a")).match.rewardOffers;
  const second = both[1];
  assert.deepEqual(both[0], first);
  assert.equal(second.expiresAt, first.issuedAt + 96_000);

  await f.restartGameAt(first.issuedAt + 40_000);
  const readOnly = (await f.read("a2")).match;
  assert.deepEqual(readOnly.rewardOffers, both);
  assert.deepEqual((await f.read("b")).match.rewardOffers, [rival]);
  assert.ok(!Object.hasOwn((await f.read("host")).match, "rewardOffers"));
  assert.equal((await f.send("outsider", "read-claim-team-match")).status, 404);
  const decide = (actor, offer, replace = []) => f.act(actor, "resolve-reward", {
    offerId: offer.id, actionId: `confirm-${offer.id}`, keep: [offer.cards[0].instanceId], replace,
  });
  assert.equal((await decide("a2", first)).status, 403);
  assert.equal((await decide("b", first)).body.error, "reward-unavailable");
  const replies = await Promise.all(both.map(offer => decide("a", offer)));
  assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 400]);
  const rejected = both[replies.findIndex(reply => reply.status === 400)];
  const accepted = both.find(offer => offer.id !== rejected.id);
  assert.equal(replies.find(reply => reply.status === 400).body.error, "hand-full");
  assert.equal((await f.read("a")).match.hand.length, 5);
  assert.equal((await decide("a", accepted)).status, 200);
  assert.equal((await decide("a", rejected, [readOnly.hand[0].instanceId])).status, 200);
  await f.restartGameAt(first.issuedAt + 60_000);
  assert.equal((await f.read("b")).match.rewardOffers[0].status, "expired");
  const finished = (await f.read("a")).match;
  assert.deepEqual(finished.rewardOffers.map(offer => offer.status), ["confirmed", "confirmed"]);
  assert.equal(finished.hand.length, 5);
  f.gameAt(f.deadline);
  const history = (await f.send("a", "read-claim-team-history")).body;
  for (const card of [...first.cards, ...second.cards, ...rival.cards]) {
    assert.ok(!JSON.stringify(history).includes(card.instanceId));
  }
});

function seedRewards(f, teamIds, seed = "a") {
  f.database(db => {
    const { payload } = db.prepare("SELECT payload FROM claim_team_rooms").get();
    const state = JSON.parse(payload);
    // Fix the draw order for synthetic rewards. Hands still start empty.
    state.match.tacticalDeck = createClaimTeamTacticalDeck(teamIds, undefined, seed.padStart(64, "0")).snapshot();
    db.prepare("UPDATE claim_team_rooms SET payload = ?, revision = revision + 1").run(JSON.stringify(state));
  });
}

test("C03 Shield uses real captain GPS through the private field transport", async t => {
  const f = await fixture(t, { efforts: [7, 4] });
  await f.ready("a");
  await f.ready("b");
  await f.ready("c");
  assert.equal((await f.begin()).status, 200);
  seedRewards(f, ["A", "B", "C"]);
  await f.discover("a");
  const { match } = (await f.view("a")).body;
  const [offer] = match.rewardOffers;
  const [shield] = offer.cards;
  assert.equal(shield.cardType, "shield");
  const keep = [shield.instanceId];
  assert.equal((await f.action("a", "resolve-reward", { offerId: offer.id, actionId: "keep", keep, replace: [] })).status, 200);
  const request = {
    instanceId: shield.instanceId, landmarkId: "L1", actionId: "shield", expectedProtectedUntil: match.landmarks[0].ownership.protectedUntil,
  };
  assert.equal((await f.action("a2", "activate-shield", { ...request, fix: f.fix() })).status, 403);
  assert.equal((await f.action("a", "activate-shield", { ...request, fix: f.fix("L2") })).body.error, "outside-radius");
  assert.equal((await f.action("a", "activate-shield", { ...request, fix: f.fix("L1", { virtual: true }) })).body.error, "invalid-request");
  assert.equal((await f.action("a", "activate-shield", { ...request, fix: f.fix() })).status, 200);
  const after = (await f.view("a")).body.match;
  assert.equal(after.landmarks[0].ownership.protectedUntil, request.expectedProtectedUntil + 120 * second);
  assert.deepEqual(after.hand, []);
});

test("C13/C17/C18 Shield serializes simultaneous activations and restores identical game-clock timing at 1×, 2× and 4×", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, geography: { efforts: [7, 4], secondOffset: 0.0001 },
      challenges: [{ landmarkId: "L1", durationMs: 4 * second, successProbability: 1 }],
    });
    seedRewards(f, ["A", "B"]);
    for (const actor of ["a", "b"]) {
      assert.equal((await f.act(actor, "start", { landmarkId: "L1", actionId: "discovery" })).status, 200);
    }
    const acquiredAt = f.anchor + 4 * second;
    f.gameAt(acquiredAt);
    const { match } = await f.read("a");
    const { id: rightId } = (await f.read("b")).match.claimRight;
    assert.equal((await f.act("b", "wait", { rightId, actionId: "wait" })).status, 200);
    const [offer] = match.rewardOffers;
    const keep = offer.cards.filter(card => card.cardType === "shield").map(card => card.instanceId);
    assert.equal(keep.length, 2);
    assert.equal((await f.act("a", "resolve-reward", { offerId: offer.id, actionId: "keep", keep, replace: [] })).status, 200);
    const expectedProtectedUntil = acquiredAt + 300 * second;
    const request = { landmarkId: "L1", instanceId: keep[0], actionId: "shield", expectedProtectedUntil };
    assert.equal((await f.act("a", "travel", { landmarkId: "L2", actionId: "walk" })).status, 200);
    assert.equal((await f.act("a", "activate-shield", { ...request, fix: f.fix() })).body.error, "invalid-request");
    assert.equal((await f.act("a", "activate-shield", request)).body.error, "outside-radius");
    const { arrivesAt } = (await f.read("a")).tabletop.movement.travel;
    f.gameAt(arrivesAt);
    assert.equal((await f.act("a", "travel", { landmarkId: "L1", actionId: "return" })).status, 200);
    f.gameAt(acquiredAt + 240 * second);
    const outcomes = await Promise.all([
      f.act("a", "activate-shield", request),
      f.act("a", "activate-shield", request),
      f.act("a", "activate-shield", { ...request, actionId: "race-other-instance", instanceId: keep[1] }),
    ]);
    assert.deepEqual(outcomes.map(reply => reply.status).sort(), [200, 400, 400]);
    const used = outcomes[2].status === 200 ? keep[1] : keep[0];
    const spare = keep.find(id => id !== used);
    const extended = acquiredAt + 420 * second;
    assert.equal((await f.read("a")).match.landmarks[0].ownership.protectedUntil, extended);
    assert.equal((await f.read("b")).match.claimRight.estimatedWaitMs, 180 * second);
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "A", memberId: f.accounts.a2.id })).status, 200);

    await f.restartGameAt(acquiredAt + 300 * second);
    const a = (await f.read("a2")).match;
    assert.deepEqual(a.hand.map(card => card.instanceId), [spare]);
    assert.equal(a.landmarks[0].ownership.protectedUntil, extended);
    assert.equal((await f.act("a", "activate-shield", request)).status, 403);
    assert.equal((await f.act("a2", "activate-shield", { ...request, actionId: "second", instanceId: spare, expectedProtectedUntil: extended })).body.error,
      "shield-already-used");
    assert.ok(!JSON.stringify(await f.read("b")).includes(spare));
    assert.ok(!JSON.stringify(await f.read("host")).includes(used));
    f.gameAt(extended);
    assert.equal((await f.read("b")).match.lastClaimRightOutcome.at, extended);
    assert.equal((await f.read("b")).match.landmarks[0].ownership.ownerTeamId, "B");
    f.gameAt(f.deadline);
    const history = (await f.send("b", "read-claim-team-history")).body.events;
    const [event, extra] = history.filter(fact => fact.kind === "protection-extended");
    assert.equal(extra, undefined);
    assert.equal(event.protectedUntil, extended);
    assert.ok(!JSON.stringify(history).includes(used));
  });
});

test("C13/C17/C19 Curse and Defense settle atomically across attackers, restart and all virtual speeds", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, teams: ["A", "B", "C"], geography: { efforts: [7, 4] },
      challenges: [{ landmarkId: "L1", durationMs: 4 * second, successProbability: 1 }],
    });
    seedRewards(f, ["A", "B", "C"], "12c4");
    for (const actor of ["a", "b", "c"]) {
      assert.equal((await f.act(actor, "start", { landmarkId: "L1", actionId: "discover" })).status, 200);
    }
    const receivedAt = f.anchor + 4 * second;
    f.gameAt(receivedAt);
    async function keep(actor, types) {
      const [{ cards, id }] = (await f.read(actor)).match.rewardOffers;
      const instances = types.map(type => cards.find(card => card.cardType === type).instanceId);
      assert.equal((await f.act(actor, "resolve-reward", { offerId: id, actionId: "keep", keep: instances, replace: [] })).status, 200);
      return instances;
    }
    const [fragileA, sacrificeA] = await keep("a", ["fragile-shield", "silent-hand"]);
    const [counter, safe] = await keep("b", ["counter", "safe-passage"]);
    const [fragileC, sacrificeC] = await keep("c", ["fragile-shield", "detour"]);
    const cast = (actor, fields) => f.act(actor, "activate-curse-card", fields);
    const attack = (instanceId, sacrificeId) => ({ actionId: "attack", instanceId, cardType: "fragile-shield", targetTeamId: "B", sacrificeId });
    const requestA = attack(fragileA, sacrificeA);
    const requestC = attack(fragileC, sacrificeC);
    assert.equal((await cast("a2", requestA)).status, 403);
    assert.equal((await cast("a", { ...requestA, cardType: "fortune" })).body.error, "invalid-request");
    const concurrent = await Promise.all([cast("a", requestA), cast("c", requestC), cast("a", requestA)]);
    assert.deepEqual(concurrent.map(reply => reply.status).sort(), [200, 400, 400]);
    const loser = concurrent[1].status === 200 ? ["a", requestA] : ["c", requestC];

    const before = (await f.read("b")).match;
    assert.equal(before.curse.active.expiresAt, receivedAt + 300 * second);
    const ownRight = before.claimRight;
    assert.equal((await f.read("a2")).match.curse.targets.length, 0);
    assert.ok(!Object.hasOwn((await f.read("host")).match, "curse"));
    assert.equal((await f.send("outsider", "read-claim-team-match")).status, 404);
    assert.ok(!JSON.stringify(await f.read("b")).includes(fragileA));
    f.gameAt(receivedAt + 10 * second);
    assert.equal((await f.act("b", "wait", { rightId: ownRight.id, actionId: "wait" })).status, 200);
    await f.restartGameAt(receivedAt + 120 * second);
    assert.equal((await f.read("b2")).match.curse.active.expiresAt, receivedAt + 300 * second);
    assert.equal((await f.read("b2")).match.claimRight.position, 1);
    const defense = { actionId: "counter", cardType: "counter", instanceId: counter };
    assert.equal((await cast("b2", defense)).status, 403);
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "B", memberId: f.accounts.b2.id })).status, 200);
    assert.equal((await cast("b", defense)).status, 403);
    assert.equal((await cast("b2", defense)).status, 200);
    assert.equal((await f.read("b2")).match.curse.immunityUntil, receivedAt + 1200 * second);

    const passage = { actionId: "safe", cardType: "safe-passage", instanceId: safe };
    f.gameAt(receivedAt + 1199 * second);
    assert.equal((await cast("b2", passage)).body.error, "curse-protected");
    f.gameAt(receivedAt + 1200 * second);
    assert.equal((await cast("b2", passage)).status, 200);
    assert.equal((await cast(...loser)).body.error, "curse-protected");
    await f.restartGameAt(receivedAt + 1300 * second);
    assert.equal((await f.read("b2")).match.curse.safePassageUntil, receivedAt + 1500 * second);
    f.gameAt(receivedAt + 1500 * second);
    assert.equal((await cast(...loser)).status, 200);
    f.gameAt(f.deadline);
    const history = (await f.send("b2", "read-claim-team-history", { activity: "tactical", teamId: "B" })).body.events;
    assert.deepEqual(history.filter(event => event.kind === "ended").map(event => [event.cardType, event.outcome, event.at]), [
      ["fragile-shield", "countered", receivedAt + 120 * second],
      ["safe-passage", "expired", receivedAt + 1500 * second],
      ["fragile-shield", "expired", receivedAt + 1800 * second],
    ]);
    for (const id of [fragileA, fragileC, sacrificeA, sacrificeC, counter, safe]) assert.ok(!JSON.stringify(history).includes(id));
  });
});

test("C17/C19 field transport accepts the same non-location cards without GPS", async t => {
  const f = await fixture(t, { efforts: [7, 4] });
  for (const actor of ["a", "b", "c"]) await f.ready(actor);
  assert.equal((await f.begin()).status, 200);
  seedRewards(f, ["A", "B", "C"], "12c4");
  await f.discover("a");
  await f.discover("b");
  async function keep(actor, types) {
    const [offer] = (await f.view(actor)).body.match.rewardOffers;
    const ids = types.map(type => offer.cards.find(card => card.cardType === type).instanceId);
    assert.equal((await f.action(actor, "resolve-reward", { offerId: offer.id, actionId: "keep", keep: ids, replace: [] })).status, 200);
    return ids;
  }
  const [fragile, payment] = await keep("a", ["fragile-shield", "silent-hand"]);
  const [counter] = await keep("b", ["counter"]);
  const request = { actionId: "curse", instanceId: fragile, sacrificeId: payment, cardType: "fragile-shield", targetTeamId: "B" };
  assert.equal((await f.action("a", "activate-curse-card", { ...request, fix: f.fix() })).body.error, "invalid-request");
  assert.equal((await f.action("a", "activate-curse-card", request)).status, 200);
  assert.equal((await f.action("b", "activate-curse-card", { actionId: "counter", cardType: "counter", instanceId: counter })).status, 200);
  const { match } = (await f.view("b")).body;
  assert.equal(match.curse.active, null);
  assert.equal(match.curse.immunityUntil, f.time() + 1200 * second);
  assert.equal(match.claimRight.status, "decision");
});

function seedDetourHand(f, preset) {
  return f.database(db => {
    const { payload } = db.prepare("SELECT payload FROM claim_team_rooms").get();
    const state = JSON.parse(payload);
    const deck = createClaimTeamTacticalDeck(["A", "B", "C"], state.match.tacticalDeck, undefined, preset);
    const reservationId = "test-detour";
    const { cards } = deck.reserve("A", { reservationId, count: 60 });
    const played = cards.find(card => card.cardType === "detour");
    const sacrifices = cards.filter(card => card.cardType !== "detour" && card.cardType !== "sacrifice-master").slice(0, 2);
    assert.equal(deck.resolve("A", { reservationId, keep: [played, ...sacrifices].map(card => card.instanceId), replace: [] }).ok, true);
    state.match.tacticalDeck = deck.snapshot();
    db.prepare("UPDATE claim_team_rooms SET payload = ?, revision = revision + 1").run(JSON.stringify(state));
    return { actionId: "detour", cardType: "detour", targetTeamId: "B", instanceId: played.instanceId,
      sacrificeIds: sacrifices.map(card => card.instanceId) };
  });
}

test("J03 Detour targets only available landmarks in a first-claim room with the reduced deck", async t => {
  const preset = "no-fog-or-shields";
  const f = await fixture(t, { ownershipPolicy: "first-claim", tacticalDeckPreset: preset, extraOffsets: [0.003] });
  for (const actor of ["a", "b", "c"]) assert.equal((await f.ready(actor)).status, 200);
  assert.equal((await f.begin()).status, 200);
  const request = seedDetourHand(f, preset);
  await f.discover("c", "L1");
  const view = async () => (await f.view("a")).body.match;
  const before = await view();
  assert.deepEqual(before.curse.targets.find(target => target.teamId === "B").detourLandmarkIds, ["L2", "L3"]);
  const rejected = await f.action("a", "activate-curse-card", { ...request, landmarkId: "L1" });
  assert.equal(rejected.body.error, "detour-target-unavailable");
  assert.deepEqual((await view()).hand, before.hand);
  assert.equal((await f.action("a", "activate-curse-card", { ...request, landmarkId: "L2" })).status, 200);
});

test("D10.2 Detour rejects an unreachable target or a reachable target with only unreachable alternatives", async t => {
  const f = await tabletopFixture(t, {
    teams: ["A", "B", "C"], geography: { extraOffsets: [0.003] },
    challenges: [{ landmarkId: "L1", durationMs: 12 * second, successProbability: 1 }],
  });
  const request = seedDetourHand(f);
  const projected = async () => (await f.read("a")).match.curse.targets.find(target => target.teamId === "B").detourLandmarkIds;
  assert.deepEqual(await projected(), ["L1", "L2"]);
  const invalidTarget = await f.act("a", "activate-curse-card", { ...request, landmarkId: "L3" });
  assert.equal(invalidTarget.body.error, "detour-target-unavailable");
  assert.equal((await f.act("b", "start", { landmarkId: "L1", actionId: "busy" })).status, 200);
  assert.deepEqual(await projected(), []);
  const noAlternative = await f.act("a", "activate-curse-card", { ...request, landmarkId: "L2" });
  assert.equal(noAlternative.body.error, invalidTarget.body.error);
  assert.equal((await f.read("a")).match.hand.length, 3);
});

test("D10.1/D10.2 Detour uses frozen routes and restores a preserved active attempt at 1×, 2× and 4×", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, teams: ["A", "B", "C"], geography: { extraOffsets: [0.003, 0.004] },
      challenges: [{ landmarkId: "L1", durationMs: 12 * second, successProbability: 1 }],
      links: [["L1", "L2"], ["L2", "L3"]],
    });
    const request = { ...seedDetourHand(f), landmarkId: "L2" };
    assert.equal((await f.act("b", "start", { landmarkId: "L1", actionId: "busy" })).status, 200);
    f.gameAt(f.anchor + 4 * second);
    const before = await f.read("b");
    assert.deepEqual((await f.read("a")).match.curse.targets.find(target => target.teamId === "B").detourLandmarkIds, ["L2", "L3"]);
    assert.deepEqual((await f.read("a2")).match.curse.targets, []);
    assert.equal((await f.act("a", "activate-curse-card", { ...request, landmarkId: "L4" })).body.error, "detour-target-unavailable");
    assert.equal((await f.act("a", "activate-curse-card", { ...request, sacrificeIds: [request.sacrificeIds[0]] })).body.error,
      "invalid-payment");
    const replies = await Promise.all([
      f.act("a", "activate-curse-card", request), f.act("a", "activate-curse-card", request),
    ]);
    assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 400]);
    await f.restartGameAt(f.anchor + 8 * second);
    const active = await f.read("b2");
    assert.equal(active.match.curse.active.expiresAt, f.anchor + 304 * second);
    assert.equal(active.match.curse.active.landmarkId, "L2");
    assert.deepEqual(active.match.attempt, before.match.attempt);
    assert.deepEqual(active.tabletop.movement, before.tabletop.movement);
    assert.equal((await f.read("c")).match.landmarks.find(point => point.id === "L2").eligibility, "available");
    assert.ok(!JSON.stringify(active).includes(request.instanceId));
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "B", memberId: f.accounts.b2.id })).status, 200);
    f.gameAt(f.anchor + 12 * second);
    const after = await f.read("b2");
    assert.equal(after.match.curse.active, null);
    assert.equal(after.match.curse.immunityUntil, f.anchor + 1204 * second);
    assert.equal(after.match.rewardOffers[0].landmarkId, "L1");
    assert.equal(after.match.discoveries[0].discoveredAt, f.anchor + 12 * second);
    f.gameAt(f.deadline);
    const history = (await f.send("b2", "read-claim-team-history", { activity: "tactical", teamId: "B" })).body.events;
    assert.deepEqual(history.map(event => [event.kind, event.at, event.landmarkId]), [
      ["activated", f.anchor + 4 * second, "L2"], ["ended", f.anchor + 12 * second, "L2"],
    ]);
    assert.equal(history[1].outcome, "discovered-elsewhere");
  });
});

function seedTacticalHands(f, cardTypesByTeam) {
  return f.database(db => {
    const { payload } = db.prepare("SELECT payload FROM claim_team_rooms").get();
    const state = JSON.parse(payload);
    const deck = createClaimTeamTacticalDeck(["A", "B", "C"], state.match.tacticalDeck);
    const hands = {};
    for (const [teamId, types] of Object.entries(cardTypesByTeam)) {
      const reservationId = `test-hand-${teamId}`;
      const { cards } = deck.reserve(teamId, { reservationId, count: 60 });
      const kept = new Set();
      for (const type of types) {
        const card = cards.find(card => card.cardType === type && !kept.has(card.instanceId));
        assert.ok(card, `missing ${type}`);
        kept.add(card.instanceId);
      }
      hands[teamId] = [...kept];
      assert.equal(deck.resolve(teamId, { reservationId, keep: hands[teamId], replace: [] }).ok, true);
    }
    state.match.tacticalDeck = deck.snapshot();
    db.prepare("UPDATE claim_team_rooms SET payload = ?, revision = revision + 1").run(JSON.stringify(state));
    return hands;
  });
}

async function watchTeamRevisions(f, actor, signal) {
  const cookie = [...f.accounts[actor].client.cookies].map(([key, value]) => `${key}=${value}`).join("; ");
  const url = `${f.origin}/api/rulebooks/claim-team/tabletop/${f.packId}/1/events`;
  const reply = await fetch(url, { headers: { cookie }, signal });
  assert.equal(reply.status, 200);
  assert.match(reply.headers.get("cache-control"), /no-store/);
  const reader = reply.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  return async revision => {
    while (true) {
      const separator = pending.indexOf("\n\n");
      if (separator < 0) {
        const chunk = await reader.read();
        assert.equal(chunk.done, false);
        pending += decoder.decode(chunk.value, { stream: true });
        continue;
      }
      const event = pending.slice(0, separator);
      pending = pending.slice(separator + 2);
      const data = event.split("\n").find(line => line.startsWith("data: "));
      if (!data) continue;
      const payload = JSON.parse(data.slice(6));
      assert.deepEqual(Object.keys(payload), ["revision"]);
      if (revision === undefined || payload.revision >= revision) return payload;
    }
  };
}

test("C13/C20 Fog and Memory protect API, SSE-derived reads and reconnect at 1×, 2× and 4×", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, teams: ["A", "B", "C"], startAt: team => team === "C" ? "L2" : "L1",
      geography: { efforts: [7, 5], secondOffset: 0.0001, extraOffsets: [0.0002] },
      links: [["L1", "L2"], ["L2", "L3"]],
      challenges: ["L1", "L2"].map(landmarkId => ({ landmarkId, durationMs: 4 * second, successProbability: 1 })),
    });
    const { A: [fog, memory, first, secondPayment] } = seedTacticalHands(f, { A: ["fog", "memory", "shield", "counter"] });
    const start = (actor, landmarkId) => f.act(actor, "start", { landmarkId, actionId: "start-" + landmarkId });
    assert.equal((await start("a", "L1")).status, 200);
    assert.equal((await start("c", "L2")).status, 200);
    const receivedAt = f.anchor + 4 * second;
    f.gameAt(receivedAt);
    const startedB = await start("b", "L1");
    assert.equal(startedB.status, 200);
    assert.equal((await f.act("c", "travel", { landmarkId: "L1", actionId: "walk" })).status, 200);
    const prior = await f.read("c2");
    const cast = (cardType, targetTeamId, instanceId, sacrificeId) => f.act("a", "activate-curse-card", {
      cardType, targetTeamId, instanceId, sacrificeId, actionId: cardType,
    });
    const controller = new AbortController();
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      const [bRevision, cRevision] = await Promise.all(["b2", "c2"].map(actor => watchTeamRevisions(f, actor, signal)));
      await Promise.all([bRevision(), cRevision()]);
      const fogged = await cast("fog", "B", fog, first);
      const forgotten = await cast("memory", "C", memory, secondPayment);
      assert.equal(fogged.status, 200);
      assert.equal(forgotten.status, 200);
      for (const action of [fogged.body, forgotten.body]) assert.doesNotMatch(JSON.stringify(action), /ownerTeamId|effortMinutes|manifest|drawLimit/);
      await bRevision(fogged.body.revision);
      await cRevision(forgotten.body.revision);
    } finally {
      controller.abort();
    }
    const point = (state, id) => state.match.landmarks.find(landmark => landmark.id === id);
    const restrictedB = await f.read("b2");
    const restrictedC = await f.read("c2");
    const organizer = await f.read("host");
    assert.deepEqual(restrictedB.match.attempt.id, startedB.body.attemptId);
    assert.deepEqual(restrictedB.match.standings, organizer.match.standings);
    assert.doesNotMatch(JSON.stringify(restrictedB), /ownerTeamId/);
    assert.deepEqual(point(restrictedB, "L1").ownership, { status: "protected", protectedUntil: f.anchor + 304 * second, ownerIdentity: "hidden" });
    assert.equal(point(restrictedC, "L1").ownership.ownerTeamId, "A");
    assert.equal(point(restrictedC, "L2").effortMinutes, 5);
    for (const id of ["L1", "L3"]) {
      assert.ok(!Object.hasOwn(point(restrictedC, id), "effortMinutes"));
      assert.ok(!Object.hasOwn(point(restrictedC, id), "drawLimit"));
    }
    assert.deepEqual(restrictedC.tabletop, prior.tabletop);
    assert.deepEqual(restrictedC.match.rewardOffers, prior.match.rewardOffers);
    assert.equal(point(await f.read("a"), "L1").effortMinutes, 7);
    assert.equal(point(organizer, "L1").ownership.ownerTeamId, "A");
    assert.deepEqual(Object.keys(restrictedC.tabletop.map.landmarks[0]).sort(), ["id", "latitude", "longitude", "name"]);
    assert.doesNotMatch(JSON.stringify(restrictedC.tabletop), /manifest|seed|effortMinutes|successProbability/);
    assert.equal((await f.send("outsider", "read-claim-team-match")).status, 404);
    const writer = await f.accounts.c2.client.get("/api/rulebooks?role=writer");
    assert.ok(!writer.body.versions.some(version => version.packId === f.packId));
    assert.match((await f.send("c2", "read-claim-team-match")).headers.get("cache-control"), /no-store/);

    f.gameAt(f.anchor + 8 * second);
    const { id: rightId } = (await f.read("b")).match.claimRight;
    const wait = await f.act("b", "wait", { rightId, actionId: "wait" });
    assert.equal(wait.status, 200);
    assert.doesNotMatch(JSON.stringify(wait.body), /ownerTeamId/);
    await f.restartGameAt(f.anchor + 20 * second);
    assert.equal((await f.read("b")).match.curse.active.expiresAt, receivedAt + 480 * second);
    assert.equal((await f.read("c2")).match.curse.active.expiresAt, receivedAt + 360 * second);
    assert.equal((await start("c", "L1")).status, 200);
    const activeC = await f.read("c");
    assert.equal(activeC.match.attempt.deadline, f.anchor + 24 * second);
    assert.ok(!Object.hasOwn(point(activeC, "L1"), "effortMinutes"));
    f.gameAt(f.anchor + 24 * second);
    const discovery = await f.read("c");
    assert.equal(point(discovery, "L1").effortMinutes, 7);
    assert.deepEqual(discovery.match.rewardOffers.find(offer => offer.landmarkId === "L1").drawLimit, 3);

    f.gameAt(f.anchor + 304 * second);
    assert.equal(point(await f.read("c"), "L1").ownership.ownerTeamId, "B");
    assert.equal(point(await f.read("b2"), "L1").ownership.ownerIdentity, "hidden");
    f.gameAt(receivedAt + 360 * second - speed);
    assert.ok(!Object.hasOwn(point(await f.read("c2"), "L3"), "effortMinutes"));
    f.gameAt(receivedAt + 360 * second);
    assert.equal(point(await f.read("c2"), "L3").effortMinutes, 5);
    f.gameAt(receivedAt + 480 * second - speed);
    assert.equal(point(await f.read("b2"), "L1").ownership.ownerIdentity, "hidden");
    f.gameAt(receivedAt + 480 * second);
    assert.deepEqual(point(await f.read("b2"), "L1").ownership, point(await f.read("host"), "L1").ownership);
    f.gameAt(f.deadline);
    const history = (await f.send("b2", "read-claim-team-history")).body.events;
    assert.ok(history.some(event => event.kind === "acquired" && event.teamId === "B" && event.landmarkId === "L1"));
    assert.ok(history.some(event => event.cardType === "fog" && event.outcome === "expired" && event.at === receivedAt + 480 * second));
    assert.doesNotMatch(JSON.stringify(history), new RegExp(fog + "|" + memory));
  });
});

test("C13/C17/C20 Open Hand projects live type counts to both opponents across restart and SSE at every speed", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, teams: ["A", "B", "C"], geography: { efforts: [7, 5], secondOffset: 0.0001 },
      challenges: ["L1", "L2"].map(landmarkId => ({ landmarkId, durationMs: 4 * second, successProbability: 1 })),
    });
    const { A: [instanceId, sacrificeId], B: [shield, secondShield, counter, spareCounter, passage] } = seedTacticalHands(f, {
      A: ["open-hand", "fog"], B: ["shield", "shield", "counter", "counter", "safe-passage"],
    });
    const action = { cardType: "open-hand", actionId: "reveal", instanceId, sacrificeId, targetTeamId: "B" };
    const read = async actor => (await f.read(actor)).match.revealedOpponentHands;
    const entry = (cardType, count = 1) => ({ cardType, count });
    const revealed = cards => [{ teamId: "B", cards }];
    const startingHand = [entry("counter", 2), entry("safe-passage"), entry("shield", 2)];
    function withChange(cards, addedType, removedType) {
      const affected = new Set([...cards.map(card => card.cardType), addedType]);
      return [...affected].sort().flatMap(type => {
        const before = cards.find(card => card.cardType === type)?.count ?? 0;
        const count = before + Number(type === addedType) - Number(type === removedType);
        return count ? [entry(type, count)] : [];
      });
    }
    assert.deepEqual(await read("c"), []);
    assert.equal((await f.act("b", "start", { landmarkId: "L1", actionId: "earn" })).status, 200);
    const activatedAt = f.anchor + 4 * second;
    const endsAt = activatedAt + 240 * second;
    f.gameAt(activatedAt);
    const [offer] = (await f.read("b")).match.rewardOffers;
    const [kept] = offer.cards;
    assert.equal((await f.act("a2", "activate-curse-card", action)).status, 403);
    assert.equal((await f.act("a", "activate-curse-card", { ...action, sacrificeId: instanceId })).body.error, "invalid-payment");
    const controller = new AbortController();
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      const [first, secondOpponent] = await Promise.all(["a2", "c2"].map(actor => watchTeamRevisions(f, actor, signal)));
      await Promise.all([first(), secondOpponent()]);
      const replies = await Promise.all([f.act("a", "activate-curse-card", action), f.act("a", "activate-curse-card", action)]);
      assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 400]);
      const { revision } = replies.find(reply => reply.status === 200).body;
      await Promise.all([first(revision), secondOpponent(revision)]);
      for (const actor of ["a2", "c2"]) {
        const { match } = await f.read(actor);
        assert.deepEqual(match.revealedOpponentHands, revealed(startingHand));
        for (const id of [shield, secondShield, counter, spareCounter, passage, ...offer.cards.map(card => card.instanceId)]) {
          assert.ok(!JSON.stringify(match).includes(id));
        }
        assert.equal(match.rewardOffers.length, 0);
      }
      assert.deepEqual(await read("b2"), []);
      assert.equal((await f.read("b2")).match.hand.length, 5);
      assert.equal((await f.read("b2")).match.curse.active.expiresAt, endsAt);
      assert.equal(await read("host"), undefined);
      assert.equal((await f.send("outsider", "read-claim-team-match")).status, 404);
      assert.match((await f.send("c2", "read-claim-team-match")).headers.get("cache-control"), /no-store/);

      const protectedUntil = (await f.read("b")).match.landmarks[0].ownership.protectedUntil;
      const shielded = await f.act("b", "activate-shield", { instanceId: shield, landmarkId: "L1", actionId: "shield", expectedProtectedUntil: protectedUntil });
      assert.equal(shielded.status, 200);
      await Promise.all([first(shielded.body.revision), secondOpponent(shielded.body.revision)]);
      const afterShield = [entry("counter", 2), entry("safe-passage"), entry("shield")];
      assert.deepEqual(await read("a2"), revealed(afterShield));
      assert.deepEqual(await read("c2"), revealed(afterShield));

      const selection = { offerId: offer.id, actionId: "keep", keep: [kept.instanceId], replace: [] };
      const chosen = await f.act("b", "resolve-reward", selection);
      assert.equal(chosen.status, 200);
      await Promise.all([first(chosen.body.revision), secondOpponent(chosen.body.revision)]);
      const added = withChange(afterShield, kept.cardType);
      assert.deepEqual(await read("a2"), revealed(added));
      assert.deepEqual(await read("c2"), revealed(added));

      // Another earned choice at capacity replaces a held card, updating only the live summary.
      assert.equal((await f.act("b", "travel", { landmarkId: "L2", actionId: "walk" })).status, 200);
      f.gameAt((await f.read("b")).tabletop.movement.travel.arrivesAt);
      assert.equal((await f.act("b", "start", { landmarkId: "L2", actionId: "earn-again" })).status, 200);
      f.gameAt((await f.read("b")).match.attempt.deadline);
      const another = (await f.read("b")).match.rewardOffers.find(item => item.landmarkId === "L2");
      const candidate = another.cards[0];
      const replacement = await f.act("b", "resolve-reward", {
        offerId: another.id, actionId: "replace", keep: [candidate.instanceId], replace: [passage],
      });
      assert.equal(replacement.status, 200);
      await Promise.all([first(replacement.body.revision), secondOpponent(replacement.body.revision)]);
      const replaced = withChange(added, candidate.cardType, "safe-passage");
      assert.deepEqual(await read("a2"), revealed(replaced));
      assert.deepEqual(await read("c2"), revealed(replaced));
    } finally {
      controller.abort();
    }
    const beforeRestart = await read("c2");
    await f.restartGameAt((await f.read("b")).match.now + 8 * second);
    assert.deepEqual(await read("c2"), beforeRestart);
    assert.deepEqual(await read("a2"), beforeRestart);
    assert.equal((await f.read("b2")).match.curse.active.expiresAt, endsAt);
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "B", memberId: f.accounts.b2.id })).status, 200);
    const counterAction = { instanceId: counter, cardType: "counter", actionId: "counter" };
    assert.equal((await f.act("b", "activate-curse-card", counterAction)).status, 403);
    f.gameAt(endsAt - speed);
    assert.equal((await read("a2")).length, 1);
    assert.equal((await read("c2")).length, 1);
    if (speed === 2) assert.equal((await f.act("b2", "activate-curse-card", counterAction)).status, 200);
    else f.gameAt(endsAt);
    assert.deepEqual(await read("a2"), []);
    assert.deepEqual(await read("c2"), []);
    assert.equal((await f.read("b2")).match.curse.immunityUntil, activatedAt + 20 * minute);
    f.gameAt(f.deadline);
    const history = (await f.send("c2", "read-claim-team-history", { activity: "tactical" })).body.events;
    const openHand = history.filter(event => event.cardType === "open-hand");
    assert.deepEqual(openHand.map(event => event.kind), ["activated", "ended"]);
    assert.equal(openHand[1].outcome, speed === 2 ? "countered" : "expired");
    assert.equal(openHand[1].at, speed === 2 ? endsAt - speed : endsAt);
    assert.doesNotMatch(JSON.stringify(history), /instanceId|sacrificeId|revealedOpponentHands|cards/);
    assert.deepEqual(await read("c2"), []);
  });
});

test("C05/C13/C17/C21 Second Chance clears only its team's current cooldown once across duplicates and recovery", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, teams: ["A", "B", "C"],
      challenges: [{ landmarkId: "L1", durationMs: 4 * second, successProbability: 0 }],
    });
    const { A: [instanceId, spare] } = seedTacticalHands(f, { A: ["second-chance", "second-chance"] });
    const start = (actor, actionId) => f.act(actor, "start", { landmarkId: "L1", actionId });
    for (const actor of ["a", "b"]) assert.equal((await start(actor, "fail")).status, 200);
    const failedAt = f.anchor + 4 * second;
    f.gameAt(failedAt);
    const { match } = await f.read("a");
    const point = view => view.match.landmarks.find(item => item.id === "L1");
    const before = point({ match });
    assert.equal(before.canRequestSecondChance, true);
    assert.equal(point(await f.read("a2")).canRequestSecondChance, false);
    const input = { instanceId, actionId: "use", landmarkId: before.id, expectedCooldownUntil: before.cooldown.until };
    const activate = (actor, fields = input) => f.act(actor, "activate-second-chance", fields);
    assert.equal((await activate("outsider")).status, 404);
    assert.equal((await activate("a2")).status, 403);
    assert.equal((await activate("b")).body.error, "card-unavailable");
    assert.equal((await activate("a", { ...input, expectedCooldownUntil: input.expectedCooldownUntil - 1 })).body.error, "cooldown-changed");
    const both = await Promise.all([activate("a"), activate("a")]);
    assert.deepEqual(both.map(item => item.status).sort(), [200, 400]);
    const cleared = await f.read("a");
    assert.equal(point(cleared).cooldown, undefined);
    assert.equal(point(cleared).eligibility, "available");
    assert.deepEqual(point(await f.read("b")).cooldown, before.cooldown);
    assert.equal(point(await f.read("c")).cooldown, undefined);
    assert.deepEqual(cleared.match.hand.map(card => card.instanceId), [spare]);
    assert.deepEqual(cleared.match.rewardOffers, match.rewardOffers);
    assert.deepEqual(cleared.match.standings, match.standings);
    assert.equal(cleared.match.deadline, f.deadline);
    assert.equal(cleared.match.attempt, null);

    await f.restartGameAt(failedAt + 4 * second);
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "A", memberId: f.accounts.a2.id })).status, 200);
    assert.equal((await start("a", "retry")).status, 403);
    assert.equal((await start("a2", "retry")).status, 200);
    f.gameAt(failedAt + 8 * second);
    const failedAgain = await f.read("a2");
    const cooldown = point(failedAgain).cooldown;
    assert.ok(cooldown.until > input.expectedCooldownUntil);
    assert.equal(point(failedAgain).canRequestSecondChance, false);
    const secondUse = await activate("a2", { ...input, instanceId: spare, actionId: "use-again", expectedCooldownUntil: cooldown.until });
    assert.equal(secondUse.body.error, "second-chance-already-used");
    assert.deepEqual((await f.read("a2")).match.hand.map(card => card.instanceId), [spare]);
    f.gameAt(f.deadline);
    const history = (await f.send("a2", "read-claim-team-history", { activity: "tactical" })).body.events;
    assert.deepEqual(history.map(({ sequence, ...event }) => event), [{
      activity: "tactical", kind: "activated", teamId: "A", cardType: "second-chance", landmarkId: "L1", at: failedAt,
    }]);
  });
});

test("C02/C03/C13/C22 live captain positions expire and honor Undercover and captain transfer", async t => {
  const f = await fixture(t);
  for (const actor of ["a", "b", "c"]) assert.equal((await f.ready(actor)).status, 200);
  assert.equal((await f.begin()).status, 200);
  const { A: [instanceId] } = seedTacticalHands(f, { A: ["undercover"] });
  const share = (actor, fix = f.fix()) => f.send(actor, "share-claim-captain-position", { fix });
  const positions = async actor => (await f.view(actor)).body.captainPositions;
  const { latitude, longitude } = f.fix();
  const expected = [{ teamId: "A", latitude, longitude }];
  assert.equal((await share("a2")).status, 403);
  assert.equal((await share("a")).status, 200);
  assert.deepEqual(await positions("b2"), expected);

  const activatedAt = f.time();
  assert.equal((await f.action("a", "activate-espionage-card", {
    actionId: "hide-position", cardType: "undercover", instanceId,
  })).status, 200);
  assert.equal((await share("a")).status, 200);
  assert.deepEqual(await positions("b2"), []);
  assert.deepEqual(await positions("a2"), expected);
  assert.deepEqual(await positions("host"), expected);
  assert.equal((await f.view("outsider")).status, 404);

  f.at(activatedAt + 5 * minute);
  assert.equal((await share("a")).status, 200);
  assert.deepEqual(await positions("b2"), expected);
  f.at(f.time() + 15 * second);
  assert.deepEqual(await positions("b2"), []);
  assert.equal((await share("a")).status, 200);
  assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "A", memberId: f.accounts.a2.id })).status, 200);
  assert.deepEqual(await positions("b2"), []);
  assert.equal((await share("a")).status, 403);
  assert.equal((await share("a2")).status, 200);
  assert.deepEqual(await positions("b2"), expected);

  assert.equal((await f.send("host", "finish-claim-team-match")).status, 200);
  assert.equal((await share("a2")).status, 409);
  assert.deepEqual(await positions("b2"), []);
});

test("C13/C19/C20/C22 Undercover and Broken Signal keep team and organizer projections distinct across SSE and recovery", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, teams: ["A", "B", "C"], startAt: team => team === "C" ? "L2" : "L1",
      challenges: ["L1", "L2"].map(landmarkId => ({ landmarkId, durationMs: 8 * minute, successProbability: 1 })),
    });
    const { A: [instanceId, spare, counter], B: [broken, sacrifice] } = seedTacticalHands(f, {
      A: ["undercover", "undercover", "counter"], B: ["broken-signal", "fog"],
    });
    assert.equal((await f.act("a", "start", { landmarkId: "L1", actionId: "field" })).status, 200);
    assert.equal((await f.act("c", "start", { landmarkId: "L2", actionId: "other-team" })).status, 200);
    const a = { teamId: "A", landmarkId: "L1" };
    const c = { teamId: "C", landmarkId: "L2" };
    const activity = async actor => (await f.read(actor)).match.activeChallenges;
    assert.deepEqual(await activity("b2"), [a, c]);
    const original = await f.read("a");
    const play = (actor, actionId, card = instanceId) => f.act(actor, "activate-espionage-card", {
      cardType: "undercover", actionId, instanceId: card,
    });
    const activateAt = f.anchor + 4 * second;
    const undercoverEndsAt = activateAt + 5 * minute;
    const brokenAt = f.anchor + 12 * second;
    const restoredAt = f.anchor + 16 * second;
    f.gameAt(activateAt);
    assert.equal((await play("a2", "member")).status, 403);
    assert.equal((await play("outsider", "outsider")).status, 404);
    const controller = new AbortController();
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      const [bRevision, cRevision] = await Promise.all(["b2", "c2"].map(actor => watchTeamRevisions(f, actor, signal)));
      await Promise.all([bRevision(), cRevision()]);
      const concurrent = await Promise.all([play("a", "hide"), play("a", "hide")]);
      assert.deepEqual(concurrent.map(item => item.status).sort(), [200, 400]);
      const { revision } = concurrent.find(item => item.status === 200).body;
      await Promise.all([bRevision(revision), cRevision(revision)]);
      assert.deepEqual(await activity("b2"), [c]);
      assert.deepEqual(await activity("c2"), [c]);
      assert.deepEqual(await activity("a2"), [a, c]);
      const organizer = await f.read("host");
      assert.equal(organizer.scope, "organizer");
      assert.deepEqual(organizer.match.activeChallenges, [a, c]);
      assert.equal(organizer.match.undercoverUntil, undefined);
      const reply = await f.read("b2");
      assert.equal(reply.match.attempt, null);
      assert.equal(reply.match.undercoverUntil, null);
      assert.ok(!JSON.stringify(reply).includes(original.match.attempt.id));
      assert.ok(!JSON.stringify(organizer).includes(original.match.attempt.id));
      assert.equal(reply.match.activeChallenges.every(indicator => Object.keys(indicator).length === 2), true);
      assert.equal((await f.send("outsider", "read-claim-team-match")).status, 404);
    } finally {
      controller.abort();
    }

    f.gameAt(brokenAt);
    const curse = await f.act("b", "activate-curse-card", {
      cardType: "broken-signal", actionId: "jam", instanceId: broken, sacrificeId: sacrifice, targetTeamId: "A",
    });
    assert.equal(curse.status, 200);
    assert.equal((await play("a", "jammed", spare)).body.error, "broken-signal-active");
    await f.restartGameAt(restoredAt);
    const hidden = await f.read("a2");
    assert.equal(hidden.match.undercoverUntil, undercoverEndsAt);
    assert.deepEqual(hidden.match.curse.active, { cardType: "broken-signal", expiresAt: brokenAt + 5 * minute });
    assert.deepEqual(hidden.match.attempt, original.match.attempt);
    assert.deepEqual(hidden.tabletop.movement, original.tabletop.movement);
    assert.deepEqual(hidden.match.standings, original.match.standings);
    assert.deepEqual(await activity("b"), [c]);

    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "A", memberId: f.accounts.a2.id })).status, 200);
    assert.equal((await play("a", "former", spare)).status, 403);
    f.gameAt(undercoverEndsAt - speed);
    assert.deepEqual(await activity("b2"), [c]);
    if (speed === 2) {
      assert.equal((await f.act("a2", "activate-curse-card", { cardType: "counter", actionId: "counter", instanceId: counter })).status, 200);
      assert.deepEqual(await activity("b2"), [c]);
      assert.equal((await play("a2", "still-active", spare)).body.error, "undercover-active");
    }

    f.gameAt(undercoverEndsAt);
    assert.deepEqual(await activity("b2"), [a, c]);
    if (speed !== 2) {
      assert.equal((await play("a2", "still-jammed", spare)).body.error, "broken-signal-active");
      assert.ok((await f.read("a2")).match.hand.some(card => card.instanceId === spare));
      f.gameAt(brokenAt + 5 * minute);
    }
    assert.equal((await play("a2", "hide-again", spare)).status, 200);
    assert.deepEqual(await activity("b2"), [c]);
    assert.equal((await f.read("a2")).match.curse.active, null);
    f.gameAt(f.deadline);
    assert.deepEqual(await activity("b2"), []);
    const history = (await f.send("b2", "read-claim-team-history")).body.events;
    assert.ok(history.some(event => event.activity === "challenge" && event.kind === "started" && event.teamId === "A" && event.landmarkId === "L1"));
    assert.ok(history.some(event => event.activity === "challenge" && event.kind === "succeeded" && event.teamId === "A" && event.landmarkId === "L1"));
    assert.ok(history.some(event => event.cardType === "undercover" && event.outcome === "expired" && event.at === undercoverEndsAt));
    assert.ok(history.some(event => event.cardType === "broken-signal" && event.outcome === (speed === 2 ? "countered" : "expired")));
    assert.ok(!JSON.stringify(history).includes(instanceId));
  });
});

test("D11 a Major Curse settles one Master as sacrificed payment across simultaneous requests and recovery", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, { speed, teams: ["A", "B", "C"] });
    const { A: [detour, master, ordinary] } = seedTacticalHands(f, { A: ["detour", "sacrifice-master", "fog"] });
    const cast = (actor, changes = {}) => f.act(actor, "activate-curse-card", {
      actionId: "master-detour", instanceId: detour, cardType: "detour", targetTeamId: "B", landmarkId: "L1", sacrificeIds: [master], ...changes,
    });
    const kept = async () => (await f.read("a")).match.hand.map(card => card.instanceId).sort();
    assert.equal((await cast("a2")).status, 403);
    for (const payment of [[ordinary], [master, ordinary], [master, master], [master, ordinary, ordinary]]) {
      assert.equal((await cast("a", { sacrificeIds: payment })).status, 400);
    }
    assert.equal((await cast("a", { cardType: "sacrifice-master", instanceId: master })).body.error, "invalid-request");
    assert.deepEqual(await kept(), [detour, master, ordinary].sort());
    assert.deepEqual((await f.read("b")).match.curse.active, null);
    const requests = await Promise.all([cast("a"), cast("a")]);
    assert.deepEqual(requests.map(reply => reply.status).sort(), [200, 400]);
    assert.deepEqual(await kept(), [ordinary]);
    await f.restartGameAt(f.anchor + 20 * second);
    assert.equal((await f.read("b2")).match.curse.active.cardType, "detour");
    assert.deepEqual(await kept(), [ordinary]);
    f.database(db => {
      const state = JSON.parse(db.prepare("SELECT payload FROM claim_team_rooms").get().payload).match.tacticalDeck;
      assert.equal(new Set(state.cards.map(card => card.instanceId)).size, 60);
      assert.deepEqual(state.cards.find(card => card.instanceId === master).location, { kind: "discard", teamId: "A", reason: "payment" });
      assert.deepEqual(state.cards.find(card => card.instanceId === detour).location, { kind: "active", teamId: "A", activationId: "master-detour" });
    });
    f.gameAt(f.deadline);
    assert.equal((await cast("a")).body.error, "game-ended");
    const history = (await f.send("b2", "read-claim-team-history", { activity: "tactical" })).body.events;
    assert.equal(history.filter(event => event.cardType === "detour" && event.kind === "activated").length, 1);
    assert.ok(!JSON.stringify(history).includes(master));
  });
});

test("D12 Extra Draw recovers at every speed and respects due success, concurrent reads and cutoff", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, teams: ["A", "B", "C"], geography: { efforts: [6, 7], secondOffset: 0.0001 },
      challenges: ["L1", "L2"].map(landmarkId => ({ landmarkId, durationMs: 4 * second, successProbability: 1 })),
    });
    const { A: [instanceId, spare] } = seedTacticalHands(f, { A: ["extra-draw", "extra-draw"] });
    const cast = (actor, card = instanceId, actionId = "extra") => f.act(actor, "activate-extra-draw", { instanceId: card, actionId });
    const start = (actor, landmarkId) => f.act(actor, "start", { landmarkId, actionId: `start-${landmarkId}` });
    assert.equal((await start("a", "L1")).status, 200);
    const due = f.anchor + 4 * second;
    f.gameAt(due);
    const replies = await Promise.all([cast("a"), cast("a")]);
    assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 400]);
    const [earlier] = (await f.read("a")).match.rewardOffers;
    assert.deepEqual([earlier.drawLimit, earlier.keepLimit, earlier.issuedAt], [2, 1, due]);
    assert.equal((await cast("a", spare, "stack")).body.error, "extra-draw-pending");
    assert.equal((await cast("b")).body.error, "card-unavailable");
    assert.equal((await f.read("b2")).match.extraDrawPending, false);
    assert.equal((await f.read("host")).match.extraDrawPending, undefined);
    await f.restartGameAt(due + 4 * second);
    assert.equal((await f.read("a2")).match.extraDrawPending, true);
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "A", memberId: f.accounts.a2.id })).status, 200);
    assert.equal((await cast("a", spare, "former")).status, 403);
    assert.equal((await f.act("a2", "travel", { landmarkId: "L2", actionId: "walk" })).status, 200);
    f.gameAt((await f.read("a2")).tabletop.movement.travel.arrivesAt);
    assert.equal((await start("a2", "L2")).status, 200);
    f.gameAt((await f.read("a2")).match.attempt.deadline);
    const [first, secondViewer] = await Promise.all([f.read("a2"), f.read("a")]);
    assert.deepEqual(first.match.rewardOffers, secondViewer.match.rewardOffers);
    const [old, enhanced] = first.match.rewardOffers;
    assert.deepEqual(old, earlier);
    assert.deepEqual([enhanced.drawLimit, enhanced.keepLimit, enhanced.drawCount], [4, 2, 4]);
    assert.equal(first.match.extraDrawPending, false);
    assert.ok(enhanced.cards.every(card => card.instanceId !== instanceId));
    assert.equal((await cast("a2", spare, "second-extra")).status, 200);
    f.gameAt(f.deadline);
    assert.equal((await cast("a2", spare, "deadline")).body.error, "game-ended");
    const terminal = (await f.read("a2")).match;
    assert.equal(terminal.extraDrawPending, false);
    assert.equal(terminal.rewardOffers.length, 2);
    const history = (await f.send("a2", "read-claim-team-history", { activity: "tactical" })).body.events;
    const endings = history.filter(event => event.cardType === "extra-draw" && event.kind === "ended");
    assert.deepEqual(endings.map(event => [event.outcome, event.at, event.landmarkId]), [
      ["next-discovery", enhanced.issuedAt, "L2"], ["game-ended", f.deadline, undefined],
    ]);
    assert.ok(!JSON.stringify(history).includes(instanceId));
  });
});

test("D13 newly visible real and Decoy activity settles only its authorized Stakeout across SSE and restart", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, teams: ["A", "B", "C"], startAt: team => team === "C" ? "L2" : "L1",
      geography: { extraOffsets: [0.003] },
      challenges: ["L1", "L2"].map(landmarkId => ({ landmarkId, durationMs: 8 * minute, successProbability: 1 })),
    });
    const { A: [decoy, spareDecoy, undercover], B: [watchL1], C: [watchL3] } = seedTacticalHands(f, {
      A: ["decoy", "decoy", "undercover"], B: ["stakeout"], C: ["stakeout"],
    });
    const cast = (actor, cardType, instanceId, actionId, landmarkId) => f.act(actor, "activate-espionage-card", {
      cardType, instanceId, actionId, ...(landmarkId ? { landmarkId } : {}),
    });
    const real = { teamId: "A", landmarkId: "L1" };
    const decoyIndicator = { teamId: "A", landmarkId: "L3" };
    const start = await f.act("a", "start", { landmarkId: "L1", actionId: "visible" });
    assert.equal(start.status, 200);
    assert.equal((await cast("b", "stakeout", watchL1, "watch-real", "L1")).status, 200);
    assert.equal((await f.read("b2")).match.stakeoutSignal, null);
    assert.equal((await cast("c", "stakeout", watchL3, "watch-decoy", "L3")).status, 200);
    assert.equal((await cast("b", "stakeout", watchL1, "stack", "L2")).body.error, "stakeout-active");
    f.gameAt(f.anchor + 4 * second);
    const controller = new AbortController();
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      const revision = await watchTeamRevisions(f, "c2", signal);
      await revision();
      const target = (await f.read("a")).match.landmarks.find(point => point.id === "L3");
      assert.equal(target.canRequestDecoy, true);
      assert.ok(!(await f.read("a")).tabletop.movement.destinations.some(destination => destination.landmarkId === "L3"));
      assert.equal((await cast("a", "decoy", decoy, "own", "L1")).body.error, "decoy-target-unavailable");
      const replies = await Promise.all([
        cast("a", "decoy", decoy, "decoy", "L3"), cast("a", "decoy", decoy, "decoy", "L3"),
      ]);
      assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 400]);
      await revision(replies.find(reply => reply.status === 200).body.revision);
      const c = (await f.read("c2")).match;
      assert.deepEqual(c.activeChallenges, [real, decoyIndicator]);
      assert.deepEqual(c.stakeoutSignal, decoyIndicator);
      assert.equal(c.stakeout, null);
      assert.equal((await f.read("b2")).match.stakeoutSignal, null);
      assert.equal((await f.read("a2")).match.stakeoutSignal, null);
      assert.equal((await f.read("host")).match.stakeoutSignal, undefined);
      assert.deepEqual((await f.read("host")).match.activeChallenges, [real]);
      assert.equal((await f.send("outsider", "read-claim-team-match")).status, 404);
      assert.equal((await cast("a", "decoy", spareDecoy, "another", "L2")).body.error, "decoy-active");
    } finally {
      controller.abort();
    }
    const concealedAt = f.anchor + 8 * second;
    f.gameAt(concealedAt);
    assert.equal((await cast("a", "undercover", undercover, "hide")).status, 200);
    await f.restartGameAt(f.anchor + 12 * second);
    assert.deepEqual((await f.read("b")).match.activeChallenges, [decoyIndicator]);
    assert.deepEqual((await f.read("c2")).match.stakeoutSignal, decoyIndicator);
    assert.equal((await f.read("a2")).match.attempt.id, start.body.attemptId);
    assert.deepEqual((await f.read("a2")).match.activeChallenges, [real]);
    f.gameAt(f.anchor + 184 * second);
    assert.deepEqual((await f.read("b")).match.activeChallenges, []);
    assert.equal((await f.read("b2")).match.stakeoutSignal, null);

    const visibleAt = concealedAt + 5 * minute;
    f.gameAt(visibleAt - speed);
    assert.equal((await f.read("b2")).match.stakeoutSignal, null);
    f.gameAt(visibleAt);
    const [current, refreshed] = await Promise.all([f.read("b"), f.read("b2")]);
    assert.deepEqual(current.match.stakeoutSignal, real);
    assert.deepEqual(refreshed.match.stakeoutSignal, real);
    assert.equal(refreshed.match.stakeout, null);
    assert.deepEqual((await f.read("c2")).match.stakeoutSignal, decoyIndicator);

    f.gameAt(f.deadline);
    const history = (await f.send("b2", "read-claim-team-history")).body.events;
    assert.equal(history.filter(event => event.cardType === "stakeout" && event.outcome === "signal-seen").length, 2);
    assert.equal(history.filter(event => event.cardType === "decoy" && event.kind === "activated").length, 1);
    assert.ok(!history.some(event => event.activity === "challenge" && event.landmarkId === "L3"));
  });
});

test("C13/C17/C22 Double Agent records private yes/no held-card snapshots at commit across speeds and reconnect", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, teams: ["A", "B", "C"], geography: { efforts: [7, 5] },
      challenges: [{ landmarkId: "L1", durationMs: 4 * second, successProbability: 1 }],
    });
    const { A: [agent, next, spare, counter], B: [shield], C: [broken, payment] } = seedTacticalHands(f, {
      A: ["double-agent", "double-agent", "double-agent", "counter"], B: ["shield"], C: ["broken-signal", "fog"],
    });
    const input = { cardType: "double-agent", actionId: "look", instanceId: agent, targetTeamId: "B", queriedCardType: "shield" };
    const act = (actor, changes = {}) => f.act(actor, "activate-espionage-card", { ...input, ...changes });
    const result = async actor => (await f.read(actor)).match.doubleAgentResult;
    assert.equal((await act("a2")).status, 403);
    assert.equal((await act("outsider")).status, 404);
    for (const invalid of [
      { targetTeamId: "A" }, { targetTeamId: "unknown" }, { queriedCardType: "not-a-card" }, { queriedCardType: "__proto__" },
      { queriedCardType: undefined }, { sacrificeId: spare }, { landmarkId: "L1" }, { cardType: "wiretap" },
    ]) assert.equal((await act("a", invalid)).status, 400);
    assert.equal((await f.read("a")).match.hand.length, 4);
    assert.equal(await result("a"), null);
    assert.equal((await f.act("b", "start", { actionId: "own", landmarkId: "L1" })).status, 200);
    const observedAt = f.anchor + 4 * second;
    f.gameAt(observedAt);
    const prior = (await f.read("b")).match;
    const [offer] = prior.rewardOffers;

    const yes = { targetTeamId: "B", cardType: "shield", held: true };
    const controller = new AbortController();
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);
      const [ownRevision, rivalRevision] = await Promise.all(["a2", "b2"].map(actor => watchTeamRevisions(f, actor, signal)));
      await Promise.all([ownRevision(), rivalRevision()]);
      const replies = await Promise.all([act("a"), act("a")]);
      assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 400]);
      const accepted = replies.find(reply => reply.status === 200).body;
      assert.ok(!Object.hasOwn(accepted, "doubleAgentResult"));
      await Promise.all([ownRevision(accepted.revision), rivalRevision(accepted.revision)]);
      assert.deepEqual(await result("a2"), yes);
      assert.equal(await result("b2"), null);
      assert.equal(await result("c2"), null);
      assert.equal(await result("host"), undefined);
      const caster = (await f.read("a2")).match;
      assert.ok(!JSON.stringify(caster).includes(shield));
      assert.ok(!JSON.stringify(caster).includes(offer.cards[0].instanceId));
      assert.deepEqual((await f.read("b")).match, prior);
    } finally {
      controller.abort();
    }

    const protectedUntil = prior.landmarks.find(landmark => landmark.id === "L1").ownership.protectedUntil;
    assert.equal((await f.act("b", "activate-shield", {
      instanceId: shield, landmarkId: "L1", actionId: "shield", expectedProtectedUntil: protectedUntil,
    })).status, 200);
    assert.deepEqual((await f.read("b")).match.hand, []);
    assert.deepEqual(await result("a"), yes);
    assert.equal((await f.act("c", "activate-curse-card", {
      cardType: "broken-signal", instanceId: broken, sacrificeId: payment, targetTeamId: "A", actionId: "jam",
    })).status, 200);
    const query = { instanceId: next, actionId: "look-again", queriedCardType: offer.cards[0].cardType };
    assert.equal((await act("a", query)).body.error, "broken-signal-active");
    await f.restartGameAt(observedAt + 4 * second);
    assert.deepEqual(await result("a2"), yes);
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "A", memberId: f.accounts.a2.id })).status, 200);
    assert.equal((await act("a", query)).status, 403);
    assert.equal((await f.act("a2", "activate-curse-card", { cardType: "counter", instanceId: counter, actionId: "clear" })).status, 200);
    assert.equal((await act("a2", query)).status, 200);
    const no = { targetTeamId: "B", cardType: query.queriedCardType, held: false };
    assert.deepEqual(await result("a2"), no);
    assert.equal((await f.act("b", "resolve-reward", {
      offerId: offer.id, actionId: "take-offer", keep: [offer.cards[0].instanceId], replace: [],
    })).status, 200);
    assert.deepEqual(await result("a"), no);
    assert.equal((await act("a2", { ...query, instanceId: spare })).body.error, "activation-used");
    f.gameAt(f.deadline);
    assert.equal((await act("a2", { ...query, instanceId: spare, actionId: "late" })).body.error, "game-ended");
    assert.ok((await f.read("a2")).match.hand.some(card => card.instanceId === spare));
    const { body: { events } } = await f.send("b2", "read-claim-team-history", { activity: "tactical" });
    const casts = events.filter(event => event.cardType === "double-agent");
    assert.equal(casts.length, 2);
    for (const event of casts) {
      assert.deepEqual(Object.keys(event).sort(), ["activity", "at", "cardType", "kind", "sequence", "teamId"]);
    }
  });
});

test("C13/C16/C17/C21/C23 Recycle enforces provenance, privacy, full-hand net cap, concurrency, restart, transfer and cutoff", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async t => {
    const f = await tabletopFixture(t, {
      speed, teams: ["A", "B"],
      challenges: [{ landmarkId: "L1", durationMs: 4 * second, successProbability: 1 }],
    });
    const { A: [safePassage, undercover, recycle1, recycle2, filler], B: [bShield] } = seedTacticalHands(f, {
      A: ["safe-passage", "undercover", "recycle", "recycle", "fog"], B: ["shield"],
    });
    // B earns L1 and uses Shield -> B's played discard must never leak to A.
    assert.equal((await f.act("b", "start", { landmarkId: "L1", actionId: "b-win" })).status, 200);
    const wonAt = f.anchor + 4 * second;
    f.gameAt(wonAt);
    const bView = (await f.read("b")).match;
    const protectedUntil = bView.landmarks.find(l => l.id === "L1").ownership.protectedUntil;
    assert.equal((await f.act("b", "activate-shield", {
      instanceId: bShield, landmarkId: "L1", actionId: "b-shield", expectedProtectedUntil: protectedUntil,
    })).status, 200);
    assert.deepEqual((await f.read("a")).match.recyclableCards, []);
    assert.equal((await f.read("host")).match.recyclableCards, undefined);
    assert.ok(!JSON.stringify(await f.read("a")).includes(bShield));

    // A activates Safe Passage (5m) and refills to 5 cards (with extra offer? Wait: A has 4 cards, let's test both active rejection and full-hand recovery).
    assert.equal((await f.act("a", "activate-curse-card", {
      cardType: "safe-passage", instanceId: safePassage, actionId: "sp-1",
    })).status, 200);
    const spEndsAt = wonAt + 5 * minute;
    const act = (actor, fields = {}) => f.act(actor, "activate-recycle", {
      actionId: "rec-1", instanceId: recycle1, targetInstanceId: safePassage, ...fields,
    });
    // While Safe Passage is active (1 tick before expiry), Recycle rejects it.
    f.gameAt(spEndsAt - speed);
    assert.equal((await act("a")).body.error, "recycle-target-unavailable");
    // At exact expiry, scheduled expiry runs before action -> Safe Passage becomes recyclable.
    f.gameAt(spEndsAt);
    assert.deepEqual((await f.read("a2")).match.recyclableCards, [{ instanceId: safePassage, cardType: "safe-passage" }]);
    assert.deepEqual((await f.read("b2")).match.recyclableCards, [{ instanceId: bShield, cardType: "shield" }]);

    // Auth & invalid target checks.
    assert.equal((await act("outsider")).status, 404);
    assert.equal((await act("a2")).status, 403);
    assert.equal((await act("a", { targetInstanceId: bShield })).body.error, "recycle-target-unavailable");
    assert.equal((await act("a", { targetInstanceId: filler })).body.error, "recycle-target-unavailable");

    // Concurrent duplicate Recycle casts -> exactly one succeeds, exact instanceId returned, 60 cards conserved.
    const both = await Promise.all([act("a"), act("a")]);
    assert.deepEqual(both.map(r => r.status).sort(), [200, 400]);
    const afterRecycle = (await f.read("a")).match;
    assert.equal(afterRecycle.hand.length, 4);
    assert.ok(afterRecycle.hand.some(c => c.instanceId === safePassage && c.cardType === "safe-passage"));
    assert.equal(afterRecycle.hand.some(c => c.instanceId === recycle1), false);
    assert.deepEqual(afterRecycle.recyclableCards, []);
    f.database(db => {
      const deck = JSON.parse(db.prepare("SELECT payload FROM claim_team_rooms").get().payload).match.tacticalDeck;
      assert.equal(new Set(deck.cards.map(c => c.instanceId)).size, 60);
      assert.deepEqual(deck.cards.find(c => c.instanceId === recycle1).location, { kind: "discard", teamId: "A", reason: "played" });
    });

    // Restart + captain transfer preserves recovered card and enforces new captain authority.
    await f.restartGameAt(spEndsAt + 4 * second);
    assert.ok((await f.read("a2")).match.hand.some(c => c.instanceId === safePassage));
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "A", memberId: f.accounts.a2.id })).status, 200);
    assert.equal((await act("a", { instanceId: recycle2, targetInstanceId: undercover, actionId: "old-cap" })).status, 403);

    // A2 plays Undercover, waits until exact expiry -> Undercover becomes recyclable, then hit cutoff.
    const ucStart = spEndsAt + 4 * second;
    assert.equal((await f.act("a2", "activate-espionage-card", {
      cardType: "undercover", instanceId: undercover, actionId: "uc-1",
    })).status, 200);
    f.gameAt(ucStart + 5 * minute);
    assert.deepEqual((await f.read("a2")).match.recyclableCards, [{ instanceId: undercover, cardType: "undercover" }]);
    // Replay of already-used actionId rejected.
    assert.equal((await act("a2", { instanceId: recycle2, targetInstanceId: undercover, actionId: "rec-1" })).body.error, "activation-used");
    f.gameAt(f.deadline);
    assert.deepEqual((await f.read("a2")).match.recyclableCards, []);
    assert.equal((await act("a2", { instanceId: recycle2, targetInstanceId: undercover, actionId: "late" })).body.error, "game-ended");
    assert.ok((await f.read("a2")).match.hand.some(c => c.instanceId === recycle2));
    const history = (await f.send("a2", "read-claim-team-history", { activity: "tactical" })).body.events;
    const recEvents = history.filter(e => e.cardType === "recycle");
    assert.equal(recEvents.length, 1);
    assert.deepEqual(Object.keys(recEvents[0]).sort(), ["activity", "at", "cardType", "kind", "sequence", "teamId"]);
  });
});

test("E08e/D14 Empty Pocket persists across 1×/2×/4× restart, transfer, concurrency, and enforces exact expiry/issuance", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async ctx => {
    const f = await tabletopFixture(ctx, {
      speed, teams: ["A", "B"], geography: { efforts: [7, 7] },
      challenges: [
        { landmarkId: "L1", durationMs: 4 * second, successProbability: 1 },
        { landmarkId: "L2", durationMs: 4 * second, successProbability: 1 },
      ],
    });
    const { A: [ep1, sac1, ep2], B: [bExtra] } = seedTacticalHands(f, {
      A: ["empty-pocket", "shield", "empty-pocket"], B: ["extra-draw"],
    });
    const cast = (actor, fields = {}) => f.act(actor, "activate-curse-card", {
      cardType: "empty-pocket", actionId: "ep-cast-1", instanceId: ep1, targetTeamId: "B", sacrificeId: sac1, ...fields,
    });
    assert.equal((await cast("outsider")).status, 404);
    assert.equal((await cast("a2")).status, 403);
    // Concurrent duplicate casts serialize atomically.
    const both = await Promise.all([cast("a"), cast("a")]);
    assert.deepEqual(both.map(r => r.status).sort(), [200, 400]);
    f.database(db => {
      const deck = JSON.parse(db.prepare("SELECT payload FROM claim_team_rooms").get().payload).match.tacticalDeck;
      assert.deepEqual(deck.cards.find(c => c.instanceId === sac1).location, { kind: "discard", teamId: "A", reason: "payment" });
      assert.equal(deck.cards.find(c => c.instanceId === ep1).location.kind, "active");
    });
    const bView = (await f.read("b")).match;
    assert.equal(bView.curse.active?.cardType, "empty-pocket");
    assert.equal(bView.curse.active?.expiresAt, f.anchor + 10 * minute);
    assert.equal((await f.read("host")).match.curse, undefined);

    // Restart + captain transfer on B preserves active Empty Pocket and Extra Draw.
    assert.equal((await f.act("b", "activate-extra-draw", { actionId: "b-ed", instanceId: bExtra })).status, 200);
    await f.restartGameAt(f.anchor + 30 * second);
    assert.equal((await f.read("b2")).match.curse.active?.cardType, "empty-pocket");
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "B", memberId: f.accounts.b2.id })).status, 200);
    assert.equal((await f.act("b", "start", { landmarkId: "L1", actionId: "old-cap-b" })).status, 403);

    // New captain B2 solves L1 (effort 7 -> draw 3 + Extra Draw = 4; Empty Pocket caps keep to 1).
    assert.equal((await f.act("b2", "start", { landmarkId: "L1", actionId: "b2-l1" })).status, 200);
    f.gameAt(f.anchor + 34 * second);
    const afterWin = (await f.read("b2")).match;
    const l1Offer = afterWin.rewardOffers.find(o => o.landmarkId === "L1");
    assert.equal(l1Offer.drawLimit, 4);
    assert.equal(l1Offer.drawCount, 4);
    assert.equal(l1Offer.keepLimit, 1);
    assert.equal(afterWin.curse.active, null);
    assert.equal(afterWin.extraDrawPending, false);
    assert.equal(l1Offer.cards.some(c => c.instanceId === ep1 || c.instanceId === bExtra), false);
    // Reject keeping 2 cards on Empty-Pocket-capped offer; keeping 1 succeeds.
    assert.equal((await f.act("b2", "resolve-reward", {
      offerId: l1Offer.id, actionId: "b2-bad-keep", keep: l1Offer.cards.slice(0, 2).map(c => c.instanceId), replace: [],
    })).body.error, "invalid-selection");
    assert.equal((await f.act("b2", "resolve-reward", {
      offerId: l1Offer.id, actionId: "b2-good-keep", keep: [l1Offer.cards[0].instanceId], replace: [],
    })).status, 200);
    f.database(db => {
      const deck = JSON.parse(db.prepare("SELECT payload FROM claim_team_rooms").get().payload).match.tacticalDeck;
      assert.equal(new Set(deck.cards.map(c => c.instanceId)).size, 60);
      assert.deepEqual(deck.cards.find(c => c.instanceId === ep1).location, { kind: "discard", teamId: "A", reason: "played" });
    });
    // Late cast at cutoff rejected.
    f.gameAt(f.deadline);
    assert.equal((await cast("a", { actionId: "late-ep", instanceId: ep2, sacrificeId: sac1 })).body.error, "game-ended");
    const history = (await f.send("b2", "read-claim-team-history", { activity: "tactical" })).body.events;
    const epEnded = history.find(e => e.kind === "ended" && e.cardType === "empty-pocket");
    assert.equal(epEnded?.outcome, "next-discovery");
    assert.equal(epEnded?.landmarkId, "L1");
  });
});

test("E09e/D15 Fortune and Trade-off persist shared limit and offers across 1×/2×/4× restart, transfer, and concurrency", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async ctx => {
    const f = await tabletopFixture(ctx, {
      speed, teams: ["A", "B"], geography: { efforts: [7, 7] },
      challenges: [
        { landmarkId: "L1", durationMs: 4 * second, successProbability: 1 },
        { landmarkId: "L2", durationMs: 4 * second, successProbability: 1 },
      ],
    });
    const { A: [fort1, trade1, sac1, master] } = seedTacticalHands(f, {
      A: ["fortune", "trade-off", "shield", "sacrifice-master"],
    });
    const cast = (actor, fields) => f.act(actor, "activate-filtering-card", fields);
    assert.equal((await cast("outsider", { cardType: "fortune", actionId: "out-1", instanceId: fort1 })).status, 404);
    assert.equal((await cast("a2", { cardType: "fortune", actionId: "mem-1", instanceId: fort1 })).status, 403);
    assert.equal((await f.read("host")).match.filteringAvailable, undefined);
    assert.equal((await f.read("a")).match.filteringAvailable, true);

    // Concurrent Fortune + Trade-off serialize atomically: only one wins, zero double consumption.
    const race = await Promise.all([
      cast("a", { cardType: "fortune", actionId: "race-fort", instanceId: fort1 }),
      cast("a", { cardType: "trade-off", actionId: "race-to", instanceId: trade1, sacrificeId: sac1 }),
    ]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 400]);
    const winner = race[0].status === 200 ? "fortune" : "trade-off";
    const afterRace = (await f.read("a")).match;
    assert.equal(afterRace.filteringAvailable, false);
    assert.equal(afterRace.rewardOffers.length, 1);
    assert.equal(afterRace.rewardOffers[0].source, winner);

    // Restart SQLite & transfer captain to a2 -> limit and pending filtering offer survive.
    await f.restartGameAt(f.anchor + 20 * second);
    assert.equal((await f.read("a2")).match.filteringAvailable, false);
    assert.equal((await f.read("a2")).match.rewardOffers[0].status, "pending");
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "A", memberId: f.accounts.a2.id })).status, 200);
    assert.equal((await f.act("a", "resolve-reward", {
      offerId: afterRace.rewardOffers[0].id, actionId: "old-cap-res", keep: [], replace: [],
    })).status, 403);
    // New captain declines filtering offer; limit stays consumed.
    assert.equal((await f.act("a2", "resolve-reward", {
      offerId: afterRace.rewardOffers[0].id, actionId: "a2-decline-filter", keep: [], replace: [],
    })).status, 200);
    assert.equal((await f.read("a2")).match.filteringAvailable, false);

    // New unique discovery on L1 resets filteringAvailable to true.
    assert.equal((await f.act("a2", "start", { landmarkId: "L1", actionId: "a2-l1" })).status, 200);
    f.gameAt(f.anchor + 24 * second);
    const afterDiscovery = (await f.read("a2")).match;
    assert.equal(afterDiscovery.filteringAvailable, true);

    // Cast the remaining filtering card after reset (reject Sacrifice Master if Trade-off).
    if (winner === "fortune") {
      assert.equal((await cast("a2", {
        cardType: "trade-off", actionId: "a2-bad-master", instanceId: trade1, sacrificeId: master,
      })).body.error, "invalid-payment");
      assert.equal((await cast("a2", {
        cardType: "trade-off", actionId: "a2-to-2", instanceId: trade1, sacrificeId: sac1,
      })).status, 200);
      f.database(db => {
        const deck = JSON.parse(db.prepare("SELECT payload FROM claim_team_rooms").get().payload).match.tacticalDeck;
        assert.deepEqual(deck.cards.find(c => c.instanceId === sac1).location, { kind: "discard", teamId: "A", reason: "payment" });
        assert.equal(new Set(deck.cards.map(c => c.instanceId)).size, 60);
      });
    } else {
      assert.equal((await cast("a2", {
        cardType: "fortune", actionId: "a2-fort-2", instanceId: fort1,
      })).status, 200);
    }
    const afterSecond = (await f.read("a2")).match;
    assert.equal(afterSecond.filteringAvailable, false);
    assert.equal(afterSecond.rewardOffers.filter(o => o.status === "pending").length, 2); // L1 discovery + filtering offer

    // Cutoff rejects late filtering activation and preserves factual history.
    f.gameAt(f.deadline);
    const history = (await f.send("a2", "read-claim-team-history", { activity: "tactical" })).body.events;
    const filterEvents = history.filter(e => e.cardType === "fortune" || e.cardType === "trade-off");
    assert.equal(filterEvents.length, 2);
  });
});

test("E10d/D16 Wiretap persists allowlisted intel across 1×/2×/4× restart, SSE, transfer, and exact expiry/cutoff", async t => {
  for (const speed of [1, 2, 4]) await t.test(`${speed}×`, async ctx => {
    const f = await tabletopFixture(ctx, {
      speed, teams: ["A", "B"], geography: { efforts: [7, 7] },
      challenges: [
        { landmarkId: "L1", durationMs: 4 * second, successProbability: 1 },
        { landmarkId: "L2", durationMs: 4 * second, successProbability: 1 },
      ],
    });
    const { A: [wt1, wt2], B: [bDa, bUc, bEd] } = seedTacticalHands(f, {
      A: ["wiretap", "wiretap"], B: ["double-agent", "undercover", "extra-draw"],
    });
    const cast = (actor, fields = {}) => f.act(actor, "activate-espionage-card", {
      cardType: "wiretap", actionId: "wt-1", instanceId: wt1, targetTeamId: "B", ...fields,
    });
    assert.equal((await cast("outsider")).status, 404);
    assert.equal((await cast("a2")).status, 403);
    assert.equal((await f.read("host")).match.wiretap, undefined);
    assert.equal((await f.read("host")).match.wiretapEvents, undefined);

    // Concurrent duplicate Wiretap casts serialize atomically.
    const both = await Promise.all([cast("a"), cast("a")]);
    assert.deepEqual(both.map(r => r.status).sort(), [200, 400]);
    assert.equal((await f.read("a")).match.wiretap?.expiresAt, f.anchor + 10 * minute);
    assert.equal((await f.read("b")).match.wiretap, null);

    // B casts Double Agent targeting A (with queriedCardType) -> A observes allowlisted payload ONLY (no queriedCardType/held).
    assert.equal((await f.act("b", "activate-espionage-card", {
      cardType: "double-agent", actionId: "b-da-1", instanceId: bDa, targetTeamId: "A", queriedCardType: "wiretap",
    })).status, 200);
    const aAfterDa = (await f.read("a")).match;
    assert.equal(aAfterDa.wiretapEvents.length, 1);
    assert.deepEqual(Object.keys(aAfterDa.wiretapEvents[0]).sort(), ["activatingTeamId", "at", "cardType", "sequence", "targetTeamId"]);
    assert.equal(aAfterDa.wiretapEvents[0].cardType, "double-agent");
    assert.equal(aAfterDa.wiretapEvents[0].targetTeamId, "A");
    assert.deepEqual((await f.read("b")).match.wiretapEvents, []);

    // Restart SQLite & transfer captain to a2 -> active Wiretap and deduplicated events survive.
    await f.restartGameAt(f.anchor + 30 * second);
    assert.equal((await f.send("host", "transfer-claim-captain", { teamId: "A", memberId: f.accounts.a2.id })).status, 200);
    assert.deepEqual((await f.read("a2")).match.wiretapEvents, aAfterDa.wiretapEvents);

    // B casts Undercover and starts L1 -> A2 observes Undercover activation WITHOUT targetTeamId or hidden landmark!
    assert.equal((await f.act("b", "activate-espionage-card", {
      cardType: "undercover", actionId: "b-uc-1", instanceId: bUc,
    })).status, 200);
    assert.equal((await f.act("b", "start", { landmarkId: "L1", actionId: "b-l1-hidden" })).status, 200);
    const a2AfterUc = (await f.read("a2")).match;
    assert.equal(a2AfterUc.wiretapEvents.length, 2);
    assert.deepEqual(Object.keys(a2AfterUc.wiretapEvents[1]).sort(), ["activatingTeamId", "at", "cardType", "sequence"]);
    assert.equal(a2AfterUc.wiretapEvents[1].cardType, "undercover");
    assert.equal(a2AfterUc.wiretapEvents[1].sequence, 2);
    assert.equal(a2AfterUc.activeChallenges.some(c => c.teamId === "B"), false);

    // Exact 10m expiry: Wiretap ends, instance moves to played discard, subsequent B activation emits NO new event.
    f.gameAt(f.anchor + 10 * minute);
    assert.equal((await f.read("a2")).match.wiretap, null);
    assert.equal((await f.act("b", "activate-extra-draw", { actionId: "b-ed-late", instanceId: bEd })).status, 200);
    assert.equal((await f.read("a2")).match.wiretapEvents.length, 2);
    f.database(db => {
      const deck = JSON.parse(db.prepare("SELECT payload FROM claim_team_rooms").get().payload).match.tacticalDeck;
      assert.deepEqual(deck.cards.find(c => c.instanceId === wt1).location, { kind: "discard", teamId: "A", reason: "played" });
      assert.equal(new Set(deck.cards.map(c => c.instanceId)).size, 60);
    });

    // Cutoff rejects late Wiretap and factual history preserves only activated/ended facts (no new private intel history).
    f.gameAt(f.deadline);
    assert.equal((await cast("a2", { actionId: "late-wt", instanceId: wt2 })).body.error, "game-ended");
    const history = (await f.send("a2", "read-claim-team-history", { activity: "tactical" })).body.events;
    const wtHistory = history.filter(e => e.cardType === "wiretap");
    assert.deepEqual(wtHistory.map(e => e.kind), ["activated", "ended"]);
    assert.equal(wtHistory[1].outcome, "expired");
    assert.equal(history.some(e => e.kind === "wiretap-observed"), false);
  });
});

test("C28 Sandbox controls are isolated, atomic, and durable through the original cutoff", async t => {
  const f = await tabletopFixture(t, { challenges: [{ landmarkId: "L1", durationMs: 20 * second, successProbability: 0 }] });
  const send = (actor, type, fields) => f.send(actor, type, { roomMode: "sandbox", ...fields });
  const secondLandmarkId = "frozen-imported-landmark-".repeat(5);
  const updated = structuredClone(f.bundle);
  updated.pack.geography.landmarks[1].id = secondLandmarkId;
  assert.equal((await f.send("host", "save-draft", { ...updated, rehashSnapshot: true })).status, 200);
  const manifest = { starts: ["A", "B"].map(teamId => ({ teamId, landmarkId: "L1" })),
    routes: [{ from: "L1", to: secondLandmarkId, path: [f.fix("L1"), f.fix("L2")] }],
    challenges: ["L1", secondLandmarkId].map(landmarkId => ({ landmarkId, durationMs: 20 * second, successProbability: 0 })) };
  const stage = await send("host", "create-claim-team-lobby", { roster: f.roster.slice(0, 2), speed: 2, manifest });
  assert.equal(stage.status, 200, JSON.stringify(stage.body));
  assert.equal(stage.body.room.mode, "sandbox");
  for (const actor of ["a", "b"]) assert.equal((await send(actor, "set-claim-team-ready", { ready: true })).status, 200);
  const start = await send("host", "start-claim-team-match");
  assert.equal(start.status, 200);
  const { now, deadline } = start.body.match;
  const read = async actor => (await send(actor, "read-claim-team-match")).body;
  const command = (actor, actionId, type, fields) => send(actor, "claim-sandbox-control", { actionId, action: { type, ...fields } });
  const play = (actor, type, fields) => send(actor, "claim-team-match-action", { action: { type, ...fields } });
  assert.equal((await command("a", "player", "pause")).status, 403);
  assert.equal((await command("outsider", "outsider", "pause")).status, 404);
  const pause = { actionId: "cross-mode", action: { type: "pause" } };
  assert.equal((await f.send("host", "claim-sandbox-control", pause)).status, 400);
  assert.equal((await f.sendReal("host", "create-claim-team-lobby", { roster: f.roster })).status, 200);
  assert.equal((await f.sendReal("host", "claim-sandbox-control", pause)).status, 400);
  assert.equal((await command("host", "running", "advance", { durationMs: 1 })).status, 409);
  assert.equal((await command("host", "p", "pause", { arbitrary: true })).status, 400);
  assert.equal((await command("host", "p", "pause")).status, 200);
  const attempt = await play("a", "start", { landmarkId: "L1", actionId: "sandbox-attempt" });
  assert.equal(attempt.status, 200, JSON.stringify(attempt.body));
  assert.equal((await command("host", "busy", "teleport", { teamId: "A", landmarkId: secondLandmarkId })).status, 409);
  assert.equal((await command("host", "stale", "force-outcome", { teamId: "A", attemptId: "stale", success: true })).status, 409);
  assert.equal((await command("host", "force", "force-outcome", { teamId: "A", attemptId: attempt.body.attemptId, success: true })).status, 200);
  const organizer = await read("host");
  const [card, ...draw] = organizer.sandbox.facilitator.drawableCards;
  const deck = () => f.database(db => JSON.parse(db.prepare(
    "SELECT payload FROM claim_team_rooms WHERE json_type(payload, '$.sandbox') IS NOT NULL",
  ).get().payload).match.tacticalDeck);
  const cardIds = deck().cards.map(item => item.instanceId);
  const failedWrite = item => f.database(db => db.exec(item));
  failedWrite(`CREATE TRIGGER fail_sandbox_write BEFORE UPDATE ON claim_team_rooms
    WHEN json_type(NEW.payload, '$.sandbox') IS NOT NULL BEGIN SELECT RAISE(ABORT, 'test rollback'); END`);
  const storageGrant = { teamId: "B", instanceId: draw[0].instanceId };
  assert.equal((await command("host", "storage", "grant-card", storageGrant)).status, 503);
  assert.ok(deck().drawOrder.includes(storageGrant.instanceId));
  failedWrite("DROP TRIGGER fail_sandbox_write");
  const grant = { teamId: "A", instanceId: card.instanceId };
  const grants = await Promise.all([command("host", "grant", "grant-card", grant), command("host", "grant", "grant-card", grant)]);
  assert.deepEqual(grants.map(reply => reply.status), [200, 200]);
  assert.equal((await command("host", "used-card", "grant-card", { ...grant, teamId: "B" })).status, 409);
  const team = await read("a");
  assert.equal(team.sandbox.paused, true);
  assert.equal(team.sandbox.facilitator, undefined);
  assert.deepEqual(team.match.hand, [card]);
  assert.equal(team.match.discoveries.length, 0);
  assert.equal((await command("host", "storage", "grant-card", storageGrant)).status, 200);
  for (const [index, item] of draw.slice(1, 5).entries()) {
    assert.equal((await command("host", `fill-${index}`, "grant-card", { teamId: "A", instanceId: item.instanceId })).status, 200);
  }
  assert.equal((await command("host", "overflow", "grant-card", { teamId: "A", instanceId: draw[5].instanceId })).body.error, "hand-full");
  assert.deepEqual(deck().cards.map(item => item.instanceId), cardIds);
  assert.ok(deck().drawOrder.includes(draw[5].instanceId));
  assert.equal((await play("b", "travel", { landmarkId: secondLandmarkId, actionId: "walk-before-teleport" })).status, 200);
  assert.equal((await read("b")).tabletop.movement.travel.landmarkId, secondLandmarkId);
  assert.equal((await command("host", "move", "teleport", { teamId: "B", landmarkId: secondLandmarkId })).status, 200);
  assert.equal((await read("b")).tabletop.movement.travel, null);
  await f.restart(f.time() + minute);
  assert.equal((await read("a")).match.now, now);
  assert.equal((await read("b")).tabletop.movement.atLandmarkId, secondLandmarkId);
  assert.ok((await f.read("a")).match.now > now);
  const before = { durationMs: 20 * second - 1 };
  assert.equal((await command("host", "step", "advance", before)).status, 200);
  assert.equal((await command("host", "step", "advance", before)).status, 200);
  assert.equal((await command("host", "step", "advance", { durationMs: 1 })).status, 409);
  assert.equal((await read("a")).match.discoveries.length, 0);
  assert.equal((await command("host", "finish-attempt", "advance", { durationMs: 1 })).status, 200);
  assert.equal((await read("a")).match.discoveries.length, 1);
  const [offer] = (await read("a")).match.rewardOffers;
  assert.ok(offer.cards.length);
  assert.equal((await command("host", "reserved", "grant-card", { teamId: "B", instanceId: offer.cards[0].instanceId })).body.error, "sandbox-card-unavailable");

  assert.equal((await command("host", "resume", "resume")).status, 200);
  f.at(f.time() + second);
  assert.equal((await read("a")).match.now, now + 22 * second);
  assert.equal((await command("host", "pause-again", "pause")).status, 200);
  assert.equal((await command("host", "before-cutoff", "advance", { durationMs: deadline - now - 42 * second })).status, 200);
  const atCutoff = await play("b", "start", { landmarkId: secondLandmarkId, actionId: "cutoff-attempt" });
  assert.equal(atCutoff.status, 200, JSON.stringify(atCutoff.body));
  assert.equal((await command("host", "force-cutoff", "force-outcome", {
    teamId: "B", attemptId: atCutoff.body.attemptId, success: true,
  })).status, 200);
  assert.equal((await command("host", "cutoff", "advance", { durationMs: Number.MAX_SAFE_INTEGER })).status, 200);
  assert.equal((await read("a")).match.result.endedAt, deadline);
  assert.equal((await read("b")).match.discoveries.length, 0);
  assert.equal((await command("host", "cutoff", "advance", { durationMs: Number.MAX_SAFE_INTEGER })).status, 200);
  assert.equal((await f.send("host", "create-free-room", { mode: "group" })).body.error, "pack-unavailable");
  assert.equal((await f.send("host", "create-owned-room", { mode: "group" })).body.error, "pack-unavailable");
  f.database(db => {
    assert.equal(db.prepare("SELECT count(*) AS total FROM rulebook_passes").get().total, 0);
    assert.equal(db.prepare("SELECT count(*) AS total FROM claim_team_photos").get().total, 0);
  });
  assert.equal((await command("host", "after", "resume")).status, 409);
  const hostRecap = await send("host", "read-claim-team-history");
  assert.equal(hostRecap.body.room.mode, "sandbox");
  assert.deepEqual(hostRecap.body.sandboxAudit.map(entry => entry.actionId), [
    "p", "force", "grant", "storage", "fill-0", "fill-1", "fill-2", "fill-3", "move", "step", "finish-attempt",
    "resume", "pause-again", "before-cutoff", "force-cutoff", "cutoff",
  ]);
  assert.equal(hostRecap.body.sandboxAudit.at(-1).resultingGameAt, deadline);
  assert.ok(hostRecap.body.sandboxAudit.every(entry => entry.actorId === f.accounts.host.id));
  assert.equal((await send("a", "read-claim-team-history")).body.sandboxAudit, undefined);
  assert.equal((await f.read("a")).match.hand.length, 0);
});

test("C28 organizer analytics read only retained, finished records from the selected virtual mode", async t => {
  const f = await tabletopFixture(t, { teams: ["A", "B", "C"], challenges: [
    { landmarkId: "L1", durationMs: 4 * second, successProbability: 1 },
  ] });
  const reportType = "read-claim-playtest-report";
  assert.equal((await f.sendReal("host", reportType)).status, 400);
  assert.equal((await f.send("a", reportType)).status, 404);
  assert.equal((await f.send("outsider", reportType)).status, 404);
  assert.equal((await f.send("host", reportType)).body.report.state, "in-progress");
  assert.equal((await f.send("host", reportType, { roomMode: "sandbox" })).body.report.state, "no-data");

  assert.equal((await f.act("a", "start", { landmarkId: "L1", actionId: "report-attempt" })).status, 200);
  f.gameAt(f.deadline);
  await f.read("host");
  const revisions = () => f.database(db => db.prepare("SELECT room_key, revision FROM claim_team_rooms").all());
  const before = revisions();
  const response = await f.send("host", reportType);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(response.body.report, {
    mode: "competitive-tabletop", minimumTeams: 3, state: "available", speed: 2, teamsStarted: 3,
    durationGameMs: f.deadline - f.anchor,
    attempts: { started: 1, succeeded: 1, failed: 0, canceled: 0 }, discoveries: 1,
    queueWait: { completedWaits: 0, totalGameMs: 0, acquired: 0 }, cardActivations: 0,
    result: { ownedLandmarks: 1, winningTeams: 1 },
  });
  assert.deepEqual(revisions(), before);
  await f.restart();
  assert.deepEqual((await f.send("host", reportType)).body, response.body);

  // Once the source room has been removed there is no report or second copy of the data.
  f.database(db => db.prepare("DELETE FROM claim_team_rooms").run());
  assert.equal((await f.send("host", reportType)).body.report.state, "no-data");
});

test("C04/C13 Sahut Kota requires a discovery, serializes replies and stays private across restart", async t => {
  const f = await fixture(t);
  for (const actor of ["a", "b", "c"]) await f.ready(actor);
  await f.begin();
  const chant = (actor, part, notes = [0, 1, 2]) => f.send(actor, "add-claim-chant", { landmarkId: "L1", part, notes });
  assert.equal((await chant("a", "call")).status, 409);
  await f.discover("a");
  const before = (await f.view("a")).body.match;
  for (const notes of [[], [2, 3, 1], [0, 1, "2"], [0, 0, 1.5], [0, 1, 2, 0]]) {
    assert.equal((await chant("a", "call", notes)).status, 400);
  }
  assert.equal((await chant("outsider", "call")).status, 404);
  assert.equal((await chant("host", "call")).status, 409);
  assert.equal((await chant("a2", "answer")).status, 409);
  assert.equal((await chant("a2", "call")).status, 200);
  assert.equal((await chant("a2", "answer")).status, 409);
  assert.equal((await chant("b", "answer")).status, 409);
  assert.equal((await f.view("b")).body.match.chants, undefined);
  assert.equal((await f.view("host")).body.match.chants, undefined);
  await f.restart();
  const tap = actor => f.send(actor, "claim-high-five", { landmarkId: "L1" });
  assert.equal((await tap("b")).status, 409);
  await Promise.all([tap("a"), tap("a")]);
  assert.deepEqual((await f.view("a2")).body.match.highFives, [{ landmarkId: "L1", count: 1, total: 2, sent: false }]);
  assert.equal((await tap("a2")).status, 200);
  assert.equal((await f.view("b")).body.match.highFives, undefined);
  const pending = (await f.view("a")).body.match.chants;
  assert.deepEqual(pending, [{ landmarkId: "L1", notes: [0, 1, 2], canAnswer: true }]);
  const race = await Promise.all([chant("a", "answer"), chant("a", "answer")]);
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
  await f.restart();
  const final = (await f.view("a2")).body.match;
  assert.deepEqual(final.highFives, [{ landmarkId: "L1", count: 2, total: 2, sent: true }]);
  assert.deepEqual(final.chants, [{ landmarkId: "L1", notes: [0, 1, 2, 0, 1, 2], canAnswer: false }]);
  assert.deepEqual(final.standings, before.standings);
  assert.deepEqual(final.discoveries, before.discoveries);
  assert.deepEqual(final.rewardOffers, before.rewardOffers);
});
