import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  applyClaimEngineAction, createClaimEngineMatch, createSoloServer, expireClaimEngineMatch,
  joinClaimEngineMatch, loadOfficialClaimPacks, loadOfficialSeekPacks, rulebookStore, viewClaimEngineMatch,
} from "../dist/index.js";
import { claimMatchRecap, projectPublicRecap, rulebookRecapStore } from "../dist/rulebook-recaps.js";
import { TEST_ADMIN } from "./auth-client.mjs";
import { buildSyntheticLegacyClaimFixture } from "./fixtures/legacy-claim-fixture.mjs";

const start = 1_800_000_000_000;
const seekEditions = loadOfficialSeekPacks().map(({ pack }) => pack.meta);
const compactSeek = seekEditions.find(({ packId }) => packId === "official-jakarta-compact-seek");
const wideSeek = seekEditions.find(({ packId }) => packId === "official-jakarta-wide-seek");
const host = "h".repeat(43);
const guest = "g".repeat(43);
const third = "t".repeat(43);
const outsider = "o".repeat(43);
let sequence = 0;

const fix = ({ latitude, longitude }, timestamp) => ({ latitude, longitude, timestamp, accuracy: 5 });

function act(store, code, player, at, action) {
  const reply = store.actInRoom(code, player, { actionId: `recap-${++sequence}`, ...action }, at);
  assert.equal(reply.error, undefined, JSON.stringify(action));
  return reply.room;
}

function startMatch(store, members, {
  packId = compactSeek.packId, version = compactSeek.version, hostName = "Pemain A", at = start,
} = {}) {
  const created = store.createFreeRoomFromRulebook(packId, version, host, hostName, at);
  assert.ok(created.ok, created.error);
  const { roomCode } = created;
  for (const [credential, name] of members) assert.ok(store.joinRoom(roomCode, credential, name, at).ok);
  const point = store.viewRoom(roomCode, host, at).publicBoard.startPoint;
  for (const credential of [host, ...members.map(([key]) => key)]) {
    act(store, roomCode, credential, at, { type: "check-in-start", fix: fix(point, at) });
    act(store, roomCode, credential, at, { type: "ready", ready: true });
  }
  const room = act(store, roomCode, host, at, { type: "start" });
  assert.equal(room.phase, "head_start");
  return { roomCode, room };
}

function seekTurn(store, code, hider, seeker, at, answer = false) {
  const before = store.viewRoom(code, hider, at);
  const anchor = before.publicBoard.stations[0];
  act(store, code, hider, at, { type: "lock-anchor", stationId: anchor.id, fix: fix(anchor, at) });
  const seeking = store.viewRoom(code, seeker, before.room.releaseAt).room;
  assert.equal(seeking.phase, "seeking");
  if (answer) {
    const askAt = seeking.now + 1000;
    const questionRoom = act(store, code, seeker, askAt, {
      type: "ask", family: "radar", itemId: "rad-500m", fix: fix(before.publicBoard.startPoint, askAt),
    });
    act(store, code, hider, askAt, { type: "answer-question", questionId: questionRoom.questions[0].id });
  }
  return store.viewRoom(code, hider, seeking.phaseEndsAt).room;
}

function finishTwoSeekTurns(store, roomCode, at, answer = false) {
  const regroup = seekTurn(store, roomCode, host, guest, at + 1000, answer);
  assert.equal(regroup.phase, "regroup");
  const regroupAt = regroup.now + 1000;
  for (const player of [host, guest]) {
    act(store, roomCode, player, regroupAt, { type: "regroup-check-in", fix: fix(regroup.regroupPoint, regroupAt) });
  }
  const finished = seekTurn(store, roomCode, guest, host, regroupAt + 1000);
  assert.equal(finished.phase, "finished");
  return finished;
}

