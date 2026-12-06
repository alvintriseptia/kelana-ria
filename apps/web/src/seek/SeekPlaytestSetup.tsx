import { useEffect, useState } from "preact/hooks";
import type {
  RulebookValidationIssue,
  SeekPlaytestMode,
  SeekPlaytestReport,
  SeekPlaytestRoomSummary,
  SeekPlaytestSpeed,
} from "@kelana-ria/contracts";
import { copyToClipboard } from "../lobby-ui";
import { fetchApiJson } from "../player-errors";
import { mountPreact } from "../ui/mount";
import "../claim/claim-tabletop.css";

type SeekPlaytestSetupOptions = {
  packId: string;
  version: number;
  hostName: string;
  disabled?: boolean;
  saveIfDirty: () => Promise<boolean>;
  onValidationFailed?: (errors: RulebookValidationIssue[]) => void;
};

const phaseNames: Record<string, string> = {
  lobby: "Ruang Tunggu",
  head_start: "Fase Sembunyi",
  seeking: "Fase Cari",
  regroup: "Berkumpul Kembali",
  finished: "Selesai",
  void: "Batal",
  incomplete: "Belum Tuntas",
  canceled: "Dibatalkan",
};

const outcomeNames: Record<string, string> = {
  scored: "Pertandingan selesai",
  forfeit: "Selesai lebih awal",
  missed_lock: "Batas kunci terlewat",
  regroup_timeout: "Waktu berkumpul habis",
  canceled: "Ruang ditutup",
};

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return min > 0 ? `${min} mnt ${sec} dtk` : `${sec} dtk`;
}

function inviteLinkFor(roomCode: string): string {
  return new URL(`/?play=rulebook-seek&room=${encodeURIComponent(roomCode)}`, location.origin).href;
}

function SeekPlaytestReportCard({
  packId,
  version,
  mode,
}: {
  packId: string;
  version: number;
  mode: SeekPlaytestMode;
}) {
  const [controller] = useState(() => new AbortController());
  const [report, setReport] = useState<SeekPlaytestReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => () => controller.abort(), [controller]);
  useEffect(() => {
    setReport(null);
    setError(false);
  }, [packId, version, mode]);

  async function load() {
    setBusy(true);
    setError(false);
    setReport(null);
    try {
      const { ok, data } = await fetchApiJson<{ ok?: boolean; report?: SeekPlaytestReport }>(
        "/api/rulebooks",
        {
          signal: controller.signal,
          body: { type: "read-seek-playtest-report", packId, version, playtestMode: mode },
        },
      );
      if (controller.signal.aborted) return;
      if (ok && data.ok && data.report) setReport(data.report);
      else setError(true);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section class="tabletop-playtest-report" aria-labelledby="seek-playtest-report-title" data-testid="seek-playtest-report">
      <h5 id="seek-playtest-report-title">Laporan uji privat</h5>
      <p>Data simulasi. Bukti lapangan tersedia di laporan Uji Lapangan.</p>
      <button type="button" class="secondary" disabled={busy} onClick={() => void load()}>
        {report ? "Perbarui laporan" : "Lihat laporan uji privat"}
      </button>
      {busy && <p role="status">Memuat laporan…</p>}
      {error && <p role="alert">Laporan belum bisa dimuat. Coba lagi.</p>}
      {report?.state === "no-data" && <p role="status">Belum ada sesi dimulai untuk mode ini.</p>}
      {report?.state === "in-progress" && (
        <p role="status">
          Laporan tersedia setelah sesi berakhir{report.roomCode ? ` (Ruang ${report.roomCode})` : ""}.
        </p>
      )}
      {report?.state === "available" && (
        <>
          <p role="status">
            Laporan {report.mode === "sandbox" ? "Sandbox" : "Uji Meja"} tersedia · Ruang <code>{report.roomCode}</code>.
          </p>
          <p>
            Kecepatan {report.speed}× · {report.playersCount} pemain · {report.turnsCompleted}/{report.totalPlannedTurns} giliran ·{" "}
            {formatDuration(report.durationGameMs)} ({outcomeNames[report.outcomeReason] ?? report.outcomeReason})
          </p>
          <dl class="tabletop-report-totals">
            <div><dt>Petunjuk diajukan</dt><dd>{report.questions.asked} ({report.questions.answered} terjawab · {report.questions.vetoed} veto · {report.questions.timedOut} habis waktu)</dd></div>
            <div><dt>Aktivasi kartu</dt><dd>{report.cardActivations} kartu · {report.cursesApplied} kutukan</dd></div>
          </dl>
          {report.controls && (
            <>
              <h5>Kontrol Sandbox yang diterima</h5>
              <dl class="tabletop-report-totals">
                <div><dt>Jeda / Lanjut</dt><dd>{report.controls.pause} / {report.controls.resume}</dd></div>
                <div><dt>Majukan / Akhir fase</dt><dd>{report.controls.advance} / {report.controls["phase-end"]}</dd></div>
                <div><dt>Berikan kartu</dt><dd>{report.controls["grant-card"]}</dd></div>
              </dl>
              <p>Hasil Sandbox dapat dipengaruhi perintah fasilitator.</p>
            </>
          )}
        </>
      )}
    </section>
  );
}

