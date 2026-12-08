import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as api from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";
import { buildSyntheticLegacyClaimFixture } from "./fixtures/legacy-claim-fixture.mjs";

const T0 = 1_800_000_000_000;
const seedScript = fileURLToPath(new URL("../scripts/seed-official.mjs", import.meta.url));

function writeOfficialBundle(packsDir, {
  edition = "sample-official",
  packId = "official-sample-claim",
  version = 1,
  title = "Sample Official Claim (Synthetic)",
  stage = "synthetic-fixture",
  tamperHash = false,
  releaseApproval,
  mutatePack,
} = {}) {
  const base = claimTeamDraft(packId);
  base.pack.meta.version = version;
  base.pack.meta.isOfficial = true;
  base.pack.meta.title = title;
  base.pack.meta.priceIdr = 0;
  base.pack.geography.landmarks = [
    {
      ...base.pack.geography.landmarks[0],
      id: "lm-alpha",
      name: "Landmark Alpha QA",
      challenge: {
        timeLimitMs: 180_000,
        effortMinutes: 5,
        narrativeHook: "Amati penanda masuk sintetis.",
        learningExplanation: "Penjelasan rahasia sisi server.",
        steps: [
          {
            primitive: "observation_mcq",
            prompt: "Warna papan sintetis?",
            choices: [
              { id: "c1", label: "Biru" },
              { id: "c2", label: "Hijau" },
            ],
            correctChoiceId: "c1",
          },
        ],
      },
    },
    {
      ...base.pack.geography.landmarks[0],
      id: "lm-beta",
      name: "Landmark Beta QA",
      latitude: -6.248,
      longitude: 106.803,
      challenge: {
        timeLimitMs: 180_000,
        effortMinutes: 5,
        steps: [
          {
            primitive: "observation_input",
            prompt: "Berapa jumlah pilar sintetis?",
            inputMode: "number",
            acceptedAnswers: ["4"],
            numericRange: { min: 4, max: 4 },
          },
        ],
      },
    },
  ];
  if (mutatePack) mutatePack(base.pack, base.snapshot);
  base.snapshot.hash = api.computeGeoSnapshotHash(base.snapshot);
  base.pack.geography.geoSnapshotHash = base.snapshot.hash;
  const contentHash = api.computeOfficialBundleHash(base.pack, base.snapshot);
  const manifest = {
    schemaVersion: "official-claim-bundle-v1",
    packId,
    version,
    edition,
    stage,
    contentHash: tamperHash ? "0".repeat(64) : contentHash,
    provenance: {
      author: "Kelana QA Fixture",
      source: "synthetic-unit-test",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    ...(releaseApproval ? { releaseApproval: releaseApproval === "valid" ? {
      ownerApproved: true,
      approvedAt: "2026-12-01T00:00:00.000Z",
      evidenceRef: "https://github.com/alvintriseptia/kelana-ria/issues/340#synthetic",
      packId,
      version,
      contentHash,
    } : releaseApproval } : {}),
  };
  const bundleDir = join(packsDir, edition, `v${version}`);
  mkdirSync(bundleDir, { recursive: true });
  writeFileSync(join(bundleDir, "pack.json"), JSON.stringify(base.pack, null, 2));
  writeFileSync(join(bundleDir, "geo.json"), JSON.stringify(base.snapshot, null, 2));
  writeFileSync(join(bundleDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  return { bundleDir, pack: base.pack, snapshot: base.snapshot, manifest, contentHash };
}

test("versioned official Claim bundle loader validates schema, hash, provenance, and rejects obsolete dummy IDs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-bundle-loader-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  assert.deepEqual(api.loadOfficialClaimPacks(), []);

  const valid = writeOfficialBundle(dir, { edition: "alpha", packId: "official-alpha-claim", version: 1 });
  const loaded = api.loadVersionedOfficialClaimBundles(dir, { edition: "alpha", version: 1 });
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].pack.meta.packId, "official-alpha-claim");
  assert.equal(loaded[0].contentHash, valid.contentHash);
  assert.equal(loaded[0].validation.ok, true);

  const tamperedDir = mkdtempSync(join(tmpdir(), "kelana-bundle-tamper-"));
  t.after(() => rmSync(tamperedDir, { recursive: true, force: true }));
  writeOfficialBundle(tamperedDir, { edition: "tampered", packId: "official-tampered", tamperHash: true });
  assert.throws(() => api.loadVersionedOfficialClaimBundles(tamperedDir), /contentHash mismatch/);

  const dummyDir = mkdtempSync(join(tmpdir(), "kelana-bundle-dummy-"));
  t.after(() => rmSync(dummyDir, { recursive: true, force: true }));
  writeOfficialBundle(dummyDir, { edition: "compact", packId: "official-jakarta-compact-claim" });
  assert.throws(() => api.loadVersionedOfficialClaimBundles(dummyDir), /obsolete dummy Claim ID/);

  const legacyDir = mkdtempSync(join(tmpdir(), "kelana-bundle-legacy-"));
  t.after(() => rmSync(legacyDir, { recursive: true, force: true }));
  writeOfficialBundle(legacyDir, {
    edition: "bad-rules",
    packId: "official-bad-rules",
    mutatePack: (pack) => { pack.geography.zones = []; },
  });
  assert.throws(() => api.loadVersionedOfficialClaimBundles(legacyDir), /unsupported-claim-zone/);
});

