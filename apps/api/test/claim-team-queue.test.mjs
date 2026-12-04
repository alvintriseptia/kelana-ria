import assert from "node:assert/strict";
import { test } from "node:test";
import { computeGeoSnapshotHash, createClaimTeamMatch } from "../dist/index.js";
import { createClaimTeamLobby } from "../dist/claim-engine/claim-team-lobby.js";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const second = 1_000;
const minute = 60 * second;
const epoch = 1_800_000_000_000;
const roster = ["a", "b", "c", "d"].map(id => ({ teamId: id.toUpperCase(), captainId: id, memberIds: [id, id + "2"] }));

function fixture(durationMs = 120 * minute, teamCount = 3) {
  const { pack, snapshot } = claimTeamDraft();
  pack.session.durationMs = durationMs;
  const first = pack.geography.landmarks[0];
  Object.assign(first, {
    id: "L1", interactionRadiusMeters: 25,
    challenge: {
      timeLimitMs: Math.min(3 * minute, durationMs), effortMinutes: 4,
      learningExplanation: "Only discoverers can read this.",
      steps: [{ primitive: "observation_input", prompt: "Private task.", inputMode: "text", acceptedAnswers: ["bridge"] }],
    },
  });
  pack.geography.landmarks.push({ ...first, id: "L2", latitude: first.latitude - 0.002 });
  snapshot.hash = computeGeoSnapshotHash(snapshot);
  pack.geography.geoSnapshotHash = snapshot.hash;
  let clock = 0;
  let lobby = createClaimTeamLobby(pack.session, roster.slice(0, teamCount), () => true);
  const facts = [];
  const makeMatch = restored => createClaimTeamMatch({
    pack, snapshot, lobby, restored, now: () => epoch + clock, record: fact => facts.push(fact),
    storePhotos: () => assert.fail("This fixture does not submit photos"),
  });
  let match = makeMatch();
  function restart() {
    const savedLobby = JSON.parse(JSON.stringify(lobby.snapshot()));
    const savedMatch = JSON.parse(JSON.stringify(match.snapshotState()));
    lobby = createClaimTeamLobby(pack.session, savedLobby, () => true, savedLobby);
    match = makeMatch(savedMatch);
  }
  const at = offset => {
    assert.ok(offset >= clock, "the server clock only advances");
    clock = offset;
  };
  const fix = (landmarkId = "L1", overrides = {}) => {
    const { latitude, longitude } = pack.geography.landmarks.find(point => point.id === landmarkId);
    return { latitude, longitude, accuracy: 30, timestamp: epoch + clock, ...overrides };
  };
  const view = actor => match.view(actor);
  const right = actor => view(actor).claimRight;
  const owner = (actor = "a") => view(actor).landmarks[0].ownership;
  let serial = 0;
  const start = (actor, landmarkId = "L1") => match.start(actor, {
    landmarkId, actionId: "start-" + ++serial, fix: fix(landmarkId),
  });
  async function discover(actor, landmarkId = "L1") {
    const started = start(actor, landmarkId);
    assert.equal(started.ok, true);
    const result = await match.submit(actor, {
      attemptId: started.attemptId, actionId: "submit-" + ++serial,
      fix: fix(landmarkId), responses: [{ inputValue: "bridge" }],
    });
    assert.equal(result.ok, true);
    return result.ownership;
  }
  const wait = (actor, rightId, actionId = "wait-" + ++serial, sample = fix()) =>
    match.decideClaimRight(actor, { type: "wait", rightId, actionId, fix: sample });
  const abandon = (actor, rightId, actionId = "exit-" + ++serial) =>
    match.decideClaimRight(actor, { type: "abandon", rightId, actionId });
  const ping = (actor, rightId, sample = fix()) => match.claimRightPresence(actor, rightId, sample);
  const lock = (actor, landmarkId = "L1", sample = fix(landmarkId), actionId = "lock-" + ++serial) =>
    match.permanentLock(actor, { landmarkId, actionId, fix: sample });
  function keepPresent(through, ...participants) {
    assert.ok(through >= clock);
    while (clock < through) {
      at(Math.min(clock + 10 * second, through));
      for (const [actor, id] of participants) assert.equal(ping(actor, id).ok, true);
    }
  }
  return {
    get match() { return match; }, get lobby() { return lobby; },
    at, fix, view, right, owner, start, discover, wait, abandon, ping, lock, keepPresent, facts, restart,
  };
}

async function queued(f) {
  assert.equal(await f.discover("a"), "acquired");
  f.at(second);
  assert.equal(await f.discover("c"), "conditional-right");
  const c = f.right("c").id;
  f.at(2 * second);
  assert.equal(await f.discover("b"), "conditional-right");
  const b = f.right("b").id;
  f.at(3 * second);
  assert.equal(f.wait("b", b, "wait-b").ok, true);
  assert.equal(f.wait("c", c, "wait-c").ok, true);
  return [b, c];
}

