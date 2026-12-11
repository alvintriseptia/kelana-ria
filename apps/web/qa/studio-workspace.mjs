import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { buildSyntheticLegacyClaimFixture } from "../../api/test/fixtures/legacy-claim-fixture.mjs";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { createQaCommunity, signInQaContext, startDraft } from "./studio-navigation.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const baseline = process.env.STUDIO_BASELINE_DIST;
const results = path.join(root, "qa-results", "studio-workspace", baseline ? "before" : "after");
await mkdir(results, { recursive: true });
let serverNow = Date.now();
const server = createSoloServer({
  databasePath: ":memory:",
  now: () => serverNow,
  staticDir: baseline || path.join(root, "dist"),
  allowSandboxAuthOtp: true,
  osmPoi: { mode: "fixture" },
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  channel: "chromium",
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const viewports = [
  { width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 1024, height: 768 },
  { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 320, height: 640 },
];
const measurements = { browser: browser.version(), source: baseline ? "before" : "after", formats: {} };

async function transfer(page) {
  return page.evaluate(() => performance.getEntriesByType("resource")
    .filter(({ name, transferSize }) => /\/assets\/.*\.(?:js|css)$/.test(name) && transferSize)
    .reduce((bytes, entry) => bytes + entry.transferSize, 0));
}

async function inspectViewport(page, label) {
  await assertCleanUiCopy(page, label);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
    document.documentElement.scrollHeight <= innerHeight), `Overflow on ${label}`);
  const undersized = await page.locator("#st-stepper-slot button:visible, .studio-map-tools button:visible, .studio-stage-actions button:visible, [data-validate-from]:visible").evaluateAll(
    controls => controls.filter(control => {
      const { width, height } = control.getBoundingClientRect();
      return width < 44 || height < 44;
    }).map(control => control.innerText),
  );
  assert.deepEqual(undersized, [], `Workspace actions on ${label} need 44px targets`);
}