test("preview seeding isolates official bundles from public catalog, strips server-side answer keys, and supports private frozen tabletop", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-preview-seed-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = join(dir, "preview.sqlite");
  const packsDir = join(dir, "packs");
  writeOfficialBundle(packsDir, { edition: "blokm-synth", packId: "official-blokm-synth", version: 1 });

  let server = api.createSoloServer({ databasePath: dbPath, now: () => T0, allowSandboxAuthOtp: true });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const organizer = makeClient(origin);
  const captainB = makeClient(origin);
  const outsider = makeClient(origin);
  const orgUser = (await signInWithSandboxOtp(organizer, "org-preview@kelana.test", "Koordinator")).body.user;
  const capBUser = (await signInWithSandboxOtp(captainB, "cap-b-preview@kelana.test", "Kapten B")).body.user;
  await signInWithSandboxOtp(outsider, "outsider-preview@kelana.test", "Tamu Luar");
  await new Promise((resolve) => server.close(resolve));

  // Seed in preview mode via store + verify repeated seed is no-op and production env fails closed.
  const auth = api.authStore(dbPath);
  const store = api.rulebookStore(dbPath, { now: () => T0, hasAccount: auth.hasUser });
  const bundles = api.loadVersionedOfficialClaimBundles(packsDir);
  assert.equal(
    store.seedOfficialClaimBundle({
      mode: "preview", bundle: bundles[0], organizerUserId: orgUser.userId, env: { NODE_ENV: "production" },
    }).error,
    "production-preview-prohibited",
  );
  assert.equal(
    store.seedOfficialClaimBundle({
      mode: "preview", bundle: bundles[0], organizerUserId: "nonexistent-user", env: { NODE_ENV: "test" },
    }).error,
    "organizer-not-found",
  );
  const dry = store.seedOfficialClaimBundles({
    mode: "preview", bundles, organizerUserId: orgUser.userId, dryRun: true, env: { NODE_ENV: "test" },
  });
  assert.equal(dry.ok, true);
  assert.equal(dry.results[0].status, "dry-run");
  assert.equal(store.listAllVersions().some((r) => r.packId === "official-blokm-synth"), false);

  const first = store.seedOfficialClaimBundles({
    mode: "preview", bundles, organizerUserId: orgUser.userId, env: { NODE_ENV: "test" },
  });
  assert.equal(first.ok, true);
  assert.equal(first.results[0].status, "seeded");

  const repeat = store.seedOfficialClaimBundles({
    mode: "preview", bundles, organizerUserId: orgUser.userId, env: { NODE_ENV: "test" },
  });
  assert.equal(repeat.ok, true);
  assert.equal(repeat.results[0].status, "noop");
  store.close();
  auth.close();

  // Use fresh device sessions after the rolling send window. The OTP allowance persists across restart.
  server = api.createSoloServer({ databasePath: dbPath, now: () => T0 + 15 * 60_000, allowSandboxAuthOtp: true });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin2 = `http://127.0.0.1:${server.address().port}`;
  const org2 = makeClient(origin2);
  const capB2 = makeClient(origin2);
  const out2 = makeClient(origin2);
  await signInWithSandboxOtp(org2, "org-preview@kelana.test", "Koordinator");
  await signInWithSandboxOtp(capB2, "cap-b-preview@kelana.test", "Kapten B");
  await signInWithSandboxOtp(out2, "outsider-preview@kelana.test", "Tamu Luar");

  const catalog = (await out2.get("/api/rulebooks/catalog")).body;
  assert.equal(catalog.editions.some((e) => e.packId === "official-blokm-synth"), false);
  assert.ok(catalog.editions.some((e) => e.packId === "official-jakarta-compact-seek"));

  // Unauthorized user cannot see preview draft in Studio or create a tabletop lobby on it.
  const outStudio = (await out2.get("/api/rulebooks?role=writer")).body;
  assert.equal(outStudio.versions.some((v) => v.packId === "official-blokm-synth"), false);
  const outLobby = await out2.post("/api/rulebooks", {
    type: "create-claim-team-lobby", packId: "official-blokm-synth", version: 1, roomMode: "competitive-tabletop",
    teams: [{ id: "east", name: "Tim Timur", captainUserId: orgUser.userId, memberUserIds: [orgUser.userId] }],
  });
  assert.ok(outLobby.status === 403 || outLobby.status === 404, `Expected 403/404, got ${outLobby.status}`);

  // Authorized organizer sees preview draft in Studio with server-side answer keys stripped.
  const orgStudio = (await org2.get("/api/rulebooks?role=writer")).body;
  const previewRecord = orgStudio.versions.find((v) => v.packId === "official-blokm-synth" && v.version === 1);
  assert.ok(previewRecord);
  assert.equal(previewRecord.isOfficial, true);
  assert.equal(previewRecord.status, "draft");
  assert.doesNotMatch(JSON.stringify(previewRecord), /correctChoiceId|acceptedAnswers|numericRange|Penjelasan rahasia/);

  // Creator submit/delete routes must reject official preview drafts.
  assert.equal((await org2.post("/api/rulebooks", { type: "submit-draft", packId: "official-blokm-synth", version: 1 })).status, 400);
  assert.equal((await org2.post("/api/rulebooks", { type: "delete-draft", packId: "official-blokm-synth", version: 1 })).status, 404);

  // Authorized organizer can freeze a private Competitive Tabletop lobby on the preview-seeded official bundle.
  const [lmA, lmB] = previewRecord.pack.geography.landmarks;
  const manifest = {
    starts: [
      { teamId: "east", landmarkId: lmA.id },
      { teamId: "west", landmarkId: lmB.id },
    ],
    routes: [
      { from: lmA.id, to: lmB.id, path: [lmA, lmB].map(({ latitude, longitude }) => ({ latitude, longitude })) },
    ],
    challenges: [
      { landmarkId: lmA.id, durationMs: 5_000, successProbability: 1 },
      { landmarkId: lmB.id, durationMs: 5_000, successProbability: 1 },
    ],
  };
  const createLobby = await org2.post("/api/rulebooks", {
    type: "create-claim-team-lobby",
    packId: "official-blokm-synth",
    version: 1,
    roomMode: "competitive-tabletop",
    speed: 2,
    manifest,
    roster: [
      { teamId: "east", captainId: orgUser.userId, memberIds: [orgUser.userId] },
      { teamId: "west", captainId: capBUser.userId, memberIds: [capBUser.userId] },
    ],
  });
  assert.equal(createLobby.status, 200, JSON.stringify(createLobby.body));
  assert.ok([403, 404].includes((await out2.post("/api/rulebooks", {
    type: "read-claim-team-lobby", packId: "official-blokm-synth", version: 1, roomMode: "competitive-tabletop",
  })).status));

  // Editable preview iteration with changed content must NOT mutate a frozen tabletop room; explicit v2 succeeds cleanly.
  const packsDirV1Mod = join(dir, "packs-v1-mod");
  writeOfficialBundle(packsDirV1Mod, {
    edition: "blokm-synth", packId: "official-blokm-synth", version: 1, title: "Modified v1 While Frozen",
  });
  const packsDirV2 = join(dir, "packs-v2");
  writeOfficialBundle(packsDirV2, {
    edition: "blokm-synth", packId: "official-blokm-synth", version: 2, title: "Explicit Version 2",
  });
  const authCheck = api.authStore(dbPath);
  const storeCheck = api.rulebookStore(dbPath, { now: () => T0 + 1000, hasAccount: authCheck.hasUser });
  const frozenReject = storeCheck.seedOfficialClaimBundles({
    mode: "preview",
    bundles: api.loadVersionedOfficialClaimBundles(packsDirV1Mod),
    organizerUserId: orgUser.userId,
    env: { NODE_ENV: "test" },
  });
  assert.equal(frozenReject.ok, false);
  assert.equal(frozenReject.error, "frozen-room-exists");

  // Atomic multi-bundle rejection: v2 + conflicting v1 in one batch writes NEITHER.
  const mixedBatch = storeCheck.seedOfficialClaimBundles({
    mode: "preview",
    bundles: [
      ...api.loadVersionedOfficialClaimBundles(packsDirV2),
      ...api.loadVersionedOfficialClaimBundles(packsDirV1Mod),
    ],
    organizerUserId: orgUser.userId,
    env: { NODE_ENV: "test" },
  });
  assert.equal(mixedBatch.ok, false);
  assert.equal(storeCheck.listAllVersions().some((r) => r.packId === "official-blokm-synth" && r.version === 2), false);

  // Explicit v2 alone succeeds without touching v1 or its frozen tabletop room.
  const v2Res = storeCheck.seedOfficialClaimBundles({
    mode: "preview",
    bundles: api.loadVersionedOfficialClaimBundles(packsDirV2),
    organizerUserId: orgUser.userId,
    env: { NODE_ENV: "test" },
  });
  assert.equal(v2Res.ok, true);
  assert.equal(v2Res.results[0].status, "seeded");
  storeCheck.close();
  authCheck.close();
});