test("C08 Wait acceptance orders FIFO and the server transfers ownership twice at due times", async () => {
  const f = fixture();
  const [b, c] = await queued(f);
  assert.equal(f.wait("b", b, "wait-b").ok, true);
  assert.equal(f.wait("b", b).error, "already-queued");
  assert.equal(f.abandon("b", b, "wait-b").error, "action-conflict");
  assert.equal(f.wait("c2", c, "wait-c").error, "captain-only");
  assert.equal(f.right("b2").position, 1);
  assert.equal(f.right("c2").position, 2);
  assert.equal(f.right("c").estimatedWaitMs, 10 * minute - 3 * second);
  assert.equal(f.start("b", "L2").error, "pending-claim-right");
  assert.equal(f.view("c2").discoveries.length, 1);
  assert.equal(f.right("a"), null);
  assert.doesNotMatch(JSON.stringify(f.view("a")), new RegExp(b + "|" + c));

  f.keepPresent(5 * minute - 1, ["b", b], ["c", c]);
  assert.equal(f.owner().ownerTeamId, "A");
  f.at(5 * minute);
  f.match.advance();
  assert.deepEqual(f.owner(), { status: "protected", ownerTeamId: "B", protectedUntil: epoch + 10 * minute });
  assert.equal(f.right("b"), null);
  assert.equal(f.view("b2").lastClaimRightOutcome.reason, "acquired");
  assert.equal(f.right("c").position, 1);
  assert.equal(f.right("c").estimatedWaitMs, 5 * minute);
  assert.equal(f.wait("b", b, "wait-b").ok, true);
  assert.equal(f.start("b").error, "already-discovered");

  f.keepPresent(10 * minute - 1, ["c", c]);
  f.at(10 * minute + second);
  f.match.advance();
  assert.deepEqual(f.owner(), { status: "protected", ownerTeamId: "C", protectedUntil: epoch + 15 * minute });
  assert.equal(f.view("c").lastClaimRightOutcome.at, epoch + 10 * minute);
  assert.equal(f.view("c").discoveries.length, 1);
});

test("C08 explicit abandon, queue exit and decision expiry preserve earned outcomes", async () => {
  const f = fixture();
  await f.discover("a");
  await f.discover("b");
  await f.discover("c");
  const b = f.right("b").id;
  const c = f.right("c").id;
  assert.equal(f.right("b2").decisionExpiresAt, epoch + 30 * second);
  assert.equal(f.right("b").prospectivePosition, 1);
  assert.equal(f.start("c", "L2").error, "pending-claim-right");
  assert.equal(f.abandon("b2", b).error, "captain-only");
  assert.equal(f.abandon("b", b, "leave-b").ok, true);
  assert.equal(f.abandon("b", b, "leave-b").ok, true);
  assert.equal(f.view("b").lastClaimRightOutcome.wasQueued, false);
  assert.equal(f.wait("b", b).error, "claim-right-closed");
  f.at(30 * second);
  assert.equal(f.wait("c", c).error, "claim-right-closed");
  assert.equal(f.view("c").lastClaimRightOutcome.reason, "decision-expired");
  for (const actor of ["b", "c"]) {
    assert.equal(f.view(actor).discoveries.length, 1);
    assert.deepEqual(f.view(actor).discoveries[0].rewardEntitlement, { effortMinutes: 4 });
    assert.equal(f.start(actor).error, "already-discovered");
    assert.equal(f.start(actor, "L2").ok, true);
  }

  const exit = fixture();
  const [head, tail] = await queued(exit);
  assert.equal(exit.abandon("b", head, "leave-head").ok, true);
  assert.equal(exit.abandon("b", head, "leave-head").ok, true);
  assert.equal(exit.right("c").id, tail);
  assert.equal(exit.right("c").position, 1);
  assert.equal(exit.view("b").lastClaimRightOutcome.reason, "abandoned");
  assert.equal(exit.view("b").lastClaimRightOutcome.wasQueued, true);
  assert.equal(exit.view("b").discoveries[0].landmarkId, "L1");
});

test("C08 a pending decision lasts through protection expiry and has no FIFO priority until Wait", async () => {
  for (const competingSuccess of [false, true]) {
    const f = fixture();
    await f.discover("a");
    f.at(4 * minute + 50 * second);
    await f.discover("b");
    const id = f.right("b").id;
    f.at(5 * minute);
    f.match.advance();
    assert.equal(f.owner().status, "claimed");
    assert.equal(f.right("b").status, "decision");
    if (competingSuccess) assert.equal(await f.discover("c"), "acquired");
    assert.equal(f.wait("b", id).ok, true);
    assert.equal(f.owner().ownerTeamId, competingSuccess ? "C" : "B");
    assert.equal(f.right("b")?.position, competingSuccess ? 1 : undefined);
  }

  const onTie = fixture();
  await onTie.discover("a");
  onTie.at(4 * minute + 30 * second);
  await onTie.discover("b");
  const id = onTie.right("b").id;
  onTie.at(5 * minute);
  assert.equal(onTie.wait("b", id).error, "claim-right-closed");
  assert.deepEqual(onTie.owner(), { status: "claimed", ownerTeamId: "A" });
});

