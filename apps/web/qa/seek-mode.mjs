import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { observeGameFeedback, verifyLobbyFeedbackIcons } from "./game-feedback.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const results = join(root, "qa-results");
await mkdir(results, { recursive: true });
const initialTime = 1_800_000_000_000;
const catalog = "/catalog";
const studioUrl = "/?play=rulebook-studio";
const packId = "official-jakarta-compact-seek";
const officialEmail = "official@kelana.test";

let now = initialTime;
const server = createSoloServer({
  databasePath: ":memory:",
  now: () => now,
  staticDir: join(root, "dist"),
  allowSandboxAuthOtp: true,
  officialEditionEmail: officialEmail,
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;

let browser;
try {
  // 1. Verify public catalog and lobby QA are completely removed at the API layer
  const listing = await fetch(`${origin}/api/rulebooks?format=hide-and-seek`).then((response) => response.json());
  assert.equal("allowHideSeekQa" in listing, false, "GET /api/rulebooks must omit allowHideSeekQa");
  const rejected = await fetch(`${origin}/api/rulebooks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "create-free-room", packId, version: listing.listings[0].version, qa: true }),
  });
  assert.equal(rejected.status, 403);
  assert.equal((await rejected.json()).error, "qa-studio-only");

  browser = await chromium.launch({
    channel: "chromium",
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const opts = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const hostCtx = await browser.newContext(opts);
  await observeGameFeedback(hostCtx);
  const guestCtx = await browser.newContext(opts);
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  host.setDefaultTimeout(20_000);
  guest.setDefaultTimeout(20_000);

  async function clickAction(page, selector) {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/api/rulebooks") && r.request().method() === "POST"),
      page.locator(selector).click(),
    ]);
    const data = await response.json();
    assert.equal(data.error, undefined, JSON.stringify(data));
    await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
    return response.request().postDataJSON();
  }

  function inviteCode(url) {
    return new URL(url).searchParams.get("room");
  }

  async function view(page, code) {
    const response = await page.request.get(`${origin}/api/rulebooks/rooms/${code}`);
    assert.equal(response.status(), 200);
    return response.json();
  }

  function advance(page, step) {
    return clickAction(page, `[data-action="qa-advance"][data-step="${step}"]`);
  }

  const post = (page, data) => page.request.post(`${origin}/api/rulebooks`, { data });

  // 2. Legacy /?play=rulebook-seek redirects to /catalog?format=hide-and-seek & public lobby has ZERO QA controls
  await host.goto(`${origin}/?play=rulebook-seek`);
  await host.getByRole("heading", { name: "Arena", level: 1, exact: true }).waitFor();
  assert.equal(new URL(host.url()).pathname, "/catalog");
  assert.equal(new URL(host.url()).searchParams.get("format"), "hide-and-seek");
  assert.equal(await host.locator('[data-action="start-qa"]').count(), 0);
  assert.equal(await host.getByText(/Buat Ruang QA|Mode QA/i).count(), 0);
  await assertCleanUiCopy(host, "seek-mode public catalog");

  await host.goto(`${origin}${catalog}?edition=${packId}`);
  const startFree = host.locator('button[data-cat-action="play"]');
  await startFree.waitFor();
  await host.waitForFunction(() => !document.querySelector('button[data-cat-action="play"]')?.hasAttribute("disabled"));
  await startFree.click();
  const gate = host.getByTestId("auth-modal");
  await gate.getByText(/Masuk dengan email untuk membuat ruang/).waitFor();
  assert.equal(new URL(host.url()).searchParams.has("room"), false);
  await gate.locator("#auth-email-input").fill(officialEmail);
  await gate.getByTestId("auth-send-otp").click();
  await gate.getByRole("button", { name: "Pakai kode" }).click();
  await gate.getByTestId("auth-verify-otp").click();
  await host.getByRole("button", { name: "Undang", exact: true }).waitFor();
  await host.getByRole("button", { name: "Undang", exact: true }).click();
  const normalInvite = await host.locator('[data-testid="invite-link"]').getAttribute("href");
  const normalCode = inviteCode(normalInvite);
  assert.equal((await view(host, normalCode)).qa, undefined);
  assert.equal(await host.locator('[data-action="start-qa"], [data-testid="draft-playtest-badge"], #sg-qa-location').count(), 0);
  assert.equal(await host.getByText(/Buat Ruang QA|Mode QA|Ruang QA/i).count(), 0);
  await host.keyboard.press("Escape").catch(() => {});
  await host.screenshot({ path: join(results, "seek-public-lobby-clean.png") });
  await assertCleanUiCopy(host, "seek-mode public lobby");

  // More Options fits at 320px and the icons reflect and save each preference.
  await host.setViewportSize({ width: 320, height: 640 });
  const lobbyMenu = host.getByLabel("Menu permainan", { exact: true });
  await lobbyMenu.press("Enter");
  const { sound, vibration } = await verifyLobbyFeedbackIcons(host);
  for (const [button, name, initiallyEnabled] of [[sound, "sound", true], [vibration, "vibration", false]]) {
    const originalIcon = await button.locator("svg").innerHTML();
    assert.equal(await button.getAttribute("aria-pressed"), String(initiallyEnabled));
    await button.press("Space");
    assert.equal(await button.getAttribute("aria-pressed"), String(!initiallyEnabled));
    assert.notEqual(await button.locator("svg").innerHTML(), originalIcon);
    assert.equal(await host.evaluate(key => localStorage.getItem(`kelana-game-${key}`), name), String(!initiallyEnabled));
  }
  await host.screenshot({ path: join(results, "seek-public-lobby-menu-320.png") });
  await sound.press("Space");
  await vibration.press("Space");
  await host.keyboard.press("Escape");
  assert.ok(await lobbyMenu.evaluate(element => element === document.activeElement));
  await host.setViewportSize(opts.viewport);

  // Public room rejects virtual GPS and Sandbox controls
  const falseStep = { type: "seek-qa-advance", step: "minute", actionId: "disallowed" };
  assert.equal((await post(host, { ...falseStep, roomCode: normalCode })).status(), 403);
  const badFix = {
    type: "room-action",
    roomCode: normalCode,
    action: { type: "check-in-start", actionId: "invalid-fix", fix: { qaLocationId: "csw-asean" } },
  };
  assert.equal((await (await post(host, badFix)).json()).error, "invalid-qa-location");

  // 3. Official Edition Manager runs unified Hide & Seek Uji Meja (Virtual) at 2x from Studio
  await host.goto(`${origin}${studioUrl}`);
  await host.getByTestId("studio-official-editions").waitFor();
  await host.locator(`[data-action="open-playtest"][data-pack="${packId}"]`).first().click();
  await host.getByTestId("seek-playtest-setup").waitFor();
  await assertCleanUiCopy(host, "Studio Seek playtest setup");

  await host.locator("#st-seek-playtest-mode").selectOption("tabletop");
  assert.equal(await host.locator("#st-seek-playtest-speed").inputValue(), "2");
  await Promise.all([
    host.waitForURL((u) => u.searchParams.get("play") === "rulebook-seek" && Boolean(u.searchParams.get("room"))),
    host.getByTestId("studio-playtest-btn").click(),
  ]);
  const ttCode = new URL(host.url()).searchParams.get("room");
  assert.ok(ttCode);
  assert.match(await host.getByTestId("draft-playtest-badge").innerText(), /Uji Meja · 2×/);
  await host.locator("#sg-qa-location").waitFor();
  assert.equal(await host.locator('[data-testid="seek-sandbox-controls"]').count(), 0, "Uji Meja must not expose Sandbox overrides");
  await guest.goto(host.url());
  await clickAction(guest, '[data-action="join-room"]');
  for (const page of [host, guest]) {
    await clickAction(page, '[data-action="sim-start-checkin"]');
    await clickAction(page, '[data-action="mark-ready"]');
  }
  await clickAction(host, '[data-action="start-match"]');
  assert.match(await host.getByTestId("draft-playtest-badge").innerText(), /Uji Meja · 2×/);
  await host.getByRole("button", { name: "Lokasi Virtual Uji Meja" }).click();
  await host.locator("#sg-qa-location").waitFor();
  assert.equal(await host.locator('[data-testid="seek-sandbox-controls"]').count(), 0);
  // Uji Meja rejects Sandbox controls at the API layer too
  assert.equal((await post(host, {
    type: "seek-sandbox-control",
    roomCode: ttCode,
    actionId: "tt-reject-pause",
    action: { type: "pause" },
  })).status(), 403);
  await assertCleanUiCopy(host, "seek-mode Uji Meja room");

  // 4. Unified Studio Playtest: Sandbox fasilitator (pause/resume, advance, phase-end SSE, grant-card, audit, Thermometer, role swap, report)
  await host.goto(`${origin}${studioUrl}`);
  await host.locator(`[data-action="open-playtest"][data-pack="${packId}"]`).first().click();
  await host.getByTestId("seek-playtest-setup").waitFor();
  await host.locator("#st-seek-playtest-mode").selectOption("sandbox");
  await host.locator("#st-seek-playtest-speed").selectOption("1");
  await Promise.all([
    host.waitForURL((u) => u.searchParams.get("play") === "rulebook-seek" && Boolean(u.searchParams.get("room"))),
    host.getByTestId("studio-playtest-btn").click(),
  ]);
  const code = new URL(host.url()).searchParams.get("room");
  assert.ok(code && code !== ttCode && code !== normalCode);
  assert.equal((await view(host, code)).qa, true);
  assert.match(await host.getByTestId("draft-playtest-badge").innerText(), /Sandbox/);

  await guest.goto(host.url());
  await clickAction(guest, '[data-action="join-room"]');
  assert.equal((await post(guest, { ...falseStep, roomCode: code })).status(), 403);

  for (const page of [host, guest]) {
    await clickAction(page, '[data-action="sim-start-checkin"]');
    await clickAction(page, '[data-action="mark-ready"]');
  }
  await clickAction(host, '[data-action="start-match"]');

  // Virtual location selection & anchor lock
  await host.getByRole("button", { name: "Kontrol Sandbox" }).click();
  await host.getByLabel("Lokasi simulasi kamu").selectOption("mrt-blok-m");
  await host.locator('[data-panel="board"]').click();
  await host.locator("[data-map-ready=true]").waitFor();
  const anchor = host.locator('[data-action="verify-anchor"][data-station="mrt-blok-m"]');
  const otherAnchor = host.locator('[data-action="verify-anchor"][data-station="mrt-senayan"]');
  const fallback = host.getByRole("group", { name: "Pilih titik", exact: true });
  assert.equal(await host.getByRole("button", { name: "Pilih titik dari daftar" }).count(), 0);
  assert.equal(await fallback.count(), 0);
  await host.locator('button[data-map-point="mrt-senayan"]').press("Enter");
  await otherAnchor.waitFor();
  await host.locator('button[data-map-point="mrt-blok-m"]').press("Enter");
  await anchor.waitFor();
  assert.ok(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await host.screenshot({ path: join(results, "seek-qa-point-map.png") });

  // The point list becomes available if the map cannot load.
  await host.route("**/api/map/config", route => route.fulfill({ json: { mode: "geoapify-vector", styleUrl: "/qa-tiles/style.json" } }));
  await host.route("**/qa-tiles/style.json", route => route.abort());
  await host.reload();
  const retryMap = host.getByRole("button", { name: "Muat ulang peta", exact: true });
  await retryMap.waitFor();
  await fallback.locator('button[data-station="mrt-senayan"]').press("Enter");
  await otherAnchor.waitFor();
  await fallback.locator('button[data-station="mrt-blok-m"]').press("Enter");
  await anchor.waitFor();
  await host.screenshot({ path: join(results, "seek-qa-map-list-fallback.png") });
  await host.unroute("**/api/map/config");
  await host.unroute("**/qa-tiles/style.json");
  await retryMap.click();
  await host.locator("[data-map-ready=true]").waitFor();
  assert.equal(await fallback.count(), 0);

  await anchor.click();
  await clickAction(host, '[data-action="lock-anchor"]');
  const anchorBanner = host.getByTestId("game-fx-overlay").locator('[data-fx-kind="banner"]');
  await anchorBanner.filter({ hasText: "Titik Sembunyi Terkunci!" }).waitFor({ state: "attached" });
  assert.equal(await guest.getByTestId("game-fx-overlay").getByText("Titik Sembunyi Terkunci!").count(), 0);

  // Sandbox pause -> Dijeda badge -> resume -> +1 mnt -> +5 mnt -> custom seconds advance
  await host.getByRole("button", { name: "Kontrol Sandbox" }).click();
  await clickAction(host, '[data-sandbox-action="pause"]');
  assert.match(await host.getByTestId("draft-playtest-badge").innerText(), /Dijeda/);
  await clickAction(host, '[data-sandbox-action="resume"]');
  assert.match(await host.getByTestId("draft-playtest-badge").innerText(), /^Sandbox$/);

  const jump = await advance(host, "minute");
  assert.equal((await view(guest, code)).room.now, initialTime + 60_000);
  assert.equal((await post(host, jump)).status(), 200);
  assert.equal((await view(host, code)).room.now, initialTime + 60_000);
  await advance(host, "five-minutes");
  assert.equal((await view(guest, code)).room.now, initialTime + 360_000);
  assert.equal((await view(host, normalCode)).room.now, initialTime);
  await host.screenshot({ path: join(results, "seek-qa-head-start.png") });

  // More menu, Escape focus restoration, 320px overflow, persistent MapLibre canvas
  const menu = host.locator('summary[aria-label="Menu permainan"]');
  const refresh = host.getByRole("button", { name: "Muat ulang", exact: true });
  const exit = host.getByRole("button", { name: "Kembali ke Katalog" });
  assert.equal(await host.locator(".sg-nav button").count(), 3);
  assert.equal(await refresh.isVisible(), false);
  assert.equal(await exit.isVisible(), false);
  await host.locator("[data-map-ready=true]").waitFor();
  const canvas = await host.locator(".maplibregl-canvas").elementHandle();
  await menu.press("Enter");
  await refresh.waitFor();
  assert.equal(await exit.isVisible(), true);
  assert.equal(await host.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await host.screenshot({ path: join(results, "seek-more-menu.png") });
  await host.setViewportSize({ width: 320, height: 700 });
  const narrowMenu = await exit.boundingBox();
  assert.ok(narrowMenu.x >= 0 && narrowMenu.x + narrowMenu.width <= 320);
  await host.setViewportSize(opts.viewport);
  await refresh.press("Escape");
  assert.equal(await refresh.isVisible(), false);
  assert.equal(await menu.evaluate((element) => document.activeElement === element), true);
  await menu.click();
  await Promise.all([
    host.waitForResponse((r) => new URL(r.url()).pathname === `/api/rulebooks/rooms/${code}` && r.request().method() === "GET"),
    refresh.click(),
  ]);
  await host.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
  assert.equal(await canvas.evaluate((element) => element.isConnected), true);
  assert.equal(await refresh.isVisible(), false);

  // Phase-end jump -> immediate SSE sync on guest (< 1.5s)
  const phaseJumpAt = Date.now();
  const jumpToRelease = await advance(host, "phase-end");
  const seeking = (await view(guest, code)).room;
  assert.equal(seeking.phase, "seeking");
  assert.equal(seeking.now, seeking.releaseAt);
  const staleDeadline = await post(host, { ...jumpToRelease, actionId: "stale-phase" });
  assert.equal((await staleDeadline.json()).error, "qa-deadline-changed");
  await guest.getByText("Fase Cari", { exact: false }).first().waitFor({ timeout: 1500 });
  await guest.getByTestId("game-fx-overlay").getByText("Waktu Mencari Dimulai").waitFor({ state: "attached" });
  assert.ok(Date.now() - phaseJumpAt < 1500, "Guest must receive Sandbox phase jump via SSE before a 3-second poll cycle");

  // Host grants a card from draw pile -> visible in Sandbox audit trail on BOTH host and guest!
  if ((await host.locator('[data-sandbox-action="grant-card"]').count()) === 0) {
    await host.getByRole("button", { name: "Kontrol Sandbox" }).click();
  }
  await clickAction(host, '[data-sandbox-action="grant-card"]');
  await host.getByTestId("seek-sandbox-audit").waitFor();
  assert.ok((await view(host, code)).deck.hand.length >= 1, "Grant card should add a card to Hider hand");

  await assertCleanUiCopy(guest, "seek-mode Sandbox room");
  await guest.getByRole("button", { name: "Kontrol Sandbox" }).click();
  assert.equal(await guest.locator('[data-action="qa-advance"]').count(), 0);
  await guest.getByTestId("seek-sandbox-audit").waitFor();
  assert.equal(await guest.getByLabel("Lokasi simulasi kamu").inputValue(), "csw-asean");

  // Thermometer clue + SSE abort fallback + regroup + role swap
  await guest.locator('[data-panel="ask"]').click();
  await guest.locator('[data-family="thermometer"]').click();
  await guest.locator('[data-item="therm-500m"]').click();
  await clickAction(guest, '[data-action="start-thermometer"]');
  await guest.getByRole("button", { name: "Kontrol Sandbox" }).click();
  await guest.getByLabel("Lokasi simulasi kamu").selectOption("mrt-blok-m");
  await guest.locator('[data-panel="ask"]').click();
  await clickAction(guest, '[data-action="mark-thermometer-end"]');
  await guest.locator('[data-map-point="thermometer-b"]').waitFor();
  await clickAction(guest, '[data-action="ask-clue"]');
  const thermo = (await view(guest, code)).room.questions[0];
  const points = (await view(guest, code)).publicBoard;
  const station = points.stations.find((value) => value.id === "mrt-blok-m");
  assert.deepEqual(thermo.referencePoint, { latitude: station.latitude, longitude: station.longitude });
  assert.deepEqual(thermo.thermometerStart, { latitude: points.startPoint.latitude, longitude: points.startPoint.longitude });
  await host.getByRole("button", { name: "Jawab", exact: true }).click();
  await host.locator('[data-answer="hotter"]').click();
  await clickAction(host, '[data-action="answer-pending"]');

  // Abort SSE /events on guest to verify automatic fallback to 3-second polling recovery
  await guest.route(`**/api/rulebooks/rooms/${code}/events`, (route) => route.abort());
  await guest.getByRole("button", { name: "Kontrol Sandbox" }).click();
  await guest.getByLabel("Lokasi simulasi kamu").selectOption("mrt-blok-a");
  await guest.reload();
  await guest.getByRole("button", { name: "Kontrol Sandbox" }).click();
  assert.equal(await guest.getByLabel("Lokasi simulasi kamu").inputValue(), "mrt-blok-a");
  await guest.locator('[data-panel="board"]').click();
  await clickAction(guest, '[data-action="seeker-check-in"]');
  assert.equal((await view(host, code)).room.seekerPosition.stationId, "mrt-blok-a");

  await host.getByRole("button", { name: "Kontrol Sandbox" }).click();
  await advance(host, "phase-end");
  assert.equal((await view(guest, code)).room.regroupPoint.id, "mrt-blok-a");
  await guest.locator('[data-action="regroup"]').waitFor({ timeout: 8000 });
  await guest.unroute(`**/api/rulebooks/rooms/${code}/events`);
  await host.getByLabel("Lokasi simulasi kamu").selectOption("mrt-blok-a");
  for (const page of [host, guest]) await clickAction(page, '[data-action="regroup"]');
  const next = (await view(guest, code)).room;
  assert.equal(next.role, "hider");
  await guest.getByTestId("game-fx-overlay").getByText("Giliranmu Bersembunyi").waitFor({ state: "attached" });
  assert.equal(next.turnStartPoint.id, "mrt-blok-a");
  assert.equal(next.releaseAt - next.now, 25 * 60_000);

  // Open the guest's More menu while the board is still active.
  await guest.locator('summary[aria-label="Menu permainan"]').click();
  await guest.getByRole("button", { name: "Kembali ke Katalog" }).click();
  await guest.getByRole("heading", { name: "Arena", level: 1, exact: true }).waitFor();
  await assertCleanUiCopy(guest, "seek-mode catalog");
  const guestExitUrl = new URL(guest.url());
  assert.equal(guestExitUrl.pathname, "/catalog");
  assert.equal(guestExitUrl.searchParams.has("play"), false);
  assert.equal(guestExitUrl.searchParams.has("room"), false);

  // End sandbox session and inspect Laporan uji privat in Studio
  assert.equal((await post(host, {
    type: "room-action",
    roomCode: code,
    action: { type: "leave", actionId: "finish-sandbox-qa" },
  })).status(), 200);
  await host.goto(`${origin}${studioUrl}`);
  await host.locator(`[data-action="open-playtest"][data-pack="${packId}"]`).first().click();
  await host.getByTestId("seek-playtest-report").waitFor();
  await host.getByRole("button", { name: "Lihat laporan uji privat" }).click();
  await host.getByTestId("seek-playtest-report").getByText("Kontrol Sandbox yang diterima").waitFor();
  assert.equal(await host.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await host.screenshot({ path: join(results, "seek-studio-playtest-report.png") });
  await assertCleanUiCopy(host, "Studio Seek playtest report");
  console.log("Hide & Seek unified Studio Playtest QA passed (clean public lobby, Uji Meja 2x, Sandbox overrides/audit/report, Thermometer, role swap, More menu).");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