test("release mode requires owner approval and field-ready landmarks, and pause/withdraw preserves active rooms", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-release-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = join(dir, "release.sqlite");
  const packsDir = join(dir, "packs");
  writeOfficialBundle(packsDir, { edition: "cand", packId: "official-cand-claim", version: 1, stage: "private-candidate" });
  writeOfficialBundle(packsDir, {
    edition: "approved-synth", packId: "official-approved-synth", version: 1, stage: "approved-release", releaseApproval: "valid",
    mutatePack(pack) {
      delete pack.geography.landmarks[0].challenge;
    },
  });

  const store = api.rulebookStore(dbPath, { now: () => T0 });
  t.after(() => store.close());

  const cand = api.loadVersionedOfficialClaimBundles(packsDir, { edition: "cand" })[0];
  assert.equal(
    store.seedOfficialClaimBundle({
      mode: "release", bundle: cand, env: { ALLOW_PUBLIC_CLAIM: "1", ENABLE_CLAIM: "1" },
    }).error,
    "release-approval-missing",
  );

  const approved = api.loadVersionedOfficialClaimBundles(packsDir, { edition: "approved-synth" })[0];
  assert.equal(
    store.seedOfficialClaimBundle({
      mode: "release", bundle: approved, env: { ALLOW_PUBLIC_CLAIM: "1", ENABLE_CLAIM: "1" },
    }).error,
    "claim-edition-not-ready-for-free-release",
  );
  assert.equal(store.listPublicListings("claim-the-city").length, 0);

  // Independent per-edition pause on Hide & Seek removes only that edition while preserving active room + other editions.
  const compactSeek = store.listPublicListings("hide-and-seek").find((l) => l.packId === "official-jakarta-compact-seek");
  assert.ok(compactSeek);
  const activeSeek = store.createFreeRoomFromRulebook(compactSeek.packId, compactSeek.version, "host-1", "Host", T0);
  assert.equal(activeSeek.ok, true);
  const paused = store.setOfficialEditionAvailability({
    packId: compactSeek.packId, version: compactSeek.version, action: "pause", reason: "maintenance-window",
  });
  assert.equal(paused.ok, true);
  const listingsAfterPause = store.listPublicListings("hide-and-seek");
  assert.equal(listingsAfterPause.some((l) => l.packId === compactSeek.packId), false);
  assert.equal(listingsAfterPause.some((l) => l.packId === "official-jakarta-wide-seek"), true);
  assert.equal(
    store.createFreeRoomFromRulebook(compactSeek.packId, compactSeek.version, "host-2", "Host 2", T0 + 1000).error,
    "pack-unavailable",
  );
  // Existing active room remains readable and alive.
  const activeView = store.viewRoom(activeSeek.roomCode, "host-1", T0 + 1000);
  assert.ok(activeView && activeView.room);
});

