import { signal } from "@preact/signals";

import type { RulebookRoomActionReceipt } from "@kelana-ria/contracts";

type RoomTask = { code: string; seatId: string; phase: string; turnNumber?: number; outcome?: unknown };
type PendingReceipt = Pick<RoomTask, "code" | "seatId" | "phase" | "turnNumber"> & { id: string };
const receiptKey = (code: string) => `kelana-room-receipt:${code}`;

export function createRoomRecovery() {
  const notice = signal("");
  let last: PendingReceipt | undefined;

  function forget() {
    if (!last) return;
    try {
      const key = receiptKey(last.code);
      if (JSON.parse(sessionStorage.getItem(key) ?? "null")?.id === last.id) sessionStorage.removeItem(key);
    } catch { /* Receipt checks within the current page still work. */ }
    last = undefined;
  }

  return {
    notice,
    track(id: string, room: RoomTask) {
      last = { id, code: room.code, seatId: room.seatId, phase: room.phase, turnNumber: room.turnNumber };
      notice.value = "";
      try { sessionStorage.setItem(receiptKey(room.code), JSON.stringify(last)); } catch { /* Storage is optional. */ }
    },
    receiptQuery(code: string) {
      if (last?.code !== code) {
        try {
          const saved = JSON.parse(sessionStorage.getItem(receiptKey(code)) ?? "null") as PendingReceipt | null;
          if (saved?.code === code && /^[\w-]{1,100}$/.test(saved.id) && typeof saved.seatId === "string") last = saved;
        } catch { /* Ignore unavailable or malformed storage. */ }
      }
      return last?.code === code ? last.id : "";
    },
    reconcile(room: RoomTask, receipt: RulebookRoomActionReceipt, eligible: boolean | undefined, errorMessage: (code: string) => string) {
      if (!last || last.code !== room.code) return;
      const sameSeat = last.seatId === room.seatId;
      const sameTask = sameSeat && last.phase === room.phase && last.turnNumber === room.turnNumber && !room.outcome;
      if (receipt.outcome !== "missing" || !sameTask || eligible === false) forget();
      if (!sameSeat) {
        notice.value = "";
        return "closed";
      }
      if (receipt.outcome === "accepted") {
        notice.value = "Aksi terakhir diterima. Ruang sudah diperbarui.";
      } else if (receipt.outcome === "rejected") {
        notice.value = receipt.error ? errorMessage(receipt.error) : "Aksi terakhir ditolak.";
      } else if (sameTask && eligible) {
        notice.value = "Aksi terakhir belum tercatat. Kamu bisa mengirim ulang dari tugas yang sama.";
        return "retry";
      } else if (sameTask && eligible === undefined) {
        notice.value = "Aksi terakhir belum tercatat. Periksa tugas yang tersedia di ruang ini.";
      } else {
        notice.value = "Waktu aksi terakhir habis atau tugas sudah berubah. Lanjutkan dari keadaan ruang saat ini.";
      }
      return "closed";
    },
    forget,
    clear() {
      forget();
      notice.value = "";
    },
  };
}
