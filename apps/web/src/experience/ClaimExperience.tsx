import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef } from "preact/hooks";
import type { ClaimObservationInputPayload, ClaimTeamStanding } from "@kelana-ria/contracts";
import { GameFxOverlay, type GameFxController } from "../game-fx-overlay";
import { animateSheetIn, attachPress } from "../game-motion";
import { GameMoveHeader } from "../ui/GameMoveHeader";
import "./experience.css";

export type TeamRow = {
  id: string;
  name: string;
  emblem: string;
  color: string;
  standing?: Partial<Pick<ClaimTeamStanding, "rank" | "ownedLandmarks" | "uniqueDiscoveries">>;
};
export type MissionState = "brief" | "answer" | "pending" | "rejected" | "confirmed";
export type Destination = "Peta" | "Kartu" | "Skor";
export type ExperienceNotice = { kind: "direct" | "momentum" | "ambient"; text: string };

export interface MissionView {
  location: string;
  status: string;
  art?: string;
  preview: string;
  phase: MissionState;
  canStart: boolean;
  step?: Pick<ClaimObservationInputPayload, "prompt" | "inputMode"> & { title: string };
  response: string;
  message: string;
  ownership?: string;
  onStart(): void;
  onResponse(value: string): void;
  onSubmit(): void;
  onReturn(): void;
  onReward?(): void;
}

function Emblem({ team }: { team: TeamRow }) {
  return (
    <span class="exp-emblem" aria-hidden="true" style={{ "--team": team.color }}>
      {team.emblem}
    </span>
  );
}

export function ContextScore({ own, leader, onStandings }: {
  own: TeamRow;
  leader?: string;
  onStandings(): void;
}) {
  return (
    <button class="exp-score" onClick={onStandings}>
      <Emblem team={own} />
      <span class="exp-team">
        <small>Tim kamu</small>
        <strong>{own.name}</strong>
      </span>
      {own.standing?.ownedLandmarks !== undefined && (
        <span class="exp-metric">
          <b>{own.standing.ownedLandmarks}</b> landmark
        </span>
      )}
      {own.standing?.rank !== undefined && (
        <span class="exp-rank" aria-label={"Peringkat " + own.standing.rank}>#{own.standing.rank}</span>
      )}
      {leader && <span class="exp-leader">{leader}</span>}
      <span class="exp-score-link">Skor <span aria-hidden="true">›</span></span>
    </button>
  );
}

function Standings({ teams, own, notices }: { teams: TeamRow[]; own: TeamRow; notices?: ExperienceNotice[] }) {
  const kinds = { direct: "Efek kartu", momentum: "Perkembangan tim", ambient: "Papan kota" };
  return (
    <>
      <h2 tabIndex={-1}>Papan skor</h2>
      {teams.some((team) => team.standing?.uniqueDiscoveries !== undefined) && (
        <p>Jumlah penemuan menentukan posisi saat penguasaan seri.</p>
      )}
      <ul>
        {teams.map((team) => (
          <li key={team.id}>
            {team.standing?.rank !== undefined
              ? <b aria-label={"Peringkat " + team.standing.rank}>#{team.standing.rank}</b>
              : <span />}
            <Emblem team={team} />
            <span>
              {team.name}
              {team.id === own.id && <small>Tim kamu</small>}
            </span>
            <span class="exp-standing-values">
              {team.standing?.ownedLandmarks !== undefined && (
                <strong>{team.standing.ownedLandmarks} landmark</strong>
              )}
              {team.standing?.uniqueDiscoveries !== undefined && (
                <small>{team.standing.uniqueDiscoveries} penemuan</small>
              )}
            </span>
          </li>
        ))}
      </ul>
      {notices && notices.length > 0 && <div class="exp-notices" aria-label="Kabar pertandingan">
        {notices.map(notice => <p key={notice.kind} data-kind={notice.kind}><strong>{kinds[notice.kind]}</strong> {notice.text}</p>)}
      </div>}
    </>
  );
}