test("released Claim editions open independent public-group lobbies while keeping candidate content private", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-public-claim-"));
  const databasePath = join(dir, "rulebooks.sqlite");
  const packId = "official-public-claim-qa";
  const version = 2;
  writeOfficialBundle(dir, {
    packId, version, stage: "approved-release", releaseApproval: "valid",
    mutatePack(pack) {
      // Simulate an approved asset in the disposable test database.
      for (const landmark of pack.geography.landmarks) landmark.fieldVerified = true;
    },
  });
  const [bundle] = api.loadVersionedOfficialClaimBundles(dir, { edition: "sample-official" });
  const store = api.rulebookStore(databasePath, { now: () => T0 });
  assert.equal(store.seedOfficialClaimBundle({ mode: "release", bundle, dryRun: true }).status, "dry-run");
  assert.deepEqual(store.listPublicListings("claim-the-city"), []);
  assert.equal(store.seedOfficialClaimBundle({ mode: "release", bundle }).status, "seeded");
  assert.equal(store.seedOfficialClaimBundle({ mode: "release", bundle }).status, "noop");
  store.close();

  const server = api.createSoloServer({ databasePath, now: () => T0, allowSandboxAuthOtp: true });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const guest = makeClient(origin);
  const players = await Promise.all(["host", "captain", "east", "west", "outsider"].map(async name => {
    const client = makeClient(origin);
    const { user } = (await signInWithSandboxOtp(client, `${name}@public-qa.test`)).body;
    return { client, id: user.userId };
  }));
  const [host, captain, east, west, outsider] = players;
  const catalog = await guest.get("/api/rulebooks/catalog");
  assert.ok(catalog.body.editions.some(edition => edition.packId === "official-jakarta-compact-seek"));
  assert.deepEqual(catalog.body.editions.filter(edition => edition.format === "claim-the-city").map(edition => [edition.packId, edition.version]),
    [[packId, version]]);
  assert.doesNotMatch(JSON.stringify(catalog.body), /correctChoiceId|acceptedAnswers/);
  const endpoint = "/api/rulebooks";
  const create = {
    packId, version, type: "create-public-claim-lobby", requestId: "public-room-1",
    roster: [
      { teamId: "east", captainId: host.id, memberIds: [host.id, east.id] },
      { teamId: "west", captainId: captain.id, memberIds: [captain.id, west.id] },
    ],
  };
  assert.equal((await guest.post(endpoint, create)).status, 401);
  assert.equal((await host.client.post(endpoint, { ...create, packId: "official-jakarta-edition", version: 1 })).status, 404);
  const opened = await host.client.post(endpoint, create);
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  const publicRoom = opened.body.publicRoom;
  assert.match(publicRoom, /^C-[a-f0-9]{32}$/);
  assert.equal((await host.client.post(endpoint, create)).body.publicRoom, publicRoom);
  const other = await host.client.post(endpoint, { ...create, requestId: "public-room-2" });
  assert.equal(other.status, 200, JSON.stringify(other.body));
  assert.notEqual(other.body.publicRoom, publicRoom);

  const action = (player, type, fields = {}) =>
    player.client.post(endpoint, { packId, version, publicRoom, type, ...fields });
  assert.equal((await action(outsider, "read-claim-team-lobby")).status, 404);
  assert.equal((await action(captain, "read-claim-team-lobby")).body.lobby.isOrganizer, false);
  assert.equal((await action(captain, "start-claim-team-match")).status, 403);
  assert.equal((await action(host, "set-claim-team-ready", { ready: true })).status, 200);
  assert.equal((await action(captain, "set-claim-team-ready", { ready: true })).status, 200);
  assert.equal((await action(host, "start-claim-team-match")).status, 200);
  const playing = await action(captain, "read-claim-team-match");
  assert.equal(playing.status, 200);
  assert.equal(playing.body.field.map.landmarks.length, 2);
  assert.doesNotMatch(JSON.stringify(playing.body), /correctChoiceId|acceptedAnswers/);
  assert.equal((await action(host, "read-claim-team-lobby", { publicRoom: other.body.publicRoom })).body.started, false);
  const streamPath = `/api/rulebooks/claim-team/${packId}/${version}/events?claimRoom=${publicRoom}`;
  assert.equal((await outsider.client.get(streamPath)).status, 404);
  const stream = await fetch(origin + streamPath, {
    headers: { cookie: [...captain.client.cookies].map(([key, value]) => `${key}=${value}`).join("; ") },
  });
  assert.equal(stream.status, 200);
  await stream.body.cancel();

  const operator = api.rulebookStore(databasePath, { now: () => T0 });
  try {
    assert.ok(operator.setOfficialEditionAvailability({ packId, version, action: "pause", reason: "QA pause" }).ok);
  } finally {
    operator.close();
  }
  assert.ok(!(await guest.get("/api/rulebooks/catalog")).body.editions.some(edition => edition.packId === packId));
  assert.equal((await host.client.post(endpoint, { ...create, requestId: "new-after-pause" })).status, 404);
  assert.equal((await action(captain, "read-claim-team-match")).status, 200);
});

