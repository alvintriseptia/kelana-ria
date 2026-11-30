import { useEffect, useState } from "preact/hooks";
import type { ClaimTeamRulebookPack } from "@kelana-ria/contracts";
import { mountPreact } from "../ui/mount";
import { copyTabletopText, sendTabletop, TABLETOP_TEAMS, tabletopError, tabletopLink, teamName } from "./tabletop-api";
import "./claim-tabletop.css";

export function mountClaimTabletopSetup(root: HTMLElement, pack: ClaimTeamRulebookPack, accountId: string) {
  return mountPreact(root, () => <TabletopSetup pack={pack} accountId={accountId} />);
}

function TabletopSetup({ pack, accountId }: { pack: ClaimTeamRulebookPack; accountId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [controller] = useState(() => new AbortController());
  useEffect(() => () => controller.abort(), [controller]);
  const key = { packId: pack.meta.packId, version: pack.meta.version };
  const link = tabletopLink(key);
  const invite = new URL(link, location.origin).href;
  const landmarks = pack.geography.landmarks;
  const valid = pack.session.minTeams <= 2 && pack.session.maxTeams >= 2 &&
    landmarks.length > 0 && landmarks.every(point => point.challenge);
  return <section class="tabletop-setup" aria-labelledby="tabletop-setup-title">
    <h4 id="tabletop-setup-title">Competitive Tabletop</h4>
    <p>Uji privat dua tim dari versi draf ini. Jalan dan tantangan virtual, tanpa GPS. Kartu taktis belum tersedia.</p>
    <div class="tabletop-actions">
      <label>Tautan undangan<input readOnly value={invite} /></label>
      <button type="button" class="secondary" onClick={event => {
        const field = event.currentTarget.parentElement?.querySelector("input");
        if (field) copyTabletopText(invite, field, () => setCopied(true));
      }}>{copied ? "Tautan disalin" : "Salin undangan"}</button>
      <a href={link}>Buka lobi</a>
    </div>
    <details>
      <summary>Siapkan ruang privat</summary>
      <p>Kirim undangan. Minta peserta masuk dan mengirim ID akun mereka sebelum ruang dibuat. Satu kapten cukup untuk tiap tim uji.</p>
      {!valid && <p role="status">Draf perlu mendukung dua tim dan memiliki tantangan di setiap landmark.</p>}
      <form onSubmit={async event => {
        event.preventDefault();
        if (busy || !valid) return;
        const data = new FormData(event.currentTarget);
        const teams = TABLETOP_TEAMS.map(teamId => {
          const captainId = String(data.get(`${teamId}-captain`)).trim();
          const memberIds = String(data.get(`${teamId}-members`)).split(/[\s,]+/).filter(Boolean);
          return { teamId, captainId, memberIds: [captainId, ...memberIds] };
        });
        const starts = TABLETOP_TEAMS.map(teamId => ({ teamId, landmarkId: String(data.get(`${teamId}-start`)) }));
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
        <div class="tabletop-roster">
          {TABLETOP_TEAMS.map((teamId, index) => <fieldset key={teamId}>
            <legend>{teamName(teamId)}</legend>
            <label>ID akun kapten<input name={`${teamId}-captain`} defaultValue={index === 0 ? accountId : ""} required autoComplete="off" /></label>
            <label>ID anggota lain (opsional)<textarea name={`${teamId}-members`} rows={2} placeholder="Pisahkan dengan koma atau baris baru" /></label>
            <label>Landmark awal<select name={`${teamId}-start`} required>
              {landmarks.map(point => <option key={point.id} value={point.id} selected={point.id === (landmarks[index]?.id ?? landmarks[0]?.id)}>{point.name}</option>)}
            </select></label>
          </fieldset>)}
        </div>
        <label>Rute jalan yang telah disiapkan (JSON)
          <textarea name="routes" rows={5} defaultValue="[]" required spellcheck={false} />
        </label>
        <p class="tabletop-note">Gunakan daftar objek dengan from, to dan path. Path berisi koordinat latitude dan longitude. Rute berlaku dua arah.</p>
        <label>Parameter tantangan per landmark (JSON, opsional)
          <textarea name="challenges" rows={2} defaultValue="[]" spellcheck={false} />
        </label>
        <p class="tabletop-note">Gunakan landmarkId, durationMs dan successProbability (0–1), atau pertahankan [] untuk parameter standar.</p>
        {error && <p role="alert">{error}</p>}
        <button type="submit" class="primary" disabled={!valid || busy}>{busy ? "Menyiapkan ruang…" : "Bekukan draf dan buat lobi"}</button>
      </form>
    </details>
  </section>;
}
