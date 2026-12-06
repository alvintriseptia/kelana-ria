import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { test } from "node:test";
import sharp from "sharp";
import { createHttpEmailOtpAdapter, createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

async function makeDemoPhotoBase64() {
  const bytes = await sharp({
    create: { width: 24, height: 24, channels: 3, background: { r: 23, g: 66, b: 141 } },
  }).png().toBuffer();
  return bytes.toString("base64");
}

function sendRaw(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, options, res => {
      const chunks = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode,
        body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"),
      }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(options.body);
  });
}

test("staging E2E demo flow: Blok M template -> admin publish -> buy -> 2x1 live play -> finish -> post-game -> creator dashboard & payout", async t => {
  let now = 1_820_000_000_000;
  const server = createSoloServer({
    databasePath: ":memory:",
    runtimeMode: "staging",
    allowSimulatedLocation: true,
    allowRulebookSandboxCheckout: true,
    allowSandboxAuthOtp: true,
    adminEmails: ["admin@kelana.test"],
    now: () => now,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;

  // 0. Health reports staging demo capabilities
  const health = await makeClient(origin).get("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.runtimeMode, "staging");
  assert.equal(health.body.allowSimulatedLocation, true);
  assert.equal(health.body.allowStagingMatchFinish, true);

  async function signIn(email, displayName) {
    now += 16 * 60_000;
    const client = makeClient(origin);
    const reply = await signInWithSandboxOtp(client, email, displayName);
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return { client, user: reply.body.user };
  }

  const creator = await signIn("creator@kelana.test", "Kreator Demo");
  const admin = await signIn("admin@kelana.test", "Admin Demo");
  const player1 = await signIn("player1@kelana.test", "Pemain Satu");
  const player2 = await signIn("player2@kelana.test", "Pemain Dua");

  // 1. Creator creates a community and sees Blok M templates in Studio
  const commCreate = await creator.client.post("/api/rulebooks/communities", {
    type: "create",
    name: "Komunitas Blok M",
    slug: "komunitas-blok-m",
    description: "Jelajah kreatif kawasan Blok M.",
    website: "",
    instagram: "",
    logoUrl: "",
    bannerUrl: "",
    isPublic: true,
  });
  assert.equal(commCreate.status, 200, JSON.stringify(commCreate.body));

  const writerInitial = await creator.client.get("/api/rulebooks?role=writer");
  assert.equal(writerInitial.status, 200);
  const templateIds = writerInitial.body.templates.map(item => item.packId);
  assert.ok(templateIds.includes("demo-blok-m-claim"), `Expected demo-blok-m-claim in ${JSON.stringify(templateIds)}`);
  assert.ok(templateIds.includes("official-rediscover-blok-m"), `Expected official-rediscover-blok-m in ${JSON.stringify(templateIds)}`);

  // Clone clean Blok M template under community with paid price Rp 35.000
  const cloned = await creator.client.post("/api/rulebooks", {
    type: "clone-official",
    templatePackId: "demo-blok-m-claim",
    packId: "demo-blok-m-stage",
    title: "Blok M Live Demo",
    byline: "Komunitas Blok M",
    priceIdr: 35000,
    communitySlug: "komunitas-blok-m",
  });
  assert.equal(cloned.status, 200, JSON.stringify(cloned.body));
  assert.equal(cloned.body.record.pack.session.minTeamSize, 1);
  assert.equal(cloned.body.record.pack.session.minTeams, 2);
  assert.equal(cloned.body.record.pack.geography.landmarks.length, 6);

  // Also verify cloning bundled official-rediscover-blok-m works for Claim the City
  const clonedOfficial = await creator.client.post("/api/rulebooks", {
    type: "clone-official",
    templatePackId: "official-rediscover-blok-m",
    packId: "blok-m-full-clone",
    title: "Blok M Full Clone",
    byline: "Kreator Demo",
    priceIdr: 0,
  });
  assert.equal(clonedOfficial.status, 200, JSON.stringify(clonedOfficial.body));
  assert.equal(clonedOfficial.body.record.format, "claim-the-city");

  // Validate and submit demo-blok-m-stage
  const check = await creator.client.post("/api/rulebooks", {
    type: "check-claim-studio-draft",
    packId: "demo-blok-m-stage",
    version: 1,
  });
  assert.equal(check.status, 200);
  assert.equal(check.body.validation.ok, true, JSON.stringify(check.body.validation));

  const submitted = await creator.client.post("/api/rulebooks", {
    type: "submit-draft",
    packId: "demo-blok-m-stage",
    version: 1,
  });
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  assert.equal(submitted.body.record.status, "submitted");

  // 2. Admin approves and publishes the edition
  const published = await admin.client.post("/api/rulebooks", {
    type: "publish-version",
    packId: "demo-blok-m-stage",
    version: 1,
    note: "Siap untuk demo staging.",
  });
  assert.equal(published.status, 200, JSON.stringify(published.body));
  assert.equal(published.body.record.status, "published");

  // 3. Player 1 discovers edition in catalog, buys it via sandbox checkout, and creates invite lobby
  const catalog = await player1.client.get("/api/rulebooks/catalog");
  assert.equal(catalog.status, 200);
  const edition = catalog.body.editions.find(item => item.packId === "demo-blok-m-stage");
  assert.ok(edition, "Published Claim demo edition should appear in Arena Catalog");
  assert.equal(edition.priceIdr, 35000);
  assert.equal(edition.minTeamSize, 1);
  assert.equal(edition.inviteLobby, true);

  const buyReqId = "buy-demo-blok-m-0001";
  const buy = await player1.client.post("/api/rulebooks/catalog", {
    type: "buy",
    edition: "demo-blok-m-stage",
    version: 1,
    mode: "group",
    requestId: buyReqId,
  });
  assert.equal(buy.status, 200, JSON.stringify(buy.body));
  assert.equal(buy.body.order.status, "pending");

  const settled = await player1.client.post("/api/rulebooks/catalog", {
    type: "simulate-payment",
    edition: "demo-blok-m-stage",
    version: 1,
    mode: "group",
    requestId: buyReqId,
  });
  assert.equal(settled.status, 200, JSON.stringify(settled.body));
  assert.equal(settled.body.order.status, "settled");
  assert.ok(settled.body.entitlement?.packId === "demo-blok-m-stage");

  const createdLobby = await player1.client.post("/api/rulebooks", {
    type: "create-public-claim-lobby",
    packId: "demo-blok-m-stage",
    version: 1,
    requestId: "lobby-demo-blok-m-0001",
    setup: "invite",
  });
  assert.equal(createdLobby.status, 200, JSON.stringify(createdLobby.body));
  const publicRoom = createdLobby.body.publicRoom;
  assert.ok(publicRoom);

  const claimPost = (actor, type, extra = {}) => actor.client.post("/api/rulebooks", {
    type,
    packId: "demo-blok-m-stage",
    version: 1,
    roomMode: "real-gps",
    publicRoom,
    ...extra,
  });

  // 4. Two teams x 1 member each join, ready up, and start match
  const p1Join = await claimPost(player1, "join-claim-invite", { name: "Pemain Satu", teamId: "team-1" });
  assert.equal(p1Join.status, 200, JSON.stringify(p1Join.body));
  const p2Join = await claimPost(player2, "join-claim-invite", { name: "Pemain Dua", teamId: "team-2" });
  assert.equal(p2Join.status, 200, JSON.stringify(p2Join.body));

  assert.equal((await claimPost(player1, "set-claim-team-ready", { ready: true })).status, 200);
  assert.equal((await claimPost(player2, "set-claim-team-ready", { ready: true })).status, 200);

  const started = await claimPost(player1, "start-claim-team-match");
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.match.ended, false);

  const landmarks = started.body.field.map.landmarks;
  const fixAt = (landmarkId) => {
    const point = landmarks.find(item => item.id === landmarkId);
    assert.ok(point, `Missing landmark ${landmarkId}`);
    return { latitude: point.latitude, longitude: point.longitude, accuracy: 8, timestamp: now };
  };

  // Team 1 completes MCQ at Taman Literasi & claims reward card
  const t1Start = await claimPost(player1, "claim-team-match-action", {
    action: { type: "start", landmarkId: "bm-taman-literasi", actionId: "t1-start-1", fix: fixAt("bm-taman-literasi") },
  });
  assert.equal(t1Start.status, 200, JSON.stringify(t1Start.body));
  const t1AttemptId = (await claimPost(player1, "read-claim-team-match")).body.match.attempt.id;

  now += 5_000;
  const t1Submit = await claimPost(player1, "claim-team-match-action", {
    action: {
      type: "submit",
      attemptId: t1AttemptId,
      actionId: "t1-submit-1",
      fix: fixAt("bm-taman-literasi"),
      responses: [{ choiceId: "a" }],
    },
  });
  assert.equal(t1Submit.status, 200, JSON.stringify(t1Submit.body));
  const t1After = await claimPost(player1, "read-claim-team-match");
  assert.equal(t1After.body.match.discoveries.length, 1);
  assert.equal(t1After.body.match.rewardOffers.length, 1);

  // Team 2 completes text input at Blok M Plaza AND photo proof at Little Tokyo
  const t2StartInput = await claimPost(player2, "claim-team-match-action", {
    action: { type: "start", landmarkId: "bm-blok-m-plaza", actionId: "t2-start-1", fix: fixAt("bm-blok-m-plaza") },
  });
  assert.equal(t2StartInput.status, 200, JSON.stringify(t2StartInput.body));
  const t2Attempt1 = (await claimPost(player2, "read-claim-team-match")).body.match.attempt.id;

  now += 5_000;
  const t2Submit1 = await claimPost(player2, "claim-team-match-action", {
    action: {
      type: "submit",
      attemptId: t2Attempt1,
      actionId: "t2-submit-1",
      fix: fixAt("bm-blok-m-plaza"),
      responses: [{ inputValue: "MRT" }],
    },
  });
  assert.equal(t2Submit1.status, 200, JSON.stringify(t2Submit1.body));

  const t2StartPhoto = await claimPost(player2, "claim-team-match-action", {
    action: { type: "start", landmarkId: "bm-little-tokyo", actionId: "t2-start-2", fix: fixAt("bm-little-tokyo") },
  });
  assert.equal(t2StartPhoto.status, 200, JSON.stringify(t2StartPhoto.body));
  const t2Attempt2 = (await claimPost(player2, "read-claim-team-match")).body.match.attempt.id;

  now += 5_000;
  const photoBase64 = await makeDemoPhotoBase64();
  const t2Submit2 = await claimPost(player2, "claim-team-match-action", {
    action: {
      type: "submit",
      attemptId: t2Attempt2,
      actionId: "t2-submit-2",
      fix: fixAt("bm-little-tokyo"),
      responses: [{ photoBase64 }],
    },
  });
  assert.equal(t2Submit2.status, 200, JSON.stringify(t2Submit2.body));

  // 5. Non-organizer cannot finish match early; Organizer finishes match -> Post-Game
  const forbiddenFinish = await claimPost(player2, "finish-claim-team-match");
  assert.equal(forbiddenFinish.status, 403);
  assert.equal(forbiddenFinish.body.error, "organizer-only");

  now += 5_000;
  const finished = await claimPost(player1, "finish-claim-team-match");
  assert.equal(finished.status, 200, JSON.stringify(finished.body));
  assert.equal(finished.body.match.ended, true);
  assert.deepEqual(finished.body.match.result.winnerTeamIds, ["team-2"]);
  assert.equal(finished.body.match.result.standings[0].ownedLandmarks, 2);
  assert.equal(finished.body.match.result.standings[1].ownedLandmarks, 1);

  // Post-game history & private photo evidence
  const history = await claimPost(player2, "read-claim-team-history");
  assert.equal(history.status, 200);
  assert.ok(history.body.events.some(event => event.kind === "ended"));

  const photos = await claimPost(player2, "list-claim-team-photos");
  assert.equal(photos.status, 200, JSON.stringify(photos.body));
  assert.equal(photos.body.photos.length, 1);
  assert.equal(photos.body.photos[0].landmarkId, "bm-little-tokyo");

  // 6. Creator Dashboard reflects sales, unique buyers, completed matches, participants, and community balance
  const writerAfter = await creator.client.get("/api/rulebooks?role=writer");
  assert.equal(writerAfter.status, 200);
  const { dashboard } = writerAfter.body;
  assert.ok(dashboard, "Creator writer payload should include dashboard");
  assert.equal(dashboard.summary.totalSales, 1);
  assert.equal(dashboard.summary.uniqueBuyers, 1);
  assert.equal(dashboard.summary.totalGrossIdr, 35000);
  assert.equal(dashboard.summary.totalCreatorShareIdr, 29750);
  assert.equal(dashboard.summary.availableCommunityBalanceIdr, 29750);
  assert.equal(dashboard.summary.completedMatches, 1);
  assert.equal(dashboard.summary.activeRooms, 0);
  assert.equal(dashboard.summary.totalParticipants, 2);
  const demoMetrics = dashboard.editions.find(item => item.packId === "demo-blok-m-stage");
  assert.ok(demoMetrics);
  assert.equal(demoMetrics.salesCount, 1);
  assert.equal(demoMetrics.uniqueBuyers, 1);
  assert.equal(demoMetrics.completedMatches, 1);
  assert.equal(demoMetrics.participants, 2);
  assert.equal(demoMetrics.creatorShareIdr, 29750);

  // Community payout request -> Admin marks paid -> Dashboard balances update
  const payoutReq = await creator.client.post("/api/rulebooks/payouts", {
    type: "request",
    communitySlug: "komunitas-blok-m",
    amountIdr: 29750,
    recipientLabel: "Bendahara Blok M",
    payoutChannel: "bank-transfer",
    recipientNote: "BCA 1234567890 a.n. Bendahara Blok M",
  });
  assert.equal(payoutReq.status, 200, JSON.stringify(payoutReq.body));

  const payoutPaid = await admin.client.post("/api/rulebooks/payouts", {
    type: "mark-paid",
    payoutId: payoutReq.body.payout.payoutId,
    transferReference: "TRF-DEMO-001",
    resolutionNote: "Transfer demo selesai.",
  });
  assert.equal(payoutPaid.status, 200, JSON.stringify(payoutPaid.body));

  const writerFinal = await creator.client.get("/api/rulebooks?role=writer");
  assert.equal(writerFinal.body.dashboard.summary.availableCommunityBalanceIdr, 0);
  assert.equal(writerFinal.body.dashboard.summary.paidOutIdr, 29750);
});

test("public runtime disables staging match finish and simulated location", async t => {
  const origin = "https://play.example.test";
  const server = createSoloServer({
    databasePath: ":memory:",
    runtimeMode: "public",
    secureCookie: true,
    httpsProxy: { origin, peer: "127.0.0.1" },
    emailAdapter: createHttpEmailOtpAdapter({ apiKey: "synthetic", from: "game@example.test" }),
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;
  const headers = { Host: "play.example.test", "X-Forwarded-Proto": "https", Origin: origin };

  const health = await sendRaw(`${url}/api/health`, { method: "GET", headers });
  assert.equal(health.status, 200);
  assert.equal(health.body.allowSimulatedLocation, false);
  assert.equal(health.body.allowStagingMatchFinish, false);

  const finishAttempt = await sendRaw(`${url}/api/rulebooks`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({
      type: "finish-claim-team-match",
      packId: "demo-blok-m-stage",
      version: 1,
      roomMode: "real-gps",
      publicRoom: "C-0123456789abcdef0123456789abcdef",
    }),
  });
  assert.ok(finishAttempt.status === 401 || finishAttempt.status === 403 || finishAttempt.status === 404);
});
