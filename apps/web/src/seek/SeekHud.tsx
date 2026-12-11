import { RoomRecoveryStatus } from "../ui/RoomRecoveryStatus";
import type { Signal } from "@preact/signals";
import type { RoomConnectionState } from "../room-events";
import { DraftStudioLink } from "../ui/DraftStudioLink";
import { SeekDeadline, SeekRelativeAge, SeekRoomMenu } from "./SeekShared";
import {
  isDraftPlaytest,
  isPlaytestSandbox,
  isPlaytestVirtual,
  isSeekSimulated,
  phaseLabels,
  type SeekPanel,
  type SeekRoomPayload,
} from "./types";

export function SeekHud({
  payload,
  panel,
  busy,
  clockNowSig,
  lastServerNow,
  connectionStateSig,
  recoveryNotice,
  onRetryConnection,
  onToggleQaPanel,
  onOpenQuickGuide,
  onOpenActivity,
  onRefresh,
  onNavigateCatalog,
  onConfirmLeave,
}: {
  payload: SeekRoomPayload;
  panel: SeekPanel | null;
  busy: boolean;
  clockNowSig: Signal<number>;
  lastServerNow: number;
  connectionStateSig: Signal<RoomConnectionState>;
  recoveryNotice: string;
  onRetryConnection: () => void;
  onToggleQaPanel: () => void;
  onOpenQuickGuide: () => void;
  onOpenActivity: () => void;
  onRefresh: () => void;
  onNavigateCatalog: () => void;
  onConfirmLeave: () => void;
}) {
  const { room, publicBoard } = payload;
  const staleClock = connectionStateSig.value !== "connected";
  const isHider = room.role === "hider";
  const isDraft = isDraftPlaytest(payload);
  const virtualPlaytest = isPlaytestVirtual(payload);
  const sandbox = isPlaytestSandbox(payload);
  const simulated = isSeekSimulated(payload);
  const paused = Boolean(payload.playtest?.paused);
  const speed = payload.playtest?.speed ?? 1;
  const station = [room.turnStartPoint, ...publicBoard.stations].find(
    (item) => item.id === room.seekerPosition?.stationId,
  );

  return (
    <div id="sg-hud-host">
      <header class="sg-hud">
        <div class="sg-role">
          <span
            class="sg-role-mark"
            data-augmented-ui={isHider ? "tl-clip tr-clip bl-clip br-clip border" : "tr-clip bl-clip border"}
            aria-hidden="true"
          >
            {isHider ? "◆" : "◎"}
          </span>
          <h1>{isHider ? "Penyembunyi" : "Pencari"}</h1>
          <p role="status">
            {phaseLabels[room.phase]} · Giliran {room.turnNumber}/{room.totalPlannedTurns}
          </p>
        </div>
        <div class="sg-hud-actions">
          {payload.fieldPlaytest ? (
            <span class="rb-badge" data-testid="field-playtest-badge">Uji Lapangan</span>
          ) : virtualPlaytest ? (
            <button
              type="button"
              class="sg-quiet sg-qa-badge"
              data-testid="draft-playtest-badge"
              data-action="game-panel"
              data-panel="qa"
              aria-label={sandbox ? "Kontrol Sandbox" : "Lokasi Virtual Uji Meja"}
              aria-expanded={panel === "qa"}
              disabled={busy}
              onClick={onToggleQaPanel}
            >
              {sandbox ? (paused ? "Sandbox · Dijeda" : "Sandbox") : `Uji Meja · ${speed}×`}
            </button>
          ) : simulated ? (
            <button
              type="button"
              class="sg-quiet sg-qa-badge"
              data-testid="seek-sim-controls-badge"
              data-action="game-panel"
              data-panel="qa"
              aria-label="Kontrol Simulasi"
              aria-expanded={panel === "qa"}
              disabled={busy}
              onClick={onToggleQaPanel}
            >
              Simulasi
            </button>
          ) : null}
          {room.phaseEndsAt !== null && (
            <div class="sg-hud-clock"><SeekDeadline
              deadline={room.phaseEndsAt}
              clockNowSig={staleClock || paused ? undefined : clockNowSig}
              now={lastServerNow}
              className="sg-timer"
              ariaLabel={
                paused ? "Waktu dijeda" : staleClock ? "Waktu terakhir diterima" : room.phase === "head_start" ? "Waktu hingga pencarian dimulai" : "Sisa waktu"
              }
            /><small aria-hidden="true">{paused ? "Dijeda" : staleClock ? "Waktu terakhir" : room.phase === "head_start" ? "Sisa bersiap" : "Sisa pencarian"}</small></div>
          )}
          <SeekRoomMenu
            payload={payload}
            busy={busy}
            onOpenQuickGuide={onOpenQuickGuide}
            onOpenActivity={onOpenActivity}
            onRefresh={onRefresh}
            onNavigateCatalog={onNavigateCatalog}
            onConfirmLeave={onConfirmLeave}
          />
        </div>
      </header>
      <div class="sg-edition-band"><strong>{room.packMeta.title.replace(/ · Hide & Seek$/, "")}</strong><span>Hide &amp; Seek</span></div>

      {isDraft && !payload.fieldPlaytest && (
        <div class="sg-location sg-draft-hud-bar" data-testid="draft-playtest-bar">
          <DraftStudioLink format="hide-and-seek" pass={payload.pass} />
        </div>
      )}

      {room.phase !== "head_start" && (
        <p class="sg-location">
          {room.seekerPosition ? (
            <>
              {room.seekerPosition.seatId === room.seatId ? "Kamu" : "Pencari"} ·{" "}
              {station ? station.name : "Check-in terverifikasi"} ·{" "}
              <SeekRelativeAge
                id="sg-position-age"
                at={room.seekerPosition.at}
                clockNowSig={clockNowSig}
                stalePrefix
              />
            </>
          ) : (
            "Belum ada check-in pencari"
          )}
        </p>
      )}

      <RoomRecoveryStatus state={connectionStateSig.value} notice={recoveryNotice} onRetry={onRetryConnection} />

    </div>
  );
}
