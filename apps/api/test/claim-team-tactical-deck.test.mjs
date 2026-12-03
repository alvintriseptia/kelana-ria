import assert from "node:assert/strict";
import { test } from "node:test";
import { computeGeoSnapshotHash, createClaimTeamMatch } from "../dist/index.js";
import { createClaimTeamLobby } from "../dist/claim-engine/claim-team-lobby.js";
import { createClaimTeamTacticalDeck } from "../dist/claim-engine/claim-team-tactical-deck.js";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const teams = ["A", "B"];
const seed = "a7".repeat(32);
const makeDeck = () => createClaimTeamTacticalDeck(teams, undefined, seed);
const ids = cards => cards.map(card => card.instanceId);
const loc = (deck, id) => deck.snapshot().cards.find(card => card.instanceId === id).location;

function reserve(deck, team, reservationId, count, exclude) {
  const reply = deck.reserve(team, { reservationId, count, exclude });
  assert.equal(reply.ok, true);
  return ids(reply.cards);
}

function conserve(deck, all) {
  const { cards, drawOrder } = deck.snapshot();
  assert.deepEqual(new Set(ids(cards)), new Set(all));
  assert.equal(cards.length, all.length);
  const byLocation = Object.groupBy(cards, card => card.location.kind);
  assert.equal(new Set(drawOrder).size, drawOrder.length);
  assert.deepEqual(new Set(drawOrder), new Set(ids(byLocation.draw ?? [])));
  for (const team of teams) {
    const hand = (byLocation.hand ?? []).filter(card => card.location.teamId === team);
    assert.ok(hand.length <= 5);
    assert.deepEqual(ids(deck.hand(team)), ids(hand));
  }
  return byLocation;
}

test("C16 exact 60-card composition, unique instances and deterministic independent initial order", () => {
  const deck = makeDeck();
  const state = deck.snapshot();
  assert.equal(new Set(ids(state.cards)).size, 60);
  assert.deepEqual(Object.fromEntries(Object.entries(Object.groupBy(state.cards, card => card.cardType))
    .map(([type, cards]) => [type, cards.length])), {
    fog: 3, detour: 2, "empty-pocket": 3, "silent-hand": 2, "fragile-shield": 2, memory: 2,
    "broken-signal": 2, "open-hand": 2,
    shield: 6, counter: 5, "safe-passage": 4,
    fortune: 3, "trade-off": 3, "extra-draw": 3, recycle: 2, "second-chance": 3, "sacrifice-master": 1,
    undercover: 3, decoy: 2, "double-agent": 3, wiretap: 2, stakeout: 2,
  });
  assert.deepEqual(deck.hand("A"), []);
  assert.deepEqual(deck.hand("B"), []);
  assert.deepEqual(makeDeck().snapshot(), state);
  assert.notDeepEqual(createClaimTeamTacticalDeck(teams, undefined, "1b".repeat(32)).snapshot().drawOrder, state.drawOrder);
  const restored = JSON.parse(JSON.stringify(state));
  restored.drawOrder[0] = restored.drawOrder[1];
  assert.throws(() => createClaimTeamTacticalDeck(teams, restored), /Invalid saved Claim tactical deck/);
});

test("C16 reservation, full hand, replacement and release conserve instances across restore", () => {
  const deck = makeDeck();
  const original = ids(deck.snapshot().cards);
  const kept = reserve(deck, "A", "initial", 5);
  assert.deepEqual(deck.resolve("A", { reservationId: "initial", keep: kept, replace: [] }), { ok: true });
  const offered = reserve(deck, "A", "replacement", 3);
  const before = deck.snapshot();
  const restored = createClaimTeamTacticalDeck(teams, JSON.parse(JSON.stringify(before)));
  assert.deepEqual(restored.snapshot(), before);
  assert.deepEqual(reserve(deck, "B", "next", 2), reserve(restored, "B", "next", 2));
  assert.deepEqual(restored.snapshot(), deck.snapshot());
  const snapshot = restored.snapshot();
  for (const [teamId, keep, replace, error] of [
    ["B", offered.slice(0, 1), [], "reservation-closed"],
    ["A", offered.slice(0, 1), [], "hand-full"],
    ["A", [offered[0], offered[0]], [kept[0]], "invalid-selection"],
    ["A", offered.slice(0, 1), [offered[1]], "invalid-selection"],
  ]) {
    assert.equal(restored.resolve(teamId, { reservationId: "replacement", keep, replace }).error, error);
    assert.deepEqual(restored.snapshot(), snapshot);
  }
  assert.equal(restored.resolve("A", { reservationId: "replacement", keep: [offered[0]], replace: [kept[0]] }).ok, true);
  assert.deepEqual(loc(restored, kept[0]), { kind: "discard", teamId: "A", reason: "replaced" });
  assert.deepEqual(loc(restored, offered[1]), { kind: "discard", teamId: "A", reason: "released" });
  assert.equal(restored.release("B", "next").ok, true);
  assert.equal(restored.release("B", "next").error, "reservation-closed");
  assert.equal(restored.reserve("A", { reservationId: "replacement", count: 1 }).error, "reservation-used");
  const grouped = conserve(restored, original);
  assert.equal(grouped.hand.length, 5);
  assert.equal(grouped.discard.length, 5);
});

