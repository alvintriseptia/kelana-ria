import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { RefObject } from "preact";
import type { ClaimTeamChallengeView, ClaimTeamClaimRightOutcome, ClaimTeamClaimRightView } from "@kelana-ria/contracts";
import { animatePop, animateSheetIn } from "../game-motion";

export type QueuePresenceCheck = (rightId: string, signal: AbortSignal, manual: boolean) => Promise<string | undefined>;
type QueueAction = "wait" | "leave-queue";
type QueueRequest = {
  rightId: string;
  phase: ClaimTeamClaimRightView["status"];
  action: QueueAction;
  actionId: string;
  state: "unconfirmed" | "received" | "retry";
};

const checkIntervalMs = 5_000;
const earned = "Penemuan dan hak hadiah tetap tercatat.";

const closedCopy: Record<Exclude<ClaimTeamClaimRightOutcome["reason"], "abandoned">, string> = {
  acquired: "Klaim berpindah ke timmu",
  "decision-expired": "Waktu memilih habis",
  departed: "Tim keluar dari radius landmark",
  "presence-expired": "Masa verifikasi kehadiran habis",
  "game-ended": "Antrean ditutup saat ronde berakhir",
  "landmark-locked": "Pemilik mengunci landmark",
};

export function claimQueueOutcomeLabel(outcome: ClaimTeamClaimRightOutcome) {
  if (outcome.reason !== "abandoned") return closedCopy[outcome.reason];
  if (outcome.wasQueued === undefined) return "Tim melepas hak klaim";
  return outcome.wasQueued ? "Tim keluar dari antrean" : "Tim memilih lanjut eksplorasi";
}

function useQueuePresence(rightId: string | undefined, renew: QueuePresenceCheck | undefined, checkNowOnMount: boolean) {
  const [status, setStatus] = useState<{ id: string; pending: boolean; error?: string }>();
  const checkNow = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (!rightId || !renew) return;
    const id = rightId;
    const controller = new AbortController();
    const { signal } = controller;
    let running = false;
    let timer: number;
    const available = () => !signal.aborted && !document.hidden && navigator.onLine;

    const run = async (manual = false) => {
      if (running || !available()) return;
      window.clearTimeout(timer);
      running = true;
      const started = performance.now();
      setStatus(previous => ({ id, pending: true, error: previous?.id === id ? previous.error : undefined }));
      const error = await renew(id, signal, manual);
      running = false;
      if (!signal.aborted) setStatus({ id, pending: false, error });
      if (available()) timer = window.setTimeout(() => void run(), Math.max(0, checkIntervalMs - (performance.now() - started)));
    };
    const wake = () => {
      window.clearTimeout(timer);
      void run();
    };
    checkNow.current = () => void run(true);
    document.addEventListener("visibilitychange", wake, { signal });
    window.addEventListener("online", wake, { signal });
    timer = window.setTimeout(() => void run(), checkNowOnMount ? 0 : checkIntervalMs);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      checkNow.current = undefined;
    };
  }, [rightId, renew, checkNowOnMount]);
  return {
    check: () => checkNow.current?.(),
    pending: status?.id === rightId && Boolean(status?.pending),
    error: status?.id === rightId ? status?.error : undefined,
  };
}

