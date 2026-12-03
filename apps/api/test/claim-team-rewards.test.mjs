import assert from "node:assert/strict";
import { test } from "node:test";
import { computeGeoSnapshotHash, createClaimTeamMatch } from "../dist/index.js";
import { createClaimTeamLobby } from "../dist/claim-engine/claim-team-lobby.js";
import { claimTeamRewardTier } from "../dist/claim-engine/claim-team-reward-tiers.js";
import { validateClaimTeamRulebook } from "../dist/claim-engine/claim-team-validator.js";
import { sampleTabletopChallenge } from "../dist/claim-engine/claim-tabletop-sampling.js";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const epoch = 1_800_000_000_000;
const ids = cards => cards.map(card => card.instanceId);
const roster = [
  { teamId: "A", captainId: "a", memberIds: ["a", "a2"] },
  { teamId: "B", captainId: "b", memberIds: ["b", "b2"] },
];

function fixture(restored, { efforts = [7, 6, 9, 3], rewardPolicy } = {}) {
  const { pack, snapshot } = claimTeamDraft();
  pack.session.rewardPolicy = rewardPolicy;
  const first = pack.geography.landmarks[0];
  pack.geography.landmarks = efforts.map((effortMinutes, i) => ({
    ...first, id: "ABCD"[i], name: `Landmark ${"ABCD"[i]}`, latitude: first.latitude + i * 0.001,
    challenge: {
      timeLimitMs: 60_000, effortMinutes,
      steps: [{ primitive: "observation_input", prompt: "Read the sign", inputMode: "text", acceptedAnswers: ["bridge"] }],
    },
  }));
  snapshot.hash = computeGeoSnapshotHash(snapshot);
  pack.geography.geoSnapshotHash = snapshot.hash;
  let clock = epoch;
  const lobby = createClaimTeamLobby(pack.session, roster, () => true);
  const match = createClaimTeamMatch({ pack, snapshot, lobby, restored, now: () => clock, storePhotos: () => undefined });
  const fix = id => {
    const { latitude, longitude } = pack.geography.landmarks.find(point => point.id === id);
    return { latitude, longitude, accuracy: 10, timestamp: clock };
  };
  async function discover(actor, id) {
    const { attemptId } = match.start(actor, { landmarkId: id, actionId: `start-${id}`, fix: fix(id) });
    assert.ok(attemptId);
    const payload = { attemptId, actionId: `submit-${id}`, fix: fix(id), responses: [{ inputValue: "bridge" }] };
    assert.equal((await match.submit(actor, payload)).ok, true);
    const state = match.snapshotState();
    assert.equal((await match.submit(actor, payload)).ok, true);
    assert.deepEqual(match.snapshotState(), state);
    return match.view(actor).rewardOffers.find(offer => offer.id === attemptId);
  }
  const offers = (actor = "a") => match.view(actor).rewardOffers;
  const select = (actor, offer, keep, replace = [], actionId = `resolve-${offer.id}`) =>
    match.resolveReward(actor, { offerId: offer.id, actionId, keep, replace });
  const giveHand = count => {
    const hand = ids(match.tactical.reserve("a", { reservationId: "test-hand", count }).cards);
    assert.equal(match.tactical.resolve("a", { reservationId: "test-hand", keep: hand, replace: [] }).ok, true);
    return hand;
  };
  return { pack, snapshot, match, lobby, fix, discover, offers, select, giveHand, at: ms => { clock = epoch + ms; } };
}

test("J03 validates all whole-minute boundaries and preserves the default effort range", () => {
  const policy = "extended-effort";
  for (const [minutes, draw, keep] of [[3, 1, 1], [4, 1, 1], [5, 2, 1], [6, 2, 1], [7, 3, 2], [8, 3, 2],
    [9, 4, 2], [10, 4, 2], [11, 4, 2], [15, 4, 2], [16, 4, 2], [30, 4, 2]]) {
    assert.deepEqual(claimTeamRewardTier(minutes, policy), { draw, keep });
    assert.deepEqual(claimTeamRewardTier(minutes), minutes <= 10 ? { draw, keep } : undefined);
  }
  for (const minutes of [2, 10.1, 31, NaN, Infinity, "12"]) assert.equal(claimTeamRewardTier(minutes, policy), undefined);
  const { pack, snapshot } = fixture(undefined, { efforts: [30], rewardPolicy: policy });
  assert.ok(validateClaimTeamRulebook(pack, snapshot).ok);
  pack.session.rewardPolicy = "unsupported";
  assert.ok(validateClaimTeamRulebook(pack, snapshot).errors.some(error => error.code === "invalid-reward-policy"));
  delete pack.session.rewardPolicy;
  assert.equal(validateClaimTeamRulebook(pack, snapshot).ok, false);
  const sample = (effort, challenges = []) => sampleTabletopChallenge("99".repeat(16), 1, "A", effort, { challenges });
  assert.equal(sample(9).durationMs, 570_000);
  assert.equal(sample(30).durationMs, 1_800_000);
  assert.equal(sample(30, [{ landmarkId: "A", durationMs: 1000, successProbability: 1 }]).durationMs, 1000);
});

