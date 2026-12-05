import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { CLAIM_TEAM_HAND_CAP, type ClaimTeamCardInstance, type ClaimTeamRewardOffer } from "@kelana-ria/contracts";
import { cardNames, TabletopCardFace } from "../claim/TabletopCardFace";
import { animatePop } from "../game-motion";
import { RewardDrawCard } from "../ui/RewardDrawCard";
import { RollingNumber } from "../ui/RollingNumber";
import "./experience-cards.css";

type PendingOffer = Extract<ClaimTeamRewardOffer, { status: "pending" }>;

function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
}

function Offer({ offer, hand, location, now, pending, visible, deal, onPresented, onSettle }: {
  offer: PendingOffer; hand: ClaimTeamCardInstance[]; location: string; now: number; pending: boolean; visible: boolean;
  deal: boolean; onPresented(): void; onSettle(keep: string[], replace: string[]): void;
}) {
  const [keep, setKeep] = useState<string[]>([]);
  const [replacement, setReplacement] = useState<string[]>([]);
  const remaining = Math.max(0, Math.ceil((offer.expiresAt - now) / 1000));
  const needed = Math.max(0, hand.length + keep.length - CLAIM_TEAM_HAND_CAP);
  const replace = replacement.filter(id => hand.some(card => card.instanceId === id)).slice(0, needed);
  const disabled = pending || remaining === 0;
  return <section class="exp-card-panel" aria-label={`Hadiah ${location}`}>
    <div class="exp-card-heading"><h3 tabIndex={-1}>Hadiah {location}</h3><strong><RollingNumber value={remaining} suffix=" dtk" trend={-1} /></strong></div>
    <p>{offer.drawCount} kartu tersedia · Simpan hingga {offer.keepLimit}</p>
    <div class="exp-card-grid" role="group" aria-label="Kartu yang ditawarkan">
      {visible && offer.cards.map((card, index) => {
        const selected = keep.includes(card.instanceId);
        return <RewardDrawCard key={card.instanceId} deal={deal ? offer.id : null} index={index} selected={selected}
          sourcePanel="cards" onPresented={onPresented} skipOnIntent>
          <button class="exp-card" type="button" aria-label={cardNames[card.cardType]}
            disabled={disabled || (!selected && keep.length >= offer.keepLimit)} aria-pressed={selected}
            onClick={() => {
              const next = toggle(keep, card.instanceId);
              setKeep(next);
              setReplacement(replace.slice(0, Math.max(0, hand.length + next.length - CLAIM_TEAM_HAND_CAP)));
            }}><TabletopCardFace type={card.cardType} /></button>
        </RewardDrawCard>;
      })}
    </div>
    <p>{keep.length} dari {offer.keepLimit} pilihan simpan.</p>
    {needed > 0 && <>
      <p>Ganti {needed} kartu tim agar inventaris tetap muat.</p>
      <div class="exp-card-actions" role="group" aria-label="Kartu untuk diganti">
        {hand.map(card => <button key={card.instanceId} type="button" class="exp-card-quiet"
          aria-pressed={replace.includes(card.instanceId)} disabled={disabled || (replace.length === needed && !replace.includes(card.instanceId))}
          onClick={() => setReplacement(toggle(replace, card.instanceId))}>{cardNames[card.cardType]}</button>)}
      </div>
    </>}
    <button class="exp-primary" type="button" disabled={disabled || !keep.length || replace.length !== needed}
      onClick={() => onSettle(keep, replace)}>Simpan pilihan</button>
    <button class="exp-card-quiet" type="button" disabled={disabled} onClick={() => onSettle([], [])}>Lewati hadiah</button>
    {pending && <p role="status">Menunggu konfirmasi hadiah…</p>}
  </section>;
}