test("C09 a disconnected head keeps its position and re-verification can immediately transfer", async () => {
  const f = fixture();
  const [b, c] = await queued(f);
  const lostAt = 4 * minute + 30 * second;
  f.keepPresent(lostAt - 1, ["b", b], ["c", c]);
  f.at(lostAt);
  const cached = f.fix();
  assert.equal(f.match.claimRightConnectionLost("b", b).ok, true);
  assert.equal(f.ping("b", b, cached).error, "stale-fix");
  assert.deepEqual(f.right("b2").presence, { status: "unverified", graceExpiresAt: epoch + lostAt + minute });
  assert.equal(f.right("c").estimatedWaitMs, null);
  assert.equal(f.right("c").blockedByUnverifiedTeam, true);
  f.keepPresent(5 * minute, ["c", c]);
  assert.deepEqual(f.owner(), { status: "claimed", ownerTeamId: "A" });
  assert.equal(f.right("b").position, 1);
  assert.equal(f.right("c").position, 2);
  assert.equal(f.ping("b2", b).error, "captain-only");
  f.keepPresent(5 * minute + 20 * second, ["c", c]);
  assert.equal(f.ping("b", b).ok, true);
  assert.deepEqual(f.owner(), { status: "protected", ownerTeamId: "B", protectedUntil: epoch + 10 * minute + 20 * second });
});

test("C09 unverified GPS starts a fixed grace and an equal-time fix cannot rescue an expired head", async () => {
  const f = fixture();
  const [b, c] = await queued(f);
  const lostAt = 4 * minute + 30 * second;
  f.keepPresent(lostAt, ["b", b], ["c", c]);
  assert.equal(f.ping("b", b, f.fix("L1", { accuracy: 50.1 })).error, "inaccurate-fix");
  f.keepPresent(5 * minute, ["c", c]);
  assert.equal(f.owner().ownerTeamId, "A");
  assert.equal(f.owner().status, "claimed");
  assert.equal(f.match.claimRightConnectionLost("b", b).ok, true);
  assert.equal(f.right("b").presence.graceExpiresAt, epoch + lostAt + minute);
  f.keepPresent(lostAt + minute - 1, ["c", c]);
  f.at(lostAt + minute);
  assert.equal(f.ping("b", b).error, "claim-right-closed");
  assert.equal(f.view("b").lastClaimRightOutcome.reason, "presence-expired");
  assert.equal(f.view("b").discoveries.length, 1);
  assert.deepEqual(f.owner(), { status: "protected", ownerTeamId: "C", protectedUntil: epoch + lostAt + 6 * minute });
});

test("C09 scheduled GPS freshness expiry and confirmed departure update the queue", async () => {
  const f = fixture();
  const [b, c] = await queued(f);
  f.at(18 * second);
  assert.deepEqual(f.right("b").presence, { status: "verified" });
  f.at(18 * second + 1);
  f.match.advance();
  assert.deepEqual(f.right("b").presence, { status: "unverified", graceExpiresAt: epoch + 78 * second + 1 });
  assert.equal(f.ping("b", b).ok, true);
  f.at(18 * second + 2);
  assert.equal(f.ping("b", b, f.fix("L2", { timestamp: epoch + 18 * second })).error, "stale-fix");
  assert.equal(f.ping("b", "previous-right", f.fix("L2")).error, "claim-right-closed");
  assert.equal(f.ping("b", b, f.fix("L2")).error, "outside-radius");
  assert.equal(f.view("b").lastClaimRightOutcome.reason, "departed");
  assert.equal(f.right("c").position, 1);
  assert.equal(f.ping("c", c).ok, true);
  assert.equal(f.right("c").estimatedWaitMs, 5 * minute - 18 * second - 2);
});

test("C09 captain transfer preserves FIFO and the new captain must supply a fresh fix", async () => {
  const f = fixture();
  const [b, c] = await queued(f);
  const transfer = 5 * minute - 5 * second;
  f.keepPresent(transfer - 1, ["b", b], ["c", c]);
  const oldSample = f.fix();
  f.at(transfer);
  assert.equal(f.lobby.transfer("a", true, "B", "b2"), undefined);
  assert.equal(f.ping("b2", b).error, "stale-fix");
  f.keepPresent(5 * minute, ["c", c]);
  assert.equal(f.right("b2").position, 1);
  assert.equal(f.right("b2").presence.graceExpiresAt, epoch + transfer + minute);
  assert.equal(f.owner().status, "claimed");
  assert.equal(f.ping("b", b).error, "captain-only");
  assert.equal(f.ping("b2", b, oldSample).error, "stale-fix");
  assert.equal(f.ping("b2", b).ok, true);
  assert.equal(f.owner().ownerTeamId, "B");

  const tie = fixture();
  const [head, tail] = await queued(tie);
  tie.keepPresent(5 * minute - 1, ["b", head], ["c", tail]);
  tie.at(5 * minute);
  assert.equal(tie.lobby.transfer("b", false, "B", "b2"), undefined);
  assert.equal(tie.owner().ownerTeamId, "B");
  assert.equal(tie.right("b2"), null);
});

