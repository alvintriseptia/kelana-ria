import assert from "node:assert/strict";
import { test } from "node:test";
import { computeGeoSnapshotHash, createClaimTeamMatch } from "../dist/index.js";
import { createClaimTeamLobby } from "../dist/claim-engine/claim-team-lobby.js";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const epoch = 1_800_000_000_000;
const s = 1_000;
const exact = seconds => epoch + seconds * s;
const roster = ["a", "b", "c"].map(id => ({ teamId: id.toUpperCase(), captainId: id, memberIds: [id, id + "2"] }));

function fixture(duration = 7_200) {
  const { pack, snapshot } = claimTeamDraft();
  pack.session.durationMs = duration * s;
  const first = pack.geography.landmarks[0];
  pack.geography.landmarks = ["L1", "L2", "L3", "L4"].map((id, i) => ({
    ...first, id, latitude: first.latitude + i * 0.001, challenge: {
      effortMinutes: 4, timeLimitMs: 180 * s,
      steps: [{ primitive: "observation_input", prompt: "Read the sign", inputMode: "text", acceptedAnswers: ["bridge"] }],
    },
  }));
  snapshot.hash = computeGeoSnapshotHash(snapshot);
  pack.geography.geoSnapshotHash = snapshot.hash;
  const initialOwnership = ["L1", "L2", "L4"].map(landmarkId => ({ landmarkId, ownerTeamId: "B", protectedUntil: exact(300) }));
  const facts = [];
  let now = epoch;
  let lobby = createClaimTeamLobby(pack.session, roster, () => true);
  const make = restored => createClaimTeamMatch({
    pack, snapshot, lobby, now: () => now, initialOwnership, restored, record: fact => facts.push(fact),
    storePhotos: () => assert.fail("The fixture never writes photos"),
  });
  let match = make();
  const fix = id => {
    const { latitude, longitude } = pack.geography.landmarks.find(point => point.id === id);
    return { latitude, longitude, accuracy: 10, timestamp: now };
  };
  let serial = 0;
  const act = (actor, card, fields = {}) =>
    match.activateCurseCard(actor, { ...card, actionId: `cast-${++serial}`, ...fields });
  const attack = (actor, card, sacrifice, targetTeamId = "B", fields) =>
    act(actor, card, { targetTeamId, sacrificeId: sacrifice.instanceId, ...fields });
  function hand(actor, types) {
    const reservationId = `seed-hand-${actor}`;
    const { cards } = match.tactical.reserve(actor, { reservationId, count: 60 });
    const kept = new Set();
    const selected = types.map(type => {
      const card = cards.find(card => card.cardType === type && !kept.has(card.instanceId));
      assert.ok(card, `missing ${type}`);
      kept.add(card.instanceId);
      return card;
    });
    assert.equal(match.tactical.resolve(actor, { reservationId, keep: [...kept], replace: [] }).ok, true);
    return selected;
  }
  return {
    view: actor => match.view(actor), at: time => { assert.ok(exact(time) >= now); now = exact(time); },
    snap: () => match.snapshotState(),
    loc: card => match.snapshotState().tacticalDeck.cards.find(item => item.instanceId === card.instanceId).location,
    shield: (actor, card, id) => match.activateShield(actor, {
      actionId: `shield-${id}`, instanceId: card.instanceId, landmarkId: id, expectedProtectedUntil: exact(300), fix: fix(id),
    }),
    lock: () => match.permanentLock("b", { actionId: "lock", landmarkId: "L2", fix: fix("L2") }),
    start: (actor, landmarkId) => match.start(actor, { actionId: `start-${landmarkId}`, landmarkId, fix: fix(landmarkId) }),
    act, attack, hand, facts,
    get match() { return match; }, get lobby() { return lobby; },
    restart(saved = match.snapshotState()) {
      const previous = JSON.parse(JSON.stringify(lobby.snapshot()));
      lobby = createClaimTeamLobby(pack.session, previous, () => true, previous);
      match = make(JSON.parse(JSON.stringify(saved)));
    },
  };
}

