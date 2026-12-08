import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import * as api from "../dist/index.js";
import { bindRuntimeDatabase, readRuntimeConfig } from "../dist/runtime-config.js";
import { makeClient, signInWithSandboxOtp, TEST_ADMIN } from "./auth-client.mjs";

const T0 = 1_800_000_000_000;
const OFFICIAL_EMAIL = "official@kelana.test";

async function startServer(clockRef, options = {}) {
  const server = api.createSoloServer({
    databasePath: ":memory:",
    now: () => clockRef.now,
    midtrans: api.createRecordedMidtransAdapter(),
    allowRulebookSandboxCheckout: true,
    allowSandboxAuthOtp: true,
    adminEmails: [TEST_ADMIN.email],
    officialEditionEmail: OFFICIAL_EMAIL,
    ...options,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return { server, baseUrl };
}

test("OFFICIAL_EDITION_EMAIL config validates a single email and grants isOfficialManager exclusively", async (t) => {
  assert.equal(readRuntimeConfig({ NODE_ENV: "test" }).officialEditionEmail, undefined);
  assert.equal(
    readRuntimeConfig({ NODE_ENV: "test", OFFICIAL_EDITION_EMAIL: "  Official@Kelana.TEST " }).officialEditionEmail,
    OFFICIAL_EMAIL,
  );
  assert.throws(
    () => readRuntimeConfig({ NODE_ENV: "test", OFFICIAL_EDITION_EMAIL: "a@kelana.test,b@kelana.test" }),
    /OFFICIAL_EDITION_EMAIL/,
  );
  assert.throws(
    () => readRuntimeConfig({ NODE_ENV: "test", OFFICIAL_EDITION_EMAIL: "invalid-email" }),
    /OFFICIAL_EDITION_EMAIL/,
  );

  const clock = { now: T0 };
  const { server, baseUrl } = await startServer(clock);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const official = makeClient(baseUrl);
  const admin = makeClient(baseUrl);
  const creator = makeClient(baseUrl);
  await signInWithSandboxOtp(official, OFFICIAL_EMAIL, "Official Mgr");
  await signInWithSandboxOtp(admin, TEST_ADMIN.email, "Admin");
  await signInWithSandboxOtp(creator, "creator@kelana.test", "Creator");

  assert.equal((await official.get("/api/auth/me")).body.user.isOfficialManager, true);
  assert.equal((await admin.get("/api/auth/me")).body.user.isOfficialManager, undefined);
  assert.equal((await creator.get("/api/auth/me")).body.user.isOfficialManager, undefined);

  // When unset, nobody gets official manager access.
  const noOfficial = await startServer(clock, { officialEditionEmail: undefined });
  t.after(() => new Promise((resolve) => noOfficial.server.close(resolve)));
  const regular = makeClient(noOfficial.baseUrl);
  await signInWithSandboxOtp(regular, OFFICIAL_EMAIL, "No Env");
  assert.equal((await regular.get("/api/auth/me")).body.user.isOfficialManager, undefined);
});

test("Public lobby QA is completely removed and public rooms reject virtual GPS and Sandbox controls", async (t) => {
  const clock = { now: T0 };
  const { server, baseUrl } = await startServer(clock);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const host = makeClient(baseUrl);
  const seeker = makeClient(baseUrl);
  const listed = await host.get("/api/rulebooks?format=hide-and-seek");
  assert.equal(listed.status, 200);
  assert.equal("allowHideSeekQa" in listed.body, false);
  const compact = listed.body.listings.find((item) => item.packId === "official-jakarta-compact-seek");
  assert.ok(compact);

  const freeQa = await host.post("/api/rulebooks", {
    type: "create-free-room",
    packId: compact.packId,
    version: compact.version,
    qa: true,
  });
  assert.equal(freeQa.status, 403);
  assert.equal(freeQa.body.error, "qa-studio-only");

  const ownedQa = await host.post("/api/rulebooks", {
    type: "create-owned-room",
    packId: compact.packId,
    version: compact.version,
    qa: true,
  });
  assert.equal(ownedQa.status, 403);
  assert.equal(ownedQa.body.error, "qa-studio-only");

  // Normal public room rejects qaLocationId, seek-sandbox-control, and seek-qa-advance
  await signInWithSandboxOtp(host, "public-host@kelana.test");
  const room = await host.post("/api/rulebooks", {
    type: "create-free-room",
    packId: compact.packId,
    version: compact.version,
    hostName: "Public Host",
  });
  assert.equal(room.status, 200);
  const roomCode = room.body.roomCode;
  assert.equal(Boolean(room.body.qa), false);
  await seeker.post("/api/rulebooks", { type: "join-room", roomCode, name: "Public Seeker" });

  const virtualCheckIn = await host.post("/api/rulebooks", {
    type: "room-action",
    roomCode,
    action: { type: "check-in-start", actionId: "pub-virtual-1", fix: { qaLocationId: "csw-asean" } },
  });
  assert.equal(virtualCheckIn.status, 400);

  const sandboxAttempt = await host.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode,
    actionId: "pub-pause-1",
    action: { type: "pause" },
  });
  assert.equal(sandboxAttempt.status, 403);
  assert.equal(sandboxAttempt.body.error, "qa-playtest-only");

  const legacyAdvance = await host.post("/api/rulebooks", {
    type: "seek-qa-advance",
    roomCode,
    step: "minute",
    actionId: "pub-adv-1",
  });
  assert.equal(legacyAdvance.status, 403);
  assert.equal(legacyAdvance.body.error, "qa-playtest-only");
});

