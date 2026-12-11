import type { HideSeekQuestionFamily, SeekCardInstance, SeekSandboxAction } from "@kelana-ria/contracts";
import type { Signal } from "@preact/signals";
import { CardInfo } from "../card-info";
import { GameFeedbackSettings } from "../ui/GameFeedbackSettings";
import { seekCardRules } from "../card-rules";
import { useEffect, useRef, useState } from "preact/hooks";
import { FieldFeedbackButton } from "../field-feedback-entry";
import { formatRelativeAge, freshnessBucket } from "../room-activity";
import { FieldRoomSafety } from "../ui/FieldRoomSafety";
import { DraftStudioLink } from "../ui/DraftStudioLink";
import { InlineAlert } from "../ui/InlineAlert";
import { RollingClock } from "../ui/RollingNumber";
import {
  cardCategoryLabels,
  curseBlockerLabel,
  curseClearLabel,
  destructiveExitSpec,
  isBoardPhase,
  isDraftPlaytest,
  isPlaytestSandbox,
  isSeekSimulated,
  qaPoint,
  roomPoints,
  type SeekInlineError,
  type SeekInlineSlot,
  type SeekRoomPayload,
} from "./types";

export function SeekSlotAlert({
  error,
  slot,
  targetId,
}: {
  error: SeekInlineError;
  slot: SeekInlineSlot;
  targetId?: string;
}) {
  if (!error || error.slot !== slot) return null;
  if (targetId !== undefined && error.targetId !== undefined && error.targetId !== targetId) {
    return null;
  }
  return <InlineAlert message={error.message} tone={error.tone} errorSlot={slot} />;
}

/**
 * Leaf signal subscriber for live countdown clocks so 1-second ticks never
 * re-render parent clue forms, sheets, or keyed cards.
 */
export function SeekDeadline({
  deadline,
  clockNowSig,
  now,
  className,
  ariaLabel,
}: {
  deadline: number;
  clockNowSig?: Signal<number>;
  now?: number;
  className?: string;
  ariaLabel?: string;
}) {
  const remainingSeconds = Math.max(0, Math.ceil((deadline - (clockNowSig?.value ?? now ?? deadline)) / 1000));
  return (
    <span
      class={className}
      aria-label={ariaLabel}
      data-deadline={String(deadline)}
    >
      <RollingClock
        seconds={remainingSeconds}
        autoHours={false}
        padMinutes={false}
        animated={Boolean(clockNowSig)}
      />
    </span>
  );
}

/**
 * Leaf signal subscriber for relative activity timestamps and seeker position freshness.
 */
export function SeekRelativeAge({
  at,
  clockNowSig,
  activityTime = false,
  id,
  stalePrefix = false,
}: {
  at: number;
  clockNowSig: Signal<number>;
  activityTime?: boolean;
  id?: string;
  stalePrefix?: boolean;
}) {
  const now = clockNowSig.value;
  if (activityTime) {
    return (
      <time class="room-activity-age" data-activity-at={String(at)}>
        {formatRelativeAge(at, now)}
      </time>
    );
  }
  const bucket = freshnessBucket(at, now);
  return (
    <span id={id} data-freshness={bucket}>
      {formatRelativeAge(at, now, stalePrefix)}
    </span>
  );
}

export function SeekQuestionArt({ family }: { family: HideSeekQuestionFamily }) {
  return <span aria-hidden="true" class={`sg-art sg-art-${family}`} />;
}