test("allowlisted dummy Claim cleanup deletes disposable rows, withdraws protected rows, and preserves unrelated data", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-dummy-cleanup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = join(dir, "legacy.sqlite");

  const initStore = api.rulebookStore(dbPath, { now: () => T0 });
  const creatorDraft = initStore.cloneOfficialTemplate("official-jakarta-compact-seek", "user:creator-1", {
    packId: "comm-unrelated-seek", title: "Unrelated Seek", byline: "Creator", priceIdr: 0,
  }, T0);
  assert.equal(creatorDraft.ok, true);
  initStore.close();

  // Inject legacy dummy Claim rows directly into SQLite (compact v1 with protected order, compact v2 disposable, wide v1 disposable).
  const db = new DatabaseSync(dbPath);
  const insertRow = db.prepare(
    "INSERT INTO rulebook_versions (pack_id, version, format, is_official, status, owner_hash, payload) VALUES (?, ?, 'claim-the-city', 1, 'published', 'official', ?)",
  );
  for (const [packId, version] of [
    ["official-jakarta-compact-claim", 1],
    ["official-jakarta-compact-claim", 2],
    ["official-jakarta-wide-claim", 1],
  ]) {
    const fx = buildSyntheticLegacyClaimFixture({ packId, version });
    fx.pack.meta.isOfficial = true;
    insertRow.run(packId, version, JSON.stringify({
      packId, version, format: "claim-the-city", isOfficial: true, status: "published", ownerHash: "official",
      pack: fx.pack, snapshot: fx.snapshot, updatedAt: T0, publishedAt: T0, reviewNote: null, pausedReason: null,
    }));
  }
  const buyerHash = createHash("sha256").update("user:buyer-1").digest("hex");
  db.prepare("INSERT INTO rulebook_orders (order_id, buyer_hash, pack_id, version, payload) VALUES (?, ?, ?, ?, ?)").run(
    "ord-legacy-claim-1", buyerHash, "official-jakarta-compact-claim", 1, JSON.stringify({ orderId: "ord-legacy-claim-1", packId: "official-jakarta-compact-claim", version: 1 }),
  );
  db.close();

  // Even before cleanup, public catalog & template cloner exclude obsolete dummy Claim IDs and startup does not re-seed them.
  const store = api.rulebookStore(dbPath, { now: () => T0 + 2000 });
  assert.deepEqual(store.listPublicListings("claim-the-city"), []);
  assert.equal(
    store.cloneOfficialTemplate("official-jakarta-compact-claim", "user:c", {
      packId: "bad", title: "Bad", byline: "Bad", priceIdr: 0,
    }, T0 + 2000).error,
    "template-not-found",
  );

  // Dry-run reports exact before/after counts without mutating.
  const dry = store.cleanupObsoleteOfficialClaim({ dryRun: true });
  assert.equal(dry.beforeCount, 3);
  assert.equal(dry.afterCount, 3);
  assert.equal(dry.deleted.length, 2);
  assert.equal(dry.withdrawn.length, 1);
  assert.equal(dry.withdrawn[0].packId, "official-jakarta-compact-claim");
  assert.equal(dry.withdrawn[0].version, 1);
  assert.equal(dry.withdrawn[0].protectedRefs.rulebook_orders, 1);

  // Real cleanup deletes disposable rows and safely withdraws protected row.
  const applied = store.cleanupObsoleteOfficialClaim({ dryRun: false });
  assert.equal(applied.beforeCount, 3);
  assert.equal(applied.afterCount, 1);
  assert.equal(applied.deleted.length, 2);
  assert.equal(applied.withdrawn.length, 1);

  // Repeat cleanup is idempotent.
  const repeat = store.cleanupObsoleteOfficialClaim({ dryRun: false });
  assert.equal(repeat.beforeCount, 1);
  assert.equal(repeat.afterCount, 1);
  assert.equal(repeat.deleted.length, 0);
  assert.equal(repeat.withdrawn.length, 1);

  // Unrelated Hide & Seek official packs, creator draft, and protected order remain intact.
  assert.equal(store.listPublicListings("hide-and-seek").length, 2);
  assert.equal(store.listAllVersions().some((r) => r.packId === "comm-unrelated-seek"), true);
  assert.equal(store.listOrders().some((o) => o.orderId === "ord-legacy-claim-1"), true);
  const retained = store.listAllVersions().find((r) => r.packId === "official-jakarta-compact-claim" && r.version === 1);
  assert.equal(retained?.status, "paused");
  assert.equal(retained?.pausedReason, "obsolete-dummy-claim-withdrawn");
  store.close();

  // Reopening store never re-seeds dummy Claim rows.
  const reopened = api.rulebookStore(dbPath, { now: () => T0 + 5000 });
  assert.equal(
    reopened.listAllVersions().filter((r) => api.OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(r.packId)).length,
    1,
  );
  reopened.close();
});

