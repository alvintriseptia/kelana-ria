import { signal } from "@preact/signals";
import { createContext } from "preact";

// Original synthesized cues, adapted from the Kelana Ria D12 audio sampler.
const tones = {
  press: [[290, 150, 0.052]],
  draw: [[180, 390, 0.135]],
  reveal: [[270, 560, 0.105], [580, 680, 0.08]],
  card: [[170, 105, 0.075], [330, 470, 0.12]],
  notice: [[390, 420, 0.075], [520, 550, 0.09]],
  confirm: [[310, 390, 0.07], [470, 610, 0.12]],
  warn: [[235, 150, 0.095], [185, 120, 0.105]],
  result: [[150, 75, 0.09], [370, 475, 0.105], [540, 680, 0.17]],
} satisfies Record<string, [startHz: number, endHz: number, seconds: number][]>;

export type GameCue = keyof typeof tones | `claim-${number}`;

function cueTones(cue: GameCue) {
  if (!cue.startsWith("claim-")) return tones[cue as keyof typeof tones];
  // Each lobby slot has a stable two-tone signature, independent of score or rank.
  const slot = Number(cue.slice(6));
  const roots = [440, 523.25, 659.25, 783.99];
  const intervals = [1.5, .75, 1.25, 2];
  const root = roots[slot % roots.length];
  const end = root * intervals[(slot + Math.floor(slot / roots.length)) % intervals.length];
  return [[root, root, .15], [end, end, .32]];
}
type Preference = "sound" | "vibration";
type AudioWindow = Window & { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };

function storedPreference(name: Preference, fallback: boolean) {
  try {
    return (localStorage.getItem(`kelana-game-${name}`) ?? String(fallback)) === "true";
  } catch {
    return fallback;
  }
}

export const gameFeedbackPreferences = {
  sound: signal(storedPreference("sound", true)),
  vibration: signal(storedPreference("vibration", false)),
};
const preferences = gameFeedbackPreferences;

const controls = 'button, a[href], summary, input, [role="button"], [role="tab"]';
const overlays = 'dialog[open], [role="dialog"][aria-modal="true"]';
const audioWindow = window as AudioWindow;
const Audio = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
export const gameFeedbackCapabilities = { sound: Boolean(Audio), vibration: typeof navigator.vibrate === "function" };

