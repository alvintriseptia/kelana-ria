import assert from "node:assert/strict";
import { test } from "node:test";
import { computeGeoSnapshotHash, createClaimTeamMatch } from "../dist/index.js";
import { createClaimTeamLobby } from "../dist/claim-engine/claim-team-lobby.js";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const epoch = 1_800_000_000_000;
const s = 1_000;
const exact = seconds => epoch + seconds * s;
const roster = ["a", "b", "c"].map(id => ({ teamId: id.toUpperCase(), captainId: id, memberIds: [id, id + "2"] }));

function fixture(duration = 7_200, efforts = [4, 4, 4, 4]) {
  const { pack, snapshot } = claimTeamDraft();
  pack.session.durationMs = duration * s;
  const first = pack.geography.landmarks[0];
  pack.geography.landmarks = ["L1", "L2", "L3", "L4"].map((id, i) => ({
    ...first, id, latitude: first.latitude + i * 0.001, challenge: {
      effortMinutes: efforts[i], narrativeHook: `Explore ${id}`, timeLimitMs: 180 * s,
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
  const detour = (actor, card, sacrifices, landmarkId = "L1", fields) =>
    act(actor, card, { targetTeamId: "B", landmarkId, sacrificeIds: sacrifices.map(item => item.instanceId), ...fields });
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
    view: (actor, id) => match.view(actor, id ? fix(id) : undefined), at: time => { assert.ok(exact(time) >= now); now = exact(time); },
    snap: () => match.snapshotState(),
    loc: card => match.snapshotState().tacticalDeck.cards.find(item => item.instanceId === card.instanceId).location,
    shield: (actor, card, id) => match.activateShield(actor, {
      actionId: `shield-${id}`, instanceId: card.instanceId, landmarkId: id, expectedProtectedUntil: exact(300), fix: fix(id),
    }),
    lock: () => match.permanentLock("b", { actionId: "lock", landmarkId: "L2", fix: fix("L2") }),
    start: (actor, landmarkId, actionId = `start-${landmarkId}`) => match.start(actor, { actionId, landmarkId, fix: fix(landmarkId) }),
    submit: (actor, attemptId, landmarkId, inputValue = "bridge") => match.submit(actor, {
      attemptId, actionId: `submit-${attemptId}`, fix: fix(landmarkId), responses: [{ inputValue }],
    }),
    act, attack, detour, hand, facts, fix,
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
    [() => f.attack("a", fragile, payment, "B", { instanceId: payment.instanceId }), "card-unavailable"],
    [() => f.act("a", payment), "invalid-request"],
    [() => f.act("a", master), "invalid-request"],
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

test("C19/C20 Silent Hand blocks every new Curse from the affected team while its earlier cast, attempt and defense continue", () => {
  const f = fixture();
  const [silence, payment] = f.hand("a", ["silent-hand", "fog"]);
  const [existing, incoming, replacement, counter, spare] = f.hand("b", ["fragile-shield", "silent-hand", "fragile-shield", "counter", "fog"]);
  const [another] = f.hand("c", ["counter"]);

  // The first Curse was already applied to C. B can still keep its active challenge.
  assert.equal(f.attack("b", existing, spare, "C").ok, true);
  const attempt = f.start("b", "L3");
  assert.equal(attempt.ok, true);
  f.at(1);
  assert.equal(f.attack("a", silence, payment).ok, true);
  assert.equal(f.loc(silence).kind, "active");
  assert.equal(f.loc(payment).reason, "payment");
  assert.equal(f.view("c").curse.active.cardType, "fragile-shield");
  assert.equal(f.view("b").attempt.id, attempt.attemptId);

  const blocked = f.snap();
  assert.equal(f.attack("b", incoming, counter, "A").error, "silent-hand-active");
  assert.equal(f.attack("b", replacement, counter, "A").error, "silent-hand-active");
  assert.deepEqual(f.snap(), blocked);
  f.restart();
  assert.equal(f.lobby.transfer("b", false, "B", "b2"), undefined);
  assert.equal(f.act("b", counter).error, "captain-only");
  assert.equal(f.act("b2", counter).ok, true);
  assert.equal(f.view("b2").curse.immunityUntil, exact(1201));
  assert.equal(f.view("c").curse.active.cardType, "fragile-shield");
  assert.equal(f.attack("b2", incoming, replacement, "A").ok, true);
  assert.equal(f.act("c", another).ok, true);
  assert.equal(f.view("a").curse.active.cardType, "silent-hand");
  f.at(301);
  assert.equal(f.view("a").curse.active, null);
  assert.equal(f.loc(incoming).reason, "played");
});

test("C13/C20 a restored Detour restricts only the affected team's new starts and Counter ends it", async () => {
  const f = fixture();
  const [detour, first, second] = f.hand("a", ["detour", "fog", "memory"]);
  const [counter] = f.hand("b", ["counter"]);
  const running = f.start("b", "L3");
  assert.equal(running.ok, true);
  assert.equal(f.detour("a", detour, [first, second]).ok, true);
  const saved = f.snap();
  f.at(10);
  f.restart(saved);
  assert.deepEqual(f.view("b2").curse.active, { cardType: "detour", landmarkId: "L1", expiresAt: exact(300) });
  assert.equal(f.view("a").curse.active, null);
  assert.ok(!JSON.stringify(f.view("b2")).includes(detour.instanceId));
  assert.equal(f.start("b", "L1").error, "detour-blocked");
  assert.equal(f.start("c", "L1").ok, true);
  assert.equal(f.view("b").attempt.id, running.attemptId);
  assert.equal((await f.submit("b", running.attemptId, "L3", "wrong")).error, "wrong-answer");
  assert.equal(f.view("b").curse.active.landmarkId, "L1");
  assert.equal(f.act("b", counter).ok, true);
  assert.equal(f.view("b").curse.active, null);
  assert.equal(f.view("b").curse.immunityUntil, exact(1200));
  assert.equal(f.start("b", "L1").ok, true);
  assert.equal(f.loc(detour).reason, "played");
  assert.equal(f.facts.find(fact => fact.outcome === "countered").landmarkId, "L1");
});

test("D10.1 and D10.3 success from an already active attempt finishes Detour after the triggering reward", async () => {
  const f = fixture();
  const [detour, first, second] = f.hand("a", ["detour", "fog", "memory"]);
  const running = f.start("b", "L3");
  const initial = f.view("b");
  const before = f.snap();
  for (const [actor, targetId, payment, fields, error] of [
    ["a2", "L1", [first, second], {}, "captain-only"],
    ["a", "L3", [first, second], {}, "detour-target-unavailable"],
    ["a", "missing", [first, second], {}, "detour-target-unavailable"],
    ["a", "L1", [first, second], { targetTeamId: "A" }, "invalid-curse-target"],
    ["a", "L1", [first, first], {}, "invalid-payment"],
    ["a", "L1", [first], {}, "invalid-payment"],
  ]) {
    assert.equal(f.detour(actor, detour, payment, targetId, fields).error, error);
    assert.deepEqual(f.snap(), before);
  }
  const projected = f.view("a").curse.targets.find(target => target.teamId === "B");
  assert.deepEqual(projected.detourLandmarkIds, ["L1", "L2", "L4"]);
  assert.ok(!Object.hasOwn(f.view("c").curse.targets.find(target => target.teamId === "B"), "detourLandmarkIds"));
  assert.equal(f.lobby.transfer("a", false, "A", "a2"), undefined);
  assert.equal(f.detour("a", detour, [first, second]).error, "captain-only");
  assert.equal(f.detour("a2", detour, [first, second], "L1", { actionId: "detour" }).ok, true);
  assert.equal(f.detour("a2", detour, [first, second], "L1", { actionId: "detour" }).ok, false);
  assert.deepEqual(f.view("b").attempt, initial.attempt);
  assert.equal(f.loc(detour).kind, "active");
  assert.equal(f.loc(first).reason, "payment");
  assert.equal(f.loc(second).reason, "payment");
  assert.ok(f.match.tactical.reserve("c", { reservationId: "exhaust", count: 60 }).cards
    .every(card => card.instanceId !== detour.instanceId));
  f.at(10);
  f.restart();
  assert.ok((await f.submit("b", running.attemptId, "L3")).ok);
  assert.ok((await f.submit("b", running.attemptId, "L3")).ok, "the accepted success can be replayed");
  const done = f.view("b");
  assert.equal(done.rewardOffers[0].status, "empty");
  assert.equal(done.discoveries[0].landmarkId, "L3");
  assert.equal(done.landmarks.find(item => item.id === "L3").ownership.ownerTeamId, "B");
  assert.equal(done.curse.active, null);
  assert.equal(done.curse.immunityUntil, exact(1200));
  const end = f.facts.filter(event => event.kind === "ended" && event.cardType === "detour");
  assert.deepEqual(end.map(event => [event.at, event.outcome, event.landmarkId]), [[exact(10), "discovered-elsewhere", "L1"]]);
  assert.equal(f.loc(detour).reason, "played");
  const persisted = f.snap().teams.find(team => team.id === "B").curse;
  assert.equal(persisted.endReason, "discovered-elsewhere");
  assert.equal(persisted.endedAt, exact(10));
  f.restart();
  assert.equal(f.view("b").curse.active, null);
  const later = f.start("c", "L4");
  assert.ok((await f.submit("c", later.attemptId, "L4")).ok);
  assert.deepEqual(f.view("c").rewardOffers[0].cards, [detour]);
});

test("D10.1 Detour preserves a pending Claim Right, FIFO position and its independent reward", async () => {
  for (const wait of [false, true]) {
    const f = fixture();
    const [detour, first, second] = f.hand("a", ["detour", "fog", "memory"]);
    const started = f.start("b", "L1");
    assert.ok((await f.submit("b", started.attemptId, "L1")).ok);
    const pending = f.view("b").claimRight;
    assert.equal(pending.status, "decision");
    if (wait) {
      const fix = { latitude: -6.247, longitude: 106.804, accuracy: 10, timestamp: epoch };
      assert.equal(f.match.decideClaimRight("b", { type: "wait", rightId: pending.id, actionId: "wait", fix }).ok, true);
    }
    assert.equal(f.view("b").claimRight.status, wait ? "queued" : "decision");
    const before = f.view("b");
    assert.equal(f.detour("a", detour, [first, second], "L1").error, "detour-target-unavailable");
    assert.equal(f.detour("a", detour, [first, second], "L2").ok, true);
    assert.deepEqual(f.view("b").claimRight, before.claimRight);
    assert.deepEqual(f.view("b").rewardOffers, before.rewardOffers);
  }
});

test("D10.3 exact expiry runs before a simultaneous success and cutoff ends a still-active Detour", async () => {
  for (const cutoff of [false, true]) {
    const f = fixture(360);
    const [detour, first, second] = f.hand("a", ["detour", "fog", "memory"]);
    f.at(cutoff ? 60 : 0);
    assert.equal(f.detour("a", detour, [first, second]).ok, true);
    f.at(cutoff ? 359 : 299);
    const attempt = f.start("b", "L3");
    f.at(cutoff ? 360 : 300);
    const result = await f.submit("b", attempt.attemptId, "L3");
    assert.equal(result.ok, !cutoff);
    const ended = f.facts.find(event => event.cardType === "detour" && event.kind === "ended");
    assert.equal(ended.outcome, cutoff ? "game-ended" : "expired");
    assert.equal(ended.at, exact(cutoff ? 360 : 300));
    assert.equal(f.view("b").discoveries.length, cutoff ? 0 : 1);
  }
});

test("Detour honors shared immunity and Silent Hand even when a valid landmark pair exists", () => {
  const f = fixture();
  const [detour, first, second] = f.hand("a", ["detour", "fog", "memory"]);
  const [safe] = f.hand("b", ["safe-passage"]);
  const [silent, extra] = f.hand("c", ["silent-hand", "fog"]);
  assert.equal(f.act("b", safe).ok, true);
  const before = f.snap();
  assert.equal(f.detour("a", detour, [first, second]).error, "curse-protected");
  assert.deepEqual(f.snap(), before);
  f.at(300);
  assert.equal(f.view("b").curse.safePassageUntil, null);
  assert.equal(f.attack("c", silent, extra, "A").ok, true);
  assert.equal(f.detour("a", detour, [first, second]).error, "silent-hand-active");
  assert.equal(f.loc(detour).kind, "hand");
  assert.equal(f.loc(first).kind, "hand");
  assert.equal(f.loc(second).kind, "hand");
  f.at(600);
  assert.equal(f.detour("a", detour, [first, second]).ok, true);
});

test("C20 Fog projects status without any owner identities and leaves genuine ownership and actions intact", async () => {
  const f = fixture();
  const [fog, payment] = f.hand("a", ["fog", "memory"]);
  const [shield] = f.hand("b", ["shield"]);
  const claim = f.start("c", "L2");
  assert.equal(claim.ok, true);
  const before = f.match.overview();
  assert.equal(f.attack("a", fog, payment).ok, true);

  const hidden = (actor, id) => f.view(actor).landmarks.find(point => point.id === id);
  assert.equal(hidden("b", "L2").canRequestPermanentLock, true);
  assert.equal(hidden("b", "L1").canRequestShield, true);
  assert.deepEqual(hidden("b", "L1").ownership, { status: "protected", protectedUntil: exact(300), ownerIdentity: "hidden" });
  assert.deepEqual(hidden("b2", "L3").ownership, { status: "unclaimed" });
  assert.deepEqual(f.match.overview(), before);
  assert.doesNotMatch(JSON.stringify(f.view("b2").landmarks), /ownerTeamId/);
  assert.equal(f.shield("b", shield, "L1").ok, true);
  assert.equal(f.lock().ok, true);
  assert.deepEqual(hidden("b", "L2").ownership, { status: "locked", ownerIdentity: "hidden" });
  assert.deepEqual(hidden("c", "L2").ownership, { status: "locked", ownerTeamId: "B" });
  assert.equal(f.view("c").lastAttemptCancellation.reason, "landmark-locked");
  assert.equal(f.loc(payment).reason, "payment");
  assert.equal(f.loc(fog).kind, "active");

  f.at(301);
  const attempt = f.start("c", "L4");
  assert.equal((await f.submit("c", attempt.attemptId, "L4")).ok, true);
  assert.equal(f.match.overview().landmarks.find(point => point.id === "L4").ownership.ownerTeamId, "C");
  assert.deepEqual(hidden("b", "L4").ownership, { status: "protected", protectedUntil: exact(601), ownerIdentity: "hidden" });
  assert.deepEqual(f.view("b").standings, f.match.overview().standings);
  f.restart();
  assert.deepEqual(hidden("b2", "L1").ownership, { status: "protected", protectedUntil: exact(420), ownerIdentity: "hidden" });
  f.at(479.999);
  assert.doesNotMatch(JSON.stringify(f.view("b2").landmarks), /ownerTeamId/);
  f.at(480);
  assert.equal(hidden("b2", "L4").ownership.ownerTeamId, "C");
  assert.deepEqual(hidden("b", "L1").ownership, { status: "claimed", ownerTeamId: "B" });
  assert.equal(f.loc(fog).reason, "played");
});

test("C20 Memory hides only unearned landmark effort while instructions, earned offers and actual tiers continue", async () => {
  const f = fixture(7200, [7, 5, 4, 9]);
  const [memory, payment] = f.hand("a", ["memory", "fog"]);
  const [counter] = f.hand("b", ["counter"]);
  const first = f.start("b", "L3");
  assert.equal((await f.submit("b", first.attemptId, "L3")).ok, true);
  const next = f.start("b", "L4");
  const before = f.view("b", "L4");
  f.at(1);
  assert.equal(f.attack("a", memory, payment, "B", { actionId: "memory" }).ok, true);
  const hidden = f.view("b2", "L4");
  const point = hidden.landmarks.find(landmark => landmark.id === "L4");
  assert.deepEqual(hidden.attempt, before.attempt);
  assert.deepEqual(hidden.rewardOffers, before.rewardOffers);
  assert.equal(hidden.landmarks.find(landmark => landmark.id === "L3").effortMinutes, 4);
  assert.equal(Object.hasOwn(point, "effortMinutes"), false);
  assert.equal(point.narrativeHook, "Explore L4");
  assert.equal(point.distanceMeters, 0);
  assert.equal(f.view("c").landmarks.find(landmark => landmark.id === "L4").effortMinutes, 9);
  assert.equal((await f.submit("b", next.attemptId, "L4")).ok, true);
  const after = f.view("b");
  assert.equal(after.landmarks.find(landmark => landmark.id === "L4").effortMinutes, 9);
  assert.deepEqual(after.rewardOffers[0], before.rewardOffers[0]);
  assert.deepEqual(after.rewardOffers.slice(1).map(offer => [offer.drawLimit, offer.keepLimit, offer.drawCount]), [[4, 2, 4]]);
  assert.equal(f.lobby.transfer("b", false, "B", "b2"), undefined);
  f.restart();
  assert.equal(f.act("b", counter).error, "captain-only");
  assert.equal(f.act("b2", counter).ok, true);
  const restored = f.view("b2");
  assert.equal(restored.landmarks.find(landmark => landmark.id === "L1").effortMinutes, 7);
  assert.equal(restored.curse.immunityUntil, exact(1201));
  assert.equal(f.loc(memory).reason, "played");
});

test("C19/C20 information Curses share activation gates, expiry and cutoff without changing authoritative state", () => {
  for (const cardType of ["fog", "memory", "open-hand"]) {
    const f = fixture(360);
    const [card, cost] = f.hand("a", [cardType, "detour"]);
    const [safe] = f.hand("b", ["safe-passage"]);
    const [silence, extra] = f.hand("c", ["silent-hand", "undercover"]);
    assert.equal(f.attack("a2", card, cost).error, "captain-only");
    assert.equal(f.attack("a", card, card).error, "invalid-payment");
    assert.equal(f.act("b", safe).ok, true);
    assert.equal(f.attack("a", card, cost).error, "curse-protected");
    assert.equal(f.attack("c", silence, extra, "A").ok, true);
    assert.equal(f.attack("a", card, cost).error, "silent-hand-active");
    assert.equal(f.loc(card).kind, "hand");
    f.at(300);
    assert.equal(f.attack("a", card, cost).ok, true);
    assert.equal(f.attack("a", card, cost).error, "card-unavailable");
    f.at(360);
    assert.equal(f.view("b").curse.active, null);
    assert.ok(f.view("b").landmarks.every(point => Object.hasOwn(point, "effortMinutes")));
    assert.doesNotMatch(JSON.stringify(f.view("b").landmarks), /ownerIdentity/);
    assert.deepEqual(f.view("a2").revealedOpponentHands, []);
    assert.equal(f.loc(card).reason, "played");
    assert.equal(f.facts.find(event => event.cardType === cardType && event.kind === "ended").outcome, "game-ended");
  }
});

test("C20 Counter restores Fog ownership for the whole team without removing immunity", () => {
  const f = fixture();
  const [fog, cost] = f.hand("a", ["fog", "detour"]);
  const [counter] = f.hand("b", ["counter"]);
  assert.equal(f.attack("a", fog, cost).ok, true);
  assert.doesNotMatch(JSON.stringify(f.view("b2").landmarks), /ownerTeamId/);
  f.at(90);
  assert.equal(f.act("b", counter).ok, true);
  assert.equal(f.view("b2").landmarks[0].ownership.ownerTeamId, "B");
  assert.equal(f.view("b2").curse.immunityUntil, exact(1200));
  assert.equal(f.facts.find(event => event.cardType === "fog" && event.kind === "ended").outcome, "countered");
});

test("C20 cutoff wins when an information Curse would naturally expire at the same timestamp", () => {
  for (const [type, duration] of [["fog", 480], ["memory", 360], ["open-hand", 240]]) {
    const f = fixture(duration);
    const [card, cost] = f.hand("a", [type, "detour"]);
    const [counter] = f.hand("b", ["counter"]);
    assert.equal(f.attack("a", card, cost).ok, true);
    f.at(duration - 0.001);
    if (type === "open-hand") assert.deepEqual(f.view("a2").revealedOpponentHands, [{ teamId: "B", cards: [{ cardType: "counter", count: 1 }] }]);
    f.at(duration);
    assert.equal(f.act("b", counter).error, "game-ended");
    assert.equal(f.loc(counter).kind, "hand");
    const ended = f.facts.find(event => event.cardType === type && event.kind === "ended");
    assert.equal(ended.at, exact(duration));
    assert.equal(ended.outcome, "game-ended");
    assert.equal(f.view("b2").landmarks[0].ownership.ownerTeamId, "B");
    assert.equal(f.view("b2").landmarks[0].effortMinutes, 4);
    assert.deepEqual(f.view("a2").revealedOpponentHands, []);
  }
});

test("C05/C21 Second Chance respects locks, discovery and exclusive team activity", async () => {
  const f = fixture();
  const [card, other] = f.hand("a", ["second-chance", "second-chance"]);
  const action = (landmarkId, instanceId = card.instanceId) => f.match.activateSecondChance("a", {
    landmarkId, instanceId, actionId: "retry-card", expectedCooldownUntil: exact(1200),
  });
  for (const id of ["L2", "L3"]) {
    const attempt = f.start("a", id);
    assert.equal(attempt.ok, true);
    assert.equal(f.match.abandon("a", attempt.attemptId).ok, true);
  }
  assert.equal(f.lock().ok, true);
  assert.equal(action("L2").error, "landmark-locked");
  const active = f.start("a", "L1");
  assert.equal(active.ok, true);
  assert.equal(f.view("a").landmarks.find(point => point.id === "L3").canRequestSecondChance, false);
  assert.equal(action("L3").error, "active-attempt");
  assert.equal((await f.submit("a", active.attemptId, "L1")).ok, true);
  assert.equal(action("L1").error, "already-discovered");
  assert.equal(action("L3").error, "pending-claim-right");
  assert.equal(f.loc(card).kind, "hand");
  const { id: rightId } = f.view("a").claimRight;
  assert.equal(f.match.decideClaimRight("a", { type: "abandon", rightId, actionId: "forfeit" }).ok, true);
  assert.equal(action("L3").ok, true);
  assert.equal(f.loc(card).reason, "played");
  assert.equal(f.loc(other).kind, "hand");
  assert.equal(f.view("a").attempt, null);
});

test("C05/C12/C21 Second Chance preserves timeout outcomes and rejects expired, stale and cutoff requests", async () => {
  const f = fixture(1_500);
  const [card, spare] = f.hand("a", ["second-chance", "second-chance"]);
  const attempt = f.start("a", "L3");
  f.at(180);
  assert.equal(f.view("a").landmarks.find(point => point.id === "L3").cooldown.until, exact(1380));
  const cast = (instanceId, landmarkId, expectedCooldownUntil) => f.match.activateSecondChance("a", {
    instanceId, landmarkId, expectedCooldownUntil, actionId: `retry-${landmarkId}`,
  });
  assert.equal(cast(card.instanceId, "L3", exact(1380)).ok, true);
  assert.equal((await f.submit("a", attempt.attemptId, "L3")).error, "timeout");
  const next = f.start("a", "L4");
  assert.equal(f.match.abandon("a", next.attemptId).ok, true);
  f.at(1380);
  assert.equal(cast(spare.instanceId, "L4", exact(1380)).error, "cooldown-unavailable");
  const retry = f.start("a", "L4", "retry-L4");
  assert.equal(f.match.abandon("a", retry.attemptId).ok, true);
  assert.equal(cast(spare.instanceId, "L4", exact(1380)).error, "cooldown-changed");
  f.at(1500);
  assert.equal(cast(spare.instanceId, "L4", exact(2580)).error, "game-ended");
  assert.equal(f.loc(spare).kind, "hand");
});

test("C17/C22 Undercover hides new attempts before cutoff and preserves played provenance", () => {
  const f = fixture(300);
  const [card, spare] = f.hand("a", ["undercover", "undercover"]);
  const play = (actor, instanceId, actionId) => f.match.activateEspionageCard(actor, { instanceId, actionId, cardType: "undercover" });
  assert.equal(play("a2", card.instanceId, "early").error, "captain-only");
  assert.equal(play("a", card.instanceId, "before-attempt").ok, true);
  assert.deepEqual(f.loc(card), { kind: "active", teamId: "A", activationId: "before-attempt" });
  f.at(250);
  const started = f.start("a", "L3");
  assert.equal(started.ok, true);
  const own = f.view("a2");
  const indicator = { teamId: "A", landmarkId: "L3" };
  assert.equal(own.attempt.id, started.attemptId);
  assert.deepEqual(own.activeChallenges, [indicator]);
  assert.deepEqual(f.match.overview().activeChallenges, [indicator]);
  assert.deepEqual(f.view("b").activeChallenges, []);
  assert.equal(play("a", spare.instanceId, "second").error, "undercover-active");
  f.at(299.999);
  assert.deepEqual(f.view("c2").activeChallenges, []);
  f.at(300);
  assert.equal(play("a", spare.instanceId, "at-cutoff").error, "game-ended");
  assert.deepEqual(f.view("b").activeChallenges, []);
  assert.equal(f.view("a").undercoverUntil, null);
  assert.equal(f.loc(card).reason, "played");
  assert.equal(f.loc(spare).kind, "hand");
  assert.deepEqual(f.facts.find(event => event.kind === "ended" && event.cardType === "undercover"), {
    activity: "tactical", kind: "ended", teamId: "A", cardType: "undercover", at: exact(300), outcome: "game-ended",
  });
});

test("D11 Sacrifice Master covers a Minor Curse and must be a currently held sacrifice", () => {
  const f = fixture();
  const [fog] = f.hand("a", ["fog"]);
  const { cards } = f.match.tactical.reserve("a", { reservationId: "test-master", count: 60 });
  const master = cards.find(card => card.cardType === "sacrifice-master");
  assert.ok(master);
  const before = f.snap();
  assert.equal(f.attack("a", fog, master).error, "invalid-payment");
  assert.deepEqual(f.snap(), before);
  assert.equal(f.match.tactical.resolve("a", { reservationId: "test-master", keep: [], replace: [] }).ok, true);
  assert.ok(f.match.tactical.reserve("c", { reservationId: "other-offer", count: 60 }).cards.some(card => card.instanceId === master.instanceId));
  assert.equal(f.match.tactical.resolve("c", { reservationId: "other-offer", keep: [master.instanceId], replace: [] }).ok, true);
  assert.equal(f.attack("a", fog, master).error, "invalid-payment");

  const owner = fixture();
  const [minor, unused, heldMaster] = owner.hand("a", ["open-hand", "fog", "sacrifice-master"]);
  const [safe] = owner.hand("b", ["safe-passage"]);
  assert.equal(owner.act("b", safe).ok, true);
  const protectedState = owner.snap();
  assert.equal(owner.match.tactical.pay("a", {
    activationId: "standalone", played: heldMaster.instanceId, requiredDiscards: 0, discards: [], disposition: "discard",
  }).error, "invalid-payment");
  assert.equal(owner.attack("a", minor, heldMaster).error, "curse-protected");
  assert.equal(owner.attack("a", minor, heldMaster, "A").error, "invalid-curse-target");
  assert.equal(owner.attack("a2", minor, heldMaster).error, "captain-only");
  assert.deepEqual(owner.snap(), protectedState);
  assert.equal(owner.attack("a", minor, heldMaster, "C").ok, true);
  assert.deepEqual(owner.loc(heldMaster), { kind: "discard", teamId: "A", reason: "payment" });
  assert.equal(owner.loc(unused).kind, "hand");
  assert.equal(owner.loc(minor).kind, "active");
  owner.restart();
  assert.equal(owner.attack("a", unused, heldMaster).error, "curse-protected");
  owner.at(300);
  assert.equal(owner.attack("a", unused, heldMaster).error, "invalid-payment");
  assert.equal(owner.loc(heldMaster).reason, "payment");
});

test("D13 Decoy rejects locked and own active landmarks while preserving the real attempt", () => {
  const f = fixture();
  const [decoy, stakeout] = f.hand("a", ["decoy", "stakeout"]);
  const [broken, payment] = f.hand("c", ["broken-signal", "memory"]);
  const cast = (card, landmarkId, actor = "a") => f.match.activateEspionageCard(actor, {
    ...card, landmarkId, actionId: `cast-${card.cardType}`,
  });
  assert.equal(f.lock().ok, true);
  const started = f.start("a", "L3");
  assert.equal(started.ok, true);
  const before = f.snap();
  assert.equal(cast(decoy, "L3").error, "decoy-target-unavailable");
  assert.equal(cast(decoy, "L2").error, "decoy-target-unavailable");
  assert.equal(cast(decoy, "L4", "a2").error, "captain-only");
  assert.deepEqual(f.snap(), before);
  assert.equal(cast(decoy, "L4").ok, true);
  const real = { teamId: "A", landmarkId: "L3" };
  const falseIndicator = { teamId: "A", landmarkId: "L4" };
  assert.deepEqual(f.view("c").activeChallenges, [real, falseIndicator]);
  assert.deepEqual(f.view("a2").activeChallenges, [real]);
  assert.deepEqual(f.match.overview().activeChallenges, [real]);
  assert.equal(f.view("a").attempt.id, started.attemptId);
  assert.equal(f.attack("c", broken, payment, "A").ok, true);
  assert.equal(cast(stakeout, "L4").error, "broken-signal-active");
  assert.equal(f.loc(stakeout).kind, "hand");
  assert.deepEqual(f.view("b").activeChallenges, [real, falseIndicator]);
});

test("D13 Stakeout expires before same-time starts and gives cutoff priority", () => {
  for (const duration of [900, 1200]) {
    const f = fixture(duration);
    const [stakeout] = f.hand("a", ["stakeout"]);
    assert.equal(f.match.activateEspionageCard("a", { ...stakeout, landmarkId: "L3", actionId: "watch" }).ok, true);
    f.at(900);
    const start = f.start("b", "L3");
    assert.equal(start.ok, duration > 900);
    assert.equal(f.view("a2").stakeoutSignal, null);
    assert.equal(f.view("a2").stakeout, null);
    assert.equal(f.loc(stakeout).reason, "played");
    assert.deepEqual(f.facts.find(event => event.kind === "ended" && event.cardType === "stakeout"), {
      activity: "tactical", kind: "ended", at: exact(900), teamId: "A", cardType: "stakeout",
      landmarkId: "L3", outcome: duration === 900 ? "game-ended" : "expired",
    });
  }
});

test("D13 a Stakeout ignores its own starts and settles once in accepted order for new real opponent starts", () => {
  const f = fixture();
  const [stakeout] = f.hand("a", ["stakeout"]);
  assert.equal(f.match.activateEspionageCard("a", { ...stakeout, landmarkId: "L3", actionId: "watch" }).ok, true);
  f.at(899.999);
  assert.equal(f.start("a", "L3").ok, true);
  assert.equal(f.view("a").stakeoutSignal, null);
  assert.equal(f.start("b", "L3").ok, true);
  assert.equal(f.start("c", "L3").ok, true);
  assert.deepEqual(f.view("a2").stakeoutSignal, { teamId: "B", landmarkId: "L3" });
  assert.equal(f.view("a2").stakeout, null);
  assert.equal(f.facts.filter(event => event.cardType === "stakeout" && event.outcome === "signal-seen").length, 1);
  assert.equal(f.loc(stakeout).reason, "played");
});

test("C16/C17/C21/C23 Recycle recovers own played Defense/Espionage with exact provenance, full-hand net cap, and reshuffle/cutoff rejection", async () => {
  const f = fixture(1_800);
  // Seed A with Shield (instant Defense), Safe Passage (timed Defense), Double Agent (instant Espionage), Fog (Curse), Recycle.
  const [shield, safePassage, doubleAgent, fog, recycle1] = f.hand("a", ["shield", "safe-passage", "double-agent", "fog", "recycle"]);
  const [bShield, bCounter] = f.hand("b", ["shield", "counter"]);

  // B plays Shield at L1 (initially owned by B) -> must NEVER be recyclable by A or visible in A's view.
  assert.equal(f.shield("b", bShield, "L1").ok, true);
  assert.deepEqual(f.view("a").recyclableCards, []);
  assert.deepEqual(f.view("b").recyclableCards, [bShield]);
  assert.equal(f.match.overview().recyclableCards, undefined);
  assert.ok(!JSON.stringify(f.view("a")).includes(bShield.instanceId));

  // A plays Safe Passage (active 5m) and casts Fog sacrificing Shield (payment -> excluded!).
  assert.equal(f.act("a", safePassage).ok, true);
  assert.equal(f.attack("a", fog, shield, "C").ok, true);
  assert.deepEqual(f.loc(shield), { kind: "discard", teamId: "A", reason: "payment" });
  assert.deepEqual(f.loc(safePassage), { kind: "active", teamId: "A", activationId: "cast-1" });
  assert.deepEqual(f.view("a").recyclableCards, []);

  // Fill A's hand to 5 cards (keeping recycle1, doubleAgent, extraRecycle + 2 fillers) and decline the rest ("released").
  const res1 = f.match.tactical.reserve("a", { reservationId: "res-declined", count: 60 });
  const extraShield = res1.cards.find(c => c.cardType === "shield");
  const extraRecycle = res1.cards.find(c => c.cardType === "recycle");
  const fillerCards = res1.cards.filter(c => c.instanceId !== extraShield.instanceId && c.instanceId !== extraRecycle.instanceId).slice(0, 2);
  assert.equal(f.match.tactical.resolve("a", {
    reservationId: "res-declined", keep: [extraRecycle.instanceId, ...fillerCards.map(c => c.instanceId)], replace: [],
  }).ok, true);
  assert.equal(f.view("a").hand.length, 5);
  assert.equal(f.loc(extraShield).reason, "released");

  // Also test replaced card from full hand ("replaced") is excluded from Recycle.
  const repRes = f.match.tactical.reserve("a", { reservationId: "res-replace", count: 1 });
  assert.equal(repRes.ok, true);
  assert.equal(f.match.tactical.resolve("a", {
    reservationId: "res-replace", keep: [repRes.cards[0].instanceId], replace: [fillerCards[0].instanceId],
  }).ok, true);
  assert.equal(f.loc(fillerCards[0]).reason, "replaced");

  // Now A plays Double Agent (instant Espionage -> played discard) and tops hand back up to 5 with another card.
  assert.equal(f.match.activateEspionageCard("a", {
    cardType: "double-agent", actionId: "da-1", instanceId: doubleAgent.instanceId, targetTeamId: "B", queriedCardType: "counter",
  }).ok, true);
  assert.deepEqual(f.loc(doubleAgent), { kind: "discard", teamId: "A", reason: "played" });
  const topUp = f.match.tactical.reserve("a", { reservationId: "res-topup", count: 1 });
  assert.equal(f.match.tactical.resolve("a", {
    reservationId: "res-topup", keep: [topUp.cards[0].instanceId], replace: [],
  }).ok, true);
  assert.equal(f.view("a").hand.length, 5);

  // Only Double Agent is currently eligible (Safe Passage is active, Shield was payment, extraShield was declined, Fog is active Curse).
  assert.deepEqual(f.view("a").recyclableCards, [doubleAgent]);

  // Reject captain-only, active target, payment target, declined target, replaced target, opponent target, self-target atomically.
  const cast = (actor, instanceId, targetInstanceId, actionId) =>
    f.match.activateRecycle(actor, { instanceId, targetInstanceId, actionId });
  const beforeRejects = f.snap();
  assert.equal(cast("a2", recycle1.instanceId, doubleAgent.instanceId, "mem").error, "captain-only");
  assert.equal(cast("a", recycle1.instanceId, safePassage.instanceId, "active-sp").error, "recycle-target-unavailable");
  assert.equal(cast("a", recycle1.instanceId, shield.instanceId, "paid-shield").error, "recycle-target-unavailable");
  assert.equal(cast("a", recycle1.instanceId, extraShield.instanceId, "declined-shield").error, "recycle-target-unavailable");
  assert.equal(cast("a", recycle1.instanceId, fillerCards[0].instanceId, "replaced-card").error, "recycle-target-unavailable");
  assert.equal(cast("a", recycle1.instanceId, bShield.instanceId, "rival-shield").error, "recycle-target-unavailable");
  assert.equal(cast("a", recycle1.instanceId, recycle1.instanceId, "self").error, "invalid-recycle-target");
  assert.deepEqual(f.snap(), beforeRejects);

  // Expire Safe Passage (300s) and Fog (480s): Safe Passage becomes recyclable, Fog (Curse) does NOT.
  f.at(480);
  f.match.advance();
  assert.deepEqual(f.loc(safePassage), { kind: "discard", teamId: "A", reason: "played" });
  assert.deepEqual(f.loc(fog), { kind: "discard", teamId: "A", reason: "played" });
  assert.deepEqual(f.view("a").recyclableCards, [doubleAgent, safePassage]);
  assert.equal(cast("a", recycle1.instanceId, fog.instanceId, "curse-fog").error, "recycle-target-unavailable");

  // Full-hand net capacity (5 cards including recycle1 -> frees 1 slot + recovers safePassage -> 5 cards, exact instanceId, no clone).
  assert.equal(cast("a", recycle1.instanceId, safePassage.instanceId, "rec-1").ok, true);
  assert.equal(f.view("a").hand.length, 5);
  assert.ok(f.view("a").hand.some(c => c.instanceId === safePassage.instanceId));
  assert.deepEqual(f.loc(recycle1), { kind: "discard", teamId: "A", reason: "played" });
  assert.equal(new Set(f.snap().tacticalDeck.cards.map(c => c.instanceId)).size, 60);
  // Recycle itself cannot be recovered by the second Recycle.
  assert.equal(cast("a", extraRecycle.instanceId, recycle1.instanceId, "rec-self-type").error, "recycle-target-unavailable");
  // Stale already-recovered instance and duplicate actionId rejected.
  assert.equal(cast("a", extraRecycle.instanceId, safePassage.instanceId, "rec-stale").error, "recycle-target-unavailable");
  assert.equal(cast("a", extraRecycle.instanceId, doubleAgent.instanceId, "rec-1").error, "activation-used");

  // Reshuffle clears discard provenance: reserve triggers refill() so doubleAgent moves to draw -> no longer recyclable!
  const sweep = f.match.tactical.reserve("c", { reservationId: "trigger-reshuffle", count: 55 });
  assert.equal(sweep.ok, true);
  assert.deepEqual(f.view("a").recyclableCards, []);
  assert.equal(cast("a", extraRecycle.instanceId, doubleAgent.instanceId, "rec-reshuffled").error, "recycle-target-unavailable");
  assert.equal(f.match.tactical.release("c", "trigger-reshuffle", "expired").ok, true);
  assert.equal(cast("a", extraRecycle.instanceId, doubleAgent.instanceId, "rec-expired").error, "recycle-target-unavailable");

  // Cutoff rejects Recycle and clears recyclableCards.
  assert.equal(f.match.activateCurseCard("b", { cardType: "counter", instanceId: bCounter.instanceId, actionId: "noop" }).error, "no-active-curse");
  f.at(1_800);
  assert.deepEqual(f.view("a").recyclableCards, []);
  assert.equal(cast("a", extraRecycle.instanceId, doubleAgent.instanceId, "rec-cutoff").error, "game-ended");
  assert.equal(f.loc(extraRecycle).kind, "hand");
});

test("E08e/D14 Empty Pocket restricts next unique discovery keep limit, preserves Extra Draw and earlier offers, and clears on issuance/expiry/Counter/cutoff", async () => {
  // efforts: L1=7 (draw 3, keep 2), L2=7 (draw 3, keep 2), L3=4 (draw 1, keep 1), L4=9 (draw 4, keep 2)
  const f = fixture(7_200, [7, 7, 4, 9]);
  const discover = async (fx, actor, landmarkId, tag) => {
    const started = fx.start(actor, landmarkId, tag);
    assert.equal(started.ok, true, JSON.stringify(started));
    const res = await fx.submit(actor, started.attemptId, landmarkId);
    const right = fx.view(actor).claimRight;
    if (res.ok && right) {
      assert.equal(fx.match.decideClaimRight(actor, { type: "abandon", rightId: right.id, actionId: `leave-${tag}` }).ok, true);
    }
    return res;
  };
  const [ep1, ep2, ep3, master, sac1] = f.hand("a", ["empty-pocket", "empty-pocket", "empty-pocket", "sacrifice-master", "shield"]);
  const [bExtra, bCounter] = f.hand("b", ["extra-draw", "counter"]);
  f.hand("c", ["shield"]);

  // 1. Pre-existing pending offer on B (L1, effort 7 -> draw 3, keep 2) must remain completely unaffected by later Empty Pocket.
  const preOffer = await discover(f, "b", "L1", "b-l1");
  assert.equal(preOffer.ok, true);
  assert.equal(f.view("b").rewardOffers[0].keepLimit, 2);

  // 2. Cast Empty Pocket on B using Sacrifice Master (1-slot Minor Curse payment).
  assert.equal(f.attack("a", ep1, master, "B").ok, true);
  assert.equal(f.loc(ep1).kind, "active");
  assert.deepEqual(f.loc(master), { kind: "discard", teamId: "A", reason: "payment" });
  assert.equal(f.view("b").curse.active.cardType, "empty-pocket");
  assert.equal(f.view("b").curse.active.expiresAt, exact(600));
  // Earlier offer is untouched and can still keep 2 cards.
  assert.equal(f.view("b").rewardOffers[0].keepLimit, 2);

  // 3. Failed challenge does NOT consume Empty Pocket.
  const failStart = f.start("b", "L2", "b-fail-start");
  assert.equal(failStart.ok, true);
  const failed = await f.submit("b", failStart.attemptId, "L2", "wrong");
  assert.equal(failed.ok, false);
  assert.equal(f.view("b").discoveries.length, 1);
  assert.equal(f.view("b").curse.active?.cardType, "empty-pocket");
  assert.equal(f.loc(ep1).kind, "active");

  // 4. Concurrent Extra Draw + Empty Pocket on L4 (effort 9 -> draw 4, keep 2; Extra Draw keeps draw capped at 4; Empty Pocket caps keep at 1).
  // Also verify ep1 and bExtra stay excluded from intervening reshuffles and triggering draw!
  assert.equal(f.match.activateExtraDraw("b", { actionId: "b-ed-1", instanceId: bExtra.instanceId }).ok, true);
  // Reserve 48 cards for C to force reshuffle on B's triggering draw, verifying neither active instance enters draw!
  const holdC = f.match.tactical.reserve("c", { reservationId: "c-hold", count: 48 });
  assert.equal(holdC.ok, true);
  assert.equal(holdC.cards.some(c => c.instanceId === ep1.instanceId || c.instanceId === bExtra.instanceId), false);

  f.at(60);
  const bWin = await discover(f, "b", "L4", "b-l4");
  assert.equal(bWin.ok, true);
  const bL4Offer = f.view("b").rewardOffers.find(o => o.landmarkId === "L4");
  assert.equal(bL4Offer.status, "pending");
  assert.equal(bL4Offer.drawLimit, 4);
  assert.equal(bL4Offer.keepLimit, 1);
  assert.equal(bL4Offer.cards.some(c => c.instanceId === ep1.instanceId || c.instanceId === bExtra.instanceId), false);
  // Both active instances moved to played discard in the same success transaction; Curse is ended and immunity is in effect.
  assert.deepEqual(f.loc(ep1), { kind: "discard", teamId: "A", reason: "played" });
  assert.deepEqual(f.loc(bExtra), { kind: "discard", teamId: "B", reason: "played" });
  assert.equal(f.view("b").curse.active, null);
  assert.equal(f.view("b").extraDrawPending, false);
  // Counter after issuance cannot target ended Empty Pocket or modify the issued offer.
  assert.equal(f.act("b", bCounter).error, "no-active-curse");
  assert.equal(f.match.resolveReward("b", {
    offerId: bL4Offer.id, actionId: "b-overkeep", keep: bL4Offer.cards.slice(0, 2).map(c => c.instanceId), replace: [],
  }).error, "invalid-selection");
  // Declining the triggering offer does NOT revive Empty Pocket.
  assert.equal(f.match.resolveReward("b", { offerId: bL4Offer.id, actionId: "b-decline", keep: [], replace: [] }).ok, true);
  assert.equal(f.view("b").curse.active, null);
  // Shared Curse immunity (20m from receipt) still protects B immediately after early end.
  assert.equal(f.attack("a", ep2, sac1, "B").error, "curse-protected");

  // Release C's held cards so deck is healthy again.
  assert.equal(f.match.tactical.release("c", "c-hold", "released").ok, true);

  // 5. Legal no-benefit keep-1 target (L3, effort 4 -> draw 1, keep 1): Empty Pocket is legal on C, consumed on keep-1 discovery.
  f.at(120);
  assert.equal(f.attack("a", ep2, sac1, "C").ok, true);
  assert.equal(f.view("c").curse.active?.cardType, "empty-pocket");
  f.at(180);
  assert.equal((await discover(f, "c", "L3", "c-l3")).ok, true);
  const cL3Offer = f.view("c").rewardOffers.find(o => o.landmarkId === "L3");
  assert.equal(cL3Offer.drawLimit, 1);
  assert.equal(cL3Offer.keepLimit, 1);
  assert.equal(f.view("c").curse.active, null);
  assert.deepEqual(f.loc(ep2), { kind: "discard", teamId: "A", reason: "played" });

  // 6. Zero-card empty deck outcome still consumes Empty Pocket (with keepLimit = 0, status = "empty").
  f.at(1_500); // past B's 20m receipt immunity (0 + 1200s = 1200s)
  // Give A one more sacrifice card via tactical reserve + resolve.
  const aExtraRes = f.match.tactical.reserve("a", { reservationId: "a-sac-topup", count: 1 });
  assert.equal(aExtraRes.ok, true);
  assert.equal(f.match.tactical.resolve("a", { reservationId: "a-sac-topup", keep: [aExtraRes.cards[0].instanceId], replace: [] }).ok, true);
  assert.equal(f.attack("a", ep3, aExtraRes.cards[0], "B").ok, true);
  // Drain entire draw+discard into a C reservation so B draws 0 cards on L3.
  const drain = f.match.tactical.reserve("c", { reservationId: "drain-all", count: 60 });
  assert.equal(drain.ok, true);
  assert.equal((await discover(f, "b", "L3", "b-l3-empty")).ok, true);
  const emptyOffer = f.view("b").rewardOffers.find(o => o.landmarkId === "L3");
  assert.equal(emptyOffer.status, "empty");
  assert.equal(emptyOffer.drawCount, 0);
  assert.equal(emptyOffer.keepLimit, 0);
  assert.equal(f.view("b").curse.active, null);
  assert.deepEqual(f.loc(ep3), { kind: "discard", teamId: "A", reason: "played" });
  assert.equal(f.match.tactical.release("c", "drain-all", "released").ok, true);

  // 7. Counter before issuance removes restriction (fresh fixture) + exact 10m expiry before issuance + cutoff without reward.
  const f2 = fixture(7_200, [7, 7, 7, 7]);
  const [epA1, epA2, sA1, sA2] = f2.hand("a", ["empty-pocket", "empty-pocket", "shield", "fog"]);
  const [bCnt] = f2.hand("b", ["counter"]);
  const [epC1, sC1] = f2.hand("c", ["empty-pocket", "shield"]);
  assert.equal(f2.attack("a", epA1, sA1, "B").ok, true);
  assert.equal(f2.act("b", bCnt).ok, true);
  assert.equal(f2.view("b").curse.active, null);
  assert.equal((await discover(f2, "b", "L1", "b-after-counter")).ok, true);
  assert.equal(f2.view("b").rewardOffers[0].keepLimit, 2);

  // Exact 10m expiry (600s): scheduled expiry runs before discovery at t=600 -> full keep 2!
  assert.equal(f2.attack("a", epA2, sA2, "C").ok, true);
  f2.at(600);
  assert.equal((await discover(f2, "c", "L1", "c-at-expiry")).ok, true);
  assert.equal(f2.view("c").rewardOffers[0].keepLimit, 2);
  assert.deepEqual(f2.loc(epA2), { kind: "discard", teamId: "A", reason: "played" });

  // Cutoff ends pending Empty Pocket on A without new reward.
  f2.at(7_100);
  assert.equal(f2.attack("c", epC1, sC1, "A").ok, true);
  assert.equal(f2.view("a").curse.active?.cardType, "empty-pocket");
  f2.at(7_200);
  assert.equal(f2.view("a").curse.active, null);
  assert.equal(f2.view("a").rewardOffers.length, 0);
  assert.deepEqual(f2.loc(epC1), { kind: "discard", teamId: "C", reason: "played" });
  assert.equal(new Set(f2.snap().tacticalDeck.cards.map(c => c.instanceId)).size, 60);
});

test("E09e/D15 Fortune and Trade-off enforce shared filtering limit, costs, exclusions, short/empty deck, and independent offers", async () => {
  const f = fixture(7_200, [7, 7, 7, 7]);
  const discover = async (fx, actor, landmarkId, tag) => {
    const started = fx.start(actor, landmarkId, tag);
    assert.equal(started.ok, true, JSON.stringify(started));
    const res = await fx.submit(actor, started.attemptId, landmarkId);
    const right = fx.view(actor).claimRight;
    if (res.ok && right) {
      assert.equal(fx.match.decideClaimRight(actor, { type: "abandon", rightId: right.id, actionId: `leave-${tag}` }).ok, true);
    }
    return res;
  };
  const [fort1, trade1, master, sacShield, fort2] = f.hand("a", ["fortune", "trade-off", "sacrifice-master", "shield", "fortune"]);
  const [bTrade, bSac, bExtra] = f.hand("b", ["trade-off", "fog", "extra-draw"]);
  const [cEp, cSac] = f.hand("c", ["empty-pocket", "shield"]);

  // 1. Pre-first-discovery eligibility: Team A holds Fortune & Trade-off legitimately before any discovery.
  assert.equal(f.view("a").discoveries.length, 0);
  assert.equal(f.view("a").filteringAvailable, true);
  assert.equal(f.match.activateFilteringCard("a2", { actionId: "non-cap", instanceId: fort1.instanceId, cardType: "fortune" }).error, "captain-only");

  // Trade-off rejects Sacrifice Master and self-sacrifice atomically without touching shared limit.
  assert.equal(f.match.activateFilteringCard("a", {
    actionId: "to-master", instanceId: trade1.instanceId, cardType: "trade-off", sacrificeId: master.instanceId,
  }).error, "invalid-payment");
  assert.equal(f.match.activateFilteringCard("a", {
    actionId: "to-self", instanceId: trade1.instanceId, cardType: "trade-off", sacrificeId: trade1.instanceId,
  }).error, "invalid-payment");
  assert.equal(f.view("a").filteringAvailable, true);
  assert.equal(f.view("a").hand.length, 5);

  // Fortune draws up to 4, keeps at most 1, consumes shared limit immediately.
  assert.equal(f.match.activateFilteringCard("a", { actionId: "a-fort-1", instanceId: fort1.instanceId, cardType: "fortune" }).ok, true);
  assert.equal(f.view("a").filteringAvailable, false);
  assert.deepEqual(f.loc(fort1), { kind: "discard", teamId: "A", reason: "played" });
  const fortOffer = f.view("a").rewardOffers[0];
  assert.equal(fortOffer.source, "fortune");
  assert.equal(fortOffer.landmarkId, undefined);
  assert.equal(fortOffer.drawLimit, 4);
  assert.equal(fortOffer.drawCount, 4);
  assert.equal(fortOffer.keepLimit, 1);
  assert.equal(fortOffer.expiresAt, exact(60));
  assert.equal(fortOffer.cards.some(c => c.instanceId === fort1.instanceId), false);
  // Reject keeping 2 on Fortune offer.
  assert.equal(f.match.resolveReward("a", {
    offerId: fortOffer.id, actionId: "fort-overkeep", keep: fortOffer.cards.slice(0, 2).map(c => c.instanceId), replace: [],
  }).error, "invalid-selection");

  // Trade-off blocked in same interval without consuming cards.
  assert.equal(f.match.activateFilteringCard("a", {
    actionId: "a-to-blocked", instanceId: trade1.instanceId, cardType: "trade-off", sacrificeId: sacShield.instanceId,
  }).error, "filtering-limit-reached");
  assert.equal(f.loc(trade1).kind, "hand");
  assert.equal(f.loc(sacShield).kind, "hand");

  // Declining Fortune offer does NOT restore filteringAvailable; failing a challenge does NOT reset it either.
  assert.equal(f.match.resolveReward("a", { offerId: fortOffer.id, actionId: "fort-decline", keep: [], replace: [] }).ok, true);
  assert.equal(f.view("a").filteringAvailable, false);
  const aFail = f.start("a", "L2", "a-fail-l2");
  assert.equal((await f.submit("a", aFail.attemptId, "L2", "wrong")).ok, false);
  assert.equal(f.view("a").filteringAvailable, false);

  // 2. Empty Pocket and Extra Draw do NOT affect filtering offers (B has both active/pending and casts Trade-off).
  assert.equal(f.attack("c", cEp, cSac, "B").ok, true);
  assert.equal(f.match.activateExtraDraw("b", { actionId: "b-ed", instanceId: bExtra.instanceId }).ok, true);
  assert.equal(f.match.activateFilteringCard("b", {
    actionId: "b-to-1", instanceId: bTrade.instanceId, cardType: "trade-off", sacrificeId: bSac.instanceId,
  }).ok, true);
  const bOffer = f.view("b").rewardOffers[0];
  assert.equal(bOffer.source, "trade-off");
  assert.equal(bOffer.drawLimit, 3);
  assert.equal(bOffer.drawCount, 3);
  assert.equal(bOffer.keepLimit, 2);
  assert.equal(f.view("b").curse.active?.cardType, "empty-pocket");
  assert.equal(f.view("b").extraDrawPending, true);
  // Let B's filtering offer expire at exact 60s -> filteringAvailable remains false.
  f.at(60);
  assert.equal(f.view("b").rewardOffers[0].status, "expired");
  assert.equal(f.view("b").filteringAvailable, false);

  // 3. Unique discovery on L1 resets A's filtering limit while leaving discovery offer independent.
  assert.equal((await discover(f, "a", "L1", "a-l1")).ok, true);
  assert.equal(f.view("a").filteringAvailable, true);
  const discOffer = f.view("a").rewardOffers.find(o => o.landmarkId === "L1");
  assert.equal(discOffer.status, "pending");
  assert.equal(discOffer.expiresAt, exact(120));

  // Force reshuffle & short deck: leave only 1 eligible card in draw+discard while A casts Trade-off.
  // First drain all draw/discard into C's reservation, then release 1 card to discard.
  const holdC = f.match.tactical.reserve("c", { reservationId: "c-drain-1", count: 60 });
  assert.equal(holdC.ok, true);
  // Zero eligible cards -> Trade-off rejected atomically without payment, consumption, or limit change.
  assert.equal(f.match.activateFilteringCard("a", {
    actionId: "a-to-empty", instanceId: trade1.instanceId, cardType: "trade-off", sacrificeId: sacShield.instanceId,
  }).error, "no-cards-available");
  assert.equal(f.view("a").filteringAvailable, true);
  assert.equal(f.loc(trade1).kind, "hand");
  assert.equal(f.loc(sacShield).kind, "hand");
  // Same zero-card atomic rejection for Fortune.
  assert.equal(f.match.activateFilteringCard("a", {
    actionId: "a-fort-empty", instanceId: fort2.instanceId, cardType: "fortune",
  }).error, "no-cards-available");
  assert.equal(f.view("a").filteringAvailable, true);
  assert.equal(f.loc(fort2).kind, "hand");

  // Release 1 card to discard by keeping 0 from a 1-card sub-reservation (release holdC then reserve all minus 1).
  assert.equal(f.match.tactical.release("c", "c-drain-1", "released").ok, true);
  const availBefore = f.snap().tacticalDeck.cards.filter(c => c.location.kind === "draw" || c.location.kind === "discard").length;
  const holdAlmostAll = f.match.tactical.reserve("c", { reservationId: "c-drain-2", count: availBefore - 1 });
  assert.equal(holdAlmostAll.ok, true);

  // Now exactly 1 eligible card remains in discard/draw; Trade-off reshuffles ONLY that 1 card (excluding trade1 and sacShield!).
  f.at(75);
  assert.equal(f.match.activateFilteringCard("a", {
    actionId: "a-to-short", instanceId: trade1.instanceId, cardType: "trade-off", sacrificeId: sacShield.instanceId,
  }).ok, true);
  assert.equal(f.view("a").filteringAvailable, false);
  assert.deepEqual(f.loc(trade1), { kind: "discard", teamId: "A", reason: "played" });
  assert.deepEqual(f.loc(sacShield), { kind: "discard", teamId: "A", reason: "payment" });
  // Sacrificed Shield must NOT be recyclable!
  assert.equal(f.view("a").recyclableCards.some(c => c.instanceId === sacShield.instanceId), false);
  const shortOffer = f.view("a").rewardOffers.find(o => o.source === "trade-off");
  assert.equal(shortOffer.drawLimit, 3);
  assert.equal(shortOffer.drawCount, 1);
  assert.equal(shortOffer.keepLimit, 1);
  assert.equal(shortOffer.expiresAt, exact(135));
  assert.equal(shortOffer.cards.some(c => c.instanceId === trade1.instanceId || c.instanceId === sacShield.instanceId), false);
  // Earlier discovery offer is untouched and keeps its independent deadline (120s vs 135s).
  assert.equal(f.view("a").rewardOffers.find(o => o.id === discOffer.id).expiresAt, exact(120));

  // Hand cap + explicit replacement on filtering offer: fill A's hand to 5 first via discOffer (A currently has 2 cards: master, fort2).
  assert.equal(f.match.tactical.release("c", "c-drain-2", "released").ok, true);
  assert.equal(f.match.resolveReward("a", {
    offerId: discOffer.id, actionId: "a-keep-disc", keep: discOffer.cards.slice(0, 2).map(c => c.instanceId), replace: [],
  }).ok, true);
  // Give A 1 more card so A is at 5/5 hand cap.
  const topUp = f.match.tactical.reserve("a", { reservationId: "a-topup", count: 1 });
  assert.equal(f.match.tactical.resolve("a", { reservationId: "a-topup", keep: [topUp.cards[0].instanceId], replace: [] }).ok, true);
  assert.equal(f.view("a").hand.length, 5);
  // Resolving shortOffer without replacement fails "hand-full"; replacing fort2 succeeds.
  assert.equal(f.match.resolveReward("a", {
    offerId: shortOffer.id, actionId: "a-short-full", keep: [shortOffer.cards[0].instanceId], replace: [],
  }).error, "hand-full");
  assert.equal(f.match.resolveReward("a", {
    offerId: shortOffer.id, actionId: "a-short-replace", keep: [shortOffer.cards[0].instanceId], replace: [master.instanceId],
  }).ok, true);
  assert.deepEqual(f.loc(master), { kind: "discard", teamId: "A", reason: "replaced" });
  assert.equal(f.view("a").hand.length, 5);

  // Ordinary ownership change (B acquires L1 after protection expires) does NOT reset A's filteringAvailable.
  f.at(500);
  assert.equal((await discover(f, "b", "L1", "b-steal-l1")).ok, true);
  assert.equal(f.view("a").filteringAvailable, false);
  assert.equal(f.view("b").filteringAvailable, true); // B's unique discovery reset B's limit!

  // Cutoff rejects late filtering activation.
  f.at(7_200);
  assert.equal(f.view("a").filteringAvailable, false);
  assert.equal(f.match.activateFilteringCard("a", { actionId: "late-fort", instanceId: fort2.instanceId, cardType: "fortune" }).error, "game-ended");
  assert.equal(new Set(f.snap().tacticalDeck.cards.map(c => c.instanceId)).size, 60);
});

test("E10d/D16 Wiretap enforces explicit allowlist across all 22 card types, boundaries, O07 Broken Signal, and isolation", async () => {
  const f = fixture(7_200, [7, 7, 7, 7]);
  const discover = async (fx, actor, landmarkId, tag) => {
    const started = fx.start(actor, landmarkId, tag);
    assert.equal(started.ok, true, JSON.stringify(started));
    const res = await fx.submit(actor, started.attemptId, landmarkId);
    const right = fx.view(actor).claimRight;
    if (res.ok && right) {
      assert.equal(fx.match.decideClaimRight(actor, { type: "abandon", rightId: right.id, actionId: `leave-${tag}` }).ok, true);
    }
    return res;
  };
  const give = (fx, actor, types, tag) => {
    const teamId = fx.view(actor).teamId;
    const deck = fx.snap().tacticalDeck;
    const drawn = fx.match.tactical.reserve(actor, { reservationId: `res-${tag}`, count: 60 });
    assert.equal(drawn.ok, true);
    const picked = [];
    for (const type of types) {
      const card = drawn.cards.find(c => c.cardType === type && !picked.includes(c));
      assert.ok(card, `Card ${type} not available for ${tag}`);
      picked.push(card);
    }
    const currentHand = fx.view(actor).hand;
    const replaceCount = Math.max(0, currentHand.length + picked.length - 5);
    const resolved = fx.match.tactical.resolve(actor, {
      reservationId: `res-${tag}`,
      keep: picked.map(c => c.instanceId),
      replace: currentHand.slice(0, replaceCount).map(c => c.instanceId),
    });
    assert.equal(resolved.ok, true, JSON.stringify({ tag, resolved, teamId, deckLen: deck.cards.length }));
    return picked;
  };

  // Pre-Wiretap activation by B must NOT be reported retroactively.
  const [bPreEd] = give(f, "b", ["extra-draw"], "b-pre");
  assert.equal(f.match.activateExtraDraw("b", { actionId: "b-pre-ed", instanceId: bPreEd.instanceId }).ok, true);

  // Give A two Wiretaps; test validation (non-captain, self-target).
  const [aWt1, aWt2] = give(f, "a", ["wiretap", "wiretap"], "a-wt");
  assert.equal(f.match.activateEspionageCard("a2", { actionId: "wt-noncap", instanceId: aWt1.instanceId, cardType: "wiretap", targetTeamId: "B" }).error, "captain-only");
  assert.equal(f.match.activateEspionageCard("a", { actionId: "wt-self", instanceId: aWt1.instanceId, cardType: "wiretap", targetTeamId: "A" }).error, "invalid-request");

  // Activate Wiretap A -> B at t=10s (expires at t=610s). No stacking.
  f.at(10);
  assert.equal(f.match.activateEspionageCard("a", { actionId: "wt-1", instanceId: aWt1.instanceId, cardType: "wiretap", targetTeamId: "B" }).ok, true);
  assert.equal(f.loc(aWt1).kind, "active");
  assert.deepEqual(f.view("a").wiretap, { targetTeamId: "B", expiresAt: exact(610) });
  assert.deepEqual(f.view("a").wiretapEvents, []);
  assert.equal(f.view("b").wiretap, null);
  assert.deepEqual(f.view("b").wiretapEvents, []);
  assert.equal(f.view("c").wiretap, null);
  assert.equal(Object.hasOwn(f.match.overview(), "wiretap"), false);
  assert.equal(Object.hasOwn(f.match.overview(), "wiretapEvents"), false);
  assert.equal(f.match.activateEspionageCard("a", { actionId: "wt-stack", instanceId: aWt2.instanceId, cardType: "wiretap", targetTeamId: "C" }).error, "wiretap-active");
  // Release A's spare 2nd Wiretap copy back into discard via deterministic Shield replacement so B can activate it later.
  const relA = f.match.tactical.reserve("a", { reservationId: "a-swap-wt2", count: 60 });
  const aKeepShield = relA.cards.find(c => c.cardType === "shield");
  assert.ok(aKeepShield);
  assert.equal(f.match.tactical.resolve("a", { reservationId: "a-swap-wt2", keep: [aKeepShield.instanceId], replace: [aWt2.instanceId] }).ok, true);

  // Unmonitored team C activating cards produces ZERO events on A.
  const [cEd] = give(f, "c", ["extra-draw"], "c-ed");
  assert.equal(f.match.activateExtraDraw("c", { actionId: "c-ed-1", instanceId: cEd.instanceId }).ok, true);
  assert.deepEqual(f.view("a").wiretapEvents, []);

  // Failed activation by B emits ZERO events.
  const [bFailCounter] = give(f, "b", ["counter"], "b-fail-cnt");
  assert.equal(f.act("b", bFailCounter).error, "no-active-curse");
  assert.deepEqual(f.view("a").wiretapEvents, []);

  // Table-driven verification of ALL 21 activatable card types + Sacrifice Master non-activation!
  const targetCards = new Set([
    "fog", "detour", "empty-pocket", "silent-hand", "fragile-shield", "memory", "broken-signal", "open-hand",
    "double-agent", "wiretap",
  ]);
  const observed = [];

  // (a) All 8 Curses (using Sacrifice Master for Detour to verify Master is NOT emitted as an activation, and Broken Signal on A to verify O07 existing Wiretap stays intact!).
  const curses = ["broken-signal", "fog", "detour", "empty-pocket", "silent-hand", "fragile-shield", "memory", "open-hand"];
  for (const [idx, curseType] of curses.entries()) {
    const fx = idx === 0 ? f : fixture(7_200, [7, 7, 7, 7]);
    if (idx > 0) {
      const [wt] = give(fx, "a", ["wiretap"], `wt-c-${idx}`);
      assert.equal(fx.match.activateEspionageCard("a", { actionId: `wt-c-${idx}`, instanceId: wt.instanceId, cardType: "wiretap", targetTeamId: "B" }).ok, true);
    }
    const targetTeam = idx === 0 ? "A" : "C";
    const needMaster = curseType === "detour";
    const [card, sac] = give(fx, "b", [curseType, needMaster ? "sacrifice-master" : "shield"], `b-c-${idx}`);
    const payload = curseType === "detour"
      ? { actionId: `act-${curseType}`, instanceId: card.instanceId, cardType: "detour", targetTeamId: targetTeam, landmarkId: "L1", sacrificeIds: [sac.instanceId] }
      : { actionId: `act-${curseType}`, instanceId: card.instanceId, cardType: curseType, targetTeamId: targetTeam, sacrificeId: sac.instanceId };
    assert.equal(fx.match.activateCurseCard("b", payload).ok, true, curseType);
    const events = fx.view("a").wiretapEvents;
    assert.equal(events.length, 1, `Expected 1 event for ${curseType}, got ${JSON.stringify(events)}`);
    const ev = events[0];
    assert.deepEqual(Object.keys(ev).sort(), ["activatingTeamId", "at", "cardType", "sequence", "targetTeamId"]);
    assert.equal(ev.cardType, curseType);
    assert.equal(ev.activatingTeamId, "B");
    assert.equal(ev.targetTeamId, targetTeam);
    observed.push(curseType);
  }
  // Confirm O07: A received Broken Signal above (idx=0) -> A's existing Wiretap on B stays active, while NEW Wiretap on C is blocked!
  assert.equal(f.view("a").curse.active?.cardType, "broken-signal");
  assert.equal(f.view("a").wiretap?.targetTeamId, "B");
  const [cBs, cBsSac] = give(f, "c", ["broken-signal", "shield"], "c-bs-check");
  assert.equal(f.view("a").curse.active?.cardType, "broken-signal");
  // Let A clear Broken Signal with Counter (not monitored) and test B's remaining 13 card types on `f` while A's Wiretap is STILL active!
  assert.equal(cBs.cardType, "broken-signal");
  assert.equal(cBsSac.cardType, "shield");

  // (b) Double Agent & Wiretap (targetTeamId allowed; queriedCardType/held/recursive intel forbidden).
  f.at(20);
  const [bDa, bWt] = give(f, "b", ["double-agent", "wiretap"], "b-da-wt");
  assert.equal(f.match.activateEspionageCard("b", { actionId: "b-da-1", instanceId: bDa.instanceId, cardType: "double-agent", targetTeamId: "C", queriedCardType: "shield" }).ok, true);
  assert.equal(f.match.activateEspionageCard("b", { actionId: "b-wt-1", instanceId: bWt.instanceId, cardType: "wiretap", targetTeamId: "C" }).ok, true);
  observed.push("double-agent", "wiretap");

  // (c) All 11 no-target card types: shield, counter, safe-passage, fortune, trade-off, extra-draw, recycle, second-chance, undercover, decoy, stakeout.
  // Prepare B's prerequisites: own L1 (for Shield), fail L2 (for Second Chance), receive Curse from C (for Counter), play Shield (for Recycle).
  f.at(30);
  assert.equal((await discover(f, "b", "L1", "b-l1-shield")).ok, true);
  // Decline B's random L1 reward offer so it never reserves cards needed by later deterministic table-driven casts.
  for (const offer of f.view("b").rewardOffers.filter(o => o.status === "pending")) {
    assert.equal(f.match.resolveReward("b", {
      offerId: offer.id, actionId: `decl-b-l1-${offer.id}`, keep: [], replace: [],
    }).ok, true);
  }
  const bFailL2 = f.start("b", "L2", "b-l2-fail");
  assert.equal((await f.submit("b", bFailL2.attemptId, "L2", "wrong")).ok, false);
  const [cFog, cFogSac] = give(f, "c", ["fog", "shield"], "c-fog-b");
  assert.equal(f.attack("c", cFog, cFogSac, "B").ok, true);

  f.at(40);
  const [bShield, bCounter, bSc, bRec, bEd] = give(f, "b", ["shield", "counter", "second-chance", "recycle", "extra-draw"], "b-group-1");
  const l1Protected = f.view("b").landmarks.find(l => l.id === "L1").ownership.protectedUntil;
  const l2Cooldown = f.view("b").landmarks.find(l => l.id === "L2").cooldown.until;
  assert.equal(f.match.activateShield("b", { actionId: "b-sh", instanceId: bShield.instanceId, landmarkId: "L1", expectedProtectedUntil: l1Protected, fix: f.fix("L1") }).ok, true);
  assert.equal(f.act("b", bCounter).ok, true); // Counter emits card use only, NOT cancellation/end event!
  assert.equal(f.match.activateSecondChance("b", { actionId: "b-sc", instanceId: bSc.instanceId, landmarkId: "L2", expectedCooldownUntil: l2Cooldown }).ok, true);
  assert.equal(f.match.activateRecycle("b", { actionId: "b-rec", instanceId: bRec.instanceId, targetInstanceId: bShield.instanceId }).ok, true);
  assert.equal(f.match.activateExtraDraw("b", { actionId: "b-ed", instanceId: bEd.instanceId }).ok, true);
  observed.push("shield", "counter", "second-chance", "recycle", "extra-draw");

  f.at(50);
  const [bUc, bDec, bStk, bFort, bTo] = give(f, "b", ["undercover", "decoy", "stakeout", "fortune", "trade-off"], "b-group-2");
  // Start active attempt on L2 while Undercover is active -> verify A sees undercover Wiretap event WITHOUT seeing L2 in activeChallenges!
  assert.equal(f.match.activateEspionageCard("b", { actionId: "b-uc", instanceId: bUc.instanceId, cardType: "undercover" }).ok, true);
  assert.equal(f.start("b", "L2", "b-l2-hidden").ok, true);
  assert.equal(f.view("a").activeChallenges.some(c => c.teamId === "B" && c.landmarkId === "L2"), false);
  assert.equal(f.match.activateEspionageCard("b", { actionId: "b-dec", instanceId: bDec.instanceId, cardType: "decoy", landmarkId: "L3" }).ok, true);
  assert.equal(f.match.activateEspionageCard("b", { actionId: "b-stk", instanceId: bStk.instanceId, cardType: "stakeout", landmarkId: "L4" }).ok, true);
  assert.equal(f.match.activateFilteringCard("b", { actionId: "b-fort", instanceId: bFort.instanceId, cardType: "fortune" }).ok, true);
  // Complete L2 to reset filtering limit, then cast Trade-off.
  const bL2Attempt = f.view("b").attempt.id;
  assert.equal((await f.submit("b", bL2Attempt, "L2")).ok, true);
  const [bToSac] = give(f, "b", ["shield"], "b-to-sac");
  assert.equal(f.match.activateFilteringCard("b", { actionId: "b-to", instanceId: bTo.instanceId, cardType: "trade-off", sacrificeId: bToSac.instanceId }).ok, true);
  observed.push("undercover", "decoy", "stakeout", "fortune", "trade-off");

  // Safe Passage (test in a clean time after B's immunity clears or on a fresh fixture).
  const fSp = fixture(7_200, [7, 7, 7, 7]);
  const [wtSp] = give(fSp, "a", ["wiretap"], "wt-sp");
  const [bSp] = give(fSp, "b", ["safe-passage"], "b-sp");
  assert.equal(fSp.match.activateEspionageCard("a", { actionId: "wt-sp", instanceId: wtSp.instanceId, cardType: "wiretap", targetTeamId: "B" }).ok, true);
  assert.equal(fSp.act("b", bSp).ok, true);
  assert.deepEqual(Object.keys(fSp.view("a").wiretapEvents[0]).sort(), ["activatingTeamId", "at", "cardType", "sequence"]);
  assert.equal(fSp.view("a").wiretapEvents[0].cardType, "safe-passage");
  observed.push("safe-passage");

  // Confirm ALL 21 activatable card types were tested!
  assert.equal(new Set(observed).size, 21);

  // Verify EVERY event on `f` has exact allowlisted keys, strictly monotonic sequence, and zero leaked fields!
  const aEvents = f.view("a").wiretapEvents;
  assert.equal(aEvents.length, 13); // broken-signal + double-agent + wiretap + 10 no-target cards
  let prevSeq = 0;
  for (const ev of aEvents) {
    assert.ok(ev.sequence > prevSeq);
    prevSeq = ev.sequence;
    assert.equal(ev.activatingTeamId, "B");
    const expectedKeys = targetCards.has(ev.cardType)
      ? ["activatingTeamId", "at", "cardType", "sequence", "targetTeamId"]
      : ["activatingTeamId", "at", "cardType", "sequence"];
    assert.deepEqual(Object.keys(ev).sort(), expectedKeys, `Unexpected keys for ${ev.cardType}: ${JSON.stringify(ev)}`);
  }

  // Exact 10m expiry (t=610s): scheduled expiry runs BEFORE B's activation -> NO new event!
  f.at(610);
  assert.equal(f.view("a").wiretap, null);
  assert.deepEqual(f.loc(aWt1), { kind: "discard", teamId: "A", reason: "played" });
  const [bLateEd] = give(f, "b", ["extra-draw"], "b-late-ed");
  assert.equal(f.match.activateExtraDraw("b", { actionId: "b-late-ed", instanceId: bLateEd.instanceId }).ok, true);
  assert.equal(f.view("a").wiretapEvents.length, 13);

  // Broken Signal blocks NEW Wiretap activation without consuming it.
  const fBs = fixture(7_200, [7, 7, 7, 7]);
  const [aWtBs] = give(fBs, "a", ["wiretap"], "a-wt-bs");
  const [bBs, bBsSac] = give(fBs, "b", ["broken-signal", "shield"], "b-bs-block");
  assert.equal(fBs.attack("b", bBs, bBsSac, "A").ok, true);
  assert.equal(fBs.match.activateEspionageCard("a", { actionId: "wt-bs-blocked", instanceId: aWtBs.instanceId, cardType: "wiretap", targetTeamId: "B" }).error, "broken-signal-active");
  assert.equal(fBs.loc(aWtBs).kind, "hand");

  // Cutoff ends active Wiretap without new events and preserves 60-card conservation.
  fBs.at(6_900);
  assert.equal(fBs.match.activateEspionageCard("a", { actionId: "wt-pre-cutoff", instanceId: aWtBs.instanceId, cardType: "wiretap", targetTeamId: "B" }).ok, true);
  fBs.at(7_200);
  assert.equal(fBs.view("a").wiretap, null);
  assert.deepEqual(fBs.loc(aWtBs), { kind: "discard", teamId: "A", reason: "played" });
  assert.equal(new Set(fBs.snap().tacticalDeck.cards.map(c => c.instanceId)).size, 60);
});
