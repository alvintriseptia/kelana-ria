import { CLAIM_TEAM_COLORS, type ClaimInviteTeam, type ClaimTeamColor, type ClaimTeamLobbyView, type ClaimTeamRoomInfo } from "@kelana-ria/contracts";
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { resolveDefaultPlayerName, saveRememberedGuestName } from "../guest-name";
import { LobbyNextAction, LobbySheet, LobbyTokens } from "../player-lobby";
import { copyToClipboard, LobbyInviteSheet, teamVisual } from "../lobby-ui";

type Act = (type: string, fields?: Record<string, unknown>) => Promise<boolean | undefined>;
type NamedLobby = ClaimTeamLobbyView & { invite: NonNullable<ClaimTeamLobbyView["invite"]> };
type TeamNameDraft = { teamId?: string; name: string; submitted: boolean };
type TeamNameEditorProps = {
  draft: TeamNameDraft; busy: boolean; saving: boolean; error?: string;
  onChange: (name: string) => void; onSave: () => void; onCancel: () => void;
};

export function JoinClaimTeam({ teams, busy, act, accountName, focus, error, maxTeamSize }: {
  teams: ClaimInviteTeam[]; busy: boolean; act: Act; accountName?: string; focus?: boolean; error?: string;
  maxTeamSize?: number;
}) {
  const [name, setName] = useState(() => resolveDefaultPlayerName(accountName, ""));
  const [team, setTeam] = useState("");
  const [validation, setValidation] = useState("");
  const isFull = (candidate: ClaimInviteTeam) => candidate.memberCount >= (maxTeamSize ?? Infinity);
  const selected = teams.find(candidate => candidate.teamId === team && !isFull(candidate));
  const input = useRef<HTMLInputElement>(null);
  const teamChoices = useRef<HTMLFieldSetElement>(null);
  useLayoutEffect(() => { if (focus) input.current?.focus({ preventScroll: true }); }, [focus]);
  return <section class="claim-lobby-panel" aria-labelledby="claim-join-title">
    <h2 id="claim-join-title">Gabung Tim</h2>
    {teams.length ? <form class="claim-invite-form player-lobby-join" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      if (!selected) {
        setValidation("Pilih tim yang tersedia.");
        teamChoices.current?.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus();
        return;
      }
      if (await act("join-claim-invite", { name, teamId: selected.teamId }) && !accountName) {
        saveRememberedGuestName(name.trim());
      }
    }}>
      <label>Nama Pemain<input ref={input} value={name} required maxLength={32} autoComplete="nickname"
        onInput={event => setName(event.currentTarget.value)} disabled={busy} /></label>
      <fieldset class="claim-pick-team" disabled={busy} ref={teamChoices}>
        <legend>Pilih tim</legend>
        {teams.map(candidate => <label class="claim-team-choice" key={candidate.teamId}>
          <input type="radio" name="claim-team" value={candidate.teamId} disabled={isFull(candidate)}
            checked={candidate.teamId === selected?.teamId}
            onChange={() => { setTeam(candidate.teamId); setValidation(""); }} />
          <strong>{candidate.name}</strong>
          <span>{candidate.teamId === selected?.teamId ? "✓ Dipilih · " : ""}{candidate.memberCount} pemain{isFull(candidate) ? " · Penuh" : ""}</span>
        </label>)}
      </fieldset>
      {(validation || error) && <p class="player-lobby-error" role="alert">{validation || error}</p>}
      <button type="submit" class="primary" disabled={busy || teams.every(isFull)} aria-label="Gabung Tim">
        {busy ? "Bergabung…" : selected ? `Gabung ${selected.name}` : "Gabung Tim"}
      </button>
    </form> : <p role="status">Menunggu penyelenggara menambahkan tim. Perbarui ruang untuk melihat tim yang tersedia.</p>}
  </section>;
}

export function ClaimCaptainSharingNotice() {
  return <p>Selama pertandingan, posisi GPS kapten otomatis terlihat di peta pemain di ruang ini saat aplikasi terbuka.</p>;
}

