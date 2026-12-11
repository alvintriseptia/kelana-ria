import assert from "node:assert/strict";
import { test } from "node:test";
import { createSoloServer } from "../dist/index.js";
import { createTestCommunity, makeClient, signInWithSandboxOtp } from "./auth-client.mjs";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

test("E01a draft validation and authenticated lobby stay outside Claim gameplay admission", async t => {
  let now = 1_800_000_000_000;
  const server = createSoloServer({ databasePath: ":memory:", allowSandboxAuthOtp: true, now: () => now });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const api = "/api/rulebooks";
  const guest = makeClient(origin);
  async function account(name) {
    now += 16 * 60_000;
    const client = makeClient(origin);
    const response = await signInWithSandboxOtp(client, `${name}@kelana.test`, name);
    return { client, id: response.body.user.userId };
  }
  const organizer = await account("organizer");
  const captain = await account("captain");
  const teammate = await account("teammate");
  const rival = await account("rival");
  const rivalMate = await account("rival-mate");
  const packId = "team-foundation-test";
  const version = 1;
  const send = (actor, type, data = {}) => actor.client.post(api, { type, packId, version, ...data });
  const communitySlug = await createTestCommunity(organizer.client);
  const save = (bundle) => organizer.client.post(api, { type: "save-draft", ...bundle, rehashSnapshot: true, communitySlug });

  for (const [badValue, code] of [
    [draft => { draft.pack.session.minTeams = 1; }, "invalid-team-range"],
    [draft => { draft.pack.session.minTeamSize = 0; draft.pack.session.maxTeamSize = 0; }, "invalid-team-size"],
    [draft => { draft.pack.session.teamMode = "ffa"; }, "unsupported-claim-setting"],
    [draft => { draft.pack.session.soloTargets = {}; }, "unsupported-claim-setting"],
    [draft => { draft.pack.geography.zones = []; }, "unsupported-claim-zone"],
    [draft => { draft.pack.geography.landmarks[0].zoneId = "legacy"; }, "unsupported-claim-zone"],
    [draft => { draft.snapshot.claimZonePolygons = []; }, "unsupported-claim-zone"],
  ]) {
    const bundle = claimTeamDraft(packId);
    badValue(bundle);
    const invalid = await save(bundle);
    assert.equal(invalid.status, 400, JSON.stringify(invalid.body));
    assert.ok(invalid.body.validation.errors.some(error => error.code === code));
  }
  const authored = claimTeamDraft(packId);
  const landmark = authored.pack.geography.landmarks[0];
  landmark.interactionRadiusMeters = 30;
  landmark.challenge = {
    effortMinutes: 4,
    timeLimitMs: 4 * 60_000,
    narrativeHook: "Lihat sekitar taman.",
    learningExplanation: "Penjelasan rahasia.",
    steps: [{ primitive: "observation_input", prompt: "Instruksi rahasia.", inputMode: "text", acceptedAnswers: ["rahasia uji"] }],
  };
  for (const [invalidate, code] of [
    [point => { point.interactionRadiusMeters = 0; }, "invalid-interaction-radius"],
    [point => { point.challenge.steps[0].acceptedAnswers = []; }, "invalid-team-challenge"],
    [point => { point.challenge.imageUrl = "//example.invalid/image"; }, "invalid-team-challenge"],
    [point => { point.challenge.steps = [{ primitive: "photo_proof", prompt: "Bukti", verificationMode: "rival_or_timeout" }]; },
      "invalid-team-challenge"],
  ]) {
    const invalidDraft = structuredClone(authored);
    invalidate(invalidDraft.pack.geography.landmarks[0]);
    const invalid = await save(invalidDraft);
    assert.equal(invalid.status, 400);
    assert.ok(invalid.body.validation.errors.some(error => error.code === code));
  }
  const saved = await save(authored);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.validation.ok, true);
  assert.equal(saved.body.validation.summary.landmarkCount, 1);
  assert.equal("zones" in saved.body.record.pack.geography, false);
  assert.equal("zoneId" in saved.body.record.pack.geography.landmarks[0], false);
  assert.deepEqual(saved.body.record.pack.geography.landmarks[0].challenge, landmark.challenge);

  const roster = [
    { teamId: "east", memberIds: [captain.id, teammate.id], captainId: captain.id },
    { teamId: "west", memberIds: [rival.id, rivalMate.id], captainId: rival.id },
  ];
  assert.equal((await guest.post(api, { type: "read-claim-team-lobby", packId, version })).status, 401);
  const nonOwnerCreate = await send(teammate, "create-claim-team-lobby", { roster });
  const unknownDraftCreate = await send(teammate, "create-claim-team-lobby", { roster, packId: "missing-team-pack" });
  assert.equal(nonOwnerCreate.status, 404);
  assert.deepEqual(nonOwnerCreate.body, unknownDraftCreate.body);
  for (const invalidRoster of [
    [{ ...roster[0], captainId: rival.id }, roster[1]],
    [roster[0], { ...roster[1], memberIds: [rival.id, teammate.id] }],
    [roster[0], { ...roster[1], memberIds: [rival.id, "usr_000000000000000000000000"] }],
    [{ ...roster[0], captainIds: [captain.id, teammate.id] }, roster[1]],
  ]) {
    assert.equal((await send(organizer, "create-claim-team-lobby", { roster: invalidRoster })).body.error, "invalid-team-roster");
  }
  assert.equal((await send(organizer, "create-claim-team-lobby", { roster })).status, 200);
  assert.equal((await save(claimTeamDraft(packId))).body.error, "claim-team-lobby-exists");
  const outsider = await account("outsider");
  assert.equal((await send(outsider, "read-claim-team-lobby")).status, 404);
  const read = await send(teammate, "read-claim-team-lobby");
  assert.equal(read.status, 200);
  assert.equal(read.headers.get("cache-control"), "private, no-store");
  assert.equal(read.body.lobby.isCaptain, false);
  assert.deepEqual(read.body.lobby.roster, [roster[0]]);
  assert.doesNotMatch(JSON.stringify(read.body), /rahasia/);
  assert.equal((await send(teammate, "set-claim-team-ready", { ready: true, actor: captain.id })).body.error, "captain-only");
  assert.equal((await send(organizer, "set-claim-team-ready", { ready: true })).body.error, "captain-only");
  assert.equal((await send(captain, "set-claim-team-ready", { ready: true })).body.lobby.teams[0].ready, true);
  assert.equal((await send(captain, "transfer-claim-captain", { teamId: "east", memberId: rival.id })).body.error, "invalid-captain");
  assert.equal((await send(teammate, "transfer-claim-captain", { teamId: "east", memberId: teammate.id })).body.error, "transfer-forbidden");
  assert.equal((await send(captain, "transfer-claim-captain", { teamId: "east", memberId: teammate.id })).body.lobby.isCaptain, false);
  assert.equal((await send(captain, "set-claim-team-ready", { ready: false })).body.error, "captain-only");
  assert.equal((await send(teammate, "read-claim-team-lobby")).body.lobby.teams[0].ready, true);
  assert.equal((await send(teammate, "set-claim-team-ready", { ready: false })).body.lobby.teams[0].ready, false);
  assert.equal((await send(organizer, "transfer-claim-captain", { teamId: "east", memberId: captain.id })).status, 200);
  assert.equal((await send(teammate, "set-claim-team-ready", { ready: true })).body.error, "captain-only");

  for (const type of ["create-free-room", "create-owned-room", "start-draft-playtest"]) {
    for (const mode of ["solo", "group"]) {
      assert.equal((await send(organizer, type, { mode })).body.error, "pack-unavailable");
    }
  }
  assert.ok((await guest.get(`${api}?format=claim-the-city`)).body.listings.every(pack => pack.packId !== packId));
  assert.equal((await send(organizer, "close-claim-team-lobby")).status, 200);
  assert.equal((await send(captain, "read-claim-team-lobby")).status, 404);
  assert.equal((await send(organizer, "submit-draft")).status, 200);
});

