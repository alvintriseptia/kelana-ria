import type { ClaimInviteTeam, ClaimTeamLobbyView, ClaimTeamRoomInfo } from "@kelana-ria/contracts";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { resolveDefaultPlayerName, saveRememberedGuestName } from "../guest-name";
import { copyToClipboard, LobbyInviteCard, openQrModal } from "../lobby-ui";

type Act = (type: string, fields?: Record<string, unknown>) => Promise<boolean | undefined>;
type NamedLobby = ClaimTeamLobbyView & { invite: NonNullable<ClaimTeamLobbyView["invite"]> };

export function JoinClaimTeam({ teams, busy, act, accountName, focus }: {
  teams: ClaimInviteTeam[]; busy: boolean; act: Act; accountName?: string; focus?: boolean;
}) {
  const [name, setName] = useState(() => resolveDefaultPlayerName(accountName, ""));
  const [team, setTeam] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focus) input.current?.focus({ preventScroll: true }); }, [focus]);
  return <section class="claim-lobby-panel" aria-labelledby="claim-join-title">
    <h2 id="claim-join-title">Gabung Tim</h2>
    {teams.length ? <form class="claim-invite-form" onSubmit={async event => {
      event.preventDefault();
      if (await act("join-claim-invite", { name, teamId: team }) && !accountName) saveRememberedGuestName(name.trim());
    }}>
      <label>Nama Pemain<input ref={input} value={name} required maxLength={32} autoComplete="nickname"
        onInput={event => setName(event.currentTarget.value)} disabled={busy} /></label>
      <label>Tim<select value={team} required onChange={event => setTeam(event.currentTarget.value)} disabled={busy}>
        <option value="">Pilih tim</option>
        {teams.map(team => <option key={team.teamId} value={team.teamId}>{team.name} · {team.memberCount} pemain</option>)}
      </select></label>
      <button type="submit" class="primary" disabled={busy}>{busy ? "Bergabung…" : "Gabung Tim"}</button>
    </form> : <p role="status">Menunggu penyelenggara menambahkan tim. Perbarui ruang untuk melihat tim yang tersedia.</p>}
  </section>;
}

