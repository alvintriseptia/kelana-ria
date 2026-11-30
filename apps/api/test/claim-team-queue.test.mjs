import assert from "node:assert/strict";
import { test } from "node:test";
import { computeGeoSnapshotHash, createClaimTeamMatch } from "../dist/index.js";
import { createClaimTeamLobby } from "../dist/claim-engine/claim-team-lobby.js";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const second = 1_000;
const minute = 60 * second;
const epoch = 1_800_000_000_000;
const roster = ["a", "b", "c"].map(id => ({ teamId: id.toUpperCase(), captainId: id, memberIds: [id, id + "2"] }));

function fixture(durationMs = 120 * minute) {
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
  const lobby = createClaimTeamLobby(pack.session, roster, () => true);
  const match = createClaimTeamMatch({
    pack, snapshot, lobby, now: () => epoch + clock,
    storePhotos: () => assert.fail("This fixture does not submit photos"),
  });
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
  function keepPresent(through, ...participants) {
    assert.ok(through >= clock);
    while (clock < through) {
      at(Math.min(clock + 10 * second, through));
      for (const [actor, id] of participants) assert.equal(ping(actor, id).ok, true);
    }
  }
  return { match, lobby, at, fix, view, right, owner, start, discover, wait, abandon, ping, keepPresent };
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
