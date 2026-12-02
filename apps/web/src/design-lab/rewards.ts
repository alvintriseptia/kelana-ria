import { CLAIM_TEAM_HAND_CAP, type ClaimTeamCardInstance, type ClaimTeamCardType, type ClaimTeamRewardOffer } from "@kelana-ria/contracts";

export type RewardMode = "standard" | "full" | "reject" | "expired";
export type LabRewards = {
  hand: ClaimTeamCardInstance[];
  offer: ClaimTeamRewardOffer;
  protectedUntil: number;
  shieldUsed: boolean;
};

const offered: ClaimTeamCardType[] = ["shield", "counter", "extra-draw"];
const stocked: ClaimTeamCardType[] = ["fog", "safe-passage", "stakeout", "recycle", "memory"];

export function createRewardFixture(sequence: number, now: number, mode: RewardMode): LabRewards {
  const id = `lab-reward-${sequence}`;
  const issuedAt = mode === "expired" ? now - 60_000 : now;
  const offer: ClaimTeamRewardOffer = {
    id, source: "discovery", landmarkId: "taman", issuedAt, expiresAt: issuedAt + 60_000,
    drawLimit: 3, drawCount: 3, keepLimit: 2,
    ...(mode === "expired" ? { status: "expired", resolvedAt: now } : {
      status: "pending", cards: offered.map((cardType, index) => ({ cardType, instanceId: `${id}-${index}` })),
    }),
  };
  return {
    hand: mode === "full" ? stocked.map((cardType, index) => ({ cardType, instanceId: `lab-held-${index}` })) : [],
    offer, protectedUntil: now + 5 * 60_000, shieldUsed: false,
  };
}

export function expireReward(state: LabRewards, now: number): LabRewards {
  if (state.offer.status !== "pending" || now < state.offer.expiresAt) return state;
  const { cards: _cards, ...offer } = state.offer;
  return { ...state, offer: { ...offer, status: "expired", resolvedAt: offer.expiresAt } };
}

export function settleReward(state: LabRewards, keep: string[], replace: string[], now: number): LabRewards | undefined {
  const pending = state.offer;
  if (pending.status !== "pending" || now >= pending.expiresAt) return;
  const { cards, ...offer } = pending;
  const kept = cards.filter(card => keep.includes(card.instanceId));
  const retained = state.hand.filter(card => !replace.includes(card.instanceId));
  const needed = Math.max(0, state.hand.length + kept.length - CLAIM_TEAM_HAND_CAP);
  if (kept.length !== keep.length || kept.length > offer.keepLimit || replace.length !== needed ||
    state.hand.length - retained.length !== needed) return;
  return { ...state, hand: [...retained, ...kept], offer: { ...offer, status: keep.length ? "confirmed" : "declined", resolvedAt: now } };
}

export function activateShield(state: LabRewards, instanceId: string, now: number): LabRewards | undefined {
  if (state.shieldUsed || now >= state.protectedUntil ||
    !state.hand.some(card => card.instanceId === instanceId && card.cardType === "shield")) return;
  return { ...state, shieldUsed: true, protectedUntil: state.protectedUntil + 2 * 60_000,
    hand: state.hand.filter(card => card.instanceId !== instanceId) };
}
