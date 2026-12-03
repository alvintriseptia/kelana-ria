import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createSoloServer, loadVersionedOfficialClaimBundles } from "../dist/index.js";
import { freezeTabletopManifest } from "../dist/claim-engine/claim-tabletop-manifest.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

const edition = "jakarta-edition";
const packId = "official-jakarta-edition";
const version = 1;
const filter = { edition, version };
const seedScript = fileURLToPath(new URL("../scripts/seed-official.mjs", import.meta.url));
const eightHours = 480 * 60_000;

test("E15c Jakarta v1 pins the private candidate rules and connects the desk subset", () => {
  const bundles = loadVersionedOfficialClaimBundles(undefined, filter);
  assert.equal(bundles.length, 1);
  const [{ pack, snapshot, manifest, validation }] = bundles;
  assert.ok(validation.ok);
  assert.equal(manifest.stage, "private-candidate");
  assert.equal(manifest.packId, packId);
  assert.deepEqual(pack.session, {
    minTeams: 2, maxTeams: 4, minTeamSize: 2, maxTeamSize: 3, durationMs: eightHours,
    ownershipPolicy: "first-claim", startPolicy: "dispersed",
    tacticalDeckPreset: "no-fog-or-shields", rewardPolicy: "extended-effort",
  });
  assert.deepEqual(pack.geography.allowedTransitModes, ["walk", "mrt", "krl", "transjakarta"]);
  const landmarks = pack.geography.landmarks;
  assert.equal(landmarks.length, 13);
  assert.equal(new Set(landmarks.map(point => point.district)).size, 7);
  assert.equal(landmarks.some(point => point.id === "jkt-gbk"), false);
  assert.equal(landmarks.find(point => point.id === "jkt-monas").challenge.effortMinutes, 16);
  for (const point of landmarks) {
    assert.equal(point.fieldVerified, false);
    assert.ok(point.challenge.steps.every(step => step.prompt.startsWith("[Simulasi privat]")));
  }
  const frozen = freezeTabletopManifest(manifest.tabletopPreset, pack, snapshot, ["east", "west"]);
  assert.ok(frozen);
  assert.notEqual(frozen.starts[0].landmarkId, frozen.starts[1].landmarkId);
  const reachable = new Set([frozen.starts[0].landmarkId]);
  for (const id of reachable) {
    for (const { from, to } of frozen.routes) {
      if (id === from) reachable.add(to);
      if (id === to) reachable.add(from);
    }
  }
  assert.equal(reachable.size, landmarks.length);
});

