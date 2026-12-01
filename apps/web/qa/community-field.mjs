import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { buildSyntheticLegacyClaimFixture } from "../../api/test/fixtures/legacy-claim-fixture.mjs";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { signInQaContext } from "./studio-navigation.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(root, "qa-results", "community-field");
const server = createSoloServer({
  databasePath: ":memory:",
  staticDir: path.join(root, "dist"),
  allowSandboxAuthOtp: true,
  allowHideSeekQa: true,
  allowSimulatedLocation: true,
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chromium", executablePath: process.env.CHROMIUM_PATH || undefined });
const ready = {
  organizerContact: "Koordinator di meja keberangkatan",
  weatherPlan: "Tunda uji jika hujan deras atau jalur ditutup.",
  stopPlan: "Tinggalkan ruang dan lapor ke koordinator.",
};

async function layout(page, label, width, mask = []) {
  await page.setViewportSize({ width, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} overflows at ${width}px`);
  await assertCleanUiCopy(page, `${label} at ${width}px`);
  await page.screenshot({ path: path.join(output, `${label}-${width}.png`), animations: "disabled", mask, maskColor: "#e3eadc" });
}

try {
  await mkdir(output, { recursive: true });
  const owner = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await signInQaContext(owner, origin, "field-browser-organizer@kelana.test", "Koordinator QA");
  const post = (suffix, data) => owner.request.post(`${origin}/api/rulebooks${suffix}`, { data });
  assert.equal((await post("/communities", {
    type: "create", slug: "uji-kelana", name: "Tim Uji Kelana", isPublic: false,
  })).status(), 200);
  const ownerPage = await owner.newPage();

  for (const [format, slug] of [["claim-the-city", "claim"], ["hide-and-seek", "seek"]]) {
    const clone = slug === "claim"
      ? (() => {
          const fixture = buildSyntheticLegacyClaimFixture({
            packId: `field-browser-${slug}`, title: "Rute Uji", byline: "Tim Uji Kelana", priceIdr: 0,
          });
          return post("", {
            type: "save-draft", communitySlug: "uji-kelana", pack: fixture.pack, snapshot: fixture.snapshot,
          });
        })()
      : post("", {
          type: "clone-official", communitySlug: "uji-kelana", packId: `field-browser-${slug}`,
          templatePackId: `official-jakarta-compact-${slug}`, title: "Rute Uji", byline: "Tim Uji Kelana", priceIdr: 0,
        });
    const cloneRes = await clone;
    assert.equal(cloneRes.status(), 200, await cloneRes.text());
    const { record } = await cloneRes.json();
    const query = new URLSearchParams({
      play: "rulebook-studio", studio: "editor", format, draft: record.packId, version: String(record.version),
    });
    await ownerPage.goto(`${origin}/?${query}`);
    await ownerPage.locator("[data-step='4']").first().click();
    const panel = ownerPage.getByTestId("studio-field-playtests");
    await panel.locator("input[name='label']").fill("Pagi di kota");
    for (const name of ["publicAccess", "openingHours", "startAndRegroup"]) {
      await panel.locator(`input[name='${name}']`).check();
    }
    for (const [name, value] of Object.entries(ready)) {
      await panel.locator(`[name='${name}']`).fill(value);
    }
    const [created] = await Promise.all([
      ownerPage.waitForResponse(response => response.url().endsWith("/api/rulebooks/field-tests") &&
        response.request().method() === "POST" && response.request().postDataJSON()?.type === "create"),
      panel.getByRole("button", { name: "Buat uji lapangan", exact: true }).click(),
    ]);
    const result = await created.json();
    if (slug === "claim") {
      assert.equal(created.status(), 400, JSON.stringify(result));
      assert.equal(result.error, "pack-unavailable");
      assert.equal(result.test, undefined);
      assert.equal(result.invitation, undefined);
      await panel.locator('[data-field-status][data-error="true"]').waitFor();
      assert.equal(await panel.locator("[data-field-test]").count(), 0);
      await layout(ownerPage, "field-claim-unavailable", 390);
      continue;
    }
    assert.equal(created.status(), 200, JSON.stringify(result));
    await panel.getByRole("heading", { name: "Pagi di kota", exact: true }).waitFor();
    await panel.getByRole("button", { name: /^Buat ruang(?: grup)?$/i }).click();
    const fieldLink = panel.getByLabel(/^Tautan undangan ruang/);
    await fieldLink.waitFor();
    const invite = await fieldLink.inputValue();
    assert.ok(new URL(invite).hash.length > 30, "Invitation secret must stay in the URL fragment");
    for (const width of [390, 320, 1024]) await layout(ownerPage, "field-studio", width, [fieldLink]);

    const start = record.snapshot.startPoint;
    const participant = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const witness = await browser.newContext();
    // Supply fixture coordinates through the browser API the player uses on site.
    await participant.addInitScript(({ latitude, longitude }) => {
      const coords = { latitude, longitude, accuracy: 15 };
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: {
          getCurrentPosition(success) { success({ coords, timestamp: Date.now() }); },
          watchPosition(success) { success({ coords, timestamp: Date.now() }); return 1; },
          clearWatch() {},
        },
      });
    }, { latitude: start.latitude, longitude: start.longitude });
    try {
      const page = await participant.newPage();
      await page.goto(invite);
      await page.getByRole("heading", { name: "Rute Uji", exact: true }).waitFor();
      assert.ok(await page.getByText(ready.stopPlan, { exact: true }).isVisible());
      assert.match(await page.locator("#field-invite-terms").textContent(), /30 hari/);
      assert.equal(await page.getByRole("button", { name: "Gabung ruang", exact: true }).isVisible(), false);
      await layout(page, "field-consent", 320);
      const safety = await page.locator(".field-invite-safety dd").first().boundingBox();
      assert.ok(safety?.width >= 140, "Emergency instructions must remain readable at 320px");
      await page.locator("input[name='consent']").check();
      await page.getByLabel("Nama pemain").fill("Peserta QA");
      await page.getByRole("button", { name: "Gabung ruang", exact: true }).click();
      await page.getByTestId("field-playtest-badge").waitFor();
      const witnessJoin = await witness.request.post(`${origin}/api/rulebooks/field-tests`, {
        data: { type: "join", token: decodeURIComponent(new URL(invite).hash.slice(1)), consent: true, name: "Saksi QA" },
      });
      assert.equal(witnessJoin.status(), 200);
      assert.equal(await page.getByTestId("draft-playtest-bar").count(), 0);
      assert.equal(await page.getByTestId("seek-qa-badge").count(), 0);
      const roomMenu = page.locator(".sg-room-menu > summary").first();
      await roomMenu.click();
      await page.getByText("Rencana lapangan", { exact: true }).click();
      assert.ok(await page.getByText(ready.stopPlan, { exact: true }).isVisible());
      await roomMenu.click();
      const checkIn = page.locator("button[data-action='sim-start-checkin']");
      assert.match(await checkIn.textContent(), /^Check-in\b/i);
      assert.ok(!(await checkIn.textContent()).includes("Simulasikan"));
      const requested = page.waitForRequest(request =>
        request.method() === "POST" && request.url().endsWith("/api/rulebooks") &&
        request.postDataJSON()?.action?.type === "check-in-start", { timeout: 15_000 });
      await checkIn.click();
      let locationRequest;
      try {
        locationRequest = await requested;
      } catch (error) {
        const alerts = await page.getByRole("alert").allTextContents();
        throw new Error(`Check-in for ${format} did not send device coordinates. ${alerts.join(" ")}`, { cause: error });
      }
      const fix = locationRequest.postDataJSON().action.fix;
      assert.equal(fix.qaLocationId, undefined);
      assert.equal(fix.accuracy, 15);
      await page.evaluate(() => window.scrollTo(0, 0));
      await layout(page, `field-${slug}-room`, 390);
      const fieldRoomCode = new URL(page.url()).searchParams.get("room");
      assert.ok(fieldRoomCode);
      const seatAction = async (context, type, fields = {}, code = fieldRoomCode) => {
        const response = await context.request.post(`${origin}/api/rulebooks`, {
          data: { type: "room-action", roomCode: code, action: { type, actionId: `feedback-${type}`, ...fields } },
        });
        const result = await response.json();
        assert.equal(result.error, undefined, JSON.stringify(result));
      };
      const cohort = [owner, participant, witness];
      for (const context of cohort) {
        await seatAction(context, "check-in-start", { fix: { ...fix, timestamp: Date.now() } });
        await seatAction(context, "ready", { ready: true });
      }
      await seatAction(owner, "start");
      const analyticsToggle = panel.getByText("Lihat analitik uji", { exact: true });
      const analytics = panel.getByTestId("studio-field-analytics");
      await analyticsToggle.click();
      await analytics.getByText("Ringkasan terbuka setelah penyelenggara menghentikan uji.", { exact: true }).first().waitFor();
      assert.equal(await analytics.getByRole("button", { name: "Unduh ringkasan JSON" }).count(), 0);
      await analyticsToggle.click();
      await page.reload();
      await roomMenu.waitFor();
      await roomMenu.click();
      await page.getByRole("button", { name: "Laporkan kendala", exact: true }).click();
      const report = page.getByRole("dialog", { name: "Laporkan kendala" });
      await report.getByLabel("Jenis kendala").selectOption("inaccessible");
      const target = report.getByLabel("Titik atau tantangan (opsional)");
      await target.selectOption({ index: 1 });
      const note = report.getByLabel("Catatan (opsional)");
      await note.fill("Jalur pejalan kaki ditutup");
      await page.route("**/api/rulebooks/field-tests/feedback", route => route.fulfill({
        status: 503, contentType: "application/json", body: JSON.stringify({ error: "feedback-unavailable" }),
      }), { times: 1 });
      await report.getByRole("button", { name: "Kirim laporan", exact: true }).click();
      await report.getByRole("alert").waitFor();
      assert.equal(await note.inputValue(), "Jalur pejalan kaki ditutup");
      await report.getByRole("button", { name: "Kirim laporan", exact: true }).click();
      await report.getByText("Laporan tersimpan. Terima kasih!").waitFor();
      await layout(page, `field-${slug}-report`, 320);
      await page.keyboard.press("Escape");
      await report.waitFor({ state: "hidden" });
      assert.ok(await roomMenu.evaluate(element => element === document.activeElement), "Closing feedback should restore menu focus");
      const guestCookie = (await participant.cookies()).find(cookie => cookie.name === "kelana_rulebook");
      assert.equal(guestCookie?.path, "/api");
      const auth = await signInQaContext(participant, origin, `field-${slug}-guest@kelana.test`, "Peserta QA");
      assert.equal(auth.migrated, true);
      await page.reload();
      await roomMenu.waitFor();
      assert.equal((await participant.cookies()).some(cookie => cookie.name === "kelana_rulebook"), false);
      // Recreate the legacy cookie scope on the second guest and preserve its feedback access.
      const legacyCookie = (await witness.cookies()).find(cookie => cookie.name === "kelana_rulebook");
      assert.equal(legacyCookie?.path, "/api");
      await witness.clearCookies({ name: legacyCookie.name });
      await witness.addCookies([{ ...legacyCookie, path: "/api/rulebooks" }]);
      const legacyAuth = await signInQaContext(witness, origin, "field-legacy-guest@kelana.test", "Saksi QA");
      assert.equal(legacyAuth.migrated, false);
      const legacyFeedback = await witness.request.get(`${origin}/api/rulebooks/field-tests/feedback?${new URLSearchParams({ roomCode: fieldRoomCode })}`);
      assert.equal(legacyFeedback.status(), 200, await legacyFeedback.text());
      assert.equal((await witness.cookies()).some(cookie => cookie.name === "kelana_rulebook"), false);
      await roomMenu.click();
      await page.getByTestId("menu-leave-btn").click();
      await page.getByTestId("confirm-dialog-submit").click();
      await page.waitForURL("**/catalog");
      const offer = page.getByRole("region", { name: "Masukan uji lapangan" });
      await offer.getByRole("button", { name: "Isi survei singkat" }).click();
      const survey = page.getByRole("dialog", { name: "Survei uji lapangan" });
      await survey.getByLabel("Seberapa seru permainannya?").selectOption("5");
      await survey.getByLabel("Menemukan tempat baru?").selectOption("yes");
      await survey.getByRole("button", { name: "Kirim survei", exact: true }).click();
      await survey.getByText("Survei tersimpan. Terima kasih!").waitFor();
      await layout(page, `field-${slug}-survey`, 390);
      const fieldResults = panel.getByText("Lihat masukan peserta", { exact: true });
      await fieldResults.click();
      await panel.getByText("1 peserta mengirim survei dari 3 yang memulai. Tingkat respons 33%.", { exact: true }).waitFor();
      await panel.getByText("Laporan kendala (1)", { exact: true }).click();
      assert.ok(await panel.getByText("Jalur pejalan kaki ditutup", { exact: true }).isVisible());
      await survey.getByRole("button", { name: "Selesai", exact: true }).click();
      await offer.getByRole("button", { name: "Kelola laporan", exact: true }).click();
      const manage = page.getByRole("dialog", { name: "Kelola laporan" });
      await manage.getByText("Jalur pejalan kaki ditutup", { exact: true }).waitFor();
      await manage.getByRole("button", { name: "Tarik laporan", exact: true }).click();
      await manage.getByText("Masukan ditarik.").waitFor();
      await manage.getByRole("button", { name: "Tutup formulir", exact: true }).click();
      await page.reload();
      await offer.getByRole("button", { name: "Isi survei singkat" }).click();
      assert.equal(await survey.getByLabel("Seberapa seru permainannya?").inputValue(), "5");
      await survey.getByRole("button", { name: "Tarik survei", exact: true }).click();
      await survey.getByText("Masukan ditarik.").waitFor();
      await survey.getByRole("button", { name: "Lewati", exact: true }).click();
      await offer.getByRole("button", { name: "Lewati", exact: true }).click();
      await offer.waitFor({ state: "hidden" });

      const testId = await panel.locator("[data-field-test]").getAttribute("data-field-test");
      const opened = await post("/field-tests", { type: "open-room", testId, mode: "group" });
      assert.equal(opened.status(), 200);
      const canceledRoom = (await opened.json()).invitation;
      const joined = await participant.request.post(`${origin}/api/rulebooks/field-tests`, {
        data: { type: "join", token: canceledRoom.token, consent: true, name: "Peserta QA" },
      });
      assert.equal(joined.status(), 200);
      for (const context of [owner, participant]) {
        await seatAction(context, "check-in-start", { fix: { ...fix, timestamp: Date.now() } }, canceledRoom.roomCode);
        await seatAction(context, "ready", { ready: true }, canceledRoom.roomCode);
      }
      await seatAction(owner, "start", {}, canceledRoom.roomCode);
      await page.goto(`${origin}/?play=rulebook-${slug}&room=${canceledRoom.roomCode}`);
      await roomMenu.waitFor();
      assert.equal((await post("/field-tests", { type: "stop", testId })).status(), 200);
      const canceled = page.getByTestId("canceled-room-card");
      await canceled.getByRole("button", { name: "Isi survei singkat", exact: true }).click();
      await survey.getByLabel("Seberapa seru permainannya?").waitFor();
      for (const [i, context] of cohort.entries()) {
        const endpoint = `${origin}/api/rulebooks/field-tests/feedback`;
        const current = await context.request.get(endpoint + "?" + new URLSearchParams({ roomCode: fieldRoomCode }));
        assert.equal(current.status(), 200);
        const { feedback } = await current.json();
        const answer = await context.request.post(endpoint, {
          data: { type: "survey", roomCode: fieldRoomCode, revision: feedback.survey.revision,
            response: { enjoyment: 3 + i, discovered: i !== 1, note: "Catatan peserta privat" } },
        });
        assert.equal(answer.status(), 200, await answer.text());
      }
      await analyticsToggle.click();
      await analytics.getByText(/100% respons/).waitFor();
      await analytics.getByText("Titik dan tantangan", { exact: true }).click();
      await analytics.getByText(/tanpa rincian lokasi persembunyian/).waitFor();
      const exportButton = analytics.getByRole("button", { name: "Unduh ringkasan JSON" });
      const downloaded = ownerPage.waitForEvent("download");
      await exportButton.click();
      const exported = await readFile(await (await downloaded).path(), "utf8");
      const downloadedAnalytics = JSON.parse(exported);
      assert.equal(downloadedAnalytics.surveys.distinctRespondents, 3);
      assert.equal(downloadedAnalytics.surveys.enjoyment.values.mean, 4);
      assert.doesNotMatch(exported, /Catatan peserta privat|latitude|longitude|participantId|\bSaksi QA\b/);
      const invitationLinks = panel.locator("input[readonly]");
      for (const width of [320, 390, 1024]) {
        await ownerPage.setViewportSize({ width, height: 844 });
        if (width === 1024) {
          assert.ok((await analytics.boundingBox())?.width >= 540, "Field analytics must use the content area on desktop");
        }
        assert.equal(await analytics.evaluate(node => getComputedStyle(node).display), "grid");
        await analytics.locator("header").evaluate(node => node.scrollIntoView({ block: "start" }));
        await layout(ownerPage, `field-${slug}-analytics`, width, [invitationLinks]);
      }
    } finally {
      await participant.close();
      await witness.close();
    }
  }
  console.log("Community field QA passed (Claim admission blocked, Hide & Seek consent, fixture GPS, feedback, analytics and safe export)");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