export function ExperienceCards({ hand, offer, now, visible, location, pending, deal, canShield, feedback, onPresented, onSettle, onShield }: {
  hand: ClaimTeamCardInstance[];
  offer?: ClaimTeamRewardOffer;
  now: number;
  visible: boolean;
  location: string;
  pending?: "reward" | "shield";
  deal: boolean;
  canShield: boolean;
  feedback?: { text: string; tone: "error" | "confirmed" };
  onPresented(): void;
  onSettle(keep: string[], replace: string[]): void;
  onShield(id: string): void;
}) {
  const [inspected, inspect] = useState<string>();
  const [target, chooseTarget] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const inventory = useRef<HTMLHeadingElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const active = hand.find(card => card.instanceId === inspected);
  const handList = useRef<HTMLUListElement>(null);
  const before = useRef(offer?.status);
  useLayoutEffect(() => {
    if (!visible) {
      lastFocus.current = null;
      return;
    }
    const remember = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement && target !== document.body) {
        lastFocus.current = area.current?.contains(target) ? target : null;
      }
    };
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, [visible]);
  useLayoutEffect(() => {
    const priorFocus = lastFocus.current;
    if (!visible || pending || !priorFocus || document.activeElement !== document.body) return;
    const target = priorFocus.isConnected && !priorFocus.matches(":disabled") ? priorFocus
      : heading.current ?? area.current?.querySelector<HTMLHeadingElement>(".exp-card-panel h3") ?? inventory.current;
    target?.focus();
  }, [pending, offer?.status, visible]);
  useLayoutEffect(() => {
    const prior = before.current;
    before.current = offer?.status;
    if (visible && prior === "pending" && offer?.status === "confirmed") {
      return animatePop(handList.current, { fromScale: 0.95, preset: "tactile" });
    }
  }, [offer?.status, visible]);
  useLayoutEffect(() => {
    if (!visible) return;
    if (active) heading.current?.focus();
    else if (inspected) {
      if (document.activeElement === document.body) inventory.current?.focus();
      inspect(undefined);
    }
  }, [active?.instanceId, inspected, visible]);

  function close() {
    inspect(undefined);
    chooseTarget(false);
    requestAnimationFrame(() => (opener.current?.isConnected ? opener.current : inventory.current)?.focus());
  }

  return <div class="exp-card-experience" ref={area}>
    {feedback && <p class="exp-card-feedback" data-tone={feedback.tone} role={feedback.tone === "error" ? "alert" : "status"}>{feedback.text}</p>}
    {offer?.status === "pending" && <Offer key={offer.id} offer={offer} hand={hand} location={location} now={now}
      pending={Boolean(pending)} visible={visible} deal={deal} onPresented={onPresented} onSettle={onSettle} />}
    {offer?.status === "expired" && <p role="status">Waktu hadiah habis. Penemuan tetap tercatat.</p>}
    {offer?.status === "declined" && <p role="status">Hadiah dilewati. Penemuan tetap tercatat.</p>}
    {active && <section class="exp-card-panel" aria-label={`Periksa ${cardNames[active.cardType]}`} onKeyDown={event => {
      if (event.key === "Escape" && !pending) close();
    }}>
      <h3 ref={heading} tabIndex={-1}>{cardNames[active.cardType]}</h3>
      <div class="exp-card-inspect"><TabletopCardFace type={active.cardType} /></div>
      {active.cardType === "shield" && <>
        <p>Gunakan 1 Shield untuk menambah 2 menit perlindungan aktif. Tim harus berada di landmark yang dikuasai.</p>
        {canShield ? <button class="exp-card-quiet" type="button" aria-pressed={target} disabled={Boolean(pending)}
          onClick={() => chooseTarget(true)}>{location}</button> : <p>Perlindungan aktif tidak tersedia.</p>}
        <button class="exp-primary" type="button" disabled={!target || !canShield || Boolean(pending)}
          onClick={() => onShield(active.instanceId)}>Gunakan 1 Shield</button>
        {pending === "shield" && <p role="status">Menunggu konfirmasi Shield…</p>}
      </>}
      <button class="exp-card-quiet" type="button" disabled={Boolean(pending)} onClick={close}>Kembali ke kartu</button>
    </section>}
    <div class="exp-card-heading"><h3 ref={inventory} tabIndex={-1}>Inventaris tim</h3><strong><RollingNumber value={hand.length} />/{CLAIM_TEAM_HAND_CAP}</strong></div>
    {hand.length === 0 ? <p>Belum ada kartu di tangan.</p> : <ul ref={handList} class="exp-card-grid exp-card-hand" role="list" aria-label="Inventaris tim">
      {hand.map(card => <li key={card.instanceId}>
        <button class="exp-card" type="button" aria-label={`Periksa ${cardNames[card.cardType]}`} aria-pressed={active?.instanceId === card.instanceId}
          disabled={Boolean(pending)} onClick={event => {
            opener.current = event.currentTarget;
            chooseTarget(false);
            inspect(card.instanceId);
          }}><TabletopCardFace type={card.cardType} /></button>
      </li>)}
    </ul>}
  </div>;
}