test("C09 grace and protection expiring together allow the next verified head at the same timestamp", async () => {
  const f = fixture();
  const [b, c] = await queued(f);
  f.keepPresent(4 * minute, ["b", b], ["c", c]);
  assert.equal(f.match.claimRightConnectionLost("b", b).ok, true);
  f.keepPresent(5 * minute - 1, ["c", c]);
  f.at(5 * minute);
  f.match.advance();
  assert.equal(f.view("b").lastClaimRightOutcome.reason, "presence-expired");
  assert.deepEqual(f.owner(), { status: "protected", ownerTeamId: "C", protectedUntil: epoch + 10 * minute });
});

test("C12 deadline wins at equality and earlier transfers reconcile when the server advances late", async () => {
  for (const cutoff of [5 * minute, 5 * minute + 1]) {
    const f = fixture(cutoff);
    const [b, c] = await queued(f);
    f.keepPresent(5 * minute - 1, ["b", b], ["c", c]);
    f.at(cutoff + minute);
    f.match.advance();
    assert.equal(f.owner().ownerTeamId, cutoff > 5 * minute ? "B" : "A");
    assert.equal(f.view("b").lastClaimRightOutcome.reason, cutoff > 5 * minute ? "acquired" : "game-ended");
    assert.equal(f.view("c").lastClaimRightOutcome.reason, "game-ended");
    assert.equal(f.view("b").discoveries.length, 1);
    assert.equal(f.right("c"), null);
    assert.equal(f.abandon("c", c).error, "game-ended");
    assert.equal(f.wait("b", b, "wait-b").ok, true);
  }
});

test("C09 a queued team forfeits on a delayed departure newer than its on-site proof", async () => {
  const f = fixture();
  await f.discover("a");
  f.at(5 * minute - 8 * second);
  const attempt = f.start("b");
  const onSite = f.fix();
  f.at(5 * minute - 5 * second);
  const offSite = f.fix("L2");
  f.at(5 * minute - 4 * second);
  assert.equal((await f.match.submit("b", {
    attemptId: attempt.attemptId, actionId: "arrived-b", fix: onSite, responses: [{ inputValue: "bridge" }],
  })).ownership, "conditional-right");
  const id = f.right("b").id;
  assert.equal(f.wait("b", id, "wait-delayed", onSite).ok, true);
  f.at(5 * minute - 3 * second);
  assert.equal(f.ping("b", id, offSite).error, "outside-radius");
  f.at(5 * minute);
  f.match.advance();
  assert.equal(f.view("b").lastClaimRightOutcome.reason, "departed");
  assert.equal(f.view("b").discoveries.length, 1);
  assert.deepEqual(f.owner(), { status: "claimed", ownerTeamId: "A" });
});

test("C09/C10/UX03 locks with an unverified head, cancels rival attempts and rights, and retains earned outcomes", async () => {
  const f = fixture(120 * minute, 4);
  await f.discover("a");
  const lockAt = 5 * minute;
  f.at(lockAt - 30 * second);
  await f.discover("c");
  const c = f.right("c").id;
  assert.equal(f.wait("c", c, "wait-c").ok, true);
  f.at(lockAt - 10 * second);
  const { attemptId } = f.match.start("b", { landmarkId: "L1", actionId: "start-b", fix: f.fix() });
  await f.discover("d");
  const d = f.right("d").id;
  const earned = Object.fromEntries(["a", "c", "d"].map(actor => [actor, f.view(actor).discoveries]));
  f.at(lockAt);
  assert.deepEqual(f.owner(), { status: "claimed", ownerTeamId: "A" });
  assert.equal(f.right("c").presence.status, "unverified");
  assert.equal(f.right("c").estimatedWaitMs, null);
  assert.equal(f.right("d").status, "decision");
  assert.equal(f.view("a").landmarks[0].canRequestPermanentLock, true);
  assert.equal(f.view("a2").landmarks[0].canRequestPermanentLock, false);

  assert.deepEqual(f.lock("a", "L1", f.fix(), "lock-a"), { ok: true });
  assert.deepEqual(f.owner("b"), { status: "locked", ownerTeamId: "A" });
  assert.deepEqual(f.view("a2").permanentLockToken, { status: "spent", landmarkId: "L1", at: epoch + lockAt });
  assert.deepEqual(f.view("b2").permanentLockToken, { status: "available" });
  assert.equal(f.view("a").landmarks[0].canRequestPermanentLock, false);
  assert.equal(f.view("a").lastAttemptCancellation, null);
  assert.equal(f.view("b2").attempt, null);
  assert.deepEqual(f.view("b2").lastAttemptCancellation, {
    attemptId, landmarkId: "L1", reason: "landmark-locked", at: epoch + lockAt,
  });
  assert.equal(f.view("b2").landmarks[0].cooldown, undefined);
  assert.deepEqual(f.view("b2").discoveries, []);
  assert.deepEqual(await f.match.submit("b", {
    attemptId, actionId: "late-submission", fix: f.fix(), responses: [{ inputValue: "bridge" }],
  }), { ok: false, error: "landmark-locked" });
  assert.equal(f.match.start("b", { landmarkId: "L1", actionId: "start-b", fix: f.fix() }).error, "landmark-locked");
  for (const [actor, rightId] of [["c", c], ["d", d]]) {
    assert.equal(f.right(actor), null);
    assert.deepEqual(f.view(actor + "2").lastClaimRightOutcome, {
      rightId, landmarkId: "L1", reason: "landmark-locked", at: epoch + lockAt,
    });
    assert.equal(f.ping(actor, rightId).error, "claim-right-closed");
    assert.equal(f.wait(actor, rightId).error, "claim-right-closed");
  }
  assert.deepEqual(f.wait("c", c, "wait-c"), { ok: true });
  assert.equal(f.right("c"), null);
  assert.equal(f.view("a").lastClaimRightOutcome, null);
  for (const [actor, discoveries] of Object.entries(earned)) assert.deepEqual(f.view(actor).discoveries, discoveries);
  for (const actor of ["a", "b", "c", "d"]) assert.equal(f.start(actor).error, "landmark-locked");
  for (const actor of ["b", "c", "d"]) assert.equal(f.start(actor, "L2").ok, true);
  f.at(lockAt + 10 * minute);
  assert.deepEqual(f.owner(), { status: "locked", ownerTeamId: "A" });
});