export function ClaimInviteLobby({ lobby, info, busy, act, accountName, error, pending, focusTeam, guideOpen, onCloseGuide, captainTransfer, linkOnly }: {
  lobby: NamedLobby; info: ClaimTeamRoomInfo; busy: boolean; act: Act; accountName?: string;
  error?: { action: string; message: string }; pending?: string; focusTeam?: boolean;
  guideOpen: boolean; onCloseGuide: () => void; captainTransfer: (teamId: string) => ComponentChildren;
  linkOnly?: boolean;
}) {
  const { invite, teams, isOrganizer } = lobby;
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareError, setShareError] = useState(false);
  const [sheet, setSheet] = useState<"teams" | "invite" | "join">();
  const [expandedTeam, setExpandedTeam] = useState<string>();
  const [draft, setNameDraft] = useState<TeamNameDraft>();
  const requestId = useRef<string | undefined>(undefined);
  const editorTrigger = useRef<HTMLButtonElement | null>(null);
  const ownHeading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (focusTeam) ownHeading.current?.focus();
  }, [focusTeam, lobby.teamId]);
  const own = teams.find(team => team.teamId === lobby.teamId);
  const needsPlayers = own && lobby.isCaptain && !own.ready && own.memberCount < invite.minTeamSize;
  const atTeamLimit = teams.length >= (invite.maxTeams ?? Infinity);
  const waitingTeams = teams.filter(team => !team.ready || team.memberCount < invite.minTeamSize);
  const firstWaiting = waitingTeams[0];
  const reason = teams.length < invite.minTeams ? `Buat minimal ${invite.minTeams} tim.`
    : firstWaiting ? firstWaiting.memberCount < invite.minTeamSize
      ? `${firstWaiting.name} butuh ${invite.minTeamSize - firstWaiting.memberCount} pemain lagi.`
      : `${firstWaiting.name} menunggu kapten.` : undefined;
  const canStart = !reason;
  const joinError = error?.action === "join-claim-invite" ? error.message : undefined;
  const readyError = error?.action === "set-claim-team-ready" ? error.message : undefined;
  const startError = error?.action === "start-claim-team-match" ? error.message : undefined;
  const nameError = error?.action === "save-claim-invite-team" ? error.message : undefined;
  const savingName = pending === "save-claim-invite-team";
  const nameTeam = teams.find(team => team.teamId === draft?.teamId);
  const nameDraft = draft?.teamId && !nameTeam ? undefined : draft;
  const url = location.href;
  const joinTeam = !own && <JoinClaimTeam teams={teams.map((team, index) => ({ ...team, name: team.name ?? `Tim ${index + 1}` }))}
    accountName={accountName} maxTeamSize={invite.maxTeamSize} busy={busy} error={joinError}
    act={async (type, fields) => {
      const joined = await act(type, fields);
      if (joined) setSheet(undefined);
      return joined;
    }} />;

  async function copy(value: string, confirm: (done: boolean) => void) {
    const done = await copyToClipboard(value);
    confirm(done);
    setShareError(!done);
  }

  function beginNameEdit(trigger: HTMLButtonElement, name = "", teamId?: string) {
    editorTrigger.current = trigger;
    setExpandedTeam(undefined);
    setNameDraft({ name, teamId, submitted: false });
  }

  function endNameEdit() {
    const trigger = editorTrigger.current;
    setNameDraft(undefined);
    requestId.current = undefined;
    requestAnimationFrame(() => {
      if (trigger?.isConnected && !trigger.disabled) trigger.focus({ preventScroll: true });
      else document.getElementById("claim-teams-sheet")?.querySelector<HTMLButtonElement>(".player-lobby-sheet-head > button:last-child")?.focus();
    });
  }

  async function saveName() {
    if (!nameDraft || busy) return;
    const name = nameDraft.name.trim();
    setNameDraft({ ...nameDraft, submitted: true });
    if (!name) return;
    if (nameDraft.teamId && name === nameTeam?.name) {
      endNameEdit();
      return;
    }
    if (!nameDraft.teamId) requestId.current ??= crypto.randomUUID();
    const saved = await act("save-claim-invite-team", nameDraft.teamId
      ? { teamId: nameDraft.teamId, name } : { name, requestId: requestId.current });
    if (saved) endNameEdit();
  }

  const nameEditor: TeamNameEditorProps | undefined = sheet === "teams" && isOrganizer && nameDraft ? {
    draft: nameDraft, busy, saving: savingName,
    error: nameDraft.submitted ? (!nameDraft.name.trim() ? "Isi nama tim." : nameError) : undefined,
    onChange: name => {
      requestId.current = undefined;
      setNameDraft({ ...nameDraft, name, submitted: false });
    },
    onSave: () => void saveName(), onCancel: endNameEdit,
  } : undefined;

  return <>
    <LobbyTokens label="Tim di Ruang" sheetId="claim-teams-sheet" items={teams.map((team, index) => ({
      id: team.teamId, name: team.name ?? `Tim ${index + 1}`, symbol: teamVisual(index).shape, ready: team.ready,
      own: team === own, status: team.ready ? "Siap" : `${team.memberCount} pemain, belum siap`,
    }))} onOpen={id => { setExpandedTeam(id); setSheet("teams"); }} />
    {isOrganizer && <LobbyInviteSheet id="claim-invite-sheet" open={sheet === "invite"} onClose={() => setSheet(undefined)}
      roomCode={invite.code} inviteUrl={url} showRoomCode={!linkOnly} showInviteUrl={false} copiedCode={copiedCode} copiedLink={copiedLink}
        onCopyCode={() => void copy(invite.code, setCopiedCode)}
        onShareInvite={async () => {
          if (typeof navigator.share === "function") {
            try { await navigator.share({ title: invite.title, url }); return; }
            catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
          }
          await copy(url, setCopiedLink);
        }}>
      {shareError && <label>Tautan undangan<input readOnly value={url} onFocus={event => event.currentTarget.select()} /></label>}
    </LobbyInviteSheet>}
    <LobbySheet id="claim-teams-sheet" title="Tim di Ruang" open={sheet === "teams"} onClose={() => setSheet(undefined)}
      headerAction={isOrganizer && !invite.fixedTeams && <button type="button" class="secondary lobby-icon-btn claim-lobby-add-team"
        aria-label="Tambah Tim" title="Tambah Tim" aria-describedby={atTeamLimit ? "claim-team-limit" : undefined}
        disabled={busy || atTeamLimit || Boolean(nameDraft)} onClick={event => beginNameEdit(event.currentTarget)}>+</button>}>
      {nameEditor && !nameEditor.draft.teamId && <AddTeamEditor {...nameEditor} />}
      <ul class="claim-lobby-team-list">
        {teams.map((team, index) => <TeamRow key={team.teamId} lobby={lobby} team={team}
          name={team.name ?? `Tim ${index + 1}`} emblem={teamVisual(index).shape}
          roster={lobby.roster.find(item => item.teamId === team.teamId)} busy={busy} act={act}
          selected={sheet === "teams" && team.teamId === (expandedTeam ?? nameDraft?.teamId ?? own?.teamId)}
          expanded={sheet === "teams" && team.teamId === expandedTeam}
          onToggle={() => setExpandedTeam(expandedTeam === team.teamId ? undefined : team.teamId)}
          editDisabled={busy || Boolean(nameDraft)} onEdit={(trigger, name) => beginNameEdit(trigger, name, team.teamId)}
          nameEditor={nameDraft?.teamId === team.teamId ? nameEditor : undefined}
          captainTransfer={captainTransfer(team.teamId)} />)}
      </ul>
      {isOrganizer && !invite.fixedTeams && atTeamLimit && <p id="claim-team-limit" role="status">Batas {invite.maxTeams} tim tercapai.</p>}
      {error && !joinError && !startError && (!nameError || (draft?.teamId && !nameTeam)) &&
        <p class="player-lobby-error" role="alert">{error.message}</p>}
    </LobbySheet>

    {own && <div class="claim-player-lobby-role" aria-label="Tim kamu" role="region">
      <h2 ref={ownHeading} tabIndex={-1}>{own.name}</h2>
      <span>{lobby.isCaptain ? "Kamu kapten" : "Kamu anggota"}</span>
    </div>}
    {isOrganizer ? <LobbySheet id="claim-join-sheet" title="Pilih tim" open={sheet === "join" && !own} onClose={() => setSheet(undefined)}>
      {joinTeam}
    </LobbySheet> : joinTeam}

    {info.mode === "real-gps" && lobby.isCaptain && <ClaimCaptainSharingNotice />}
    <LobbyNextAction label={`${teams.length - waitingTeams.length} dari ${teams.length} tim siap`}
      reason={needsPlayers ? `${own.name} butuh ${invite.minTeamSize - own.memberCount} pemain lagi.`
        : isOrganizer ? reason || "Semua tim siap." : "Menunggu penyelenggara memulai pertandingan."}
      error={startError || (sheet !== "teams" ? readyError : undefined)}>
      {own && lobby.isCaptain && !own.ready ? <button type="button" class="primary"
        disabled={busy || needsPlayers}
        onClick={() => void act("set-claim-team-ready", { ready: true })}>
        {pending === "set-claim-team-ready" ? "Menyimpan kesiapan…" : "Tim siap"}
      </button>
      : isOrganizer && !own && !canStart ? <button type="button" class="primary" disabled={busy} aria-haspopup="dialog"
        aria-controls="claim-join-sheet" onClick={() => setSheet("join")}>Gabung Tim</button>
      : isOrganizer && <button type="button" class="primary" disabled={busy || !canStart}
        aria-label="Mulai pertandingan" onClick={() => void act("start-claim-team-match")}>
        {pending === "start-claim-team-match" ? "Memulai pertandingan…" : "Mulai pertandingan"}
      </button>}
    </LobbyNextAction>
    {isOrganizer && <button type="button" class="player-lobby-text-button" aria-haspopup="dialog" aria-controls="claim-invite-sheet"
      onClick={() => setSheet("invite")}>Undang</button>}
    {linkOnly && info.mode === "sandbox" && (isOrganizer ? <label class="claim-lobby-clock-speed">
      Kecepatan jam
      <select value={String(info.speed)} disabled={busy} onChange={event => {
        const speed = Number(event.currentTarget.value);
        event.currentTarget.value = String(info.speed);
        void act("set-claim-sandbox-speed", { speed });
      }}>
        <option value="1">1×</option><option value="2">2×</option><option value="4">4×</option>
      </select>
    </label> : <p role="status">Kecepatan jam {info.speed}×</p>)}

    <LobbySheet id="claim-guide-sheet" title="Panduan" open={guideOpen} onClose={onCloseGuide}>
      <p>{info.ownershipPolicy === "first-claim"
        ? "Kuasai landmark terbanyak. Klaim pertama bersifat permanen. Jika seri, tim berbagi kemenangan."
        : "Kuasai landmark terbanyak. Penemuan unik menjadi penentu jika seri."}</p>
      {info.mode !== "real-gps" ? <p>{info.locationMode === "selected-landmark"
        ? "Kapten memilih lokasi virtual tim."
        : "Kapten memilih rute dan memulai tantangan virtual."} Kecepatan jam {info.speed}×.</p> : <>
        {info.briefing && <p>Tim boleh berangkat dari lokasi masing-masing. Waktu berjalan selama {info.briefing.durationMs / 3_600_000} jam sejak pertandingan dimulai.</p>}
        {info.startName && <p>Titik kumpul {info.startName}.</p>}
        <p>Cek akses, jam buka, dan tarif perjalanan. Berhenti di tempat aman sebelum memakai ponsel. Kapten menggunakan GPS saat bermain.</p>
      </>}
    </LobbySheet>
  </>;
}

