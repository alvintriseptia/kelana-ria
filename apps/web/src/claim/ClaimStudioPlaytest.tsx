import { useEffect, useState } from "preact/hooks";
import type { ClaimStudioPlaytestRoom, RulebookValidationIssue } from "@kelana-ria/contracts";
import { ClaimPlaytestReport } from "./ClaimPlaytestReport";
import { sendTabletop, tabletopError, tabletopLink } from "./tabletop-api";

type SetupReply = {
  ok?: boolean;
  error?: string;
  activeRoom?: ClaimStudioPlaytestRoom;
  latestCompletedRoom?: ClaimStudioPlaytestRoom;
  legacyRoom?: boolean;
  room?: ClaimStudioPlaytestRoom;
  validation?: { errors: RulebookValidationIssue[] };
};

type Props = {
  packId: string;
  version: number;
  onValidationFailed?: (errors: RulebookValidationIssue[]) => void;
};

const modes = [
  { roomMode: "sandbox", label: "Sandbox", description: "Lokasi dan hasil tantangan disimulasikan." },
  { roomMode: "real-gps", label: "Uji Lapangan", description: "Bermain di lokasi. Kapten menggunakan GPS untuk memulai tantangan." },
  { roomMode: "competitive-tabletop", label: "Arsip uji" },
] as const;

export function ClaimStudioPlaytest(props: Props) {
  const [pendingMode, setPendingMode] = useState<string>();
  return <section class="tabletop-setup studio-claim-playtest" aria-labelledby="st-claim-playtest-title" data-testid="studio-claim-playtest">
    <h3 id="st-claim-playtest-title" tabIndex={-1}>Uji Permainan</h3>
    {modes.map(mode => <PlaytestLaunch key={mode.roomMode} {...mode} {...props} pendingMode={pendingMode} setPendingMode={setPendingMode} />)}
  </section>;
}

function PlaytestLaunch({ packId, version, roomMode, label, description, onValidationFailed, pendingMode, setPendingMode }: Props & {
  roomMode: (typeof modes)[number]["roomMode"];
  label: string;
  description?: string;
  pendingMode?: string;
  setPendingMode: (mode: string | undefined) => void;
}) {
  const [controller] = useState(() => new AbortController());
  const [setup, setSetup] = useState<SetupReply>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const key = { packId, version, roomMode };
  const active = setup?.activeRoom;
  const completed = setup?.latestCompletedRoom;
  const report = completed ?? active;
  const legacyOnly = roomMode === "competitive-tabletop";
  const reportId = `st-claim-report-${roomMode}`;

  useEffect(() => {
    void refresh();
    return () => controller.abort();
  }, [controller]);

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      const result = await sendTabletop<SetupReply>(key, "read-claim-playtest-setup", {}, controller.signal);
      if (controller.signal.aborted) return;
      if (result.ok && result.data.ok) setSetup(result.data);
      else setError(tabletopError(result.data.error));
    } catch {
      if (!controller.signal.aborted) setError("Ruang uji belum bisa dimuat. Coba lagi.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  async function launch() {
    if (pendingMode || loading || !setup) return;
    setPendingMode(roomMode);
    setError("");
    try {
      const result = await sendTabletop<SetupReply>(key, "start-claim-playtest", {}, controller.signal);
      if (controller.signal.aborted) return;
      if (result.ok && result.data.ok && result.data.room) {
        location.assign(tabletopLink({ ...key, playtestRoom: result.data.room.playtestRoom }));
        return;
      }
      if (result.data.validation?.errors) onValidationFailed?.(result.data.validation.errors);
      setError(tabletopError(result.data.error));
    } catch {
      if (!controller.signal.aborted) setError("Ruang uji belum bisa dibuat. Coba lagi.");
    } finally {
      if (!controller.signal.aborted) setPendingMode(undefined);
    }
  }

  if (legacyOnly && !report && !setup?.legacyRoom) return null;

  return <div class="studio-claim-playtest-mode">
    {!legacyOnly && <>
      <p>{description}</p>
      {error && <p class="rb-errors" role="alert">{error}</p>}
      {loading && <p role="status">Memeriksa ruang {label}…</p>}
      {!loading && !setup && <button type="button" class="secondary" onClick={() => void refresh()}>Muat ulang {label}</button>}
      {setup && !active && <button type="button" class={roomMode === "sandbox" ? "primary" : "secondary"}
        disabled={loading || Boolean(pendingMode)} onClick={() => void launch()}>
        {pendingMode === roomMode ? `Menyiapkan ${label}…` : `Buka ${label}`}
      </button>}
    </>}
    {active && <>
      <p role="status">{active.phase === "lobby" ? "Ruang tunggu siap" : "Pertandingan berjalan"} · {label}</p>
      <a class="primary" href={tabletopLink({ ...key, playtestRoom: active.playtestRoom })}>Lanjutkan {label}</a>
    </>}
    {completed && <a class="secondary" href={tabletopLink({ ...key, playtestRoom: completed.playtestRoom })}>Hasil terakhir · {label}</a>}
    {setup?.legacyRoom && <a class="secondary" href={tabletopLink(key)}>Buka sesi sebelumnya · {label}</a>}
    {roomMode !== "real-gps" && (report || (roomMode === "sandbox" && setup)) && <details>
      <summary id={reportId}>Laporan privat · {label}</summary>
      {report ? <ClaimPlaytestReport key={report.playtestRoom} labelledBy={reportId}
        room={{ ...key, playtestRoom: report.playtestRoom }} />
        : <p role="status">Belum ada sesi Sandbox baru.</p>}
    </details>}
    {roomMode !== "real-gps" && setup?.legacyRoom && <details>
      <summary id={`${reportId}-legacy`}>Laporan sesi sebelumnya · {label}</summary>
      <ClaimPlaytestReport labelledBy={`${reportId}-legacy`} room={key} />
    </details>}
  </div>;
}