export function createGameFeedback(root: HTMLElement, signal: AbortSignal) {
  let context: AudioContext | undefined;
  let output: GainNode | undefined;
  let resuming: Promise<void> | undefined;
  let available = Boolean(Audio);
  let activated = false;
  let nextOnset = 0;
  let soundEpoch = 0;
  const heard = new Set<string>();
  const notes = new Set<OscillatorNode>();

  function cancelSound() {
    soundEpoch++;
    for (const note of notes) note.stop();
    notes.clear();
    nextOnset = 0;
  }

  function vibrate(pattern: number | number[]) {
    if (!gameFeedbackCapabilities.vibration) return;
    try { navigator.vibrate(pattern); } catch { /* Some browsers expose vibration without supporting it. */ }
  }

  function playSound(cue: GameCue) {
    if (!context || !output || context.state !== "running" || !preferences.sound.peek() || document.hidden || signal.aborted) return;
    const now = context.currentTime;
    const local = cue === "press";
    let start = local ? now : Math.max(now, nextOnset);
    if (!local) nextOnset = Math.min(start + 0.13, now + 0.3);
    for (const [from, to, duration] of cueTones(cue)) {
      const note = context.createOscillator();
      const envelope = context.createGain();
      const end = start + duration;
      note.type = cue === "warn" || local ? "triangle" : "sine";
      note.frequency.setValueAtTime(from, start);
      note.frequency.exponentialRampToValueAtTime(to, end);
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(local ? 0.052 : 0.085, start + 0.008);
      envelope.gain.exponentialRampToValueAtTime(0.001, end);
      envelope.gain.linearRampToValueAtTime(0, end + 0.004);
      note.connect(envelope).connect(output);
      notes.add(note);
      note.onended = () => {
        notes.delete(note);
        note.disconnect();
        envelope.disconnect();
      };
      note.start(start);
      note.stop(end + 0.005);
      start += duration * 0.8;
    }
  }

  function play(cue: GameCue, key?: string) {
    if (key) {
      if (heard.has(key)) return;
      heard.add(key);
    }
    if (!activated || document.hidden || signal.aborted) return;
    if (preferences.vibration.peek()) vibrate(cue === "press" ? 10 : cue === "warn" ? [18, 24, 18] : 24);
    if (!preferences.sound.peek()) return;
    if (resuming && context?.state !== "running") {
      const epoch = soundEpoch;
      void resuming.then(() => { if (epoch === soundEpoch) playSound(cue); });
    } else playSound(cue);
  }

  function unlock() {
    activated = true;
    if (!Audio || !available || !preferences.sound.peek() || signal.aborted) return;
    try {
      if (!context) {
        context = new Audio();
        output = context.createGain();
        output.connect(context.destination);
      }
      if (context.state === "running" || resuming) return;
      resuming = context.resume().catch(() => {}).finally(() => { resuming = undefined; });
    } catch {
      available = false;
    }
  }

  function press() {
    unlock();
    play("press");
  }

  function inGame(target: Element) {
    return root.contains(target) || Boolean(target.closest(overlays));
  }

  document.addEventListener("click", event => {
    const target = event.target;
    if (!event.isTrusted || !(target instanceof Element) || !inGame(target)) return;
    const label = target.closest("label");
    const control = target.closest(controls) ?? label?.control;
    if (!control || control.closest('[aria-disabled="true"], [inert], [data-game-preference]') || control.matches(":disabled")) return;
    // Native labels forward activation to the associated input.
    if (label && control === label.control && !control.contains(target)) return;
    if (control instanceof HTMLInputElement && !["button", "checkbox", "file", "radio", "range", "reset", "submit"].includes(control.type)) {
      unlock();
      return;
    }
    press();
    if (control.hasAttribute("data-game-card-inspect")) {
      play("reveal");
    }
  }, { capture: true, signal });

  document.addEventListener("change", event => {
    if (event.isTrusted && event.target instanceof HTMLSelectElement && inGame(event.target)) press();
  }, { capture: true, signal });

  document.addEventListener("keydown", event => {
    const target = event.target;
    if (!event.isTrusted || event.repeat || !(target instanceof Element) || !inGame(target)) return;
    if (event.key === "Escape" && target.closest(`${overlays}, details[open]`)) press();
    else if (event.key === "Enter" || event.key === " ") unlock();
  }, { capture: true, signal });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    cancelSound();
    if (preferences.vibration.peek()) vibrate(0);
  }, { signal });
  window.addEventListener("storage", event => {
    if (event.key === "kelana-game-sound" || event.key === null) {
      preferences.sound.value = storedPreference("sound", true);
      if (!preferences.sound.peek()) cancelSound();
    }
    if (event.key === "kelana-game-vibration" || event.key === null) {
      preferences.vibration.value = storedPreference("vibration", false);
      if (!preferences.vibration.peek()) vibrate(0);
    }
  }, { signal });
  signal.addEventListener("abort", () => {
    cancelSound();
    if (preferences.vibration.peek()) vibrate(0);
    void context?.close().catch(() => {});
  }, { once: true });

  return {
    play,
    setPreference(name: Preference, enabled: boolean) {
      preferences[name].value = enabled;
      try { localStorage.setItem(`kelana-game-${name}`, String(enabled)); } catch { /* Use the preference in memory. */ }
      if (!enabled && name === "sound") cancelSound();
      if (!enabled && name === "vibration") vibrate(0);
      press();
    },
  };
}

export const GameFeedbackContext = createContext<ReturnType<typeof createGameFeedback> | null>(null);
