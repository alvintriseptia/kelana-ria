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
import {
  ClaimGameFeelPrototype,
  type ClaimFeelEventBus,
  type FeelCurseKind,
} from "./ClaimGameFeelPrototype";

type LabMode = "claim-feel" | PrototypeGame;

interface LabPayload {
  mode: LabMode;
  config: PrototypeConfig;
  feelBus: ClaimFeelEventBus;
}

const params = new URLSearchParams(window.location.search);
const isEmbed = params.get("embed") === "1";
const scenario = params.get("scenario") ?? "";
const initialScenario = Object.hasOwn(claimScenarios, scenario) ? (scenario as ClaimScenario) : "standard";

function resolveInitialMode(fallback: LabMode): LabMode {
  const g = params.get("game");
  if (g === "claim-feel") return "claim-feel";
  if (g === "claim") return "claim";
  if (g === "seek") return "seek";
  return fallback;
}

function EmbeddedPhone() {
  const initialMode = resolveInitialMode("claim");
  const initialReduced = params.get("reduced") === "1";
  const initialXray = params.get("xray") === "1";
  const initialRole = params.get("role") === "member" ? "member" : "captain";

  const [payload, setPayload] = useState<LabPayload>({
    mode: initialMode,
    config: {
      game: initialMode === "seek" ? "seek" : "claim",
      claimScenario: initialScenario,
      seekRole: params.get("role") === "hider" ? "hider" : "seeker",
      reducedMotion: initialReduced,
      xray: initialXray,
      tickSignal: 0,
      rivalClaimSignal: 0,
      resetSignal: 0,
    },
    feelBus: {
      role: initialRole,
      reducedMotion: initialReduced,
      xray: initialXray,
      tickSignal: 0,
      rivalClaimSignal: 0,
      resetSignal: 0,
    },
  });

  useEffect(() => {
    document.body.classList.add("is-embed");
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === "kr-proto-payload") {
        setPayload(event.data.payload as LabPayload);
      } else if (event.data?.type === "kr-proto-config") {
        const nextConfig = event.data.payload as PrototypeConfig;
        setPayload((prev) => ({ ...prev, mode: nextConfig.game, config: nextConfig }));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    document.body.dataset.xray = String(
      payload.mode === "claim-feel" ? payload.feelBus.xray : payload.config.xray,
    );
  }, [payload.mode, payload.feelBus.xray, payload.config.xray]);

  if (payload.mode === "claim-feel") {
    return <ClaimGameFeelPrototype bus={payload.feelBus} />;
  }
  return <GameplayPrototype config={payload.config} />;
}