test("C03/C10 captain authority and on-site ownership gate the team's single token", async () => {
  const f = fixture();
  await f.discover("a");
  await f.discover("a", "L2");
  const unrelatedAttempt = f.start("b", "L2").attemptId;
  f.at(30 * second);
  assert.equal(f.lock("outsider").error, "captain-only");
  assert.equal(f.lock("a2").error, "captain-only");
  assert.equal(f.lock("b").error, "not-landmark-owner");
  assert.equal(f.lock("a", "L1", f.fix(), "").error, "invalid-request");
  assert.equal(f.lock("a", "L1", f.fix("L1", { timestamp: epoch + 14_999 })).error, "stale-fix");
  assert.equal(f.lock("a", "L1", f.fix("L1", { accuracy: 50.1 })).error, "inaccurate-fix");
  assert.equal(f.lock("a", "L1", f.fix("L2")).error, "outside-radius");
  assert.equal(f.owner().status, "protected");
  assert.deepEqual(f.view("a2").permanentLockToken, { status: "available" });
  assert.equal(f.lobby.transfer("a", false, "A", "a2"), undefined);
  assert.equal(f.lock("a").error, "captain-only");
  const sample = f.fix("L1", { timestamp: epoch + 15 * second });
  assert.deepEqual(f.lock("a2", "L1", sample, "first-lock"), { ok: true });
  assert.equal(f.lock("a2", "L1", sample, "first-lock").error, "lock-token-spent");
  assert.equal(f.lock("a2", "L2", f.fix("L2"), "other-lock").error, "lock-token-spent");
  assert.equal(f.view("a2").landmarks.filter(point => point.ownership.ownerTeamId === "A").length, 2);
  assert.equal(f.view("a2").landmarks[1].ownership.status, "protected");
  assert.equal(f.view("b").attempt.id, unrelatedAttempt);
  assert.equal(f.view("b").lastAttemptCancellation, null);
});

test("C09/C12 scheduled FIFO wins a tie with the former owner's lock request", async () => {
  const f = fixture();
  const [b, c] = await queued(f);
  f.keepPresent(5 * minute - 1, ["b", b], ["c", c]);
  f.at(5 * minute);
  assert.equal(f.lock("a").error, "not-landmark-owner");
  assert.deepEqual(f.view("a").permanentLockToken, { status: "available" });
  assert.equal(f.owner().ownerTeamId, "B");
  assert.deepEqual(f.lock("b"), { ok: true });
  assert.equal(f.view("b").lastClaimRightOutcome.reason, "acquired");
  assert.equal(f.view("c").lastClaimRightOutcome.reason, "landmark-locked");
  assert.deepEqual(f.owner(), { status: "locked", ownerTeamId: "B" });
});

test("C12 a lock just before cutoff commits, while the exact cutoff wins over lock and FIFO", async () => {
  for (const beforeCutoff of [true, false]) {
    const cutoff = 5 * minute;
    const f = fixture(cutoff);
    const [b, c] = await queued(f);
    f.keepPresent(cutoff - 1, ["b", b], ["c", c]);
    if (beforeCutoff) assert.deepEqual(f.lock("a"), { ok: true });
    f.at(cutoff);
    assert.equal(f.lock("a").error, "game-ended");
    assert.equal(f.view("a").landmarks[0].canRequestPermanentLock, false);
    assert.deepEqual(f.owner(), { status: beforeCutoff ? "locked" : "claimed", ownerTeamId: "A" });
    assert.equal(f.view("a").permanentLockToken.status, beforeCutoff ? "spent" : "available");
    for (const actor of ["b", "c"]) {
      assert.equal(f.view(actor).lastClaimRightOutcome.reason, beforeCutoff ? "landmark-locked" : "game-ended");
      assert.equal(f.view(actor).discoveries.length, 1);
    }
  }
});

