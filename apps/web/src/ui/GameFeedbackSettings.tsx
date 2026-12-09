import { useContext } from "preact/hooks";
import { GameFeedbackContext, gameFeedbackCapabilities, gameFeedbackPreferences } from "../game-feedback";

const settings = [["sound", "Suara permainan"], ["vibration", "Getaran"]] as const;

export function GameFeedbackSettings() {
  const feedback = useContext(GameFeedbackContext);
  if (!feedback) return null;

  return <>{settings.map(([name, label]) => {
    const supported = gameFeedbackCapabilities[name];
    const enabled = supported && gameFeedbackPreferences[name].value;
    return <button key={name} type="button" class="secondary" data-game-preference={name} disabled={!supported}
      aria-pressed={enabled} onClick={() => feedback.setPreference(name, !enabled)}>
      {label}{" "}<span aria-hidden="true">· {supported ? enabled ? "Aktif" : "Nonaktif" : "Tidak tersedia"}</span>
    </button>;
  })}</>;
}
