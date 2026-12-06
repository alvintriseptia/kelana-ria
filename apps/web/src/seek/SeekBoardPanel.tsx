import type { LocationFix } from "@kelana-ria/contracts";
import type { Signal } from "@preact/signals";
import { useState } from "preact/hooks";
import {
  evaluateCheckInProximity,
  formatDistanceShort,
  haversineMeters,
  type LiveLocationStatus,
} from "../live-location";
import { DirectionsLink, DistanceMeter } from "../ui/LocationWidgets";
import { SeekCursesCard, SeekSlotAlert } from "./SeekShared";
import { isPlaytestVirtual, qaPoint, seekTimeWib, type SeekInlineError, type SeekRoomPayload } from "./types";

function AnchorLockAction({ stationId, check, checking, busy, clockNowSig, onVerify, onLock }: {
  stationId: string;
  check: { stationId: string; validUntil?: number } | undefined;
  checking: boolean;
  busy: boolean;
  clockNowSig: Signal<number>;
  onVerify: (stationId: string) => void;
  onLock: (stationId: string) => void;
}) {
  const verified = check?.stationId === stationId;
  const fresh = verified && (check.validUntil === undefined || clockNowSig.value <= check.validUntil);
  return <>
    {verified && <p class="sg-action-note" role="status">
      {fresh ? "Kedatangan terverifikasi. Konfirmasi untuk mengunci titik ini secara privat." :
        "Lokasi kedaluwarsa. Periksa kembali sebelum mengunci titik."}
    </p>}
    <button type="button" class="sg-main" data-press-spark data-station={stationId}
      data-action={fresh ? "lock-anchor" : "verify-anchor"} disabled={busy || checking}
      onClick={() => fresh ? onLock(stationId) : onVerify(stationId)}>
      {checking ? "Memeriksa lokasi…" : fresh ? "Kunci lokasi" : "Verifikasi kedatangan"}
    </button>
  </>;
}

