import { createHmac } from "node:crypto";
import type { FrozenTabletopManifest } from "./claim-tabletop-manifest.js";
import { standardMaxEffortMinutes } from "./claim-team-reward-tiers.js";

const tiers = [
  { durationMs: 210_000, successProbability: 0.95 },
  { durationMs: 330_000, successProbability: 0.85 },
  { durationMs: 450_000, successProbability: 0.75 },
  { durationMs: 570_000, successProbability: 0.65 },
];

export function sampleTabletopChallenge(
  seed: string, order: number, landmarkId: string, effortMinutes: number, manifest: FrozenTabletopManifest,
) {
  const parameters = manifest.challenges.find(setting => setting.landmarkId === landmarkId)
    ?? (effortMinutes > standardMaxEffortMinutes
      ? { durationMs: effortMinutes * 60_000, successProbability: tiers[tiers.length - 1].successProbability }
      : tiers[Math.floor((effortMinutes - 3) / 2)]);
  const digest = createHmac("sha256", Buffer.from(seed, "hex"))
    .update(JSON.stringify([order, landmarkId])).digest();
  return {
    durationMs: parameters.durationMs,
    success: digest.readUInt32BE(0) / 0x1_0000_0000 < parameters.successProbability,
    order,
  };
}