test("legacy Claim recap projection preserves solo progress and recorded group highlights", () => {
  const { pack, snapshot } = buildSyntheticLegacyClaimFixture({ packId: "qa-recap-claim" });
  const landmarks = new Map(pack.geography.landmarks.map(landmark => [landmark.id, landmark.name]));
  for (const mode of ["solo", "group"]) {
    const match = createClaimEngineMatch({
      code: "RC-ABC123", pack, snapshot, mode, hostSeatId: "seat-1", hostName: "Host",
      hostCredentialHash: "fixture-host", rngInt: () => 0,
    });
    if (mode === "group") {
      assert.ok(joinClaimEngineMatch(match, { seatId: "seat-2", name: "Rival", credentialHash: "fixture-rival" }).ok);
    }
    const claimAct = (seatId, action, at = start) => {
      const result = applyClaimEngineAction(match, seatId, { ...action, actionId: `legacy-recap-${++sequence}` }, at);
      assert.equal(result.error, undefined);
      return result.room;
    };
    for (const { seatId } of match.seats) {
      claimAct(seatId, { type: "check-in-start", fix: fix(snapshot.startPoint, start) });
      claimAct(seatId, { type: "ready", ready: true });
    }
    const active = claimAct("seat-1", { type: "start" });
    assert.equal(claimMatchRecap(active, landmarks), undefined);
    if (mode === "group") {
      const landmark = pack.geography.landmarks.find(({ id }) => id === "m-bloc");
      claimAct("seat-1", { type: "check-in-landmark", landmarkId: landmark.id, fix: fix(landmark, start + 1000) }, start + 1000);
      claimAct("seat-1", { type: "submit-challenge", landmarkId: landmark.id, choiceId: "a" }, start + 2000);
    }
    assert.ok(expireClaimEngineMatch(match, active.deadline).changed);
    const finished = viewClaimEngineMatch(match, "seat-1", active.deadline);
    const recap = claimMatchRecap(finished, landmarks);
    assert.equal(recap.editionVersion, pack.meta.version);
    assert.equal(recap.completedAt, finished.outcome.at);
    assert.equal(recap.isSolo, mode === "solo");
    if (mode === "solo") {
      assert.deepEqual(recap.soloProgress, finished.soloProgress);
      assert.equal(recap.outcome.soloWon, false);
    } else {
      assert.equal(recap.outcome.winnerTeamId, finished.outcome.winnerTeamId);
      assert.equal(recap.standings[0].zonesControlled, 1);
      assert.equal(recap.standings[0].lockedLandmarks, 1);
      assert.deepEqual(recap.highlights, [{ kind: "locked", landmark: "M Bloc Space QA", seatId: "seat-1" }]);
    }
  }
});