function Primary({ children, onClick, disabled, type = "button" }: {
  children: ComponentChildren;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!disabled) return attachPress(button.current);
  }, [disabled]);
  return <button ref={button} class="exp-primary" type={type} onClick={onClick} disabled={disabled}>{children}</button>;
}

export function MissionPanel({ mission: m, visible }: { mission: MissionView; visible: boolean }) {
  const panel = useRef<HTMLElement>(null);
  const previous = useRef(m.phase);
  const feedbackId = useId();
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = m.phase;
    if (!visible || m.phase === before || !panel.current) return;
    const active = document.activeElement;
    const section = panel.current;
    if (active !== document.body && !section.closest(".exp-play")?.contains(active)) return;
    if (m.phase === "answer") {
      section.querySelector("input")?.focus();
      if (before === "brief") {
        const stop = animateSheetIn(section);
        return () => {
          stop();
          section.style.removeProperty("transform");
          section.style.removeProperty("opacity");
        };
      }
    } else if (m.phase !== "pending") {
      section.querySelector("h2")?.focus();
    }
  }, [m.phase, visible]);
  if (m.phase === "brief")
    return (
      <section ref={panel} hidden={!visible} class="exp-brief">
        {m.art && <img src={m.art} alt="" />}
        <div>
          <small>{m.status}</small>
          <h2 tabIndex={-1}>{m.location}</h2>
          {m.preview && <p>{m.preview}</p>}
        </div>
        {m.canStart && <Primary onClick={m.onStart}>Buka misi <span aria-hidden="true">›</span></Primary>}
      </section>
    );
  if (m.phase === "confirmed" || m.phase === "rejected")
    return (
      <section ref={panel} hidden={!visible} class="exp-sheet exp-result" data-outcome={m.phase}>
        <span class="exp-outcome-mark" aria-hidden="true">{m.phase === "confirmed" ? "✓" : "×"}</span>
        <small>{m.location}</small>
        <h2 tabIndex={-1}>{m.phase === "confirmed" ? "Misi selesai" : "Belum berhasil"}</h2>
        <div role="status">
          <p>{m.message}</p>
          {m.ownership && <p class="exp-ownership">{m.ownership}</p>}
        </div>
        {m.onReward && <button class="exp-card-quiet" type="button" onClick={m.onReward}>Lihat hadiah</button>}
        <Primary onClick={m.onReturn}>Kembali ke peta <span aria-hidden="true">›</span></Primary>
      </section>
    );
  if (!m.step) return null;
  return (
    <section ref={panel} hidden={!visible} class="exp-sheet exp-mission">
      {m.art && <div class="exp-mission-art"><img src={m.art} alt="" /></div>}
      <GameMoveHeader symbol="◎" context={m.location} title={m.step.title} />
      <p>{m.step.prompt}</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (m.phase !== "pending" && m.response.trim()) m.onSubmit();
      }}>
        <label>
          Jawaban observasi
          <input
            value={m.response}
            inputMode={m.step.inputMode === "number" ? "decimal" : "text"}
            readOnly={m.phase === "pending"}
            aria-describedby={feedbackId}
            onInput={(event) => m.onResponse(event.currentTarget.value)}
            autoComplete="off"
          />
        </label>
        <p class="exp-feedback" role="status" id={feedbackId}>{m.message}</p>
        <Primary type="submit" disabled={!m.response.trim() || m.phase === "pending"}>
          {m.phase === "pending" ? "Menunggu konfirmasi…" : "Kirim jawaban"}
          {m.phase !== "pending" && <span aria-hidden="true">›</span>}
        </Primary>
      </form>
    </section>
  );
}

const destinations = ["Peta", "Kartu", "Skor"] as const;
const symbols = ["⌖", "▱", "▥"];
const activityLabels: Record<Exclude<MissionState, "brief">, string> = {
  answer: "Lanjutkan misi",
  pending: "Lihat jawaban yang sedang diperiksa",
  rejected: "Jawaban ditolak · Lihat hasil",
  confirmed: "Misi selesai · Lihat hasil",
};

