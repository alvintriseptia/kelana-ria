import { FieldFeedbackButton } from "../field-feedback-entry";
import type { LocationFix } from "@kelana-ria/contracts";
import type { Signal } from "@preact/signals";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { evaluateCheckInProximity, type LiveLocationStatus } from "../live-location";
import {
  CanceledRoomCard,
  LobbyInviteCard,
  LobbySeatItem,
  OutdoorReadinessStrip,
  PostMatchActions,
} from "../lobby-ui";
import { LobbyNextAction, PlayerLobby } from "../player-lobby";
import { DraftStudioLink } from "../ui/DraftStudioLink";
import { DirectionsLink, DistanceMeter, StartPointCard } from "../ui/LocationWidgets";
import { PhaseCueStrip } from "../ui/PhaseCueStrip";
import { SeekActivityPanel } from "./SeekActivityPanel";
import { SeekDeadline, SeekQaPanel, SeekRoomMenu, SeekSlotAlert } from "./SeekShared";
import {
  answerText,
  clockText,
  destructiveExitSpec,
  familyLabels,
  isDraftPlaytest,
  orderedSeekSeats,
  phaseLabels,
  questionRepeatRules,
  questionStatusLabel,
  type SeekInlineError,
  type SeekRoomPayload,
} from "./types";

