import assert from "node:assert/strict";
import { test } from "node:test";
import { createSoloServer } from "../dist/index.js";
import { buildSyntheticLegacyClaimFixture } from "./fixtures/legacy-claim-fixture.mjs";

const adminEmail = "studio-admin@kelana.test";

async function studioServer(t, adminEmails = []) {
  const server = createSoloServer({
    databasePath: ":memory:",
    adminEmails,
    allowSandboxAuthOtp: true,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const endpoint = `${baseUrl}/api/rulebooks`;
  const get = (query = "", headers) => fetch(endpoint + query, { headers });
  const post = (body, headers) => fetch(endpoint, {
    method: "POST",
    headers: { cookie: headers?.cookie ?? "", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const signIn = async (email) => {
    const req = await fetch(`${baseUrl}/api/auth/request-otp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    assert.equal(req.status, 200);
    const { challengeId, sandboxCode } = await req.json();
    const ver = await fetch(`${baseUrl}/api/auth/verify-otp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeId, code: sandboxCode }),
    });
    assert.equal(ver.status, 200);
    const cookie = ver.headers.get("set-cookie").split(";")[0];
    const communitySlug = 'qa-' + email.split("@")[0].toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const community = await fetch(endpoint + "/communities", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ type: "create", slug: communitySlug, name: "Komunitas QA", isPublic: false }),
    });
    assert.equal(community.status, 200, await community.text());
    return { cookie, communitySlug };
  };
  return { get, post, signIn };
}

test("rulebook Studio scopes draft ownership and independently authorizes editorial actions", async t => {
  const { get, post, signIn } = await studioServer(t, [adminEmail]);
  const reviewer = await signIn(adminEmail);
  assert.equal((await get("?role=writer")).status, 401);
  const owner = await signIn("studio-owner@kelana.test");
  const outsider = await signIn("studio-outsider@kelana.test");
  const clone = {
    type: "clone-official", templatePackId: "official-jakarta-compact-seek",
    packId: "test-creator-owned", title: "Studio private draft", byline: "Test Creator", priceIdr: 0,
  };
  const denied = await post(clone, owner);
  assert.equal((await denied.json()).error, "community-required");
  clone.communitySlug = owner.communitySlug;
  const creation = await post(clone, owner);
  assert.equal(creation.status, 200);
  const { record } = await creation.json();
  assert.equal(record.ownerHash, undefined);
  assert.equal(record.communitySlug, owner.communitySlug);
  const manual = await post({
    type: "create-claim-studio-draft", title: "Jelajah", byline: "QA", cityLabel: "Jakarta",
  }, owner);
  assert.equal((await manual.json()).error, "community-required");

  const newPack = structuredClone(record.pack);
  newPack.meta.packId = "unassigned-json-import";
  const missingOwner = await post({ type: "save-draft", pack: newPack, snapshot: record.snapshot }, owner);
  assert.equal((await missingOwner.json()).error, "community-required");
  const wrongOwner = await post({
    type: "save-draft", pack: newPack, snapshot: record.snapshot, communitySlug: owner.communitySlug,
  }, outsider);
  assert.equal((await wrongOwner.json()).error, "community-owner-only");

  const ownershipConflict = await post({
    type: "save-draft", pack: record.pack, snapshot: record.snapshot, communitySlug: outsider.communitySlug,
  }, owner);
  assert.equal((await ownershipConflict.json()).error, "pack-unavailable");
  assert.equal((await post(clone, outsider)).status, 400);
  assert.equal((await post({ ...clone, packId: clone.templatePackId }, owner)).status, 400);

  const ownerData = await (await get("?role=writer", owner)).json();
  assert.deepEqual(ownerData.versions.map(version => version.packId), [clone.packId]);
  assert.equal(ownerData.versions[0].ownerHash, undefined);
  assert.deepEqual((await (await get("?role=writer", outsider)).json()).versions, []);
  assert.equal((await get("?role=reviewer", owner)).status, 403);
  assert.equal((await get("?role=reviewer")).status, 401);
  assert.deepEqual((await (await get("?role=reviewer", reviewer)).json()).versions, []);

  const copy = structuredClone(record.pack);
  copy.meta.version = 0;
  assert.equal((await post({ type: "save-draft", pack: copy, snapshot: record.snapshot }, outsider)).status, 400);
  assert.equal((await post({ type: "submit-draft", packId: clone.packId, version: 1 }, outsider)).status, 400);
  assert.equal((await post({ type: "submit-draft", packId: clone.packId, version: 1 }, owner)).status, 200);
  assert.equal((await (await get("?role=reviewer", reviewer)).json()).versions[0].status, "submitted");
  for (const type of ["publish-version", "request-changes", "pause-version"]) {
    assert.equal((await post({ type, packId: clone.packId, version: 1 }, owner)).status, 403);
  }
  assert.equal((await post({ type: "publish-version", packId: clone.packId, version: 1 }, reviewer)).status, 200);
  const catalog = await (await get()).json();
  assert.ok(catalog.listings.some(listing => listing.packId === clone.packId));
  assert.equal(catalog.versions, undefined);
  assert.equal(catalog.orders, undefined);
  assert.equal(JSON.stringify(catalog).includes("correctChoiceId"), false);
});

