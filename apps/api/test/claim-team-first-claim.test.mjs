import assert from "node:assert/strict";
import { test } from "node:test";
import { computeGeoSnapshotHash } from "../dist/index.js";
import { createClaimTeamLobby } from "../dist/claim-engine/claim-team-lobby.js";
import { createClaimTeamMatch } from "../dist/claim-engine/claim-team-match.js";
import { validateClaimTeamRulebook } from "../dist/claim-engine/claim-team-validator.js";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const epoch = 1_800_000_000_000;
const roster = ["b", "a", "c"].map(actor => ({ teamId: actor, captainId: actor, memberIds: [actor, actor + "2"] }));

function firstClaimFixture({ virtual = false, photo = false } = {}) {
  const { pack, snapshot } = claimTeamDraft();
  pack.session.ownershipPolicy = "first-claim";
  const first = pack.geography.landmarks[0];
  Object.assign(first, { id: "first", interactionRadiusMeters: 25, challenge: {
    timeLimitMs: 180_000, effortMinutes: 4,
    steps: photo ? [{ primitive: "photo_proof", prompt: "Take a synthetic fixture photo." }]
      : [{ primitive: "observation_input", prompt: "Type the fixture answer.", inputMode: "text", acceptedAnswers: ["bridge"] }],
  } });
  pack.geography.landmarks.push({ ...first, id: "second", latitude: first.latitude - 0.001 });
  snapshot.hash = computeGeoSnapshotHash(snapshot);
  pack.geography.geoSnapshotHash = snapshot.hash;
  let now = epoch;
  let order = 0;
  let lobby = createClaimTeamLobby(pack.session, roster, () => true);
  const photos = new Map();
  const history = [];
  const pending = new Map();
  const make = restored => createClaimTeamMatch({
    pack, snapshot, lobby, restored, now: () => now, record: event => history.push(event),
    preparePhoto: async label => {
      const ready = Promise.withResolvers();
      pending.set(label, ready);
      await ready.promise;
      return Buffer.from(label);
    },
    storePhotos(attemptId, bytes, canCommit) {
      if (!canCommit()) return;
      photos.set(attemptId, bytes);
      return { discard: () => photos.delete(attemptId) };
    },
    ...(virtual && { virtual: {
      availableAt: () => true, reachableLandmarks: () => new Set(["first", "second"]),
      nextArrivalAt: () => Infinity, advance() {}, finish() {},
      sample: () => ({ success: true, durationMs: ++order === 1 ? 2_000 : 1_000, order }),
    } }),
  });
  let match = make();
  const fix = (id = "first") => {
    const { latitude, longitude } = pack.geography.landmarks.find(point => point.id === id);
    return { latitude, longitude, accuracy: 10, timestamp: now };
  };
  return {
    pack, snapshot, history, pending, photos, fix,
    get match() { return match; },
    at(at) { assert.ok(at >= now); now = at; },
    start(actor, landmarkId = "first", actionId = `start-${actor}-${landmarkId}`) {
      return match.start(actor, { landmarkId, actionId, fix: fix(landmarkId) });
    },
    submit(actor, attemptId, id = "first") {
      return match.submit(actor, { attemptId, actionId: `submit-${actor}-${id}`, fix: fix(id), responses: [{ photoBase64: actor + id }] });
    },
    restore() {
      const savedLobby = JSON.parse(JSON.stringify(lobby.snapshot()));
      const savedMatch = JSON.parse(JSON.stringify(match.snapshotState()));
      lobby = createClaimTeamLobby(pack.session, savedLobby, () => true, savedLobby);
      match = make(savedMatch);
    },
  };
}

test("J01 races photo commits, rejects losing retries and restores the one permanent award", async () => {
  const f = firstClaimFixture({ photo: true });
  const { attemptId: a } = f.start("a");
  const { attemptId: b } = f.start("b");
  const { attemptId: c } = f.start("c", "second");
  assert.equal(f.start("a2").error, "captain-only");
  const slow = f.submit("a", a);
  const fast = f.submit("b", b);
  f.pending.get("bfirst").resolve();
  assert.deepEqual(await fast, { ok: true, ownership: "acquired" });
  f.pending.get("afirst").resolve();
  assert.equal((await slow).error, "landmark-claimed");
  assert.deepEqual([...f.photos.keys()], [b]);
  assert.equal(f.match.view("c").attempt.id, c);
  assert.equal(f.match.view("a").lastAttemptCancellation.reason, "landmark-claimed");
  assert.equal(f.match.view("a").landmarks[0].cooldown, undefined);
  assert.deepEqual(f.match.view("a").discoveries, []);
  assert.deepEqual(f.match.view("a").rewardOffers, []);
  assert.equal(f.match.view("a").claimRight, null);
  assert.equal(f.match.view("b").permanentLockToken.status, "unavailable");
  assert.equal(f.match.view("b").landmarks[0].canRequestShield, false);
  assert.equal(f.match.permanentLock("b", { landmarkId: "first", actionId: "lock" }).error, "lock-unavailable");
  assert.equal(f.match.activateShield("b", { landmarkId: "first", actionId: "shield", instanceId: "shield" }).error, "shield-unavailable");
  assert.deepEqual(f.match.view("b").landmarks[0].ownership, { status: "claimed", ownerTeamId: "b" });
  f.restore();
  assert.equal(f.start("a").error, "landmark-claimed");
  assert.equal((await f.submit("a", a)).error, "landmark-claimed");
  assert.deepEqual(await f.submit("b", b), { ok: true, ownership: "acquired" });
  assert.equal(f.match.view("b").rewardOffers.length, 1);
  assert.equal(f.history.filter(event => event.activity === "ownership").length, 1);
});