function SeekPlaytestWorkbench({
  packId,
  version,
  hostName,
  disabled = false,
  saveIfDirty,
  onValidationFailed,
}: SeekPlaytestSetupOptions) {
  const [controller] = useState(() => new AbortController());
  const [mode, setMode] = useState<SeekPlaytestMode>("sandbox");
  const [speed, setSpeed] = useState<SeekPlaytestSpeed>(1);
  const [rooms, setRooms] = useState<SeekPlaytestRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => () => controller.abort(), [controller]);

  async function refreshRooms() {
    setLoadingRooms(true);
    try {
      const { ok, data } = await fetchApiJson<{ ok?: boolean; rooms?: SeekPlaytestRoomSummary[] }>(
        "/api/rulebooks",
        {
          signal: controller.signal,
          body: { type: "list-seek-playtests", packId, version },
        },
      );
      if (!controller.signal.aborted && ok && data.ok && Array.isArray(data.rooms)) {
        setRooms(data.rooms);
      }
    } catch {
      // Keep previous list on transient read error.
    } finally {
      if (!controller.signal.aborted) setLoadingRooms(false);
    }
  }

  useEffect(() => {
    void refreshRooms();
  }, [packId, version]);

  const activeForMode = rooms.find((room) => room.mode === mode && room.active);

  async function createAndOpenRoom(openImmediately: boolean) {
    if (busy || disabled) return;
    setError("");
    setStatus("");
    setBusy(true);
    try {
      const saved = await saveIfDirty();
      if (!saved || controller.signal.aborted) return;
      const { ok, data } = await fetchApiJson<{
        ok?: boolean;
        roomCode?: string;
        validation?: { errors: RulebookValidationIssue[] };
        error?: string;
      }>("/api/rulebooks", {
        signal: controller.signal,
        body: {
          type: "start-draft-playtest",
          packId,
          version,
          playtestMode: mode,
          speed,
          hostName,
        },
      });
      if (controller.signal.aborted) return;
      if (ok && data.ok && data.roomCode) {
        if (openImmediately) {
          location.assign(`/?play=rulebook-seek&room=${encodeURIComponent(data.roomCode)}`);
          return;
        }
        setStatus(`Ruang uji ${data.roomCode} siap. Bagikan tautan undangan atau buka lobi.`);
        await refreshRooms();
      } else if (data.error === "validation-failed" && data.validation?.errors?.length) {
        onValidationFailed?.(data.validation.errors);
        setError("Perbaiki temuan validasi sebelum membuka ruang uji.");
      } else {
        setError(data.error ? `Gagal membuka ruang uji (${data.error}).` : "Gagal membuka ruang uji.");
      }
    } catch {
      if (!controller.signal.aborted) setError("Gagal menghubungi server. Coba lagi.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function closeRoom(roomCode: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const { ok, data } = await fetchApiJson<{ ok?: boolean; error?: string }>("/api/rulebooks", {
        signal: controller.signal,
        body: { type: "close-seek-playtest", roomCode },
      });
      if (controller.signal.aborted) return;
      if (ok && data.ok) {
        setStatus(`Ruang uji ${roomCode} ditutup.`);
        await refreshRooms();
      } else {
        setError("Gagal menutup ruang uji.");
      }
    } catch {
      if (!controller.signal.aborted) setError("Gagal menghubungi server.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section class="tabletop-setup" aria-labelledby="seek-playtest-setup-title" data-testid="seek-playtest-setup">
      <h4 id="seek-playtest-setup-title" tabIndex={-1}>
        {mode === "sandbox" ? "Sandbox fasilitator" : "Uji Meja (Virtual)"}
      </h4>
      <label class="rb-field">
        <span>Mode uji privat</span>
        <select
          id="st-seek-playtest-mode"
          value={mode}
          disabled={busy || disabled}
          onChange={(event) => {
            const next: SeekPlaytestMode = event.currentTarget.value === "tabletop" ? "tabletop" : "sandbox";
            setMode(next);
            setSpeed(next === "tabletop" ? 2 : 1);
            setError("");
            setStatus("");
          }}
        >
          <option value="sandbox">Sandbox fasilitator</option>
          <option value="tabletop">Uji Meja (Virtual)</option>
        </select>
      </label>
      <p>
        {mode === "sandbox"
          ? "Ruang uji terpisah. Host dapat menjeda atau memajukan waktu, melompat fase, memilih lokasi simulasi, dan memberikan kartu."
          : "Uji privat tanpa GPS dengan titik lokasi virtual dan kecepatan jam tetap tanpa kontrol fasilitator."}
      </p>
      <label class="rb-field">
        <span>Kecepatan tetap</span>
        <select
          id="st-seek-playtest-speed"
          value={String(speed)}
          disabled={busy || disabled}
          onChange={(event) => {
            const parsed = Number(event.currentTarget.value);
            if (parsed === 1 || parsed === 2 || parsed === 4) setSpeed(parsed);
          }}
        >
          <option value="1">1×</option>
          <option value="2">2× · disarankan</option>
          <option value="4">4×</option>
        </select>
      </label>

      {error && <p role="alert" class="rb-errors">{error}</p>}
      {status && <p role="status">{status}</p>}

      <div class="tabletop-actions">
        <button
          type="button"
          class="primary"
          data-testid="studio-playtest-btn"
          data-action="studio-seek-playtest-launch"
          disabled={busy || disabled}
          onClick={() => void createAndOpenRoom(true)}
        >
          {busy ? "Menyiapkan ruang…" : "Buat & Buka Ruang Uji"}
        </button>
        <button
          type="button"
          class="secondary"
          data-testid="studio-playtest-create-link"
          disabled={busy || disabled}
          onClick={() => void createAndOpenRoom(false)}
        >
          Buat Tautan Saja
        </button>
      </div>

      {!loadingRooms && activeForMode && (
        <div class="tabletop-actions" data-testid="seek-playtest-active-room">
          <p>
            Ruang aktif <code>{activeForMode.roomCode}</code> · {phaseNames[activeForMode.phase] ?? activeForMode.phase} ·{" "}
            {activeForMode.players}/{activeForMode.maxPlayers} pemain · {activeForMode.speed}×
            {activeForMode.paused ? " · Dijeda" : ""}
          </p>
          <label class="rb-field">
            <span>Tautan undangan</span>
            <input readOnly value={inviteLinkFor(activeForMode.roomCode)} />
          </label>
          <button
            type="button"
            class="secondary"
            onClick={async () => {
              const ok = await copyToClipboard(inviteLinkFor(activeForMode.roomCode));
              if (ok) setCopiedCode(activeForMode.roomCode);
            }}
          >
            {copiedCode === activeForMode.roomCode ? "Tautan disalin" : "Salin undangan"}
          </button>
          <a class="secondary" href={`/?play=rulebook-seek&room=${encodeURIComponent(activeForMode.roomCode)}`}>
            Buka lobi
          </a>
          <button
            type="button"
            class="studio-tool"
            disabled={busy}
            onClick={() => void closeRoom(activeForMode.roomCode)}
          >
            Tutup ruang
          </button>
        </div>
      )}

      <SeekPlaytestReportCard packId={packId} version={version} mode={mode} />
    </section>
  );
}

export function mountSeekPlaytestSetup(
  root: HTMLElement,
  options: SeekPlaytestSetupOptions,
): () => void {
  return mountPreact(root, () => <SeekPlaytestWorkbench {...options} />);
}
