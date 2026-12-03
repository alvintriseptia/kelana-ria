import type { ClaimTeamRulebookPack } from "@kelana-ria/contracts";
import { useEffect, useRef, useState } from "preact/hooks";
import { copyTabletopText, sendTabletop, tabletopError, tabletopLink, teamName } from "./tabletop-api";
import "./claim-tabletop.css";

const teamIds = ["east", "west", "central", "north", "south", "extra"];
type FieldEdition = { packId: string; version: number; startName?: string } & Pick<ClaimTeamRulebookPack["session"],
  "minTeams" | "maxTeams" | "minTeamSize" | "maxTeamSize" | "durationMs">;
type SetupProps = { accountId: string } & ({ pack: ClaimTeamRulebookPack } | { edition: FieldEdition });

export function ClaimFieldSetup(props: SetupProps) {
  const { accountId } = props;
  const publicEdition = "edition" in props;
  const { packId, version, minTeams, maxTeams, minTeamSize, maxTeamSize, durationMs } = publicEdition ? props.edition : {
    ...props.pack.meta, ...props.pack.session,
  };
  const key = { packId, version, roomMode: "real-gps" as const };
  const link = tabletopLink(key);
  const invitation = new URL(link, location.origin).href;
  const [teamCount, setTeamCount] = useState(minTeams);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [controller] = useState(() => new AbortController());
  const [requestId] = useState(() => crypto.randomUUID());
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => controller.abort(), [controller]);
  useEffect(() => { if (publicEdition) heading.current?.focus(); }, [publicEdition]);
  const teamCounts = Array.from({ length: maxTeams - minTeams + 1 }, (_, index) => minTeams + index);
  const activeTeams = teamIds.slice(0, teamCount);
  return <section class="tabletop-setup" aria-labelledby="claim-field-setup-title">
    <h4 id="claim-field-setup-title" ref={heading} tabIndex={publicEdition ? -1 : undefined}>
      {publicEdition ? "Siapkan tim" : "Siapkan ruang lapangan privat"}
    </h4>
    <p>{durationMs / 3_600_000} jam sejak mulai · {minTeamSize}–{maxTeamSize} pemain per tim · GPS kapten.</p>
    {publicEdition && props.edition.startName && <p>Titik kumpul {props.edition.startName}.</p>}
    <p>{publicEdition ? "Minta peserta mengirim ID akun secara privat. Bagikan tautan lobi setelah tim terbentuk."
      : "Bagikan undangan dan minta peserta mengirim ID akun secara privat. Mulai setelah semua kapten siap. Tim boleh berangkat dari tempat berbeda."}</p>
    {!publicEdition && <div class="tabletop-actions">
      <label>Tautan undangan lapangan<input readOnly value={invitation} /></label>
      <button type="button" class="secondary" onClick={event => {
        const field = event.currentTarget.parentElement?.querySelector("input");
        if (field) copyTabletopText(invitation, field, () => setCopied(true));
      }}>{copied ? "Tautan lapangan disalin" : "Salin undangan lapangan"}</button>
      <a href={link}>Buka lobi lapangan</a>
    </div>}
    <details open={publicEdition || undefined}>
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
          const result = await sendTabletop(key, publicEdition ? "create-public-claim-lobby" : "create-claim-team-lobby",
            publicEdition ? { roster, requestId } : { roster }, controller.signal);
          if (!controller.signal.aborted) {
            if (result.ok && (!publicEdition || result.data.publicRoom)) {
              location.assign(publicEdition ? tabletopLink({ ...key, publicRoom: result.data.publicRoom }) : link);
            }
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
