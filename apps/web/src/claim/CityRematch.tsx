import { useEffect, useRef, useState } from "preact/hooks";
import { sendTabletop, tabletopError, tabletopLink } from "./tabletop-api";

export function CityRematch({ packId, version }: { packId: string; version: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function create() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      const key = { packId, version, roomMode: "real-gps" as const };
      request.current ||= crypto.randomUUID();
      const reply = await sendTabletop(key, "create-public-claim-lobby", {
        requestId: request.current, setup: "invite",
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (reply.ok && reply.data.publicRoom) {
        location.assign(tabletopLink({ ...key, publicRoom: reply.data.publicRoom }, true));
      } else {
        setError(reply.status === 401 ? "Masuk melalui halaman edisi untuk membuat lobi." : tabletopError(reply.data.error));
      }
    } catch {
      if (!controller.signal.aborted) setError("Lobi belum terkonfirmasi. Periksa koneksi dan coba lagi.");
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }
  return <details class="city-rematch">
    <summary>Tanding ulang</summary>
    <p>Buat lobi baru untuk edisi ini. Bagikan tautan undangan dari lobi. Setiap pemain memilih timnya lagi.</p>
    <div class="player-result-actions">
      <button type="button" class="secondary" disabled={busy} onClick={() => void create()}>
        {busy ? "Menyiapkan lobi…" : "Buat lobi baru"}
      </button>
      <a class="secondary player-result-link" href={`/catalog?edition=${encodeURIComponent(packId)}&version=${version}`}>Buka edisi</a>
    </div>
    {error && <p role="alert">{error}</p>}
  </details>;
}
