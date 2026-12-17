import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { OTP_RESEND_COOLDOWN_MS } from "../../api/dist/auth-store.js";
import { createRecordedMidtransAdapter, createSoloServer } from "../../api/dist/index.js";
import { catalogUrl, openEdition } from "./catalog.mjs";
import { createQaCommunity, signInQaContext } from "./studio-navigation.mjs";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const distDir = path.join(root, "dist");
const results = path.join(root, "qa-results");
mkdirSync(results, { recursive: true });

let now = 1_800_000_000_000;
const server = createSoloServer({
  databasePath: ":memory:",
  runtimeMode: "staging",
  now: () => now,
  staticDir: distDir,
  midtrans: createRecordedMidtransAdapter(),
  allowSimulatedLocation: false,
  allowRulebookSandboxCheckout: true,
  allowSandboxAuthOtp: true,
  adminEmails: ["errors-admin@kelana.test"],
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  channel: "chromium",
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

const RAW_CODE_PATTERNS = [
  /\bgps-denied\b/i,
  /\boutside-radius\b/i,
  /\bstation-already-trapped\b/i,
  /\bpayment-pending\b/i,
  /\bserver-error\b/i,
  /\bSQLITE_BUSY\b/i,
  /Failed to fetch/i,
  /User denied Geolocation/i,
];

function assertNoRawErrorLeaks(text, label) {
  for (const pattern of RAW_CODE_PATTERNS) {
    assert.equal(pattern.test(text), false, `${label}: raw diagnostic token leaked (${pattern}) in "${text}"`);
  }
}

async function installAlertObserver(page) {
  await page.evaluate(() => {
    window.__alertLog = [];
    const seen = new WeakSet();
    const record = (el) => {
      if (!(el instanceof HTMLElement)) return;
      if (el.getAttribute("role") === "alert" && !seen.has(el)) {
        seen.add(el);
        window.__alertLog.push(el.textContent?.trim() ?? "");
      }
      el.querySelectorAll?.('[role="alert"]').forEach((child) => {
        if (!seen.has(child)) {
          seen.add(child);
          window.__alertLog.push(child.textContent?.trim() ?? "");
        }
      });
    };
    window.__alertObserver?.disconnect();
    window.__alertObserver = new MutationObserver((records) => {
      for (const rec of records) {
        rec.addedNodes.forEach(record);
      }
    });
    window.__alertObserver.observe(document.body, { childList: true, subtree: true });
  });
}

async function resetAlertLog(page) {
  await page.evaluate(() => { window.__alertLog = []; });
}

async function readAlertLog(page) {
  return page.evaluate(() => [...(window.__alertLog ?? [])]);
}

function rectsOverlap(a, b) {
  return !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
}

async function setGeoResult(page, spec) {
  await page.evaluate((next) => {
    window.__qaGeoSpec = next;
    if (!window.__qaGeoInstalled) {
      window.__qaGeoInstalled = true;
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: {
          getCurrentPosition(resolve, reject) {
            const current = window.__qaGeoSpec;
            if (current.errorCode) {
              reject({ code: current.errorCode, message: current.message ?? "Geolocation error" });
            } else {
              resolve({
                coords: {
                  latitude: current.latitude,
                  longitude: current.longitude,
                  accuracy: current.accuracy ?? 10,
                },
                timestamp: current.timestamp,
              });
            }
          },
        },
      });
    }
  }, spec);
}

const phone = { viewport: { width: 390, height: 844 }, serviceWorkers: "block" };
const rulebooks = `${baseUrl}/api/rulebooks`;
const catalog = `${rulebooks}/catalog`;
const packId = "qa-paid-errors-seek";

async function post(context, data) {
  const response = await context.request.post(rulebooks, { data });
  const body = await response.json();
  assert.equal(response.status(), 200, JSON.stringify(body));
  assert.equal(body.error, undefined, JSON.stringify(body));
  return body;
}

function roomPost(page, control) {
  return Promise.all([
    page.waitForResponse((reply) => reply.url() === rulebooks && reply.request().method() === "POST"),
    control.click(),
  ]).then(([reply]) => reply);
}

