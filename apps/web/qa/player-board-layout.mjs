import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";

const web = fileURLToPath(new URL("../", import.meta.url));
const baseline = Boolean(process.env.PLAYER_BOARD_DIST);
const dist = process.env.PLAYER_BOARD_DIST ? resolve(process.env.PLAYER_BOARD_DIST) : join(web, "dist");
const output = join(web, "qa-results", baseline ? "player-board-before" : "player-board-after");
const runs = Number(process.env.PLAYER_BOARD_RUNS || 3);
const originTime = 1_800_000_000_000;
let now = originTime;
let actionId = 0;
const app = createSoloServer({ databasePath: ":memory:", staticDir: dist, now: () => now, allowSimulatedLocation: true });
app.listen(0, "127.0.0.1");
await once(app, "listening");
const origin = `http://127.0.0.1:${app.address().port}`;
const browser = await chromium.launch({
  channel: "chromium",
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-precise-memory-info"],
});
await mkdir(output, { recursive: true });
const results = [];

async function post(page, data) {
  const response = await page.request.post(`${origin}/api/rulebooks`, { data });
  const body = await response.json();
  assert.ok(response.ok(), `${data.type} ${data.action?.type ?? ""}: ${body.error}`);
  return body;
}

const act = (page, code, action) => post(page, {
  type: "room-action", roomCode: code, action: { ...action, actionId: `flow-${++actionId}` },
});
const view = async (page, code) => (await page.request.get(`${origin}/api/rulebooks/rooms/${code}`)).json();
const fix = point => ({ latitude: point.latitude, longitude: point.longitude, accuracy: 10, timestamp: now });

async function clickPost(page, action) {
  const [response] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith("/api/rulebooks") && response.request().method() === "POST"),
    page.locator(`button[data-action="${action}"]`).click(),
  ]);
  assert.ok(response.ok(), `${action}: ${(await response.json()).error}`);
}

async function setup(mode, host, guest) {
  const { roomCode: code } = await post(host, { type: "create-free-room",
    packId: `official-jakarta-compact-${mode}`, version: mode === "claim" ? 2 : 3, mode: guest ? "group" : "solo", hostName: "Arga",
  });
  if (guest) await post(guest, { type: "join-room", roomCode: code, name: "Naya" });
  const { publicBoard } = await view(host, code);
  for (const player of guest ? [host, guest] : [host]) {
    await act(player, code, { type: "check-in-start", fix: fix(publicBoard.startPoint) });
    await act(player, code, { type: "ready", ready: true });
  }
  await act(host, code, { type: "start" });
  if (guest) {
    const station = publicBoard.stations.find(point => point.id === "mrt-blok-m");
    await act(host, code, { type: "lock-anchor", stationId: station.id, fix: fix(station) });
    now = (await view(host, code)).room.releaseAt;
    await act(guest, code, { type: "ask", family: "radar", itemId: "rad-1km", fix: fix(publicBoard.startPoint) });
  }
  return code;
}

async function load(page, mode, code) {
  await page.goto(`${origin}/?play=rulebook-${mode}&room=${code}`, { waitUntil: "domcontentloaded" });
  const map = page.locator(".sg-board[data-map-ready=true]");
  await map.waitFor();
  if (!baseline) {
    const geometry = await page.evaluate(() => {
      const bounds = selector => document.querySelector(selector).getBoundingClientRect();
      return {
        objective: bounds(".play-objective").bottom, map: bounds(".play-map-stage"),
        dock: bounds(".sg-dock").top, scrollWidth: document.documentElement.scrollWidth, width: innerWidth,
      };
    });
    assert.ok(geometry.objective <= geometry.map.top + 1, "Objective must sit above the map");
    assert.ok(geometry.map.bottom <= geometry.dock + 1 && geometry.map.height >= 140, "The action dock must leave a usable board");
    assert.ok(geometry.scrollWidth <= geometry.width);
    assert.equal(await page.locator(".play-press-spark").evaluate(el => getComputedStyle(el).pointerEvents), "none");
  }
  return map.locator("canvas.maplibregl-canvas").elementHandle();
}

