import type { ClaimTeamRulebookPack } from "@kelana-ria/contracts";
import { useEffect, useRef, useState } from "preact/hooks";
import { sendTabletop, tabletopError, tabletopLink, teamName } from "./tabletop-api";
import "./claim-tabletop.css";

const teamIds = ["east", "west", "central", "north", "south", "extra"];
type FieldEdition = { packId: string; version: number; startName?: string } & Pick<ClaimTeamRulebookPack["session"],
  "minTeams" | "maxTeams" | "minTeamSize" | "maxTeamSize" | "durationMs">;
export function ClaimFieldSetup({ accountId, edition }: { accountId: string; edition: FieldEdition }) {
  const { packId, version, minTeams, maxTeams, minTeamSize, maxTeamSize, durationMs } = edition;
  const key = { packId, version, roomMode: "real-gps" as const };
  const [teamCount, setTeamCount] = useState(minTeams);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [controller] = useState(() => new AbortController());
  const [requestId] = useState(() => crypto.randomUUID());
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => controller.abort(), [controller]);
  useEffect(() => { heading.current?.focus(); }, []);
  const teamCounts = Array.from({ length: maxTeams - minTeams + 1 }, (_, index) => minTeams + index);
  const activeTeams = teamIds.slice(0, teamCount);
  return <section class="tabletop-setup" aria-labelledby="claim-field-setup-title">
    <h4 id="claim-field-setup-title" ref={heading} tabIndex={-1}>Siapkan tim</h4>
    <p>{durationMs / 3_600_000} jam sejak mulai · {minTeamSize}–{maxTeamSize} pemain per tim · GPS kapten.</p>
    {edition.startName && <p>Titik kumpul {edition.startName}.</p>}
    <p>Minta peserta mengirim ID akun secara privat. Bagikan tautan lobi setelah tim terbentuk.</p>
    <details open>
      <summary>Susun tim lapangan</summary>
      <form onSubmit={async event => {
        event.preventDefault();
        if (busy) return;
        const data = new FormData(event.currentTarget);
        const roster = activeTeams.map(teamId => {
          const captainId = String(data.get(`${teamId}-captain`)).trim();
          const members = String(data.get(`${teamId}-members`)).trim().split(/[\s,]+/).filter(Boolean);
          return { teamId, captainId, memberIds: [captainId, ...members] };
        });
        const members = roster.flatMap(team => team.memberIds);
        if (roster.some(team => !team.captainId || team.memberIds.length < minTeamSize || team.memberIds.length > maxTeamSize) ||
            members.length !== new Set(members).size) {
          setError(`Isi ${minTeamSize}–${maxTeamSize} ID akun berbeda per tim, termasuk kapten. Setiap akun hanya boleh masuk satu tim.`);
          return;
        }
        setError("");
        setBusy(true);
        try {
          const result = await sendTabletop(key, "create-public-claim-lobby", { roster, requestId }, controller.signal);
          if (!controller.signal.aborted) {
            if (result.ok && result.data.publicRoom) location.assign(tabletopLink({ ...key, publicRoom: result.data.publicRoom }));
            else setError(tabletopError(result.data.error));
          }
        } catch {
          if (!controller.signal.aborted) setError(tabletopError());
        } finally {
          if (!controller.signal.aborted) setBusy(false);
        }
      }}>
        <label>Jumlah tim lapangan
          <select value={teamCount} disabled={busy} onChange={event => setTeamCount(Number(event.currentTarget.value))}>
            {teamCounts.map(count => <option key={count} value={count}>{count} tim</option>)}
          </select>
        </label>
        <div class="tabletop-roster">
          {teamIds.slice(0, maxTeams).map((teamId, index) => <fieldset key={teamId} hidden={index >= teamCount} disabled={busy || index >= teamCount}>
            <legend>{teamName(teamId)}</legend>
            <label>ID akun kapten<input name={`${teamId}-captain`} defaultValue={index === 0 ? accountId : ""} required autoComplete="off" /></label>
            <label>ID anggota lain<textarea name={`${teamId}-members`} required={minTeamSize > 1} rows={2} placeholder="Pisahkan dengan koma atau baris baru" /></label>
          </fieldset>)}
        </div>
        {error && <p role="alert">{error}</p>}
        <button type="submit" class="primary" disabled={busy}>{busy ? "Menyiapkan lobi…" : "Buat lobi lapangan"}</button>
      </form>
    </details>
  </section>;
}