export function SeekBoardPanel({
  payload,
  stationId,
  qaStationId,
  mapFailed,
  selfFix,
  liveLocationStatus,
  foundCodeDraftSig,
  inlineError,
  busy,
  anchorCheck,
  checkingAnchor,
  clockNowSig,
  onEnableLocation,
  onRetryMap,
  onSelectStation,
  onVerifyAnchor,
  onLockAnchor,
  onSeekerCheckIn,
  onSubmitFoundCode,
  onClearCurseGps,
  onSubmitCursePhoto,
  onClearCurseHonor,
  onBuyoutCurse,
  onReviewCursePhoto,
}: {
  payload: SeekRoomPayload;
  stationId: string;
  qaStationId: string;
  mapFailed: boolean;
  selfFix: LocationFix | null;
  liveLocationStatus: LiveLocationStatus;
  foundCodeDraftSig: Signal<string>;
  inlineError: SeekInlineError;
  busy: boolean;
  anchorCheck: { stationId: string; validUntil?: number } | undefined;
  checkingAnchor: boolean;
  clockNowSig: Signal<number>;
  onEnableLocation: () => void;
  onRetryMap: () => void;
  onSelectStation: (stationId: string) => void;
  onVerifyAnchor: (stationId: string) => void;
  onLockAnchor: (stationId: string) => void;
  onSeekerCheckIn: () => void;
  onSubmitFoundCode: () => void;
  onClearCurseGps: (curseId: string) => void;
  onSubmitCursePhoto: (curseId: string) => void;
  onClearCurseHonor: (curseId: string) => void;
  onBuyoutCurse: (curseId: string) => void;
  onReviewCursePhoto: (curseId: string, approve: boolean) => void;
}) {
  const { room, publicBoard } = payload;
  const [showList, setShowList] = useState(false);
  const isHider = room.role === "hider";
  const headStart = room.phase === "head_start";
  const canHide =
    isHider &&
    ((room.phase === "head_start" && !room.ownAnchorStationId) ||
      room.moveZoneUntil !== undefined);
  const checkpoints = canHide
    ? publicBoard.stations
    : [
        room.turnStartPoint,
        ...publicBoard.stations.filter((point) => point.id !== room.turnStartPoint.id),
      ];
  const selectedId = stationId || (isPlaytestVirtual(payload) ? qaPoint(payload, qaStationId).id : "");
  const selected = checkpoints.find((station) => station.id === selectedId);
  const ownAnchor =
    isHider && room.ownAnchorStationId
      ? publicBoard.stations.find((station) => station.id === room.ownAnchorStationId)
      : undefined;
  const focusStation = canHide ? selected : isHider ? ownAnchor : selected ?? room.turnStartPoint;
  const proximity = focusStation
    ? evaluateCheckInProximity(
        selfFix,
        focusStation,
        publicBoard.checkInRadiusMeters,
        publicBoard.maxGpsAccuracyMeters,
      )
    : null;
  const readyClass = proximity?.state === "ready" ? " loc-btn-ready" : "";

  return (
    <>
      <h2 id="sg-panel-title" tabIndex={-1}>
        {canHide ? selected?.name ?? "Pilih tempat sembunyi" :
          headStart && !isHider ? `Tunggu di ${room.turnStartPoint.name}` :
          ownAnchor ? "Lokasi terkunci" : selected?.name ?? "Check-in"}
      </h2>

      {headStart && room.releaseAt !== null && <p class="sg-time-band">
        <span>Pencarian mulai</span> <time dateTime={new Date(room.releaseAt).toISOString()}>{seekTimeWib(room.releaseAt)}</time>
      </p>}
      {headStart && !isHider && <p>Lihat titik publik sambil menunggu. Tanya tersedia saat pencarian dimulai.</p>}
      {canHide && !selected && <p>Pilih titik di peta atau daftar, lalu verifikasi kedatangan sebelum menguncinya.</p>}
      {isHider && (canHide || ownAnchor) && <dl class="sg-distance-rules">
        {canHide && <div><dt>Radius check-in</dt><dd>{publicBoard.checkInRadiusMeters.toLocaleString("id-ID")} m</dd></div>}
        {room.ownHidingZoneRadiusMeters !== undefined && <div><dt>Zona sembunyi privat</dt>
          <dd>{room.ownHidingZoneRadiusMeters.toLocaleString("id-ID")} m</dd></div>}
      </dl>}
      {ownAnchor && !canHide && <p class="sg-action-note" role="status"><strong>{ownAnchor.name}</strong> · Tetap di dalam zona sembunyi.</p>}

      {focusStation && (canHide || !isHider) && (
        <div class="cg-selected-meta-actions">
          <DistanceMeter
            fix={selfFix}
            target={focusStation}
            checkInRadiusMeters={publicBoard.checkInRadiusMeters}
            maxGpsAccuracyMeters={publicBoard.maxGpsAccuracyMeters}
            status={liveLocationStatus}
            testId="seek-station-distance-meter"
            showEnableChip
            onEnableLocation={onEnableLocation}
          />
          <DirectionsLink coord={focusStation} testId="seek-station-directions-link" />
        </div>
      )}

      {mapFailed && (
        <>
          <p role="status">Peta tidak tersedia. Pilih titik dari daftar.</p>
          <button
            type="button"
            class="sg-quiet"
            data-action="retry-map"
            disabled={busy}
            onClick={onRetryMap}
          >
            Muat ulang peta
          </button>
        </>
      )}

      {canHide && !mapFailed && <button type="button" class={selected ? "sg-quiet" : "sg-main"}
        aria-expanded={showList} aria-controls={showList ? "sg-checkpoint-list" : undefined} disabled={busy || checkingAnchor}
        onClick={() => setShowList(!showList)}>{showList ? "Tutup daftar titik" : "Pilih titik dari daftar"}</button>}

      {(mapFailed || (canHide && showList)) && (canHide || !isHider) && (
        <div id="sg-checkpoint-list" class="sg-picks" role="group" aria-label="Pilih titik">
          {checkpoints.map((station) => {
            const dist = selfFix
              ? ` · ${formatDistanceShort(haversineMeters(selfFix, station))}`
              : "";
            return (
              <button
                key={station.id}
                type="button"
                class="sg-pick"
                data-action="select-station"
                data-station={station.id}
                aria-pressed={station.id === selected?.id ? "true" : "false"}
                disabled={busy || checkingAnchor}
                onClick={() => { onSelectStation(station.id); setShowList(false); }}
              >
                {station.name}
                {dist}
              </button>
            );
          })}
        </div>
      )}

      <SeekSlotAlert error={inlineError} slot="board-checkin" />

      {canHide && selected && <AnchorLockAction stationId={selected.id} check={anchorCheck}
        checking={checkingAnchor} busy={busy} clockNowSig={clockNowSig} onVerify={onVerifyAnchor} onLock={onLockAnchor} />}

      {!isHider && room.phase === "seeking" && (
        <button
          type="button"
          class={`sg-pick${readyClass}`}
          data-press-spark data-action="seeker-check-in"
          disabled={busy}
          onClick={onSeekerCheckIn}
        >
          Perbarui posisi
        </button>
      )}

      {!isHider && room.phase === "seeking" && (
        <div class="rb-field">
          <label for="rb-found-input">Kode temuan 4 digit</label>
          <input
            id="rb-found-input"
            inputMode="numeric"
            maxLength={4}
            placeholder="1234"
            value={foundCodeDraftSig.value}
            onInput={(event) => {
              foundCodeDraftSig.value = event.currentTarget.value;
            }}
          />
          <SeekSlotAlert error={inlineError} slot="found-code" />
          <button
            type="button"
            class="sg-main"
            data-press-spark data-action="submit-found-code"
            disabled={busy}
            onClick={onSubmitFoundCode}
          >
            Konfirmasi temuan
          </button>
        </div>
      )}

      <SeekCursesCard
        payload={payload}
        inlineError={inlineError}
        busy={busy}
        onClearGps={onClearCurseGps}
        onSubmitPhoto={onSubmitCursePhoto}
        onClearHonor={onClearCurseHonor}
        onBuyout={onBuyoutCurse}
        onReviewPhoto={onReviewCursePhoto}
      />
    </>
  );
}