test("automatic Studio clones reserve distinct IDs across accounts while manual IDs keep their rules", async t => {
  const { get, post, signIn } = await studioServer(t);
  const creators = await Promise.all([
    signIn("duplicate-title-a@kelana.test"),
    signIn("duplicate-title-b@kelana.test"),
  ]);
  const clone = {
    type: "clone-official", templatePackId: "official-jakarta-compact-seek",
    packId: "pack-kopi-senopati", title: "Kopi Senopati", byline: "Kreator QA", priceIdr: 0,
  };
  const responses = await Promise.all(creators.map(creator =>
    post({ ...clone, communitySlug: creator.communitySlug, autoAllocatePackId: true }, creator)));
  const records = await Promise.all(responses.map(async response => {
    assert.equal(response.status, 200);
    const { record } = await response.json();
    assert.equal(record.version, 1);
    assert.equal(record.pack.meta.packId, record.packId);
    assert.equal(record.pack.meta.title, clone.title);
    return record;
  }));
  assert.deepEqual(records.map(record => record.packId).sort(), [clone.packId, `${clone.packId}-2`]);
  for (const [index, creator] of creators.entries()) {
    const { versions } = await (await get("?role=writer", creator)).json();
    assert.deepEqual(versions.map(version => version.packId), [records[index].packId]);
  }
  const owner = records.findIndex(record => record.packId === clone.packId);
  const collision = await post({ ...clone, communitySlug: creators[1 - owner].communitySlug }, creators[1 - owner]);
  assert.equal(collision.status, 400);
  assert.equal((await collision.json()).error, "pack-unavailable");
  const ownerVersion = await post({ ...clone, communitySlug: creators[owner].communitySlug }, creators[owner]);
  assert.equal(ownerVersion.status, 200);
  assert.equal((await ownerVersion.json()).record.version, 2);
});

test("rulebook editorial actions require an admin account", async t => {
  const { get, post, signIn } = await studioServer(t);
  const writer = await signIn("studio-noreview@kelana.test");
  assert.equal((await (await get("?role=writer", writer)).json()).isAdmin, false);
  assert.equal((await get("?role=reviewer", writer)).status, 403);
  assert.equal((await post({ type: "publish-version" }, writer)).status, 403);
});

