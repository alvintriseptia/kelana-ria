import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { buildSyntheticLegacyClaimFixture } from "../../api/test/fixtures/legacy-claim-fixture.mjs";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { signInQaContext, startDraft } from "./studio-navigation.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = path.join(root, "qa-results", "studio-chat");
await mkdir(out, { recursive: true });
const museum = "Small Museum";
const gallery = "River Gallery";
const unknown = "Unlisted Garden";
const place = (name, id, latitude) => ({
  osm_type: "way", osm_id: id, lat: String(latitude), lon: "106.8221", name,
  category: "tourism", type: "museum", address: { country_code: "id" },
});
const server = createSoloServer({
  databasePath: ":memory:", staticDir: path.join(root, "dist"), allowSandboxAuthOtp: true,
  osmPoi: { mode: "fixture", recordedResults: {
    [museum]: [place(museum, 415, -6.2441)], [gallery]: [place(gallery, 416, -6.2421)],
  } },
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  channel: "chromium", executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const viewports = [
  { width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 1024, height: 768 },
  { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 320, height: 640 },
];

const guide = [
  "Panduan observasi kota",
  `1. ${museum} — Look at the public entrance.`,
  `2. ${gallery} — Compare the permanent shapes.`,
  `3. ${unknown} — Check the route notes.`,
].join("\n");

function submitted(page, type) {
  return page.waitForResponse(response => response.request().method() === "POST" &&
    response.url().endsWith("/api/rulebooks") && response.request().postDataJSON().type === type);
}

try {
  for (const [format, tag] of [["claim-the-city", "claim"], ["hide-and-seek", "seek"]]) {
    const context = await browser.newContext({ viewport: viewports[0], reducedMotion: "reduce" });
    const page = await context.newPage();
    try {
      if (tag === "claim") {
        for (const route of ["/", "/catalog"]) {
          await page.goto(base + route, { waitUntil: "networkidle" });
          const unexpected = await page.evaluate(() => performance.getEntriesByType("resource")
            .filter(entry => /\/(?:rulebook-studio|studio-map-editor|board-map|maplibre-gl)[^/]*\.(?:m?js|css)$/.test(entry.name))
            .map(entry => entry.name));
          assert.deepEqual(unexpected, [], `Studio and map chunks should stay outside the initial ${route} view`);
        }
      }
      await signInQaContext(context, base, `assistant-${tag}@kelana.test`);
      let initial;
      if (tag === "claim") {
        const fixture = buildSyntheticLegacyClaimFixture({
          packId: `assistant-${tag}-pack`, title: `Assistant ${tag}`, byline: "Kreator QA", priceIdr: 0, withZonePolygons: true,
        });
        const saved = await context.request.post(`${base}/api/rulebooks`, {
          data: { type: "save-draft", pack: fixture.pack, snapshot: fixture.snapshot },
        });
        assert.equal(saved.status(), 200, await saved.text());
        initial = (await saved.json()).record;
        await page.goto(`${base}/?play=rulebook-studio&studio=editor&format=claim-the-city&draft=${initial.packId}&version=${initial.version}`, { waitUntil: "networkidle" });
      } else {
        await page.goto(`${base}/?play=rulebook-studio`, { waitUntil: "networkidle" });
        await startDraft(page, format);
        await page.locator("#st-template").waitFor();
        await page.selectOption("#st-template", `official-jakarta-compact-${tag}`);
        await page.fill("#st-title", `Assistant ${tag}`);
        const [cloned] = await Promise.all([submitted(page, "clone-official"),
          page.getByRole("button", { name: "Buat draf", exact: true }).click()]);
        initial = (await cloned.json()).record;
      }
      await page.locator("#ed-meta-title").waitFor();
      const step = number => page.locator(`#st-stepper-slot [data-step="${number}"]`);
      const trigger = page.getByRole("button", { name: "Asisten AI", exact: true });
      const drawer = page.getByRole("dialog", { name: "Asisten AI" });
      const open = async () => {
        const docsRead = page.waitForResponse(response => response.url().includes("/studio/knowledge?"));
        await trigger.press("Enter");
        assert.ok((await docsRead).ok());
        await drawer.waitFor();
      };
      assert.equal(await trigger.count(), 1);
      assert.ok(await trigger.evaluate((button) => Boolean(button.closest("#st-header-slot"))), "Asisten AI trigger should sit cleanly in the Studio header");
      await page.fill("#ed-meta-summary", "Ringkasan yang sedang ditulis.");
      await open();
      assert.notEqual(await drawer.evaluate((panel) => getComputedStyle(panel).backgroundColor), "rgba(0, 0, 0, 0)");
      assert.equal(await page.evaluate(() => document.activeElement.id), "st-ai-heading");
      await page.locator("#ed-meta-summary").click();
      assert.ok(await drawer.isVisible());
      await drawer.getByRole("button", { name: "Minimalkan" }).focus();
      await page.keyboard.press("Escape");
      await drawer.waitFor({ state: "hidden" });
      assert.ok(await trigger.evaluate(button => document.activeElement === button));
      assert.equal(await page.inputValue("#ed-meta-summary"), "Ringkasan yang sedang ditulis.");

      await step(2).press("Enter");
      const mapHost = page.locator("#st-map-host");
      const canvas = await mapHost.locator(".maplibregl-canvas").elementHandle();
      await mapHost.locator(".maplibregl-marker").first().waitFor();
      await open();
      const composer = drawer.getByRole("textbox", { name: "Pesan untuk Asisten AI" });
      assert.equal(await composer.getAttribute("placeholder"), "Tulis instruksi atau tempel teks panduan...");
      assert.equal(await composer.getAttribute("maxlength"), "50000");
      await composer.fill("x".repeat(1201));
      assert.ok(await drawer.getByRole("button", { name: "Kirim pesan" }).isDisabled());
      assert.ok(await drawer.getByRole("button", { name: "Simpan sebagai panduan" }).isEnabled());
      await composer.fill(guide);
      await drawer.getByRole("button", { name: "Simpan sebagai panduan" }).press("Enter");
      await drawer.getByRole("status").filter({ hasText: "Panduan disimpan" }).waitFor();

      const upload = drawer.locator('input[type="file"]');
      const ingest = "**/api/rulebooks/studio/knowledge/ingest";
      let ingests = 0;
      page.on("request", (request) => {
        if (request.url().endsWith("/knowledge/ingest")) ingests++;
      });
      await upload.setInputFiles({ name: "Rute.exe", mimeType: "application/octet-stream", buffer: Buffer.from("invalid") });
      await drawer.getByRole("alert").getByText("Pilih file PDF, TXT, atau MD.").waitFor();
      await upload.setInputFiles({ name: "Dihapus.txt", mimeType: "text/plain", buffer: Buffer.from("Unsent guide") });
      await drawer.getByRole("button", { name: "Hapus lampiran", exact: true }).press("Enter");
      assert.equal(ingests, 0);
      await upload.setInputFiles({ name: "Rute.txt", mimeType: "text/plain", buffer: Buffer.from("Public route notes for the museum walking tour.") });
      await drawer.getByText(/Rute.txt.*Belum diunggah/).waitFor();
      await composer.fill("Teks yang belum dikirim.");
      await drawer.getByRole("button", { name: "Minimalkan" }).press("Enter");
      await step(1).press("Enter");
      await step(2).press("Enter");
      await open();
      assert.equal(await composer.inputValue(), "Teks yang belum dikirim.");
      await drawer.getByText(/Rute.txt.*Belum diunggah/).waitFor();
      assert.equal(ingests, 0);
      await page.route(ingest, route => route.fulfill({ status: 422, json: { error: "pdf-no-extractable-text" } }), { times: 1 });
      await composer.press("Enter");
      await drawer.getByRole("alert").getByText(/Salin-tempel teks panduan/).waitFor();
      assert.equal(await composer.inputValue(), "Teks yang belum dikirim.");
      await drawer.getByText(/Rute.txt.*Belum diunggah/).waitFor();
      await composer.fill("Terjemahkan panduan observasi kota dan tambahkan lokasi serta tantangan.");
      const answered = page.waitForResponse(response => response.url().endsWith("/studio/ai-chat"));
      await drawer.getByRole("button", { name: "Coba lagi" }).press("Enter");
      const answer = await answered;
      const result = await answer.json();
      assert.ok(answer.ok(), JSON.stringify(result));
      assert.equal(result.mode, "template-fallback");
      assert.equal(answer.request().postDataJSON().docIds.length, 2);
      assert.equal(ingests, 2);
      assert.ok(result.ragMetrics.docChunks > 0);
      await drawer.getByText("Mode Simulasi").waitFor();
      await drawer.getByText(/Memakai \d+ bagian relevan/).waitFor();
      await drawer.getByText(unknown, { exact: true }).waitFor();
      const discardRow = drawer.getByRole("checkbox", { name: new RegExp(`^(Landmark|POI) · ${gallery}`) });
      await discardRow.uncheck();
      await page.waitForFunction(() => document.querySelector("#st-map-host")?.dataset.studioPreviewCount === "1");
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        await assertCleanUiCopy(page, `Studio chat ${tag} ${viewport.width}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.ok(await canvas.evaluate(el => el === document.querySelector("#st-map-host .maplibregl-canvas")));
        assert.ok(await drawer.locator("button:visible").evaluateAll(buttons =>
          buttons.every(button => button.offsetWidth >= 44 && button.offsetHeight >= 44)));
      }
      await drawer.getByRole("region", { name: "Usulan perubahan" }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(out, `assistant-${tag}-320.png`) });
      await page.setViewportSize({ width: 390, height: 440 });
      await composer.focus();
      const panelBounds = await drawer.boundingBox();
      assert.ok(panelBounds.y >= 0 && panelBounds.y + panelBounds.height <= 440);
      assert.ok(await composer.evaluate(el => document.activeElement === el));
      await page.setViewportSize(viewports[0]);
      await page.evaluate(() => scrollTo(0, 0));
      await drawer.locator(".studio-ai-content").evaluate(panel => { panel.scrollTop = 0; });
      const footer = page.locator(".studio-map-editor > .studio-stage-actions");
      assert.ok(await page.locator("#st-step2-bottom").isVisible());
      assert.ok(await footer.isVisible());
      const footerActionsClear = await footer.locator("button").evaluateAll((controls) => controls.every(button => {
        const rect = button.getBoundingClientRect();
        if (!rect.width || !rect.height) return true;
        return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }));
      assert.ok(footerActionsClear, "Assistant leaves the Studio step footer actionable");
      assert.equal(await drawer.evaluate(panel => getComputedStyle(panel.parentElement).position), "fixed");
      await page.screenshot({ path: path.join(out, `assistant-${tag}-1440.png`) });

      const [save] = await Promise.all([submitted(page, "save-draft"), drawer.getByRole("button", { name: /Terapkan \d+ Perubahan ke Draf/ }).click()]);
      const saved = await save.json();
      assert.ok(save.ok(), JSON.stringify(saved));
      const seeded = tag === "claim"
        ? saved.record.pack.geography.landmarks : saved.record.snapshot.pois;
      const found = seeded.find(item => item.name === museum);
      assert.ok(found, JSON.stringify(result.proposals));
      assert.equal(found.osmId, "way/415");
      assert.equal(found.fieldVerified, false);
      assert.ok(!seeded.some(item => item.name === gallery || item.name === unknown));
      assert.ok(saved.record.snapshot.attributions.some(item => item.license === "ODbL 1.0" && item.source === result.attribution.source));
      assert.ok(saved.validation.errors.some(error => error.code.startsWith("unverified-osm")));
      if (tag === "claim") {
        const [challenge] = saved.record.pack.challenges.landmarkChallenges[found.id];
        assert.equal(challenge.reviewed, false);
        assert.match(challenge.verificationNotes, /^\[PERLU CEK LAPANGAN\]/);
      } else {
        assert.ok(saved.record.pack.investigationBook.families.photo.items.some(item => item.aiProvenance && !item.fieldVerified));
      }
      await drawer.getByRole("status").filter({ hasText: "perubahan tersimpan" }).waitFor();
      await step(4).press("Enter");
      assert.ok(await drawer.isVisible());
      await drawer.getByRole("button", { name: "Minimalkan" }).click();
      await page.getByRole("region", { name: "Checklist Verifikasi Lapangan" }).getByText(museum, { exact: true }).waitFor();
      const [submission] = await Promise.all([submitted(page, "submit-draft"), page.getByRole("button", { name: "Ajukan untuk Tinjauan" }).click()]);
      assert.equal(submission.ok(), false);
      await step(2).press("Enter");
      assert.ok(await canvas.evaluate(el => el === document.querySelector("#st-map-host .maplibregl-canvas")));
      const [undo] = await Promise.all([submitted(page, "save-draft"), page.getByTestId("studio-map-undo").click()]);
      assert.ok(undo.ok());
      const restored = (await undo.json()).record;
      const remaining = tag === "claim" ? restored.pack.geography.landmarks : restored.snapshot.pois;
      assert.ok(!remaining.some(item => item.name === museum));
      assert.deepEqual(restored.snapshot.attributions, initial.snapshot.attributions);

      await open();
      await drawer.getByText(/Panduan tersimpan/).click();
      await drawer.getByRole("button", { name: "Hapus panduan Rute.txt" }).press("Enter");
      await drawer.getByRole("button", { name: "Hapus panduan Rute.txt" }).waitFor({ state: "hidden" });
      const unresolved = drawer.locator(".studio-ai-unresolved").filter({ hasText: unknown });
      await unresolved.getByRole("button", { name: "Tentukan Pin Manual" }).press("Enter");
      await drawer.waitFor({ state: "hidden" });
      await page.getByText(`Ketuk posisi ${unknown} di peta.`, { exact: true }).waitFor();
      assert.equal(await page.locator('[data-map-mode="add"]').getAttribute("aria-pressed"), "true");

      if (tag === "seek") {
        await open();
        await composer.fill("Pesan khusus draf pertama");
        await upload.setInputFiles({ name: "Privat-draf.txt", mimeType: "text/plain", buffer: Buffer.from("Unsent old draft notes") });
        await drawer.getByRole("button", { name: "Minimalkan" }).press("Enter");
        await page.getByRole("button", { name: "‹ Studio", exact: true }).click();
        await startDraft(page, format);
        await page.locator("#st-template").selectOption("official-jakarta-compact-seek");
        await page.fill("#st-title", "Draf kedua tanpa riwayat");
        await page.getByRole("button", { name: "Buat draf", exact: true }).click();
        await page.locator("#ed-meta-title").waitFor();
        await open();
        assert.equal(await composer.inputValue(), "");
        assert.equal(await drawer.locator("[data-chat-turn],.studio-ai-attachment,.studio-ai-shelf").count(), 0);
      }
    } finally {
      await context.close();
    }
  }
  console.log("Studio chat passed: scoped guide storage, provider fixture, selective preview and apply, undo, field gates, and six responsive layouts");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
