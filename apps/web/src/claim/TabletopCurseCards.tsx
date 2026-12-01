import { useState } from "preact/hooks";
import type { ClaimTeamCardInstance, ClaimTeamCurseSelection, ClaimTeamCurseView } from "@kelana-ria/contracts";
import { teamName } from "./tabletop-api";

type CurseInteraction = ClaimTeamCurseSelection["cardType"];

export const curseCardNames = {
  "fragile-shield": "Fragile Shield", "silent-hand": "Silent Hand", detour: "Detour", counter: "Counter", "safe-passage": "Safe Passage",
};

export function isCurseInteractionCard(type: ClaimTeamCardInstance["cardType"]): type is CurseInteraction {
  return type !== "detour" && Object.hasOwn(curseCardNames, type);
}

export function CurseStatus({ curse, now, duration, name }: {
  curse: ClaimTeamCurseView;
  now: number;
  duration: (ms: number) => string;
  name: (id: string) => string;
}) {
  const active = curse.active && curse.active.expiresAt > now ? curse.active : null;
  const restriction = active?.cardType === "detour" ? `Tantangan baru di ${name(active.landmarkId)} diblokir`
    : active?.cardType === "silent-hand" ? "Curse baru tidak dapat digunakan" : "Shield tidak dapat digunakan";
  const safe = curse.safePassageUntil !== null && curse.safePassageUntil > now ? curse.safePassageUntil : null;
  const immunity = curse.immunityUntil !== null && curse.immunityUntil > now ? curse.immunityUntil : null;
  return <div aria-live="polite" aria-relevant="additions">
    {(active || safe || immunity) && <section aria-label="Efek kartu tim">
      {active && <p>{curseCardNames[active.cardType]} · {restriction} · <span aria-live="off">{duration(active.expiresAt - now)}</span> tersisa.</p>}
      {safe && <p>Safe Passage · Terlindung dari Curse · <span aria-live="off">{duration(safe - now)}</span> tersisa.</p>}
      {immunity && <p>Kebal terhadap Curse baru · <span aria-live="off">{duration(immunity - now)}</span> tersisa.</p>}
    </section>}
  </div>;
}

export function CurseCardForm({ cardType, instanceId, curse, hand, cardName, enabled, now, onPlay, onCancel }: {
  cardType: CurseInteraction;
  instanceId: string;
  curse: ClaimTeamCurseView;
  hand: ClaimTeamCardInstance[];
  cardName: (type: ClaimTeamCardInstance["cardType"]) => string;
  enabled: boolean;
  now: number;
  onPlay: (selection: ClaimTeamCurseSelection) => void;
  onCancel: () => void;
}) {
  const [targetId, selectTarget] = useState("");
  const [sacrificeId, selectSacrifice] = useState("");
  const attacking = cardType === "fragile-shield" || cardType === "silent-hand";
  const silenced = curse.active?.cardType === "silent-hand" && curse.active.expiresAt > now;
  const sacrifices = attacking ? hand.filter(card => card.instanceId !== instanceId && card.cardType !== "sacrifice-master") : [];
  const target = curse.targets.find(team => team.teamId === targetId && team.eligible);
  const paid = sacrifices.some(card => card.instanceId === sacrificeId);
  const counterAllowed = Boolean(curse.active && curse.active.expiresAt > now);
  const valid = attacking ? Boolean(target && paid && !silenced) : cardType === "counter" ? counterAllowed : curse.canUseSafePassage;
  const title = curseCardNames[cardType];

  function confirm() {
    if (!valid) return;
    if (attacking && target) onPlay({ instanceId, cardType, targetTeamId: target.teamId, sacrificeId });
    if (!attacking) onPlay({ instanceId, cardType });
  }

  return <section class="tabletop-place" aria-label={`Aktivasi ${title}`}>
    <h3>{title}</h3>
    {attacking && <>
      <p>{cardType === "silent-hand" ? "Cegah tim lawan menggunakan Curse baru selama 5 menit."
        : "Blokir penggunaan Shield baru oleh tim lawan selama 5 menit."} Gunakan {title} dan buang 1 kartu tambahan.</p>
      {silenced && <p>Silent Hand memblokir penggunaan Curse baru oleh timmu.</p>}
      <div class="tabletop-actions" aria-label={`Target ${title}`}>
        {curse.targets.map(team => <button key={team.teamId} type="button" class="secondary"
          aria-pressed={target?.teamId === team.teamId} disabled={!enabled || silenced || !team.eligible}
          onClick={() => selectTarget(team.teamId)}>{teamName(team.teamId)}{!team.eligible && " · Terlindung"}</button>)}
      </div>
      {sacrifices.length ? <div class="tabletop-actions" aria-label="Kartu tambahan untuk dibuang">
        {sacrifices.map(card => <button key={card.instanceId} type="button" class="secondary" disabled={!enabled || silenced}
          aria-pressed={card.instanceId === sacrificeId} onClick={() => selectSacrifice(card.instanceId)}>
          {cardName(card.cardType)}
        </button>)}
      </div> : <p>Tim memerlukan 1 kartu tambahan yang bisa dibuang.</p>}
    </>}
    {cardType === "counter" && <p>Gunakan 1 Counter untuk mengakhiri Curse aktif. Masa kebal tetap berlaku.
      {!counterAllowed && " Tim tidak sedang terkena Curse."}</p>}
    {cardType === "safe-passage" && <p>Gunakan 1 Safe Passage untuk mencegah Curse selama 5 menit.
      {!curse.canUseSafePassage && " Tim masih terkena Curse atau sedang terlindung."}</p>}
    <div class="tabletop-actions tabletop-reward-actions">
      <button type="button" class="primary" disabled={!enabled || !valid} onClick={confirm}>Gunakan {title}</button>
      <button type="button" class="secondary" disabled={!enabled} onClick={onCancel}>Batal</button>
    </div>
  </section>;
}