function LabShell() {
  const [mode, setMode] = useState<LabMode>(() => resolveInitialMode("claim-feel"));
  const [seekRole, setSeekRole] = useState<SeekRole>("seeker");
  const [feelRole, setFeelRole] = useState<"captain" | "member">("captain");
  const [viewport, setViewport] = useState<"390" | "320" | "430">("390");
  const [claimScenario, setClaimScenario] = useState<ClaimScenario>(initialScenario);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [xray, setXray] = useState(false);
  const [tickSignal, setTickSignal] = useState(0);
  const [rivalClaimSignal, setRivalClaimSignal] = useState(0);
  const [resetSignal, setResetSignal] = useState(0);
  const [curseCommand, setCurseCommand] = useState<ClaimFeelEventBus["curseCommand"]>();
  const [queueCommand, setQueueCommand] = useState<ClaimFeelEventBus["queueCommand"]>();
  const cmdSeq = useRef(0);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const initialEmbedSrc = useRef(`/prototype.html?embed=1&game=${mode}`).current;

  const payload: LabPayload = {
    mode,
    config: {
      game: mode === "seek" ? "seek" : "claim",
      claimScenario,
      seekRole,
      reducedMotion,
      xray,
      tickSignal,
      rivalClaimSignal,
      resetSignal,
    },
    feelBus: {
      role: feelRole,
      reducedMotion,
      xray,
      tickSignal,
      rivalClaimSignal,
      resetSignal,
      curseCommand,
      queueCommand,
    },
  };

  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage(
      { type: "kr-proto-payload", payload },
      window.location.origin,
    );
  }, [
    mode,
    claimScenario,
    seekRole,
    feelRole,
    reducedMotion,
    xray,
    tickSignal,
    rivalClaimSignal,
    resetSignal,
    curseCommand,
    queueCommand,
  ]);

  function fireCurse(kind: FeelCurseKind | "safe-passage" | "counter" | "wiretap") {
    setCurseCommand({ seq: ++cmdSeq.current, kind });
  }

  function fireQueue(action: "decision" | "promote" | "grace" | "handover" | "captain-lock") {
    setQueueCommand({ seq: ++cmdSeq.current, action });
  }

  const width = Number(viewport);
  const height = { "320": 640, "390": 844, "430": 932 }[viewport];
  const modeLabel =
    mode === "claim-feel"
      ? `Claim Game-Feel (${feelRole === "captain" ? "Kapten" : "Anggota"})`
      : mode === "claim"
        ? "Claim the City (Challenge Preview)"
        : `Hide & Seek (${seekRole})`;

  return (
    <div class="lab-shell">
      <aside class="lab-sidebar" aria-label="Kontrol Prototipe">
        <div>
          <h1>Kelana Ria UI Prototype</h1>
          <p>
            Interactive preview using real <strong>augmented-ui</strong>,{" "}
            <strong>motion</strong>, <strong>number-flow</strong>, and{" "}
            <strong>GameBottomSheet</strong> inside a real {width}×{height} phone viewport.
          </p>
        </div>

        <div class="lab-group">
          <span class="lab-group-label">Game Mode</span>
          <div style={{ display: "grid", gap: "6px" }} role="group" aria-label="Pilih mode permainan">
            <button
              type="button"
              class="lab-btn lab-btn--forest"
              aria-pressed={mode === "claim-feel"}
              onClick={() => setMode("claim-feel")}
            >
              Claim Game-Feel Lab (v1.1)
            </button>
            <div class="lab-seg">
              <button
                type="button"
                class="lab-btn"
                aria-pressed={mode === "claim"}
                onClick={() => setMode("claim")}
              >
                Claim Challenge
              </button>
              <button
                type="button"
                class="lab-btn lab-btn--forest"
                aria-pressed={mode === "seek"}
                onClick={() => setMode("seek")}
              >
                Hide &amp; Seek
              </button>
            </div>
          </div>
        </div>

        {mode === "claim-feel" && (
          <>
            <div class="lab-group">
              <span class="lab-group-label">Peran Tim (Co-op Sync)</span>
              <div class="lab-seg" role="group" aria-label="Pilih peran tim">
                <button
                  type="button"
                  class="lab-btn lab-btn--forest"
                  aria-pressed={feelRole === "captain"}
                  onClick={() => setFeelRole("captain")}
                >
                  ◆ Kapten
                </button>
                <button
                  type="button"
                  class="lab-btn"
                  aria-pressed={feelRole === "member"}
                  onClick={() => setFeelRole("member")}
                >
                  ◎ Anggota (Read-only)
                </button>
              </div>
            </div>

            <div class="lab-group">
              <span class="lab-group-label">Simulasi Antrean &amp; Kunci (Slice A &amp; B)</span>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                <button type="button" class="lab-btn" onClick={() => fireQueue("decision")}>
                  30s Queue Gate
                </button>
                <button type="button" class="lab-btn" onClick={() => fireQueue("promote")}>
                  FLIP #2 → #1
                </button>
                <button type="button" class="lab-btn" onClick={() => fireQueue("grace")}>
                  GPS Grace 60s
                </button>
                <button type="button" class="lab-btn" onClick={() => fireQueue("handover")}>
                  Auto-Handover +1
                </button>
                <button
                  type="button"
                  class="lab-btn"
                  style={{ gridColumn: "1 / -1" }}
                  onClick={() => fireQueue("captain-lock")}
                >
                  ⬢ Simulasi Vault Slam Kapten (Co-op Sync)
                </button>
              </div>
            </div>

            <div class="lab-group">
              <span class="lab-group-label">Simulasi Curse &amp; Intel (Slice C · Peripheral HUD)</span>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                <button type="button" class="lab-btn" onClick={() => fireCurse("fog")}>
                  ϟ Fog (? Flip)
                </button>
                <button type="button" class="lab-btn" onClick={() => fireCurse("detour")}>
                  ϟ Detour Barricade
                </button>
                <button type="button" class="lab-btn" onClick={() => fireCurse("empty-pocket")}>
                  ϟ Empty Pocket
                </button>
                <button type="button" class="lab-btn" onClick={() => fireCurse("silent-hand")}>
                  ϟ Silent Hand
                </button>
                <button type="button" class="lab-btn" onClick={() => fireCurse("open-hand")}>
                  ϟ Open Hand
                </button>
                <button type="button" class="lab-btn" onClick={() => fireCurse("wiretap")}>
                  ◉ Wiretap Intel
                </button>
                <button type="button" class="lab-btn lab-btn--forest" onClick={() => fireCurse("safe-passage")}>
                  ⬟ Safe Passage
                </button>
                <button type="button" class="lab-btn lab-btn--forest" onClick={() => fireCurse("counter")}>
                  ✦ Counter Cleanse
                </button>
              </div>
            </div>
          </>
        )}

        {mode === "claim" && (
          <label class="lab-group">
            <span class="lab-group-label">Skenario tantangan (simulasi)</span>
            <select
              class="lab-btn"
              value={claimScenario}
              onChange={(event) => setClaimScenario(event.currentTarget.value as ClaimScenario)}
            >
              {Object.entries(claimScenarios).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}

        {mode === "seek" && (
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
            <button
              type="button"
              class="lab-btn"
              aria-pressed={viewport === "430"}
              onClick={() => setViewport("430")}
            >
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
            {mode !== "seek" && (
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
          <span class="lab-group-label">Libraries in Action</span>
          <div class="lab-legend-row">
            <span class="lab-chip lab-chip--aug">augmented-ui</span>
            <span>5-state landmark morphs, 4 card silhouettes, sacrifice sockets, hex lock crest</span>
          </div>
          <div class="lab-legend-row">
            <span class="lab-chip" style={{ background: "#7b2cbf", color: "#fff" }}>motion</span>
            <span>Push-switch springs, Vault Slam lock, FLIP queue/standings, beam arcs, cleanse wave</span>
          </div>
          <div class="lab-legend-row">
            <span class="lab-chip lab-chip--num">number-flow</span>
            <span>Rolling match/protection clocks, ranks, owned count &amp; offer timers</span>
          </div>
          <div class="lab-legend-row">
            <span class="lab-chip lab-chip--sheet">GameBottomSheet</span>
            <span>Non-swipe contextual sheets over mounted board with Escape/focus restore</span>
          </div>
        </div>
      </aside>

      <section class="lab-stage" aria-label="Pratinjau ponsel interaktif">
        <div class="lab-device-bar">
          <span>
            {width} × {height} · {modeLabel}
          </span>
          <a
            href={`/prototype.html?embed=1&game=${mode}&role=${mode === "claim-feel" ? feelRole : seekRole}&scenario=${claimScenario}${reducedMotion ? "&reduced=1" : ""}`}
            target="_blank"
            rel="noreferrer"
          >
            Open full-screen phone view ↗
          </a>
        </div>
        <div class="lab-phone-bezel">
          <iframe
            ref={frameRef}
            class="lab-phone-frame"
            title="Kelana Ria Gameplay UI Prototype"
            src={initialEmbedSrc}
            width={width}
            height={height}
            onLoad={() => {
              frameRef.current?.contentWindow?.postMessage(
                { type: "kr-proto-payload", payload },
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