try {
  for (const [format, tag] of [["claim-the-city", "claim"], ["hide-and-seek", "seek"]]) {
    const context = await browser.newContext({ viewport: viewports[0], reducedMotion: "reduce" });
    const page = await context.newPage();
    try {
      const email = `workspace-${tag}@kelana.test`;
      await signInQaContext(context, origin, email, "Kreator QA");
      const communitySlug = await createQaCommunity(context, origin, `studio-qa${tag}`);
      if (tag === "claim") {
        const fixture = buildSyntheticLegacyClaimFixture({
          packId: "workspace-qa-claim", title: "Jelajah Landmark Jakarta", byline: "Kreator QA", priceIdr: 0, withZonePolygons: true,
        });
        fixture.snapshot.boundaryPolygon = [
          { latitude: -6.32, longitude: 106.75 },
          { latitude: -6.32, longitude: 106.90 },
          { latitude: -6.16, longitude: 106.90 },
          { latitude: -6.16, longitude: 106.75 },
        ];
        const saved = await context.request.post(`${origin}/api/rulebooks`, {
          data: { type: "save-draft", communitySlug, pack: fixture.pack, snapshot: fixture.snapshot, rehashSnapshot: true },
        });
        assert.equal(saved.status(), 200, await saved.text());
        await page.goto(`${origin}/?play=rulebook-studio&studio=editor&format=claim-the-city&draft=workspace-qa-claim&version=1`, { waitUntil: "networkidle" });
      } else {
        await page.goto(`${origin}/?play=rulebook-studio`, { waitUntil: "networkidle" });
        await startDraft(page, format);
        await page.locator("#st-template").waitFor();
        await page.selectOption("#st-template", `official-jakarta-wide-${tag}`);
        await page.fill("#st-title", "Jejak Transit Jakarta");
        await page.getByRole("button", { name: "Buat draf", exact: true }).click();
      }
      await page.locator("#ed-meta-title").waitFor();
      await page.evaluate(() => document.fonts.ready);
      const entryBytes = await transfer(page);
      const formatMeasurements = { entryBytes, navigationMs: {} };
      measurements.formats[tag] = formatMeasurements;
      const step = number => page.locator(`#st-stepper-slot [data-step="${number}"]`);
      const stageActionBars = new Map();
      let canvas;
      if (tag === "claim" && !baseline) {
        await page.route("**/api/transit/jakarta", route => route.fulfill({
          status: 503, json: { error: "synthetic-unavailable" },
        }), { times: 1 });
      }

      for (let number = 1; number <= 4; number++) {
        const started = performance.now();
        await step(number).press("Enter");
        await step(number).and(page.locator('[aria-current="step"]')).waitFor();
        formatMeasurements.navigationMs[number] = Math.round(performance.now() - started);
        assert.equal(await step(number).getAttribute("aria-current"), "step");
        if (number === 2) {
          canvas = await page.locator("#st-map-host .maplibregl-canvas").elementHandle({ timeout: 10_000 });
          await page.locator("#st-map-host .maplibregl-marker").first().waitFor();
          formatMeasurements.mapBytes = await transfer(page);
        }
        if (number === 3) {
          await page.locator(tag === "claim" ? '[data-c3-tab="deck"]' : '[data-s3-tab="book"]').click();
          const accordion = page.locator(tag === "claim" ? '[data-studio-accordion="claim-deck"]' : '[data-studio-accordion="seek-book"]');
          await accordion.locator("summary").click();
        }
        if (number === 4) {
          await page.locator('[data-validate-from="main"]').click();
          await page.locator("[data-validation-feedback][data-state=passed], [data-validation-feedback][data-state=findings]").waitFor();
        }
        for (const viewport of viewports) {
          await page.setViewportSize(viewport);
          if (!baseline) {
            assert.ok(await page.locator("#st-current-step-heading").isVisible());
            await inspectViewport(page, `${tag} step ${number} at ${viewport.width}`);
            if (viewport.width >= 731) {
              const bar = await page.locator(".studio-stage-actions:visible").boundingBox();
              assert.ok(bar, `Visible .studio-stage-actions required on ${tag} step ${number} at ${viewport.width}`);
              const prevBtn = number > 1 ? await page.locator(".studio-stage-actions:visible > button:not(.primary)").first().boundingBox() : null;
              const nextBtn = number < 4 ? await page.locator(".studio-stage-actions:visible > button.primary").first().boundingBox() : null;
              if (prevBtn) assert.ok(Math.abs(prevBtn.x - bar.x) < 2, `Prev step button should align left on ${tag} step ${number} at ${viewport.width}`);
              if (nextBtn) assert.ok(Math.abs((nextBtn.x + nextBtn.width) - (bar.x + bar.width)) < 2, `Next step button should align right on ${tag} step ${number} at ${viewport.width}`);
              const byWidth = stageActionBars.get(viewport.width) ?? {};
              byWidth[number] = bar;
              stageActionBars.set(viewport.width, byWidth);
            }
            if (number === 2) {
              assert.ok(await canvas.evaluate(el => el === document.querySelector("#st-map-host .maplibregl-canvas")));
              if (viewport.width >= 731) {
                const map = await page.locator(".studio-map-board").boundingBox();
                const source = await page.locator(".studio-map-source").boundingBox();
                const inspector = await page.locator(".studio-map-side").boundingBox();
                assert.ok(map.x >= source.x + source.width && Math.abs(source.y - map.y) < 2);
                assert.ok(inspector.x >= map.x + map.width && Math.abs(inspector.y - map.y) < 2);
              }
            }
          }
          await page.evaluate(() => scrollTo(0, 0));
          await page.screenshot({ path: path.join(results, `${tag}-step${number}-${viewport.width}.png`), animations: "disabled" });
        }
      }

      if (baseline) continue;
      for (const [width, bars] of stageActionBars) {
        const ref = bars[2];
        for (const stepNum of [1, 3, 4]) {
          const cur = bars[stepNum];
          assert.ok(Math.abs(cur.y - ref.y) <= 2, `Step ${stepNum} actions y (${cur.y}) should match Step 2 (${ref.y}) on ${tag} at ${width}`);
          assert.ok(Math.abs(cur.x - ref.x) <= 2, `Step ${stepNum} actions x (${cur.x}) should match Step 2 (${ref.x}) on ${tag} at ${width}`);
          assert.ok(Math.abs(cur.width - ref.width) <= 2, `Step ${stepNum} actions width (${cur.width}) should match Step 2 (${ref.width}) on ${tag} at ${width}`);
        }
      }
      await step(2).press("Enter");
      assert.ok(await canvas.evaluate(el => el === document.querySelector("#st-map-host .maplibregl-canvas")),
        "The same MapLibre canvas must survive other steps and returning after validation");
      formatMeasurements.retainedCanvasAfterValidation = true;
      await page.setViewportSize(viewports[0]);
      const mapBeforeCollapse = await page.locator(".studio-map-board").boundingBox();
      await page.locator('[data-map-action="toggle-left-rail"]').press("Enter");
      assert.equal(await page.locator('[data-map-action="toggle-left-rail"]').getAttribute("aria-expanded"), "false");
      const mapAfterCollapse = await page.locator(".studio-map-board").boundingBox();
      assert.ok(mapAfterCollapse.width > mapBeforeCollapse.width + 80, "Collapsing left rail should expand map canvas");
      assert.ok(await canvas.evaluate(el => el === document.querySelector("#st-map-host .maplibregl-canvas")),
        "Collapsing left rail must preserve the mounted MapLibre canvas");
      await page.locator('[data-map-action="toggle-left-rail"]').press("Enter");
      const leftGutter = page.locator('[data-split-gutter="left"]');
      const leftBeforeResize = await page.locator(".studio-map-source").boundingBox();
      await leftGutter.focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      const leftAfterResize = await page.locator(".studio-map-source").boundingBox();
      assert.ok(leftAfterResize.width > leftBeforeResize.width + 20, "Keyboard splitter resize should widen left rail");
      await page.keyboard.press("Home");
      await page.locator('[popovertarget="st-map-legend"]').first().click();
      await page.locator("#st-map-legend:popover-open").waitFor();
      await page.keyboard.press("Escape");
      await page.locator("#st-map-legend").waitFor({ state: "hidden" });
      await page.setViewportSize(viewports[5]);
      const transit = page.getByRole("button", { name: "Transit Jakarta", exact: true });
      const poi = page.locator('[data-map-drawer="osm-pois"]');
      await transit.press("Enter");
      if (tag === "claim") {
        await page.getByText("Katalog transit belum dapat dimuat.").waitFor();
        await page.locator('[data-map-action="retry-transit"]').press("Enter");
      }
      const transitQuery = page.getByRole("searchbox", { name: "Cari stasiun di area" });
      await transitQuery.fill("tidak-ada-stasiun-uji");
      await page.getByText("Tidak ada stasiun cocok di dalam batas area.").waitFor();
      await poi.press("Enter");
      assert.equal(await page.evaluate(() => document.activeElement.id), "st-osm-heading");
      const [curated] = await Promise.all([
        page.waitForResponse(response => response.url().endsWith("/studio/curate-pois")),
        page.getByRole("button", { name: "Cari POI di Area" }).click(),
      ]);
      assert.equal((await curated.json()).error, "poi-area-too-large");
      const poiAlert = page.getByRole("region", { name: "Kurasi POI" }).getByRole("alert");
      await poiAlert.waitFor();
      const initialPoiError = await poiAlert.textContent();
      await transit.press("Enter");
      assert.equal(await transitQuery.inputValue(), "tidak-ada-stasiun-uji");
      await poi.press("Enter");
      assert.equal(await poiAlert.textContent(), initialPoiError);
      await poi.press("Enter");
      assert.ok(await canvas.evaluate(el => el.isConnected));
      const inspector = page.getByTestId("step2-inspector");
      const pointName = inspector.locator("input[data-field=name]");
      const originalName = await pointName.inputValue();
      await pointName.fill("Catatan lokasi yang belum diterapkan");
      const save = page.getByTestId("studio-save-status");
      await save.filter({ hasText: "Belum disimpan" }).waitFor();
      const toggle = page.locator('[data-map-action="toggle-inspector"]');
      await toggle.press("Enter");
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      assert.ok(!await pointName.isVisible());
      await page.setViewportSize(viewports[0]);
      assert.equal(await pointName.inputValue(), "Catatan lokasi yang belum diterapkan");
      await step(4).press("Enter");
      assert.ok(await page.locator('[data-action="submit-draft"]').isDisabled(), "Staged locations must be applied before review");
      await step(2).press("Enter");
      assert.equal(await pointName.inputValue(), "Catatan lokasi yang belum diterapkan");
      assert.ok(await canvas.evaluate(el => el.isConnected));
      await page.getByRole("button", { name: "Batalkan perubahan detail" }).press("Enter");
      await save.filter({ hasText: "Tersimpan" }).waitFor();
      assert.equal(await pointName.inputValue(), originalName);
      await step(1).press("Enter");
      const summary = "Ringkasan yang tetap ada jika penyimpanan gagal.\n\nParagraf kedua.";
      const priceHelp = page.getByText("Panduan harga paket", { exact: true });
      await priceHelp.press("Enter");
      assert.ok(await page.getByText("Setelah terbit, edisi komunitas dapat gratis (Rp0) atau dijual sekali beli. Kredit 85% masuk saldo komunitas untuk dicairkan pemilik.").isVisible());
      await page.fill("#ed-meta-summary", summary);
      assert.equal(await page.locator('[data-preview-field="summary"]').textContent(), summary);
      await page.route("**/api/rulebooks", route => route.fulfill({ status: 503, json: { error: "simulated" } }), { times: 1 });
      await page.locator('button[data-action="save-draft"]').press("Enter");
      await save.filter({ hasText: "Penyimpanan gagal" }).waitFor();
      assert.equal(await page.inputValue("#ed-meta-summary"), summary);
      await page.locator('button[data-action="save-draft"]').press("Enter");
      await save.filter({ hasNotText: "Penyimpanan gagal" }).waitFor();
      await page.reload();
      assert.equal(await page.inputValue("#ed-meta-summary"), summary);
      if (tag === "claim") {
        await step(2).press("Enter");
        await pointName.fill("Catatan pribadi sebelum keluar");
        await page.getByTestId("auth-chip-account").click();
        await page.getByTestId("auth-logout").click();
        const gate = page.getByTestId("studio-auth-gate");
        await gate.getByRole("button", { name: "Masuk dengan Email" }).click();
        await page.fill("#auth-email-input", email);
        serverNow += 61_000;
        await page.getByTestId("auth-send-otp").click();
        const otp = (await page.getByTestId("auth-sandbox-code").innerText()).trim();
        await page.fill("#auth-otp-input", otp);
        await page.getByTestId("auth-verify-otp").click();
        await gate.waitFor({ state: "hidden" });
        assert.equal(await pointName.inputValue(), originalName, "Unapplied details must clear at sign-out");
      }
    } finally {
      await context.close();
    }
  }
  await writeFile(path.join(results, "measurements.json"), JSON.stringify(measurements, null, 2) + "\n");
  console.log("Studio workspace evidence", JSON.stringify(measurements), results);
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