test("Hide & Seek Studio Playtest unifies Uji Meja (virtual GPS + fixed speed) and Sandbox fasilitator (overrides + audit + report)", async (t) => {
  const clock = { now: T0 };
  const { server, baseUrl } = await startServer(clock);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const official = makeClient(baseUrl);
  const tester = makeClient(baseUrl);
  await signInWithSandboxOtp(official, OFFICIAL_EMAIL, "Official Host");
  const packId = "official-jakarta-compact-seek";
  const version = 3;

  // Before any room starts, report is no-data
  const noData = await official.post("/api/rulebooks", {
    type: "read-seek-playtest-report",
    packId,
    version,
    playtestMode: "tabletop",
  });
  assert.equal(noData.status, 200);
  assert.equal(noData.body.report.state, "no-data");

  // 1. Uji Meja (tabletop) at 2x speed: virtual GPS allowed, clock runs at 2x, all facilitator overrides rejected
  const tabletop = await official.post("/api/rulebooks", {
    type: "start-draft-playtest",
    packId,
    version,
    playtestMode: "tabletop",
    speed: 2,
    hostName: "Host Meja",
  });
  assert.equal(tabletop.status, 200, JSON.stringify(tabletop.body));
  const ttCode = tabletop.body.roomCode;
  assert.equal(tabletop.body.playtestMode, "tabletop");
  assert.equal(tabletop.body.speed, 2);

  // Never appears in public catalog activeRooms
  const catalog = await official.get("/api/rulebooks/catalog");
  assert.ok(!catalog.body.activeRooms.some((r) => r.roomCode === ttCode));

  assert.equal((await tester.post("/api/rulebooks", { type: "join-room", roomCode: ttCode, name: "Penguji" })).status, 200);
  for (const [idx, client] of [official, tester].entries()) {
    assert.equal((await client.post("/api/rulebooks", {
      type: "room-action",
      roomCode: ttCode,
      action: { type: "check-in-start", actionId: `tt-start-${idx}`, fix: { qaLocationId: "csw-asean" } },
    })).status, 200);
    assert.equal((await client.post("/api/rulebooks", {
      type: "room-action",
      roomCode: ttCode,
      action: { type: "ready", ready: true, actionId: `tt-ready-${idx}` },
    })).status, 200);
  }
  assert.equal((await official.post("/api/rulebooks", {
    type: "room-action",
    roomCode: ttCode,
    action: { type: "start", actionId: "tt-go" },
  })).status, 200);

  const ttView0 = (await official.get(`/api/rulebooks/rooms/${ttCode}`)).body;
  assert.equal(ttView0.playtest.mode, "tabletop");
  assert.equal(ttView0.playtest.speed, 2);
  assert.equal(ttView0.playtest.paused, false);
  assert.equal(ttView0.playtest.facilitator, undefined);
  assert.equal(ttView0.playtest.audit?.length ?? 0, 0);

  // Wall advances 60s -> game time advances 120s at 2x speed
  clock.now += 60_000;
  const ttView1 = (await official.get(`/api/rulebooks/rooms/${ttCode}`)).body;
  assert.equal(ttView1.room.now - ttView0.room.now, 120_000);

  // All Sandbox facilitator overrides are rejected in Uji Meja
  for (const action of [{ type: "pause" }, { type: "advance", durationMs: 60_000 }, { type: "phase-end" }]) {
    const denied = await official.post("/api/rulebooks", {
      type: "seek-sandbox-control",
      roomCode: ttCode,
      actionId: `tt-deny-${action.type}`,
      action,
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error, "qa-sandbox-only");
  }

  // In-progress report while active
  const ttInProgress = await official.post("/api/rulebooks", {
    type: "read-seek-playtest-report",
    packId,
    version,
    playtestMode: "tabletop",
  });
  assert.equal(ttInProgress.body.report.state, "in-progress");

  // List active playtest rooms & close tabletop room
  const listedRooms = await official.post("/api/rulebooks", {
    type: "list-seek-playtests",
    packId,
    version,
  });
  assert.equal(listedRooms.status, 200);
  assert.ok(listedRooms.body.rooms.some((r) => r.roomCode === ttCode && r.mode === "tabletop" && r.active));
  assert.equal((await official.post("/api/rulebooks", { type: "close-seek-playtest", roomCode: ttCode })).status, 200);

  // 2. Sandbox fasilitator: pause/resume/advance/phase-end/grant-card, host-only, idempotent, visible audit, post-session report
  const sandbox = await official.post("/api/rulebooks", {
    type: "start-draft-playtest",
    packId,
    version,
    playtestMode: "sandbox",
    speed: 1,
    hostName: "Host Sandbox",
  });
  assert.equal(sandbox.status, 200);
  const sbCode = sandbox.body.roomCode;
  assert.equal((await tester.post("/api/rulebooks", { type: "join-room", roomCode: sbCode, name: "Penguji Sandbox" })).status, 200);

  for (const [idx, client] of [official, tester].entries()) {
    assert.equal((await client.post("/api/rulebooks", {
      type: "room-action",
      roomCode: sbCode,
      action: { type: "check-in-start", actionId: `sb-start-${idx}`, fix: { qaLocationId: "csw-asean" } },
    })).status, 200);
    assert.equal((await client.post("/api/rulebooks", {
      type: "room-action",
      roomCode: sbCode,
      action: { type: "ready", ready: true, actionId: `sb-ready-${idx}` },
    })).status, 200);
  }
  assert.equal((await official.post("/api/rulebooks", {
    type: "room-action",
    roomCode: sbCode,
    action: { type: "start", actionId: "sb-go" },
  })).status, 200);

  // Non-host cannot trigger Sandbox controls
  const nonHostPause = await tester.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode: sbCode,
    actionId: "non-host-pause",
    action: { type: "pause" },
  });
  assert.equal(nonHostPause.status, 403);
  assert.equal(nonHostPause.body.error, "qa-host-only");

  // Host pauses clock -> wall time does not move game clock
  const beforePause = (await official.get(`/api/rulebooks/rooms/${sbCode}`)).body;
  const paused = await official.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode: sbCode,
    actionId: "sb-pause-1",
    action: { type: "pause" },
  });
  assert.equal(paused.status, 200);
  // Idempotent retry does not duplicate audit entry
  const pausedRetry = await official.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode: sbCode,
    actionId: "sb-pause-1",
    action: { type: "pause" },
  });
  assert.equal(pausedRetry.status, 200);
  clock.now += 120_000;
  const duringPause = (await official.get(`/api/rulebooks/rooms/${sbCode}`)).body;
  assert.equal(duringPause.playtest.paused, true);
  assert.equal(duringPause.room.now, beforePause.room.now);
  assert.equal(duringPause.playtest.audit.length, 1);

  // Resume clock
  assert.equal((await official.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode: sbCode,
    actionId: "sb-resume-1",
    action: { type: "resume" },
  })).status, 200);

  // Lock anchor & advance 90s + phase-end to enter seeking
  assert.equal((await official.post("/api/rulebooks", {
    type: "room-action",
    roomCode: sbCode,
    action: { type: "lock-anchor", stationId: "mrt-blok-m", actionId: "sb-lock", fix: { qaLocationId: "mrt-blok-m" } },
  })).status, 200);
  assert.equal((await official.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode: sbCode,
    actionId: "sb-adv-90",
    action: { type: "advance", durationMs: 90_000 },
  })).status, 200);

  const headView = (await official.get(`/api/rulebooks/rooms/${sbCode}`)).body;
  assert.equal((await official.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode: sbCode,
    actionId: "sb-phase-end",
    action: { type: "phase-end" },
    expectedDeadline: headView.room.phaseEndsAt,
  })).status, 200);

  // Grant a card from draw pile to Hider
  const seekView = (await official.get(`/api/rulebooks/rooms/${sbCode}`)).body;
  assert.equal(seekView.room.phase, "seeking");
  assert.ok(Array.isArray(seekView.playtest.facilitator?.drawableCards) && seekView.playtest.facilitator.drawableCards.length > 0);
  const firstDrawable = seekView.playtest.facilitator.drawableCards[0];
  const handBefore = seekView.deck?.hand?.length ?? 0;
  const granted = await official.post("/api/rulebooks", {
    type: "seek-sandbox-control",
    roomCode: sbCode,
    actionId: "sb-grant-1",
    action: { type: "grant-card", instanceId: firstDrawable.instanceId },
  });
  assert.equal(granted.status, 200, JSON.stringify(granted.body));
  const afterGrant = (await official.get(`/api/rulebooks/rooms/${sbCode}`)).body;
  assert.equal(afterGrant.deck.hand.length, handBefore + 1);

  // Visible audit trail is seen by non-host tester too!
  const testerView = (await tester.get(`/api/rulebooks/rooms/${sbCode}`)).body;
  assert.equal(testerView.playtest.audit.length, 5);
  assert.deepEqual(
    testerView.playtest.audit.map((entry) => entry.action.type),
    ["pause", "resume", "advance", "phase-end", "grant-card"],
  );

  // End match cleanly via leave (forfeit) -> Sandbox report becomes available with control counts
  assert.equal((await official.post("/api/rulebooks", {
    type: "room-action",
    roomCode: sbCode,
    action: { type: "leave", actionId: "sb-finish" },
  })).status, 200);
  const reportRes = await official.post("/api/rulebooks", {
    type: "read-seek-playtest-report",
    packId,
    version,
    playtestMode: "sandbox",
  });
  assert.equal(reportRes.status, 200);
  assert.equal(reportRes.body.report.state, "available");
  assert.equal(reportRes.body.report.mode, "sandbox");
  assert.equal(reportRes.body.report.playersCount, 2);
  assert.deepEqual(reportRes.body.report.controls, {
    pause: 1,
    resume: 1,
    advance: 1,
    "phase-end": 1,
    "grant-card": 1,
  });
});

