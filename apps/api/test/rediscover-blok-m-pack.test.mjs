import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import * as api from "../dist/index.js";
import { createClaimTeamLobby } from "../dist/claim-engine/claim-team-lobby.js";
import { freezeTabletopManifest } from "../dist/claim-engine/claim-tabletop-manifest.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

const apiRoot = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = path.resolve(apiRoot, "../..");
const seedScript = path.join(apiRoot, "scripts/seed-official.mjs");

test("E15b Rediscover Blok M v1 bundle satisfies schema, effort distribution, connected routes, and unverified labeling", () => {
  const bundles = api.loadVersionedOfficialClaimBundles(undefined, { edition: "rediscover-blok-m", version: 1 });
  assert.equal(bundles.length, 1);
  const { pack, snapshot, manifest, validation } = bundles[0];
  assert.equal(validation.ok, true);
  assert.equal(manifest.stage, "private-candidate");
  assert.equal(manifest.packId, "official-rediscover-blok-m");
  assert.equal(manifest.version, 1);
  assert.equal(pack.meta.schemaVersion, "claim-city-rulebook-v2");
  assert.equal(pack.meta.isOfficial, true);
  assert.equal(pack.meta.priceIdr, 0);
  assert.equal(pack.session.durationMs, 120 * 60_000);
  assert.deepEqual(pack.geography.allowedTransitModes, ["walk"]);
  assert.equal("zones" in pack.geography, false);
  assert.equal("claimZonePolygons" in snapshot, false);
  assert.equal(pack.geography.landmarks.length, 16);

  // Verify effort tier distribution matches mission drafts: 3-4m x4, 5-6m x5, 7-8m x4, 9-10m x3,
  // plus multi-primitive challenge variety and strict no-photo enforcement on sensitive sites.
  const noPhotoLandmarks = new Set(["bm-masjid-al-azhar", "bm-sekretariat-asean", "bm-museum-polri"]);
  const tiers = { t1: 0, t2: 0, t3: 0, t4: 0 };
  const primitives = new Set();
  const inputModes = new Set();
  const mcqAnswers = new Set();
  const stepCounts = new Set();
  for (const lm of pack.geography.landmarks) {
    assert.equal(lm.fieldVerified, false, `${lm.id} must remain marked unverified`);
    assert.ok(lm.challenge, `${lm.id} requires a challenge`);
    if (noPhotoLandmarks.has(lm.id)) {
      assert.equal(lm.challenge.steps.some(s => s.primitive === "photo_proof"), false, `${lm.id} is a no-photo sensitive site`);
    }
    stepCounts.add(lm.challenge.steps.length);
    for (const step of lm.challenge.steps) {
      primitives.add(step.primitive);
      if (step.primitive === "observation_input") inputModes.add(step.inputMode);
      if (step.primitive === "observation_mcq") mcqAnswers.add(step.correctChoiceId);
    }
    const eff = lm.challenge.effortMinutes;
    if (eff <= 4) tiers.t1++;
    else if (eff <= 6) tiers.t2++;
    else if (eff <= 8) tiers.t3++;
    else tiers.t4++;
  }
  assert.deepEqual(tiers, { t1: 4, t2: 5, t3: 4, t4: 3 });
  assert.deepEqual([...primitives].sort(), ["observation_input", "observation_mcq", "photo_proof"]);
  assert.deepEqual([...inputModes].sort(), ["number", "text"]);
  assert.ok(mcqAnswers.size >= 3, `Expected varied MCQ answer positions, got ${[...mcqAnswers].join(",")}`);
  assert.ok(stepCounts.has(1) && stepCounts.has(2) && stepCounts.has(3), `Expected 1-, 2-, and 3-step challenges, got ${[...stepCounts].join(",")}`);

  // Verify tabletopPreset freezes cleanly and connects all 16 landmarks from both starts.
  assert.ok(manifest.tabletopPreset, "tabletopPreset must be bundled for no-JSON-import launch");
  const frozen = freezeTabletopManifest(manifest.tabletopPreset, pack, snapshot, ["east", "west"]);
  assert.ok(frozen, "tabletopPreset must pass freezeTabletopManifest");
  const adj = new Map(pack.geography.landmarks.map(l => [l.id, new Set()]));
  for (const route of frozen.routes) {
    adj.get(route.from).add(route.to);
    adj.get(route.to).add(route.from);
  }
  for (const start of frozen.starts) {
    const visited = new Set([start.landmarkId]);
    const queue = [start.landmarkId];
    while (queue.length) {
      const cur = queue.shift();
      for (const nxt of adj.get(cur)) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    assert.equal(visited.size, 16, `All 16 landmarks must be reachable from ${start.teamId} start ${start.landmarkId}`);
  }
});

test("E15b Rediscover Blok M seeds cleanly via CLI, stays private, strips answer keys, and launches Competitive Tabletop without manual JSON import", async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "kelana-blok-m-"));
  const dbPath = path.join(dir, "blok-m.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  // Create accounts on a running API server first, then close/reopen around CLI preview seeding.
  let clock = Date.parse("2026-12-02T03:00:00Z");
  const server1 = api.createSoloServer({ databasePath: dbPath, allowSandboxAuthOtp: true, now: () => clock });
  await new Promise(resolve => server1.listen(0, "127.0.0.1", resolve));
  const origin1 = `http://127.0.0.1:${server1.address().port}`;
  const org1 = (await signInWithSandboxOtp(makeClient(origin1), "organizer@blokm.test", "Panitia Blok M")).body.user;
  await signInWithSandboxOtp(makeClient(origin1), "west@blokm.test", "Kapten Barat");
  await signInWithSandboxOtp(makeClient(origin1), "outsider@blokm.test", "Tamu Luar");
  await new Promise(resolve => server1.close(resolve));

  // 1. Seed Rediscover Blok M v1 in preview mode via real CLI.
  const firstOut = JSON.parse(execFileSync("node", [
    seedScript, "--mode", "preview", "--edition", "rediscover-blok-m", "--version", "1",
    "--organizer", org1.userId, "--db", dbPath,
  ], { cwd: repoRoot, encoding: "utf8" }));
  assert.equal(firstOut.ok, true);
  assert.equal(firstOut.results[0].status, "seeded");
  assert.equal(firstOut.results[0].packId, "official-rediscover-blok-m");

  // 2. Repeat preview seed is an idempotent noop (no duplicate version).
  const repeatOut = JSON.parse(execFileSync("node", [
    seedScript, "--mode", "preview", "--edition", "rediscover-blok-m", "--version", "1",
    "--organizer", org1.userId, "--db", dbPath,
  ], { cwd: repoRoot, encoding: "utf8" }));
  assert.equal(repeatOut.ok, true);
  assert.equal(repeatOut.results[0].status, "noop");

  // 3. Release mode fails closed (candidate is private-candidate without releaseApproval).
  assert.throws(() => execFileSync("node", [
    seedScript, "--mode", "release", "--edition", "rediscover-blok-m", "--version", "1", "--db", dbPath,
  ], { cwd: repoRoot, encoding: "utf8", stdio: "pipe" }));

  // 4. Start API server and verify public isolation, Studio answer-key stripping, and preset Tabletop play!
  clock += 15 * 60_000; // New device sign-ins share the previous server's rolling OTP allowance.
  const server = api.createSoloServer({ databasePath: dbPath, allowSandboxAuthOtp: true, now: () => clock });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const orgClient = makeClient(origin);
  const westClient = makeClient(origin);
  const outClient = makeClient(origin);
  const orgUser = (await signInWithSandboxOtp(orgClient, "organizer@blokm.test", "Panitia Blok M")).body.user;
  const westUser = (await signInWithSandboxOtp(westClient, "west@blokm.test", "Kapten Barat")).body.user;
  await signInWithSandboxOtp(outClient, "outsider@blokm.test", "Tamu Luar");

  // Public catalog omits official-rediscover-blok-m while preserving official Hide & Seek.
  const catalog = (await outClient.get("/api/rulebooks/catalog")).body;
  assert.equal(catalog.editions.some(item => item.packId === "official-rediscover-blok-m"), false);
  assert.ok(catalog.editions.some(item => item.packId === "official-jakarta-compact-seek"));

  // Outsider Studio does not see the organizer's private official preview draft.
  const outStudio = (await outClient.get("/api/rulebooks?role=writer")).body;
  assert.equal(outStudio.versions.some(v => v.packId === "official-rediscover-blok-m"), false);

  // Organizer Studio receives sanitized draft + tabletopPreset with ZERO answer keys leaked.
  const orgStudio = (await orgClient.get("/api/rulebooks?role=writer")).body;
  const draft = orgStudio.versions.find(v => v.packId === "official-rediscover-blok-m" && v.version === 1);
  assert.ok(draft, "Organizer must see seeded Rediscover Blok M preview draft");
  assert.equal(draft.status, "draft");
  assert.ok(draft.tabletopPreset, "Organizer preview draft must expose tabletopPreset");
  assert.doesNotMatch(JSON.stringify(draft), /correctChoiceId|acceptedAnswers|numericRange|learningExplanation/);

  // Create Competitive Tabletop lobby directly from draft.tabletopPreset (no manual JSON crafting).
  const key = { packId: "official-rediscover-blok-m", version: 1, roomMode: "competitive-tabletop" };
  const create = await orgClient.post("/api/rulebooks", {
    ...key,
    type: "create-claim-team-lobby",
    speed: 4,
    roster: [
      { teamId: "east", captainId: orgUser.userId, memberIds: [orgUser.userId] },
      { teamId: "west", captainId: westUser.userId, memberIds: [westUser.userId] },
    ],
    manifest: {
      starts: draft.tabletopPreset.starts,
      routes: draft.tabletopPreset.routes,
      challenges: draft.tabletopPreset.challenges,
    },
  });
  assert.equal(create.status, 200, JSON.stringify(create.body));

  // Outsider is denied access to the private tabletop room.
  const outRead = await outClient.post("/api/rulebooks", { ...key, type: "read-claim-team-lobby" });
  assert.equal(outRead.status, 404);

  // Both captains ready up and organizer starts the 120-minute match.
  assert.equal((await orgClient.post("/api/rulebooks", { ...key, type: "set-claim-team-ready", ready: true })).status, 200);
  assert.equal((await westClient.post("/api/rulebooks", { ...key, type: "set-claim-team-ready", ready: true })).status, 200);
  assert.equal((await orgClient.post("/api/rulebooks", { ...key, type: "start-claim-team-match" })).status, 200);

  const started = await orgClient.post("/api/rulebooks", { ...key, type: "read-claim-team-match" });
  assert.equal(started.status, 200);
  assert.equal(started.body.match.deadline - started.body.match.now, 120 * 60_000);
  assert.equal(started.body.match.landmarks.length, 16);
  assert.equal(started.body.tabletop.movement.atLandmarkId, "bm-taman-literasi");

  // Team East travels from bm-taman-literasi to bm-blok-m-square along the preset route!
  const travel = await orgClient.post("/api/rulebooks", {
    ...key,
    type: "claim-team-match-action",
    action: { type: "travel", actionId: "walk-1", landmarkId: "bm-blok-m-square" },
  });
  assert.equal(travel.status, 200, JSON.stringify(travel.body));
  clock += 10 * 60_000; // 40 game minutes at 4x -> arrives cleanly!
  const arrived = await orgClient.post("/api/rulebooks", { ...key, type: "read-claim-team-match" });
  assert.equal(arrived.body.tabletop.movement.atLandmarkId, "bm-blok-m-square");
});