test("private rulebook recaps persist authoritative results exactly once and survive restart", async t => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-recaps-"));
  const databasePath = join(dir, "matches.sqlite");
  let server;
  t.after(async () => {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  const store = rulebookStore(databasePath);
  let seekCode, forfeitedCode, lastTurn;
  try {
    ({ roomCode: seekCode } = startMatch(store, [[guest, "Pemain B"]]));
    assert.equal(store.readRecap(seekCode, host), undefined);
    lastTurn = finishTwoSeekTurns(store, seekCode, start, true);
    const seekRecap = store.readRecap(seekCode, host);
    assert.equal(seekRecap.turns.length, 2);
    assert.equal(seekRecap.turns[0].answeredQuestions, 1);
    assert.equal(seekRecap.editionVersion, compactSeek.version);
    assert.equal(seekRecap.completedAt, lastTurn.outcome.at);
    assert.deepEqual(seekRecap.turns.map(turn => turn.adjustedMs), lastTurn.turns.map(turn => turn.adjustedMs));
    assert.equal(store.viewRoom(seekCode, host, lastTurn.outcome.at + 1000).room.outcome.at, seekRecap.completedAt);
    assert.equal(store.listRecaps(host).filter(item => item.matchId === seekCode).length, 1);
    assert.equal(store.readRecap(seekCode, outsider), undefined);
    assert.equal(store.readRecap(seekCode, third), undefined);

    ({ roomCode: forfeitedCode } = startMatch(store, [[guest, "Pemain B"]]));
    const leave = { type: "leave", actionId: "leave-and-reopen-recap" };
    const left = store.actInRoom(forfeitedCode, guest, leave, start + 1000);
    assert.equal(left.room.outcome.reason, "forfeit");
    assert.equal(left.room.outcome.winnerSeatId, "seat-1");
    assert.deepEqual(store.actInRoom(forfeitedCode, guest, leave, start + 2000).room.outcome, left.room.outcome);
    assert.equal(store.listRecaps(guest).filter(item => item.matchId === forfeitedCode).length, 1);
    assert.equal(store.readRecap(forfeitedCode, guest).outcome.winnerSeatId, left.room.outcome.winnerSeatId);

    const { roomCode: incompleteCode } = startMatch(store, [[guest, "Pemain B"], [third, "Pemain C"]]);
    const pending = seekTurn(store, incompleteCode, host, guest, start + 1000);
    store.viewRoom(incompleteCode, host, pending.phaseEndsAt);
    assert.equal(store.readRecap(incompleteCode, guest).phase, "incomplete");
    assert.equal(store.readRecap(incompleteCode, third).outcome.reason, "regroup_timeout");
  } finally {
    store.close();
  }

  server = createSoloServer({ databasePath });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/rulebooks`;
  const fetchFor = (path, credential) => fetch(base + path, { headers: { cookie: `kelana_rulebook=${credential}` } });
  assert.equal((await fetchFor(`/rooms/${seekCode}`, host)).status, 404);
  assert.equal((await fetchFor(`/recaps/${seekCode}`, outsider)).status, 404);
  assert.deepEqual((await (await fetchFor("/recaps", outsider)).json()).recaps, []);
  const list = (await (await fetchFor("/recaps", guest)).json()).recaps;
  assert.equal(list.filter(item => item.matchId === seekCode).length, 1);
  assert.equal(list.filter(item => item.matchId === forfeitedCode).length, 1);
  const restored = (await (await fetchFor(`/recaps/${seekCode}`, guest)).json()).recap;
  assert.equal(restored.completedAt, lastTurn.outcome.at);
  assert.equal(restored.outcome.winnerSeatId, lastTurn.outcome.winnerSeatId);
  assert.doesNotMatch(JSON.stringify(restored), /latitude|longitude|anchorStationId|foundCode|privateComputedAnswer|photoId|overlay|cardId|credentialHash/);
});

test("community recap sharing is private by default, strips private fields, supports unshare, and isolates edition versions", async t => {
  const dir = mkdtempSync(join(tmpdir(), "kelana-shared-recaps-"));
  const databasePath = join(dir, "shared.sqlite");
  let server;
  t.after(async () => {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });

  const creator = "c".repeat(43);
  const store = rulebookStore(databasePath);
  let v1Code, v2Code, seekCode;
  const customPackId = "komunitas-blok-m-seek";
  try {
    const publish = (version, title, at) => {
      const cloned = store.cloneOfficialTemplate("official-jakarta-compact-seek", creator, {
        packId: customPackId, title, byline: "Tim Komunitas", priceIdr: 0,
      }, at);
      assert.ok(cloned.ok, cloned.error);
      assert.equal(cloned.record.version, version);
      assert.ok(store.submitDraft(creator, customPackId, version, at).ok);
      assert.ok(store.reviewVersion(customPackId, version, { action: "publish" }, TEST_ADMIN, at).ok);
    };
    publish(1, "Edisi Komunitas Blok M", start);
    ({ roomCode: v1Code } = startMatch(store, [[guest, "Rahasia Guest"]], {
      packId: customPackId, version: 1, hostName: "Rahasia Host",
    }));
    finishTwoSeekTurns(store, v1Code, start, true);

    const v2Start = start + 6000;
    publish(2, "Edisi Komunitas Blok M Rev 2", v2Start);
    ({ roomCode: v2Code } = startMatch(store, [[guest, "Nama Tamu V2"]], {
      packId: customPackId, version: 2, hostName: "Nama Ruang V2", at: v2Start,
    }));
    const tied = finishTwoSeekTurns(store, v2Code, v2Start);
    assert.equal(tied.outcome.winnerSeatId, null);
    assert.equal(store.readRecap(v2Code, guest).outcome.winnerSeatId, null);

    ({ roomCode: seekCode } = startMatch(store, [[guest, "Sembunyi Rahasia"]]));
    finishTwoSeekTurns(store, seekCode, start, true);
  } finally {
    store.close();
  }

  server = createSoloServer({ databasePath });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/rulebooks`;
  const get = (path, cred) => fetch(base + path, cred ? { headers: { cookie: `kelana_rulebook=${cred}` } } : undefined);
  const post = (path, body, cred) => fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cred ? { cookie: `kelana_rulebook=${cred}` } : {}) },
    body: JSON.stringify(body),
  });

  // Private by default: visitor cannot open private recap, public list is empty, outsider cannot publish.
  assert.equal((await get(`/recaps/${v1Code}`)).status, 404);
  assert.equal((await get(`/recaps/${v1Code}`, outsider)).status, 404);
  assert.deepEqual((await (await get("/shared")).json()).recaps, []);
  assert.equal((await post(`/recaps/${v1Code}/share`, {}, outsider)).status, 404);
  const privateDetail = await (await get(`/recaps/${v1Code}`, host)).json();
  assert.equal(privateDetail.share, null);
  assert.equal(privateDetail.publicRecap, null);

  // Participant shares v1 with default anonymous aliases (room names must NOT leak!).
  const sharedV1Res = await post(`/recaps/${v1Code}/share`, {}, host);
  assert.equal(sharedV1Res.status, 200);
  const sharedV1 = await sharedV1Res.json();
  assert.match(sharedV1.share.shareId, /^SR-[\dA-F]{12}$/);
  assert.equal(sharedV1.publicRecap.editionVersion, 1);
  assert.equal(sharedV1.publicRecap.editionHref, `/catalog?edition=${customPackId}&version=1`);
  assert.deepEqual(sharedV1.publicRecap.players.map(p => p.alias), ["Pemain 1", "Pemain 2"]);

  // Visitor reads the public recap and catalog without any cookie.
  const visitorV1 = await (await get(`/shared/${sharedV1.share.shareId}`)).json();
  const v1Json = JSON.stringify(visitorV1);
  assert.equal(visitorV1.recap.shareId, sharedV1.share.shareId);
  assert.doesNotMatch(v1Json, /Rahasia Host|Rahasia Guest/);
  assert.equal(v1Json.includes(v1Code), false, "Public payload must never include room code / matchId");
  assert.doesNotMatch(v1Json, /matchId|seatId|teamId|credentialHash|latitude|longitude|photoId|anchorStationId|foundCode|cardId/);

  // Publish v2 with a custom alias attempting to embed a room code -> room code is stripped.
  const v2Recap = (await (await get(`/recaps/${v2Code}`, host)).json()).recap;
  const v2Seat = v2Recap.players[0].seatId;
  const sharedV2 = await (await post(`/recaps/${v2Code}/share`, {
    aliases: { [v2Seat]: `Penjelajah ${v2Code} Jaya` },
  }, host)).json();
  assert.equal(sharedV2.publicRecap.editionVersion, 2);
  assert.equal(sharedV2.publicRecap.editionHref, `/catalog?edition=${customPackId}&version=2`);
  assert.equal(sharedV2.publicRecap.players[0].alias, "Penjelajah Jaya");
  assert.equal(JSON.stringify(sharedV2.publicRecap).includes(v2Code), false);

  // Edition version isolation: v1 and v2 list ONLY their respective shared matches.
  const v1List = (await (await get(`/shared?edition=${customPackId}&version=1`)).json()).recaps;
  const v2List = (await (await get(`/shared?edition=${customPackId}&version=2`)).json()).recaps;
  assert.deepEqual(v1List.map(item => item.shareId), [sharedV1.share.shareId]);
  assert.deepEqual(v2List.map(item => item.shareId), [sharedV2.share.shareId]);
  assert.equal(v1List[0].editionHref, `/catalog?edition=${customPackId}&version=1`);
  assert.equal(v2List[0].editionHref, `/catalog?edition=${customPackId}&version=2`);

  // Edition with no shared matches returns an empty list gracefully.
  assert.deepEqual((await (await get(`/shared?edition=${wideSeek.packId}&version=${wideSeek.version}`)).json()).recaps, []);

  // Share Hide & Seek recap and confirm zero private clue / hiding location / photo / credential fields.
  const sharedSeek = await (await post(`/recaps/${seekCode}/share`, { useApprovedRoomNames: true }, guest)).json();
  const seekPublic = await (await get(`/shared/${sharedSeek.share.shareId}`)).json();
  const seekJson = JSON.stringify(seekPublic);
  assert.equal(seekPublic.recap.format, "hide-and-seek");
  assert.equal(seekPublic.recap.turns.length, 2);
  assert.equal(seekPublic.recap.turns[0].answeredQuestions, 1);
  assert.equal(seekJson.includes(seekCode), false);
  assert.doesNotMatch(seekJson, /matchId|seatId|hiderSeatId|credentialHash|latitude|longitude|anchorStationId|foundCode|photoId|overlay|cardId|privateComputedAnswer/);

  // Catalog endpoint exposes sharedRecaps for edition pages without extra requests.
  const catalog = await (await get("/catalog")).json();
  assert.equal(catalog.sharedRecaps.filter(r => r.packId === customPackId && r.editionVersion === 1).length, 1);
  assert.equal(catalog.sharedRecaps.filter(r => r.packId === customPackId && r.editionVersion === 2).length, 1);

  // Outsider cannot unshare; participant unshares -> disappears from public link & edition list, private recap stays intact!
  assert.equal((await post(`/recaps/${v1Code}/unshare`, {}, outsider)).status, 404);
  const unshared = await (await post(`/recaps/${v1Code}/unshare`, {}, guest)).json();
  assert.equal(unshared.share, null);
  assert.equal((await get(`/shared/${sharedV1.share.shareId}`)).status, 404);
  assert.deepEqual((await (await get(`/shared?edition=${customPackId}&version=1`)).json()).recaps, []);
  const stillPrivate = await (await get(`/recaps/${v1Code}`, host)).json();
  assert.equal(stillPrivate.recap.matchId, v1Code);
  assert.equal(stillPrivate.share, null);

  // Re-sharing generates a brand-new shareId so the previously revoked link remains dead.
  const reshared = await (await post(`/recaps/${v1Code}/share`, {}, host)).json();
  assert.notEqual(reshared.share.shareId, sharedV1.share.shareId);
  assert.equal((await get(`/shared/${sharedV1.share.shareId}`)).status, 404);
  assert.equal((await get(`/shared/${reshared.share.shareId}`)).status, 200);
});

