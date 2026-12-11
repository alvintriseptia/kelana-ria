import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { buildSyntheticLegacyClaimFixture } from "../../api/test/fixtures/legacy-claim-fixture.mjs";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { createQaCommunity, addQaZoneVertex, signInQaContext, startDraft } from "./studio-navigation.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = path.join(root, "qa-results", "studio-zones");
await mkdir(out, { recursive: true });
const server = createSoloServer({ databasePath: ":memory:", staticDir: path.join(root, "dist"), allowSandboxAuthOtp: true });
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  channel: "chromium", executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const viewports = [
  { width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 1024, height: 768 },
  { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 320, height: 640 },
];

try {
  const context = await browser.newContext({ viewport: viewports[0], reducedMotion: "reduce" });
  const page = await context.newPage();
  await signInQaContext(context, origin, "zones-creator@kelana.test");
  const communitySlug = await createQaCommunity(context, origin);
  const fixture = buildSyntheticLegacyClaimFixture({
    packId: "uji-batas-zona", title: "Uji batas zona", byline: "Kreator QA", priceIdr: 0, withZonePolygons: true,
  });
  const seeded = await context.request.post(`${origin}/api/rulebooks`, {
    data: { type: "save-draft", communitySlug, pack: fixture.pack, snapshot: fixture.snapshot },
  });
  assert.equal(seeded.status(), 200, await seeded.text());
  const initial = (await seeded.json()).record;
  const waitPost = type => page.waitForResponse(response => response.url().endsWith("/api/rulebooks") &&
    response.request().method() === "POST" && response.request().postDataJSON().type === type);
  await page.goto(`${origin}/?play=rulebook-studio&studio=editor&format=claim-the-city&draft=${initial.packId}&version=${initial.version}`, { waitUntil: "networkidle" });
  await page.locator("#ed-meta-title").waitFor();
  const step = number => page.locator(`#st-stepper-slot [data-step="${number}"]`);
  await step(2).press("Enter");
  const map = page.locator("#st-map-host");
  const mapCanvas = await map.locator(".maplibregl-canvas").elementHandle();
  await page.waitForFunction(() => document.querySelector("#st-map-host")?.dataset.studioZoneFeatures === "4");
  const zones = page.locator('[data-map-tab="secondary"]');
  const blockM = page.locator('[data-select-kind="zone"][data-select-id="blok-m"]');
  const action = name => page.locator(`[data-zone-edit="${name}"]`);
  const panel = page.getByRole("region", { name: "Batas zona", exact: true });
  await zones.press("Enter");
  await blockM.press("Enter");
  await action("begin").press("Enter");
  await panel.getByText("Batas belum disimpan · 4 sudut").waitFor();
  const geometryStarted = performance.now();
  await action("insert").press("Enter");
  await panel.getByText("Batas belum disimpan · 5 sudut").waitFor();
  await page.waitForFunction(() => document.querySelector("#st-map-host")?.dataset.studioZoneFeatures === "9");
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const editToFrameMs = Math.round(performance.now() - geometryStarted);
  await action("remove").press("Enter");
  await panel.getByText("Batas belum disimpan · 4 sudut").waitFor();
  await action("undo").press("Enter");
  await panel.getByText("Batas belum disimpan · 5 sudut").waitFor();

  const timings = [];
  for (const viewport of viewports) {
    const start = performance.now();
    await page.setViewportSize(viewport);
    await panel.getByText("Batas belum disimpan · 5 sudut").waitFor();
    timings.push({ width: viewport.width, resizeMs: Math.round(performance.now() - start) });
    assert.ok(await mapCanvas.evaluate(el => el === document.querySelector("#st-map-host .maplibregl-canvas")));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(await panel.locator("button:visible").evaluateAll(buttons =>
      buttons.every(button => button.offsetWidth >= 44 && button.offsetHeight >= 44)));
    await assertCleanUiCopy(page, `Zone editor ${viewport.width}`);
    await page.evaluate(() => scrollTo(0, 0));
    if (viewport.width < 731) await panel.getByRole("heading").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, `zone-editor-${viewport.width}.png`), animations: "disabled" });
  }

  await page.setViewportSize(viewports[0]);
  await step(3).press("Enter");
  await step(2).press("Enter");
  await panel.getByText("Batas belum disimpan · 5 sudut").waitFor();
  assert.ok(await mapCanvas.evaluate(el => el === document.querySelector("#st-map-host .maplibregl-canvas")));
  await page.reload({ waitUntil: "networkidle" });
  await step(2).press("Enter");
  await panel.getByText("Batas belum disimpan · 5 sudut").waitFor();
  await action("cancel").press("Enter");
  await panel.getByText("4 sudut tersimpan").waitFor();

  await action("begin").press("Enter");
  await action("append").press("Enter");
  const canvas = map.locator(".maplibregl-canvas");
  await canvas.click({ position: { x: 36, y: 64 } });
  await panel.getByText("Batas belum disimpan · 5 sudut").waitFor();
  await action("undo").press("Enter");
  await panel.getByText("Batas belum disimpan · 4 sudut").waitFor();
  await action("insert").press("Enter");
  const [valid] = await Promise.all([waitPost("save-draft"), action("finish").press("Enter")]);
  const saved = await valid.json();
  assert.ok(saved.validation.ok, JSON.stringify(saved.validation.errors));
  const shapes = saved.record.snapshot.claimZonePolygons;
  const edited = shapes.find(shape => shape.zoneId === "blok-m");
  assert.equal(edited.ring.length, 6);
  assert.deepEqual(edited.ring[0], edited.ring.at(-1));
  assert.notEqual(saved.record.snapshot.hash, initial.snapshot.hash);
  await panel.getByText("5 sudut tersimpan").waitFor();

  await action("begin").press("Enter");
  await page.fill("#ed-zone-vertex-lat", "-6.4");
  await action("coordinates").press("Enter");
  const [invalid] = await Promise.all([waitPost("save-draft"), action("finish").press("Enter")]);
  const errors = (await invalid.json()).validation.errors;
  assert.ok(errors.some(issue => issue.code === "zone-polygon-outside-boundary" && issue.path.endsWith("blok-m")), JSON.stringify(errors));
  await panel.getByText("5 sudut tersimpan").waitFor();
  await step(4).press("Enter");
  const [submission] = await Promise.all([waitPost("submit-draft"), page.locator('[data-action="submit-draft"]').press("Enter")]);
  assert.equal((await submission.json()).error, "validation-failed");
  const issue = page.locator(".studio-validation-issues li").filter({ hasText: "Geser sudut zona ke dalam batas permainan." });
  await issue.getByRole("button", { name: /Lompat & Perbaiki/ }).press("Enter");
  assert.equal(await blockM.getAttribute("aria-pressed"), "true");
  assert.equal(await page.evaluate(() => document.activeElement.id), "st-zone-shape-heading");

  await page.route("**/api/map/config", route => route.fulfill({
    json: { mode: "geoapify-vector", styleUrl: "/qa-missing-zone-map" },
  }));
  await page.route("**/qa-missing-zone-map", route => route.abort());
  await page.reload({ waitUntil: "networkidle" });
  await step(2).press("Enter");
  await page.getByTestId("studio-map-fallback").waitFor();
  await zones.press("Enter");
  await page.locator('[data-select-kind="zone"][data-select-id="blok-m"]').press("Enter");
  await action("begin").press("Enter");
  await panel.getByText("Peta belum dimuat. Gunakan koordinat untuk menyunting batas.").waitFor();
  await addQaZoneVertex(page, -6.247, 106.797);
  await panel.getByText("Batas belum disimpan · 6 sudut").waitFor();
  await page.screenshot({ path: path.join(out, "zone-editor-fallback.png"), fullPage: true });
  await writeFile(path.join(out, "measurements.json"), JSON.stringify({
    browser: browser.version(), polygonBytes: Buffer.byteLength(JSON.stringify(shapes)), editToFrameMs, resize: timings,
    persistentMapAcrossSteps: true, officialFixture: "Jakarta Compact v2",
  }, null, 2) + "\n");
  console.log("Studio zones passed: coordinate and map tools, undo and cancel, reload recovery, validation jump, fallback, and six layouts");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
