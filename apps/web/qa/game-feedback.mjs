import assert from "node:assert/strict";

// Observe native Web Audio scheduling at the browser boundary. A note's first
// frequency identifies the cue without instrumenting the production runtime.
export async function observeGameFeedback(target) {
  await target.addInitScript(() => {
    const trace = { audio: [], vibration: [] };
    window.gameFeedbackTrace = trace;
    const NativeAudio = window.AudioContext;
    window.AudioContext = class extends NativeAudio {
      createOscillator() {
        const oscillator = super.createOscillator();
        const set = oscillator.frequency.setValueAtTime.bind(oscillator.frequency);
        oscillator.frequency.setValueAtTime = (value, at) => {
          trace.audio.push(value);
          return set(value, at);
        };
        return oscillator;
      }
    };
    Object.defineProperty(navigator, "vibrate", { value: pattern => { trace.vibration.push(pattern); return true; } });
  });
}

const firstNote = { press: 290, draw: 180, reveal: 270, card: 170, notice: 390, confirm: 310, warn: 235, result: 150, claimEast: 440, claimWest: 523.25 };

export function feedbackTrace(page) {
  return page.evaluate(() => window.gameFeedbackTrace);
}

export function resetFeedbackTrace(page) {
  return page.evaluate(() => {
    window.gameFeedbackTrace.audio.length = 0;
    window.gameFeedbackTrace.vibration.length = 0;
  });
}

export async function verifyLobbyFeedbackIcons(page) {
  const group = page.getByRole("group", { name: "Suara dan getaran", exact: true });
  await group.waitFor();
  const sound = group.getByRole("button", { name: "Suara permainan", exact: true });
  const vibration = group.getByRole("button", { name: "Getaran", exact: true });
  for (const button of [sound, vibration]) {
    assert.equal(await button.innerText(), "");
    assert.equal(await button.locator('svg[aria-hidden="true"]').count(), 1);
    const { width, height } = await button.boundingBox();
    assert.ok(width >= 44 && height >= 44);
  }
  assert.ok(await group.evaluate(element => {
    const panel = element.parentElement;
    const { left, right } = panel.getBoundingClientRect();
    return left >= 0 && right <= innerWidth && panel.scrollWidth <= panel.clientWidth &&
      document.documentElement.scrollWidth <= innerWidth;
  }));
  return { sound, vibration };
}

export async function expectGameCue(page, cue, count = 1) {
  const frequency = firstNote[cue];
  if (count) await page.waitForFunction(({ frequency, count }) =>
    window.gameFeedbackTrace.audio.filter(note => note === frequency).length >= count, { frequency, count }, { timeout: 5000 })
    .catch(async error => {
      const { audio } = await feedbackTrace(page);
      throw new Error(`Expected ${count} ${cue} cue(s), scheduled frequencies: ${audio.join(", ")}`, { cause: error });
    });
  const { audio } = await feedbackTrace(page);
  assert.equal(audio.filter(note => note === frequency).length, count, `${cue} cue count`);
}
