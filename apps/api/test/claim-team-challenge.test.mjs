import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, test } from "node:test";
import * as api from "../dist/index.js";
import { createClaimTeamLobby } from "../dist/claim-engine/claim-team-lobby.js";
import { sanitizeSeekPhoto } from "../dist/seek-photo.js";
import sharp from "sharp";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const minute = 60_000;
const epoch = 1_800_000_000_000;
const roster = [
  { teamId: "A", memberIds: ["a", "a2"], captainId: "a" },
  { teamId: "B", memberIds: ["b", "b2"], captainId: "b" },
];
const answer = { inputValue: "  JEMBATAN " };
const choice = { choiceId: "blue" };
const textStep = {
  primitive: "observation_input", prompt: "Private first instruction",
  inputMode: "text", acceptedAnswers: ["Jembatan"],
};
const choiceStep = {
  primitive: "observation_mcq", prompt: "Private second instruction",
  choices: [{ id: "blue", label: "Biru" }, { id: "red", label: "Merah" }], correctChoiceId: "blue",
};
const photoStep = { primitive: "photo_proof", prompt: "Private photo instruction" };
const databases = [];
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});
const png = (await sharp({ create: { width: 2, height: 2, channels: 3, background: "blue" } })
  .png().toBuffer()).toString("base64");