export function ClaimExperience(props: {
  edition: string;
  theme?: string;
  remaining?: string;
  teams: TeamRow[];
  own: TeamRow;
  leader?: string;
  tab: Destination;
  onTab(tab: Destination): void;
  board: ComponentChildren;
  directory: ComponentChildren;
  mission: MissionView;
  inventory: ComponentChildren;
  hasReward?: boolean;
  notices?: ExperienceNotice[];
  fx: GameFxController;
}) {
  const { tab, mission } = props;
  const onMap = tab === "Peta" && mission.phase === "brief";
  const activity = tab !== "Peta" && mission.phase !== "brief" ? activityLabels[mission.phase] : undefined;
  const id = useId();
  const stage = useRef<HTMLDivElement>(null);
  const score = useRef<HTMLDivElement>(null);
  const focus = useRef<"standings" | "score" | "mission" | "cards" | undefined>(undefined);
  const openedFromScore = useRef(false);
  useLayoutEffect(() => {
    if (focus.current === "standings") stage.current?.querySelector<HTMLHeadingElement>(".exp-standings h2")?.focus();
    if (focus.current === "score") score.current?.querySelector("button")?.focus();
    if (focus.current === "mission") stage.current?.querySelector<HTMLElement>(".exp-mission input, .exp-result h2")?.focus();
    if (focus.current === "cards") stage.current?.querySelector<HTMLHeadingElement>(".exp-cards h2")?.focus();
    focus.current = undefined;
  }, [tab]);
  return (
    <article class="exp-play" data-map-view={onMap} data-theme={props.theme} aria-label={props.edition}>
      <header class="exp-header">
        <div>
          <small>Claim the City</small>
          <h1>{props.edition}</h1>
        </div>
        {props.remaining && (
          <div class="exp-clock"><small>Sisa waktu</small><b>{props.remaining}</b></div>
        )}
      </header>
      <div ref={score} hidden={!onMap}>
        <ContextScore own={props.own} leader={props.leader} onStandings={() => {
          focus.current = "standings";
          openedFromScore.current = true;
          props.onTab("Skor");
        }} />
      </div>
      <div class="exp-stage" ref={stage}>
        {activity && (
          <button class="exp-resume" onClick={() => {
            focus.current = "mission";
            props.onTab("Peta");
          }}>
            <span aria-live="polite">{activity}</span> <span aria-hidden="true">›</span>
          </button>
        )}
        <div class="exp-board-panel" id={id + "-Peta"} hidden={tab !== "Peta"}>
          <div class="exp-map-space" hidden={!onMap}>
            {props.board}
            {props.directory}
          </div>
          <MissionPanel mission={{ ...mission, onReward: mission.onReward && (() => {
            focus.current = "cards";
            mission.onReward?.();
          }) }} visible={tab === "Peta"} />
        </div>
        <section class="exp-sheet exp-standings" id={id + "-Skor"} hidden={tab !== "Skor"}>
          <Standings teams={props.teams} own={props.own} notices={props.notices} />
        </section>
        <section class="exp-sheet exp-cards" id={id + "-Kartu"} hidden={tab !== "Kartu"}>
          <h2 tabIndex={-1}>Kartu</h2>
          {props.inventory}
        </section>
        <GameFxOverlay controller={props.fx} />
      </div>
      <nav class="exp-dock" aria-label="Navigasi permainan">
        {destinations.map((name, index) => (
          <button
            key={name}
            aria-controls={id + "-" + name}
            aria-describedby={name === "Kartu" && props.hasReward ? id + "-reward-ready" : undefined}
            aria-current={tab === name ? "page" : undefined}
            onClick={() => {
              if (name === tab) return;
              if (name === "Peta" && openedFromScore.current && mission.phase === "brief") focus.current = "score";
              openedFromScore.current = false;
              props.onTab(name);
            }}
          >
            <span aria-hidden="true">{symbols[index]}</span>{name}
            {name === "Kartu" && props.hasReward && <i class="exp-dock-reward" aria-hidden="true" />}
          </button>
        ))}
      </nav>
      {props.hasReward && <span class="exp-sr-only" id={id + "-reward-ready"}>Hadiah siap dipilih</span>}
    </article>
  );
}