test("delete-draft removes owner draft and changes-requested versions, closes draft playtests, and guards status/ownership", async t => {
  const { get, post, signIn } = await studioServer(t, [adminEmail]);
  const reviewer = await signIn(adminEmail);
  const owner = await signIn("delete-owner@kelana.test");
  const outsider = await signIn("delete-outsider@kelana.test");

  // Draft #1: draft status + open playtest room -> deleted cleanly & playtest room invalidated
  const draft1Res = await post({
    communitySlug: owner.communitySlug,
    type: "clone-official",
    templatePackId: "official-jakarta-compact-seek",
    packId: "pack-delete-draft-1",
    title: "Draft Delete One",
    byline: "Owner",
    priceIdr: 0,
  }, owner);
  assert.equal(draft1Res.status, 200);
  const playtestRes = await post({
    type: "start-draft-playtest",
    packId: "pack-delete-draft-1",
    version: 1,
  }, owner);
  assert.equal(playtestRes.status, 200);
  const playtestData = await playtestRes.json();
  assert.equal(playtestData.draftPlaytest, true);
  assert.equal((await get(`/rooms/${playtestData.roomCode}`, owner)).status, 200);

  // Outsider rejected with 403
  const outsiderDel = await post({ type: "delete-draft", packId: "pack-delete-draft-1", version: 1 }, outsider);
  assert.equal(outsiderDel.status, 403);
  assert.equal((await outsiderDel.json()).error, "forbidden");

  // Owner deletes draft -> 200 & playtest room closed
  const ownerDel = await post({ type: "delete-draft", packId: "pack-delete-draft-1", version: 1 }, owner);
  assert.equal(ownerDel.status, 200);
  const ownerDelBody = await ownerDel.json();
  assert.deepEqual(ownerDelBody.closedPlaytestRooms, [playtestData.roomCode]);
  assert.equal((await get(`/rooms/${playtestData.roomCode}`, owner)).status, 404);
  assert.equal((await (await get("?role=writer", owner)).json()).versions.some(v => v.packId === "pack-delete-draft-1"), false);

  // Draft #2: submitted -> reject delete (400), request-changes -> allow delete (200)
  assert.equal((await post({
    communitySlug: owner.communitySlug,
    type: "clone-official",
    templatePackId: "official-jakarta-compact-seek",
    packId: "pack-delete-draft-2",
    title: "Draft Delete Two",
    byline: "Owner",
    priceIdr: 15000,
  }, owner)).status, 200);
  assert.equal((await post({ type: "submit-draft", packId: "pack-delete-draft-2", version: 1 }, owner)).status, 200);
  const delSubmitted = await post({ type: "delete-draft", packId: "pack-delete-draft-2", version: 1 }, owner);
  assert.equal(delSubmitted.status, 400);
  assert.equal((await delSubmitted.json()).error, "invalid-status");

  assert.equal((await post({ type: "request-changes", packId: "pack-delete-draft-2", version: 1, note: "Fix hours" }, reviewer)).status, 200);
  const delChanges = await post({ type: "delete-draft", packId: "pack-delete-draft-2", version: 1 }, owner);
  assert.equal(delChanges.status, 200);

  // Draft #3: published and paused -> reject delete (400 invalid-status)
  assert.equal((await post({
    communitySlug: owner.communitySlug,
    type: "clone-official",
    templatePackId: "official-jakarta-compact-seek",
    packId: "pack-delete-draft-3",
    title: "Draft Published Three",
    byline: "Owner",
    priceIdr: 0,
  }, owner)).status, 200);
  assert.equal((await post({ type: "submit-draft", packId: "pack-delete-draft-3", version: 1 }, owner)).status, 200);
  assert.equal((await post({ type: "publish-version", packId: "pack-delete-draft-3", version: 1 }, reviewer)).status, 200);
  const delPublished = await post({ type: "delete-draft", packId: "pack-delete-draft-3", version: 1 }, owner);
  assert.equal(delPublished.status, 400);
  assert.equal((await delPublished.json()).error, "invalid-status");

  assert.equal((await post({ type: "pause-version", packId: "pack-delete-draft-3", version: 1, reason: "Seasonal" }, reviewer)).status, 200);
  const delPaused = await post({ type: "delete-draft", packId: "pack-delete-draft-3", version: 1 }, owner);
  assert.equal(delPaused.status, 400);
  assert.equal((await delPaused.json()).error, "invalid-status");
});