function fixture({ steps = [textStep, choiceStep], second = [textStep], preparePhoto, initialOwnership, beforePhotoCommit, afterPhotoCommit } = {}) {
  const { pack, snapshot } = claimTeamDraft();
  let now = epoch;
  const first = pack.geography.landmarks[0];
  const challenge = {
    timeLimitMs: 3 * minute, effortMinutes: 4, narrativeHook: "Look closely at the colors.",
    imageUrl: "/assets/fixture.webp", learningExplanation: "This bridge was painted in 1950.",
    steps,
  };
  Object.assign(first, { id: "L1", interactionRadiusMeters: 25, challenge });
  pack.geography.landmarks.push({
    ...first, id: "L2", latitude: -6.249,
    challenge: { ...challenge, steps: second },
  });
  snapshot.hash = api.computeGeoSnapshotHash(snapshot);
  pack.geography.geoSnapshotHash = snapshot.hash;
  const lobby = createClaimTeamLobby(pack.session, roster, () => true);
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  db.exec("CREATE TABLE evidence (attempt TEXT PRIMARY KEY, photo BLOB NOT NULL)");
  const save = db.prepare("INSERT INTO evidence VALUES (?, ?)");
  const discard = db.prepare("DELETE FROM evidence WHERE attempt = ?");
  const count = db.prepare("SELECT count(*) AS total FROM evidence");
  const match = api.createClaimTeamMatch({
    pack, snapshot, lobby, now: () => now, initialOwnership, preparePhoto,
    storePhotos: (attempt, photos, canCommit) => {
      db.exec("BEGIN");
      try {
        save.run(attempt, Buffer.concat(photos));
        beforePhotoCommit?.();
        const accepted = canCommit();
        db.exec(accepted ? "COMMIT" : "ROLLBACK");
        if (accepted) afterPhotoCommit?.();
        return accepted ? { discard: () => discard.run(attempt) } : undefined;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  });
  const fix = (id = "L1", overrides = {}) => {
    const { latitude, longitude } = pack.geography.landmarks.find(landmark => landmark.id === id);
    return { latitude, longitude, accuracy: 50, timestamp: now, ...overrides };
  };
  let nextId = 0;
  const start = (actor = "a", id = "L1", sample = fix(id), actionId = `start-${++nextId}`) =>
    match.start(actor, { landmarkId: id, fix: sample, actionId });
  const submit = (actor, attemptId, responses, options = {}) => match.submit(actor, {
    attemptId, responses, fix: fix(), actionId: `submit-${++nextId}`, ...options,
  });
  return {
    pack, snapshot, match, lobby, fix, start, submit, db, stored: () => count.get().total,
    at: (offset) => { now = epoch + offset; },
  };
}

test("C03/UX02 previews and active instructions are team-scoped, with captain-only GPS mutations", async () => {
  const { match, fix, start, submit, at } = fixture();
  at(minute);
  const preview = match.view("a2", fix());
  assert.equal(match.view("outsider"), undefined);
  assert.equal(preview.landmarks[0].narrativeHook, "Look closely at the colors.");
  assert.equal(preview.landmarks[0].distanceMeters, 0);
  assert.equal(preview.landmarks[0].effortMinutes, 4);
  assert.equal(preview.landmarks[0].challengeStepCount, 2);
  assert.equal(preview.landmarks[0].imageUrl, "/assets/fixture.webp");
  assert.doesNotMatch(JSON.stringify(preview), /Private|Jembatan|1950/);
  assert.equal(start("a2").error, "captain-only");
  assert.equal(start("a", "L1", fix("L1", { timestamp: epoch + minute - 15_001 })).error, "stale-fix");
  assert.equal(start("a", "L1", fix("L1", { accuracy: 50.1 })).error, "inaccurate-fix");
  assert.equal(start("a", "L1", fix("L1", { latitude: -6.2473 })).error, "outside-radius");
  const location = fix("L1", { timestamp: epoch + minute - 15_000 });
  const { attemptId } = start("a", "L1", location, "retried-start");
  assert.ok(attemptId);
  assert.equal(start("a", "L1", location, "retried-start").attemptId, attemptId);
  assert.equal(start("a", "L2").error, "active-attempt");
  assert.equal(match.view("a2").attempt.deadline, epoch + 4 * minute);
  assert.match(JSON.stringify(match.view("a2")), /Private second instruction/);
  assert.doesNotMatch(JSON.stringify(match.view("a2")), /Jembatan|1950|correctChoiceId/);
  assert.doesNotMatch(JSON.stringify(match.view("b")), /Private/);
  assert.equal((await submit("a2", attemptId, [answer, choice])).error, "captain-only");
  assert.equal((await submit("a", attemptId, [answer, choice], { fix: fix("L1", { accuracy: 51 }) })).error, "inaccurate-fix");
  assert.equal((await submit("a", attemptId, [answer, choice], { fix: location })).ok, true);
  const discovery = match.view("a2").discoveries[0];
  assert.equal(discovery.learningExplanation, "This bridge was painted in 1950.");
  assert.deepEqual(discovery.answers, [{ acceptedAnswers: ["Jembatan"] }, { choiceId: "blue", label: "Biru" }]);
  assert.doesNotMatch(JSON.stringify(match.view("b")), /Jembatan|1950|Private/);
});

test("C04/C06/C07 two teams complete independently with one entitlement each and no early takeover", async () => {
  const { match, start, submit, at } = fixture();
  const a = start().attemptId;
  const b = start("b").attemptId;
  const first = await submit("a", a, [answer, choice], { actionId: "final-a" });
  assert.equal(first.ownership, "acquired");
  assert.equal(match.view("b2").attempt.id, b);
  assert.deepEqual(match.view("b").landmarks[0].ownership, {
    status: "protected", ownerTeamId: "A", protectedUntil: epoch + 5 * minute,
  });
  const [second, replay] = await Promise.all([
    submit("b", b, [answer, choice], { actionId: "final-b" }),
    submit("b", b, [answer, choice], { actionId: "final-b" }),
  ]);
  assert.equal(second.ownership, "conditional-right");
  assert.deepEqual(replay, second);
  assert.equal((await submit("b", b, [answer, choice])).error, "already-discovered");
  assert.equal(match.view("a").discoveries.length, 1);
  assert.equal(match.view("b").discoveries.length, 1);
  assert.deepEqual(match.view("b").discoveries[0].rewardEntitlement, { effortMinutes: 4 });
  assert.equal(match.view("b").landmarks[0].ownership.ownerTeamId, "A");
  at(5 * minute);
  assert.equal(match.view("b").landmarks[0].ownership.status, "claimed");
  assert.equal(start("a").error, "already-discovered");
  assert.equal(start("b").error, "already-discovered");
});

test("C05 applies team-specific cooldowns to wrong final answers, timeout, abandon and departure", async () => {
  const { match, start, submit, at, fix } = fixture();
  at(minute);
  const a = start().attemptId;
  assert.equal((await submit("a", a, [answer])).error, "invalid-submission");
  assert.equal(match.view("a").attempt.id, a);
  assert.equal((await submit("a", a, [answer, { choiceId: "red" }])).error, "wrong-answer");
  assert.doesNotMatch(JSON.stringify(match.view("a")), /Jembatan|1950/);
  assert.deepEqual(match.view("a2").landmarks[0].cooldown, { reason: "wrong-answer", until: epoch + 21 * minute });
  assert.equal(start("b").ok, true);
  const other = start("a", "L2");
  assert.equal(other.ok, true);
  assert.equal(match.abandon("a2", other.attemptId).error, "captain-only");
  assert.equal(match.abandon("a", other.attemptId).ok, true);
  assert.deepEqual(match.view("a").landmarks[1].cooldown, { reason: "abandoned", until: epoch + 21 * minute });

  at(21 * minute - 1);
  assert.equal(start().error, "cooldown");
  assert.deepEqual(match.view("b").landmarks[0].cooldown, { reason: "timeout", until: epoch + 24 * minute });
  at(21 * minute);
  const retry = start();
  assert.equal(retry.ok, true);
  assert.notEqual(retry.attemptId, a);
  assert.equal(match.view("a").attempt.deadline, epoch + 24 * minute);
  const far = fix("L2");
  assert.equal(match.presence("a2", retry.attemptId, far).error, "captain-only");
  assert.equal(match.presence("a", retry.attemptId, { ...far, accuracy: 51 }).error, "inaccurate-fix");
  assert.equal(match.view("a").attempt.id, retry.attemptId);
  assert.equal(match.presence("a", retry.attemptId, far).error, "outside-radius");
  assert.deepEqual(match.view("a2").landmarks[0].cooldown, { reason: "departed", until: epoch + 41 * minute });
});

test("C07/C12 transfers at exact protection expiry, and blocks existing locks and game cutoff", async () => {
  const { match, start, submit, at, pack, fix } = fixture({
    initialOwnership: [{ landmarkId: "L2", ownerTeamId: "A", protectedUntil: epoch + 5 * minute, locked: true }],
  });
  assert.equal(start("b", "L2").error, "landmark-locked");
  assert.equal((await submit("a", start().attemptId, [answer, choice])).ok, true);
  at(4 * minute);
  const rival = start("b").attemptId;
  at(5 * minute);
  assert.equal((await submit("b", rival, [answer, choice])).ownership, "acquired");
  assert.equal(match.view("a").landmarks[0].ownership.protectedUntil, epoch + 10 * minute);

  const last = fixture();
  last.at(pack.session.durationMs - 1);
  assert.equal((await last.submit("a", last.start().attemptId, [answer, choice])).ok, true);
  const beforeCutoff = last.start("b", "L2").attemptId;
  last.at(pack.session.durationMs);
  assert.equal((await last.submit("b", beforeCutoff, [answer], { fix: last.fix("L2") })).error, "game-ended");
  assert.equal(last.match.view("b").attempt, null);
  assert.equal(last.match.view("b").discoveries.length, 0);
  assert.equal(last.match.view("b").landmarks[1].cooldown, undefined);
  assert.equal(start("b", "L2", fix("L2")).error, "landmark-locked");
});

test("C05/C12 verified photo storage failure preserves the timer and a final replay commits once", async () => {
  const numberStep = {
    primitive: "observation_input", prompt: "Count the arches.",
    inputMode: "number", numericRange: { min: 3, max: 4 },
  };
  const { match, start, submit, at, db, stored } = fixture({ steps: [textStep, numberStep, photoStep] });
  const { attemptId } = start();
  const objectiveResponses = [answer, { inputValue: "4" }];
  const responses = [...objectiveResponses, { photoBase64: png }];
  assert.equal((await submit("a", attemptId, [...objectiveResponses, { photoId: "untrusted" }])).error, "invalid-submission");
  assert.equal((await submit("a", attemptId, [...objectiveResponses, { photoBase64: "bad!" }])).error, "invalid-photo");
  assert.equal(stored(), 0);
  at(minute);
  db.exec("CREATE TRIGGER unavailable BEFORE INSERT ON evidence BEGIN SELECT RAISE(ABORT, 'disk unavailable'); END");
  assert.equal((await submit("a", attemptId, responses)).error, "photo-storage-unavailable");
  assert.equal(match.view("a2").attempt.deadline, epoch + 3 * minute);
  assert.equal(match.view("a2").discoveries.length, 0);
  assert.equal(stored(), 0);
  db.exec("DROP TRIGGER unavailable");
  const [one, two] = await Promise.all([
    submit("a", attemptId, responses, { actionId: "same-final" }),
    submit("a", attemptId, responses, { actionId: "same-final" }),
  ]);
  assert.equal(one.ok, true);
  assert.deepEqual(one, two);
  assert.equal(stored(), 1);
  assert.equal(match.view("a2").discoveries.length, 1);
  assert.doesNotMatch(JSON.stringify(match.view("a2")), /photoBase64/);
});

test("C03/C12 delayed uploads recheck current authority, attempt binding, GPS and cutoff", async () => {
  for (const [error, interrupt] of [
    ["captain-only", ({ lobby }) => lobby.transfer("a", false, "A", "a2")],
    ["captain-changed", ({ lobby }) => {
      lobby.transfer("a", false, "A", "a2");
      lobby.transfer("a2", false, "A", "a");
    }],
    ["stale-fix", ({ at }) => at(15_001)],
    ["game-ended", ({ at, pack }) => at(pack.session.durationMs)],
    ["attempt-closed", ({ match, attemptId }) => match.abandon("a", attemptId)],
  ]) {
    let resume;
    const staged = new Promise(resolve => { resume = resolve; });
    const f = fixture({ steps: [photoStep], preparePhoto: () => staged });
    const { attemptId } = f.start();
    const submitting = f.submit("a", attemptId, [{ photoBase64: png }]);
    interrupt({ ...f, attemptId });
    resume(Buffer.from("prepared"));
    assert.equal((await submitting).error, error);
    assert.equal(f.stored(), 0);
    assert.equal(f.match.view("a").discoveries.length, 0);
    if (error === "captain-only") assert.equal(f.match.view("a2").attempt.id, attemptId);
  }
});

test("C12 rolls back staged evidence if storage reaches the exact cutoff", async () => {
  const f = fixture({
    steps: [photoStep],
    beforePhotoCommit: () => f.at(f.pack.session.durationMs),
  });
  f.at(f.pack.session.durationMs - 1);
  const { attemptId } = f.start();
  const result = await f.submit("a", attemptId, [{ photoBase64: png }]);
  assert.equal(result.error, "game-ended");
  assert.equal(f.stored(), 0);
  assert.equal(f.match.view("a").discoveries.length, 0);
  assert.equal(f.match.view("a").landmarks[0].ownership.status, "unclaimed");
});

test("C03 captain transfer preserves the team attempt and requires the new captain's fresh fix", async () => {
  const { match, lobby, start, submit, at, fix } = fixture();
  const { attemptId } = start();
  at(minute);
  assert.equal(lobby.transfer("a", false, "A", "a2"), undefined);
  assert.equal(match.view("a").attempt.id, attemptId);
  assert.equal(match.view("a2").attempt.deadline, epoch + 3 * minute);
  assert.equal((await submit("a", attemptId, [answer, choice])).error, "captain-only");
  assert.equal((await submit("a2", attemptId, [answer, choice], { fix: fix("L1", { timestamp: epoch }) })).error, "stale-fix");
  assert.equal((await submit("a2", attemptId, [answer, choice])).ok, true);
  assert.equal(match.view("a").discoveries.length, 1);
});

test("C07 a queued but unverified head prevents bypass at protection expiry", async () => {
  const { match, start, submit, at, fix } = fixture({
    initialOwnership: [{ landmarkId: "L1", ownerTeamId: "A", protectedUntil: epoch + 5 * minute }],
  });
  at(4.5 * minute);
  assert.equal((await submit("b", start("b").attemptId, [answer, choice])).ownership, "conditional-right");
  const rightId = match.view("b").claimRight.id;
  assert.equal(match.decideClaimRight("b", { type: "wait", rightId, actionId: "keep-right", fix: fix() }).ok, true);
  assert.equal(start("b", "L2").error, "pending-claim-right");
  at(5 * minute);
  assert.equal((await submit("a", start().attemptId, [answer, choice])).ownership, "conditional-right");
  assert.deepEqual(match.view("a").landmarks[0].ownership, { status: "claimed", ownerTeamId: "A" });
});

test("C12 counts only evidence storage confirmed before cutoff", async () => {
  const f = fixture({
    steps: [photoStep],
    afterPhotoCommit: () => f.at(f.pack.session.durationMs),
  });
  f.at(f.pack.session.durationMs - 1);
  const { attemptId } = f.start();
  const result = await f.submit("a", attemptId, [{ photoBase64: png }]);
  assert.equal(result.error, "game-ended");
  assert.equal(f.stored(), 0);
  assert.equal(f.match.view("a").discoveries.length, 0);
});

test("C03 ignores delayed departure samples from before the attempt or a newer fix", () => {
  const { match, start, fix, at } = fixture();
  at(minute);
  const { attemptId } = start("a", "L1", fix("L1", { timestamp: epoch + minute - 10_000 }));
  assert.equal(match.presence("a", attemptId, fix("L2", { timestamp: epoch + minute - 1_000 })).error, "stale-fix");
  at(minute + 2_000);
  assert.equal(match.presence("a", attemptId, fix()).ok, true);
  assert.equal(match.presence("a", attemptId, fix("L2", { timestamp: epoch + minute + 1_000 })).error, "stale-fix");
  assert.equal(match.presence("a", "older-attempt", fix("L2")).error, "attempt-closed");
  assert.equal(match.view("a").attempt.id, attemptId);
});

test("C05 trusted photo-processing failure preserves the attempt without treating it as an invalid image", async () => {
  const f = fixture({
    steps: [photoStep],
    preparePhoto: async () => { throw new Error("Decoder unavailable"); },
  });
  const { attemptId } = f.start();
  const result = await f.submit("a", attemptId, [{ photoBase64: png }]);
  assert.equal(result.error, "photo-processing-failed");
  assert.equal(f.match.view("a2").attempt.id, attemptId);
  assert.equal(f.match.view("a2").attempt.deadline, epoch + 3 * minute);
  assert.equal(f.stored(), 0);
});

test("C06/C10/C12 a lock cancels in-flight photos at preparation, storage, and confirmation", async () => {
  for (const stage of ["prepare", "staged-write", "stored-before-confirmation"]) {
    let resume;
    const pending = new Promise(resolve => { resume = resolve; });
    const lock = () => {
      assert.deepEqual(f.match.permanentLock("a", { landmarkId: "L1", actionId: "lock-a", fix: f.fix() }), { ok: true });
    };
    const f = fixture({
      steps: [photoStep],
      initialOwnership: [{ landmarkId: "L1", ownerTeamId: "A", protectedUntil: epoch + 5 * minute }],
      preparePhoto: () => stage === "prepare" ? pending : Promise.resolve(Buffer.from("prepared")),
      beforePhotoCommit: stage === "staged-write" ? lock : undefined,
      afterPhotoCommit: stage === "stored-before-confirmation" ? lock : undefined,
    });
    const { attemptId } = f.start("b");
    const submit = () => f.submit("b", attemptId, [{ photoBase64: png }], { actionId: "same-final" });
    const submission = submit();
    if (stage === "prepare") lock();
    resume(Buffer.from("prepared"));
    const rejected = { ok: false, error: "landmark-locked" };
    assert.deepEqual(await submission, rejected, stage);
    assert.deepEqual(await submit(), rejected, stage);
    assert.equal(f.stored(), 0, stage);
    assert.equal(f.match.view("b2").lastAttemptCancellation.attemptId, attemptId);
    assert.deepEqual(f.match.view("b2").discoveries, []);
    assert.equal(f.match.view("b2").claimRight, null);
    assert.equal(f.match.view("b2").landmarks[0].cooldown, undefined);
  }
});

test("C06/C10/C12 same-time confirmed photo success before lock retains evidence, discovery, and entitlement", async () => {
  const f = fixture({
    steps: [photoStep],
    initialOwnership: [{ landmarkId: "L1", ownerTeamId: "A", protectedUntil: epoch + 5 * minute }],
  });
  const { attemptId } = f.start("b");
  const submit = () => f.submit("b", attemptId, [{ photoBase64: png }], { actionId: "same-final" });
  const accepted = await submit();
  assert.deepEqual(accepted, { ok: true, ownership: "conditional-right" });
  const earned = f.match.view("b2").discoveries;
  assert.deepEqual(earned[0].rewardEntitlement, { effortMinutes: 4 });
  assert.equal(earned[0].discoveredAt, epoch);
  assert.equal(f.match.permanentLock("a", { landmarkId: "L1", actionId: "lock-a", fix: f.fix() }).ok, true);
  assert.deepEqual(await submit(), accepted);
  assert.equal(f.stored(), 1);
  assert.deepEqual(f.match.view("b2").discoveries, earned);
  assert.equal(f.match.view("b2").lastAttemptCancellation, null);
  assert.deepEqual(f.match.view("b2").lastClaimRightOutcome, {
    landmarkId: "L1", rightId: attemptId, reason: "landmark-locked", at: epoch,
  });
  assert.equal(f.match.view("b2").claimRight, null);
});

test("C10/C12 an unprotected owner loses authority if rival success commits first at the same time", async () => {
  const f = fixture({
    initialOwnership: [{ landmarkId: "L1", ownerTeamId: "A", protectedUntil: epoch }],
  });
  const { attemptId } = f.start("b");
  assert.equal((await f.submit("b", attemptId, [answer, choice])).ownership, "acquired");
  assert.equal(f.match.permanentLock("a", { landmarkId: "L1", actionId: "lock-a", fix: f.fix() }).error, "not-landmark-owner");
  assert.deepEqual(f.match.view("a").permanentLockToken, { status: "available" });
  assert.equal(f.match.view("b").landmarks[0].ownership.ownerTeamId, "B");
});

test("C10/C12 attempt timeout wins a same-time lock and a later retry stays unavailable", async () => {
  const f = fixture({
    initialOwnership: [{ landmarkId: "L1", ownerTeamId: "A", protectedUntil: epoch + 5 * minute }],
  });
  const { attemptId } = f.start("b");
  f.at(3 * minute);
  assert.equal(f.match.permanentLock("a", { landmarkId: "L1", actionId: "lock-a", fix: f.fix() }).ok, true);
  assert.equal(f.match.view("b").lastAttemptCancellation, null);
  assert.equal(f.match.view("b").landmarks[0].cooldown, undefined);
  assert.equal((await f.submit("b", attemptId, [answer, choice])).error, "timeout");
  f.at(23 * minute);
  assert.equal(f.start("b").error, "landmark-locked");
});

test("C12 frozen result survives confirmed photo replay and a clock rollback", async () => {
  const f = fixture({ steps: [photoStep] });
  const cutoff = f.pack.session.durationMs;
  f.at(cutoff - 1);
  const accepted = f.start("a").attemptId;
  const responses = [{ photoBase64: png }];
  const receipt = await f.submit("a", accepted, responses, { actionId: "confirmed-final" });
  assert.deepEqual(receipt, { ok: true, ownership: "acquired" });
  const unfinished = f.start("b").attemptId;
  f.at(cutoff);
  assert.equal((await f.submit("b", unfinished, responses)).error, "game-ended");
  assert.equal(f.match.view("b2").lastAttemptCancellation.reason, "game-ended");
  const result = f.match.view("a2").result;
  assert.equal(result.endedAt, epoch + cutoff);
  assert.deepEqual(result.winnerTeamIds, ["A"]);
  f.at(cutoff - 1);
  assert.deepEqual(await f.submit("a", accepted, responses, { actionId: "confirmed-final" }), receipt);
  assert.equal(f.start("b", "L2").error, "game-ended");
  assert.deepEqual(f.match.view("b2").result, result);
  assert.equal(f.stored(), 1);
});

test("C12 a natural attempt timeout at the deadline is a game-ended cancellation", () => {
  const f = fixture();
  const cutoff = f.pack.session.durationMs;
  f.at(cutoff - 3 * minute);
  const { attemptId } = f.start();
  f.at(cutoff);
  assert.equal(f.match.abandon("a", attemptId).error, "game-ended");
  assert.deepEqual(f.match.view("a2").lastAttemptCancellation, {
    attemptId, landmarkId: "L1", at: epoch + cutoff, reason: "game-ended",
  });
  assert.equal(f.match.view("a2").landmarks[0].cooldown, undefined);
});

test("C03 a newer on-site presence report does not invalidate in-flight photo submission", async () => {
  let resume;
  const pending = new Promise(resolve => { resume = resolve; });
  const f = fixture({
    steps: [photoStep],
    preparePhoto: async encoded => {
      await pending;
      return sanitizeSeekPhoto(encoded);
    },
  });
  const { attemptId } = f.start();
  const submitting = f.submit("a", attemptId, [{ photoBase64: png }]);
  f.at(1_000);
  assert.equal(f.match.presence("a", attemptId, f.fix()).ok, true);
  resume();
  assert.equal((await submitting).ok, true);
  assert.equal(f.stored(), 1);
});
