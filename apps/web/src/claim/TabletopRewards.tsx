import { useContext, useLayoutEffect, useRef, useState } from "preact/hooks";
import { CLAIM_TEAM_HAND_CAP, type ClaimTeamCardType, type ClaimTeamChallengeView, type ClaimTeamCurseSelection, type ClaimTeamEspionageSelection, type ClaimTeamFilteringCard, type ClaimTeamFilteringSelection, type ClaimTeamRewardOffer } from "@kelana-ria/contracts";
import { animateLightSweep, animatePop, animateSheetIn } from "../game-motion";
import { RewardDrawCard } from "../ui/RewardDrawCard";
import { ClaimTeamNames } from "./claim-team-names";
import { cardNames, TabletopCardFace } from "./TabletopCardFace";
import { CurseCardForm, isCurseInteractionCard } from "./TabletopCurseCards";

const outcomes: Record<Exclude<ClaimTeamRewardOffer["status"], "pending">, string> = {
  confirmed: "Kartu disimpan",
  declined: "Hadiah dilewati",
  expired: "Waktu hadiah habis",
  "game-ended": "Hadiah ditutup saat permainan berakhir",
  empty: "Tidak ada kartu yang tersedia",
};

const espionageInstructions = {
  undercover: "Gunakan 1 Undercover untuk menyembunyikan indikator tantangan aktif tim dari lawan selama 5 menit.",
  decoy: "Gunakan 1 Decoy untuk menampilkan satu indikator tantangan palsu kepada tim lawan selama 3 menit.",
  "double-agent": "Gunakan 1 Double Agent untuk memeriksa apakah satu tim lawan memegang jenis kartu yang kamu pilih saat ini.",
  stakeout: "Gunakan 1 Stakeout untuk mendapat satu kabar aktivitas lawan yang baru terlihat di landmark dalam 15 menit.",
  wiretap: "Gunakan 1 Wiretap untuk memantau kartu yang digunakan satu tim lawan selama 10 menit.",
};

function isEspionage(type: ClaimTeamCardType): type is ClaimTeamEspionageSelection["cardType"] {
  return Object.hasOwn(espionageInstructions, type);
}

function isFiltering(type: ClaimTeamCardType): type is ClaimTeamFilteringCard {
  return type === "fortune" || type === "trade-off";
}

const isPlayable = (type: ClaimTeamCardType) =>
  type === "shield" || type === "second-chance" || type === "extra-draw" || type === "recycle" || isFiltering(type) || isEspionage(type) || isCurseInteractionCard(type);

type Selection = { keep: string[]; replace: string[] };
const emptySelection: Selection = { keep: [], replace: [] };

function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
}