export function ClaimInviteLobby({ lobby, info, busy, act, accountName, onClose, children }: {
  lobby: NamedLobby; info: ClaimTeamRoomInfo; busy: boolean; act: Act; accountName?: string;
  onClose: () => void; children: ComponentChildren;
}) {
  const { invite, teams, isOrganizer } = lobby;
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareError, setShareError] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const requestId = useRef<string | undefined>(undefined);
  const newNameInput = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (adding) newNameInput.current?.focus(); }, [adding]);
  const own = teams.find(team => team.teamId === lobby.teamId);
  const otherTeams = teams.filter(team => team !== own);
  const canStart = teams.length >= invite.minTeams && teams.every(team => team.ready && team.memberCount >= invite.minTeamSize);
  const url = location.href;

  async function copy(value: string, confirm: (done: boolean) => void) {
    const done = await copyToClipboard(value);
    confirm(done);
    setShareError(!done);
  }

  return <>
    {isOrganizer && <div class="claim-lobby-panel">
      <LobbyInviteCard roomCode={invite.code} inviteUrl={url} showInviteUrl={false} copiedCode={copiedCode} copiedLink={copiedLink}
        onCopyCode={() => void copy(invite.code, setCopiedCode)}
        onShareInvite={async () => {
          if (typeof navigator.share === "function") {
            try { await navigator.share({ title: invite.title, url }); return; }
            catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
          }
          await copy(url, setCopiedLink);
        }} onShowQr={() => openQrModal({ roomCode: invite.code, inviteUrl: url, title: invite.title })} />
      {shareError && <label>Tautan undangan<input readOnly value={url} onFocus={event => event.currentTarget.select()} /></label>}
    </div>}
    {own ? <section class="claim-lobby-panel" aria-label="Tim kamu">
      <h2>{own.name}</h2>
      <p>{lobby.isCaptain ? "Kamu kapten" : "Kamu anggota"} · {own.memberCount} pemain</p>
      {lobby.isCaptain && <>
        <p>Kuasai landmark terbanyak bersama tim. Cek akses dan jam buka, lalu berhenti di tempat aman sebelum memakai GPS atau menjawab tantangan.</p>
        <button type="button" class="primary" disabled={busy || own.memberCount < invite.minTeamSize}
          onClick={() => void act("set-claim-team-ready", { ready: !own.ready })}>{own.ready ? "Batalkan kesiapan" : "Tim siap"}</button>
      </>}
      <details class="tabletop-menu">
        <summary>Pindah atau keluar dari tim</summary>
        {otherTeams.length > 0 && <MovePlayer teams={otherTeams} busy={busy} act={act} />}
        <button type="button" class="secondary" disabled={busy}
          onClick={() => void act("move-claim-invite-player", { teamId: null })}>Keluar dari tim</button>
      </details>
    </section> : <JoinClaimTeam teams={teams.map(team => ({ ...team, name: team.name ?? team.teamId }))}
      accountName={accountName} busy={busy} act={act} />}

    {isOrganizer && <section class="claim-lobby-panel" aria-label="Mulai permainan">
      <p role="status">{canStart ? "Semua tim siap." : `Siapkan minimal ${invite.minTeams} tim dengan ${invite.minTeamSize} pemain per tim. Setiap kapten perlu menyatakan siap.`}</p>
      <button type="button" class="primary" disabled={busy || !canStart}
        onClick={() => void act("start-claim-team-match")}>Mulai pertandingan</button>
    </section>}

    <section class="claim-lobby-panel" aria-labelledby="claim-lobby-teams">
      <div class="claim-lobby-team-summary">
        <h2 id="claim-lobby-teams">Tim di Ruang</h2>
        <span>{teams.length} tim · {teams.reduce((total, team) => total + team.memberCount, 0)} pemain</span>
      </div>
      {isOrganizer && <>
        <p>Disarankan 2–4 tim dengan 2–3 pemain per tim untuk 13 landmark. Untuk rombongan besar, beberapa ruang memberi setiap tim lebih banyak pilihan landmark.</p>
        {adding ? <form class="claim-invite-form" onSubmit={async event => {
          event.preventDefault();
          requestId.current ??= crypto.randomUUID();
          if (await act("save-claim-invite-team", { name: newName, requestId: requestId.current })) {
            setNewName("");
            requestId.current = undefined;
            setAdding(false);
            requestAnimationFrame(() => addButton.current?.focus());
          }
        }}>
          <label>Nama tim baru<input ref={newNameInput} value={newName} required maxLength={32} disabled={busy}
            onInput={event => {
              setNewName(event.currentTarget.value);
              requestId.current = undefined;
            }} /></label>
          <div class="tabletop-actions">
            <button type="submit" class="primary" disabled={busy}>Simpan tim</button>
            <button type="button" class="secondary" disabled={busy} onClick={() => {
              setNewName("");
              requestId.current = undefined;
              setAdding(false);
              requestAnimationFrame(() => addButton.current?.focus());
            }}>Batal</button>
          </div>
        </form> : <button ref={addButton} type="button" class="secondary" disabled={busy} onClick={() => setAdding(true)}>Tambah Tim</button>}
      </>}
      <ul class="claim-lobby-team-list">
        {teams.map(team => {
          const roster = lobby.roster.find(item => item.teamId === team.teamId);
          const label = team.name ?? team.teamId;
          const status = team.memberCount < invite.minTeamSize
            ? `Butuh ${invite.minTeamSize - team.memberCount} pemain lagi` : team.ready ? "Siap" : "Menunggu kapten";
          return <li key={team.teamId}>
            <div class="claim-lobby-team-summary">
              <strong>{label}{team === own && <small> · Tim kamu</small>}</strong>
              <span>{team.memberCount} pemain · {status}</span>
            </div>
            {(isOrganizer || roster) && <TeamDetails lobby={lobby} team={team} roster={roster} busy={busy} act={act} />}
          </li>;
        })}
      </ul>
      {children}
    </section>

    <section class="claim-lobby-panel" aria-label="Persiapan pertandingan">
      <details class="tabletop-menu">
        <summary>Aturan dan panduan keberangkatan</summary>
        <p>Kuasai landmark terbanyak. Klaim pertama bersifat permanen. Jika seri, tim berbagi kemenangan.</p>
        {info.briefing && <p>Tim boleh berangkat dari lokasi masing-masing. Waktu berjalan selama {info.briefing.durationMs / 3_600_000} jam sejak pertandingan dimulai.</p>}
        <p>Cek akses, jam buka, dan tarif perjalanan. Berhenti di tempat aman sebelum memakai ponsel. Kapten menggunakan GPS saat bermain.</p>
      </details>
      {isOrganizer ? <button type="button" class="secondary" disabled={busy} onClick={async () => {
        if (window.confirm("Tutup lobi ini?") && await act("close-claim-team-lobby")) onClose();
      }}>Tutup lobi</button> : <p role="status">Menunggu penyelenggara memulai pertandingan.</p>}
    </section>
  </>;
}

