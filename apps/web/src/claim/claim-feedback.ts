import type { ClaimTeamChallengeView, ClaimTeamLobbyView } from "@kelana-ria/contracts";
import type { GameCue } from "../game-feedback";
import type { TabletopMatch } from "./tabletop-api";

export function claimLobbyCues(before: ClaimTeamLobbyView, next: ClaimTeamLobbyView) {
  const cues = new Set<GameCue>();
  if (before.teamId !== next.teamId || before.isCaptain !== next.isCaptain) cues.add("confirm");
  if (JSON.stringify(before.teams) !== JSON.stringify(next.teams) || JSON.stringify(before.roster) !== JSON.stringify(next.roster)) {
    cues.add("notice");
  }
  return cues;
}

export function claimBoardCues(before: TabletopMatch, next: TabletopMatch, teams: ClaimTeamLobbyView["teams"]) {
  const cues = new Set<GameCue>();
  if (next.match.ended) {
    if (!before.match.ended) cues.add("result");
    return cues;
  }

  let claimed = false;
  const places = new Map(before.match.landmarks.map(place => [place.id, place.ownership]));
  for (const { id, ownership } of next.match.landmarks) {
    const old = places.get(id);
    if (!old) continue;
    // A newly visible owner after Fog is not a new claim.
    if ("ownerTeamId" in ownership && (old.status === "unclaimed" ||
        ("ownerTeamId" in old && old.ownerTeamId !== ownership.ownerTeamId))) {
      const slot = teams.findIndex(team => team.teamId === ownership.ownerTeamId);
      cues.add(slot < 0 ? "result" : `claim-${slot}`);
      if (slot >= 0) claimed = true;
    } else if ((old.status === "unclaimed" && ownership.status !== "unclaimed") ||
        (old.status !== "locked" && ownership.status === "locked")) {
      cues.add("result");
    } else if (old.status === "protected" && ownership.status === "protected" && old.protectedUntil !== ownership.protectedUntil) {
      cues.add("ownerTeamId" in old && "ownerTeamId" in ownership ? "card" : "notice");
    } else if (old.status === "protected" && ownership.status === "claimed") {
      cues.add("notice");
    }
  }
  const travel = next.movement?.travel;
  if (travel && (travel.startedAt !== before.movement?.travel?.startedAt || travel.landmarkId !== before.movement.travel.landmarkId)) cues.add("confirm");
  if (!travel && before.movement?.travel) cues.add(next.movement?.atLandmarkId ? "confirm" : "notice");
  if (next.movement?.atLandmarkId && next.movement.atLandmarkId !== before.movement?.atLandmarkId) cues.add("confirm");

  if (before.scope === "team" && next.scope === "team" && before.match.teamId === next.match.teamId) {
    addTeamCues(cues, before.match, next.match);
  }
  // Keep concurrent warnings and card actions audible without stacking reward and rank sounds.
  if (claimed) {
    cues.delete("result");
    cues.delete("confirm");
    cues.delete("draw");
    cues.delete("notice");
  }
  return cues;
}

function addTeamCues(cues: Set<GameCue>, before: ClaimTeamChallengeView, next: ClaimTeamChallengeView) {
  if (next.highFives?.some(item => !before.highFives?.some(old =>
    old.landmarkId === item.landmarkId && old.count === item.count))) cues.add("confirm");
  if (next.attempt && next.attempt.id !== before.attempt?.id) cues.add("confirm");
  if (next.discoveries.length > before.discoveries.length) cues.add("confirm");
  if (next.lastAttemptCancellation?.attemptId && next.lastAttemptCancellation.attemptId !== before.lastAttemptCancellation?.attemptId) {
    cues.add("warn");
  }
  if (next.landmarks.some(place => place.cooldown && !before.landmarks.some(old => old.id === place.id &&
      old.cooldown?.until === place.cooldown?.until))) cues.add("warn");

  const right = next.claimRight;
  const oldRight = before.claimRight;
  if (right && (right.id !== oldRight?.id || right.status !== oldRight.status || right.presence.status !== oldRight.presence.status ||
      (right.status === "queued" && oldRight.status === "queued" && (right.position !== oldRight.position ||
        right.blockedByUnverifiedTeam !== oldRight.blockedByUnverifiedTeam)))) {
    cues.add(right.presence.status === "unverified" ? "warn" : "notice");
  }
  const outcome = next.lastClaimRightOutcome;
  if (outcome && outcome.rightId !== before.lastClaimRightOutcome?.rightId) {
    cues.add(outcome.reason === "acquired" ? "result" : "warn");
  }

  const offers = new Map(before.rewardOffers.map(offer => [offer.id, offer.status]));
  for (const offer of next.rewardOffers) {
    const old = offers.get(offer.id);
    if (!old && offer.status === "pending") cues.add("draw");
    if (!old && offer.status === "empty") cues.add("notice");
    if (old === "pending" && offer.status !== old) cues.add(offer.status === "expired" ? "warn" : "card");
  }
  if (next.hand.some(card => !before.hand.some(old => old.instanceId === card.instanceId)) ||
      before.hand.some(card => !next.hand.some(current => current.instanceId === card.instanceId))) cues.add("card");
  if (next.curse.active && next.curse.active.expiresAt !== before.curse.active?.expiresAt) cues.add("warn");
  if ((before.curse.active && !next.curse.active) || (before.curse.safePassageUntil && !next.curse.safePassageUntil)) cues.add("confirm");
  if ((before.undercoverUntil && !next.undercoverUntil) || (before.decoy && !next.decoy) || (before.stakeout && !next.stakeout) ||
      (before.wiretap && !next.wiretap && !next.wiretapEvents.length) || (before.curse.immunityUntil && !next.curse.immunityUntil)) cues.add("notice");
  if ((next.wiretapEvents.at(-1)?.sequence ?? 0) > (before.wiretapEvents.at(-1)?.sequence ?? 0) ||
      (next.stakeoutSignal && !before.stakeoutSignal) || (next.doubleAgentResult && !before.doubleAgentResult) ||
      JSON.stringify(before.revealedOpponentHands) !== JSON.stringify(next.revealedOpponentHands)) cues.add("notice");

  const standing = next.standings.find(team => team.teamId === next.teamId);
  const previousStanding = before.standings.find(team => team.teamId === before.teamId);
  if (standing && previousStanding && standing.rank !== previousStanding.rank && !cues.has("result")) cues.add("notice");
  if (next.activeChallenges.some(item => item.teamId !== next.teamId && !before.activeChallenges.some(old =>
      old.teamId === item.teamId && old.landmarkId === item.landmarkId))) cues.add("notice");
}