try {
  const admin = await browser.newContext();
  try {
    const { user } = await signInQaContext(admin, baseUrl, "errors-admin@kelana.test", "Admin QA");
    assert.equal(user.role, "admin");
    const communitySlug = await createQaCommunity(admin, baseUrl);
    const { record } = await post(admin, {
      type: "clone-official", communitySlug,
      templatePackId: "official-jakarta-compact-seek",
      packId,
      title: "QA Paid Errors · Hide & Seek",
      byline: "Tim QA",
      priceIdr: 25_000,
    });
    const { pack, snapshot } = record;
    const bonus = pack.deck.cards.find((card) => card.effect.primitive === "time_bonus");
    const expand = pack.deck.cards.find((card) => card.effect.primitive === "expand_hand");
    // Radar draws two cards. With one bonus copy, every draw can exercise a playable card.
    pack.deck.cards = [{ ...bonus, copies: 1 }, { ...expand, copies: 24 }];
    await post(admin, { type: "save-draft", pack, snapshot });
    await post(admin, { type: "submit-draft", packId, version: 1 });
    await post(admin, { type: "publish-version", packId, version: 1 });
  } finally {
    await admin.close();
  }

  // A lost free-room response records the original request before retry returns the same lobby.
  const freeContext = await browser.newContext(phone);
  try {
    await signInQaContext(freeContext, baseUrl, "errors-free-host@kelana.test");
    const page = await freeContext.newPage();
    await page.goto(catalogUrl(baseUrl));
    await openEdition(page, "hide-and-seek");
    const play = page.getByRole("button", { name: "Buat ruang gratis", exact: true });
    await installAlertObserver(page);

    let createdRoomCode;
    const requestIds = [];
    await page.route(catalog, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      requestIds.push(route.request().postDataJSON().requestId);
      if (requestIds.length === 1) {
        const realReply = await route.fetch();
        const body = await realReply.json();
        assert.equal(realReply.status(), 200, JSON.stringify(body));
        createdRoomCode = body.roomCode;
        assert.match(createdRoomCode, /^RB-/);
        return route.abort("failed");
      }
      return route.continue();
    });

    await play.click();
    const toast = page.getByTestId("player-toast");
    await toast.waitFor();
    const message = await toast.innerText();
    assert.match(message, /Koneksi terganggu/);
    assertNoRawErrorLeaks(message, "Catalog connection failure toast");
    assert.equal(await page.getByRole("alert").count(), 1);
    assert.equal((await readAlertLog(page)).length, 1);
    assert.equal(new URL(page.url()).searchParams.get("edition"), "official-jakarta-compact-seek");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await play.click();
    await page.getByRole("button", { name: "Undang", exact: true }).waitFor();
    assert.equal(requestIds.length, 2);
    assert.equal(requestIds[1], requestIds[0], "Retry reuses the pending request");
    assert.equal(new URL(page.url()).searchParams.get("room"), createdRoomCode);
  } finally {
    await freeContext.close();
  }

  const host = await browser.newContext(phone);
  const guest = await browser.newContext(phone);
  const page = await host.newPage();
  try {
    await page.goto(`${baseUrl}/?edition=${packId}&version=1`);
    const buy = page.getByRole("button", { name: "Beli paket · Uji pembayaran", exact: true });
    await buy.click();
    const auth = page.getByTestId("auth-modal");
    await auth.waitFor();
    assert.match(await auth.innerText(), /paket tersimpan permanen di akunmu/i);
    await page.fill("#auth-email-input", "errors-buyer@kelana.test");
    await page.route("**/api/auth/request-otp", route => route.fulfill({
      status: 503, json: { ok: false, error: "email-delivery-failed" },
    }), { times: 1 });
    await page.getByTestId("auth-send-otp").click();
    const emailError = page.getByTestId("player-toast").filter({ hasText: "Email kode masuk belum bisa dikirim" });
    await emailError.waitFor();
    assertNoRawErrorLeaks(await emailError.innerText(), "OTP delivery fallback toast");
    assert.equal(await page.locator("#auth-email-input").inputValue(), "errors-buyer@kelana.test");
    assert.equal(await page.getByTestId("auth-sandbox-code").count(), 0);
    await page.getByTestId("auth-send-otp").click();
    const otp = (await page.getByTestId("auth-sandbox-code").innerText()).trim();
    assert.match(otp, /^\d{6}$/);
    const otpInput = page.locator("#auth-otp-input");
    assert.equal(await otpInput.getAttribute("inputmode"), "numeric");
    assert.equal(await otpInput.getAttribute("autocomplete"), "one-time-code");
    await otpInput.fill(otp === "000000" ? "999999" : "000000");
    await page.getByTestId("auth-verify-otp").click();
    const otpToast = page.getByTestId("player-toast").filter({ hasText: "Kode 6 digit tidak cocok" });
    await otpToast.waitFor();
    assert.doesNotMatch(await otpToast.innerText(), /otp-invalid|401/i);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await otpInput.fill(otp);
    await page.fill("#auth-name-input", "Pembeli QA");
    const [checkout] = await Promise.all([
      page.waitForResponse((reply) => reply.url() === catalog && reply.request().method() === "POST" &&
        reply.request().postDataJSON().type === "buy"),
      page.getByTestId("auth-verify-otp").click(),
    ]);
    assert.equal(checkout.status(), 200, await checkout.text());
    const attempt = checkout.request().postDataJSON();
    assert.equal(attempt.edition, packId);
    await auth.waitFor({ state: "hidden" });

    // Pending payment survives reload and gets a single inline announcement.
    const paymentStatus = page.getByRole("button", { name: "Cek status pembayaran" });
    await paymentStatus.waitFor();
    await page.reload();
    await paymentStatus.waitFor();
    await installAlertObserver(page);
    await paymentStatus.click();
    const payAlert = page.getByTestId("payment-inline-alert");
    await payAlert.waitFor();
    const payMessage = await payAlert.innerText();
    assert.match(payMessage, /Pembayaran masih menunggu konfirmasi/);
    assertNoRawErrorLeaks(payMessage, "Pending payment inline alert");
    assert.equal(await page.getByTestId("player-toast").count(), 0);
    assert.equal(await page.getByRole("alert").count(), 1);
    assert.equal((await readAlertLog(page)).length, 1);
    assert.equal(new URL(page.url()).searchParams.has("room"), false);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(results, "errors-pending-payment.png"), fullPage: true });

    await page.getByRole("button", { name: "Simulasikan pembayaran berhasil" }).click();
    await page.getByRole("button", { name: "Undang", exact: true }).waitFor();
    const roomCode = new URL(page.url()).searchParams.get("room");
    const roomUrl = `${rulebooks}/rooms/${roomCode}`;
    const readRoom = async () => {
      const reply = await host.request.get(roomUrl);
      assert.equal(reply.status(), 200);
      return reply.json();
    };
    const { pass, room, publicBoard } = await readRoom();
    assert.equal(pass.packId, packId);
    assert.equal(pass.version, 1);
    assert.equal(pass.mode, "group");
    const retry = await host.request.post(catalog, { data: { ...attempt, type: "check-payment" } });
    assert.equal(retry.status(), 200);
    assert.equal((await retry.json()).pass.roomCode, roomCode);

    now += OTP_RESEND_COOLDOWN_MS;
    const secondDevice = await browser.newContext({ ...phone, viewport: { width: 320, height: 640 } });
    try {
      const sameAccount = await secondDevice.newPage();
      await sameAccount.goto(`${baseUrl}/?edition=${packId}&version=1`);
      await sameAccount.getByTestId("auth-chip-signin").waitFor();
      assert.equal(await sameAccount.getByTestId("owned-badge").count(), 0);
      await sameAccount.getByTestId("auth-chip-signin").click();
      await sameAccount.fill("#auth-email-input", "errors-buyer@kelana.test");
      await sameAccount.getByTestId("auth-send-otp").click();
      const restoredOtp = (await sameAccount.getByTestId("auth-sandbox-code").innerText()).trim();
      await sameAccount.fill("#auth-otp-input", restoredOtp);
      await sameAccount.getByTestId("auth-verify-otp").click();
      await sameAccount.getByTestId("auth-modal").waitFor({ state: "hidden" });
      await sameAccount.getByTestId("owned-badge").waitFor();
      await sameAccount.getByRole("button", { name: `Lanjutkan Ruang (${roomCode})` }).waitFor();
      assert.ok(await sameAccount.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    } finally {
      await secondDevice.close();
    }

    // Inline join validation preserves the guest name, then the same client joins the real lobby.
    const seeker = await guest.newPage();
    await seeker.goto(`${baseUrl}/catalog`);
    await seeker.getByTestId("home-join-room-btn").click();
    const joinModal = seeker.getByTestId("join-room-modal");
    await joinModal.waitFor();
    await joinModal.locator("#cat-join-name").fill("Budi Penjelajah");
    await joinModal.locator("form[data-join-form]").evaluate(form => { form.noValidate = true; });
    await joinModal.getByTestId("join-modal-submit").click();
    const joinAlert = joinModal.getByTestId("join-modal-alert");
    await joinAlert.waitFor();
    assert.match(await joinAlert.innerText(), /Masukkan kode ruang/);
    assert.equal(await joinModal.locator("#cat-join-name").inputValue(), "Budi Penjelajah");
    assert.equal(await seeker.getByTestId("player-toast").count(), 0);
    await joinModal.locator("#cat-join-code").fill(roomCode);
    assert.equal((await roomPost(seeker, joinModal.getByTestId("join-modal-submit"))).status(), 200);
    await seeker.getByRole("button", { name: "Undang", exact: true }).waitFor();

    const fixAt = ({ latitude, longitude }) => ({ latitude, longitude, accuracy: 10, timestamp: now });
    const act = (context, action) => post(context, {
      type: "room-action", roomCode, action: { actionId: `error-qa-${action.type}`, ...action },
    });
    const startFix = fixAt(room.turnStartPoint);
    const checkedIn = page.locator('button[data-action="sim-start-checkin"]');
    await setGeoResult(page, { errorCode: 1, message: "User denied Geolocation" });
    await installAlertObserver(page);
    await checkedIn.click();
    const gpsAlert = page.locator('[data-error-slot="lobby-checkin"][role="alert"]');
    await gpsAlert.waitFor();
    const gpsMessage = await gpsAlert.innerText();
    assert.match(gpsMessage, /Izin lokasi ditolak/);
    assert.match(gpsMessage, /pengaturan browser/);
    assertNoRawErrorLeaks(gpsMessage, "GPS denied inline alert");
    assert.equal(await page.getByTestId("player-toast").count(), 0);
    assert.equal(await page.getByRole("alert").count(), 1);
    assert.equal((await readAlertLog(page)).length, 1);
    assert.equal(new URL(page.url()).searchParams.get("room"), roomCode);

    // A valid browser GPS retry unlocks readiness and both players can start.
    await setGeoResult(page, startFix);
    assert.equal((await roomPost(page, checkedIn)).status(), 200);
    const verified = (await readRoom()).room;
    assert.ok(verified.seats.find((seat) => seat.seatId === verified.seatId).startVerifiedUntil);
    await act(guest, { type: "check-in-start", fix: startFix });
    await act(guest, { type: "ready", ready: true });
    await act(host, { type: "ready", ready: true });
    await act(host, { type: "start" });
    await page.locator("#sg-map[data-map-ready=true]").waitFor();
    const mapCanvas = await page.locator("#sg-map .maplibregl-canvas").elementHandle();
    const anchor = publicBoard.stations[0];
    await page.locator(`button[data-map-point="${anchor.id}"]`).press("Enter");
    const verifyAnchor = page.locator('button[data-action="verify-anchor"]');
    const lock = page.locator('button[data-action="lock-anchor"]');
    await setGeoResult(page, { latitude: -6.10, longitude: 106.90, timestamp: now });
    await resetAlertLog(page);
    await verifyAnchor.click();
    const rangeAlert = page.locator('[data-error-slot="board-checkin"][role="alert"]');
    await rangeAlert.waitFor();
    const rangeMessage = (await rangeAlert.innerText()).replace(/^[▲◆●]\s*/, "").trim();
    assert.equal(rangeMessage, "Kamu masih terlalu jauh dari titik ini. Dekati titiknya, lalu coba lagi.");
    assertNoRawErrorLeaks(rangeMessage, "Out-of-range anchor check-in");
    assert.equal(await page.getByTestId("player-toast").count(), 0);
    assert.equal(await page.getByRole("alert").count(), 1);
    assert.equal((await readAlertLog(page)).length, 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(results, "errors-out-of-range.png") });

    await setGeoResult(page, fixAt(anchor));
    await verifyAnchor.click();
    assert.equal((await roomPost(page, lock)).status(), 200);
    now = (await readRoom()).room.releaseAt;
    await act(guest, { type: "seeker-check-in", fix: fixAt(room.turnStartPoint) });
    await act(guest, { type: "ask", family: "radar", itemId: "rad-500m", fix: fixAt(room.turnStartPoint) });
    const { questions } = (await readRoom()).room;
    await act(host, { type: "answer-question", questionId: questions[0].id });
    const { deck } = await readRoom();
    const expandedCard = deck.activeDraw.cards.find((card) => card.effect.primitive === "expand_hand");
    assert.ok(expandedCard);
    await post(host, {
      type: "deck-action", roomCode,
      action: { kind: "choose-draw", actionId: "error-qa-keep-card", keepInstanceIds: [expandedCard.instanceId] },
    });
    const hand = page.getByRole("button", { name: "Kartu 1", exact: true });
    await hand.waitFor();
    if ((await hand.getAttribute("aria-pressed")) !== "true") await hand.click();
    const playCard = page.locator(`button[data-action="play-card"][data-instance="${expandedCard.instanceId}"]`);
    await playCard.waitFor();

    // Inject transport failures while using the real card and room. The final request reaches the server.
    const cardAttempts = [];
    await page.route(rulebooks, async (route) => {
      if (route.request().method() !== "POST" || route.request().postDataJSON().type !== "play-card") {
        return route.continue();
      }
      cardAttempts.push(route.request().postDataJSON());
      if (cardAttempts.length === 1) return route.fulfill({ status: 400, json: { error: "station-already-trapped" } });
      if (cardAttempts.length === 2) return route.fulfill({ status: 500, json: { error: "SQLITE_BUSY: database locked" } });
      const realReply = await route.fetch();
      assert.equal(realReply.status(), 200, await realReply.text());
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      return route.abort("failed");
    });

    const toast = page.getByTestId("player-toast");
    await resetAlertLog(page);
    await playCard.press("Enter");
    await toast.filter({ hasText: "Stasiun itu sudah dipasangi jebakan" }).waitFor();
    assertNoRawErrorLeaks(await toast.innerText(), "Stale card target toast");
    assert.equal(await page.getByRole("alert").count(), 1);
    assert.equal((await readAlertLog(page)).length, 1);
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="player-toast"]');
      return el instanceof HTMLElement && Number(getComputedStyle(el).opacity) >= 0.99;
    });
    const dismiss = toast.getByRole("button", { name: "Tutup pemberitahuan" });
    const toastBox = await toast.boundingBox();
    const timerBox = await page.locator(".sg-timer").boundingBox();
    const dockBox = await page.locator(".sg-dock").boundingBox();
    const dismissBox = await dismiss.boundingBox();
    assert.ok(toastBox && timerBox && dockBox && dismissBox);
    assert.ok(toastBox.x >= 0 && toastBox.x + toastBox.width <= phone.viewport.width);
    assert.equal(rectsOverlap(toastBox, timerBox), false, "Toast leaves the timer unobstructed");
    assert.equal(rectsOverlap(toastBox, dockBox), false, "Toast leaves the dock unobstructed");
    assert.ok(dismissBox.width >= 44 && dismissBox.height >= 44);
    assert.equal(await toast.evaluate((el) => el.contains(document.activeElement)), false);
    await page.screenshot({ path: path.join(results, "errors-stale-card-toast.png") });
    await dismiss.press("Enter");
    await toast.waitFor({ state: "hidden" });

    await page.emulateMedia({ reducedMotion: "reduce" });
    await resetAlertLog(page);
    await playCard.press("Enter");
    const recovery = page.locator(".room-recovery").getByRole("status");
    await recovery.filter({ hasText: "Aksi terakhir belum tercatat" }).waitFor();
    assert.ok(await playCard.isEnabled());

    await resetAlertLog(page);
    // The fixture dispatches offline before aborting the POST. The status
    // can render while the card action still holds the panel's busy lock.
    const lostReply = page.waitForEvent("requestfailed", request =>
      request.method() === "POST" && request.url() === rulebooks && request.postDataJSON().type === "play-card");
    await playCard.click();
    await recovery.filter({ hasText: "Sambungan terputus" }).waitFor();
    await lostReply;
    await page.locator('button[data-panel="history"]:enabled').waitFor({ timeout: 2000 });
    assert.equal(await playCard.isDisabled(), true);
    const timer = page.locator(".sg-timer");
    const lastTimer = await timer.innerText();
    assert.equal(await timer.getAttribute("aria-label"), "Waktu terakhir diterima");
    assert.equal(await page.getByRole("button", { name: "Riwayat", exact: true }).isEnabled(), true);
    assert.equal(await toast.count(), 0, "The recovery region is the only announcement for a lost acknowledgement");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(results, "seek-recovery-offline-390.png") });

    const beforeFirstCheck = Promise.withResolvers();
    const releaseFirstCheck = Promise.withResolvers();
    let reads = 0;
    await page.route(url => url.pathname === new URL(roomUrl).pathname && url.searchParams.has("action"), async route => {
      if (++reads === 1) {
        beforeFirstCheck.resolve();
        await releaseFirstCheck.promise;
      }
      await route.continue();
    });
    try {
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await beforeFirstCheck.promise;
      await recovery.filter({ hasText: "Memeriksa ruang dan aksi terakhir" }).waitFor();
      assert.equal(await playCard.isDisabled(), true);
      assert.equal(await timer.innerText(), lastTimer);
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    } finally {
      releaseFirstCheck.resolve();
    }
    await recovery.filter({ hasText: "Sambungan terputus" }).waitFor();
    assert.equal(await playCard.isDisabled(), true);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await recovery.filter({ hasText: "Aksi terakhir diterima" }).waitFor();
    await playCard.waitFor({ state: "hidden" });
    await toast.waitFor({ state: "hidden" });
    assert.equal(cardAttempts[1].actionId, cardAttempts[2].actionId);
    assert.equal(cardAttempts.length, 3, "Reconnect does not send a duplicate play");
    const finalRoom = await readRoom();
    assert.equal(finalRoom.deck.currentHandLimit, deck.currentHandLimit + 1);
    assert.deepEqual(finalRoom.deck.hand, []);
    assert.equal(await mapCanvas.evaluate((el) => el.isConnected), true, "MapLibre stays mounted throughout recovery");
  } finally {
    await host.close();
    await guest.close();
  }

  // Resume treats an expired session as a sign-in gate. A public invitation still uses admission.
  const expiredSession = await browser.newContext(phone);
  try {
    const page = await expiredSession.newPage();
    for (const mode of ["rulebook-claim", "rulebook-seek"]) {
      const path = `${baseUrl}/?play=${mode}&room=EXPIRED`;
      await page.goto(`${path}&resume=1`);
      await page.getByRole("button", { name: "Masuk dengan Email" }).waitFor();
      assert.equal(await page.locator(".play-board-shell").count(), 0);
      await page.goto(path);
      await page.getByRole("heading", { name: "Undangan Ruang" }).waitFor();
    }
  } finally {
    await expiredSession.close();
  }

  // The browser fixture exercises the public catalog projection without opening Snap.
  const paymentContext = await browser.newContext(phone);
  try {
    await signInQaContext(paymentContext, baseUrl, "production-ui-fixture@kelana.test", "Pembeli QA");
    const paymentPage = await paymentContext.newPage();
    const productionId = `KRP-${"a".repeat(32)}`;
    const requestIds = [];
    await paymentPage.route(catalog, async route => {
      if (route.request().method() === "GET") {
        const reply = await route.fetch();
        return route.fulfill({ response: reply, json: { ...await reply.json(), allowSandboxCheckout: false,
          productionCheckout: [{ packId, version: 1 }] } });
      }
      const request = route.request().postDataJSON();
      requestIds.push(request.requestId);
      if (request.type === "buy") {
        return route.fulfill({ json: { ok: true, order: {
          orderId: productionId, packId, version: 1, status: "pending", paymentMode: "midtrans-production",
          expiresAt: Date.now() + 60_000, snapRedirectUrl: "https://app.midtrans.com/snap/v2/vtweb/fixture-token",
        } } });
      }
      assert.equal(request.type, "check-payment");
      return route.fulfill({ status: 400, json: { ok: false, error: "payment-reconciliation-required" } });
    });
    await paymentPage.goto(`${baseUrl}/?edition=${packId}&version=1`);
    await paymentPage.getByRole("button", { name: "Beli paket", exact: true }).click();
    const launch = paymentPage.getByRole("link", { name: "Buka pembayaran", exact: true });
    await launch.waitFor();
    assert.match(await launch.getAttribute("href"), /^https:\/\/app\.midtrans\.com\/snap\//);
    await paymentPage.getByText(productionId, { exact: true }).waitFor();
    assert.equal(await paymentPage.getByRole("button", { name: "Simulasikan pembayaran berhasil" }).count(), 0);
    await paymentPage.reload();
    await paymentPage.getByRole("button", { name: "Cek status pembayaran" }).click();
    const alert = paymentPage.getByTestId("payment-inline-alert");
    await alert.waitFor();
    assert.match(await alert.innerText(), /perlu diperiksa oleh operator/);
    assert.equal(await launch.count(), 0);
    assert.equal(requestIds.length, 2);
    assert.equal(requestIds[0], requestIds[1]);
    await paymentPage.reload();
    await paymentPage.getByText("Menunggu pemeriksaan operator", { exact: false }).waitFor();
    assert.equal(await launch.count(), 0);
    assert.ok(await paymentPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally {
    await paymentContext.close();
  }

  console.log("qa:player-errors passed (sandbox checkout, production checkout fixture, room retry, GPS recovery, actionable errors, and reconnect)");
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
