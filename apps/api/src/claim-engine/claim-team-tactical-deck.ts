import { createHmac, randomBytes } from "node:crypto";
import { CLAIM_TEAM_HAND_CAP, type ClaimTeamCardInstance, type ClaimTeamCardType, type ClaimTeamTacticalDeckPreset } from "@kelana-ria/contracts";

const copies: Record<ClaimTeamCardType, number> = {
  // Curse
  fog: 3, detour: 2, "empty-pocket": 3, "silent-hand": 2, "fragile-shield": 2, memory: 2, "broken-signal": 2, "open-hand": 2,
  // Defense
  shield: 6, counter: 5, "safe-passage": 4,
  // Power-up
  fortune: 3, "trade-off": 3, "extra-draw": 3, recycle: 2, "second-chance": 3, "sacrifice-master": 1,
  // Espionage
  undercover: 3, decoy: 2, "double-agent": 3, wiretap: 2, stakeout: 2,
};
const composition = Object.entries(copies) as [ClaimTeamCardType, number][];
const excludedFromReducedDeck: ReadonlySet<ClaimTeamCardType> = new Set(["fog", "fragile-shield", "shield"]);
const compositions = {
  standard: composition,
  "no-fog-or-shields": composition.filter(([type]) => !excludedFromReducedDeck.has(type)),
} satisfies Record<ClaimTeamTacticalDeckPreset, [ClaimTeamCardType, number][]>;

export function claimTeamTacticalDeckSize(preset: ClaimTeamTacticalDeckPreset = "standard") {
  return compositions[preset].reduce((total, [, count]) => total + count, 0);
}

const recyclableCardTypes: ReadonlySet<ClaimTeamCardType> = new Set([
  "shield", "counter", "safe-passage",
  "undercover", "decoy", "double-agent", "wiretap", "stakeout",
]);

export function isClaimTeamCardType(value: unknown): value is ClaimTeamCardType {
  return typeof value === "string" && Object.hasOwn(copies, value);
}

type Reserved = { kind: "reserved"; teamId: string; reservationId: string; position: number };

type Location =
  | { kind: "draw" }
  | Reserved
  | { kind: "hand"; teamId: string }
  | { kind: "active"; teamId: string; activationId: string }
  | { kind: "discard"; teamId: string; reason: "released" | "expired" | "replaced" | "played" | "payment" };
type StoredCard = ClaimTeamCardInstance & { location: Location };
export type ClaimTeamTacticalDeckState = {
  seed: string;
  shuffleIndex: number;
  cards: StoredCard[];
  drawOrder: string[];
  reservations: string[];
  activations: string[];
};

type Reservation = { reservationId: string; count: number; exclude?: readonly string[] };
type Selection = { reservationId: string; keep: readonly string[]; replace: readonly string[] };
type Payment = {
  activationId: string;
  played: string;
  discards: readonly string[];
  // The caller validates the card-specific cost and legal disposition before applying payment.
  requiredDiscards: number;
  allowSacrificeMaster?: boolean;
  disposition: "active" | "discard";
};

const reject = (error: string) => ({ ok: false as const, error });
const accepted = { ok: true } as const;
const validId = (id: string) => typeof id === "string" && id.length > 0 && id.length <= 100;
const keyFor = (teamId: string, actionId: string) => JSON.stringify([teamId, actionId]);

function digest(seed: string, values: readonly (string | number)[]) {
  return createHmac("sha256", Buffer.from(seed, "hex")).update(JSON.stringify(values)).digest();
}