test("E15c seeded Jakarta stays private and recovers a permanent claim with the reduced deck", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kelana-jakarta-candidate-"));
  const databasePath = join(directory, "jakarta.sqlite");
  let clock = 1_800_000_000_000;
  let server;
  let port = 0;
  const open = async () => {
    server = createSoloServer({ databasePath, now: () => clock, allowSandboxAuthOtp: true });
    await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
    port = server.address().port;
  };
  const close = async () => {
    if (!server) return;
    const old = server;
    server = undefined;
    await new Promise(resolve => old.close(resolve));
  };
  try {
    await open();
    const origin = `http://127.0.0.1:${port}`;
    const newClient = () => {
      const client = makeClient(origin);
      const headers = { connection: "close" };
      return { get: route => client.get(route, headers), post: (route, body) => client.post(route, body, headers) };
    };
    const host = newClient();
    const guest = newClient();
    const outsider = newClient();
    const { user: organizer } = (await signInWithSandboxOtp(host, "host@jakarta.test")).body;
    const { user: captain } = (await signInWithSandboxOtp(guest, "guest@jakarta.test")).body;
    const { user: eastMember } = (await signInWithSandboxOtp(newClient(), "east-member@jakarta.test")).body;
    const { user: westMember } = (await signInWithSandboxOtp(newClient(), "west-member@jakarta.test")).body;
    await signInWithSandboxOtp(outsider, "outsider@jakarta.test");
    await close();

    const runSeed = (mode, fields = []) => JSON.parse(execFileSync(process.execPath, [
      seedScript, "--mode", mode, "--edition", edition, "--version", String(version), "--db", databasePath, ...fields,
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
    const seedOptions = ["--organizer", organizer.userId];
    assert.equal(runSeed("preview", seedOptions).results[0].status, "seeded");
    assert.equal(runSeed("preview", seedOptions).results[0].status, "noop");
    assert.throws(() => runSeed("release"));
    await open();

    const api = "/api/rulebooks";
    const catalog = (await outsider.get(api + "/catalog")).body.editions;
    assert.ok(catalog.some(item => item.packId === "official-jakarta-compact-seek"));
    assert.ok(catalog.every(item => item.packId !== packId));
    const { previews } = (await host.get(api + "/catalog/previews")).body;
    const card = previews.find(item => item.packId === packId);
    assert.equal(card.ownershipPolicy, "first-claim");
    assert.equal(card.startPolicy, "dispersed");
    assert.equal(card.tacticalDeckSummary.totalCards, 49);
    assert.deepEqual((await outsider.get(api + "/catalog/previews")).body.previews, []);
    const preview = (await host.get(api + "?role=writer")).body.versions.find(record => record.packId === packId);
    assert.equal(preview.version, version);
    assert.doesNotMatch(JSON.stringify(preview), /acceptedAnswers|correctChoiceId|learningExplanation/);
    assert.ok(preview.tabletopPreset.routes.length);
    const key = { packId, version, roomMode: "competitive-tabletop" };
    const send = async (client, type, fields = {}, status = 200) => {
      const response = await client.post(api, { ...key, type, ...fields });
      assert.equal(response.status, status, JSON.stringify(response.body));
      return response.body;
    };
    const action = (client, fields, status) => send(client, "claim-team-match-action", { action: fields }, status);
    const { starts, routes } = preview.tabletopPreset;
    // Fix one outcome and duration for this synthetic API run.
    await send(host, "create-claim-team-lobby", {
      speed: 4,
      manifest: { starts, routes, challenges: [{ landmarkId: "jkt-monas", durationMs: 4_000, successProbability: 1 }] },
      roster: [
        { teamId: "east", captainId: organizer.userId, memberIds: [organizer.userId] },
        { teamId: "west", captainId: captain.userId, memberIds: [captain.userId] },
      ],
    });
    await send(outsider, "read-claim-team-lobby", {}, 404);
    await send(host, "set-claim-team-ready", { ready: true });
    await send(guest, "set-claim-team-ready", { ready: true });
    const started = await send(host, "start-claim-team-match");
    assert.equal(started.match.deadline - started.match.now, eightHours);
    assert.equal(started.match.ownershipPolicy, "first-claim");
    assert.equal(started.tabletop.movement.atLandmarkId, "jkt-monas");
    assert.equal((await send(guest, "read-claim-team-match")).tabletop.movement.atLandmarkId, "jkt-m-bloc");
    await action(host, { type: "start", actionId: "monas-start", landmarkId: "jkt-monas" });
    clock += 1_000;
    const awarded = await send(host, "read-claim-team-match");
    assert.deepEqual(awarded.match.landmarks.find(point => point.id === "jkt-monas").ownership,
      { status: "claimed", ownerTeamId: "east" });
    assert.equal(awarded.match.permanentLockToken.status, "unavailable");
    assert.equal(awarded.match.claimRight, null);
    assert.equal((await action(host, { type: "permanent-lock", actionId: "lock", landmarkId: "jkt-monas" }, 400)).error, "lock-unavailable");
    assert.equal((await action(host, { type: "activate-shield", actionId: "shield", instanceId: "excluded",
      landmarkId: "jkt-monas", expectedProtectedUntil: awarded.match.now }, 400)).error, "shield-unavailable");
    const [offer] = awarded.match.rewardOffers;
    assert.deepEqual([offer.drawCount, offer.keepLimit], [4, 2]);
    await close();
    const db = new DatabaseSync(databasePath);
    try {
      const { payload } = db.prepare("SELECT payload FROM claim_team_rooms").get();
      const frozen = JSON.parse(payload);
      assert.equal(frozen.pack.meta.version, version);
      const { cards } = frozen.match.tacticalDeck;
      assert.equal(cards.length, 49);
      assert.equal(new Set(cards.map(card => card.cardType)).size, 19);
      assert.ok(cards.every(card => !["fog", "fragile-shield", "shield"].includes(card.cardType)));
    } finally {
      db.close();
    }
    await open();
    assert.deepEqual((await send(host, "read-claim-team-match")).match.rewardOffers, [offer]);
    await send(outsider, "read-claim-team-match", {}, 404);
    assert.equal((await action(host, { type: "start", actionId: "monas-repeat", landmarkId: "jkt-monas" }, 400)).error,
      "landmark-claimed");

    const roomMode = "real-gps";
    const fieldRoster = [
      { teamId: "east", captainId: organizer.userId, memberIds: [organizer.userId, eastMember.userId] },
      { teamId: "west", captainId: captain.userId, memberIds: [captain.userId, westMember.userId] },
    ];
    const lobby = await send(host, "create-claim-team-lobby", { roomMode, roster: fieldRoster });
    assert.deepEqual(lobby.lobby.teams.map(team => team.memberCount), [2, 2]);
    assert.deepEqual(lobby.room.briefing, { startPolicy: "dispersed", durationMs: eightHours });
    await send(outsider, "read-claim-team-lobby", { roomMode }, 404);
  } finally {
    await close();
    await rm(directory, { recursive: true, force: true });
  }
});