test("C11 live rank uses ownership first and unique discoveries second, with a lock worth one landmark", async () => {
  const f = fixture(120 * minute, 4);
  await f.discover("a");
  await f.discover("b", "L2");
  await f.discover("b");
  const expected = [
    { teamId: "B", rank: 1, ownedLandmarks: 1, uniqueDiscoveries: 2 },
    { teamId: "A", rank: 2, ownedLandmarks: 1, uniqueDiscoveries: 1 },
    { teamId: "C", rank: 3, ownedLandmarks: 0, uniqueDiscoveries: 0 },
    { teamId: "D", rank: 3, ownedLandmarks: 0, uniqueDiscoveries: 0 },
  ];
  assert.deepEqual(f.view("a2").standings, expected);
  assert.equal(f.view("d").result, null);
  assert.equal(f.view("outsider"), undefined);
  assert.equal(f.lock("b", "L2").ok, true);
  assert.deepEqual(f.view("b2").standings, expected);
  assert.equal(f.abandon("b", f.right("b").id).ok, true);
  f.at(5 * minute - 1);
  await f.discover("c");
  assert.equal(f.wait("c", f.right("c").id).ok, true);
  f.at(5 * minute);
  assert.equal(f.owner().ownerTeamId, "C");
  assert.deepEqual(f.view("d").standings, [
    expected[0],
    { teamId: "C", rank: 2, ownedLandmarks: 1, uniqueDiscoveries: 1 },
    { teamId: "A", rank: 3, ownedLandmarks: 0, uniqueDiscoveries: 1 },
    { teamId: "D", rank: 4, ownedLandmarks: 0, uniqueDiscoveries: 0 },
  ]);
  assert.equal(f.view("a2").discoveries.length, 1);
});

test("C11 identical standings share victory, including an entirely unclaimed board", async () => {
  for (const discover of [true, false]) {
    const cutoff = 5 * minute;
    const f = fixture(cutoff, 4);
    if (discover) {
      await f.discover("a");
      await f.discover("b", "L2");
      assert.equal(f.lock("a").ok, true);
    }
    f.at(cutoff);
    const first = f.view("a");
    assert.equal(first.ended, true);
    assert.deepEqual(first.result.winnerTeamIds, discover ? ["A", "B"] : ["A", "B", "C", "D"]);
    assert.deepEqual(first.standings.map(team => team.rank), discover ? [1, 1, 3, 3] : [1, 1, 1, 1]);
    assert.deepEqual(f.view("c2").result, first.result);
    assert.equal(first.result.endedAt, epoch + cutoff);
    assert.equal(first.landmarks[1].ownership.status, discover ? "claimed" : "unclaimed");
    first.result.winnerTeamIds.pop();
    first.standings[0].ownedLandmarks = 99;
    assert.deepEqual(f.view("b2").result.winnerTeamIds, discover ? ["A", "B"] : ["A", "B", "C", "D"]);
    assert.equal(f.view("b2").standings[0].ownedLandmarks, discover ? 1 : 0);
  }
});

test("C11 more discoveries cannot outrank a team with more landmarks", async () => {
  const f = fixture();
  await f.discover("a");
  for (const actor of ["b", "c"]) {
    await f.discover(actor);
    assert.equal(f.abandon(actor, f.right(actor).id).ok, true);
  }
  await f.discover("b", "L2");
  const contested = f.view("a").standings;
  assert.equal(contested[0].teamId, "B");
  f.at(5 * minute - 1);
  await f.discover("c", "L2");
  assert.equal(f.wait("c", f.right("c").id, "wait-l2", f.fix("L2")).ok, true);
  f.at(5 * minute);
  assert.equal(f.owner().ownerTeamId, "A");
  const final = f.view("b").standings;
  assert.deepEqual(final.map(({ teamId, ownedLandmarks, uniqueDiscoveries }) => [teamId, ownedLandmarks, uniqueDiscoveries]),
    [["C", 1, 2], ["A", 1, 1], ["B", 0, 2]]);
});

