import { useEffect, useState } from "preact/hooks";
import type { ClaimPlaytestReport as Report } from "@kelana-ria/contracts";
import { sendTabletop, type TabletopKey } from "./tabletop-api";

const numbers = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

function seconds(ms: number) {
  return `${numbers.format(ms / 1000)} detik permainan`;
}

function ReportTotals({ report }: { report: Extract<Report, { state: "available" }> }) {
  const { attempts, queueWait, result, controls } = report;
  const resolved = attempts.succeeded + attempts.failed;
  return <>
    <p>Kecepatan {report.speed}× · {report.teamsStarted} tim mulai · {seconds(report.durationGameMs)}</p>
    <dl class="tabletop-report-totals">
      <div><dt>Penemuan</dt><dd>{report.discoveries}</dd></div>
      <div><dt>Tantangan</dt><dd>{attempts.started} dimulai · {attempts.canceled} dibatalkan</dd></div>
      <div><dt>Tantangan berhasil</dt><dd>{resolved ? `${attempts.succeeded}/${resolved} selesai` : "Belum ada hasil tantangan"}</dd></div>
      <div><dt>Rata-rata waktu antre</dt><dd>{queueWait.completedWaits
        ? `${seconds(queueWait.totalGameMs / queueWait.completedWaits)} · ${queueWait.acquired}/${queueWait.completedWaits} memperoleh klaim`
        : "Belum ada antrean berakhir"}</dd></div>
      <div><dt>Aktivasi kartu</dt><dd>{report.cardActivations}</dd></div>
      <div><dt>Hasil akhir</dt><dd>{result.ownedLandmarks} landmark dikuasai · {result.winningTeams} tim menang</dd></div>
    </dl>
    {controls && <>
      <h5>Kontrol Sandbox yang diterima</h5>
      <dl class="tabletop-report-totals">
        <div><dt>Tetapkan hasil</dt><dd>{controls["force-outcome"]}</dd></div>
        <div><dt>Berikan kartu</dt><dd>{controls["grant-card"]}</dd></div>
        <div><dt>Teleportasi</dt><dd>{controls.teleport}</dd></div>
        <div><dt>Jeda / lanjut / maju</dt><dd>{controls.pause} / {controls.resume} / {controls.advance}</dd></div>
      </dl>
      <p>Hasil Sandbox dapat dipengaruhi perintah fasilitator.</p>
    </>}
  </>;
}

export function ClaimPlaytestReport({ room, labelledBy }: { room: TabletopKey; labelledBy?: string }) {
  const [controller] = useState(() => new AbortController());
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => () => controller.abort(), [controller]);

  async function load() {
    setBusy(true);
    setError(false);
    setReport(null);
    try {
      const response = await sendTabletop(room, "read-claim-playtest-report", {}, controller.signal);
      if (controller.signal.aborted) return;
      if (response.ok && response.data.report) setReport(response.data.report);
      else setError(true);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section class="tabletop-playtest-report" aria-labelledby={labelledBy ?? "playtest-report-title"}>
    {!labelledBy && <h5 id="playtest-report-title">Laporan uji privat</h5>}
    <p>Data simulasi. Bukti lapangan tersedia di laporan Uji Lapangan.</p>
    <button type="button" class="secondary" disabled={busy} onClick={() => void load()}>
      {report ? "Perbarui laporan" : "Lihat laporan uji privat"}
    </button>
    {busy && <p role="status">Memuat laporan…</p>}
    {error && <p role="alert">Laporan belum bisa dimuat. Coba lagi.</p>}
    {report?.state === "no-data" && <p role="status">Belum ada sesi dimulai untuk mode ini.</p>}
    {report?.state === "in-progress" && <p role="status">Laporan tersedia setelah sesi berakhir.</p>}
    {report?.state === "insufficient-cohort" && <p role="status">Ringkasan disembunyikan untuk sesi dengan kurang dari {report.minimumTeams} tim.</p>}
    {report?.state === "available" && <>
      <p role="status">{report.mode === "sandbox" ? "Laporan Sandbox tersedia." : "Laporan sesi tersedia."}</p>
      <ReportTotals report={report} />
    </>}
  </section>;
}
