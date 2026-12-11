import { useContext, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ClaimTeamCardInstance, ClaimTeamCurseSelection, ClaimTeamCurseView } from "@kelana-ria/contracts";
import { animatePop } from "../game-motion";
import { ClaimTeamNames } from "./claim-team-names";

type CurseInteraction = ClaimTeamCurseSelection["cardType"];

const curseCardNames = {
  "broken-signal": "Broken Signal", "empty-pocket": "Empty Pocket", fog: "Fog", memory: "Memory", "open-hand": "Open Hand", "fragile-shield": "Fragile Shield", "silent-hand": "Silent Hand", detour: "Detour", counter: "Counter", "safe-passage": "Safe Passage",
};

const restrictions = {
  "broken-signal": "Espionage baru tidak dapat digunakan",
  "empty-pocket": "Hadiah penemuan berikutnya dibatasi maksimal simpan 1 kartu",
  fog: "Identitas pemilik landmark disembunyikan",
  memory: "Upaya dan hadiah landmark yang belum ditemukan disembunyikan",
  "open-hand": "Jenis dan jumlah kartu tim terlihat oleh tim lawan",
  "fragile-shield": "Shield tidak dapat digunakan",
  "silent-hand": "Curse baru tidak dapat digunakan",
};

const attackDescriptions = {
  "broken-signal": "Cegah tim lawan menggunakan Espionage baru selama 5 menit.",
  "empty-pocket": "Batasi tim lawan agar hanya bisa menyimpan maksimal 1 kartu pada hadiah penemuan berikutnya (maksimal 10 menit).",
  fog: "Sembunyikan identitas pemilik landmark dari tim lawan selama 8 menit.",
  memory: "Sembunyikan upaya dan hadiah untuk landmark yang belum ditemukan tim lawan selama 6 menit.",
  "open-hand": "Tampilkan jenis dan jumlah kartu yang dipegang tim target kepada semua tim lawannya selama 4 menit.",
  "fragile-shield": "Blokir penggunaan Shield baru oleh tim lawan selama 5 menit.",
  "silent-hand": "Cegah tim lawan menggunakan Curse baru selama 5 menit.",
  detour: "Blokir tantangan baru di satu landmark sampai tim lawan berhasil di landmark lain atau 5 menit berlalu.",
};

export function isCurseInteractionCard(type: ClaimTeamCardInstance["cardType"]): type is CurseInteraction {
  return Object.hasOwn(curseCardNames, type);
}

export function CurseStatus({ curse, now, duration, name, counter, onCards }: {
  counter?: boolean;
  onCards?: () => void;
  curse: ClaimTeamCurseView;
  now: number;
  duration: (ms: number) => string;
  name: (id: string) => string;
}) {
  const active = curse.active && curse.active.expiresAt > now ? curse.active : null;
  const restriction = active?.cardType === "detour" ? `Tantangan baru di ${name(active.landmarkId)} diblokir`
    : active && restrictions[active.cardType];
  const safe = curse.safePassageUntil !== null && curse.safePassageUntil > now ? curse.safePassageUntil : null;
  const immunity = curse.immunityUntil !== null && curse.immunityUntil > now ? curse.immunityUntil : null;
  return <div aria-live="polite" aria-relevant="additions">
    {(active || safe || immunity) && <section class="tabletop-effects" aria-label="Efek kartu tim">
      <div class="kr-cond-bar">
        {active && <span class="kr-cond-chip" data-augmented-ui="tr-clip bl-clip border inlay">ϟ {curseCardNames[active.cardType]}</span>}
        {safe && <span class="kr-cond-chip kr-cond-chip--safe" data-augmented-ui="tr-clip bl-clip border inlay">⬟ Safe Passage</span>}
        {immunity && <span class="kr-cond-chip kr-cond-chip--immunity" data-augmented-ui="tr-clip bl-clip border inlay"
          role="img" aria-label="Kebal Curse" title={`Kebal Curse · ${duration(immunity - now)} tersisa`}>
          <span aria-hidden="true">⬟</span>
        </span>}
      </div>
      {active && <p>{curseCardNames[active.cardType]} · {restriction} · <span aria-live="off">{duration(active.expiresAt - now)}</span> tersisa.</p>}
      {active && <details class="city-curse" key={active.expiresAt} data-effect={active.cardType}>
        <summary>Hadapi {curseCardNames[active.cardType]}</summary>
        <p>{counter ? "Tim punya Counter. Kapten dapat memainkannya di Kartu."
          : "Belum ada Counter di tangan tim. Pantau waktu efek dan hadiah berikutnya."}</p>
        {onCards && <button class="secondary" type="button" onClick={onCards}>Buka Kartu</button>}
      </details>}
      {safe && <p>Safe Passage · Terlindung dari Curse · <span aria-live="off">{duration(safe - now)}</span> tersisa.</p>}
    </section>}
  </div>;
}