function TeamRow({ lobby, team, name, emblem, roster, busy, act, selected, expanded, onToggle,
  editDisabled, onEdit, nameEditor, captainTransfer }: {
  lobby: NamedLobby; team: ClaimTeamLobbyView["teams"][number]; roster?: ClaimTeamLobbyView["roster"][number];
  name: string; emblem: string; busy: boolean; act: Act; selected: boolean; expanded: boolean;
  onToggle: () => void; editDisabled: boolean; onEdit: (button: HTMLButtonElement, name: string) => void;
  nameEditor?: TeamNameEditorProps; captainTransfer: ComponentChildren;
}) {
  const { isOrganizer, invite, teams } = lobby;
  const own = lobby.teamId === team.teamId;
  const expandable = isOrganizer || Boolean(roster);
  const otherTeams = teams.filter(candidate => candidate !== team);
  const color = lobbyTeamColor(team, teams.indexOf(team));
  const canMove = otherTeams.length > 0 && (own || (isOrganizer && Boolean(roster)));
  const missing = invite.minTeamSize - team.memberCount;
  const ready = team.ready && missing <= 0;
  const status = ready ? "Siap" : missing > 0 ? `Kurang ${missing}` : "Tunggu kapten";
  const full = team.memberCount >= (invite.maxTeamSize ?? Infinity);
  const metaId = `claim-team-${team.teamId}-meta`;
  const detailId = `claim-team-${team.teamId}-details`;
  const formId = `claim-team-${team.teamId}-rename`;

  return <li data-lobby-selected={selected || undefined}>
    <div class="claim-lobby-team-row" data-expanded={expanded && expandable || undefined}
      onKeyDown={nameEditor ? event => cancelNameEditOnEscape(event, nameEditor) : undefined}>
      <span class="claim-lobby-team-emblem" style={{ borderColor: color }} aria-hidden="true">{emblem}</span>
      {nameEditor ? <form id={formId} class="claim-lobby-inline-name" onSubmit={event => {
        event.preventDefault();
        nameEditor.onSave();
      }}><TeamNameInput label="Nama tim" {...nameEditor} /></form> : <strong class="claim-lobby-team-name">{name}</strong>}
      {expandable && <div class="claim-lobby-team-buttons">
        {isOrganizer && <button class="secondary lobby-icon-btn claim-lobby-team-icon"
          type={nameEditor ? "submit" : "button"} form={nameEditor ? formId : undefined}
          aria-label={nameEditor ? "Simpan nama" : `Ubah nama tim ${name}`}
          title={nameEditor ? "Simpan nama" : "Ubah nama tim"}
          disabled={nameEditor ? nameEditor.busy : editDisabled}
          onClick={nameEditor ? undefined : event => {
            event.preventDefault();
            onEdit(event.currentTarget, name);
          }}>
          <span aria-hidden="true">{nameEditor ? "✓" : "✎"}</span>
        </button>}
        <button type="button" class="secondary lobby-icon-btn claim-lobby-team-icon"
          aria-expanded={nameEditor ? undefined : expanded} aria-controls={nameEditor ? undefined : detailId}
          aria-describedby={nameEditor ? undefined : metaId} disabled={nameEditor?.saving}
          onClick={nameEditor ? nameEditor.onCancel : onToggle}
          aria-label={nameEditor ? "Batal" : `${isOrganizer ? "Kelola" : "Lihat anggota"} ${name}${own ? ", tim kamu" : ""}`}>
          <span class={nameEditor ? undefined : "claim-lobby-team-chevron"} aria-hidden="true">{nameEditor ? "×" : "›"}</span>
        </button>
      </div>}
      <span class="claim-lobby-team-meta" id={metaId}>
        <span>{team.memberCount} pemain</span>
        <span class="claim-lobby-team-readiness" data-ready={ready}>
          {ready && <span aria-hidden="true">✓ </span>}{status}
        </span>
        {full && <span>Penuh</span>}
        {own && <span class="claim-lobby-team-own">Kamu</span>}
      </span>
    </div>
    {nameEditor?.saving && <span class="sr-only" role="status">Menyimpan nama…</span>}
    {nameEditor?.error && <p id="claim-team-name-error" class="claim-lobby-inline-error player-lobby-error" role="alert">{nameEditor.error}</p>}
    {expandable && <div id={detailId} hidden={!expanded}>
      {expanded && <div class="claim-lobby-team-detail">
        <h3>{name}</h3>
        {roster && <ul class="claim-lobby-players">{roster.memberIds.map(id => <li key={id}>
          {invite.names[id]} · {id === roster.captainId ? "Kapten" : "Anggota"}
        </li>)}</ul>}
        {own && lobby.isCaptain && <ClaimTeamColorPicker color={color} busy={busy} act={act} />}
        {captainTransfer}
        {(canMove || own) && <section class="claim-lobby-team-action">
          {canMove && <h4>Pindah tim</h4>}
          <p class="claim-lobby-team-note">{canMove
            ? `${own ? "Pindah atau keluar" : "Pindah tim"} membatalkan kesiapan tim yang berubah.`
            : "Keluar membatalkan kesiapan tim ini."}</p>
          {canMove && <>
            <MovePlayer teams={otherTeams} busy={busy} act={act} maxTeamSize={invite.maxTeamSize} selfId={invite.playerId}
              players={isOrganizer && roster ? roster.memberIds.map(id => ({ id, name: invite.names[id] })) : undefined} />
          </>}
          {own && <button type="button" class="secondary" disabled={busy}
            onClick={() => void act("move-claim-invite-player", { teamId: null })}>Keluar dari tim</button>}
        </section>}
        {own && ready && lobby.isCaptain && <button type="button" class="secondary" disabled={busy}
          onClick={() => void act("set-claim-team-ready", { ready: false })}>Batalkan kesiapan</button>}
        {isOrganizer && !invite.fixedTeams && team.memberCount === 0 && <button type="button" class="secondary" disabled={busy}
          onClick={() => void act("remove-claim-invite-team", { teamId: team.teamId })}>Hapus tim kosong</button>}
      </div>}
    </div>}
  </li>;
}

