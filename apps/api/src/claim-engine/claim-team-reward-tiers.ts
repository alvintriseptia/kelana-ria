import type { ClaimTeamRewardPolicy } from "@kelana-ria/contracts";

export const standardMaxEffortMinutes = 10;
export const maxRewardDraw = 4;

const highestTier = { draw: maxRewardDraw, keep: 2 };
const earlierTiers = [
  { through: 4, reward: { draw: 1, keep: 1 } },
  { through: 6, reward: { draw: 2, keep: 1 } },
  { through: 8, reward: { draw: 3, keep: 2 } },
];

export function claimTeamRewardTier(effortMinutes: number, policy?: ClaimTeamRewardPolicy): Readonly<typeof highestTier> | undefined {
  const maxMinutes = policy === "extended-effort" ? 30 : standardMaxEffortMinutes;
  if (!Number.isInteger(effortMinutes) || effortMinutes < 3 || effortMinutes > maxMinutes) return;
  const tier = earlierTiers.find(({ through }) => effortMinutes <= through)?.reward ?? highestTier;
  return { ...tier };
}