test("J03 extended rewards preserve the cap during combined modifiers, shortage, and recovery", async () => {
  const policy = "extended-effort";
  for (const remaining of [4, 1, 0]) {
    const options = { efforts: [19, 30], rewardPolicy: policy };
    const f = fixture(undefined, options);
    const deck = f.match.tactical;
    const seedHand = (captain, types) => {
      const inventory = f.match.snapshotState().tacticalDeck.cards;
      const requested = types.map(type => inventory.find(card => card.cardType === type).instanceId);
      const reserved = deck.reserve(captain, { reservationId: "modifiers", count: requested.length,
        exclude: inventory.filter(card => !requested.includes(card.instanceId)).map(card => card.instanceId) });
      assert.deepEqual(new Set(ids(reserved.cards)), new Set(requested));
      assert.ok(deck.resolve(captain, { reservationId: "modifiers", keep: requested, replace: [] }).ok);
      return requested;
    };
    const [extraDraw] = seedHand("a", ["extra-draw"]);
    const [emptyPocket, sacrifice] = seedHand("b", ["empty-pocket", "counter"]);
    assert.ok(f.match.activateExtraDraw("a", { actionId: "extra", instanceId: extraDraw }).ok);
    assert.ok(f.match.activateCurseCard("b", {
      actionId: "curse", cardType: "empty-pocket", instanceId: emptyPocket, sacrificeId: sacrifice, targetTeamId: "A",
    }).ok);
    const held = deck.reserve("b", { reservationId: "hold", count: 58 - remaining });
    assert.equal(held.cards.length, 58 - remaining);
    assert.deepEqual(f.match.view("a").landmarks[0].rewardPreview, { draw: 4, keep: 2 });
    const offer = await f.discover("a", "A");
    assert.deepEqual([offer.drawLimit, offer.drawCount, offer.keepLimit], [4, remaining, Math.min(1, remaining)]);
    assert.equal(f.match.view("a").extraDrawPending, false);
    assert.equal(f.match.view("a").curse.active, null);
    const recovered = fixture(JSON.parse(JSON.stringify(f.match.snapshotState())), options);
    assert.deepEqual(recovered.offers(), f.offers());
    assert.deepEqual(recovered.match.view("a").landmarks[1].rewardPreview, { draw: 4, keep: 2 });
  }
});

async function overlapping(f) {
  const a = await f.discover("a", "A");
  f.at(36_000);
  const b = await f.discover("a", "B");
  assert.deepEqual(f.offers(), [a, b]);
  assert.deepEqual([a.drawLimit, a.keepLimit, a.issuedAt, a.expiresAt], [3, 2, epoch, epoch + 60_000]);
  assert.deepEqual([b.drawLimit, b.keepLimit, b.issuedAt, b.expiresAt], [2, 1, epoch + 36_000, epoch + 96_000]);
  assert.equal(new Set([...ids(a.cards), ...ids(b.cards)]).size, 5);
  return [a, b];
}

test("C16 overlapping offers expire at 60 and 96 seconds with private, conserved instances", async () => {
  const f = fixture();
  const [a, b] = await overlapping(f);
  const rival = await f.discover("b", "A");
  const all = [...a.cards, ...b.cards, ...rival.cards];
  assert.equal(new Set(ids(all)).size, 8);
  assert.deepEqual(f.offers("a2"), [a, b]);
  assert.deepEqual(f.offers("b"), [rival]);
  assert.ok(!Object.hasOwn(f.match.overview(), "rewardOffers"));
  assert.equal(f.match.view("outsider"), undefined);
  assert.equal(f.select("b", a, ids(a.cards).slice(0, 1)).error, "reward-unavailable");
  assert.equal(f.select("a2", a, ids(a.cards).slice(0, 1)).error, "captain-only");

  f.at(59_999);
  assert.deepEqual(f.offers(), [a, b]);
  f.at(60_000);
  assert.equal(f.select("a", a, ids(a.cards).slice(0, 1)).error, "reward-expired");
  assert.equal(f.offers()[0].resolvedAt, epoch + 60_000);
  assert.equal(f.offers()[0].cards, undefined);
  assert.deepEqual(f.offers()[1], b);
  f.at(96_000);
  assert.equal(f.select("a", b, [], []).error, "reward-expired");
  assert.equal(f.offers()[1].resolvedAt, epoch + 96_000);
  assert.deepEqual(f.match.view("a").hand, []);
  assert.equal(f.match.view("a").discoveries.length, 2);
  assert.equal(f.match.view("a").landmarks[0].ownership.ownerTeamId, "A");
  const deck = f.match.snapshotState().tacticalDeck;
  assert.equal(deck.cards.length, 60);
  for (const id of ids(all)) {
    assert.equal(deck.cards.find(card => card.instanceId === id).location.reason, "expired");
  }
});

