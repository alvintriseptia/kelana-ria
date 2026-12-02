import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { animateSheetIn } from "../game-motion";
import type { TeamRow } from "./ClaimExperience";
import "./entry.css";

export type RosterTeam = Omit<TeamRow, "standing"> & {
  memberCount: number;
  ready: boolean;
  members?: { id: string; name: string; imageUrl?: string; captain: boolean; viewer: boolean }[];
};

export type EntryRoom = {
  edition: string;
  roomCode: string;
  art: string;
  ownTeamId: string | null;
  teams: RosterTeam[];
};

export type PreparationTask = {
  id: string;
  label: string;
  status: "waiting" | "ready" | "failed";
};

function Avatar({ member }: { member: NonNullable<RosterTeam["members"]>[number] }) {
  const [broken, setBroken] = useState(false);
  const initials = member.name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  return <span class="entry-avatar" aria-hidden="true">
    {member.imageUrl && !broken ? <img src={member.imageUrl} alt="" onError={() => setBroken(true)} /> : initials}
  </span>;
}

function EntryHero({ room }: { room: EntryRoom }) {
  return <header class="entry-hero">
    <img src={room.art} alt="" />
    <div>
      <p>Ruang {room.roomCode}</p>
      <h1>{room.edition}</h1>
    </div>
  </header>;
}

export function TeamRosterLobby({ room, connection }: {
  room: EntryRoom;
  connection: "connected" | "reconnecting";
}) {
  const [selection, setSelection] = useState(room.ownTeamId);
  const rosterTitle = useRef<HTMLHeadingElement>(null);
  const focusRoster = useRef(false);
  const own = room.teams.find((team) => team.id === room.ownTeamId);
  const selected = room.teams.find((team) => team.id === selection) ?? own ?? room.teams[0];
  useLayoutEffect(() => {
    const nextId = selected?.id ?? null;
    if (selection !== nextId) setSelection(nextId);
    if (focusRoster.current) {
      focusRoster.current = false;
      rosterTitle.current?.focus();
    }
  }, [selection, selected?.id]);
  return <article class="exp-play entry-frame" aria-label="Lobi tim">
    <EntryHero room={room} />
    <section class="entry-scroll">
      <p class="entry-status" role="status">
        {connection === "reconnecting" ? "Menyambungkan ulang ke ruang…" : "Menunggu permainan dimulai."}
      </p>
      <h2>Tim di ruang ini</h2>
      {room.teams.length === 0 ? <p>Belum ada tim di ruang ini.</p> : (
        <ul class="entry-teams">
          {room.teams.map((team) => {
            const shown = team.members?.slice(0, 3) ?? [];
            const more = team.memberCount - shown.length;
            return <li key={team.id}>
              <button type="button" onClick={() => {
                if (team.id === selected?.id) rosterTitle.current?.focus();
                else {
                  focusRoster.current = true;
                  setSelection(team.id);
                }
              }} aria-pressed={selected?.id === team.id}>
                <span class="entry-emblem" style={{ "--entry-team": team.color }} aria-hidden="true">{team.emblem}</span>
                <strong>{team.name}</strong>
                {team.id === room.ownTeamId && <small>Tim kamu</small>}
                <small>{team.memberCount} anggota · {team.ready ? "Siap" : "Menunggu"}</small>
                {shown.length > 0 && <span class="entry-stack" aria-hidden="true">
                  {shown.map((member) => <Avatar key={member.id} member={member} />)}
                  {more > 0 && <span class="entry-avatar">+{more}</span>}
                </span>}
              </button>
            </li>;
          })}
        </ul>
      )}
      {selected && <section class="entry-roster" aria-label={"Anggota " + selected.name}>
        <h3 ref={rosterTitle} tabIndex={-1}>{selected.name}</h3>
        {selected.members?.length ? <ul>
          {selected.members.map((member) => <li key={member.id}>
            <Avatar member={member} />
            <span><strong>{member.name}</strong>
              <small>{member.captain ? "Kapten" : "Anggota"}{member.viewer ? " · Kamu" : ""}</small>
            </span>
          </li>)}
        </ul> : <p>{selected.memberCount === 0 ? "Belum ada anggota." : "Daftar anggota tidak tersedia."}</p>}
      </section>}
    </section>
  </article>;
}

export function RoomPreparation({ room, mission, tasks, reconnecting, decorate, onSkip, onRetry }: {
  room: EntryRoom;
  mission: string;
  tasks: PreparationTask[];
  reconnecting: boolean;
  decorate: boolean;
  onSkip(): void;
  onRetry(id: string): void;
}) {
  const reveal = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!decorate || !reveal.current) return;
    const element = reveal.current;
    const stop = animateSheetIn(element);
    return () => {
      stop();
      element.style.removeProperty("transform");
      element.style.removeProperty("opacity");
    };
  }, [decorate]);
  const failed = tasks.find((task) => task.status === "failed");
  const participants = room.teams.slice(0, 3);
  const own = room.teams.find((team) => team.id === room.ownTeamId);
  if (own && !participants.includes(own)) participants[participants.length - 1] = own;
  const focusStatus = () => reveal.current?.querySelector("h2")?.focus();
  return <article class="exp-play entry-frame entry-preparation" aria-label="Persiapan permainan">
    <EntryHero room={room} />
    <section class="entry-scroll">
      <div ref={reveal} class="entry-preparation-copy">
        <ul class="entry-participants" aria-label="Tim peserta">
          {participants.map((team) => <li key={team.id}>
            <span class="entry-emblem" style={{ "--entry-team": team.color }} aria-hidden="true">{team.emblem}</span>
            <span>{team.name}{team.id === room.ownTeamId && <small>Tim kamu</small>}</span>
          </li>)}
          {room.teams.length > participants.length && <li>+{room.teams.length - participants.length} tim</li>}
        </ul>
        <p class="entry-mission">{mission}</p>
        <h2 tabIndex={-1}>Menyiapkan permainan</h2>
      </div>
      <ul class="entry-tasks" aria-label="Persiapan yang diperlukan">
        {tasks.map((task) => <li key={task.id}>
          <span>{task.label}</span>
          <strong>{task.status === "ready" ? "Siap" : task.status === "failed" ? "Gagal" : "Menunggu"}</strong>
        </li>)}
      </ul>
      <div role="status" class="entry-status">
        {reconnecting ? "Menyambungkan ulang ke ruang…" : failed ? failed.label + " gagal dimuat." : "Menunggu persiapan yang diperlukan…"}
      </div>
      {failed && <button class="exp-primary" type="button" disabled={reconnecting} onClick={() => {
        onRetry(failed.id);
        focusStatus();
      }}>Coba lagi</button>}
      {decorate && <button class="entry-skip" type="button" onClick={() => {
        onSkip();
        focusStatus();
      }}>Lewati animasi</button>}
    </section>
  </article>;
}
