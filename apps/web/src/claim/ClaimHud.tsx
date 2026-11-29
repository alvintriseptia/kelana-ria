import type { Signal } from "@preact/signals";
import type { RoomConnectionState } from "../room-events";
import { ClaimCountdown, ClaimMoreMenu } from "./ClaimShared";
import { phaseLabels, type ClaimRoomPayload } from "./types";

export function ClaimHud({
  payload,
  clockNowSig,
  connectionState,
  wakeLockSupported,
  wakeLockWanted,
  busy,
  onOpenQuickGuide,
  onOpenActivity,
  onToggleWakeLock,
  onRefresh,
  onNavigateCatalog,
  onConfirmLeave,
}: {
  payload: ClaimRoomPayload;
  clockNowSig: Signal<number>;
  connectionState: RoomConnectionState;
  wakeLockSupported: boolean;
  wakeLockWanted: boolean;
  busy: boolean;
  onOpenQuickGuide: () => void;
  onOpenActivity: () => void;
  onToggleWakeLock: () => void;
  onRefresh: () => void;
  onNavigateCatalog: () => void;
  onConfirmLeave: () => void;
}) {
  const { room } = payload;

  return (
    <>
      <header class="sg-hud cg-hud">
        <div class="sg-role cg-brand">
          <span class="sg-role-mark" aria-hidden="true">
            ◆
          </span>
          <h1>Claim the City</h1>
          <p>{room.isSolo ? "Solo" : "Grup"} · {phaseLabels[room.phase]}
            {payload.fieldPlaytest && <span class="rb-badge" data-testid="field-playtest-badge">Uji Lapangan</span>}
          </p>
        </div>
        <div class="sg-hud-actions">
          <div class="sg-timer cg-timer" aria-label="Waktu ronde">
            {room.deadline !== null && room.phase === "active" ? (
              <ClaimCountdown deadline={room.deadline} clockNowSig={clockNowSig} as="span" />
            ) : (
              "Selesai"
            )}
          </div>
          <ClaimMoreMenu
            payload={payload}
            wakeLockSupported={wakeLockSupported}
            wakeLockWanted={wakeLockWanted}
            busy={busy}
            onOpenQuickGuide={onOpenQuickGuide}
            onOpenActivity={onOpenActivity}
            onToggleWakeLock={onToggleWakeLock}
            onRefresh={onRefresh}
            onNavigateCatalog={onNavigateCatalog}
            onConfirmLeave={onConfirmLeave}
          />
        </div>
      </header>
      <div
        class="cg-conn-pill"
        data-cg-conn-pill
        role="status"
        hidden={connectionState === "connected"}
      >
        {connectionState === "offline" ? "Luring · menunggu koneksi" : "Menyambungkan ulang…"}
      </div>
    </>
  );
}
