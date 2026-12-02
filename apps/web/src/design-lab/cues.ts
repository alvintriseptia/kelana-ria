export function createLabCues() {
  const soundSupported = typeof AudioContext !== "undefined";
  const hapticsSupported = typeof navigator.vibrate === "function";
  let context: AudioContext | undefined;
  let sound = false;
  let haptics = false;
  let soundRequest = 0;

  return {
    soundSupported,
    hapticsSupported,
    async enableSound(enabled: boolean) {
      const request = ++soundRequest;
      sound = false;
      if (!enabled || !soundSupported) return false;
      try {
        context ??= new AudioContext();
        await context.resume();
        if (soundRequest === request) sound = context.state === "running";
      } catch {
        if (soundRequest === request) sound = false;
      }
      return sound;
    },
    enableHaptics(enabled: boolean) { haptics = enabled && hapticsSupported; },
    play() {
      if (haptics) navigator.vibrate(24);
      if (!sound || !context || context.state !== "running") return;
      const start = context.currentTime;
      const gain = context.createGain();
      const tone = context.createOscillator();
      tone.type = "triangle";
      tone.frequency.setValueAtTime(523.25, start);
      tone.frequency.setValueAtTime(659.25, start + 0.055);
      gain.gain.setValueAtTime(0.045, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      tone.connect(gain).connect(context.destination);
      tone.start(start);
      tone.stop(start + 0.17);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
    },
    destroy() {
      soundRequest++;
      sound = false;
      haptics = false;
      void context?.close().catch(() => {});
    },
  };
}