test("C12 delayed cutoff reconciles earlier FIFO and presence events, then freezes active and pending outcomes", async () => {
  const cutoff = 5 * minute + 20 * second;
  const f = fixture(cutoff, 4);
  await f.discover("a");
  f.at(5 * minute - 8 * second);
  await f.discover("b");
  const queuedId = f.right("b").id;
  assert.equal(f.wait("b", queuedId, "confirmed-wait").ok, true);
  f.at(5 * minute - 2 * second);
  await f.discover("c");
  const pendingId = f.right("c").id;
  const { attemptId } = f.start("d", "L2");
  f.at(cutoff + minute);
  f.match.advance();
  const ended = f.view("b2");
  assert.deepEqual(ended.result.winnerTeamIds, ["B"]);
  assert.equal(ended.result.endedAt, epoch + cutoff);
  assert.deepEqual(ended.landmarks[0].ownership, { status: "claimed", ownerTeamId: "B" });
  assert.deepEqual(ended.lastClaimRightOutcome, {
    rightId: queuedId, landmarkId: "L1", reason: "acquired", at: epoch + 5 * minute,
  });
  assert.deepEqual(f.view("c2").lastClaimRightOutcome, {
    rightId: pendingId, landmarkId: "L1", reason: "game-ended", at: epoch + cutoff,
  });
  assert.deepEqual(f.view("d2").lastAttemptCancellation, {
    attemptId, landmarkId: "L2", reason: "game-ended", at: epoch + cutoff,
  });
  assert.equal(f.view("d").attempt, null);
  assert.equal(f.view("d").landmarks[1].cooldown, undefined);
  assert.equal(f.view("c").discoveries.length, 1);
  assert.deepEqual(f.wait("b", queuedId, "confirmed-wait"), { ok: true });
  assert.equal(f.wait("c", pendingId).error, "game-ended");
  assert.equal(f.ping("b", queuedId).error, "game-ended");
  assert.equal(f.lock("b").error, "game-ended");
  assert.equal(f.start("d", "L2").error, "game-ended");
  assert.equal(f.lobby.transfer("b", false, "B", "b2"), "game-ended");
  assert.equal(f.view("b").isCaptain, true);
  assert.deepEqual(f.view("a2").result, ended.result);
});

function shieldHand(f, actor, count = 1, includeOther = false) {
  const reservationId = "test-shield-hand";
  const { cards } = f.match.tactical.reserve(actor, { reservationId, count: 60 });
  const shields = cards.filter(card => card.cardType === "shield").slice(0, count);
  const other = includeOther ? [cards.find(card => card.cardType !== "shield")] : [];
  assert.equal(shields.length, count);
  const keep = [...shields, ...other].map(card => card.instanceId);
  assert.equal(f.match.tactical.resolve(actor, { reservationId, keep, replace: [] }).ok, true);
  return keep;
}

function shieldRequest(f, instanceId, expectedProtectedUntil = epoch + 300 * second, fields = {}) {
  return { actionId: "shield-" + instanceId, instanceId, landmarkId: "L1", expectedProtectedUntil, fix: f.fix(), ...fields };
}

test("C09/C17/C18/C23 Shield extends the stored deadline, preserves FIFO and renews only at acquisition", async () => {
  const f = fixture();
  const [first, extra] = shieldHand(f, "a", 2);
  const [next] = shieldHand(f, "b");
  const [b, c] = await queued(f);
  f.keepPresent(240 * second, ["b", b], ["c", c]);
  const expectedAt = epoch + 420 * second;
  const before = f.view("a");
  const beforeB = f.right("b");
  const beforeC = f.right("c");
  const request = shieldRequest(f, first);
  assert.equal(f.match.activateShield("a", request).ok, true);
  assert.deepEqual(f.owner(), { status: "protected", ownerTeamId: "A", protectedUntil: expectedAt });
  assert.deepEqual(f.right("b"), { ...beforeB, estimatedWaitMs: beforeB.estimatedWaitMs + 120 * second });
  assert.deepEqual(f.right("c"), { ...beforeC, estimatedWaitMs: beforeC.estimatedWaitMs + 120 * second });
  const after = f.view("a");
  assert.deepEqual(after.discoveries, before.discoveries);
  assert.deepEqual(after.rewardOffers, before.rewardOffers);
  assert.deepEqual(after.standings, before.standings);
  assert.deepEqual(after.permanentLockToken, before.permanentLockToken);
  assert.deepEqual(after.hand.map(card => card.instanceId), [extra]);
  const persisted = f.match.snapshotState();
  assert.deepEqual(persisted.tacticalDeck.cards.find(card => card.instanceId === first).location,
    { kind: "discard", teamId: "A", reason: "played" });
  assert.ok(!JSON.stringify(f.view("b")).includes(extra));
  assert.ok(!JSON.stringify(f.match.overview()).includes(persisted.tacticalDeck.seed));
  assert.deepEqual(f.facts.filter(fact => fact.kind === "protection-extended"), [
    { activity: "ownership", kind: "protection-extended", teamId: "A", landmarkId: "L1", at: epoch + 240 * second, protectedUntil: expectedAt },
  ]);

  f.restart();
  assert.deepEqual(f.match.snapshotState(), persisted);
  assert.equal(f.match.activateShield("a", request).error, "shield-already-used");
  assert.equal(f.lobby.transfer("a", false, "A", "a2"), undefined);
  assert.equal(f.match.activateShield("a", shieldRequest(f, extra, expectedAt)).error, "captain-only");
  assert.equal(f.match.activateShield("a2", shieldRequest(f, extra, expectedAt)).error, "shield-already-used");
  assert.deepEqual(f.match.snapshotState(), persisted);
  f.keepPresent(420 * second - 1, ["b", b], ["c", c]);
  assert.equal(f.owner().ownerTeamId, "A");
  f.at(420 * second);
  assert.equal(f.match.activateShield("a2", shieldRequest(f, extra, expectedAt)).error, "not-landmark-owner");
  assert.equal(f.owner().ownerTeamId, "B");
  assert.equal(f.right("c").position, 1);
  assert.equal(f.match.activateShield("b", shieldRequest(f, next, epoch + 720 * second)).ok, true);
  assert.equal(f.owner().protectedUntil, epoch + 840 * second);
  assert.equal(f.facts.filter(fact => fact.kind === "protection-extended").length, 2);
});