test("Seek activity restores the current deadline and keeps old question events scoped through a turn change", () => {
  const store = rulebookStore(":memory:");
  try {
    const { roomCode, room: headStart } = startMatch(store, [[guest, "Pemain B"], [third, "Pemain C"]]);
    const board = store.viewRoom(roomCode, host, start).publicBoard;
    const anchor = board.stations[0];
    act(store, roomCode, host, start, { type: "lock-anchor", stationId: anchor.id, fix: fix(anchor, start) });
    const seeking = store.viewRoom(roomCode, guest, headStart.releaseAt).room;
    const askedAt = seeking.now + 1000;
    const questionAction = {
      type: "ask", family: "radar", itemId: "rad-500m", fix: fix(board.startPoint, askedAt),
      actionId: "activity-radar",
    };
    const first = store.actInRoom(roomCode, guest, questionAction, askedAt);
    assert.equal(first.error, undefined);
    const { deadline } = first.room.questions[0];
    const pending = store.viewRoom(roomCode, host, askedAt).activity;
    assert.equal(pending.prompt.kind, "question");
    assert.equal(pending.prompt.deadline, deadline);
    assert.equal(store.viewRoom(roomCode, guest, askedAt).activity.prompt, null);
    assert.equal(store.viewRoom(roomCode, third, askedAt).activity.events.some(event => event.kind === "question"), false);
    assert.equal(store.viewRoom(roomCode, outsider, askedAt), undefined);
    store.actInRoom(roomCode, guest, questionAction, askedAt);
    assert.deepEqual(store.viewRoom(roomCode, host, askedAt).activity, pending);
    assert.doesNotMatch(JSON.stringify(pending), /"photoId"|"answerCode"|"anchorStationId"|"overlay"|"referencePoint"/);

    const warning = store.viewRoom(roomCode, host, deadline - 20_000).activity;
    assert.match(warning.prompt.text, /hampir habis/);
    assert.notEqual(warning.prompt.id, pending.prompt.id);
    assert.equal(warning.sequence, pending.sequence);
    const expired = store.viewRoom(roomCode, host, deadline).activity;
    assert.equal(expired.prompt, null);
    assert.equal(expired.events.filter(event => event.kind === "question-closed").length, 1);
    const seeker = store.viewRoom(roomCode, guest, deadline).activity;
    assert.equal(seeker.events.find(event => event.kind === "question-closed").alert, true);
    assert.equal(store.viewRoom(roomCode, third, deadline).activity.events.some(event => event.kind === "question-closed"), false);

    const regroup = store.viewRoom(roomCode, guest, seeking.phaseEndsAt);
    assert.equal(regroup.activity.prompt.panel, "regroup");
    for (const player of [host, guest, third]) {
      act(store, roomCode, player, seeking.phaseEndsAt, {
        type: "regroup-check-in", fix: fix(regroup.room.regroupPoint, seeking.phaseEndsAt),
      });
    }
    const nextTurn = store.viewRoom(roomCode, guest, seeking.phaseEndsAt);
    assert.equal(nextTurn.room.role, "hider");
    assert.equal(nextTurn.activity.prompt.kind, "role");
    assert.equal(nextTurn.activity.events.filter(event => event.kind === "question-closed").length, 1);
    assert.equal(store.viewRoom(roomCode, host, seeking.phaseEndsAt).activity.prompt, null);
  } finally {
    store.close();
  }
});