export function lobbyTeamColor(team: ClaimTeamLobbyView["teams"][number], index: number) {
  return team.color ?? CLAIM_TEAM_COLORS[index % CLAIM_TEAM_COLORS.length].value;
}

export function ClaimTeamColorPicker({ color, busy, act }: { color: ClaimTeamColor; busy: boolean; act: Act }) {
  return <label class="rb-field claim-team-color-field">
    <span><span class="claim-team-color-swatch" style={{ backgroundColor: color }} aria-hidden="true" /> Warna tim</span>
    <select value={color} disabled={busy} onChange={event => {
      const next = event.currentTarget.value;
      event.currentTarget.value = color;
      void act("set-claim-team-color", { color: next });
    }}>
      {CLAIM_TEAM_COLORS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </label>;
}

function TeamNameInput({ label, draft, saving, error, onChange }: Pick<TeamNameEditorProps, "draft" | "saving" | "error" | "onChange"> & { label: string }) {
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  return <input ref={input} aria-label={label} required maxLength={32} value={draft.name}
    readOnly={saving} aria-invalid={error ? true : undefined} aria-describedby={error ? "claim-team-name-error" : undefined}
    onInput={event => onChange(event.currentTarget.value)} />;
}

function cancelNameEditOnEscape(event: KeyboardEvent, editor: TeamNameEditorProps) {
  if (event.key !== "Escape" || editor.saving) return;
  event.preventDefault();
  event.stopPropagation();
  editor.onCancel();
}

function AddTeamEditor(editor: TeamNameEditorProps) {
  return <form class="claim-lobby-name-editor" onKeyDown={event => cancelNameEditOnEscape(event, editor)} onSubmit={event => {
    event.preventDefault();
    editor.onSave();
  }}>
    <label>Nama tim baru<TeamNameInput label="Nama tim baru" {...editor} /></label>
    {editor.error && <p id="claim-team-name-error" class="player-lobby-error" role="alert">{editor.error}</p>}
    <div class="tabletop-actions">
      <button type="submit" class="secondary" disabled={editor.busy}>{editor.saving ? "Menyimpan…" : "Simpan tim"}</button>
      <button type="button" class="secondary" disabled={editor.saving} onClick={editor.onCancel}>Batal</button>
    </div>
  </form>;
}

function MovePlayer({ teams, busy, act, players, maxTeamSize, selfId }: {
  teams: ClaimTeamLobbyView["teams"]; busy: boolean; act: Act; players?: { id: string; name: string }[];
  maxTeamSize?: number; selfId: string | null;
}) {
  const isFull = (team: ClaimTeamLobbyView["teams"][number]) => team.memberCount >= (maxTeamSize ?? Infinity);
  return <form class="tabletop-actions" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const teamId = data.get("team");
    const player = data.get("player");
    const memberId = player && player !== selfId ? player : undefined;
    if (teamId && await act("move-claim-invite-player", { teamId, memberId })) form.reset();
  }}>
    {players && <label>Pemain<select name="player" required aria-label="Pemain" disabled={busy}>
      <option value="">Pilih pemain</option>
      {players.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}
    </select></label>}
    <label>Pindah ke
      <select name="team" required aria-label="Pindah ke" disabled={busy}>
        <option value="">Pilih tim</option>
        {teams.map(team => <option key={team.teamId} value={team.teamId} disabled={isFull(team)}>
          {team.name}{isFull(team) ? " · Penuh" : ""}
        </option>)}
      </select>
    </label>
    <button type="submit" class="secondary" disabled={busy || teams.every(isFull)}>Pindahkan</button>
  </form>;
}