test("J03 the reduced deck conserves exactly the supported 49 instances through reshuffle and restore", () => {
  const preset = "no-fog-or-shields";
  const deck = createClaimTeamTacticalDeck(teams, undefined, seed, preset);
  const { cards } = deck.snapshot();
  const expected = makeDeck().snapshot().cards.filter(card => !["fog", "fragile-shield", "shield"].includes(card.cardType));
  assert.deepEqual(cards, expected);
  assert.equal(cards.length, 49);
  assert.equal(new Set(cards.map(card => card.cardType)).size, 19);
  const original = ids(cards);
  const first = reserve(deck, "A", "all", 49);
  assert.equal(first.length, 49);
  assert.equal(deck.resolve("A", { reservationId: "all", keep: first.slice(0, 5), replace: [] }).ok, true);
  const saved = deck.snapshot();
  assert.throws(() => createClaimTeamTacticalDeck(teams, saved), /Invalid saved Claim tactical deck/);
  const restored = createClaimTeamTacticalDeck(teams, saved, seed, preset);
  for (const current of [deck, restored]) {
    assert.equal(reserve(current, "B", "reshuffle", 49).length, 44);
    const groups = conserve(current, original);
    assert.equal(groups.reserved.length, 44);
    assert.equal(groups.hand.length, 5);
  }
  assert.deepEqual(restored.snapshot(), deck.snapshot());
});

test("C16/C17 atomic payment and finish keep played provenance while reshuffle only draws eligible discard", () => {
  const deck = makeDeck();
  const original = ids(deck.snapshot().cards);
  const hand = reserve(deck, "A", "hand", 3);
  assert.equal(deck.resolve("A", { reservationId: "hand", keep: hand, replace: [] }).ok, true);
  const [played, payment, other] = hand;
  const cost = { activationId: "one", played, discards: [payment], requiredDiscards: 1, disposition: "active" };
  const before = deck.snapshot();
  for (const [team, command] of [
    ["B", cost], ["A", { ...cost, discards: [played] }], ["A", { ...cost, requiredDiscards: 2 }],
    ["A", { ...cost, discards: [payment, payment], requiredDiscards: 2 }],
  ]) {
    assert.equal(deck.pay(team, command).error, "invalid-payment");
    assert.deepEqual(deck.snapshot(), before);
  }
  assert.equal(deck.pay("A", cost).ok, true);
  assert.equal(deck.pay("A", cost).error, "activation-used");
  assert.deepEqual(loc(deck, payment), { kind: "discard", teamId: "A", reason: "payment" });
  assert.equal(loc(deck, played).kind, "active");
  assert.equal(deck.finishActive("B", played, "one").error, "activation-closed");
  assert.equal(deck.finishActive("A", played, "wrong").error, "activation-closed");

  const draw = reserve(deck, "B", "exhaust", 60, [payment]);
  assert.equal(draw.length, 57);
  assert.ok(!draw.includes(played) && !draw.includes(payment) && !draw.includes(other));
  assert.deepEqual(reserve(deck, "A", "short", 4, [payment]), []);
  const resumed = createClaimTeamTacticalDeck(teams, JSON.parse(JSON.stringify(deck.snapshot())));
  for (const current of [deck, resumed]) {
    assert.equal(current.release("B", "exhaust").ok, true);
    const blocked = draw[0];
    const drawn = reserve(current, "B", "refill", 60, [blocked, payment]);
    assert.equal(drawn.length, 56);
    assert.ok(!drawn.includes(blocked) && !drawn.includes(played) && !drawn.includes(other));
    assert.equal(current.finishActive("A", played, "one").ok, true);
    assert.deepEqual(loc(current, played), { kind: "discard", teamId: "A", reason: "played" });
    assert.equal(current.finishActive("A", played, "one").error, "activation-closed");
    assert.deepEqual(new Set(reserve(current, "A", "last", 10, [blocked])), new Set([played, payment]));
    const grouped = conserve(current, original);
    assert.equal(grouped.reserved.length, 58);
    assert.equal(grouped.hand.length, 1);
    assert.equal(grouped.discard.length, 1);
  }
  assert.deepEqual(resumed.snapshot(), deck.snapshot());
});