test("C16 supports both confirmation orders and atomically rejects changed requests and stale replacements", async () => {
  for (const laterFirst of [false, true]) {
    const f = fixture();
    const hand = f.giveHand(4);
    const [a, b] = await overlapping(f);
    const ordered = laterFirst ? [b, a] : [a, b];
    const [first, second] = ordered;
    const pick = offer => ids(offer.cards).slice(0, 1);
    assert.equal(f.select("a", first, pick(first)).ok, true);
    const full = f.match.snapshotState();
    assert.equal(f.select("a", first, pick(first)).ok, true);
    assert.equal(f.select("a", first, [], []).error, "action-id-used");
    assert.equal(f.select("a", second, pick(second)).error, "hand-full");
    assert.equal(f.select("a", second, [ids(first.cards)[0]], [hand[0]]).error, "invalid-selection");
    assert.equal(f.select("a", second, [...pick(second), ...pick(second)], [hand[0]]).error, "invalid-selection");
    assert.deepEqual(f.match.snapshotState(), full);
    assert.equal(f.select("a", second, pick(second), [hand[0]]).ok, true);
    const c = await f.discover("a", "C");
    assert.equal(c.drawLimit, 4);
    const beforeStale = f.match.snapshotState();
    assert.equal(f.select("a", c, pick(c), [hand[0]]).error, "invalid-selection");
    assert.deepEqual(f.match.snapshotState(), beforeStale);
    assert.equal(f.select("a", c, []).ok, true);
    assert.equal(f.offers().find(offer => offer.id === c.id).status, "declined");
    assert.equal(f.match.view("a").hand.length, 5);
    assert.equal(f.match.snapshotState().tacticalDeck.cards.find(card => card.instanceId === hand[0]).location.reason, "replaced");
  }
});

test("C16 short and empty draws persist and only discarded instances may re-enter the draw", async () => {
  const f = fixture();
  const blocked = f.match.tactical.reserve("b", { reservationId: "hold", count: 59 }).cards;
  const a = await f.discover("a", "A");
  assert.deepEqual([a.drawLimit, a.keepLimit, a.drawCount, a.cards.length], [3, 2, 1, 1]);
  const b = await f.discover("a", "B");
  assert.equal(b.status, "empty");
  assert.equal(b.drawCount, 0);
  assert.equal(f.select("a", b, []).error, "reward-unavailable");
  assert.equal(f.select("a", a, []).ok, true);
  const c = await f.discover("a", "C");
  assert.deepEqual(c.cards, a.cards);
  assert.ok(!ids(blocked).includes(c.cards[0].instanceId));
  const restored = fixture(JSON.parse(JSON.stringify(f.match.snapshotState())));
  assert.deepEqual(restored.offers(), f.offers());
  assert.equal(restored.match.snapshotState().tacticalDeck.shuffleIndex, 2);
  assert.equal(restored.match.view("a").discoveries.length, 3);
});

test("C16 lock and queue choice preserve offers and exact cutoff closes them", async () => {
  const f = fixture();
  const cutoff = f.match.view("a").deadline - epoch;
  f.at(cutoff - 60_000);
  const a = await f.discover("a", "A");
  const b = await f.discover("b", "A");
  const { id } = f.match.view("b").claimRight;
  assert.equal(f.match.decideClaimRight("b", { type: "wait", rightId: id, actionId: "wait", fix: f.fix("A") }).ok, true);
  assert.equal(f.match.permanentLock("a", { landmarkId: "A", fix: f.fix("A"), actionId: "lock" }).ok, true);
  assert.equal(f.match.view("b").lastClaimRightOutcome.reason, "landmark-locked");
  assert.deepEqual(f.offers("b"), [b]);
  assert.deepEqual(f.offers(), [a]);
  assert.equal(f.lobby.transfer("a", false, "A", "a2"), undefined);
  assert.equal(f.select("a", a, []).error, "captain-only");
  assert.deepEqual(f.offers("a2"), [a]);
  f.at(cutoff - 20_000);
  const late = await f.discover("a2", "B");
  assert.equal(late.expiresAt, epoch + cutoff);
  f.at(cutoff);
  assert.equal(f.select("a2", a, ids(a.cards).slice(0, 1)).error, "game-ended");
  assert.deepEqual(f.offers("a2").map(offer => offer.status), ["game-ended", "game-ended"]);
  assert.equal(f.offers("b")[0].status, "game-ended");
  assert.deepEqual(f.match.view("b").hand, []);
  assert.equal(f.match.view("a2").result.winnerTeamIds[0], "A");
});

