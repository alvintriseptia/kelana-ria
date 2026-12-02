import type { ComponentChildren } from "preact";
import { useId, useLayoutEffect, useRef } from "preact/hooks";
import { GameFxOverlay, type GameFxController } from "../game-fx-overlay";
import type { ClaimTeamStanding } from "@kelana-ria/contracts";
import { GameMoveHeader } from "../ui/GameMoveHeader";
import "./experience.css";

export type TeamRow = {
  id: string;
  name: string;
  emblem: string;
  color: string;
  standing?: ClaimTeamStanding;
};
export type MissionState =
  | "brief"
  | "answer"
  | "pending"
  | "rejected"
  | "confirmed";
export type Destination = "Peta" | "Kartu" | "Skor";
export interface MissionView {
  title: string;
  prompt: string;
  location: string;
  status: string;
  phase: MissionState;
  canStart: boolean;
  response: string;
  message: string;
  onStart(): void;
  onResponse(value: string): void;
  onSubmit(): void;
  onReturn(): void;
}

function Emblem({ team }: { team: TeamRow }) {
  return (
    <span
      class="exp-emblem"
      aria-hidden="true"
      style={{ "--team": team.color }}
    >
      {team.emblem}
    </span>
  );
}

export function ContextScore({
  own,
  leader,
  onStandings,
}: {
  own: TeamRow;
  leader?: string;
  onStandings(): void;
}) {
  return (
    <button
      class="exp-score"
      onClick={onStandings}
      aria-label={"Buka Skor · " + own.name}
    >
      <Emblem team={own} />
      <span class="exp-team">
        <small>Tim kamu</small>
        <strong>{own.name}</strong>
      </span>
      {own.standing && (
        <span class="exp-metric">
          <b>{own.standing.ownedLandmarks}</b> poin
        </span>
      )}
      {own.standing && <span class="exp-rank">#{own.standing.rank}</span>}
      {leader && <span class="exp-leader">{leader} ↗</span>}
    </button>
  );
}

function Standings({ teams, own }: { teams: TeamRow[]; own: TeamRow }) {
  return (
    <section class="exp-sheet exp-standings">
      <h2>Papan skor</h2>
      <ul>
        {teams.map((team) => (
          <li key={team.id}>
            <b>{team.standing ? "#" + team.standing.rank : "—"}</b>
            <Emblem team={team} />
            <span>
              {team.name}
              {team.id === own.id && <small>Tim kamu</small>}
            </span>
            {team.standing && (
              <strong>{team.standing.ownedLandmarks} pt</strong>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MissionPanel({
  mission: m,
  art,
}: {
  mission: MissionView;
  art: string;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const location = useRef<HTMLHeadingElement>(null);
  const previous = useRef(m.phase);
  const feedbackId = useId();
  useLayoutEffect(() => {
    if (m.phase === previous.current) return;
    previous.current = m.phase;
    if (m.phase === "answer") field.current?.focus();
    if (m.phase === "confirmed" || m.phase === "rejected")
      title.current?.focus();
    if (m.phase === "brief") location.current?.focus();
  }, [m.phase]);
  if (m.phase === "brief")
    return (
      <section class="exp-brief">
        <img src={art} alt="" />
        <div>
          <small>{m.status}</small>
          <h2 ref={location} tabIndex={-1}>
            {m.location}
          </h2>
        </div>
        <button class="exp-primary" disabled={!m.canStart} onClick={m.onStart}>
          Buka misi <span>↗</span>
        </button>
      </section>
    );
  if (m.phase === "confirmed" || m.phase === "rejected")
    return (
      <section class="exp-sheet exp-result" data-outcome={m.phase}>
        <span class="exp-outcome-mark" aria-hidden="true">
          {m.phase === "confirmed" ? "✓" : "×"}
        </span>
        <small>{m.location}</small>
        <h2 ref={title} tabIndex={-1}>
          {m.phase === "confirmed" ? "Misi selesai" : "Belum berhasil"}
        </h2>
        <p role="status">{m.message}</p>
        <button class="exp-primary" onClick={m.onReturn}>
          Kembali ke peta →
        </button>
      </section>
    );
  return (
    <section class="exp-sheet exp-mission">
      <div class="exp-mission-art">
        <img src={art} alt="" />
      </div>
      <GameMoveHeader symbol="◎" context={m.location} title={m.title} />
      <p>{m.prompt}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (m.phase !== "pending" && m.response.trim()) m.onSubmit();
        }}
      >
        <label>
          Jawaban observasi
          <input
            ref={field}
            value={m.response}
            readOnly={m.phase === "pending"}
            aria-describedby={feedbackId}
            onInput={(e) => m.onResponse(e.currentTarget.value)}
            autoComplete="off"
          />
        </label>
        <p class="exp-feedback" role="status" id={feedbackId}>
          {m.message}
        </p>
        <button
          class="exp-primary"
          disabled={!m.response.trim() || m.phase === "pending"}
        >
          {m.phase === "pending" ? "Menunggu konfirmasi…" : "Kirim jawaban →"}
        </button>
      </form>
    </section>
  );
}

export function ClaimExperience(props: {
  edition: string;
  remaining?: string;
  teams: TeamRow[];
  own: TeamRow;
  leader?: string;
  tab: Destination;
  onTab(tab: Destination): void;
  board: ComponentChildren;
  directory: ComponentChildren;
  mission: MissionView;
  art: string;
  inventory: ComponentChildren;
  fx: GameFxController;
}) {
  const { tab, mission } = props;
  const onMap = tab === "Peta" && mission.phase === "brief";
  return (
    <article class="exp-play" data-map-view={onMap} aria-label={props.edition}>
      <header class="exp-header">
        <div>
          <small>Claim the City</small>
          <h1>{props.edition}</h1>
        </div>
        {props.remaining && (
          <div class="exp-clock">
            <small>Sisa waktu</small>
            <b>{props.remaining}</b>
          </div>
        )}
      </header>
      {onMap && (
        <ContextScore
          own={props.own}
          leader={props.leader}
          onStandings={() => props.onTab("Skor")}
        />
      )}
      <div class="exp-stage">
        <div class="exp-map-space" hidden={!onMap}>
          {props.board}
          {onMap && props.directory}
        </div>
        {tab === "Peta" && <MissionPanel mission={mission} art={props.art} />}
        {tab === "Skor" && <Standings teams={props.teams} own={props.own} />}
        {tab === "Kartu" && (
          <section class="exp-sheet">
            <h2>Kartu</h2>
            {props.inventory}
          </section>
        )}
        <GameFxOverlay controller={props.fx} />
      </div>
      <nav class="exp-dock" aria-label="Navigasi permainan">
        {(["Peta", "Kartu", "Skor"] as const).map((name, i) => (
          <button
            key={name}
            aria-current={tab === name ? "page" : undefined}
            onClick={() => props.onTab(name)}
          >
            <span aria-hidden="true">{["⌖", "▱", "▥"][i]}</span>
            {name}
          </button>
        ))}
      </nav>
    </article>
  );
}