test("Official Edition Manager has exclusive full authoring and lifecycle control for Official Hide & Seek and Claim v2 editions", async (t) => {
  const clock = { now: T0 };
  const { server, baseUrl } = await startServer(clock);
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const guest = makeClient(baseUrl);
  const creator = makeClient(baseUrl);
  const admin = makeClient(baseUrl);
  const official = makeClient(baseUrl);
  await signInWithSandboxOtp(creator, "regular-creator@kelana.test", "Creator");
  await signInWithSandboxOtp(admin, TEST_ADMIN.email, "Admin");
  await signInWithSandboxOtp(official, OFFICIAL_EMAIL, "Official Manager");

  // Non-official accounts cannot access official management endpoints or official playtests
  assert.equal((await guest.post("/api/rulebooks", { type: "publish-official-version", packId: "official-jakarta-compact-seek", version: 3 })).status, 401);
  for (const unauthorized of [creator, admin]) {
    assert.equal((await unauthorized.post("/api/rulebooks", {
      type: "publish-official-version", packId: "official-jakarta-compact-seek", version: 3,
    })).status, 403);
    assert.equal((await unauthorized.post("/api/rulebooks", {
      type: "pause-official-version", packId: "official-jakarta-compact-seek", version: 3, reason: "test",
    })).status, 403);
    assert.equal((await unauthorized.post("/api/rulebooks", {
      type: "start-draft-playtest", packId: "official-jakarta-compact-seek", version: 3,
    })).status, 403);
    const writer = await unauthorized.get("/api/rulebooks?role=writer");
    assert.equal(writer.body.isOfficialManager, false);
    assert.equal(writer.body.versions.some((v) => v.isOfficial), false);
  }

  // Official Manager sees all official Hide & Seek and Claim v2 editions in Studio
  const studio = await official.get("/api/rulebooks?role=writer");
  assert.equal(studio.status, 200);
  assert.equal(studio.body.isOfficialManager, true);
  const compactSeek = studio.body.versions.find((v) => v.packId === "official-jakarta-compact-seek");
  const blokM = studio.body.versions.find((v) => v.packId === "official-rediscover-blok-m");
  assert.ok(compactSeek, "Official Manager must see official Hide & Seek editions");
  assert.ok(blokM, "Official Manager must see bundled official Claim v2 editions");
  assert.equal(Boolean(blokM.hiddenPreview), false, "Official Manager sees unsanitized Claim v2 challenges");
  assert.ok(blokM.pack.geography.landmarks[0]?.challenge, "Official Manager sees full Claim v2 landmark challenges");

  // Hide & Seek official versioning + edit + playtest + publish + pause + resume + draft delete
  const vNextPack = structuredClone(compactSeek.pack);
  vNextPack.meta.version = 0;
  vNextPack.meta.title = "Jakarta Selatan Starter (Edisi Baru)";
  const savedV4 = await official.post("/api/rulebooks", {
    type: "save-draft",
    pack: vNextPack,
    snapshot: compactSeek.snapshot,
    rehashSnapshot: true,
    isOfficial: true,
  });
  assert.equal(savedV4.status, 200, JSON.stringify(savedV4.body));
  const v4 = savedV4.body.record.version;
  assert.equal(v4, compactSeek.version + 1);
  assert.equal(savedV4.body.record.isOfficial, true);
  assert.equal(savedV4.body.record.status, "draft");

  // Playtest v4 before publishing
  const ptV4 = await official.post("/api/rulebooks", {
    type: "start-draft-playtest",
    packId: compactSeek.packId,
    version: v4,
    playtestMode: "sandbox",
  });
  assert.equal(ptV4.status, 200);

  // Publish v4 directly -> visible in public catalog
  const pubV4 = await official.post("/api/rulebooks", {
    type: "publish-official-version",
    packId: compactSeek.packId,
    version: v4,
  });
  assert.equal(pubV4.status, 200, JSON.stringify(pubV4.body));
  assert.equal(pubV4.body.record.status, "published");
  const pubCatalog = await guest.get("/api/rulebooks/catalog");
  assert.ok(pubCatalog.body.editions.some((e) => e.packId === compactSeek.packId && e.version === v4));

  // Pause v4 (requires reason) -> removed from published v4 listing, then resume -> back
  const pauseNoReason = await official.post("/api/rulebooks", {
    type: "pause-official-version",
    packId: compactSeek.packId,
    version: v4,
    reason: "   ",
  });
  assert.equal(pauseNoReason.status, 400);
  const pausedV4 = await official.post("/api/rulebooks", {
    type: "pause-official-version",
    packId: compactSeek.packId,
    version: v4,
    reason: "Pemeliharaan rute",
  });
  assert.equal(pausedV4.status, 200);
  assert.equal(pausedV4.body.record.status, "paused");
  const resumedV4 = await official.post("/api/rulebooks", {
    type: "resume-official-version",
    packId: compactSeek.packId,
    version: v4,
  });
  assert.equal(resumedV4.status, 200);
  assert.equal(resumedV4.body.record.status, "published");

  // Create v5 draft and delete it
  const v5Pack = structuredClone(vNextPack);
  v5Pack.meta.version = 0;
  const savedV5 = await official.post("/api/rulebooks", {
    type: "save-draft",
    pack: v5Pack,
    snapshot: compactSeek.snapshot,
    rehashSnapshot: true,
    isOfficial: true,
  });
  assert.equal(savedV5.status, 200);
  const delV5 = await official.post("/api/rulebooks", {
    type: "delete-draft",
    packId: compactSeek.packId,
    version: savedV5.body.record.version,
  });
  assert.equal(delV5.status, 200);

  // Official edition cannot belong to a community
  await official.post("/api/rulebooks/communities", { type: "create", slug: "resmi-kom", name: "Komunitas", isPublic: false });
  const badComm = await official.post("/api/rulebooks", {
    type: "clone-official",
    templatePackId: compactSeek.packId,
    packId: "official-bad-comm",
    title: "Salah Komunitas",
    byline: "Kelana Ria",
    priceIdr: 0,
    isOfficial: true,
    communitySlug: "resmi-kom",
  });
  assert.equal(badComm.status, 400);
  assert.equal(badComm.body.error, "official-cannot-belong-to-community");

  // Claim v2 official: stage Tabletop & Sandbox on official-rediscover-blok-m v1
  const officialMe = (await official.get("/api/auth/me")).body.user;
  const creatorMe = (await creator.get("/api/auth/me")).body.user;
  const claimLobby = await official.post("/api/rulebooks", {
    type: "create-claim-team-lobby",
    packId: blokM.packId,
    version: blokM.version,
    roomMode: "sandbox",
    speed: 2,
    manifest: {
      starts: blokM.tabletopPreset.starts,
      routes: blokM.tabletopPreset.routes,
      challenges: blokM.tabletopPreset.challenges,
    },
    roster: [
      { teamId: "east", captainId: officialMe.userId, memberIds: [officialMe.userId] },
      { teamId: "west", captainId: creatorMe.userId, memberIds: [creatorMe.userId] },
    ],
  });
  assert.equal(claimLobby.status, 200, JSON.stringify(claimLobby.body));

  // Claim v2 official versioning + challenge release gate (without manual fieldVerified requirement) + publish/pause/resume
  const blokV2Pack = structuredClone(blokM.pack);
  blokV2Pack.meta.version = 2;
  const savedChallenge = structuredClone(blokV2Pack.geography.landmarks[0].challenge);
  delete blokV2Pack.geography.landmarks[0].challenge;
  const savedBlokV2 = await official.post("/api/rulebooks", {
    type: "save-draft",
    pack: blokV2Pack,
    snapshot: blokM.snapshot,
    rehashSnapshot: true,
    isOfficial: true,
  });
  assert.equal(savedBlokV2.status, 200, JSON.stringify(savedBlokV2.body));
  const blockedPub = await official.post("/api/rulebooks", {
    type: "publish-official-version",
    packId: blokM.packId,
    version: 2,
  });
  assert.equal(blockedPub.status, 400);
  assert.equal(blockedPub.body.error, "claim-edition-not-ready-for-free-release");

  // Restore challenge while keeping fieldVerified = false -> publish succeeds, pause & resume work
  blokV2Pack.geography.landmarks[0].challenge = savedChallenge;
  for (const lm of blokV2Pack.geography.landmarks) lm.fieldVerified = false;
  assert.equal((await official.post("/api/rulebooks", {
    type: "save-draft",
    pack: blokV2Pack,
    snapshot: blokM.snapshot,
    rehashSnapshot: true,
    isOfficial: true,
  })).status, 200);
  const pubBlokV2 = await official.post("/api/rulebooks", {
    type: "publish-official-version",
    packId: blokM.packId,
    version: 2,
  });
  assert.equal(pubBlokV2.status, 200, JSON.stringify(pubBlokV2.body));
  assert.equal(pubBlokV2.body.record.status, "published");
  assert.match(pubBlokV2.body.record.reviewNote, /^official-release:/);
  assert.equal((await official.post("/api/rulebooks", {
    type: "pause-official-version",
    packId: blokM.packId,
    version: 2,
    reason: "Uji jeda resmi",
  })).status, 200);
  assert.equal((await official.post("/api/rulebooks", {
    type: "resume-official-version",
    packId: blokM.packId,
    version: 2,
  })).status, 200);
});