function giveExtraDraw(f, count = 1) {
  const reservationId = "seed-extra-draw";
  const { cards } = f.match.tactical.reserve("a", { reservationId, count: 60 });
  const keep = ids(cards.filter(card => card.cardType === "extra-draw").slice(0, count));
  assert.equal(keep.length, count);
  assert.equal(f.match.tactical.resolve("a", { reservationId, keep, replace: [] }).ok, true);
  return keep;
}

test("D12 Extra Draw applies once across all four tiers and leaves an earlier offer intact", async () => {
  for (const [landmarkId, authoredDraw, keepLimit] of [["D", 1, 1], ["B", 2, 1], ["A", 3, 2], ["C", 4, 2]]) {
    const f = fixture();
    const [instanceId] = giveExtraDraw(f);
    const earlier = await f.discover("a", landmarkId === "D" ? "B" : "D");
    const activation = { instanceId, actionId: "extra-draw" };
    assert.equal(f.match.activateExtraDraw("a2", activation).error, "captain-only");
    assert.equal(f.match.activateExtraDraw("a", activation).ok, true);
    assert.equal(f.match.view("a2").extraDrawPending, true);
    assert.equal(f.match.view("b").extraDrawPending, false);
    assert.equal(f.match.activateExtraDraw("a", activation).error, "extra-draw-pending");
    const fix = f.fix(landmarkId);
    const { attemptId } = f.match.start("a", { landmarkId, actionId: "next", fix });
    assert.ok(attemptId);
    const submission = { attemptId, actionId: "submit-next", fix, responses: [{ inputValue: "bridge" }] };
    const [first, replay] = await Promise.all([f.match.submit("a", submission), f.match.submit("a", submission)]);
    assert.equal(first.ok, true);
    assert.deepEqual(replay, first);
    assert.equal(f.offers().length, 2);
    const next = f.offers()[1];
    const drawLimit = Math.min(authoredDraw + 1, 4);
    assert.deepEqual([next.drawLimit, next.drawCount, next.keepLimit], [drawLimit, drawLimit, keepLimit]);
    assert.ok(!ids(next.cards).includes(instanceId));
    assert.deepEqual(f.offers()[0], earlier);
    assert.equal(f.match.view("a").extraDrawPending, false);
    assert.equal(f.match.snapshotState().tacticalDeck.cards.find(card => card.instanceId === instanceId).location.reason, "played");
  }
});

test("D12 Extra Draw stays active across a failed attempt, intervening reshuffle, and short or empty triggering draw", async () => {
  for (const available of [0, 1]) {
    const f = fixture();
    const [instanceId] = giveExtraDraw(f);
    assert.equal(f.match.activateExtraDraw("a", { instanceId, actionId: "extra" }).ok, true);
    const { attemptId } = f.match.start("a", { landmarkId: "A", actionId: "fail", fix: f.fix("A") });
    assert.ok(attemptId);
    const failed = await f.match.submit("a", {
      attemptId, actionId: "fail-answer", fix: f.fix("A"), responses: [{ inputValue: "wrong" }],
    });
    assert.equal(failed.error, "wrong-answer");
    const excluded = f.match.tactical.reserve("b", { reservationId: "hold-exhaustion", count: 59 - available }).cards;
    assert.equal(excluded.length, 59 - available);
    assert.ok(!ids(excluded).includes(instanceId));
    const snapshot = JSON.parse(JSON.stringify(f.match.snapshotState()));
    const restored = fixture(snapshot);
    assert.equal(restored.match.view("a2").extraDrawPending, true);
    const triggered = await restored.discover("a", "B");
    assert.deepEqual([triggered.drawLimit, triggered.keepLimit, triggered.drawCount], [3, 1, available]);
    assert.equal(triggered.status, available ? "pending" : "empty");
    assert.ok(!ids(triggered.cards ?? []).includes(instanceId));
    assert.equal(restored.match.view("a2").extraDrawPending, false);
    const later = await restored.discover("a", "D");
    assert.equal(later.drawLimit, 1);
    assert.deepEqual(ids(later.cards), [instanceId]);
  }
});
