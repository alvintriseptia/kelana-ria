import type { ClaimTeamStanding } from "@kelana-ria/contracts";
import { useEffect, useRef, useState } from "preact/hooks";

// Deliberately limited export data. Room, roster, locations, photos and histories stay private.
type Souvenir = {
  color: string;
  rank: number;
  owned: number;
  discoveries: number;
  shared: boolean;
  firstClaim: boolean;
};

function draw(canvas: HTMLCanvasElement, data: Souvenir, progress: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const fill = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const text = (value: string, y: number, size: number, color: string, title = false) => {
    ctx.fillStyle = color;
    ctx.font = title ? `italic 800 ${size}px "Barlow Condensed", sans-serif` : `bold ${size}px "DM Sans", sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(value, 360, y, 636);
  };
  const cream = "#fff9e9", lime = "#d9f181", ink = "#102e35";
  fill(ink, 0, 0, 720, 1280);
  fill(data.color, 0, 0, 720, 22);
  text("K E L A N A   R I A", 103, 28, lime);
  text("Claim the City", 224, 106, cream, true);
  const rise = Math.min(1, progress * 2.8);
  ctx.fillStyle = "#efc16c";
  ctx.beginPath();
  ctx.arc(360, 545 - 105 * rise, 162, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 16; i++) {
    const y = 640 - (72 + (i * 77) % 186) * rise;
    fill(i % 2 ? "#206057" : "#307468", i * 48, y, 44, 665 - y);
    for (let j = 0; j < 10; j++) {
      if (y + j * 22 < 638 && (i + j * 3) % 4) fill(cream, 8 + i * 48, y + 12 + 22 * j, 20, 6);
    }
  }
  const level = 650 - 244 * rise;
  fill(cream, 300, level - 68, 8, 740 - level);
  fill(data.color, 308, level - 60, 132, 84);
  text("★", level + 1, 54, cream);
  fill(data.color, 0, 653, 720, 326);
  const result = data.rank === 1 ? data.shared ? "MENANG BERSAMA" : "JUARA" : "PERINGKAT TIM";
  text(progress < .56 ? "PERJALANAN TIM" : result, 736, 36, cream);
  text(progress < .56 ? "✦" : "#" + data.rank, 914, 188, cream, true);
  const count = Math.min(1, progress * 2);
  text(Math.floor(data.owned * count) + (data.firstClaim ? " poin" : " landmark dikuasai"), 1084, 57, cream, true);
  text(Math.floor(data.discoveries * count) + " penemuan unik", 1160, 42, lime);
  fill(data.color, 0, 1258, 720, 22);
}

function videoFormat() {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return;
  return ["video/webm;codecs=vp8", "video/mp4"].find(mime => MediaRecorder.isTypeSupported(mime));
}

function record(canvas: HTMLCanvasElement, stats: Souvenir, mimeType: string, signal: AbortSignal) {
  const stream = canvas.captureStream(24);
  return new Promise<Blob>((resolve, reject) => {
    const recorder = new MediaRecorder(stream, { mimeType });
    const chunks: Blob[] = [];
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      if (recorder.state !== "inactive") recorder.stop();
    };
    signal.addEventListener("abort", stop, { once: true });
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => chunks.length ? resolve(new Blob(chunks, { type: mimeType })) : reject();
    recorder.onerror = () => { stop(); reject(); };
    const started = performance.now();
    const tick = () => {
      const progress = Math.min(1, (performance.now() - started) / 6500);
      draw(canvas, stats, progress);
      if (progress >= 1) stop();
      else frame = requestAnimationFrame(tick);
    };
    recorder.start();
    tick();
  }).finally(() => stream.getTracks().forEach(track => track.stop()));
}

export function CitySouvenir({ row, color, firstClaim, shared }: {
  row: ClaimTeamStanding; color: string; firstClaim: boolean; shared: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  const mime = videoFormat();

  async function download(video: boolean) {
    const controller = new AbortController();
    job.current = controller;
    setError(false);
    setBusy(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 720;
      canvas.height = 1280;
      const stats = { color, rank: row.rank, owned: row.ownedLandmarks, discoveries: row.uniqueDiscoveries, firstClaim, shared };
      await document.fonts.ready;
      if (controller.signal.aborted) return;
      draw(canvas, stats, video ? 0 : 1);
      const blob = video && mime ? await record(canvas, stats, mime, controller.signal)
        : await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject()));
      if (controller.signal.aborted) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "claim-the-city." + (video ? mime?.includes("mp4") ? "mp4" : "webm" : "png");
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <section class="city-souvenir">
    <h3>Kenangan tim</h3>
    <p>Hanya warna, peringkat, dan statistik tim. Tanpa nama, lokasi, atau foto.</p>
    <div class="player-result-actions">
      <button class="secondary" disabled={busy} onClick={() => void download(false)}>Unduh poster</button>
      {mime && <button class="secondary" disabled={busy} onClick={() => void download(true)}>Unduh video</button>}
    </div>
    {busy && <p role="status">Menyiapkan berkas… Biarkan layar ini terbuka.</p>}
    {error && <p role="alert">Unduhan gagal. Coba lagi atau pilih poster.</p>}
  </section>;
}