test("C18/C19/C20 Fragile Shield blocks only new Shield, Counter ends the effect, and immunity applies across attackers", () => {
  const f = fixture();
  const [fragile, payment] = f.hand("a", ["fragile-shield", "fog"]);
  const [rival, rivalPayment] = f.hand("c", ["fragile-shield", "fog"]);
  const [shield, another, counter, safe] = f.hand("b", ["shield", "shield", "counter", "safe-passage"]);
  assert.equal(f.shield("b", shield, "L1").ok, true);
  assert.equal(f.lock().ok, true);
  assert.equal(f.start("b", "L3").ok, true);
  const before = f.view("b");
  assert.equal(f.attack("a", fragile, payment).ok, true);
  assert.equal(f.loc(fragile).kind, "active");
  assert.deepEqual(f.loc(payment), { kind: "discard", teamId: "A", reason: "payment" });
  const affected = f.view("b");
  assert.deepEqual(affected.curse.active, { cardType: "fragile-shield", expiresAt: exact(300) });
  assert.equal(affected.curse.immunityUntil, exact(1200));
  assert.deepEqual(affected.attempt, before.attempt);
  assert.deepEqual(affected.permanentLockToken, before.permanentLockToken);
  assert.deepEqual(affected.landmarks.map(l => l.ownership), before.landmarks.map(l => l.ownership));
  assert.deepEqual(affected.rewardOffers, before.rewardOffers);
  assert.equal(affected.landmarks.find(l => l.id === "L4").canRequestShield, false);
  assert.equal(f.shield("b", another, "L4").error, "fragile-shield-active");
  assert.equal(f.act("b", safe).error, "curse-protected");
  assert.equal(f.attack("c", rival, rivalPayment).error, "curse-protected");
  assert.deepEqual(f.view("c").curse.targets.find(target => target.teamId === "B"), { teamId: "B", eligible: false });

  f.at(120);
  f.restart();
  assert.deepEqual(f.view("b2").curse.active, affected.curse.active);
  assert.deepEqual(f.view("b2").curse.targets, []);
  assert.ok(!JSON.stringify(f.view("b2")).includes(fragile.instanceId));
  assert.ok(!JSON.stringify(f.view("a")).includes(counter.instanceId));
  assert.ok(!Object.hasOwn(f.match.overview(), "curse"));
  assert.equal(f.lobby.transfer("b", false, "B", "b2"), undefined);
  assert.equal(f.act("b", counter).error, "captain-only");
  assert.equal(f.act("b2", counter).ok, true);
  assert.equal(f.act("b2", counter).error, "card-unavailable");
  assert.equal(f.loc(fragile).reason, "played");
  assert.equal(f.loc(counter).reason, "played");
  assert.equal(f.view("b2").curse.active, null);
  assert.equal(f.view("b2").curse.immunityUntil, exact(1200));
  assert.equal(f.shield("b2", another, "L4").ok, true);
  assert.equal(f.attack("c", rival, rivalPayment).error, "curse-protected");
  assert.equal(f.facts.find(event => event.outcome === "countered").at, exact(120));
  f.at(1199.999);
  assert.equal(f.attack("c", rival, rivalPayment).error, "curse-protected");
  f.at(1200);
  assert.equal(f.attack("c", rival, rivalPayment).ok, true);
  assert.equal(f.view("b2").curse.active.expiresAt, exact(1500));
});

test("C17/C19 validates explicit additional payment, held instance and captain before any consumption", () => {
  const f = fixture();
  const [fragile, payment, master, counter, safe] = f.hand("a", ["fragile-shield", "fog", "sacrifice-master", "counter", "safe-passage"]);
  const [rival] = f.hand("b", ["memory"]);
  const before = f.snap();
  for (const [attempt, error] of [
    [() => f.attack("a2", fragile, payment), "captain-only"],
    [() => f.attack("a", fragile, payment, "A"), "invalid-curse-target"],
    [() => f.attack("a", fragile, payment, "unknown"), "invalid-curse-target"],
    [() => f.attack("a", fragile, fragile), "invalid-payment"],
    [() => f.attack("a", fragile, rival), "invalid-payment"],
    [() => f.attack("a", fragile, master), "invalid-payment"],
    [() => f.attack("a", fragile, payment, "B", { instanceId: payment.instanceId }), "card-unavailable"],
    [() => f.act("a", payment), "invalid-request"],
    [() => f.act("a", counter), "no-active-curse"],
  ]) {
    assert.equal(attempt().error, error);
    assert.deepEqual(f.snap(), before);
  }
  assert.equal(f.attack("a", fragile, payment, "B", { actionId: "unique" }).ok, true);
  assert.equal(f.act("a", safe, { actionId: "unique" }).error, "activation-used");
  assert.equal(f.loc(safe).kind, "hand");
  assert.equal(f.loc(master).kind, "hand");
});

