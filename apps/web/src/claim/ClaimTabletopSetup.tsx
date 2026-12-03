import { useEffect, useState } from "preact/hooks";
import type { ClaimTabletopManifestInput, ClaimTeamRulebookPack } from "@kelana-ria/contracts";
import { ClaimPlaytestReport } from "./ClaimPlaytestReport";
import { ClaimFieldSetup } from "./ClaimFieldSetup";
import { mountPreact } from "../ui/mount";
import { copyTabletopText, sendTabletop, TABLETOP_TEAMS, tabletopError, tabletopLink, teamName } from "./tabletop-api";
import "./claim-tabletop.css";

type TabletopPreset = ClaimTabletopManifestInput & { notes?: string };

export function mountClaimTabletopSetup(
  root: HTMLElement,
  pack: ClaimTeamRulebookPack,
  accountId: string,
  preset?: TabletopPreset,
) {
  return mountPreact(root, () => <>
    {pack.session.startPolicy === "dispersed" && <ClaimFieldSetup pack={pack} accountId={accountId} />}
    <TabletopSetup pack={pack} accountId={accountId} preset={preset} />
  </>);
}

function TabletopSetup({ pack, accountId, preset }: { pack: ClaimTeamRulebookPack; accountId: string; preset?: TabletopPreset }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [roomMode, setRoomMode] = useState<"competitive-tabletop" | "sandbox">("competitive-tabletop");
  const [threeTeams, setThreeTeams] = useState(false);
  const [copied, setCopied] = useState(false);
  const [controller] = useState(() => new AbortController());
  useEffect(() => () => controller.abort(), [controller]);
  const key = { packId: pack.meta.packId, version: pack.meta.version, roomMode };
  const link = tabletopLink(key);
  const invite = new URL(link, location.origin).href;
  const landmarks = pack.geography.landmarks;
  const canStageThree = pack.session.maxTeams >= 3;
  const teamIds = threeTeams ? [...TABLETOP_TEAMS, "central"] : TABLETOP_TEAMS;
  const valid = pack.session.minTeams <= teamIds.length && pack.session.maxTeams >= teamIds.length &&
    landmarks.length > 0 && landmarks.every(point => point.challenge);
  const defaultRoutes = preset?.routes ? JSON.stringify(preset.routes, null, 2) : "[]";
  const defaultChallenges = preset?.challenges?.length ? JSON.stringify(preset.challenges, null, 2) : "[]";
  const presetStart = (teamId: string, index: number) =>
    preset?.starts.find(item => item.teamId === teamId)?.landmarkId ?? landmarks[index]?.id ?? landmarks[0]?.id;
  return <section class="tabletop-setup" aria-labelledby="tabletop-setup-title">
    <h4 id="tabletop-setup-title">{roomMode === "sandbox" ? "Sandbox fasilitator" : "Competitive Tabletop"}</h4>
    <label>Mode uji privat
      <select value={roomMode} disabled={busy} onChange={event => {
        setRoomMode(event.currentTarget.value === "sandbox" ? "sandbox" : "competitive-tabletop");
        setCopied(false);
        setError("");
      }}>
        <option value="competitive-tabletop">Competitive Tabletop</option>
        <option value="sandbox">Sandbox fasilitator</option>
      </select>
    </label>
    {roomMode === "sandbox"
      ? <p>Ruang uji terpisah. Fasilitator dapat mengatur waktu, posisi tim, kartu, dan hasil tantangan.</p>
      : <p>Uji privat dari versi draf ini. Jalan dan tantangan virtual tanpa GPS.</p>}
    {preset && <p role="status">
      Rute jalan dan parameter tantangan bawaan kandidat privat ini sudah dimuat otomatis (perkiraan meja, belum terverifikasi lapangan). Tidak perlu impor JSON manual.
    </p>}
    <div class="tabletop-actions">
      <label>Tautan undangan<input readOnly value={invite} /></label>
      <button type="button" class="secondary" onClick={event => {
        const field = event.currentTarget.parentElement?.querySelector("input");
        if (field) copyTabletopText(invite, field, () => setCopied(true));
      }}>{copied ? "Tautan disalin" : "Salin undangan"}</button>
      <a href={link}>Buka lobi</a>
    </div>
    <ClaimPlaytestReport key={roomMode} room={key} />
    <details open={Boolean(preset)}>
      <summary>Siapkan ruang privat</summary>
      <p>Kirim undangan. Minta peserta masuk dan mengirim ID akun mereka sebelum ruang dibuat. Satu kapten cukup untuk tiap tim uji.</p>
      {!valid && <p role="status">Draf perlu mendukung jumlah tim yang dipilih dan memiliki tantangan di setiap landmark.</p>}
      <form onSubmit={async event => {
        event.preventDefault();
        if (busy || !valid) return;
        const data = new FormData(event.currentTarget);
        const teams = teamIds.map(teamId => {
          const captainId = String(data.get(`${teamId}-captain`)).trim();
          const memberIds = String(data.get(`${teamId}-members`)).split(/[\s,]+/).filter(Boolean);
          return { teamId, captainId, memberIds: [captainId, ...memberIds] };
        });
        const starts = teamIds.map(teamId => ({ teamId, landmarkId: String(data.get(`${teamId}-start`)) }));
        let routes: unknown;
        let challenges: unknown;
        try {
          routes = JSON.parse(String(data.get("routes")));
          challenges = JSON.parse(String(data.get("challenges")).trim() || "[]");
          if (!Array.isArray(routes) || !Array.isArray(challenges) || (landmarks.length > 1 && !routes.length)) throw new Error();
        } catch {
          setError("Masukkan daftar JSON rute dan parameter yang valid. Draf dengan beberapa landmark memerlukan rute.");
          return;
        }
        setBusy(true);
        setError("");
        try {
          const result = await sendTabletop(key, "create-claim-team-lobby", {
            roster: teams, speed: Number(data.get("speed")), manifest: { starts, routes, challenges },
          }, controller.signal);
          if (controller.signal.aborted) return;
          if (result.ok) location.assign(link);
          else setError(tabletopError(result.data.error));
        } catch {
          if (!controller.signal.aborted) setError(tabletopError());
        } finally {
          if (!controller.signal.aborted) setBusy(false);
        }
      }}>
        <label>Kecepatan tetap
          <select name="speed">
            <option value="1">1×</option><option value="2" selected>2× · disarankan</option><option value="4">4×</option>
          </select>
        </label>
        {canStageThree && <label>Jumlah tim uji
          <select value={threeTeams ? "3" : "2"} disabled={busy}
            onChange={event => setThreeTeams(event.currentTarget.value === "3")}>
            <option value="2">2 tim</option><option value="3">3 tim · laporan agregat</option>
          </select>
        </label>}
        <div class="tabletop-roster">
          {teamIds.map((teamId, index) => <fieldset key={teamId}>
            <legend>{teamName(teamId)}</legend>
            <label>ID akun kapten<input name={`${teamId}-captain`} defaultValue={index === 0 ? accountId : ""} required autoComplete="off" /></label>
            <label>ID anggota lain (opsional)<textarea name={`${teamId}-members`} rows={2} placeholder="Pisahkan dengan koma atau baris baru" /></label>
            <label>Landmark awal<select name={`${teamId}-start`} required>
              {landmarks.map(point => <option key={point.id} value={point.id} selected={point.id === presetStart(teamId, index)}>{point.name}</option>)}
            </select></label>
          </fieldset>)}
        </div>
        <label>Rute jalan yang telah disiapkan (JSON)
          <textarea name="routes" rows={5} defaultValue={defaultRoutes} required spellcheck={false} />
        </label>
        <p class="tabletop-note">Gunakan daftar objek dengan from, to dan path. Path berisi koordinat latitude dan longitude. Rute berlaku dua arah.</p>
        <label>Parameter tantangan per landmark (JSON, opsional)
          <textarea name="challenges" rows={2} defaultValue={defaultChallenges} spellcheck={false} />
        </label>
        <p class="tabletop-note">Gunakan landmarkId, durationMs dan successProbability (0–1), atau pertahankan [] untuk parameter standar.</p>
        {error && <p role="alert">{error}</p>}
        <button type="submit" class="primary" disabled={!valid || busy}>{busy ? "Menyiapkan ruang…" : "Bekukan draf dan buat lobi"}</button>
      </form>
    </details>
  </section>;
}