test("draft playtests validate Seek drafts and keep simulated results private", async t => {
  const { get, post, signIn } = await studioServer(t);
  const owner = await signIn("playtest-owner@kelana.test");
  const outsider = await signIn("playtest-outsider@kelana.test");
  const packId = "pack-playtest-seek";
  const clone = await post({
    communitySlug: owner.communitySlug,
    type: "clone-official", templatePackId: "official-jakarta-compact-seek", packId,
    title: "Playtest Seek Draft", byline: "Kreator Uji", priceIdr: 30000,
  }, owner);
  assert.equal(clone.status, 200);
  const { record } = await clone.json();
  const brokenPack = structuredClone(record.pack);
  brokenPack.session.maxPlayers = 99;
  const save = async pack => {
    const result = await post({ type: "save-draft", pack, snapshot: record.snapshot, rehashSnapshot: true }, owner);
    assert.equal(result.status, 200);
    return result.json();
  };
  assert.equal((await save(brokenPack)).validation.ok, false);

  const playtest = { type: "start-draft-playtest", packId, version: 1 };
  const forbidden = await post(playtest, outsider);
  assert.equal(forbidden.status, 403);
  assert.equal((await forbidden.json()).error, "forbidden");

  const invalid = await post(playtest, owner);
  assert.equal(invalid.status, 400);
  const invalidBody = await invalid.json();
  assert.equal(invalidBody.error, "validation-failed");
  assert.ok(invalidBody.validation?.errors.length > 0);

  assert.equal((await save(record.pack)).validation.ok, true);
  const started = await post(playtest, owner);
  assert.equal(started.status, 200);
  const { roomCode, format, qa, draftPlaytest, pass } = await started.json();
  assert.equal(format, "hide-and-seek");
  assert.equal(qa, true);
  assert.equal(draftPlaytest, true);
  assert.equal(pass.paid, false);
  assert.equal(pass.draftPlaytest, true);

  const roomPath = `/rooms/${roomCode}`;
  assert.equal((await get(roomPath, outsider)).status, 404);
  const initial = await (await get(roomPath, owner)).json();
  assert.equal(initial.qa, true);
  assert.equal(initial.draftPlaytest, true);
  assert.equal((await post({ type: "join-room", roomCode, name: "Pemain Uji" }, outsider)).status, 200);
  const act = async (member, action) => {
    const result = await post({ type: "room-action", roomCode, action }, member);
    assert.equal(result.status, 200);
    const body = await result.json();
    assert.equal(body.error, undefined, JSON.stringify(body));
    return body.room;
  };
  const { startPoint, stations } = initial.publicBoard;
  for (const [idx, member] of [owner, outsider].entries()) {
    await act(member, { type: "check-in-start", actionId: `check-in-${idx}`, fix: { qaLocationId: startPoint.id } });
    await act(member, { type: "ready", actionId: `ready-${idx}`, ready: true });
  }
  const headStart = await act(owner, { type: "start", actionId: "start" });
  assert.equal(headStart.phase, "head_start");
  const activeCatalog = await (await get("/catalog", owner)).json();
  assert.equal(activeCatalog.activeRooms.some(room => room.roomCode === roomCode), false);
  const lock = { type: "lock-anchor", stationId: stations[0].id, fix: { qaLocationId: stations[0].id } };
  await act(owner, { ...lock, actionId: "lock-1" });

  const advance = async expectedPhase => {
    const current = await (await get(roomPath, owner)).json();
    const result = await post({
      type: "seek-qa-advance", roomCode, step: "phase-end",
      actionId: `advance-${current.room.turnNumber}-to-${expectedPhase}`, expectedDeadline: current.room.phaseEndsAt,
    }, owner);
    assert.equal(result.status, 200);
    const { room } = await (await get(roomPath, owner)).json();
    assert.equal(room.phase, expectedPhase);
    return room;
  };
  await advance("seeking");
  const regroup = await advance("regroup");
  for (const [idx, member] of [owner, outsider].entries()) {
    await act(member, {
      type: "regroup-check-in", actionId: `regroup-${idx}`, fix: { qaLocationId: regroup.regroupPoint.id },
    });
  }
  await act(outsider, { ...lock, actionId: "lock-2" });
  assert.equal((await advance("seeking")).turnNumber, 2);
  await advance("finished");

  const catalog = await (await get("/catalog", owner)).json();
  assert.equal(catalog.editions.some(l => l.packId === packId), false);
  assert.equal(catalog.activeRooms.some(r => r.roomCode === roomCode), false);
  assert.equal(catalog.ownedPackIds.includes(packId), false);
  assert.equal(catalog.sharedRecaps.some(r => r.packId === packId), false);
  const myRecaps = await (await get("/recaps", owner)).json();
  assert.equal(myRecaps.recaps.some(recap => recap.matchId === roomCode), false);
  assert.equal((await get(`/recaps/${roomCode}`, owner)).status, 404);
});