test("C19/C23 active instances stay outside reshuffle until natural expiry, and Counter loses at the exact boundary", () => {
  const f = fixture();
  const [fragile, payment] = f.hand("a", ["fragile-shield", "fog"]);
  const [safe, counter] = f.hand("b", ["safe-passage", "counter"]);
  assert.equal(f.act("b", safe).ok, true);
  assert.equal(f.attack("a", fragile, payment).error, "curse-protected");
  const reserved = f.match.tactical.reserve("c", { reservationId: "exhaust", count: 60 }).cards;
  assert.ok(!reserved.some(card => card.instanceId === safe.instanceId));
  f.at(300);
  assert.equal(f.attack("a", fragile, payment).ok, true);
  assert.equal(f.loc(safe).reason, "played");
  assert.equal(f.act("b", safe).error, "card-unavailable");
  assert.equal(f.match.tactical.reserve("c", { reservationId: "remaining", count: 60 }).cards
    .some(card => card.instanceId === fragile.instanceId), false);
  f.at(600);
  assert.equal(f.act("b", counter).error, "no-active-curse");
  assert.equal(f.loc(counter).kind, "hand");
  assert.equal(f.loc(fragile).reason, "played");
  assert.equal(f.view("b").curse.immunityUntil, exact(1500));
  assert.equal(f.facts.find(event => event.cardType === "fragile-shield" && event.kind === "ended").at, exact(600));
  assert.ok(f.match.tactical.reserve("c", { reservationId: "after", count: 60 }).cards
    .some(card => card.instanceId === fragile.instanceId));
});

test("C19 the shared end window can outlast receipt immunity and neither window resets on restart", () => {
  const f = fixture();
  const [fragile, payment] = f.hand("a", ["fragile-shield", "fog"]);
  const [safe, anotherSafe] = f.hand("b", ["safe-passage", "safe-passage"]);
  const [rival, rivalPayment] = f.hand("c", ["fragile-shield", "fog"]);
  assert.equal(f.attack("a", fragile, payment).ok, true);
  const laterEnding = f.snap();
  // Exercise a later end of the shared scheduler without introducing another playable Curse type.
  laterEnding.teams.find(team => team.id === "B").curse.expiresAt = exact(1180);
  f.restart(laterEnding);
  f.at(1200);
  assert.equal(f.view("b").curse.active, null);
  assert.equal(f.act("b", safe).error, "curse-protected");
  assert.equal(f.attack("c", rival, rivalPayment).error, "curse-protected");
  f.at(1479.999);
  assert.equal(f.act("b", safe).error, "curse-protected");
  f.at(1480);
  assert.equal(f.act("b", safe).ok, true);
  assert.equal(f.act("b", anotherSafe).error, "curse-protected");
  assert.equal(f.attack("c", rival, rivalPayment).error, "curse-protected");
  f.at(1780);
  assert.equal(f.attack("c", rival, rivalPayment).ok, true);
});

test("C19/C24 cutoff ends both timed effects once, with actual cutoff time and played provenance", () => {
  const f = fixture(360);
  const [fragile, payment, counter] = f.hand("a", ["fragile-shield", "fog", "counter"]);
  const [safe] = f.hand("c", ["safe-passage"]);
  f.at(60);
  assert.equal(f.attack("a", fragile, payment).ok, true);
  f.at(61);
  assert.equal(f.act("c", safe).ok, true);
  f.at(360);
  assert.equal(f.act("a", counter).error, "game-ended");
  assert.equal(f.loc(safe).reason, "played");
  assert.equal(f.loc(fragile).reason, "played");
  assert.equal(f.loc(counter).kind, "hand");
  const ended = f.facts.filter(event => event.kind === "ended" && event.activity === "tactical");
  assert.deepEqual(ended.map(event => [event.outcome, event.at]), [["game-ended", exact(360)], ["game-ended", exact(360)]]);
  f.restart();
  assert.equal(f.view("b").curse.active, null);
  assert.equal(f.view("c").curse.safePassageUntil, null);
  assert.equal(f.facts.filter(event => event.kind === "ended" && event.activity === "tactical").length, 2);
});