function TeamDetails({ lobby, team, roster, busy, act }: {
  lobby: NamedLobby; team: ClaimTeamLobbyView["teams"][number]; roster?: ClaimTeamLobbyView["roster"][number];
  busy: boolean; act: Act;
}) {
  const [open, setOpen] = useState(false);
  const { isOrganizer, invite, teams } = lobby;
  const label = team.name ?? team.teamId;
  return <details class="tabletop-menu" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{isOrganizer ? `Kelola ${label}` : "Lihat anggota"}</summary>
    {open && <>
      {isOrganizer && <RenameTeam key={label} teamId={team.teamId} name={label} busy={busy} act={act} />}
      {roster && <ul class="claim-lobby-players">{roster.memberIds.map(id => <li key={id}>
        {invite.names[id]} · {id === roster.captainId ? "Kapten" : "Anggota"}
      </li>)}</ul>}
      {isOrganizer && roster && teams.length > 1 && <MovePlayer teams={teams.filter(candidate => candidate !== team)}
        busy={busy} act={act} players={roster.memberIds.map(id => ({ id, name: invite.names[id] }))} />}
      {isOrganizer && team.memberCount === 0 && <button type="button" class="secondary" disabled={busy}
        onClick={() => void act("remove-claim-invite-team", { teamId: team.teamId })}>Hapus tim kosong</button>}
    </>}
  </details>;
}

function RenameTeam({ teamId, name, busy, act }: { teamId: string; name: string; busy: boolean; act: Act }) {
  return <form class="tabletop-actions" onSubmit={event => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("name");
    if (typeof value === "string" && value.trim() !== name) void act("save-claim-invite-team", { teamId, name: value });
  }}>
    <label>Nama tim<input name="name" defaultValue={name} required maxLength={32} disabled={busy} /></label>
    <button type="submit" class="secondary" disabled={busy}>Simpan nama</button>
  </form>;
}

function MovePlayer({ teams, busy, act, players }: {
  teams: ClaimTeamLobbyView["teams"]; busy: boolean; act: Act; players?: { id: string; name: string }[];
}) {
  return <form class="tabletop-actions" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const teamId = data.get("team");
    const memberId = data.get("player") ?? undefined;
    if (teamId && await act("move-claim-invite-player", { teamId, memberId })) form.reset();
  }}>
    {players && <label>Pemain<select name="player" required disabled={busy}>
      <option value="">Pilih pemain</option>
      {players.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}
    </select></label>}
    <label>Pindah ke
      <select name="team" required disabled={busy}>
        <option value="">Pilih tim</option>
        {teams.map(team => <option key={team.teamId} value={team.teamId}>{team.name}</option>)}
      </select>
    </label>
    <button type="submit" class="secondary" disabled={busy}>Pindahkan</button>
  </form>;
}