test("C06/C16/C17 match inventory belongs to the team and authority changes across restart without affecting core state", async () => {
  const { pack, snapshot } = claimTeamDraft();
  const landmark = pack.geography.landmarks[0];
  landmark.challenge = { timeLimitMs: 45_000, effortMinutes: 3, steps: [
    { primitive: "observation_input", prompt: "Read the sign", inputMode: "text", acceptedAnswers: ["bridge"] },
  ] };
  snapshot.hash = computeGeoSnapshotHash(snapshot);
  pack.geography.geoSnapshotHash = snapshot.hash;
  const roster = [
    { teamId: "A", captainId: "a", memberIds: ["a", "a2"] },
    { teamId: "B", captainId: "b", memberIds: ["b", "b2"] },
  ];
  let time = 1_800_000_000_000;
  const fix = { latitude: landmark.latitude, longitude: landmark.longitude, accuracy: 10, timestamp: time };
  const lobby = createClaimTeamLobby(pack.session, roster, () => true);
  const restore = (lobby, restored) => createClaimTeamMatch({ pack, snapshot, lobby, restored, now: () => time, storePhotos: () => undefined });
  const match = restore(lobby);
  assert.deepEqual(match.view("a").hand, []);
  assert.deepEqual(match.view("a").permanentLockToken, { status: "available" });
  const attempt = match.start("a", { landmarkId: landmark.id, actionId: "start", fix });
  const submit = { attemptId: attempt.attemptId, actionId: "submit", fix, responses: [{ inputValue: "bridge" }] };
  assert.equal((await match.submit("a", submit)).ok, true);
  assert.equal((await match.submit("a", submit)).ok, true);
  const before = match.view("a");
  // Exercise inventory without adding Detour's authorized target projection or
  // selecting Sacrifice Master, which cannot be paid as the activating card.
  const excluded = match.snapshotState().tacticalDeck.cards.filter(card =>
    card.cardType === "detour" || card.cardType === "sacrifice-master");
  const reservation = { reservationId: "inventory", count: 2, exclude: ids(excluded) };
  assert.equal(match.tactical.reserve("a2", reservation).error, "captain-only");
  const offer = match.tactical.reserve("a", reservation);
  assert.equal(offer.ok, true);
  assert.deepEqual(match.view("a2").hand, []);
  const hand = [offer.cards[0]];
  assert.equal(match.tactical.resolve("a", { reservationId: "inventory", keep: ids(hand), replace: [] }).ok, true);
  assert.deepEqual(match.view("a"), { ...before, hand });
  assert.equal(match.view("a").discoveries.length, 1);
  assert.deepEqual(match.view("b").hand, []);
  assert.equal(match.view("outsider"), undefined);
  assert.ok(!Object.hasOwn(match.overview(), "hand"));
  assert.doesNotMatch(JSON.stringify(match.view("b")), new RegExp(hand[0].instanceId));
  assert.equal(lobby.transfer("a", false, "A", "a2"), undefined);
  const savedLobby = JSON.parse(JSON.stringify(lobby.snapshot()));
  const saved = JSON.parse(JSON.stringify(match.snapshotState()));
  const rejoined = restore(createClaimTeamLobby(pack.session, savedLobby, () => true, savedLobby), saved);
  assert.deepEqual(rejoined.view("a").hand, hand);
  assert.deepEqual(rejoined.view("a2").hand, hand);
  assert.deepEqual(rejoined.snapshotState(), saved);
  assert.equal(rejoined.tactical.reserve("a", { reservationId: "old-captain", count: 1 }).error, "captain-only");
  const request = { activationId: "test", played: hand[0].instanceId, discards: [], requiredDiscards: 0, disposition: "discard" };
  assert.equal(rejoined.tactical.pay("b", request).error, "invalid-payment");
  assert.equal(rejoined.tactical.pay("a2", request).ok, true);
  assert.deepEqual(rejoined.view("a").hand, []);
  time = rejoined.view("a2").deadline;
  assert.equal(rejoined.tactical.reserve("a2", { reservationId: "cutoff", count: 1 }).error, "game-ended");
  assert.deepEqual(rejoined.view("a2").standings, before.standings);
});