test("E11b community owner and editor permissions, paid pricing, checkout and entitlement on zone-free Claim team drafts", async t => {
  let now = 1_800_100_000_000;
  const adminEmail = "claim-comm-admin@kelana.test";
  const server = createSoloServer({
    databasePath: ":memory:",
    allowSandboxAuthOtp: true,
    allowRulebookSandboxCheckout: true,
    adminEmails: [adminEmail],
    now: () => now,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const api = "/api/rulebooks";
  const communities = "/api/rulebooks/communities";

  async function account(name, emailOverride) {
    now += 16 * 60_000;
    const client = makeClient(origin);
    const response = await signInWithSandboxOtp(client, emailOverride ?? `${name}@kelana.test`, name);
    return { client, id: response.body.user.userId };
  }
  const owner = await account("comm-owner");
  const editor = await account("comm-editor");
  const playerB = await account("comm-player-b");
  const buyer = await account("comm-buyer");
  const admin = await account("comm-admin", adminEmail);
  const slug = "komunitas-blok-m";

  assert.equal((await owner.client.post(communities, {
    type: "create",
    slug,
    name: "Komunitas Blok M",
    description: "Uji draf tim komunitas.",
    isPublic: true,
  })).status, 200);
  const invited = await owner.client.post(communities, {
    type: "invite", slug, email: "comm-editor@kelana.test", role: "editor",
  });
  assert.equal(invited.status, 200);
  assert.equal((await editor.client.post(communities, { type: "accept", token: invited.body.invite.token })).status, 200);

  const packId = "comm-team-draft";
  const paidBundle = claimTeamDraft(packId);
  paidBundle.pack.meta.priceIdr = 25_000;
  paidBundle.pack.geography.landmarks[0].interactionRadiusMeters = 30;
  paidBundle.pack.geography.landmarks[0].challenge = {
    effortMinutes: 4,
    timeLimitMs: 4 * 60_000,
    narrativeHook: "Lihat sekitar taman.",
    learningExplanation: "Penjelasan landmark komunitas.",
    steps: [{ primitive: "observation_input", prompt: "Sebutkan ciri taman.", inputMode: "text", acceptedAnswers: ["taman uji"] }],
  };
  const editorCreate = await editor.client.post(api, {
    type: "save-draft", ...paidBundle, rehashSnapshot: true, communitySlug: slug,
  });
  assert.equal(editorCreate.status, 403);
  assert.equal(editorCreate.body.error, "community-owner-only");

  const saved = await owner.client.post(api, {
    type: "save-draft", ...paidBundle, rehashSnapshot: true, communitySlug: slug,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.record.communitySlug, slug);
  assert.equal(saved.body.record.pack.meta.priceIdr, 25_000);

  // Community editor sees the draft in Studio and can update content, but cannot change price, stage tabletop, or delete it.
  const editorStudio = await editor.client.get(`${api}?role=writer`);
  assert.equal(editorStudio.status, 200);
  assert.ok(editorStudio.body.versions.some(v => v.packId === packId && v.communitySlug === slug));

  const editorPriceChange = structuredClone(paidBundle);
  editorPriceChange.pack.meta.priceIdr = 0;
  const rejectedPrice = await editor.client.post(api, {
    type: "save-draft", ...editorPriceChange, rehashSnapshot: true,
  });
  assert.equal(rejectedPrice.status, 403);
  assert.equal(rejectedPrice.body.error, "community-owner-only");

  const editorUpdated = structuredClone(paidBundle);
  editorUpdated.pack.meta.title = "Draf Tim Komunitas Revisi";
  assert.equal((await editor.client.post(api, {
    type: "save-draft", ...editorUpdated, rehashSnapshot: true,
  })).status, 200);

  const roster = [
    { teamId: "tim-1", memberIds: [owner.id], captainId: owner.id },
    { teamId: "tim-2", memberIds: [playerB.id], captainId: playerB.id },
  ];
  const lmId = paidBundle.pack.geography.landmarks[0].id;
  const manifest = {
    starts: [{ teamId: "tim-1", landmarkId: lmId }, { teamId: "tim-2", landmarkId: lmId }],
    routes: [],
    challenges: [],
  };
  const editorStage = await editor.client.post(api, {
    type: "create-claim-team-lobby",
    packId,
    version: 1,
    roomMode: "competitive-tabletop",
    roster,
    speed: 2,
    manifest,
  });
  assert.equal(editorStage.status, 404);

  const editorDelete = await editor.client.post(api, { type: "delete-draft", packId, version: 1 });
  assert.equal(editorDelete.status, 403);

  // Community owner stages tabletop, then closes it, submits, and admin publishes the paid Claim team edition.
  const ownerStage = await owner.client.post(api, {
    type: "create-claim-team-lobby",
    packId,
    version: 1,
    roomMode: "competitive-tabletop",
    roster,
    speed: 2,
    manifest,
  });
  assert.equal(ownerStage.status, 200, JSON.stringify(ownerStage.body));
  assert.equal((await owner.client.post(api, { type: "create-free-room", packId, version: 1, mode: "group" })).body.error, "pack-unavailable");
  assert.equal((await owner.client.post(api, { type: "close-claim-team-lobby", packId, version: 1, roomMode: "competitive-tabletop" })).status, 200);

  assert.equal((await editor.client.post(api, { type: "submit-draft", packId, version: 1 })).status, 400);
  assert.equal((await owner.client.post(api, { type: "submit-draft", packId, version: 1 })).status, 200);
  const published = await admin.client.post(api, { type: "publish-version", packId, version: 1 });
  assert.equal(published.status, 200, JSON.stringify(published.body));

  // Unpurchased buyer cannot open a public Claim lobby until completing checkout.
  const blockedLobby = await buyer.client.post(api, {
    type: "create-public-claim-lobby", packId, version: 1, requestId: "req-unowned-claim-001", setup: "invite",
  });
  assert.equal(blockedLobby.status, 403);
  assert.equal(blockedLobby.body.error, "pack-purchase-required");

  // Buyer completes sandbox checkout -> entitlement + community earnings recorded -> public Claim lobby opens & replays.
  const buyReqId = "req-claim-buy-0001";
  const order = await buyer.client.post(`${api}/catalog`, {
    type: "buy", edition: packId, version: 1, mode: "group", requestId: buyReqId, hostName: "Buyer",
  });
  assert.equal(order.status, 200, JSON.stringify(order.body));
  const settled = await buyer.client.post(`${api}/catalog`, {
    type: "simulate-payment", edition: packId, version: 1, mode: "group", requestId: buyReqId, hostName: "Buyer",
  });
  assert.equal(settled.status, 200, JSON.stringify(settled.body));
  assert.equal(settled.body.order.status, "settled");
  assert.equal(settled.body.entitlement.packId, packId);

  const paidLobby1 = await buyer.client.post(api, {
    type: "create-public-claim-lobby", packId, version: 1, requestId: "req-owned-claim-001", setup: "invite",
  });
  assert.equal(paidLobby1.status, 200, JSON.stringify(paidLobby1.body));
  assert.ok(paidLobby1.body.publicRoom);

  const ownerStudio = await owner.client.get(`${api}?role=writer`);
  assert.equal(ownerStudio.body.communityEarnings.length, 1);
  assert.equal(ownerStudio.body.communityEarnings[0].communitySlug, slug);
  assert.equal(ownerStudio.body.communityEarnings[0].creatorShareIdr, 21_250);
  assert.equal(ownerStudio.body.communityLedgers[0].availableBalanceIdr, 21_250);
  const editorAfter = await editor.client.get(`${api}?role=writer`);
  assert.deepEqual(editorAfter.body.communityEarnings, []);
  assert.deepEqual(editorAfter.body.communityLedgers, []);
});
