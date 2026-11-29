import type { ClaimEngineRoomView, RoomActivityEvent } from "@kelana-ria/contracts";
import { animate } from "motion";
import type { GameFxController } from "../game-fx-overlay";
import { motionAllowed, motionEaseOut } from "../game-motion";
import { claimZoneOwnership } from "./ClaimZoneOwnership";
import { orderedTeamIds } from "./types";

export function claimProgress(room: ClaimEngineRoomView) {
  const own = room.standings.find(score => score.teamId === room.teamId);
  return { zones: own?.zonesControlled ?? 0, locks: room.soloProgress?.lockedLandmarks ?? own?.lockedLandmarks ?? 0 };
}

export function claimProgressLabel(room: ClaimEngineRoomView, progress = claimProgress(room)) {
  return room.soloProgress
    ? `${progress.locks}/${room.soloProgress.targetLandmarks} terkunci`
    : `${progress.zones} zona · ${progress.locks} terkunci`;
}

function positionAt(pin: HTMLElement | null) {
  if (!pin) return {};
  const box = pin.getBoundingClientRect();
  return {
    xPct: 100 * (box.left + box.width / 2) / window.innerWidth,
    yPct: 100 * (box.top + box.height / 2) / window.innerHeight,
  };
}

export function pulseClaimTargets(targets: NodeListOf<HTMLElement>) {
  if (!targets.length || !motionAllowed()) return;
  const effect = animate(targets, { boxShadow: ["0 0 0 0 #519447b0", "0 0 0 8px #51944700"] }, {
    duration: 0.46, ease: motionEaseOut,
  });
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const stop = () => effect.cancel();
  preference.addEventListener("change", stop, { once: true });
  void effect.finished.catch(() => undefined).finally(() => preference.removeEventListener("change", stop));
}

export function changedClaimZones(previous: ClaimEngineRoomView, room: ClaimEngineRoomView) {
  const earlier = new Map(previous.zones.map(zone => [zone.zoneId, zone]));
  const teams = orderedTeamIds(room.seats);
  return room.zones.filter(zone => {
    const old = earlier.get(zone.zoneId);
    return old && (old.controllerTeamId !== zone.controllerTeamId ||
      claimZoneOwnership(previous, old, teams).state !== claimZoneOwnership(room, zone, teams).state);
  }).map(zone => zone.zoneId);
}

export function emitClaimBoardFx(
  fx: GameFxController,
  room: ClaimEngineRoomView,
  events: RoomActivityEvent[],
  zoneChanges: string[],
  marker: (id: string) => HTMLElement | null,
) {
  const keyFor = (event: RoomActivityEvent) => `${room.code}/${room.seatId}/${event.sequence}`;
  for (const event of events) {
    if (event.landmarkId && (event.kind === "claim" || event.kind === "lock" || event.kind === "steal")) {
      fx.emitStamp(`${keyFor(event)}/landmark`, {
        label: event.kind === "claim" ? "Diklaim" : event.kind === "lock" ? "Terkunci" : "Berpindah tim",
        tone: event.kind,
        durationMs: 950,
        ...positionAt(marker(event.landmarkId)),
      });
    } else if (event.kind === "card") {
      fx.emitStamp(`${keyFor(event)}/card`, {
        label: "Efek kartu diterapkan",
        tone: "role",
        durationMs: 850,
        ...(event.landmarkId && positionAt(marker(event.landmarkId))),
      });
    }
  }
  if (room.isSolo) return;
  for (const zoneId of zoneChanges) {
    const zone = room.zones.find(item => item.zoneId === zoneId);
    const event = events.filter(item => item.zoneId === zoneId).at(-1) ?? events.at(-1);
    if (!zone || !event) continue;
    const title = zone.controllerTeamId === room.teamId ? "Zona Dikuasai!"
      : zone.controllerTeamId ? "Zona Berpindah!" : "Zona Netral";
    fx.emitBanner(`${keyFor(event)}/zone/${zoneId}`, { title, subtitle: zone.name, tone: "zone", durationMs: 1450 });
  }
}

export function emitClaimProgressFx(fx: GameFxController, next: ClaimEngineRoomView, previous: ClaimEngineRoomView, sequence: number) {
  const before = claimProgress(previous);
  const after = claimProgress(next);
  const delta = (count: number, unit: string) => `${count > 0 ? "+" : "−"}${Math.abs(count)} ${unit}`;
  const labels = [];
  if (after.zones !== before.zones) labels.push(delta(after.zones - before.zones, "zona"));
  if (after.locks !== before.locks) labels.push(delta(after.locks - before.locks, "terkunci"));
  if (labels.length) fx.emitDelta(`${next.code}/${next.seatId}/${sequence}/progress`, { label: labels.join(" · "), tone: "lock" });
}