export function SeekRoomShellView({
  payload,
  ownedPackIds,
  allowHideSeekQa,
  statusMsg,
  inlineError,
  busy,
  starting = false,
  copiedCode,
  copiedLink,
  editingName,
  renameDraftSig,
  startMapExpanded,
  qaStationId,
  selfFix,
  liveLocationStatus,
  cueRevision,
  clockNowSig,
  onDismissCue,
  onEnableLocation,
  onToggleStartMap,
  onMountStartMiniMap,
  onCopyCode,
  onShareInvite,
  onShowQr,
  onEditName,
  onSaveName,
  onCancelName,
  onMoveTurn,
  onShuffleTurns,
  onStartCheckIn,
  onMarkReady,
  onUnmarkReady,
  onStartMatch,
  onStartQa,
  onSelectQaLocation,
  onAdvanceQaClock,
  onRegroupCheckIn,
  onOpenQuickGuide,
  onRefresh,
  onNavigateCatalog,
  onConfirmLeave,
  onPlayAgain,
  onJoinNewRoom,
}: {
  payload: SeekRoomPayload;
  ownedPackIds: string[];
  allowHideSeekQa: boolean;
  statusMsg: string;
  inlineError: SeekInlineError;
  busy: boolean;
  starting?: boolean;
  copiedCode: boolean;
  copiedLink: boolean;
  editingName: boolean;
  renameDraftSig: Signal<string>;
  startMapExpanded: boolean;
  qaStationId: string;
  selfFix: LocationFix | null;
  liveLocationStatus: LiveLocationStatus;
  cueRevision: number;
  clockNowSig: Signal<number>;
  onDismissCue: () => void;
  onEnableLocation: () => void;
  onToggleStartMap: () => void;
  onMountStartMiniMap: (container: HTMLElement) => (() => void) | void;
  onCopyCode: () => void;
  onShareInvite: () => void;
  onShowQr: () => void;
  onEditName: () => void;
  onSaveName: () => void;
  onCancelName: () => void;
  onMoveTurn: (seatId: string, dir: -1 | 1) => void;
  onShuffleTurns: () => void;
  onStartCheckIn: () => void;
  onMarkReady: () => void;
  onUnmarkReady: () => void;
  onStartMatch: () => void;
  onStartQa: (packId: string, version: number) => void;
  onSelectQaLocation: (stationId: string) => void;
  onAdvanceQaClock: (step: "minute" | "five-minutes" | "phase-end") => void;
  onRegroupCheckIn: () => void;
  onOpenQuickGuide: () => void;
  onRefresh: () => void;
  onNavigateCatalog: () => void;
  onConfirmLeave: () => void;
  onPlayAgain: () => void;
  onJoinNewRoom: () => void;
}) {
  const { room, pass } = payload;
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const seenSeatIdsRef = useRef<Set<string>>(new Set());

  useLayoutEffect(() => {
    resultHeadingRef.current?.focus();
  }, [room.code, room.phase]);

  useEffect(() => {
    if (editingName) {
      renameInputRef.current?.focus({ preventScroll: true });
    }
  }, [editingName]);

  if (room.phase === "canceled") {
    const result = <CanceledRoomCard
      roomCode={room.code}
      title={room.packMeta.title}
      fieldFeedback={payload.fieldPlaytest ? { started: room.startedAt !== null } : undefined}
      onBackToCatalog={onNavigateCatalog}
    />;
    return isDraftPlaytest(payload) || payload.fieldPlaytest ? result : (
      <PlayerLobby format="hide-and-seek" title={room.packMeta.title} packId={pass.packId} context="Ruang ditutup">
        {result}
      </PlayerLobby>
    );
  }

  const isHider = room.role === "hider";
  const ownSeat = room.seats.find((s) => s.seatId === room.seatId);
  const isHost = Boolean(ownSeat?.isHost);
  const minPlayers = pass.minPlayers ?? 2;
  const enoughPlayers = room.seats.length >= minPlayers;
  const seatsOrdered = orderedSeekSeats(room);
  const inviteUrl = `${location.origin}/?play=rulebook-seek&room=${encodeURIComponent(room.code)}`;
  const exitSpec = destructiveExitSpec(payload);
  const isDraft = isDraftPlaytest(payload);
  const playerLobby = room.phase === "lobby" && !isDraft && !payload.fieldPlaytest;
  const requiresCheckIn = room.requireStartCheckIn !== false;
  const now = room.phase === "lobby" ? Math.max(room.now, clockNowSig.value) : room.now;
  const needsCheckIn = (seat: (typeof room.seats)[number]) => requiresCheckIn && (seat.startVerifiedUntil ?? -Infinity) < now;
  const pendingCheckIn = seatsOrdered.filter(needsCheckIn);
  const pendingReady = seatsOrdered.filter(seat => !needsCheckIn(seat) && !seat.ready);
  const readyCount = seatsOrdered.length - pendingCheckIn.length - pendingReady.length;
  const canStart = enoughPlayers && readyCount === room.seats.length;
  const blockedNames = [...pendingCheckIn, ...pendingReady].map(seat => seat.name).join(", ");
  const startStatus = !enoughPlayers ? `Undang pemain hingga ruang berisi setidaknya ${minPlayers} pemain.`
    : canStart ? "Semua pemain siap." : `Menunggu ${blockedNames}. Periksa status setiap pemain di urutan sembunyi.`;
  const selfNeedsCheckIn = ownSeat && needsCheckIn(ownSeat);

  const startProximity = evaluateCheckInProximity(
    selfFix,
    room.turnStartPoint,
    payload.publicBoard.checkInRadiusMeters,
    payload.publicBoard.maxGpsAccuracyMeters,
  );
  const regroupProximity = room.regroupPoint
    ? evaluateCheckInProximity(
        selfFix,
        room.regroupPoint,
        payload.publicBoard.checkInRadiusMeters,
        payload.publicBoard.maxGpsAccuracyMeters,
      )
    : null;
  const regroupedCount = room.seats.filter(seat => seat.regrouped).length;
  const completedTurn = room.turns.at(-1);

  const isKnownSeat = (seatId: string) => {
    if (seenSeatIdsRef.current.size === 0) return true;
    return seenSeatIdsRef.current.has(seatId);
  };
  useEffect(() => {
    for (const s of room.seats) seenSeatIdsRef.current.add(s.seatId);
  }, [room.code, room.seats]);

  const lobbyMenu = (
    <SeekRoomMenu
      payload={payload} busy={busy} onOpenQuickGuide={onOpenQuickGuide} onOpenActivity={() => {}}
      onRefresh={onRefresh} onNavigateCatalog={onNavigateCatalog} onConfirmLeave={onConfirmLeave}
    />
  );
  const body = (
    <section class={`rb-shell${room.phase === "regroup" || room.outcome ? " sg-turn-shell" : ""}`} aria-label="Permainan Hide & Seek">
      <div class={playerLobby ? "player-lobby-meta" : "rb-card"}>
        <div class="sg-room-header">
          <div class="rb-badges">
            {!playerLobby && <span class="rb-badge">Kode: {room.code}</span>}
            {!playerLobby && <>
              <span class="rb-badge">{phaseLabels[room.phase]}</span>
              <span class="rb-badge">Giliran {room.turnNumber}/{room.totalPlannedTurns}</span>
              <span class="rb-badge">Peran: {isHider ? "Penyembunyi" : room.role === "seeker" ? "Pencari" : "Lobi"}</span>
            </>}
            {payload.fieldPlaytest ? (
              <span class="rb-badge" data-testid="field-playtest-badge">Uji Lapangan</span>
            ) : isDraft ? (
              <span class="rb-badge sg-qa-badge" data-testid="draft-playtest-badge">
                Uji Draf
              </span>
            ) : payload.qa ? (
              <span class="rb-badge sg-qa-badge" data-testid="seek-qa-badge">
                Ruang QA
              </span>
            ) : null}
            {!isDraft &&
              (pass.paid ? (
                <span class="rb-badge rb-badge-paid">Pass Berbayar</span>
              ) : (
                <span class="rb-badge">Resmi Gratis</span>
              ))}
          </div>
          <div class="qg-header-tools">
            {room.phase === "lobby" && (
              <button
                type="button"
                class="qg-trigger-btn"
                data-action="open-quick-guide"
                data-testid="lobby-quick-guide-btn"
                disabled={busy}
                onClick={onOpenQuickGuide}
              >
                ? Panduan
              </button>
            )}
            {!playerLobby && lobbyMenu}
          </div>
        </div>
        {!playerLobby && <h2>{room.packMeta.title}</h2>}
        {room.phase === "lobby" && !playerLobby && <p>{questionRepeatRules[room.repeatCostMode]}</p>}
        {isDraft && !payload.fieldPlaytest && (
          <div class="cg-draft-bar-head" data-testid="draft-playtest-bar">
            <DraftStudioLink format="hide-and-seek" pass={pass} />
          </div>
        )}
        {statusMsg && <p role="status">{statusMsg}</p>}
        {!playerLobby && <SeekSlotAlert error={inlineError} slot="lobby" />}
        {allowHideSeekQa && !payload.fieldPlaytest && !payload.qa && !pass.paid && room.phase === "lobby" && isHost && (
          <div class="rb-actions">
            <button
              type="button"
              class="secondary"
              data-action="start-qa"
              data-pack={pass.packId}
              data-version={pass.version}
              disabled={busy}
              onClick={() => onStartQa(pass.packId, pass.version)}
            >
              Buat Ruang QA dari Paket Ini
            </button>
          </div>
        )}
      </div>

      {(room.outcome || room.phase === "regroup") && payload.activity.events.length > 0 && (
        <details class="rb-card rb-accordion">
          <summary>Aktivitas terbaru</summary>
          <SeekActivityPanel feed={payload.activity} clockNowSig={clockNowSig} />
        </details>
      )}

      {payload.qa && !room.outcome && (
        <section class="rb-card" aria-label="Kontrol QA">
          <SeekQaPanel
            payload={payload}
            qaStationId={qaStationId}
            busy={busy}
            onSelectQaLocation={onSelectQaLocation}
            onAdvanceClock={onAdvanceQaClock}
          />
        </section>
      )}

      {room.phase === "lobby" && (
        <div class="rb-card">
          {payload.fieldPlaytest ? (
            <p>Gunakan tautan undangan dari koordinator untuk bergabung.</p>
          ) : (
            <LobbyInviteCard
              roomCode={room.code}
              inviteUrl={inviteUrl}
              copiedCode={copiedCode}
              copiedLink={copiedLink}
              onCopyCode={onCopyCode}
              onShareInvite={onShareInvite}
              onShowQr={onShowQr}
            />
          )}
          <div class="lobby-team-head">
            <div>
              <h2 class="player-lobby-heading">Urutan sembunyi</h2>
              <p>Kursi Pemain ({room.seats.length}/{pass.maxPlayers})</p>
            </div>
            {isHost && seatsOrdered.length >= 2 && (
              <button
                type="button"
                class="secondary"
                data-action="shuffle-turns"
                data-testid="shuffle-turns-btn"
                disabled={busy}
                onClick={onShuffleTurns}
              >
                Acak
              </button>
            )}
          </div>
          {isHost && seatsOrdered.length >= 2 && <p>Mengubah urutan membatalkan kesiapan semua pemain.</p>}
          <ul class="rb-list" data-testid="seek-turn-list">
            {seatsOrdered.map((s, idx) => {
              const isSelf = s.seatId === room.seatId;
              return (
                <li key={s.seatId} data-seat-row={s.seatId}>
                  <LobbySeatItem isNew={!isKnownSeat(s.seatId)}>
                    <div class="lobby-seat-main">
                      <span class="lobby-turn-badge">Giliran {idx + 1}</span>
                      <strong>{s.name}</strong>
                      {s.isHost ? " · Host" : ""}
                      {isSelf ? " · Kamu" : ""}
                      <small>{idx === 0 ? "Penyembunyi pertama" : "Pencari saat giliran pertama"}</small>
                      <span class="rb-badge" data-ready={!needsCheckIn(s) && s.ready}>
                        {needsCheckIn(s) ? s.startVerifiedUntil ? "Check-in kedaluwarsa" : "Belum check-in" : s.ready ? "Siap ✓" : "Belum siap"}
                      </span>
                    </div>
                    <div class="lobby-seat-controls">
                      {isSelf && !editingName && (
                        <button
                          type="button"
                          class="secondary lobby-icon-btn"
                          data-action="edit-name"
                          data-testid="edit-own-name"
                          aria-label="Ubah nama pemain"
                          disabled={busy}
                          onClick={onEditName}
                        >
                          ✎
                        </button>
                      )}
                      {isHost && seatsOrdered.length >= 2 && (
                        <>
                          <button
                            type="button"
                            class="secondary lobby-icon-btn"
                            data-action="move-turn"
                            data-seat={s.seatId}
                            data-dir="-1"
                            aria-label={`Naikkan giliran ${s.name}`}
                            disabled={busy || idx === 0}
                            onClick={() => onMoveTurn(s.seatId, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            class="secondary lobby-icon-btn"
                            data-action="move-turn"
                            data-seat={s.seatId}
                            data-dir="1"
                            aria-label={`Turunkan giliran ${s.name}`}
                            disabled={busy || idx === seatsOrdered.length - 1}
                            onClick={() => onMoveTurn(s.seatId, 1)}
                          >
                            ↓
                          </button>
                        </>
                      )}
                    </div>
                  </LobbySeatItem>
                  {isSelf && editingName && (
                    <div class="lobby-rename-form">
                      <input
                        ref={renameInputRef}
                        id="sg-rename-input"
                        type="text"
                        maxLength={32}
                        value={renameDraftSig.value}
                        placeholder="Nama pemain"
                        aria-label="Nama pemain baru"
                        onInput={(event) => {
                          renameDraftSig.value = event.currentTarget.value;
                        }}
                      />
                      <button
                        type="button"
                        class="primary"
                        data-action="save-name"
                        data-testid="save-own-name"
                        disabled={busy}
                        onClick={onSaveName}
                      >
                        Simpan
                      </button>
                      <button
                        type="button"
                        class="secondary"
                        data-action="cancel-name"
                        disabled={busy}
                        onClick={onCancelName}
                      >
                        Batal
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <PhaseCueStrip
            cueKey="seek-lobby"
            cueRevision={cueRevision}
            onDismiss={onDismissCue}
          />
          <OutdoorReadinessStrip
            fix={selfFix}
            status={liveLocationStatus}
            onEnableLocation={onEnableLocation}
          />
          <StartPointCard
            startPoint={room.turnStartPoint}
            fix={selfFix}
            checkInRadiusMeters={payload.publicBoard.checkInRadiusMeters}
            maxGpsAccuracyMeters={payload.publicBoard.maxGpsAccuracyMeters}
            status={liveLocationStatus}
            mapExpanded={startMapExpanded}
            mapHostId="sg-start-minimap"
            onEnableLocation={onEnableLocation}
            onToggleMap={onToggleStartMap}
            onMountMiniMap={onMountStartMiniMap}
          />
          <SeekSlotAlert error={inlineError} slot="lobby-checkin" />
          <SeekSlotAlert error={inlineError} slot="lobby" />
          <LobbyNextAction label={`${readyCount} dari ${room.seats.length} pemain siap`}
            reason={isHost ? startStatus : selfNeedsCheckIn ? "Check-in untuk mengonfirmasi kedatangan." :
              ownSeat?.ready ? "Menunggu Host memulai…" : "Tandai siap ketika kamu sudah siap bermain."}>
            {(requiresCheckIn || !playerLobby) && <button type="button"
              class={selfNeedsCheckIn ? "primary" : `secondary${startProximity.state === "ready" ? " loc-btn-ready" : ""}`}
              data-action="sim-start-checkin" disabled={busy} onClick={onStartCheckIn}>
              Check-in di {room.turnStartPoint.name}
            </button>}
            {ownSeat?.ready ? (
              <button type="button" class="secondary" data-action="unmark-ready" disabled={busy} onClick={onUnmarkReady}>
                Batal Siap
              </button>
            ) : (
              <button type="button" class={selfNeedsCheckIn ? "secondary" : "primary"}
                data-action="mark-ready" disabled={busy || Boolean(selfNeedsCheckIn)} onClick={onMarkReady}>
                Tandai Siap
              </button>
            )}
            {isHost && <button type="button" class={ownSeat?.ready && !selfNeedsCheckIn ? "primary" : "secondary"}
              data-action="start-match" disabled={busy || !canStart} onClick={onStartMatch}
              aria-label="Mulai Permainan">
              {starting ? "Memulai permainan…" : "Mulai Permainan"}
            </button>}
          </LobbyNextAction>
          {!isHost && <p data-testid="seek-wait-host">Host akan memulai setelah semua pemain siap.</p>}
          {exitSpec && !playerLobby && (
            <div class="lobby-footer-exit">
              <button
                type="button"
                class="secondary lobby-danger-btn"
                data-action="confirm-leave"
                data-testid="lobby-leave-btn"
                disabled={busy}
                onClick={onConfirmLeave}
              >
                {exitSpec.label}
              </button>
            </div>
          )}
        </div>
      )}

      {room.outcome && (
        <div class="rb-card" data-testid="seek-outcome">
          <h3 ref={resultHeadingRef} tabIndex={-1}>{room.outcome.reason === "missed_lock" ? "Batas kunci terlewat" :
            room.outcome.reason === "regroup_timeout" ? "Waktu berkumpul habis" : "Hasil permainan"}</h3>
          {room.outcome.reason === "missed_lock" && <p class="sg-action-note" role="status">
            Giliran berakhir karena titik sembunyi belum dikunci saat pencarian dijadwalkan mulai.
          </p>}
          {room.outcome.reason === "regroup_timeout" && <p class="sg-action-note" role="status">
            Pertandingan belum lengkap. Skor giliran yang selesai tetap tersimpan.
          </p>}
          <p>
            {room.seats.find((seat) => seat.seatId === room.outcome?.winnerSeatId)?.name ??
              "Tidak ada pemenang"}
          </p>
          <ul class="rb-list">
            {room.turns.map((turn, idx) => (
              <li key={`${turn.hiderSeatId}-${idx}`}>
                <strong>
                  {room.seats.find((seat) => seat.seatId === turn.hiderSeatId)?.name ??
                    "Penyembunyi"}
                </strong>
                <span>{clockText(turn.adjustedMs)}</span>
              </li>
            ))}
          </ul>
          {payload.fieldPlaytest && room.startedAt !== null && (
            <FieldFeedbackButton roomCode={room.code} mode="survey" />
          )}
          <PostMatchActions
            roomCode={room.code}
            packId={pass.packId}
            version={pass.version}
            started={room.startedAt !== null}
            canPlayAgain={!pass.paid || isHost || ownedPackIds.includes(pass.packId)}
            busy={busy}
            onPlayAgain={onPlayAgain}
            onJoinNewRoom={onJoinNewRoom}
            onBackToCatalog={onNavigateCatalog}
          />
        </div>
      )}

      {room.phase === "regroup" && (
        <div class="rb-card" data-testid="seek-regroup-card">
          <h3 ref={resultHeadingRef} tabIndex={-1}>{completedTurn?.reason === "found" ? "Temuan terkonfirmasi" :
            completedTurn?.reason === "timeout" ? "Waktu pencarian habis" : "Batas kunci terlewat"}</h3>
          {completedTurn && <div class="sg-action-note" role="status">
            <strong>{room.seats.find(seat => seat.seatId === completedTurn.hiderSeatId)?.name ?? "Penyembunyi"}</strong>
            <p>Durasi sembunyi {clockText(completedTurn.rawHidingMs)}
              {completedTurn.bonusMs + completedTurn.trapBonusMs > 0 && ` · Bonus ${clockText(completedTurn.bonusMs + completedTurn.trapBonusMs)}`}
              {completedTurn.penaltyMs > 0 && ` · Penalti ${clockText(completedTurn.penaltyMs)}`}
              {` · Skor giliran ${clockText(completedTurn.adjustedMs)}`}</p>
          </div>}
          <div class="sg-regroup-point"><strong>{room.regroupPoint ? "Titik kumpul berikutnya" : "Siap lanjut"}</strong>
            <p>{room.regroupPoint?.name ?? "Konfirmasi kesiapan untuk memulai giliran berikutnya dari lokasimu."}</p></div>
          {room.phaseEndsAt !== null && (
            <p class="sg-time-band sg-time-band--response">
              <span>Sisa waktu berkumpul</span>
              <SeekDeadline deadline={room.phaseEndsAt} clockNowSig={clockNowSig} />
            </p>
          )}
          {room.regroupPoint && (
            <div class="cg-selected-meta-actions">
              <DistanceMeter
                fix={selfFix}
                target={room.regroupPoint}
                checkInRadiusMeters={payload.publicBoard.checkInRadiusMeters}
                maxGpsAccuracyMeters={payload.publicBoard.maxGpsAccuracyMeters}
                status={liveLocationStatus}
                testId="regroup-distance-meter"
                showEnableChip
                onEnableLocation={onEnableLocation}
              />
              <DirectionsLink coord={room.regroupPoint} testId="regroup-directions-link" />
            </div>
          )}
          <SeekSlotAlert error={inlineError} slot="regroup-checkin" />
          <p role="status">{regroupedCount} dari {room.seats.length} pemain sudah konfirmasi.
            {ownSeat?.regrouped ? " Menunggu pemain lain untuk berganti peran." : ""}</p>
          {!ownSeat?.regrouped && <button
            type="button"
            class={`primary${regroupProximity?.state === "ready" ? " loc-btn-ready" : ""}`}
            data-action="regroup"
            disabled={busy}
            onClick={onRegroupCheckIn}
          >
            {room.regroupPoint ? "Check-in untuk giliran berikutnya" : "Siap untuk giliran berikutnya"}
          </button>}
        </div>
      )}

      <div class="rb-card">
        <h3>Riwayat Petunjuk ({room.questions.length})</h3>
        <ul class="rb-list">
          {room.questions.length === 0 ? (
            <li>Belum ada petunjuk yang diajukan pada giliran ini.</li>
          ) : (
            room.questions.map((q) => (
              <li key={q.id}>
                <strong>
                  {familyLabels[q.family]} · {q.label}
                </strong>
                <small>
                  {questionStatusLabel(q.status)}
                  {q.answerLabel ? ` · ${answerText(q.answerLabel)}` : ""}
                </small>
              </li>
            ))
          )}
        </ul>
      </div>
    </section>
  );
  return playerLobby ? <PlayerLobby format="hide-and-seek" title={room.packMeta.title} packId={pass.packId}
    context={`Ruang Tunggu · ${isHost ? "Host" : "Pemain"}`}
    actions={<>
      {lobbyMenu}
      {exitSpec && <button type="button" class="secondary" data-action="confirm-leave" data-testid="lobby-leave-btn"
        disabled={busy} onClick={onConfirmLeave}>{exitSpec.label}</button>}
    </>}>
    {body}
  </PlayerLobby> : body;
}
