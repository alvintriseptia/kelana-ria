import assert from "node:assert/strict";
import test from "node:test";
import { claimPlaytestReport } from "../dist/claim-engine/claim-playtest-report.js";

test("playtest report counts recorded activity with game-time denominators and no identifying breakdowns", () => {
  const fact = (activity, kind, at, teamId, fields) => ({ activity, kind, at, teamId, landmarkId: "private-location", ...fields });
  const input = {
    speed: 4, startedAt: 1_000,
    result: {
      endedAt: 5_000,
      standings: [
        { teamId: "alpha-private", uniqueDiscoveries: 1, ownedLandmarks: 1 },
        { teamId: "beta-private", uniqueDiscoveries: 1, ownedLandmarks: 0 },
        { teamId: "gamma-private", uniqueDiscoveries: 0, ownedLandmarks: 0 },
      ],
      winnerTeamIds: ["alpha-private"],
    },
    events: [
      fact("challenge", "started", 1_000, "alpha-private"),
      fact("challenge", "started", 1_200, "beta-private"),
      fact("challenge", "started", 1_200, "gamma-private"),
      fact("challenge", "succeeded", 1_500, "alpha-private", { photoCount: 1 }),
      fact("challenge", "closed", 1_800, "gamma-private", { reason: "wrong-answer" }),
      fact("challenge", "succeeded", 2_000, "beta-private"),
      fact("ownership", "queued", 2_500, "beta-private"),
      fact("ownership", "right-closed", 3_000, "alpha-private", { reason: "abandoned" }),
      fact("ownership", "right-closed", 3_250, "beta-private", { reason: "acquired" }),
      fact("ownership", "protection-extended", 3_500, "alpha-private"),
      fact("tactical", "activated", 4_000, "alpha-private", { cardType: "undercover" }),
      fact("tactical", "ended", 4_500, "alpha-private", { cardType: "undercover" }),
      fact("challenge", "started", 4_700, "gamma-private"),
      fact("challenge", "closed", 5_000, "gamma-private", { reason: "game-ended" }),
    ],
    audit: [
      { actorId: "organizer-private", action: { type: "force-outcome", attemptId: "private-attempt" } },
      { actorId: "organizer-private", action: { type: "grant-card", instanceId: "private-card" } },
    ],
  };
  const competitive = claimPlaytestReport("competitive-tabletop", input);
  assert.deepEqual(competitive, {
    mode: "competitive-tabletop", minimumTeams: 3, state: "available",
    speed: 4, teamsStarted: 3, durationGameMs: 4_000,
    attempts: { started: 4, succeeded: 2, failed: 1, canceled: 1 },
    discoveries: 2, queueWait: { completedWaits: 1, totalGameMs: 750, acquired: 1 },
    cardActivations: 2, result: { ownedLandmarks: 1, winningTeams: 1 },
  });
  const sandbox = claimPlaytestReport("sandbox", input);
  assert.deepEqual(sandbox, { ...competitive, mode: "sandbox",
    controls: { pause: 0, resume: 0, advance: 0, teleport: 0, "grant-card": 1, "force-outcome": 1 },
  });
  assert.doesNotMatch(JSON.stringify(sandbox), /private|actorId|photo|cardType/);
  assert.deepEqual(claimPlaytestReport("sandbox"), { mode: "sandbox", minimumTeams: 3, state: "no-data" });
  assert.equal(claimPlaytestReport("sandbox", { ...input, result: null }).state, "in-progress");
  assert.deepEqual(claimPlaytestReport("sandbox", { ...input,
    result: { ...input.result, standings: input.result.standings.slice(0, 2) },
  }), { mode: "sandbox", minimumTeams: 3, state: "insufficient-cohort" });
});