export function SeekRewardCard({
  card,
  action,
  selected = false,
  disabled = false,
  primitive,
  onClick,
}: {
  card: SeekCardInstance;
  action?: "choose-draw" | "play-card";
  selected?: boolean;
  disabled?: boolean;
  primitive?: string;
  onClick?: () => void;
}) {
  const kind =
    card.effect.primitive === "discard_draw" || card.effect.primitive === "duplicate"
      ? "swap"
      : card.category;

  const content = (
    <>
      <span class={`sg-reward-art sg-reward-${kind}`} aria-hidden="true" />
      <span class="sg-reward-copy">
        <small>{cardCategoryLabels[card.category]}</small>
        <strong>{card.title}</strong>
        <span>{card.description}</span>
      </span>
    </>
  );

  const augShape =
    card.category === "curse"
      ? "tl-clip tr-clip bl-clip br-clip border"
      : card.category === "time_bonus"
        ? "tr-clip bl-clip border"
        : "tl-clip br-clip border";

  return (
    <div class="sg-reward-entry">
      {action ? (
        <button
          type="button"
          class="sg-reward-card"
          data-augmented-ui={augShape}
          data-card-category={card.category}
          data-action={action}
          data-instance={card.instanceId}
          data-primitive={primitive}
          aria-pressed={selected ? "true" : "false"}
          disabled={disabled}
          onClick={onClick}
        >
          {content}
        </button>
      ) : (
        <article class="sg-reward-card" data-augmented-ui={augShape} data-card-category={card.category}>{content}</article>
      )}
      <CardInfo title={card.title} description={card.description} rules={seekCardRules(card.effect)} />
    </div>
  );
}

export function SeekRoomMenu({
  payload,
  busy,
  onOpenQuickGuide,
  onOpenActivity,
  onRefresh,
  onNavigateCatalog,
  onConfirmLeave,
}: {
  payload: SeekRoomPayload;
  busy: boolean;
  onOpenQuickGuide: () => void;
  onOpenActivity: () => void;
  onRefresh: () => void;
  onNavigateCatalog: () => void;
  onConfirmLeave: () => void;
}) {
  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  const exitSpec = destructiveExitSpec(payload);
  const isDraft = isDraftPlaytest(payload);
  const board = isBoardPhase(payload.room);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const menu = detailsRef.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) {
        menu.open = false;
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const menu = detailsRef.current;
      if (!menu?.open) return;
      menu.open = false;
      menu.querySelector("summary")?.focus({ preventScroll: true });
      event.preventDefault();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const closeMenu = (focusSummary = false) => {
    const menu = detailsRef.current;
    if (!menu) return;
    menu.open = false;
    if (focusSummary) {
      menu.querySelector("summary")?.focus({ preventScroll: true });
    }
  };

  return (
    <details ref={detailsRef} class={`sg-room-menu${payload.room.phase === "lobby" ? " player-lobby-menu" : ""}`}>
      <summary class="sg-quiet" aria-label="Menu permainan" title="Menu permainan">
        <span aria-hidden="true">⋯</span>
      </summary>
      <div class="sg-room-menu-actions">
        <GameFeedbackSettings icons={payload.room.phase === "lobby"} />
        {payload.fieldSafety && <FieldRoomSafety plan={payload.fieldSafety} />}
        {payload.fieldPlaytest && <FieldFeedbackButton roomCode={payload.room.code} targets={
          payload.publicBoard.pois.map(({ id, name }) => ({ kind: "landmark", id, label: name }))
        } />}
        {isDraft && !payload.fieldPlaytest && (
          <DraftStudioLink format="hide-and-seek" pass={payload.pass} menu />
        )}
        <button
          type="button"
          data-action="open-quick-guide"
          data-testid="menu-quick-guide-btn"
          disabled={busy}
          onClick={() => {
            closeMenu(payload.room.phase === "lobby");
            onOpenQuickGuide();
          }}
        >
          {payload.room.phase === "lobby" ? "Panduan" : "? Panduan"}
        </button>
        {board && (
          <button
            type="button"
            data-action="game-panel"
            data-panel="activity"
            disabled={busy}
            onClick={() => {
              closeMenu();
              onOpenActivity();
            }}
          >
            Aktivitas terbaru
          </button>
        )}
        <button
          type="button"
          data-action="refresh"
          disabled={busy}
          onClick={() => {
            closeMenu(true);
            onRefresh();
          }}
        >
          Muat ulang
        </button>
        <button
          type="button"
          data-nav="catalog"
          disabled={busy}
          onClick={() => {
            closeMenu();
            onNavigateCatalog();
          }}
        >
          Kembali ke Katalog
        </button>
        {exitSpec && (
          <button
            type="button"
            class="lobby-danger-btn"
            data-action="confirm-leave"
            data-testid="menu-leave-btn"
            disabled={busy}
            onClick={() => {
              closeMenu(payload.room.phase === "lobby");
              onConfirmLeave();
            }}
          >
            {exitSpec.label}
          </button>
        )}
      </div>
    </details>
  );
}