test("Legacy shared recap rows normalize editionHref from /?edition= to /catalog?edition=", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const recaps = rulebookRecapStore(db);
    const matchId = "RB-LEGACY1";
    const shareId = "SR-112233445566";
    const packId = "official-jakarta-compact-seek";
    const version = 1;
    const participantHash = "p".repeat(64);
    const privateRecap = {
      matchId, packId, editionVersion: version, title: "Legacy Seek", completedAt: start, simulated: false,
      format: "hide-and-seek", phase: "finished", outcome: { reason: "scored", winnerSeatId: "seat-1", at: start },
      players: [{ seatId: "seat-1", name: "Host" }], turns: [],
    };
    const legacyPublic = {
      ...projectPublicRecap(privateRecap, shareId, start, { "seat-1": "Pemain 1" }),
      editionHref: `/?edition=${packId}&version=${version}`,
    };
    db.prepare("INSERT INTO rulebook_recaps (match_id, completed_at, payload) VALUES (?, ?, ?)")
      .run(matchId, start, JSON.stringify(privateRecap));
    db.prepare("INSERT INTO rulebook_recap_participants (credential_hash, match_id) VALUES (?, ?)")
      .run(participantHash, matchId);
    db.prepare(
      "INSERT INTO rulebook_shared_recaps (share_id, match_id, pack_id, edition_version, published_at, aliases, payload) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(shareId, matchId, packId, version, start, JSON.stringify({ "seat-1": "Pemain 1" }), JSON.stringify(legacyPublic));

    const expected = `/catalog?edition=${packId}&version=${version}`;
    assert.equal(recaps.getPublic(shareId)?.editionHref, expected);
    assert.equal(recaps.getWithShare(matchId, participantHash)?.publicRecap?.editionHref, expected);
    assert.equal(recaps.listPublic(packId, version)[0]?.editionHref, expected);
  } finally {
    db.close();
  }
});