async function measure(page, operation) {
  await page.evaluate(() => {
    const sample = { gaps: [], heapStart: performance.memory?.usedJSHeapSize, id: 0 };
    let previous;
    const frame = timestamp => {
      if (previous !== undefined) sample.gaps.push(timestamp - previous);
      previous = timestamp;
      sample.id = requestAnimationFrame(frame);
    };
    sample.id = requestAnimationFrame(frame);
    window.playSample = sample;
  });
  await operation();
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 450)));
  return page.evaluate(() => {
    const sample = window.playSample;
    cancelAnimationFrame(sample.id);
    delete window.playSample;
    const gaps = sample.gaps.sort((a, b) => a - b);
    const scripts = performance.getEntriesByType("resource").filter(resource => /\.(?:m?js)$/.test(new URL(resource.name).pathname));
    return {
      frames: gaps.length,
      medianGapMs: gaps[Math.floor(gaps.length / 2)],
      p95GapMs: gaps[Math.ceil(gaps.length * .95) - 1],
      gapsOver25Ms: gaps.filter(gap => gap > 25).length,
      averageFps: 1_000 * gaps.length / gaps.reduce((sum, gap) => sum + gap, 0),
      estimatedMissed60HzFrames: gaps.reduce((sum, gap) => sum + Math.max(0, Math.round(gap * 60 / 1_000) - 1), 0),
      heapStart: sample.heapStart,
      heapEnd: performance.memory?.usedJSHeapSize,
      jsEncodedBytes: scripts.reduce((sum, script) => sum + script.encodedBodySize, 0),
      jsDecodedBytes: scripts.reduce((sum, script) => sum + script.decodedBodySize, 0),
    };
  });
}

async function run(mode, returnSize, reducedMotion, index) {
  const options = { viewport: returnSize, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    serviceWorkers: "block", reducedMotion };
  const page = await browser.newPage(options);
  const guest = mode === "seek" ? await browser.newPage(options) : undefined;
  const label = `${mode}-${returnSize.width}-${reducedMotion}-${index}`;
  const capture = (state, target = page) => index === 0 ? target.screenshot({ path: join(output, `${label}-${state}.png`) }) : undefined;
  try {
    now = originTime;
    const code = await setup(mode, page, guest);
    const canvas = await load(page, mode, code);
    if (guest) await load(guest, mode, code);
    await capture("board", guest ?? page);
    const result = await measure(page, async () => {
      if (mode === "claim") {
        await page.locator('button[data-map-point="m-bloc"]').press("Enter");
        await capture("landmark");
        await clickPost(page, "checkin-landmark");
        await page.locator("#claim-input-answer").waitFor();
        await capture("challenge");
        await page.locator("#claim-input-answer").fill("2");
        await clickPost(page, "submit-input");
        await page.getByRole("button", { name: "Kartu", exact: true }).click();
        const card = page.locator('button[data-action="select-claim-reward"]').first();
        await card.press("Enter");
        await capture("reward");
        await clickPost(page, "choose-claim-reward");
        const handCard = page.locator("button.cg-tactic").first();
        await handCard.waitFor();
        await capture("hand");
        await handCard.click();
        const eligible = page.locator("button.board-map-pin-eligible").first();
        if (await eligible.count()) await eligible.press("Enter");
        await capture("target");
        await page.getByRole("button", { name: "Skor", exact: true }).click();
        await capture("score");
      } else {
        const { room } = await view(page, code);
        const question = room.questions.at(-1);
        const answer = page.locator(`button[data-answer="${question.privateComputedAnswer.code}"]`);
        if (!await answer.isVisible()) await page.getByRole("button", { name: "Jawab", exact: true }).click();
        await answer.waitFor();
        await capture("pending");
        await answer.press("Enter");
        await clickPost(page, "answer-pending");
        const cards = page.locator('button[data-action="choose-draw"]');
        await cards.first().press("Enter");
        await capture("reward");
        await clickPost(page, "confirm-draw");
        await guest.locator(".sg-map-result").waitFor();
        await capture("deduction", guest);
        await capture("hand");
      }
    });
    assert.equal(await canvas.evaluate(element => element.isConnected), true);
    if (reducedMotion === "reduce") {
      assert.equal(await page.locator("[data-game-motion], [data-fx-kind]").count(), 0);
    }
    const cdp = await page.context().newCDPSession(page);
    await page.goto(`${origin}/catalog`, { waitUntil: "domcontentloaded" });
    await cdp.send("HeapProfiler.collectGarbage");
    const heapAfterExit = await page.evaluate(() => performance.memory?.usedJSHeapSize);
    assert.equal(await page.locator(".sg-game").count(), 0);
    results.push({ label, ...result, heapAfterExit });
  } finally {
    await page.close();
    await guest?.close();
  }
}

try {
  for (const mode of ["claim", "seek"]) {
    for (let index = 0; index < runs; index++) await run(mode, { width: 390, height: 844 }, "no-preference", index);
    await run(mode, { width: 320, height: 640 }, "reduce", 0);
  }
  console.table(results);
} finally {
  await writeFile(join(output, "metrics.json"), JSON.stringify({ chromium: browser.version(), results }, null, 2) + "\n");
  await browser.close();
  await new Promise(resolve => app.close(resolve));
}
