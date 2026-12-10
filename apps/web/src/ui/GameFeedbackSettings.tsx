import { useContext } from "preact/hooks";
import { GameFeedbackContext, gameFeedbackCapabilities, gameFeedbackPreferences } from "../game-feedback";
import "./game-feedback-settings.css";

const settings = [["sound", "Suara permainan"], ["vibration", "Getaran"]] as const;

export function GameFeedbackSettings({ icons = false }: { icons?: boolean }) {
  const feedback = useContext(GameFeedbackContext);
  if (!feedback) return null;

  const controls = settings.map(([name, label]) => {
    const supported = gameFeedbackCapabilities[name];
    const enabled = supported && gameFeedbackPreferences[name].value;
    const state = supported ? enabled ? "Aktif" : "Nonaktif" : "Tidak tersedia";
    return <button key={name} type="button" class="secondary" data-game-preference={name} disabled={!supported}
      aria-label={icons ? label : undefined} title={icons ? `${label} · ${state}` : undefined}
      aria-pressed={enabled} onClick={() => feedback.setPreference(name, !enabled)}>
      {icons ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        {name === "sound" ? <>
          <path d="M4 9h4l5-4v14l-5-4H4z" />
          {enabled && <path d="M17 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" />}
        </> : <>
          <rect x="8" y="4" width="8" height="16" rx="1.5" />
          {enabled && <path d="M5 8v8m14-8v8M2 10v4m20-4v4" />}
        </>}
        {!enabled && <path d="m3 3 18 18" />}
      </svg> : <>{label}{" "}<span aria-hidden="true">· {state}</span></>}
    </button>;
  });
  return icons ? <div class="game-feedback-settings" role="group" aria-label="Suara dan getaran">{controls}</div> : <>{controls}</>;
}
