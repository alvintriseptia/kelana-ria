import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import "./prototype.css";
import {
  GameplayPrototype,
  type PrototypeConfig,
  type PrototypeGame,
  type SeekRole,
} from "./GameplayPrototype";
import { claimScenarios, type ClaimScenario } from "./ClaimChallengePreview";

const params = new URLSearchParams(window.location.search);
const isEmbed = params.get("embed") === "1";
const scenario = params.get("scenario") ?? "";
const initialScenario = Object.hasOwn(claimScenarios, scenario) ? scenario as ClaimScenario : "standard";

function EmbeddedPhone() {
  const [config, setConfig] = useState<PrototypeConfig>({
    game: params.get("game") === "seek" ? "seek" : "claim",
    claimScenario: initialScenario,
    seekRole: params.get("role") === "hider" ? "hider" : "seeker",
    reducedMotion: params.get("reduced") === "1",
    xray: params.get("xray") === "1",
    tickSignal: 0,
    rivalClaimSignal: 0,
    resetSignal: 0,
  });

  useEffect(() => {
    document.body.classList.add("is-embed");
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === "kr-proto-config") {
        setConfig(event.data.payload as PrototypeConfig);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return <GameplayPrototype config={config} />;
}

function LabShell() {
  const [game, setGame] = useState<PrototypeGame>("claim");
  const [seekRole, setSeekRole] = useState<SeekRole>("seeker");
  const [viewport, setViewport] = useState<"390" | "320" | "430">("390");
  const [claimScenario, setClaimScenario] = useState<ClaimScenario>(initialScenario);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [xray, setXray] = useState(false);
  const [tickSignal, setTickSignal] = useState(0);
  const [rivalClaimSignal, setRivalClaimSignal] = useState(0);
  const [resetSignal, setResetSignal] = useState(0);
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  const config: PrototypeConfig = {
    game,
    claimScenario,
    seekRole,
    reducedMotion,
    xray,
    tickSignal,
    rivalClaimSignal,
    resetSignal,
  };

  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage(
      { type: "kr-proto-config", payload: config },
      window.location.origin,
    );
  }, [game, claimScenario, seekRole, reducedMotion, xray, tickSignal, rivalClaimSignal, resetSignal]);

  const width = Number(viewport);
  const height = { "320": 640, "390": 844, "430": 932 }[viewport];

  return (
    <div class="lab-shell">
      <aside class="lab-sidebar" aria-label="Kontrol Prototipe">
        <div>
          <h1>Kelana Ria UI Prototype</h1>
          <p>
            Interactive preview using real <strong>augmented-ui</strong>,{" "}
            <strong>number-flow</strong>, and <strong>GameBottomSheet</strong> inside a real{" "}
            {width}×{height} phone viewport.
          </p>
        </div>

        {game === "claim" && <label class="lab-group">
          <span class="lab-group-label">Skenario tantangan (simulasi)</span>
          <select class="lab-btn" value={claimScenario}
            onChange={event => setClaimScenario(event.currentTarget.value as ClaimScenario)}>
            {Object.entries(claimScenarios).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>}

        <div class="lab-group">
          <span class="lab-group-label">Game Mode</span>
          <div class="lab-seg" role="group" aria-label="Pilih mode permainan">
            <button
              type="button"
              class="lab-btn"
              aria-pressed={game === "claim"}
              onClick={() => setGame("claim")}
            >
              Claim the City
            </button>
            <button
              type="button"
              class="lab-btn lab-btn--forest"
              aria-pressed={game === "seek"}
              onClick={() => setGame("seek")}
            >
              Hide &amp; Seek
            </button>
          </div>
        </div>

        {game === "seek" && (
          <div class="lab-group">
            <span class="lab-group-label">Hide &amp; Seek Role</span>
            <div class="lab-seg" role="group" aria-label="Pilih peran Hide and Seek">
              <button
                type="button"
                class="lab-btn"
                aria-pressed={seekRole === "seeker"}
                onClick={() => setSeekRole("seeker")}
              >
                ◎ Pencari
              </button>
              <button
                type="button"
                class="lab-btn lab-btn--forest"
                aria-pressed={seekRole === "hider"}
                onClick={() => setSeekRole("hider")}
              >
                ◆ Penyembunyi
              </button>
            </div>
          </div>
        )}

        <div class="lab-group">
          <span class="lab-group-label">Phone Viewport</span>
          <div class="lab-seg" role="group" aria-label="Ukuran layar ponsel">
            <button
              type="button"
              class="lab-btn"
              aria-pressed={viewport === "390"}
              onClick={() => setViewport("390")}
            >
              390 × 844
            </button>
            <button
              type="button"
              class="lab-btn"
              aria-pressed={viewport === "320"}
              onClick={() => setViewport("320")}
            >
              320 × 640
            </button>
            <button type="button" class="lab-btn" aria-pressed={viewport === "430"} onClick={() => setViewport("430")}>
              430 × 932
            </button>
          </div>
        </div>

        <div class="lab-group">
          <span class="lab-group-label">Test Toggles</span>
          <label class="lab-toggle">
            <span>Highlight Library X-Ray</span>
            <input type="checkbox" checked={xray} onChange={(e) => setXray(e.currentTarget.checked)} />
          </label>
          <label class="lab-toggle">
            <span>Reduced Motion</span>
            <input
              type="checkbox"
              checked={reducedMotion}
              onChange={(e) => setReducedMotion(e.currentTarget.checked)}
            />
          </label>
        </div>

        <div class="lab-group">
          <span class="lab-group-label">Trigger Live Events</span>
          <div class="lab-seg">
            <button type="button" class="lab-btn" onClick={() => setTickSignal((n) => n + 1)}>
              −1 min Clock
            </button>
            {game === "claim" && (
              <button type="button" class="lab-btn" onClick={() => setRivalClaimSignal((n) => n + 1)}>
                +1 Rival Claim
              </button>
            )}
          </div>
          <button type="button" class="lab-btn" onClick={() => setResetSignal((n) => n + 1)}>
            Reset State
          </button>
        </div>

        <div class="lab-legend">
          <span class="lab-group-label">What to Try</span>
          <div class="lab-legend-row">
            <span class="lab-chip lab-chip--aug">augmented-ui</span>
            <span>HUD role shields, chamfered cards by category, tactile CTAs, dark result hero</span>
          </div>
          <div class="lab-legend-row">
            <span class="lab-chip lab-chip--num">number-flow</span>
            <span>Live rolling clocks, ranks, owned landmarks, hand count &amp; radar radius</span>
          </div>
          <div class="lab-legend-row">
            <span class="lab-chip lab-chip--sheet">GameBottomSheet</span>
            <span>Tap-controlled contextual sheets; tap pins directly on the map behind peek mode</span>
          </div>
        </div>
      </aside>

      <section class="lab-stage" aria-label="Pratinjau ponsel interaktif">
        <div class="lab-device-bar">
          <span>
            {width} × {height} · {game === "claim" ? "Claim the City" : `Hide & Seek (${seekRole})`}
          </span>
          <a href={`/prototype.html?embed=1&game=${game}&role=${seekRole}&scenario=${claimScenario}${reducedMotion ? "&reduced=1" : ""}`} target="_blank" rel="noreferrer">
            Open full-screen phone view ↗
          </a>
        </div>
        <div class="lab-phone-bezel">
          <iframe
            ref={frameRef}
            class="lab-phone-frame"
            title="Kelana Ria Gameplay UI Prototype"
            src="/prototype.html?embed=1"
            width={width}
            height={height}
            onLoad={() => {
              frameRef.current?.contentWindow?.postMessage(
                { type: "kr-proto-config", payload: config },
                window.location.origin,
              );
            }}
          />
        </div>
      </section>
    </div>
  );
}

render(isEmbed ? <EmbeddedPhone /> : <LabShell />, document.getElementById("proto-root")!);