test("CLI npm run seed:official handles preview, release fail-closed, production refusal, pause, and cleanup", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-seed-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = join(dir, "cli.sqlite");
  const packsDir = join(dir, "packs");
  writeOfficialBundle(packsDir, { edition: "cli-ed", packId: "official-cli-ed", version: 1 });

  // Register organizer account in the target SQLite DB.
  const auth = api.authStore(dbPath);
  const challenge = auth.requestOtp({ email: "cli-org@kelana.test", ipKey: "127.0.0.1", now: T0 });
  assert.equal(challenge.ok, true);
  const verified = auth.verifyOtp({
    challengeId: challenge.challengeId, code: challenge.code, displayName: "CLI Organizer", now: T0 + 100,
  });
  assert.equal(verified.ok, true);
  const organizerId = verified.user.userId;
  auth.close();

  const runCli = (args, extraEnv = {}) =>
    spawnSync(process.execPath, [seedScript, ...args], {
      encoding: "utf8",
      env: { ...process.env, NODE_ENV: "test", ...extraEnv },
    });

  const dryPreview = runCli(["--mode", "preview", "--edition", "cli-ed", "--version", "1", "--organizer", organizerId, "--db", dbPath, "--packs-dir", packsDir, "--dry-run"]);
  assert.equal(dryPreview.status, 0, dryPreview.stderr);
  assert.equal(JSON.parse(dryPreview.stdout).results[0].status, "dry-run");

  const realPreview = runCli(["--mode", "preview", "--edition", "cli-ed", "--version", "1", "--organizer", organizerId, "--db", dbPath, "--packs-dir", packsDir]);
  assert.equal(realPreview.status, 0, realPreview.stderr);
  assert.equal(JSON.parse(realPreview.stdout).results[0].status, "seeded");

  const repeatPreview = runCli(["--mode", "preview", "--edition", "cli-ed", "--version", "1", "--organizer", organizerId, "--db", dbPath, "--packs-dir", packsDir]);
  assert.equal(repeatPreview.status, 0, repeatPreview.stderr);
  assert.equal(JSON.parse(repeatPreview.stdout).results[0].status, "noop");

  const prodPreview = runCli(["--mode", "preview", "--edition", "cli-ed", "--version", "1", "--organizer", organizerId, "--db", dbPath, "--packs-dir", packsDir], { NODE_ENV: "production" });
  assert.equal(prodPreview.status, 1);
  assert.equal(JSON.parse(prodPreview.stderr).error, "production-preview-prohibited");

  const unsafeProd = runCli(["--mode", "cleanup", "--db", dbPath, "--dry-run"], { NODE_ENV: "production", ALLOW_SIMULATED_LOCATION: "1" });
  assert.equal(unsafeProd.status, 1);
  assert.equal(JSON.parse(unsafeProd.stderr).error, "unsafe-production-flags");

  const releaseFail = runCli(["--mode", "release", "--edition", "cli-ed", "--version", "1", "--db", dbPath, "--packs-dir", packsDir]);
  assert.equal(releaseFail.status, 1);
  assert.equal(JSON.parse(releaseFail.stderr).error, "release-approval-missing");

  const cleanupDry = runCli(["--mode", "cleanup", "--db", dbPath, "--dry-run"]);
  assert.equal(cleanupDry.status, 0, cleanupDry.stderr);
  assert.equal(JSON.parse(cleanupDry.stdout).beforeCount, 0);

  const seekMeta = api.loadOfficialSeekPacks().find((p) => p.pack.meta.packId === "official-jakarta-compact-seek").pack.meta;
  const pauseDry = runCli(["--mode", "pause", "--pack-id", seekMeta.packId, "--version", String(seekMeta.version), "--reason", "ops-check", "--db", dbPath, "--dry-run"]);
  assert.equal(pauseDry.status, 0, pauseDry.stderr);
  assert.equal(JSON.parse(pauseDry.stdout).targetStatus, "paused");
});