function shuffle(ids: string[], seed: string, index: number) {
  let counter = 0;
  for (let i = ids.length - 1; i > 0; i--) {
    const range = i + 1;
    const limit = Math.floor(0x1_0000_0000 / range) * range;
    let value: number;
    do {
      value = digest(seed, ["shuffle", index, counter++]).readUInt32BE(0);
    } while (value >= limit);
    const j = value % range;
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
}

function initialState(seed: string, composition: readonly [ClaimTeamCardType, number][]): ClaimTeamTacticalDeckState {
  const cards = composition.flatMap(([cardType, count]) => Array.from({ length: count }, (_, index): StoredCard => ({
    instanceId: digest(seed, ["instance", cardType, index]).subarray(0, 16).toString("hex"),
    cardType,
    location: { kind: "draw" },
  })));
  const drawOrder = cards.map(card => card.instanceId);
  shuffle(drawOrder, seed, 0);
  return { seed, shuffleIndex: 1, cards, drawOrder, reservations: [], activations: [] };
}

export function createClaimTeamTacticalDeck(
  teamIds: readonly string[], restored?: ClaimTeamTacticalDeckState, seed = restored?.seed ?? randomBytes(32).toString("hex"),
  preset: ClaimTeamTacticalDeckPreset = "standard",
) {
  if (!/^[0-9a-f]{64}$/.test(seed)) throw new Error("Invalid Claim tactical seed");
  const expected = compositions[preset];
  const expectedSize = claimTeamTacticalDeckSize(preset);
  const state = restored ? structuredClone(restored) : initialState(seed, expected);
  const teams = new Set(teamIds);
  const cards = new Map(state.cards.map(card => [card.instanceId, card]));
  const reservations = new Set(state.reservations);
  const activations = new Set(state.activations);
  const drawIds = new Set(state.drawOrder);
  const counts = new Map<ClaimTeamCardType, number>();
  const held = new Map<string, number>();
  const activeIds = new Set<string>();
  const reservationPositions = new Map<string, Set<number>>();

  function invalidState(): never {
    throw new Error("Invalid saved Claim tactical deck");
  }

  if (state.cards.length !== expectedSize || cards.size !== expectedSize || drawIds.size !== state.drawOrder.length ||
      reservations.size !== state.reservations.length || activations.size !== state.activations.length ||
      !Number.isSafeInteger(state.shuffleIndex) || state.shuffleIndex < 1 || seed !== state.seed) invalidState();
  for (const id of drawIds) {
    if (cards.get(id)?.location.kind !== "draw") invalidState();
  }
  for (const card of cards.values()) {
    const { location } = card;
    if (!isClaimTeamCardType(card.cardType) || !/^[0-9a-f]{32}$/.test(card.instanceId)) invalidState();
    counts.set(card.cardType, (counts.get(card.cardType) ?? 0) + 1);
    switch (location.kind) {
      case "draw":
        if (!drawIds.has(card.instanceId)) invalidState();
        break;
      case "hand": {
        if (!teams.has(location.teamId)) invalidState();
        const count = (held.get(location.teamId) ?? 0) + 1;
        if (count > CLAIM_TEAM_HAND_CAP) invalidState();
        held.set(location.teamId, count);
        break;
      }
      case "reserved": {
        const key = keyFor(location.teamId, location.reservationId);
        const positions = reservationPositions.get(key) ?? new Set<number>();
        if (!teams.has(location.teamId) || !reservations.has(key) || positions.has(location.position) ||
            !Number.isSafeInteger(location.position) || location.position < 0) invalidState();
        positions.add(location.position);
        reservationPositions.set(key, positions);
        break;
      }
      case "active": {
        const key = keyFor(location.teamId, location.activationId);
        if (!teams.has(location.teamId) || !activations.has(key) || activeIds.has(key)) invalidState();
        activeIds.add(key);
        break;
      }
      case "discard":
        if (!teams.has(location.teamId) || !["released", "expired", "replaced", "played", "payment"].includes(location.reason)) invalidState();
        break;
      default:
        invalidState();
    }
  }
  if (expected.some(([type, count]) => counts.get(type) !== count)) invalidState();
  for (const positions of reservationPositions.values()) {
    if ([...positions].some(position => position >= positions.size)) invalidState();
  }

  function teamHand(teamId: string) {
    return state.cards.filter(({ location }) => location.kind === "hand" && location.teamId === teamId);
  }

  function details({ cardType, instanceId }: StoredCard): ClaimTeamCardInstance {
    return { cardType, instanceId };
  }

  function refill(excluded: Set<string>) {
    const eligible = state.cards.filter(card => card.location.kind === "discard" && !excluded.has(card.instanceId));
    if (!eligible.length) return false;
    const ids = eligible.map(card => card.instanceId);
    shuffle(ids, state.seed, state.shuffleIndex++);
    for (const card of eligible) card.location = { kind: "draw" };
    state.drawOrder.push(...ids);
    return true;
  }

  function reserve(teamId: string, { reservationId, count, exclude = [] }: Reservation) {
    if (!teams.has(teamId) || !validId(reservationId) || !Number.isSafeInteger(count) || count < 1) return reject("invalid-reservation");
    const key = keyFor(teamId, reservationId);
    if (reservations.has(key)) return reject("reservation-used");
    const excluded = new Set(exclude);
    const drawn: ClaimTeamCardInstance[] = [];
    while (drawn.length < count) {
      let next = state.drawOrder.findIndex(id => !excluded.has(id));
      if (next < 0) {
        if (!refill(excluded)) break;
        next = state.drawOrder.findIndex(id => !excluded.has(id));
      }
      const [id] = state.drawOrder.splice(next, 1);
      const card = cards.get(id)!;
      card.location = { kind: "reserved", teamId, reservationId, position: drawn.length };
      drawn.push(details(card));
    }
    reservations.add(key);
    return { ok: true as const, cards: drawn };
  }

  function discard(card: StoredCard, teamId: string, reason: Extract<Location, { kind: "discard" }>["reason"]) {
    card.location = { kind: "discard", teamId, reason };
  }

  function reservation(teamId: string, reservationId: string) {
    return state.cards.filter((card): card is StoredCard & { location: Reserved } =>
      card.location.kind === "reserved" && card.location.teamId === teamId && card.location.reservationId === reservationId);
  }

  function resolve(teamId: string, { reservationId, keep, replace }: Selection, reason: "released" | "expired" = "released") {
    const offered: StoredCard[] = reservation(teamId, reservationId);
    if (!offered.length) return reject("reservation-closed");
    const kept = new Set(keep);
    const replaced = new Set(replace);
    const hand = teamHand(teamId);
    if (kept.size !== keep.length || replaced.size !== replace.length || replace.length > keep.length ||
        keep.some(id => !offered.some(card => card.instanceId === id)) ||
        replace.some(id => !hand.some(card => card.instanceId === id))) return reject("invalid-selection");
    if (hand.length + keep.length - replace.length > CLAIM_TEAM_HAND_CAP) return reject("hand-full");
    for (const card of offered) {
      if (kept.has(card.instanceId)) card.location = { kind: "hand", teamId };
      else discard(card, teamId, reason);
    }
    for (const id of replace) discard(cards.get(id)!, teamId, "replaced");
    return accepted;
  }

  function pay(teamId: string, { activationId, played, discards, requiredDiscards, disposition, allowSacrificeMaster }: Payment) {
    if (!teams.has(teamId) || !validId(activationId) || (disposition !== "active" && disposition !== "discard")) {
      return reject("invalid-activation");
    }
    const key = keyFor(teamId, activationId);
    if (activations.has(key)) return reject("activation-used");
    const payment = [played, ...discards];
    const hand = new Set(teamHand(teamId).map(card => card.instanceId));
    if (!Number.isSafeInteger(requiredDiscards) || requiredDiscards < 0 ||
        new Set(payment).size !== payment.length || payment.some(id => !hand.has(id))) return reject("invalid-payment");
    const hasMaster = discards.some(id => cards.get(id)?.cardType === "sacrifice-master");
    const exactCost = hasMaster
      ? allowSacrificeMaster && discards.length === 1 && (requiredDiscards === 1 || requiredDiscards === 2)
      : discards.length === requiredDiscards;
    if (!exactCost) return reject("invalid-payment");
    const card = cards.get(played)!;
    if (card.cardType === "sacrifice-master") return reject("invalid-payment");
    if (disposition === "active") card.location = { kind: "active", teamId, activationId };
    else discard(card, teamId, "played");
    for (const id of discards) discard(cards.get(id)!, teamId, "payment");
    activations.add(key);
    return accepted;
  }

  function finishActive(teamId: string, instanceId: string, activationId: string) {
    const card = cards.get(instanceId);
    if (!card || card.location.kind !== "active" || card.location.teamId !== teamId || card.location.activationId !== activationId) {
      return reject("activation-closed");
    }
    discard(card, teamId, "played");
    return accepted;
  }

  function isRecyclableFor(teamId: string, card: StoredCard | undefined): card is StoredCard {
    return Boolean(
      card &&
      card.location.kind === "discard" &&
      card.location.teamId === teamId &&
      card.location.reason === "played" &&
      recyclableCardTypes.has(card.cardType),
    );
  }

  function recyclable(teamId: string) {
    if (!teams.has(teamId)) return [];
    return state.cards
      .filter(card => isRecyclableFor(teamId, card))
      .sort((a, b) => a.cardType.localeCompare(b.cardType) || a.instanceId.localeCompare(b.instanceId))
      .map(details);
  }

  function recycle(teamId: string, { activationId, played, recover }: { activationId: string; played: string; recover: string }) {
    if (!teams.has(teamId) || !validId(activationId) || !validId(played) || !validId(recover)) {
      return reject("invalid-activation");
    }
    const key = keyFor(teamId, activationId);
    if (activations.has(key)) return reject("activation-used");
    const hand = teamHand(teamId);
    const playedCard = hand.find(card => card.instanceId === played && card.cardType === "recycle");
    if (!playedCard) return reject("card-unavailable");
    if (played === recover) return reject("invalid-recycle-target");
    const target = cards.get(recover);
    if (!isRecyclableFor(teamId, target)) return reject("recycle-target-unavailable");
    // Casting Recycle frees its own hand slot before adding the recovered instance (net hand change = 0).
    if (hand.length - 1 + 1 > CLAIM_TEAM_HAND_CAP) return reject("hand-full");
    discard(playedCard, teamId, "played");
    target.location = { kind: "hand", teamId };
    activations.add(key);
    return accepted;
  }

  function hasDrawable(exclude: readonly string[] = []) {
    const excluded = new Set(exclude);
    return state.cards.some(card =>
      (card.location.kind === "draw" || card.location.kind === "discard") && !excluded.has(card.instanceId));
  }

  function grantFromDrawPile(teamId: string, instanceId: string) {
    const card = cards.get(instanceId);
    if (!teams.has(teamId) || card?.location.kind !== "draw") return "sandbox-card-unavailable";
    if (teamHand(teamId).length >= CLAIM_TEAM_HAND_CAP) return "hand-full";
    state.drawOrder.splice(state.drawOrder.indexOf(instanceId), 1);
    card.location = { kind: "hand", teamId };
  }

  return {
    reserve, resolve, pay, finishActive, recycle, recyclable, hasDrawable, grantFromDrawPile,
    drawableCards: () => state.cards.filter(card => card.location.kind === "draw").map(details),
    release: (teamId: string, reservationId: string, reason?: "released" | "expired") =>
      resolve(teamId, { reservationId, keep: [], replace: [] }, reason),
    reserved: (teamId: string, reservationId: string) =>
      reservation(teamId, reservationId).sort((a, b) => a.location.position - b.location.position).map(details),
    hand: (teamId: string) => teamHand(teamId).map(details),
    snapshot: () => structuredClone({
      ...state, reservations: [...reservations], activations: [...activations],
    }) satisfies ClaimTeamTacticalDeckState,
  };
}