const sandboxActionLabels: Record<SeekSandboxAction["type"], string> = {
  pause: "Jeda waktu",
  resume: "Lanjutkan waktu",
  advance: "Majukan waktu",
  "phase-end": "Akhir fase",
  "grant-card": "Berikan kartu",
};

export function SeekQaPanel({
  payload,
  qaStationId,
  busy,
  showTitle = true,
  onSelectQaLocation,
  onAdvanceClock,
  onSandboxControl,
}: {
  payload: SeekRoomPayload;
  qaStationId: string;
  busy: boolean;
  showTitle?: boolean;
  onSelectQaLocation: (stationId: string) => void;
  onAdvanceClock: (step: "minute" | "five-minutes" | "phase-end") => void;
  onSandboxControl?: (action: SeekSandboxAction) => void;
}) {
  const { room, playtest } = payload;
  const host = room.seats.some((seat) => seat.seatId === room.seatId && seat.isHost);
  const point = qaPoint(payload, qaStationId);
  const points = roomPoints(payload);
  const sandbox = isPlaytestSandbox(payload);
  const simulated = isSeekSimulated(payload);
  const canSkipClock = sandbox || simulated;
  const selectedLocationId = simulated
    ? points.some((location) => location.id === qaStationId) ? qaStationId : ""
    : point.id;
  const speed = playtest?.speed ?? 1;
  const paused = Boolean(playtest?.paused);
  const drawableCards = playtest?.facilitator?.drawableCards ?? [];
  const audit = playtest?.audit ?? [];
  const activeTurn = (room.phase === "head_start" || room.phase === "seeking") && !room.outcome;
  const [advanceSeconds, setAdvanceSeconds] = useState("30");
  const [grantCardId, setGrantCardId] = useState("");

  return (
    <>
      {showTitle && (
        <h2 id="sg-panel-title" tabIndex={-1}>
          {sandbox ? "Kontrol Sandbox" : simulated ? "Kontrol Simulasi" : `Uji Meja · ${speed}×`}
        </h2>
      )}
      <label class="rb-field">
        {sandbox || simulated ? "Lokasi simulasi kamu" : "Lokasi virtual kamu"}
        <select
          id="sg-qa-location"
          value={selectedLocationId}
          disabled={busy}
          onChange={(event) => onSelectQaLocation(event.currentTarget.value)}
        >
          {simulated && <option value="">Otomatis (sesuai aksi)</option>}
          {points.map((location) => (
            <option key={location.id} value={location.id}>
              {location.name}
            </option>
          ))}
        </select>
      </label>
      <p class="sg-qa-note">
        {sandbox
          ? "Aksi berbasis GPS memakai lokasi ini sampai kamu memilih titik lain."
          : simulated
            ? selectedLocationId
              ? "Aksi berbasis GPS memakai lokasi ini sampai kamu memilih titik lain atau kembali ke otomatis."
              : "Aksi berbasis GPS mengikuti titik target otomatis. Pilih lokasi untuk mengunci posisi simulasi."
            : `Kecepatan jam ${speed}× tanpa kontrol fasilitator. Aksi berbasis GPS memakai titik virtual pilihanmu.`}
      </p>
      {canSkipClock && (
        host ? (
          <div class="sg-qa-clock" data-testid={sandbox ? "seek-sandbox-controls" : "seek-sim-clock-controls"}>
            {sandbox && onSandboxControl && (
              <div class="rb-actions">
                <button
                  type="button"
                  class="sg-pick"
                  data-sandbox-action={paused ? "resume" : "pause"}
                  disabled={busy}
                  onClick={() => onSandboxControl({ type: paused ? "resume" : "pause" })}
                >
                  {paused ? "Lanjutkan waktu" : "Jeda waktu"}
                </button>
              </div>
            )}
            {room.phaseEndsAt !== null ? (
              <>
                <p>Majukan waktu untuk semua pemain di ruang ini</p>
                <div class="rb-actions">
                  <button
                    type="button"
                    class="sg-pick"
                    data-action="qa-advance"
                    data-step="minute"
                    disabled={busy}
                    onClick={() => onAdvanceClock("minute")}
                  >
                    +1 menit
                  </button>
                  <button
                    type="button"
                    class="sg-pick"
                    data-action="qa-advance"
                    data-step="five-minutes"
                    disabled={busy}
                    onClick={() => onAdvanceClock("five-minutes")}
                  >
                    +5 menit
                  </button>
                  <button
                    type="button"
                    class="sg-pick"
                    data-action="qa-advance"
                    data-step="phase-end"
                    disabled={busy}
                    onClick={() => onAdvanceClock("phase-end")}
                  >
                    Akhir fase
                  </button>
                </div>
                {onSandboxControl && (
                  <form
                    class="rb-actions"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const secs = Math.floor(Number(advanceSeconds));
                      if (!Number.isFinite(secs) || secs <= 0) return;
                      onSandboxControl({ type: "advance", durationMs: secs * 1000 });
                    }}
                  >
                    <label class="rb-field">
                      <span>Waktu maju (detik)</span>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={advanceSeconds}
                        disabled={busy}
                        onInput={(event) => setAdvanceSeconds(event.currentTarget.value)}
                      />
                    </label>
                    <button
                      type="submit"
                      class="sg-pick"
                      data-sandbox-action="advance"
                      disabled={busy}
                    >
                      Majukan waktu
                    </button>
                  </form>
                )}
              </>
            ) : simulated ? (
              <p class="sg-qa-note">Kontrol lompat waktu aktif setelah permainan dimulai.</p>
            ) : null}
            {sandbox && onSandboxControl && activeTurn && (
              <form
                class="rb-actions"
                data-testid="seek-sandbox-grant-card"
                onSubmit={(event) => {
                  event.preventDefault();
                  const chosen = grantCardId || drawableCards[0]?.instanceId;
                  if (!chosen) return;
                  onSandboxControl({ type: "grant-card", instanceId: chosen });
                  setGrantCardId("");
                }}
              >
                <label class="rb-field">
                  <span>Berikan kartu ke Penyembunyi</span>
                  <select
                    value={grantCardId}
                    disabled={busy || drawableCards.length === 0}
                    onChange={(event) => setGrantCardId(event.currentTarget.value)}
                  >
                    <option value="">{drawableCards.length ? "Pilih kartu dari tumpukan tarik" : "Tumpukan tarik kosong"}</option>
                    {drawableCards.map((card) => (
                      <option key={card.instanceId} value={card.instanceId}>
                        {card.title} ({cardCategoryLabels[card.category]})
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  class="sg-pick"
                  data-sandbox-action="grant-card"
                  disabled={busy || drawableCards.length === 0}
                >
                  Berikan kartu
                </button>
              </form>
            )}
          </div>
        ) : (
          <p class="sg-qa-note">
            {sandbox
              ? "Host mengatur kontrol Sandbox untuk ruang ini."
              : "Host mengatur kontrol lompat waktu untuk ruang ini."}
          </p>
        )
      )}
      {sandbox && audit.length > 0 && (
        <details class="rb-accordion" data-testid="seek-sandbox-audit">
          <summary>Riwayat kontrol Sandbox ({audit.length})</summary>
          <ol class="rb-list">
            {audit.map((entry) => (
              <li key={entry.actionId}>
                <strong>{sandboxActionLabels[entry.action.type]}</strong>
                {entry.action.type === "advance" && ` · +${Math.round(entry.action.durationMs / 1000)} dtk`}
                {entry.action.type === "phase-end" && entry.resultingGameAt > entry.gameAt
                  ? ` · +${Math.round((entry.resultingGameAt - entry.gameAt) / 1000)} dtk`
                  : ""}
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}

export function SeekCursesCard({
  payload,
  inlineError,
  busy,
  onClearGps,
  onSubmitPhoto,
  onClearHonor,
  onBuyout,
  onReviewPhoto,
}: {
  payload: SeekRoomPayload;
  inlineError: SeekInlineError;
  busy: boolean;
  onClearGps: (curseId: string) => void;
  onSubmitPhoto: (curseId: string) => void;
  onClearHonor: (curseId: string) => void;
  onBuyout: (curseId: string) => void;
  onReviewPhoto: (curseId: string, approve: boolean) => void;
}) {
  const { room, deck } = payload;
  if (deck.activeCurses.length === 0) return null;
  const isHider = room.role === "hider";

  return (
    <div class="rb-card">
      <h3>Kutukan Aktif ({deck.activeCurses.length})</h3>
      <ul class="rb-list">
        {deck.activeCurses.map((c) => {
          const penalty = c.effectModifiers.find((m) => m.type === "skip_penalty_minutes");
          const autoApproveSec = c.pendingPhoto
            ? Math.max(0, Math.ceil((c.pendingPhoto.autoApproveAt - room.now) / 1000))
            : null;
          return (
            <li key={c.curseInstanceId}>
              <span class="rb-badge rb-badge-danger">{c.title}</span>
              <p>{c.description}</p>
              <small>
                {curseBlockerLabel(c.blockerType)} · Cara lepas:{" "}
                {curseClearLabel(c.clearCondition.type)}
              </small>
              {c.pendingPhoto && (
                <p>
                  <small>
                    Foto bukti terkirim · Otomatis disetujui dalam {autoApproveSec} dtk
                  </small>
                </p>
              )}
              <SeekSlotAlert
                error={inlineError}
                slot="curse-action"
                targetId={c.curseInstanceId}
              />
              <div class="rb-actions">
                {!isHider && c.clearCondition.type === "gps_detour" && (
                  <button
                    type="button"
                    class="primary"
                    data-action="clear-curse-gps"
                    data-curse={c.curseInstanceId}
                    disabled={busy}
                    onClick={() => onClearGps(c.curseInstanceId)}
                  >
                    Check-in Lokasi
                  </button>
                )}
                {!isHider && c.clearCondition.type === "photo_challenge" && !c.pendingPhoto && (
                  <button
                    type="button"
                    class="primary"
                    data-action="submit-curse-photo"
                    data-curse={c.curseInstanceId}
                    disabled={busy}
                    onClick={() => onSubmitPhoto(c.curseInstanceId)}
                  >
                    Kirim Foto Bukti
                  </button>
                )}
                {!isHider && c.clearCondition.type === "honor_task" && (
                  <button
                    type="button"
                    class="primary"
                    data-action="clear-curse-honor"
                    data-curse={c.curseInstanceId}
                    disabled={busy}
                    onClick={() => onClearHonor(c.curseInstanceId)}
                  >
                    Selesaikan Tugas
                  </button>
                )}
                {!isHider && penalty && penalty.type === "skip_penalty_minutes" && (
                  <button
                    type="button"
                    class="secondary"
                    data-action="buyout-curse"
                    data-curse={c.curseInstanceId}
                    disabled={busy}
                    onClick={() => onBuyout(c.curseInstanceId)}
                  >
                    Lewati (+{penalty.penaltyMinutes} mnt)
                  </button>
                )}
                {isHider && c.pendingPhoto && (
                  <>
                    <button
                      type="button"
                      class="primary"
                      data-action="review-curse-photo"
                      data-curse={c.curseInstanceId}
                      data-approve="true"
                      disabled={busy}
                      onClick={() => onReviewPhoto(c.curseInstanceId, true)}
                    >
                      Setujui Foto
                    </button>
                    <button
                      type="button"
                      class="secondary"
                      data-action="review-curse-photo"
                      data-curse={c.curseInstanceId}
                      data-approve="false"
                      disabled={busy}
                      onClick={() => onReviewPhoto(c.curseInstanceId, false)}
                    >
                      Tolak Foto
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