test("valid Claim drafts stay editable while creator playtest admission is unavailable", async t => {
  const { get, post, signIn } = await studioServer(t);
  const owner = await signIn("claim-playtest-owner@kelana.test");
  const packId = "park-claim-playtest";
  const fixture = buildSyntheticLegacyClaimFixture({
    packId, title: "Claim Authoring Fixture", byline: "Creator", priceIdr: 25000,
  });
  const clone = await post({
    communitySlug: owner.communitySlug,
    type: "save-draft", pack: fixture.pack, snapshot: fixture.snapshot,
  }, owner);
  assert.equal(clone.status, 200);
  const { record } = await clone.json();
  const saved = await post({ type: "save-draft", pack: record.pack, snapshot: record.snapshot }, owner);
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).validation.ok, true);

  const stateBefore = await (await get("/catalog", owner)).json();
  for (const mode of ["group", "solo"]) {
    const play = await post({ type: "start-draft-playtest", packId, version: 1, mode }, owner);
    assert.equal(play.status, 400);
    const failure = await play.json();
    assert.equal(failure.error, "pack-unavailable");
    assert.equal(failure.roomCode, undefined);
    assert.equal(failure.pass, undefined);
  }
  const stateAfter = await (await get("/catalog", owner)).json();
  assert.deepEqual(stateAfter.activeRooms, stateBefore.activeRooms);
  assert.deepEqual(stateAfter.ownedPackIds, stateBefore.ownedPackIds);
});

test("Studio saves unverified content and gates submission and publication on current field evidence", async t => {
  const { get, post, signIn } = await studioServer(t, [adminEmail]);
  const owner = await signIn("field-verification@kelana.test");
  const reviewer = await signIn(adminEmail);
  const packId = "field-verification-claim";
  const fixture = buildSyntheticLegacyClaimFixture({
    packId, title: "Field Verification Demo", byline: "Test creator", priceIdr: 0,
  });
  const clone = await post({
    communitySlug: owner.communitySlug,
    type: "save-draft", pack: fixture.pack, snapshot: fixture.snapshot,
  }, owner);
  assert.equal(clone.status, 200);
  const { record: { pack, snapshot } } = await clone.json();
  const landmark = pack.geography.landmarks[0];
  Object.assign(landmark, { source: "osm-curated", osmId: "node/123456", fieldVerified: false });
  const save = () => post({ type: "save-draft", pack, snapshot }, owner);
  const submit = () => post({ type: "submit-draft", packId, version: 1 }, owner);
  const publish = () => post({ type: "publish-version", packId, version: 1 }, reviewer);

  const saved = await save();
  assert.equal(saved.status, 200);
  const body = await saved.json();
  assert.equal(body.record.pack.geography.landmarks[0].fieldVerified, false);
  assert.ok(body.validation.errors.some(issue => issue.code === "unverified-osm-landmark"));
  assert.equal((await submit()).status, 400);
  assert.equal((await publish()).status, 400);
  assert.equal((await (await get()).json()).listings.some(listing => listing.packId === packId), false);

  Object.assign(landmark, {
    fieldVerified: true, fieldVerifiedAt: "2026-11-27", fieldVerificationNote: "Checked the public entrance in person.",
  });
  assert.equal((await (await save()).json()).validation.ok, true);
  assert.equal((await submit()).status, 200);
  assert.equal((await publish()).status, 200);
  assert.ok((await (await get()).json()).listings.some(listing => listing.packId === packId));
});