test("J01 ends at the exact cutoff before a staged photo can commit", async () => {
  const f = firstClaimFixture({ photo: true });
  const deadline = f.match.overview().deadline;
  f.at(deadline - 1);
  const { attemptId } = f.start("a");
  const pending = f.submit("a", attemptId);
  f.at(deadline);
  f.pending.get("afirst").resolve();
  assert.equal((await pending).error, "game-ended");
  assert.equal(f.photos.size, 0);
  assert.deepEqual(f.match.overview().result.winnerTeamIds, ["b", "a", "c"]);
  assert.equal(f.match.view("a").landmarks[0].ownership.status, "unclaimed");
});

test("J01/J02 orders equal-time virtual successes before cutoff and keeps playing after depletion", () => {
  const f = firstClaimFixture({ virtual: true });
  assert.ok(f.start("a").ok);
  f.at(epoch + 1_000);
  assert.ok(f.start("b").ok);
  f.at(epoch + 2_000);
  assert.deepEqual(f.match.overview().landmarks[0].ownership, { status: "claimed", ownerTeamId: "a" });
  assert.equal(f.match.view("b").lastAttemptCancellation.reason, "landmark-claimed");
  assert.equal(f.match.view("b").rewardOffers.length, 0);
  const deadline = f.match.overview().deadline;
  assert.ok(f.start("b", "second").ok);
  f.at(epoch + 3_000);
  const board = f.match.overview();
  assert.deepEqual(board.landmarks.map(point => point.ownership.status), ["claimed", "claimed"]);
  assert.equal(board.ended, false);
  f.at(deadline);
  assert.deepEqual(f.match.overview().result.winnerTeamIds, ["b", "a"]);

  const cutoff = firstClaimFixture({ virtual: true });
  const endsAt = cutoff.match.overview().deadline;
  cutoff.at(endsAt - 2_000);
  assert.ok(cutoff.start("a").ok);
  cutoff.at(endsAt - 1_000);
  assert.ok(cutoff.start("b").ok);
  cutoff.at(endsAt);
  assert.equal(cutoff.match.overview().landmarks[0].ownership.status, "unclaimed");
  assert.equal(cutoff.match.view("a").lastAttemptCancellation.reason, "game-ended");
  assert.equal(cutoff.match.view("b").lastAttemptCancellation.reason, "game-ended");
});

test("J01 rejects unknown ownership policy values", () => {
  const { pack, snapshot } = claimTeamDraft();
  pack.session.ownershipPolicy = "first-win";
  const validation = validateClaimTeamRulebook(pack, snapshot);
  assert.equal(validation.ok, false);
  assert.ok(validation.errors.some(error => error.code === "invalid-ownership-policy"));
});

test("J03 validates the authored deck preset and preserves the implicit standard deck", () => {
  const { pack, snapshot } = firstClaimFixture();
  assert.ok(validateClaimTeamRulebook(pack, snapshot).ok);
  for (const preset of ["standard", "no-fog-or-shields"]) {
    pack.session.tacticalDeckPreset = preset;
    assert.ok(validateClaimTeamRulebook(pack, snapshot).ok);
  }
  for (const preset of [null, "unknown"]) {
    pack.session.tacticalDeckPreset = preset;
    const validation = validateClaimTeamRulebook(pack, snapshot);
    assert.equal(validation.ok, false);
    assert.ok(validation.errors.some(error => error.code === "invalid-tactical-deck-preset"));
  }
});

test("J05 uses ordered private dispersed team ranges, first-claim rules, and eight hours", () => {
  const { pack, snapshot } = firstClaimFixture();
  const session = { ...pack.session, startPolicy: "dispersed", durationMs: 480 * 60_000 };
  for (const settings of [{}, { minTeams: 3 }, { maxTeams: 2, maxTeamSize: 2 }]) {
    pack.session = { ...session, ...settings };
    assert.ok(validateClaimTeamRulebook(pack, snapshot).ok);
  }
  for (const settings of [{ startPolicy: "scheduled" }, { durationMs: 60_000 }, { maxTeams: 5 },
    { maxTeamSize: 4 }, { ownershipPolicy: "contestable" }]) {
    pack.session = { ...session, ...settings };
    assert.ok(validateClaimTeamRulebook(pack, snapshot).errors.some(error => error.code === "invalid-dispersed-session"));
  }
});