test("Public runtime permits authenticated Studio Playtest (Seek + Claim) with strict isolation from public catalog", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "kelana-public-studio-"));
  const databasePath = join(folder, "public.sqlite");
  const origin = "https://play.example.test";
  const proxyHeaders = { Host: "play.example.test", "X-Forwarded-Proto": "https", Origin: origin, "X-Forwarded-For": "198.51.100.12" };
  let lastCode = "";
  const emailAdapter = api.createHttpEmailOtpAdapter({
    apiKey: "synthetic-key",
    fromEmail: "game@example.test",
    fetchImpl: async (_url, init) => {
      lastCode = JSON.parse(init.body).text.match(/\b\d{6}\b/)?.[0] ?? "";
      return Response.json({ id: "receipt-1" });
    },
  });
  const config = readRuntimeConfig({
    KELANA_ENV: "public",
    KELANA_DATABASE_PATH: databasePath,
    KELANA_PUBLIC_ORIGIN: origin,
    KELANA_TRUSTED_PROXY_IP: "127.0.0.1",
    EMAIL_API_KEY: "synthetic-key",
    EMAIL_FROM: "game@example.test",
    OFFICIAL_EDITION_EMAIL: OFFICIAL_EMAIL,
  });
  bindRuntimeDatabase(databasePath, "public");
  const server = api.createSoloServer({
    databasePath,
    runtimeMode: "public",
    httpsProxy: config.proxy,
    secureCookie: config.secureCookie,
    emailAdapter,
    officialEditionEmail: config.officialEditionEmail,
    now: () => T0,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(folder, { recursive: true, force: true });
  });

  // Helper using node:http request so proxy Host header is preserved (fetch strips Host)
  function makeProxyClient() {
    const cookies = new Map();
    return function req(method, path, body) {
      return new Promise((resolve, reject) => {
        const hdr = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
        const payload = body !== undefined ? JSON.stringify(body) : undefined;
        const client = httpRequest(
          `${baseUrl}${path}`,
          {
            method,
            headers: {
              ...proxyHeaders,
              ...(payload !== undefined ? { "content-type": "application/json" } : {}),
              ...(hdr ? { cookie: hdr } : {}),
            },
          },
          (res) => {
            const chunks = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () => {
              const rawSet = res.headers["set-cookie"] ?? [];
              const setCookies = Array.isArray(rawSet) ? rawSet : [rawSet];
              for (const raw of setCookies) {
                const [pair] = raw.split(";");
                const eq = pair.indexOf("=");
                if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
              }
              const text = Buffer.concat(chunks).toString("utf8");
              resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null });
            });
            res.on("error", reject);
          },
        );
        client.on("error", reject);
        client.end(payload);
      });
    };
  }
  const req = makeProxyClient();
  const guestReq = makeProxyClient();

  // Sign in Official Manager + a second playtest participant via real OTP adapter in public mode
  const otpReq = await req("POST", "/api/auth/request-otp", { email: OFFICIAL_EMAIL });
  assert.equal(otpReq.status, 200);
  assert.match(lastCode, /^\d{6}$/);
  const verified = await req("POST", "/api/auth/verify-otp", { challengeId: otpReq.body.challengeId, code: lastCode });
  assert.equal(verified.status, 200);
  const officialUserId = verified.body.user.userId;

  const guestOtp = await guestReq("POST", "/api/auth/request-otp", { email: "tester@kelana.test" });
  assert.equal(guestOtp.status, 200);
  const guestVerified = await guestReq("POST", "/api/auth/verify-otp", { challengeId: guestOtp.body.challengeId, code: lastCode });
  assert.equal(guestVerified.status, 200);
  const guestUserId = guestVerified.body.user.userId;

  // Read official Claim preset via writer view
  const writerView = await req("GET", "/api/rulebooks?role=writer");
  assert.equal(writerView.status, 200);
  const blokM = writerView.body.versions.find((v) => v.packId === "official-rediscover-blok-m");
  assert.ok(blokM?.tabletopPreset);

  // Official Manager can launch Hide & Seek Studio Playtest + Claim Tabletop in public mode
  const seekPt = await req("POST", "/api/rulebooks", {
    type: "start-draft-playtest",
    packId: "official-jakarta-compact-seek",
    version: 3,
    playtestMode: "tabletop",
    speed: 2,
  });
  assert.equal(seekPt.status, 200, JSON.stringify(seekPt.body));

  const claimPt = await req("POST", "/api/rulebooks", {
    type: "create-claim-team-lobby",
    packId: "official-rediscover-blok-m",
    version: 1,
    roomMode: "competitive-tabletop",
    speed: 2,
    manifest: {
      starts: blokM.tabletopPreset.starts,
      routes: blokM.tabletopPreset.routes,
      challenges: blokM.tabletopPreset.challenges,
    },
    roster: [
      { teamId: "east", captainId: officialUserId, memberIds: [officialUserId] },
      { teamId: "west", captainId: guestUserId, memberIds: [guestUserId] },
    ],
  });
  assert.equal(claimPt.status, 200, JSON.stringify(claimPt.body));

  const privateRoomIds = [];
  for (const roomMode of ["sandbox", "real-gps"]) {
    const key = { packId: blokM.packId, version: blokM.version, roomMode };
    const linkedPlaytest = await req("POST", "/api/rulebooks", { ...key, type: "start-claim-playtest" });
    assert.equal(linkedPlaytest.status, 200, JSON.stringify(linkedPlaytest.body));
    const invited = makeProxyClient();
    const room = { ...key, playtestRoom: linkedPlaytest.body.room.playtestRoom };
    privateRoomIds.push(room.playtestRoom);
    const invitation = await invited("POST", "/api/rulebooks", { ...room, type: "read-claim-invite" });
    assert.equal(invitation.status, 200, JSON.stringify(invitation.body));
    const joined = await invited("POST", "/api/rulebooks", {
      ...room, type: "join-claim-invite", teamId: invitation.body.invitation.teams[0].teamId, name: "Tamu Uji",
    });
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    assert.equal(joined.body.lobby.isCaptain, true);
    assert.equal(joined.body.lobby.isOrganizer, false);
    assert.equal((await invited("GET", "/api/rulebooks/catalog")).body.activeRooms
      .some(entry => entry.roomCode === room.playtestRoom), false);
  }

  // Public catalog remains strictly isolated
  const catalog = await req("GET", "/api/rulebooks/catalog");
  assert.equal(catalog.status, 200);
  assert.ok(!catalog.body.activeRooms.some((room) => room.roomCode === seekPt.body.roomCode));
  assert.ok(!catalog.body.activeRooms.some((entry) => privateRoomIds.includes(entry.roomCode)));
  assert.ok(!catalog.body.editions.some((edition) => edition.packId === "official-rediscover-blok-m"));
});
