import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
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
    const clone = await post("", {
      type: "clone-official", communitySlug: "uji-kelana", packId: `field-browser-${slug}`,
      templatePackId: `official-jakarta-compact-${slug}`, title: "Rute Uji", byline: "Tim Uji Kelana", priceIdr: 0,
    });
    assert.equal(clone.status(), 200, await clone.text());
    const { record } = await clone.json();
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
    await panel.getByRole("button", { name: "Buat uji lapangan", exact: true }).click();
    await panel.getByRole("heading", { name: "Pagi di kota", exact: true }).waitFor();
    await panel.getByRole("button", { name: /^Buat ruang(?: grup)?$/i }).click();
    const fieldLink = panel.getByLabel(/^Tautan undangan ruang/);
    await fieldLink.waitFor();
    const invite = await fieldLink.inputValue();
    assert.ok(new URL(invite).hash.length > 30, "Invitation secret must stay in the URL fragment");
    if (slug === "claim") {
      await layout(ownerPage, "field-studio", 390, [fieldLink]);
      await layout(ownerPage, "field-studio", 320, [fieldLink]);
      await layout(ownerPage, "field-studio", 1024, [fieldLink]);
    }

    const start = record.snapshot.startPoint;
    const participant = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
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
      if (slug === "claim") {
        await layout(page, "field-consent", 320);
        const safety = await page.locator(".field-invite-safety dd").first().boundingBox();
        assert.ok(safety?.width >= 140, "Emergency instructions must remain readable at 320px");
      }
      await page.locator("input[name='consent']").check();
      await page.getByLabel("Nama pemain").fill("Peserta QA");
      await page.getByRole("button", { name: "Gabung ruang", exact: true }).click();
      await page.getByTestId("field-playtest-badge").waitFor();
      assert.equal(await page.getByTestId("draft-playtest-bar").count(), 0);
      assert.equal(await page.getByTestId("seek-qa-badge").count(), 0);
      const roomMenu = page.locator(".sg-room-menu > summary").first();
      await roomMenu.click();
      await page.getByText("Rencana lapangan", { exact: true }).click();
      assert.ok(await page.getByText(ready.stopPlan, { exact: true }).isVisible());
      assert.match(await page.locator("#field-invite-terms").textContent(), /30 hari/);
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
    } finally {
      await participant.close();
    }
  }
  console.log("Community field QA passed with fixture GPS (readiness, private consent, room label and no simulation controls)");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
