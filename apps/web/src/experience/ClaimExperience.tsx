import type { ComponentChildren } from "preact";
import { useEffect, useId, useLayoutEffect, useRef } from "preact/hooks";
import type { ClaimTeamStanding } from "@kelana-ria/contracts";
import { GameFxOverlay, type GameFxController } from "../game-fx-overlay";
import { animateSheetIn, attachPress } from "../game-motion";
import { RollingNumber } from "../ui/RollingNumber";
import { MissionPanel, type MissionState, type MissionView } from "./MissionPanel";
import "./experience.css";

export type TeamRow = {
  id: string;
  name: string;
  emblem: string;
  color: string;
  standing?: Partial<Pick<ClaimTeamStanding, "rank" | "ownedLandmarks" | "uniqueDiscoveries">>;
};
export type { MissionState } from "./MissionPanel";
export type Destination = "Peta" | "Kartu" | "Skor";
export type ExperienceNotice = { kind: "direct" | "momentum" | "ambient"; text: string };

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
          <b><RollingNumber value={own.standing.ownedLandmarks} /></b> landmark
        </span>
      )}
      {own.standing?.rank !== undefined && (
        <span class="exp-rank" aria-label={"Peringkat " + own.standing.rank}>
          <RollingNumber value={own.standing.rank} prefix="#" />
        </span>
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

const missionMotion = { press: attachPress, reveal: animateSheetIn };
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
          <MissionPanel motion={missionMotion} mission={{ ...mission, onReward: mission.onReward && (() => {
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