export function ClaimPlayerQueue({ team, now, busy, connected, detailOpen, roundEnded, headingRef: title, ownershipLabel, duration,
  error, decide, refresh, renew, onOpen, onCloseDetail, onDismiss }: {
  team: ClaimTeamChallengeView;
  now: number;
  busy: boolean;
  connected: boolean;
  detailOpen: boolean;
  roundEnded: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  ownershipLabel: (point: ClaimTeamChallengeView["landmarks"][number]) => string;
  duration: (ms: number) => string;
  error?: string;
  decide: (type: QueueAction, rightId: string, actionId: string) => Promise<boolean | undefined>;
  refresh: () => Promise<ClaimTeamChallengeView | undefined>;
  renew?: QueuePresenceCheck;
  onOpen: (id: string, focusQueue?: boolean) => void;
  onCloseDetail: () => void;
  onDismiss: () => void;
}) {
  const { claimRight: right, lastClaimRightOutcome: outcome } = team;
  const [request, setRequest] = useState<QueueRequest>();
  const [checking, setChecking] = useState(false);
  const [leaveId, setLeaveId] = useState<string>();
  const [dismissed, dismiss] = useState<string>();
  const leaveTitle = useRef<HTMLHeadingElement>(null);
  const leaveButton = useRef<HTMLButtonElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const queueSection = useRef<HTMLElement>(null);
  const prevQueueKey = useRef<string | undefined>(undefined);
  const prevPosition = useRef<number | undefined>(undefined);
  const waiting = right?.status === "queued";
  const captain = team.isCaptain && !roundEnded;
  const location = useQueuePresence(renew && captain && waiting && connected ? right.id : undefined, renew, right?.presence.status === "unverified");
  const point = team.landmarks.find(item => item.id === (right?.landmarkId ?? outcome?.landmarkId));
  const protection = point?.ownership.status === "protected" ? point.ownership.protectedUntil : undefined;
  const owner = point && "ownerTeamId" in point.ownership ? point.ownership.ownerTeamId : undefined;
  const grace = right?.presence.status === "unverified" ? right.presence.graceExpiresAt : undefined;
  const expired = right?.status === "decision" && now >= right.decisionExpiresAt;
  const pending = request?.rightId === right?.id && request?.phase === right?.status ? request : undefined;
  const confirming = Boolean(right && waiting && leaveId === right.id);
  const showOutcome = outcome && outcome.rightId !== dismissed && (!roundEnded || outcome.reason === "game-ended")
    ? outcome : undefined;
  const place = point?.name ?? "";
  const availableWait = right?.estimatedWaitMs !== null && right?.estimatedWaitMs !== undefined
    ? duration(right.estimatedWaitMs - (now - team.now)) : undefined;
  const position = right?.status === "queued" ? `Posisi antrean ${right.position}`
    : right && `Perkiraan posisi ${right.prospectivePosition}`;
  const wait = availableWait === undefined ? "Waktu tunggu belum pasti." : `Perkiraan tunggu ${availableWait}.`;
  const presence = grace !== undefined ? "Kehadiran perlu diverifikasi"
    : right?.blockedByUnverifiedTeam ? "Tim di depan masih memverifikasi posisi" : "";
  const [protectionNotice, setProtectionNotice] = useState("");
  const previousProtection = useRef<{ id: string; until?: number; owner?: string } | undefined>(undefined);
  const hadQueueFocus = useRef(false);
  const focusAfterRender = useRef<"details" | "open" | "leave" | undefined>(undefined);

  useEffect(() => {
    if ((right || showOutcome) && hadQueueFocus.current && document.activeElement === document.body) title.current?.focus();
  }, [right?.status, showOutcome?.rightId]);

  useLayoutEffect(() => {
    const key = right ? `${right.id}:${right.status}` : showOutcome ? `out:${showOutcome.rightId}` : undefined;
    const priorKey = prevQueueKey.current;
    prevQueueKey.current = key;
    if (key && key !== priorKey && queueSection.current) {
      return animateSheetIn(queueSection.current, { offsetY: -8, preset: "snappy" });
    }
  }, [right?.id, right?.status, showOutcome?.rightId]);

  useLayoutEffect(() => {
    const pos = right?.status === "queued" ? right.position : undefined;
    const prior = prevPosition.current;
    prevPosition.current = pos;
    if (pos !== undefined && prior !== undefined && pos < prior && queueSection.current) {
      return animatePop(queueSection.current, { fromScale: 0.96, preset: "tactile" });
    }
  }, [right?.status === "queued" ? right.position : undefined]);

  useLayoutEffect(() => {
    const target = focusAfterRender.current;
    focusAfterRender.current = undefined;
    if (confirming && detailOpen) leaveTitle.current?.focus();
    else if (target === "details" && detailOpen) title.current?.focus();
    else if (target === "open" && !detailOpen) openButton.current?.focus();
    else if (target === "leave" && detailOpen) leaveButton.current?.focus();
  }, [confirming, detailOpen, right?.id]);

  useEffect(() => {
    const previous = previousProtection.current;
    previousProtection.current = right ? { id: right.id, until: protection, owner } : undefined;
    if (!right || previous?.id !== right.id || protection === undefined) setProtectionNotice("");
    else if (previous.until !== undefined && protection > previous.until) {
      setProtectionNotice(owner && previous.owner === owner
        ? "Perlindungan pemilik diperpanjang." : "Waktu perlindungan diperbarui.");
    }
  }, [right?.id, protection, owner]);

  function cancelLeave() {
    focusAfterRender.current = detailOpen ? "leave" : "open";
    setLeaveId(undefined);
  }

  async function send(action: QueueAction, retry?: QueueRequest) {
    if (!right || busy || checking || !captain || expired) return;
    const actionId = retry?.actionId ?? crypto.randomUUID();
    const result = await decide(action, right.id, actionId);
    setRequest(result === false ? undefined : {
      action, actionId, rightId: right.id, phase: right.status, state: result ? "received" : "unconfirmed",
    });
  }

  async function verify() {
    if (!pending || checking || busy) return;
    setChecking(true);
    const fresh = await refresh();
    setChecking(false);
    const next = fresh?.claimRight;
    if (pending.state === "unconfirmed" && fresh?.isCaptain && next?.id === pending.rightId &&
        next.status === pending.phase && (next.status === "queued" || next.decisionExpiresAt > fresh.now)) {
      setRequest({ ...pending, state: "retry" });
    }
  }

  const decisionRatio = right?.status === "decision"
    ? Math.max(0, Math.min(1, (right.decisionExpiresAt - now) / 30_000))
    : 0;
  const decisionUrgent = right?.status === "decision" && right.decisionExpiresAt - now <= 10_000;
  const announce = right ? [place, position, point && ownershipLabel(point), presence, protectionNotice].filter(Boolean).join(". ")
    : showOutcome ? `${claimQueueOutcomeLabel(showOutcome)} di ${place}. ${earned}` : "";
  return <>
    <div class="sr-only" role="status" aria-atomic="true">{announce}</div>
    {right ? <section ref={queueSection} class="claim-player-queue" data-augmented-ui="tl-clip br-clip border inlay" data-queue={right.status}
      data-grace={grace !== undefined || undefined}
      data-compact={waiting && !detailOpen && grace === undefined && !pending ? true : undefined} aria-labelledby="claim-queue-title"
      onFocusIn={() => { hadQueueFocus.current = true; }}
      onFocusOut={event => {
        if (event.relatedTarget instanceof HTMLElement && !event.currentTarget.contains(event.relatedTarget)) hadQueueFocus.current = false;
      }}
      onKeyDown={event => { if (event.key === "Escape" && confirming) cancelLeave(); }}>
      {right.status === "decision" && <div class="claim-queue-timer-rail" aria-hidden="true">
        <div class="claim-queue-timer-fill" data-urgent={decisionUrgent || undefined} style={{ transform: `scaleX(${decisionRatio})` }} />
      </div>}
      <div class="claim-queue-heading">
        <div>
          <h2 id="claim-queue-title" ref={title} tabIndex={-1}>{waiting ? position : "Penemuan tercatat"}</h2>
          <p>{place}</p>
        </div>
        {right.status === "decision" && <span class="claim-queue-clock">
          {expired ? "Waktu memilih habis" : `${duration(right.decisionExpiresAt - now)} untuk memilih`}
        </span>}
        {waiting && !detailOpen && <button type="button" class="secondary" ref={openButton} onClick={() => {
          focusAfterRender.current = "details";
          onOpen(right.landmarkId, true);
        }}>Lihat antrean</button>}
        {waiting && detailOpen && <button type="button" class="secondary" onClick={() => {
          focusAfterRender.current = "open";
          onCloseDetail();
        }}>Tutup detail antrean</button>}
      </div>
      {(!waiting || detailOpen) && point && <p class="claim-queue-owner">
        {ownershipLabel(point)}
        {protection !== undefined && ` · Perlindungan ${duration(protection - now)}`}
      </p>}
      <p>{waiting ? "Tetap di landmark. " : `${position} · `}{wait}</p>
      {!waiting && <p>Tetap di landmark jika memilih menunggu. Lanjut eksplorasi melepas hak klaim. {earned}</p>}
      {waiting && detailOpen && <p>{renew
        ? "Klaim berpindah otomatis saat giliran tiba dan posisi terverifikasi. Keluar dari radius langsung melepas hak klaim."
        : "Klaim berpindah otomatis saat giliran tim tiba."}</p>}
      {waiting && detailOpen && protectionNotice && <p>{protectionNotice}</p>}
      {right.blockedByUnverifiedTeam && <p>Tim di depan masih memverifikasi posisi. Posisi timmu tetap.</p>}
      {grace !== undefined && <div class="claim-queue-grace">
        <p><strong>Kehadiran perlu diverifikasi</strong> · {duration(grace - now)} tersisa.</p>
        <p>Posisi tetap selama masa verifikasi 60 detik. Jika waktu habis, hak klaim berakhir.</p>
      </div>}
      {error && <p class="tabletop-error" role="alert">{error}</p>}
      {waiting && location.error && <p class="tabletop-error" role="status">{location.error}</p>}
      {pending && captain ? <div class="claim-queue-grace">
        <p role="status">{pending.state === "received" ? "Aksi diterima. Menunggu status antrean terbaru."
          : pending.state === "retry" ? "Ruang sudah diperbarui. Aksi masih bisa dikirim ulang."
          : "Aksi belum terkonfirmasi. Periksa antrean sebelum mencoba lagi."}</p>
        {pending.state === "retry" && !expired
          ? <button type="button" class="primary" disabled={busy} onClick={() => void send(pending.action, pending)}>Kirim ulang</button>
          : <button type="button" class="secondary" disabled={busy || checking} onClick={() => void verify()}>
            {checking ? "Memeriksa antrean…" : "Periksa antrean"}
          </button>}
      </div> : captain && !waiting ? <div class="tabletop-actions">
        <button type="button" class="primary" disabled={busy || expired} onClick={() => void send("wait")}>
          {busy ? "Menunggu konfirmasi…" : "Ikut antrean"}
        </button>
        <button type="button" class="secondary" disabled={busy || expired} onClick={() => void send("leave-queue")}>Lanjut eksplorasi</button>
      </div> : !waiting && <p>Kapten memilih langkah tim.</p>}
      {waiting && captain && (detailOpen || grace !== undefined || location.error) && <div class="tabletop-actions">
        {renew && <button type="button" class="secondary"
          disabled={!connected || location.pending} onClick={location.check}>{location.pending ? "Memeriksa lokasi…" : "Periksa lokasi"}</button>}
        {detailOpen && !pending && !confirming && <button type="button" class="secondary" ref={leaveButton}
          disabled={busy} onClick={() => setLeaveId(right.id)}>Keluar dari antrean</button>}
      </div>}
      {captain && detailOpen && !pending && confirming && <div class="tabletop-confirm">
        <h3 tabIndex={-1} ref={leaveTitle}>Keluar dari antrean?</h3>
        <p>Posisi antrean dan hak klaim dilepas. {earned}</p>
        <div class="tabletop-actions">
          <button type="button" class="secondary" onClick={cancelLeave}>Tetap mengantre</button>
          <button type="button" class="primary" disabled={busy} onClick={() => void send("leave-queue")}>Ya, keluar</button>
        </div>
      </div>}
    </section> : showOutcome && <section ref={queueSection} class="claim-player-queue" data-augmented-ui="tl-clip br-clip border inlay" data-outcome={showOutcome.reason} aria-labelledby="claim-queue-title">
      <h2 id="claim-queue-title" ref={title} tabIndex={-1}>{claimQueueOutcomeLabel(showOutcome)}</h2>
      <p>{place}{point && ` · ${ownershipLabel(point)}`}
        {protection !== undefined && ` · Perlindungan ${duration(protection - now)}`}</p>
      <p>{showOutcome.reason === "acquired" ? "Kepemilikan dan skor tim sudah diperbarui." : `Hak klaim berakhir. ${earned}`}</p>
      {!roundEnded && <div class="tabletop-actions">
        <button type="button" class="secondary" onClick={() => onOpen(showOutcome.landmarkId)}>Lihat landmark</button>
        <button type="button" class="secondary" onClick={() => { dismiss(showOutcome.rightId); onDismiss(); }}>Tutup hasil antrean</button>
      </div>}
    </section>}
  </>;
}