test("E15b Rediscover Blok M live challenges complete end-to-end across MCQ, text/number input, photo proof, and multi-step missions", async () => {
  const [{ pack, snapshot }] = api.loadVersionedOfficialClaimBundles(undefined, { edition: "rediscover-blok-m", version: 1 });
  let clock = 1_800_000_000_000;
  const lobby = createClaimTeamLobby(pack.session, [
    { teamId: "east", captainId: "c1", memberIds: ["c1", "m1"] },
    { teamId: "west", captainId: "c2", memberIds: ["c2", "m2"] },
  ], () => true);
  let storedPhotoBatches = 0;
  const match = api.createClaimTeamMatch({
    pack, snapshot, lobby, now: () => clock,
    storePhotos: (_attemptId, _photos, canCommit) => {
      if (!canCommit()) return undefined;
      storedPhotoBatches++;
      return { discard: () => { storedPhotoBatches--; } };
    },
  });

  const samplePhoto = (await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 30, g: 90, b: 60 } } })
    .jpeg().toBuffer()).toString("base64");

  const beforeView = match.view("c1");
  for (const lm of pack.geography.landmarks) {
    const viewLm = beforeView.landmarks.find(item => item.id === lm.id);
    assert.equal(viewLm.challengeStepCount, lm.challenge.steps.length, `${lm.id} should expose challengeStepCount`);
  }

  let expectedPhotoLandmarks = 0;
  for (const [index, lm] of pack.geography.landmarks.entries()) {
    const fix = { latitude: lm.latitude, longitude: lm.longitude, accuracy: 10, timestamp: clock };
    const started = match.start("c1", { landmarkId: lm.id, actionId: `start-${index}`, fix });
    assert.equal(started.ok, true, `${lm.id} start failed: ${JSON.stringify(started)}`);
    const active = match.view("c1").attempt;
    assert.equal(active.steps.length, lm.challenge.steps.length);

    const responses = lm.challenge.steps.map(step => {
      if (step.primitive === "observation_mcq") return { choiceId: step.correctChoiceId };
      if (step.primitive === "observation_input") {
        return { inputValue: step.acceptedAnswers?.[0] ?? String(step.numericRange.min) };
      }
      return { photoBase64: samplePhoto };
    });
    if (lm.challenge.steps.some(step => step.primitive === "photo_proof")) expectedPhotoLandmarks++;

    clock += 1000;
    const submitFix = { latitude: lm.latitude, longitude: lm.longitude, accuracy: 10, timestamp: clock };
    const submitted = await match.submit("c1", {
      attemptId: started.attemptId, actionId: `submit-${index}`, fix: submitFix, responses,
    });
    assert.equal(submitted.ok, true, `${lm.id} submit failed: ${JSON.stringify(submitted)}`);
  }

  const afterView = match.view("c1");
  assert.equal(afterView.discoveries.length, 16);
  assert.equal(storedPhotoBatches, expectedPhotoLandmarks);
  assert.ok(expectedPhotoLandmarks >= 5, `Expected photo missions across non-sensitive sites, got ${expectedPhotoLandmarks}`);
});