test("C03/C17/C18 Shield rejects invalid authority, payment, stale targets and untrusted GPS without mutation", async () => {
  const f = fixture();
  const [held, other] = shieldHand(f, "a", 1, true);
  const [rival] = shieldHand(f, "b");
  await f.discover("a");
  f.at(240 * second);
  const state = () => { f.match.advance(); return f.match.snapshotState(); };
  const before = state();
  for (const [actor, input, error] of [
    ["a2", shieldRequest(f, held), "captain-only"],
    ["b", shieldRequest(f, rival), "not-landmark-owner"],
    ["a", shieldRequest(f, rival), "shield-unavailable"],
    ["a", shieldRequest(f, other), "shield-unavailable"],
    ["a", shieldRequest(f, held, epoch + 299 * second), "protection-changed"],
    ["a", shieldRequest(f, held, undefined, { fix: undefined }), "invalid-fix"],
    ["a", shieldRequest(f, held, undefined, { fix: f.fix("L1", { timestamp: epoch }) }), "stale-fix"],
    ["a", shieldRequest(f, held, undefined, { fix: f.fix("L1", { accuracy: 51 }) }), "inaccurate-fix"],
    ["a", shieldRequest(f, held, undefined, { fix: f.fix("L2") }), "outside-radius"],
  ]) {
    assert.equal(f.match.activateShield(actor, input).error, error);
    assert.deepEqual(state(), before);
  }
  f.at(300 * second);
  assert.equal(f.match.activateShield("a", shieldRequest(f, held)).error, "protection-ended");
  assert.equal(f.lock("a").ok, true);
  assert.equal(f.match.activateShield("a", shieldRequest(f, held)).error, "landmark-locked");
  assert.deepEqual(f.view("a").hand.map(card => card.instanceId).sort(), [held, other].sort());
  assert.equal(f.facts.filter(fact => fact.kind === "protection-extended").length, 0);
});

test("C09/C24 Shield preserves an unverified head and cannot move ownership across cutoff", async () => {
  const f = fixture(6 * minute);
  const [held] = shieldHand(f, "a");
  const [b, c] = await queued(f);
  f.keepPresent(240 * second, ["b", b], ["c", c]);
  assert.equal(f.match.claimRightConnectionLost("b", b).ok, true);
  const lost = f.right("b");
  assert.equal(f.match.activateShield("a", shieldRequest(f, held)).ok, true);
  assert.deepEqual(f.right("b"), lost);
  assert.equal(f.right("c").estimatedWaitMs, null);
  f.keepPresent(360 * second - 1, ["c", c]);
  assert.equal(f.right("c").position, 1);
  assert.equal(f.owner().ownerTeamId, "A");
  f.at(360 * second);
  assert.equal(f.match.activateShield("a", shieldRequest(f, held, epoch + 420 * second)).error, "game-ended");
  assert.deepEqual(f.owner(), { status: "claimed", ownerTeamId: "A" });
  assert.equal(f.view("c").lastClaimRightOutcome.reason, "game-ended");
});

test("C09/C18 Shield leaves a rival attempt and a pending decision intact until normal play resolves them", async () => {
  const f = fixture();
  const [held] = shieldHand(f, "a");
  await f.discover("a");
  f.at(220 * second);
  assert.equal(f.start("b").ok, true);
  f.at(230 * second);
  await f.discover("c");
  f.at(240 * second);
  const attempt = f.view("b").attempt;
  const decision = f.right("c");
  const rewards = f.view("c").rewardOffers;
  assert.equal(f.match.activateShield("a", shieldRequest(f, held)).ok, true);
  assert.deepEqual(f.view("b").attempt, attempt);
  assert.deepEqual(f.right("c"), { ...decision, estimatedWaitMs: decision.estimatedWaitMs + 120 * second });
  assert.deepEqual(f.view("c").rewardOffers, rewards);
  assert.equal(f.wait("c", decision.id).ok, true);
  assert.equal(f.lock("a").ok, true);
  assert.equal(f.view("b").lastAttemptCancellation.reason, "landmark-locked");
  assert.equal(f.view("c").lastClaimRightOutcome.reason, "landmark-locked");
  assert.deepEqual(f.view("c").rewardOffers, rewards);
});
