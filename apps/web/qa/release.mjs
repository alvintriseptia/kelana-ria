import assert from "node:assert/strict";
import { assertPageTitle, titleTypography } from "./arena-journey.mjs";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";
import { createRecordedMidtransAdapter, createSoloServer } from "../../api/dist/index.js";
import { phoneOptions } from "./profile.mjs";
import { catalogUrl, openEdition } from "./catalog.mjs";
import { expectGameCue, feedbackTrace, observeGameFeedback, resetFeedbackTrace } from "./game-feedback.mjs";
import { signInQaContext } from "./studio-navigation.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const results = join(root, "qa-results");
await mkdir(results, { recursive: true });

let now = 1_800_000_000_000;
const api = createSoloServer({
  databasePath: ":memory:",
  now: () => now,
  midtrans: createRecordedMidtransAdapter(),
  allowSimulatedLocation: true,
  allowSandboxAuthOtp: true,
});
api.listen(0, "127.0.0.1");
await once(api, "listening");

let browser;
let server;
try {
  server = await preview({
    root,
    preview: {
      host: "127.0.0.1",
      port: 0,
      proxy: { "/api": `http://127.0.0.1:${api.address().port}` },
    },
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({
    channel: "chromium",
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });

  async function openDevice() {
    const context = await browser.newContext(phoneOptions(browser));
    await observeGameFeedback(context);
    const page = await context.newPage();
    return { context, page };
  }

  async function clickAndWaitPost(page, selector) {
    const [response] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === "/api/rulebooks" && r.request().method() === "POST"),
      page.click(selector),
    ]);
    await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
    return response;
  }

  async function refreshSeekRoom(page) {
    await page.locator(".sg-room-menu summary").click();
    await page.locator('button[data-action="refresh"]').click();
    await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
  }

  async function selectEdition(page, format, board) {
    await page.goto(catalogUrl(origin), { waitUntil: "networkidle" });
    const typography = await titleTypography(page.getByRole("heading", { name: "Arena", level: 1 }));
    await openEdition(page, format, board);
    return typography;
  }

  const configurations = [];
  const deniedAdmission = [];

  // A18: Verify inspiration credit and official series link in mobile guide dialog.
  const creditCheck = await openDevice();
  try {
    await creditCheck.page.goto(origin);
    await creditCheck.page.getByRole("button", { name: "Tentang", exact: true }).click();
    const guide = creditCheck.page.getByRole("dialog", { name: "Tentang Kelana Ria" });
    await guide.waitFor();
    const guideText = await guide.innerText();
    assert.match(guideText, /Jet Lag: The Game/);
    for (const creator of ["Adam Chase", "Sam Denby", "Ben Doyle"]) {
      assert.ok(guideText.includes(creator), `Expected creator credit for ${creator}`);
    }
    const link = guide.locator('a[href="https://nebula.tv/jetlag"]');
    assert.ok(await link.isVisible(), "Official Jet Lag Nebula link must be visible");
    await creditCheck.page.screenshot({ path: join(results, "release-credit-guide.png"), fullPage: true });
  } finally {
    await creditCheck.context.close();
  }

  // Obsolete official Claim boards are absent from the public catalog and direct admission stays denied.
  {
    const { context, page } = await openDevice();
    try {
      await signInQaContext(context, origin, "release-admission-check@kelana.test");
      await page.goto(catalogUrl(origin), { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "Arena", level: 1 }).waitFor();
      for (const [board, packId] of [
        ["compact", "official-jakarta-compact-claim"],
        ["jakarta-wide", "official-jakarta-wide-claim"],
      ]) {
        assert.equal(await page.locator(`.arena-row[data-pack-id="${packId}"]`).count(), 0, `${packId} must not appear in catalog`);
        for (const mode of ["solo", "group"]) {
          const response = await context.request.post(`${origin}/api/rulebooks/catalog`, {
            data: { type: "play", edition: packId, version: 1, mode, requestId: `release-claim-${board}-${mode}-0001`, hostName: "QA Host" },
          });
          assert.equal(response.status(), 400);
          assert.deepEqual(await response.json(), { ok: false, error: "pack-unavailable" });
          deniedAdmission.push({ board, format: "claim-the-city", mode, error: "pack-unavailable" });
        }
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: join(results, "release-claim-absent-catalog.png") });
    } finally {
      await context.close();
    }
  }

  // Supported Hide & Seek boards cover launch, invite, reload, role swap, and results.
  for (const board of ["compact", "jakarta-wide"]) {
    const headStartMinutes = board === "jakarta-wide" ? 46 : 26;
    const host = await openDevice();
    const guest = await openDevice();
    try {
      await signInQaContext(host.context, origin, `release-${board}-host@kelana.test`);
      const arenaTypography = await selectEdition(host.page, "hide-and-seek", board);
      await host.page.getByRole("region", { name: "Aturan edisi" })
        .getByText(/Setiap pertanyaan.*sekali per giliran/).waitFor();
      await host.page.getByRole("button", { name: "Buat ruang gratis", exact: true }).click();
      const invite = host.page.getByTestId("invite-link");
      await invite.waitFor({ state: "attached" });
      const inviteHref = await invite.getAttribute("href");
      assert.ok(inviteHref && inviteHref.includes("room=RB-"), "Hide & Seek invite link must be present");
      const roomCode = new URL(inviteHref).searchParams.get("room");

      await guest.page.goto(inviteHref, { waitUntil: "networkidle" });
      await guest.page.fill("#rb-join-name", "Pencari");
      await clickAndWaitPost(guest.page, 'button[data-action="join-room"]');
      await guest.page.waitForFunction(() => document.body.textContent.includes("Kursi Pemain (2/"));

      for (const p of [host.page, guest.page]) {
        await clickAndWaitPost(p, 'button[data-action="sim-start-checkin"]');
        await clickAndWaitPost(p, 'button[data-action="mark-ready"]');
      }
      await clickAndWaitPost(host.page, 'button[data-action="start-match"]');
      await host.page.waitForFunction(() => document.body.textContent.includes("Waktu Sembunyi"));

      await host.page.locator('button[data-map-point="mrt-blok-m"]').press("Enter");
      await host.page.locator('[data-action="verify-anchor"]').click();
      await clickAndWaitPost(host.page, 'button[data-action="lock-anchor"]');
      now += headStartMinutes * 60_000;
      await refreshSeekRoom(guest.page);
      await guest.page.waitForFunction(() => document.body.textContent.includes("Fase Cari"));

      await Promise.all([
        host.page.reload({ waitUntil: "networkidle" }),
        guest.page.reload({ waitUntil: "networkidle" }),
      ]);
      await guest.page.waitForFunction(() => document.body.textContent.includes("Fase Cari"));
      await refreshSeekRoom(host.page);
      await expectGameCue(host.page, "press", 2);

      await guest.page.locator("[data-map-ready=true]").waitFor();
      await guest.page.screenshot({ path: join(results, `release-${board}-seek-map.png`) });
      await guest.page.locator('button[data-map-point="mrt-blok-m"]').press("Enter");
      const guestBoard = guest.page.locator('[data-panel="board"]');
      if (await guestBoard.getAttribute("aria-pressed") !== "true") await guestBoard.click();
      await clickAndWaitPost(guest.page, 'button[data-action="seeker-check-in"]');

      const radarFamily = 'button[data-action="question-family"][data-family="radar"]';
      const radar500 = 'button[data-action="question-option"][data-item="rad-500m"]';
      const askClue = 'button[data-action="ask-clue"]';
      await guest.page.locator('[data-panel="ask"]').click();
      await guest.page.locator(radarFamily).click();
      await guest.page.locator(radar500).click();
      await Promise.all([host.page, guest.page].map(resetFeedbackTrace));
      const originalAsk = (await clickAndWaitPost(guest.page, askClue)).request().postDataJSON();

      await refreshSeekRoom(host.page);
      await host.page.getByRole("button", { name: "Jawab", exact: true }).click();
      await expectGameCue(host.page, "notice");
      await expectGameCue(guest.page, "confirm");
      await expectGameCue(guest.page, "notice", 0);
      await host.page.locator('button[data-answer="yes"]').click();
      await Promise.all([host.page, guest.page].map(resetFeedbackTrace));
      await clickAndWaitPost(host.page, 'button[data-action="answer-pending"]');
      await expectGameCue(host.page, "draw");
      await expectGameCue(host.page, "reveal");
      await expectGameCue(guest.page, "confirm");
      await expectGameCue(guest.page, "draw", 0);
      await host.page.locator('button[data-action="choose-draw"]').first().click();
      await clickAndWaitPost(host.page, 'button[data-action="confirm-draw"]');
      await expectGameCue(host.page, "card");

      const retry = await guest.context.request.post(`${origin}/api/rulebooks`, { data: originalAsk });
      assert.equal(retry.status(), 200);
      assert.equal((await retry.json()).error, undefined);
      const repeat = await guest.context.request.post(`${origin}/api/rulebooks`, {
        data: { ...originalAsk, action: { ...originalAsk.action, actionId: "repeat-radar-500" } },
      });
      assert.equal((await repeat.json()).error, "question-already-used");
      const hostRoom = await host.context.request.get(`${origin}/api/rulebooks/rooms/${roomCode}`).then(r => r.json());
      assert.equal(hostRoom.room.questions.length, 1);
      assert.equal(hostRoom.deck.hiderHandCount, 1);
      assert.equal(hostRoom.deck.activeDraw, null);
      assert.equal(hostRoom.deck.queuedBatchCount, 0);
      await refreshSeekRoom(host.page);
      await expectGameCue(host.page, "draw");
      await expectGameCue(host.page, "card");

      await guest.page.reload();
      await guest.page.locator('[data-panel="history"]').click();
      await expectGameCue(guest.page, "confirm", 0);
      await guest.page.getByRole("heading", { name: "Riwayat petunjuk" }).waitFor();
      const history = guest.page.getByRole("listitem").filter({ hasText: "Radar 500 m" });
      await history.getByText("Ya, di dalam radar", { exact: true }).waitFor();
      assert.equal(await history.count(), 1);
      await guest.page.locator('[data-panel="ask"]').click();
      await guest.page.locator(radarFamily).click();
      const usedRadar = guest.page.locator(radar500);
      assert.equal(await usedRadar.isDisabled(), true);
      await usedRadar.getByText("Sudah dipakai", { exact: true }).waitFor();
      assert.ok(await guest.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await guest.page.screenshot({ path: join(results, `release-${board}-seek-used-question.png`) });
      await guest.page.getByRole("button", { name: "Lihat jawaban sebelumnya" }).click();
      await history.getByText("Ya, di dalam radar", { exact: true }).waitFor();
      await guest.page.locator('[data-panel="ask"]').click();

      await guest.page.locator('button[data-action="question-option"][data-item="rad-1km"]').click();
      await guest.page.locator(`${askClue}[data-item="rad-1km"]:enabled`).waitFor();

      await refreshSeekRoom(host.page);
      await host.page.getByRole("button", { name: "Kode temuan", exact: true }).click();
      const code = (await host.page.locator('[data-testid="hider-found-code"]').textContent()).trim();
      await guestBoard.click();
      await resetFeedbackTrace(guest.page);
      const wrongCode = code === "0000" ? "0001" : "0000";
      await guest.page.locator("#rb-found-input").fill(wrongCode);
      await clickAndWaitPost(guest.page, 'button[data-action="submit-found-code"]');
      await guest.page.getByText(/Kode temuan tidak cocok/).first().waitFor();
      await expectGameCue(guest.page, "warn");
      await expectGameCue(guest.page, "result", 0);
      await guest.page.getByLabel("Menu permainan", { exact: true }).click();
      const sound = guest.page.getByRole("button", { name: "Suara permainan", exact: true });
      const vibration = guest.page.getByRole("button", { name: "Getaran", exact: true });
      await sound.click();
      assert.equal(await sound.getAttribute("aria-pressed"), "false");
      await vibration.click();
      assert.equal(await vibration.getAttribute("aria-pressed"), "true");
      await guest.page.keyboard.press("Escape");
      await Promise.all([host.page, guest.page].map(resetFeedbackTrace));
      await guest.page.locator("#rb-found-input").fill(code);
      await clickAndWaitPost(guest.page, 'button[data-action="submit-found-code"]');
      await guest.page.locator('[data-action="regroup"]').waitFor();
      const muted = await feedbackTrace(guest.page);
      assert.deepEqual(muted.audio, []);
      assert.ok(muted.vibration.includes(24));
      await refreshSeekRoom(host.page);
      await expectGameCue(host.page, "result");
      for (const page of [host.page, guest.page]) {
        await clickAndWaitPost(page, 'button[data-action="regroup"]');
      }
      await guest.page.locator('.sg-game[data-role="hider"]').waitFor();
      const secondStart = guest.page.locator('.board-map-pin-start[data-map-point="mrt-blok-m"]');
      await secondStart.press("Enter");
      await guest.page.locator('[data-action="verify-anchor"]').click();
      await clickAndWaitPost(guest.page, 'button[data-action="lock-anchor"]');
      now += headStartMinutes * 60_000;
      await refreshSeekRoom(host.page);
      await host.page.locator(radarFamily).click();
      const resetRadar = host.page.locator(radar500);
      assert.equal(await resetRadar.isEnabled(), true);
      assert.equal(await resetRadar.getByText("Sudah dipakai", { exact: true }).count(), 0);
      await resetRadar.click();
      await host.page.locator(`${askClue}[data-item="rad-500m"]:enabled`).waitFor();

      now += 24 * 60 * 60_000;
      const confirmed = (await host.context.request.get(`${origin}/api/rulebooks/rooms/${roomCode}`).then(r => r.json())).room;
      assert.equal(confirmed.outcome.reason, "scored");
      const winner = confirmed.seats.find(seat => seat.seatId === confirmed.outcome.winnerSeatId);
      for (const page of [host.page, guest.page]) {
        await page.reload();
        const result = page.getByTestId("seek-outcome");
        await result.getByRole("heading", { name: winner ? `${winner.name} menang` : "Seri", exact: true }).waitFor();
        assert.equal(await result.getByRole("list", { name: "Skor giliran" }).getByRole("listitem").count(), 2);
        const resultsPage = page.locator(".player-results");
        await assertPageTitle(resultsPage, arenaTypography, resultsPage.locator(".player-results-header"));
      }
      if (board === "jakarta-wide") {
        await host.page.screenshot({ path: join(results, "release-wide-seek-finish.png"), fullPage: true });
      }
      configurations.push({
        board,
        format: "hide-and-seek",
        players: 2,
        mode: "simulated",
        status: "pass",
        persistedOnReload: true,
        verifiedRoleSwapAndResults: true,
        verifiedSingleUseQuestions: true,
      });
    } finally {
      await host.context.close();
      await guest.context.close();
    }
  }

  // Isolated compact matches cover a true draw and an early exit.
  for (const terminal of ["draw", "forfeit"]) {
    const host = await openDevice();
    const guest = await openDevice();
    try {
      await signInQaContext(host.context, origin, `release-${terminal}-host@kelana.test`);
      async function post(device, data) {
        const response = await device.context.request.post(`${origin}/api/rulebooks`, { data });
        const body = await response.json();
        assert.equal(response.status(), 200, JSON.stringify(body));
        return body;
      }
      const { listings } = await host.context.request.get(`${origin}/api/rulebooks?format=hide-and-seek`).then(r => r.json());
      const compact = listings.find(listing => listing.packId === "official-jakarta-compact-seek");
      const { roomCode } = await post(host, {
        type: "create-free-room", packId: compact.packId, version: compact.version, hostName: "Kapten QA",
      });
      await post(guest, { type: "join-room", roomCode, name: "Pencari QA" });
      const read = device => device.context.request.get(`${origin}/api/rulebooks/rooms/${roomCode}`).then(r => r.json());
      let sequence = 0;
      const action = (device, fields) => post(device, {
        type: "room-action", roomCode, action: { ...fields, actionId: `terminal-${++sequence}` },
      });
      const { publicBoard } = await read(host);
      const fix = point => ({ latitude: point.latitude, longitude: point.longitude, accuracy: 10, timestamp: now });
      for (const player of [host, guest]) {
        await action(player, { type: "check-in-start", fix: fix(publicBoard.startPoint) });
        await action(player, { type: "ready", ready: true });
      }
      await action(host, { type: "start" });
      if (terminal === "forfeit") {
        await action(guest, { type: "leave" });
      } else {
        const station = publicBoard.stations.find(point => point.id === "mrt-blok-m");
        for (const hider of [host, guest]) {
          await action(hider, { type: "lock-anchor", stationId: station.id, fix: fix(station) });
          now = (await read(hider)).room.releaseAt;
          now = (await read(hider)).room.phaseEndsAt;
          const { room } = await read(hider);
          if (room.phase === "regroup") {
            for (const player of [host, guest]) {
              await action(player, { type: "regroup-check-in", fix: fix(room.regroupPoint) });
            }
          }
        }
      }
      const { room } = await read(host);
      await host.page.goto(`${origin}/?play=rulebook-seek&room=${roomCode}`);
      const result = host.page.getByTestId("seek-outcome");
      if (terminal === "draw") {
        assert.equal(room.outcome.winnerSeatId, null);
        assert.equal(room.outcome.reason, "scored");
        await result.getByRole("heading", { name: "Seri", exact: true }).waitFor();
        assert.equal(await result.getByRole("listitem").count(), 2);
        assert.equal(await result.locator("[data-winner]").count(), 0);
        await host.page.getByRole("button", { name: "Riwayat", exact: true }).press("Enter");
        await host.page.getByRole("button", { name: "Lihat giliran 2", exact: true }).press("Enter");
        await host.page.getByText("Lokasi sembunyi tetap privat.").waitFor();
      } else {
        assert.equal(room.outcome.reason, "forfeit");
        const winner = room.seats.find(seat => seat.seatId === room.outcome.winnerSeatId);
        await result.getByRole("heading", { name: `${winner.name} menang`, exact: true }).waitFor();
        await result.getByText(/Seorang pemain mengakhiri pertandingan lebih awal/).waitFor();
      }
    } finally {
      await host.context.close();
      await guest.context.close();
    }
  }

  await writeFile(
    join(results, "release-report.json"),
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        browser: browser.version(),
        viewport: { width: 390, height: 844 },
        simulated: true,
        creditVerifiedA18: true,
        configurations,
        deniedAdmission,
        pendingExternalGates: [
          { issue: 6, status: "untested-live", reason: "Requires live Cloudflare Workers AI and Geoapify credentials" },
          { issue: 7, status: "untested-field", reason: "Requires uncoached first-time player observation" },
          { issue: 13, status: "pending-decision", reason: "Requires product owner closure and trial timing sign-off" },
          { issue: 14, status: "untested-field", reason: "Requires on-site Jakarta field calibration playtests" },
        ],
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Both Hide & Seek boards passed with reload persistence, and both legacy Claim boards denied solo and group admission.");
} finally {
  await browser?.close();
  await server?.close();
  if (api.listening) await new Promise((resolve) => api.close(resolve));
}