export function CurseCardForm({ cardType, instanceId, curse, hand, cardName, name, enabled, now, onPlay, onCancel }: {
  cardType: CurseInteraction;
  instanceId: string;
  curse: ClaimTeamCurseView;
  hand: ClaimTeamCardInstance[];
  cardName: (type: ClaimTeamCardInstance["cardType"]) => string;
  name: (id: string) => string;
  enabled: boolean;
  now: number;
  onPlay: (selection: ClaimTeamCurseSelection) => void;
  onCancel: () => void;
}) {
  const teamName = useContext(ClaimTeamNames);
  const [targetId, selectTarget] = useState("");
  const [landmarkId, selectLandmark] = useState("");
  const [sacrificeIds, selectSacrifices] = useState<string[]>([]);
  const detour = cardType === "detour";
  const attacking = cardType !== "counter" && cardType !== "safe-passage";
  const cost = detour ? 2 : 1;
  const silenced = curse.active?.cardType === "silent-hand" && curse.active.expiresAt > now;
  const sacrifices = attacking ? hand.filter(card => card.instanceId !== instanceId) : [];
  const contribution = (card: ClaimTeamCardInstance) => card.cardType === "sacrifice-master" ? cost : 1;
  const canCoverCost = sacrifices.length >= cost || sacrifices.some(card => card.cardType === "sacrifice-master");
  const target = curse.targets.find(team => team.teamId === targetId && team.eligible);
  const landmarks = target?.detourLandmarkIds ?? [];
  const selectedSacrifices = sacrifices.filter(card => sacrificeIds.includes(card.instanceId));
  const paid = selectedSacrifices.map(card => card.instanceId);
  const selectedCost = selectedSacrifices.reduce((total, card) => total + contribution(card), 0);
  const usingMaster = selectedSacrifices.some(card => card.cardType === "sacrifice-master");
  const socketsRef = useRef<HTMLDivElement>(null);
  const prevSelectedCost = useRef(0);
  useLayoutEffect(() => {
    const prior = prevSelectedCost.current;
    prevSelectedCost.current = selectedCost;
    if (selectedCost > prior && socketsRef.current) {
      return animatePop(socketsRef.current, { fromScale: 0.96, preset: "tactile" });
    }
  }, [selectedCost]);
  const counterAllowed = Boolean(curse.active && curse.active.expiresAt > now);
  const valid = attacking ? Boolean(target && selectedCost === cost && !silenced && (!detour || landmarks.includes(landmarkId))) : cardType === "counter" ? counterAllowed : curse.canUseSafePassage;
  const title = curseCardNames[cardType];

  function confirm() {
    if (!valid) return;
    if (cardType === "counter" || cardType === "safe-passage") onPlay({ instanceId, cardType });
    else if (target) {
      const common = { instanceId, targetTeamId: target.teamId };
      if (cardType === "detour") onPlay({ ...common, cardType, landmarkId, sacrificeIds: paid });
      else onPlay({ ...common, cardType, sacrificeId: paid[0] });
    }
  }

  return <section class="tabletop-place" aria-label={`Aktivasi ${title}`}>
    <h3>{title}</h3>
    {attacking && <>
      <p>{attackDescriptions[cardType]} Gunakan {title} dan penuhi biaya {cost} slot kartu tambahan.</p>
      {silenced && <p>Silent Hand memblokir penggunaan Curse baru oleh timmu.</p>}
      <div class="tabletop-actions" role="group" aria-label={`Target ${title}`}>
        {curse.targets.map(team => {
          const available = team.eligible && (!detour || Boolean(team.detourLandmarkIds?.length));
          return <button key={team.teamId} type="button" class="secondary"
            aria-pressed={target?.teamId === team.teamId} disabled={!enabled || silenced || !available}
            onClick={() => { selectTarget(team.teamId); selectLandmark(""); }}>
            {teamName(team.teamId)}{!available && (detour ? " · Tidak tersedia" : " · Terlindung")}
          </button>;
        })}
      </div>
      {detour && target && <div class="tabletop-actions" role="group" aria-label="Landmark Detour">
        {landmarks.map(id => <button key={id} type="button" class="secondary" disabled={!enabled || silenced}
          aria-pressed={landmarkId === id} onClick={() => selectLandmark(id)}>{name(id)}</button>)}
      </div>}
      {canCoverCost ? <>
        <p>{selectedCost} dari {cost} slot biaya tambahan dipenuhi.</p>
        <div ref={socketsRef} class="kr-sacrifice-sockets" aria-hidden="true">
          {usingMaster ? (
            <span class="kr-sacrifice-socket kr-sacrifice-socket--master" data-augmented-ui="tl-clip br-clip border inlay" data-filled="true">
              ✦ Sacrifice Master · Menutup {cost} slot
            </span>
          ) : (
            Array.from({ length: cost }).map((_, idx) => {
              const filled = selectedSacrifices[idx];
              return (
                <span key={idx} class="kr-sacrifice-socket" data-augmented-ui="tl-scoop tr-scoop bl-scoop br-scoop border inlay"
                  data-filled={Boolean(filled) || undefined}>
                  {filled ? `✓ ${cardName(filled.cardType)}` : `Slot ${idx + 1} kosong`}
                </span>
              );
            })
          )}
        </div>
        <div class="tabletop-actions" role="group" aria-label="Kartu tambahan untuk dibuang">
          {sacrifices.map(card => {
            const selected = paid.includes(card.instanceId);
            return <button key={card.instanceId} type="button" class="secondary"
              disabled={!enabled || silenced || (detour && selectedCost + contribution(card) > cost && !selected)}
              aria-pressed={selected} onClick={() => selectSacrifices(selected ? paid.filter(id => id !== card.instanceId)
                : detour ? [...paid, card.instanceId] : [card.instanceId])}>
              {cardName(card.cardType)}{card.cardType === "sacrifice-master" && ` · Menutup ${cost} slot`}
            </button>;
          })}
        </div>
      </> : <p>Tim memerlukan {cost} kartu tambahan yang bisa dibuang.</p>}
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
