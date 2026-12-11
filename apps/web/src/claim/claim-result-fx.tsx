import type { ClaimTeamChallengeView } from "@kelana-ria/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { motionAllowed } from "../game-motion";
import ownClaimSheet from "./assets/result-fx/own-claim.webp";
import rivalClaimSheet from "./assets/result-fx/rival-claim.webp";
import rewardOfferSheet from "./assets/result-fx/reward-offer.webp";
import "./claim-result-fx.css";

export type ClaimLandmarkFx = { landmarkId: string; kind: "own-claim" | "rival-claim" };
type ClaimResultFx = {
  landmark?: ClaimLandmarkFx & { surface: "map" | "detail" };
  reward?: { id: string; surface: "dock" | "detail" };
};

const noEffects: ClaimResultFx = {};
const effectLifetimeMs = 850;

export function useClaimResultFx({
  team, enabled, restored, selected, travel, mapVisible, openLandmark,
}: {
  team: ClaimTeamChallengeView | null;
  enabled: boolean;
  restored: boolean;
  selected?: string;
  travel?: string;
  mapVisible: boolean;
  openLandmark?: string;
}) {
  const previous = useRef({ team, travel });
  const [effects, setEffects] = useState(noEffects);

  useEffect(() => {
    if (!enabled || !motionAllowed()) return;
    for (const url of [ownClaimSheet, rivalClaimSheet, rewardOfferSheet]) {
      const image = new Image();
      image.fetchPriority = "low";
      image.src = url;
    }
  }, [enabled]);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { team, travel };
    if (!enabled || restored || !team || before.team?.teamId !== team.teamId) {
      setEffects(noEffects);
      return;
    }
    if (!motionAllowed()) return;

    const owners = new Map(before.team.landmarks.map(place => [place.id, place.ownership]));
    const claims = team.landmarks.filter(({ id, ownership }) => {
      const old = owners.get(id);
      // Do not replay on visibility changes, Shield, protection expiry or a lock.
      return old && "ownerTeamId" in ownership && (old.status === "unclaimed" ||
        ("ownerTeamId" in old && old.ownerTeamId !== ownership.ownerTeamId));
    });
    const own = claims.find(place => "ownerTeamId" in place.ownership && place.ownership.ownerTeamId === team.teamId);
    const rival = claims.find(place => {
      const prior = owners.get(place.id);
      return (prior && "ownerTeamId" in prior && prior.ownerTeamId === team.teamId) ||
        place.id === selected || place.id === before.team?.attempt?.landmarkId || place.id === before.travel;
    });
    const claim = own ?? rival;
    const landmark = claim && mapVisible ? {
      landmarkId: claim.id,
      kind: own ? "own-claim" as const : "rival-claim" as const,
      surface: claim.id === openLandmark ? "detail" as const : "map" as const,
    } : undefined;

    const priorOffers = new Set(before.team.rewardOffers.map(offer => offer.id));
    const offer = team.rewardOffers.find(offer =>
      offer.status === "pending" && offer.expiresAt > team.now && !priorOffers.has(offer.id));
    const reward = offer ? {
      id: offer.id,
      surface: offer.landmarkId === openLandmark ? "detail" as const : "dock" as const,
    } : undefined;
    if (landmark || reward) setEffects({ landmark, reward });
  }, [team, enabled, restored, selected, travel, mapVisible, openLandmark]);

  useEffect(() => {
    if (effects === noEffects) return;
    const timer = window.setTimeout(
      () => setEffects(current => current === effects ? noEffects : current), effectLifetimeMs,
    );
    return () => window.clearTimeout(timer);
  }, [effects]);

  return effects;
}

export function ClaimResultSprite({ kind }: { kind: ClaimLandmarkFx["kind"] | "reward-offer" }) {
  return <span class="claim-result-fx" data-claim-fx={kind} aria-hidden="true" />;
}