export function TabletopRewards({ team, now, name, duration, enabled, visible, restored, source, publicMode,
  onResolve, onShield, onSecondChance, onCurseCard, onEspionageCard, onExtraDraw, onRecycle, onFilteringCard }: {
  publicMode?: boolean;
  team: ClaimTeamChallengeView;
  now: number;
  name: (id: string) => string;
  duration: (ms: number) => string;
  enabled: boolean;
  visible: boolean;
  restored: boolean;
  source: HTMLElement | null;
  onShield: (instanceId: string, landmarkId: string, expectedProtectedUntil: number) => Promise<boolean | undefined>;
  onSecondChance: (instanceId: string, landmarkId: string, expectedCooldownUntil: number) => Promise<boolean | undefined>;
  onExtraDraw: (instanceId: string) => Promise<boolean | undefined>;
  onRecycle: (instanceId: string, targetInstanceId: string) => Promise<boolean | undefined>;
  onFilteringCard: (selection: ClaimTeamFilteringSelection) => Promise<boolean | undefined>;
  onEspionageCard: (selection: ClaimTeamEspionageSelection) => Promise<boolean | undefined>;
  onCurseCard: (selection: ClaimTeamCurseSelection) => Promise<boolean | undefined>;
  onResolve: (offerId: string, keep: string[], replace: string[]) => Promise<boolean | undefined>;
}) {
  const teamName = useContext(ClaimTeamNames);
  const { rewardOffers, hand } = team;
  const presented = useRef<Set<string> | null>(null);
  if (!presented.current) presented.current = new Set(rewardOffers.map(offer => offer.id));
  const priorOffers = useRef(rewardOffers);
  const handTitle = useRef<HTMLHeadingElement>(null);
  const offerHeading = useRef<HTMLHeadingElement>(null);
  const handList = useRef<HTMLUListElement>(null);
  const resolvedOffers = useRef<HTMLUListElement>(null);
  const cardArea = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const inspection = useRef<HTMLDivElement>(null);
  const returnCard = useRef<string | undefined>(undefined);
  const lastCardFocus = useRef<{ node: HTMLElement; inInspection: boolean; inOffer: boolean } | null>(null);
  const wasEnabled = useRef(enabled);
  const [playedId, selectCard] = useState<string>();
  const [shieldTarget, chooseShieldTarget] = useState<{ id: string; protectedUntil: number }>();
  const [cooldownTarget, chooseCooldownTarget] = useState<{ id: string; until: number }>();
  const [recycleTargetId, chooseRecycleTarget] = useState<string>();
  const [filteringSacrificeId, chooseFilteringSacrifice] = useState<string>();
  const [espionageTargetId, chooseEspionageTarget] = useState<string>();
  const [queriedCardType, chooseQueriedCardType] = useState<ClaimTeamCardType>();
  const [cardFeedback, setCardFeedback] = useState("");
  const played = hand.find(card => card.instanceId === playedId);
  const filtering = played && isFiltering(played.cardType) ? { ...played, cardType: played.cardType } : undefined;
  const filteringSacrifices = filtering?.cardType === "trade-off"
    ? hand.filter(card => card.instanceId !== filtering.instanceId && card.cardType !== "sacrifice-master")
    : [];
  const filteringSacrifice = filteringSacrifices.find(card => card.instanceId === filteringSacrificeId);
  const offerTitle = (item: ClaimTeamRewardOffer) =>
    item.source === "fortune" || item.source === "trade-off"
      ? cardNames[item.source]
      : item.landmarkId ? name(item.landmarkId) : "Hadiah";
  const shieldUnavailable = played?.cardType === "shield" && team.ownershipPolicy === "first-claim";
  const shield = played?.cardType === "shield" && !shieldUnavailable ? played : undefined;
  const eligibleTargets = team.landmarks.flatMap(point =>
    point.canRequestShield && point.ownership.status === "protected" && point.ownership.protectedUntil > now
      ? [{ id: point.id, name: point.name, protectedUntil: point.ownership.protectedUntil }] : []);
  const target = eligibleTargets.find(point => shieldTarget?.id === point.id && shieldTarget.protectedUntil === point.protectedUntil);
  const secondChance = played?.cardType === "second-chance" ? played : undefined;
  const eligibleCooldowns = team.landmarks.flatMap(point =>
    point.canRequestSecondChance && point.cooldown && point.cooldown.until > now
      ? [{ id: point.id, name: point.name, until: point.cooldown.until }] : []);
  const cooldown = eligibleCooldowns.find(point => cooldownTarget?.id === point.id && cooldownTarget.until === point.until);
  const extraDraw = played?.cardType === "extra-draw" ? played : undefined;
  const recycle = played?.cardType === "recycle" ? played : undefined;
  const recyclableCards = team.recyclableCards;
  const recycleTarget = recyclableCards.find(card => card.instanceId === recycleTargetId);
  const recycleCounts = new Map<ClaimTeamCardType, number>();
  for (const card of recyclableCards) recycleCounts.set(card.cardType, (recycleCounts.get(card.cardType) ?? 0) + 1);
  const recycleSeen = new Map<ClaimTeamCardType, number>();
  const recycleOptions = recyclableCards.map(card => {
    const index = (recycleSeen.get(card.cardType) ?? 0) + 1;
    recycleSeen.set(card.cardType, index);
    return {
      ...card,
      label: (recycleCounts.get(card.cardType) ?? 0) > 1 ? `${cardNames[card.cardType]} #${index}` : cardNames[card.cardType],
    };
  });
  const espionage = played && isEspionage(played.cardType) ? { ...played, cardType: played.cardType } : undefined;
  const espionageType = espionage?.cardType;
  const usesLandmark = espionageType === "decoy" || espionageType === "stakeout";
  const usesOpponent = espionageType === "double-agent" || espionageType === "wiretap";
  const activeUntil = espionageType === "undercover" ? team.undercoverUntil
    : espionageType === "wiretap" ? team.wiretap?.expiresAt
    : usesLandmark ? team[espionageType]?.expiresAt : null;
  const espionageActive = (activeUntil ?? 0) > now;
  const espionageTargets = usesLandmark ? team.landmarks.filter(point => espionageType === "stakeout" || point.canRequestDecoy) : [];
  const espionageTarget = espionageTargets.find(point => point.id === espionageTargetId);
  const opponents = team.standings.filter(standing => standing.teamId !== team.teamId);
  const opponent = opponents.find(standing => standing.teamId === espionageTargetId);
  const doubleAgent = team.doubleAgentResult;
  const doubleAgentSweep = useRef<HTMLSpanElement>(null);
  const doubleAgentKey = doubleAgent ? `${doubleAgent.targetTeamId}:${doubleAgent.cardType}:${doubleAgent.held}` : undefined;
  const lastDoubleAgentKey = useRef<string | undefined>(doubleAgentKey);
  useLayoutEffect(() => {
    if (!doubleAgentKey || restored || !visible) {
      lastDoubleAgentKey.current = doubleAgentKey;
      return;
    }
    if (doubleAgentKey !== lastDoubleAgentKey.current) {
      lastDoubleAgentKey.current = doubleAgentKey;
      return animateLightSweep(doubleAgentSweep.current, { delay: 0.05, duration: 0.62 });
    }
  }, [doubleAgentKey, restored, visible]);
  const emptyPocketActive = team.curse.active?.cardType === "empty-pocket" && team.curse.active.expiresAt > now;
  const signalBlocked = team.curse.active?.cardType === "broken-signal" && team.curse.active.expiresAt > now;
  const [selectedId, select] = useState<string>();
  const [selections, setSelections] = useState<Record<string, Selection>>({});
  const pending = rewardOffers.filter(offer => offer.status === "pending");
  const offer = pending.find(offer => offer.id === selectedId) ?? pending[0];
  const selection = offer ? selections[offer.id] ?? emptySelection : emptySelection;
  const keep = offer?.status === "pending"
    ? selection.keep.filter(id => offer.cards.some(card => card.instanceId === id)) : [];
  const keepLimit = offer ? Math.min(offer.keepLimit, offer.drawCount) : 0;
  const needed = Math.max(0, hand.length + keep.length - CLAIM_TEAM_HAND_CAP);
  const replace = selection.replace.filter(id => hand.some(card => card.instanceId === id)).slice(0, needed);
  const expired = Boolean(offer && now >= offer.expiresAt);
  const canChoose = enabled && !expired;
  const closed = rewardOffers.filter(offer => offer.status !== "pending").sort((a, b) => b.resolvedAt - a.resolvedAt);
  const deal = !restored && offer && !presented.current.has(offer.id) ? offer.id : null;
  const inspectId = played?.instanceId;
  const canActivate = played && isPlayable(played.cardType) && team.isCaptain && !team.ended && !shieldUnavailable;

  useLayoutEffect(() => {
    if (cardFeedback) return animatePop(feedback.current, { fromScale: 0.98, preset: "snappy" });
  }, [cardFeedback]);

  useLayoutEffect(() => {
    if (!visible) {
      lastCardFocus.current = null;
      return;
    }
    const remember = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement && cardArea.current?.contains(target)) {
        lastCardFocus.current = {
          node: target,
          inInspection: Boolean(inspection.current?.contains(target)),
          inOffer: Boolean(target.closest(".tabletop-offer")),
        };
      } else if (target !== document.body) lastCardFocus.current = null;
    };
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, [visible]);

  useLayoutEffect(() => {
    const focused = lastCardFocus.current;
    if (!wasEnabled.current && enabled && visible && document.activeElement === document.body && focused) {
      if (focused.node.isConnected && !focused.node.matches(":disabled")) focused.node.focus();
      else if (focused.inInspection) inspection.current?.querySelector("h3")?.focus();
      else (offerHeading.current ?? handTitle.current)?.focus();
    }
    wasEnabled.current = enabled;
  }, [enabled, visible]);

  useLayoutEffect(() => {
    const focused = lastCardFocus.current;
    if (visible && enabled && focused?.inOffer && document.activeElement === document.body &&
      (expired || !focused.node.isConnected)) {
      (offerHeading.current ?? resolvedOffers.current ?? handTitle.current)?.focus();
    }
  }, [expired, offer?.id, visible]);

  useLayoutEffect(() => {
    if (!visible) return;
    if (inspectId) {
      returnCard.current = inspectId;
      const heading = inspection.current?.querySelector("h3");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
      return animateSheetIn(inspection.current, { offsetY: 8, preset: "snappy" });
    } else if (returnCard.current) {
      if (lastCardFocus.current?.inInspection) {
        const button = handList.current?.querySelector<HTMLButtonElement>(`button[data-instance="${CSS.escape(returnCard.current)}"]:enabled`);
        (button ?? handTitle.current)?.focus();
      }
      returnCard.current = undefined;
    }
  }, [inspectId, visible]);

  useLayoutEffect(() => {
    if (restored) for (const item of rewardOffers) presented.current?.add(item.id);
    const previous = priorOffers.current;
    priorOffers.current = rewardOffers;
    if (!visible || restored || previous === rewardOffers) return;
    const kept = previous.flatMap(item => item.status === "pending" &&
      rewardOffers.some(next => next.id === item.id && next.status === "confirmed") ? item.cards : []);
    const stops = kept.map(card => {
      const target = handList.current?.querySelector<HTMLElement>(`li[data-instance="${CSS.escape(card.instanceId)}"]`);
      return animatePop(target, { fromScale: 0.92, preset: "tactile" });
    });
    return () => { for (const stop of stops) stop(); };
  }, [rewardOffers, restored, visible]);

  function change(id: string, next: Selection) {
    setSelections(previous => ({ ...previous, [id]: next }));
  }

  async function settle(origin: HTMLButtonElement, offerId: string, keepIds: string[], replaceIds: string[]) {
    if (!await onResolve(offerId, keepIds, replaceIds)) return;
    const target = keepIds.length ? handTitle.current : resolvedOffers.current;
    if (lastCardFocus.current?.node === origin && target?.getClientRects().length) target.focus();
  }

  return <div ref={cardArea}>
    <h2>Kartu tim</h2>
    {team.extraDrawPending && <p role="status">Extra Draw aktif untuk penemuan berikutnya.</p>}
    {doubleAgent && <div class="kr-dossier-scan" data-augmented-ui="tr-clip bl-clip border inlay" role="status">
      <span ref={doubleAgentSweep} class="kr-light-sweep" aria-hidden="true" />
      <p style={{ margin: 0 }}>Double Agent · {teamName(doubleAgent.targetTeamId)} memegang {cardNames[doubleAgent.cardType]} saat diperiksa?
        {" "}<strong>{doubleAgent.held ? "Ya" : "Tidak"}</strong>.</p>
    </div>}
    {team.wiretap && team.wiretap.expiresAt > now && <p role="status">Wiretap aktif · {teamName(team.wiretap.targetTeamId)} · {duration(team.wiretap.expiresAt - now)} tersisa.</p>}
    {team.wiretapEvents.length > 0 && <section class="kr-intercept-card" data-augmented-ui="l-clip-y r-clip-y border inlay" aria-label="Intel Wiretap">
      <h3>Intel Wiretap</h3>
      <ul class="tabletop-standings">
        {team.wiretapEvents.map(event => <li key={event.sequence}>
          {teamName(event.activatingTeamId)} menggunakan {cardNames[event.cardType]}
          {event.targetTeamId ? ` pada ${teamName(event.targetTeamId)}` : ""}
        </li>)}
      </ul>
    </section>}
    {!publicMode && <p>{hand.length} dari {CLAIM_TEAM_HAND_CAP} kartu.</p>}
    <section class="claim-player-rewards" aria-label="Penawaran hadiah">
    <h3>Penawaran hadiah</h3>
    {pending.length > 1 && <div class="tabletop-actions" role="group" aria-label="Pilih penawaran hadiah">
      {pending.map(item => <button type="button" class="secondary" key={item.id} aria-pressed={offer?.id === item.id}
        onClick={() => select(item.id)}>{offerTitle(item)} · <span>{duration(item.expiresAt - now)}</span></button>)}
    </div>}
    {!pending.length && <p>Belum ada penawaran aktif.</p>}
    {offer?.status === "pending" && <section class="tabletop-place tabletop-offer" aria-label={`Hadiah ${offerTitle(offer)}`}>
      <h3 ref={offerHeading} tabIndex={-1}>{offerTitle(offer)}</h3>
      {publicMode ? <div class="claim-player-offer-summary">
        <p>{offer.drawCount} kartu tersedia · Simpan hingga {keepLimit}</p>
        <time>{expired ? "Waktu hadiah habis" : `${duration(offer.expiresAt - now)} tersisa`}</time>
      </div> : <p>{expired ? "Waktu hadiah habis. Menunggu pembaruan ruang." :
        `${duration(offer.expiresAt - now)} tersisa · ${offer.drawCount} kartu tersedia · simpan hingga ${keepLimit}`}</p>}
      {offer.drawCount < offer.drawLimit && <p>Tarikan singkat · {offer.drawCount} dari {offer.drawLimit} kartu tersedia.</p>}
      {emptyPocketActive && <div class="kr-cond-bar">
        <span class="kr-cond-chip" data-augmented-ui="tr-clip bl-clip border inlay">ϟ Empty Pocket · Batas simpan 1 pada penemuan berikutnya</span>
      </div>}
      <div class="tabletop-card-grid" role="group" aria-label="Kartu yang ditawarkan">
        {visible && offer.cards.map((card, index) => {
          const selected = keep.includes(card.instanceId);
          const descriptionId = `tabletop-offered-${card.instanceId}`;
          return <RewardDrawCard key={card.instanceId} index={index} deal={deal} revealId={offer.id} selected={selected} sourcePanel="cards" source={source} skipOnIntent
            onPresented={() => presented.current?.add(offer.id)}>
            {publicMode && !team.isCaptain ? <div class="tabletop-card claim-player-offered-card">
              <TabletopCardFace type={card.cardType} />
            </div> : <button type="button" class="tabletop-card" aria-label={cardNames[card.cardType]} aria-describedby={`${descriptionId}-kind ${descriptionId}`}
              aria-pressed={selected} disabled={!canChoose || (keep.length >= keepLimit && !selected)}
              onClick={() => {
                const next = toggle(keep, card.instanceId);
                change(offer.id, { keep: next, replace: replace.slice(0, Math.max(0, hand.length + next.length - CLAIM_TEAM_HAND_CAP)) });
              }}><TabletopCardFace type={card.cardType} descriptionId={descriptionId} /></button>}
          </RewardDrawCard>;
        })}
      </div>
      {team.isCaptain && <p>{keep.length} dari {keepLimit} pilihan simpan.</p>}
      {needed > 0 && <>
        <p>Pilih {needed} kartu tim untuk diganti ({replace.length} dipilih).</p>
        <div class="tabletop-actions" aria-label="Kartu tim untuk diganti">
          {hand.map(card => <button type="button" class="secondary" key={card.instanceId}
            aria-pressed={replace.includes(card.instanceId)} disabled={!canChoose || (replace.length === needed && !replace.includes(card.instanceId))}
            onClick={() => change(offer.id, { keep, replace: toggle(replace, card.instanceId) })}>{cardNames[card.cardType]}</button>)}
        </div>
      </>}
      {team.isCaptain && <div class="tabletop-actions tabletop-reward-actions">
        <button type="button" class="primary" disabled={!canChoose || !keep.length || replace.length !== needed}
          onClick={event => void settle(event.currentTarget, offer.id, keep, replace)}>Simpan pilihan</button>
        <button type="button" class="secondary" disabled={!canChoose}
          onClick={event => void settle(event.currentTarget, offer.id, [], [])}>Lewati hadiah</button>
      </div>}
    </section>}
    </section>
    <section class="claim-player-hand" aria-label="Kartu di tangan">
    <header class="claim-player-hand-heading">
      <h3 ref={handTitle} tabIndex={-1}>Inventaris tim</h3>
      {publicMode && <p>{hand.length} dari {CLAIM_TEAM_HAND_CAP} kartu</p>}
    </header>
    {hand.length > 0 && <ul ref={handList} class="tabletop-card-grid tabletop-inventory" role="list" aria-label="Inventaris tim">
      {hand.map(card => {
        const playable = isPlayable(card.cardType) && team.isCaptain && !team.ended;
        const label = cardNames[card.cardType];
        const heading = card.cardType === "sacrifice-master" ? `${label} · Pembayaran Curse` : playable ? `Pilih ${label}` : label;
        const descriptionId = `tabletop-held-${card.instanceId}`;
        return <li key={card.instanceId} data-instance={card.instanceId}>
          <button type="button" class="tabletop-card" data-instance={card.instanceId} data-game-card-inspect
            aria-pressed={playedId === card.instanceId} aria-label={`${playable ? "Pilih" : "Rincian"} ${label}`}
            aria-describedby={`${descriptionId}-kind ${descriptionId}`} disabled={team.isCaptain && !team.ended && !enabled}
            onClick={() => {
              selectCard(card.instanceId);
              chooseShieldTarget(undefined);
              chooseCooldownTarget(undefined);
              chooseRecycleTarget(undefined);
              chooseFilteringSacrifice(undefined);
              chooseEspionageTarget(undefined);
              chooseQueriedCardType(undefined);
              setCardFeedback("");
            }}><TabletopCardFace type={card.cardType} heading={heading} descriptionId={descriptionId} /></button>
        </li>;
      })}
    </ul>}
    {!hand.length && <p>Inventaris masih kosong.</p>}
    <div ref={inspection} class="tabletop-card-inspection" onKeyDown={event => {
      if (event.key === "Escape" && (enabled || !canActivate)) selectCard(undefined);
    }}>
    {played && !canActivate && <section class="tabletop-place" aria-label={`Rincian ${cardNames[played.cardType]}`}>
      <h3>{cardNames[played.cardType]}</h3>
      <TabletopCardFace type={played.cardType} />
      {shieldUnavailable && <p>Shield tidak tersedia untuk aturan klaim pertama.</p>}
      {played.cardType === "sacrifice-master" && <p>Gunakan kartu ini sebagai pembayaran saat mengaktifkan Curse lain.</p>}
      <button type="button" class="secondary" onClick={() => selectCard(undefined)}>Tutup rincian</button>
    </section>}
    {shield && team.isCaptain && !team.ended && <section class="tabletop-place" aria-label="Aktivasi Shield">
      <h3>Shield</h3>
      <p>Gunakan 1 Shield untuk menambah 2 menit pada perlindungan yang aktif, sekali per siklus kepemilikan. Tim harus berada di landmark.</p>
      {eligibleTargets.length > 0 ? <div class="tabletop-actions" aria-label="Target Shield">
        {eligibleTargets.map(point => <button type="button" class="secondary" key={point.id} disabled={!enabled}
          aria-pressed={target?.id === point.id} onClick={() => chooseShieldTarget(point)}>
          {point.name} · {duration(point.protectedUntil - now)} tersisa
        </button>)}
      </div> : <p>{team.curse.active?.cardType === "fragile-shield" ? "Fragile Shield memblokir penggunaan Shield." : "Tidak ada landmark yang memenuhi syarat saat ini."}</p>}
      <div class="tabletop-actions tabletop-reward-actions">
        <button type="button" class="primary" disabled={!enabled || !target} onClick={async () => {
          if (target && await onShield(shield.instanceId, target.id, target.protectedUntil)) {
            setCardFeedback(`Shield digunakan di ${target.name}. Perlindungan bertambah 2 menit.`);
            selectCard(undefined);
            chooseShieldTarget(undefined);
          }
        }}>Gunakan 1 Shield</button>
        <button type="button" class="secondary" disabled={!enabled}
          onClick={() => { selectCard(undefined); chooseShieldTarget(undefined); }}>Batal</button>
      </div>
    </section>}
    {secondChance && team.isCaptain && !team.ended && <section class="tabletop-place" aria-label="Aktivasi Second Chance">
      <h3>Second Chance</h3>
      <p>Gunakan 1 Second Chance untuk menghapus waktu tunggu percobaan ulang, sekali per landmark.</p>
      {eligibleCooldowns.length > 0 ? <div class="tabletop-actions" role="group" aria-label="Target Second Chance">
        {eligibleCooldowns.map(point => <button key={point.id} type="button" class="secondary" disabled={!enabled}
          aria-pressed={cooldown?.id === point.id} onClick={() => chooseCooldownTarget(point)}>
          {point.name} · {duration(point.until - now)} tersisa
        </button>)}
      </div> : <p>Tidak ada waktu tunggu yang dapat dihapus saat ini.</p>}
      <div class="tabletop-actions tabletop-reward-actions">
        <button type="button" class="primary" disabled={!enabled || !cooldown} onClick={async () => {
          if (cooldown && await onSecondChance(secondChance.instanceId, cooldown.id, cooldown.until)) {
            setCardFeedback(`Second Chance digunakan di ${cooldown.name}. Percobaan ulang tersedia.`);
            selectCard(undefined);
            chooseCooldownTarget(undefined);
          }
        }}>Gunakan 1 Second Chance</button>
        <button type="button" class="secondary" disabled={!enabled}
          onClick={() => { selectCard(undefined); chooseCooldownTarget(undefined); }}>Batal</button>
      </div>
    </section>}
    {extraDraw && team.isCaptain && !team.ended && <section class="tabletop-place" aria-label="Aktivasi Extra Draw">
      <h3>Extra Draw</h3>
      <p>Gunakan 1 Extra Draw untuk menambah 1 kartu pada penawaran dari penemuan berikutnya, hingga 4 kartu.
        Batas simpan tetap sama.</p>
      {team.extraDrawPending && <p>Extra Draw sudah aktif.</p>}
      <div class="tabletop-actions tabletop-reward-actions">
        <button type="button" class="primary" disabled={!enabled || team.extraDrawPending} onClick={async () => {
          if (await onExtraDraw(extraDraw.instanceId)) {
            setCardFeedback("Extra Draw digunakan.");
            selectCard(undefined);
          }
        }}>Gunakan 1 Extra Draw</button>
        <button type="button" class="secondary" disabled={!enabled} onClick={() => selectCard(undefined)}>Batal</button>
      </div>
    </section>}
    {recycle && team.isCaptain && !team.ended && <section class="tabletop-place" aria-label="Aktivasi Recycle">
      <h3>Recycle</h3>
      <p>Gunakan 1 Recycle untuk mengambil kembali 1 kartu Defense atau Espionage yang pernah dimainkan timmu dan masih ada di buangan.</p>
      {recycleOptions.length > 0 ? <div class="tabletop-actions" role="group" aria-label="Target Recycle">
        {recycleOptions.map(card => <button key={card.instanceId} type="button" class="secondary" disabled={!enabled}
          aria-pressed={recycleTarget?.instanceId === card.instanceId}
          onClick={() => chooseRecycleTarget(card.instanceId)}>{card.label}</button>)}
      </div> : <p>Belum ada kartu Defense atau Espionage yang dapat diambil kembali dari buangan tim.</p>}
      <div class="tabletop-actions tabletop-reward-actions">
        <button type="button" class="primary" disabled={!enabled || !recycleTarget} onClick={async () => {
          if (recycleTarget && await onRecycle(recycle.instanceId, recycleTarget.instanceId)) {
            setCardFeedback(`${cardNames[recycleTarget.cardType]} diambil kembali ke inventaris tim.`);
            selectCard(undefined);
            chooseRecycleTarget(undefined);
          }
        }}>Gunakan 1 Recycle</button>
        <button type="button" class="secondary" disabled={!enabled}
          onClick={() => { selectCard(undefined); chooseRecycleTarget(undefined); }}>Batal</button>
      </div>
    </section>}
    {filtering && team.isCaptain && !team.ended && <section class="tabletop-place" aria-label={`Aktivasi ${cardNames[filtering.cardType]}`}>
      <h3>{cardNames[filtering.cardType]}</h3>
      <p>{filtering.cardType === "fortune"
        ? "Gunakan 1 Fortune untuk membuka hingga 4 kartu dan menyimpan paling banyak 1. Berbagi batas 1 aktivasi filter per penemuan dengan Trade-off."
        : "Gunakan 1 Trade-off dan buang 1 kartu biasa lain (selain Sacrifice Master) untuk membuka hingga 3 kartu dan menyimpan hingga 2. Berbagi batas 1 aktivasi filter per penemuan dengan Fortune."}</p>
      {!team.filteringAvailable && <p role="status">Batas aktivasi filter sudah terpakai. Selesaikan penemuan landmark baru untuk memakai Fortune atau Trade-off lagi.</p>}
      {filtering.cardType === "trade-off" && team.filteringAvailable && (filteringSacrifices.length > 0
        ? <div class="tabletop-actions" role="group" aria-label="Kartu tambahan untuk Trade-off">
          {filteringSacrifices.map(card => <button key={card.instanceId} type="button" class="secondary" disabled={!enabled}
            aria-pressed={filteringSacrifice?.instanceId === card.instanceId}
            onClick={() => chooseFilteringSacrifice(card.instanceId)}>{cardNames[card.cardType]}</button>)}
        </div>
        : <p>Belum ada kartu biasa lain di inventaris tim untuk dibuang bersama Trade-off.</p>)}
      <div class="tabletop-actions tabletop-reward-actions">
        <button type="button" class="primary"
          disabled={!enabled || !team.filteringAvailable || (filtering.cardType === "trade-off" && !filteringSacrifice)}
          onClick={async () => {
            const selection: ClaimTeamFilteringSelection | undefined = filtering.cardType === "fortune"
              ? { instanceId: filtering.instanceId, cardType: "fortune" }
              : filteringSacrifice ? { instanceId: filtering.instanceId, cardType: "trade-off", sacrificeId: filteringSacrifice.instanceId } : undefined;
            if (selection && await onFilteringCard(selection)) {
              setCardFeedback(`${cardNames[filtering.cardType]} digunakan.`);
              selectCard(undefined);
              chooseFilteringSacrifice(undefined);
            }
          }}>Gunakan 1 {cardNames[filtering.cardType]}</button>
        <button type="button" class="secondary" disabled={!enabled}
          onClick={() => { selectCard(undefined); chooseFilteringSacrifice(undefined); }}>Batal</button>
      </div>
    </section>}
    {espionage && team.isCaptain && !team.ended && <section class="tabletop-place" aria-label={`Aktivasi ${cardNames[espionage.cardType]}`}>
      <h3>{cardNames[espionage.cardType]}</h3>
      <p>{espionageInstructions[espionage.cardType]}</p>
      {espionageActive && <p>{cardNames[espionage.cardType]} masih aktif.</p>}
      {signalBlocked && <p>Broken Signal memblokir penggunaan Espionage baru.</p>}
      {usesLandmark && !espionageActive && !signalBlocked && (espionageTargets.length > 0
        ? <div class="tabletop-actions" role="group" aria-label={`Target ${cardNames[espionage.cardType]}`}>
          {espionageTargets.map(point => <button key={point.id} type="button" class="secondary" disabled={!enabled}
            aria-pressed={espionageTarget?.id === point.id} onClick={() => chooseEspionageTarget(point.id)}>{point.name}</button>)}
        </div> : <p>Tidak ada landmark yang memenuhi syarat.</p>)}
      {usesOpponent && !espionageActive && !signalBlocked && <>
        <div class="tabletop-actions" role="group" aria-label={`Target ${cardNames[espionage.cardType]}`}>
          {opponents.map(standing => <button key={standing.teamId} type="button" class="secondary" disabled={!enabled}
            aria-pressed={opponent?.teamId === standing.teamId}
            onClick={() => chooseEspionageTarget(standing.teamId)}>{teamName(standing.teamId)}</button>)}
        </div>
        {espionage.cardType === "double-agent" && <>
          <label htmlFor="tabletop-double-agent-card">Jenis kartu</label>
          <select id="tabletop-double-agent-card" value={queriedCardType ?? ""} disabled={!enabled}
            onChange={event => {
              const type = event.currentTarget.value as ClaimTeamCardType | "";
              chooseQueriedCardType(type || undefined);
            }}>
            <option value="">Pilih jenis kartu</option>
            {Object.entries(cardNames).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
          </select>
        </>}
      </>}
      <div class="tabletop-actions tabletop-reward-actions">
        <button type="button" class="primary"
          disabled={!enabled || espionageActive || signalBlocked || (usesLandmark && !espionageTarget) ||
            (espionage.cardType === "double-agent" && (!opponent || !queriedCardType)) ||
            (espionage.cardType === "wiretap" && !opponent)}
          onClick={async () => {
            const { instanceId, cardType } = espionage;
            let selection: ClaimTeamEspionageSelection | undefined;
            if (cardType === "undercover") selection = { instanceId, cardType };
            else if (cardType === "double-agent") {
              if (opponent && queriedCardType) selection = { instanceId, cardType, targetTeamId: opponent.teamId, queriedCardType };
            } else if (cardType === "wiretap") {
              if (opponent) selection = { instanceId, cardType, targetTeamId: opponent.teamId };
            } else if (espionageTarget) selection = { instanceId, cardType, landmarkId: espionageTarget.id };
            if (selection && await onEspionageCard(selection)) {
              setCardFeedback(`${cardNames[cardType]} digunakan.`);
              selectCard(undefined);
              chooseEspionageTarget(undefined);
              chooseQueriedCardType(undefined);
            }
          }}>Gunakan 1 {cardNames[espionage.cardType]}</button>
        <button type="button" class="secondary" disabled={!enabled}
          onClick={() => { selectCard(undefined); chooseEspionageTarget(undefined); }}>Batal</button>
      </div>
    </section>}
    {played && isCurseInteractionCard(played.cardType) && team.isCaptain && !team.ended &&
      <CurseCardForm key={played.instanceId} cardType={played.cardType} instanceId={played.instanceId} curse={team.curse}
        hand={hand} cardName={type => cardNames[type]} name={name} enabled={enabled} now={now} onCancel={() => selectCard(undefined)}
        onPlay={async selection => {
          if (await onCurseCard(selection)) {
            setCardFeedback(`${cardNames[selection.cardType]} digunakan.`);
            selectCard(undefined);
          }
        }} />}
    </div>
    </section>
    {team.revealedOpponentHands.map(({ teamId, cards }) => <section class="tabletop-place" key={teamId}
      aria-label={`Open Hand · ${teamName(teamId)}`}>
      <h3>Open Hand · {teamName(teamId)}</h3>
      {cards.length > 0 ? <ul class="tabletop-standings">
        {cards.map(({ cardType, count }) => <li key={cardType}>{cardNames[cardType]} × {count}</li>)}
      </ul> : <p>Tim ini sedang tidak memegang kartu.</p>}
    </section>)}
    <div role="status">{cardFeedback && <p ref={feedback} class="tabletop-card-feedback">{cardFeedback}</p>}</div>
    <div aria-live="polite">
      {closed.length > 0 && <ul ref={resolvedOffers} tabIndex={-1} class="tabletop-standings" aria-label="Hadiah yang ditutup">
        {closed.map(item => <li key={item.id}>{offerTitle(item)} · {outcomes[item.status]}</li>)}
      </ul>}
    </div>
  </div>;
}
