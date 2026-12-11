import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { buildSyntheticLegacyClaimFixture } from "../../api/test/fixtures/legacy-claim-fixture.mjs";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { createQaCommunity, signInQaContext, startDraft } from "./studio-navigation.mjs";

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

const pastedPlaces = [
  "Tambahkan lokasi observasi berikut:",
  `1. ${museum} — Amati pintu masuk publik.`,
  `2. ${gallery} — Bandingkan bentuk permanen.`,
  `3. ${unknown} — Cek catatan rute.`,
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
      const communitySlug = await createQaCommunity(context, base, `studio-qa${tag}`);
      let initial;
      if (tag === "claim") {
        const fixture = buildSyntheticLegacyClaimFixture({
          packId: `assistant-${tag}-pack`, title: `Assistant ${tag}`, byline: "Kreator QA", priceIdr: 0, withZonePolygons: true,
        });
        const saved = await context.request.post(`${base}/api/rulebooks`, {
          data: { type: "save-draft", communitySlug, pack: fixture.pack, snapshot: fixture.snapshot },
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
      const trigger = page.locator('[data-action="studio-assistant"]');
      const sidebar = page.getByTestId("kelana-ai-sidebar");

      // Single trigger in header labeled "Kelana AI" & OPEN BY DEFAULT on desktop (1440px)
      assert.equal(await trigger.count(), 1);
      assert.match(await trigger.innerText(), /Kelana AI/);
      assert.ok(await trigger.evaluate((button) => Boolean(button.closest("#st-header-slot"))));
      await sidebar.waitFor({ state: "visible" });
      assert.equal(await trigger.getAttribute("aria-expanded"), "true");
      assert.equal(await page.locator(".studio-workspace").getAttribute("data-ai-open"), "true");
      assert.equal(await sidebar.evaluate(panel => getComputedStyle(panel.parentElement).position), "relative");

      // No file attachment input or "Simpan sebagai panduan" in draft-editing composer
      assert.equal(await sidebar.locator('input[type="file"]').count(), 0);
      assert.equal(await sidebar.getByRole("button", { name: /Simpan sebagai panduan/i }).count(), 0);

      // Hide via Escape retains unsaved manual input & focuses trigger
      await page.fill("#ed-meta-summary", "Ringkasan yang sedang ditulis.");
      await sidebar.getByRole("button", { name: "Sembunyikan Kelana AI" }).focus();
      await page.keyboard.press("Escape");
      await sidebar.waitFor({ state: "hidden" });
      assert.ok(await trigger.evaluate(button => document.activeElement === button));
      assert.equal(await page.inputValue("#ed-meta-summary"), "Ringkasan yang sedang ditulis.");

      // Step 2: reopen docked rail, verify MapLibre canvas stays mounted
      await step(2).press("Enter");
      const mapHost = page.locator("#st-map-host");
      const canvas = await mapHost.locator(".maplibregl-canvas").elementHandle();
      await mapHost.locator(".maplibregl-marker").first().waitFor();
      await trigger.press("Enter");
      await sidebar.waitFor({ state: "visible" });

      const composer = sidebar.locator("#st-ai-composer");
      await composer.fill(pastedPlaces);
      await sidebar.getByTestId("kelana-send-btn").click();

      // SSE stage summary + step-by-step proposal cards + unresolved place card appear
      await sidebar.getByTestId("kelana-stage-summary").waitFor({ timeout: 10_000 });
      await sidebar.getByTestId("kelana-edit-diff-list").waitFor({ timeout: 10_000 });
      await sidebar.locator(".studio-ai-unresolved").filter({ hasText: unknown }).waitFor();

      // Both OSM pins preview on the mounted map (2 preview rings)
      await page.waitForFunction(() => document.querySelector("#st-map-host")?.dataset.studioPreviewCount === "2");

      // Skip gallery location card -> preview count drops to 1
      const galleryCard = sidebar.locator(".kai-op-card").filter({ hasText: new RegExp(`Tambah (landmark|POI) · ${gallery}`) });
      await galleryCard.locator("[data-skip-op]").click();
      await sidebar.locator(".kai-op-skipped").filter({ hasText: gallery }).waitFor();
      await page.waitForFunction(() => document.querySelector("#st-map-host")?.dataset.studioPreviewCount === "1");

      // Check all 6 responsive viewports: zero horizontal overflow, same mounted MapLibre canvas, clean copy
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        if (viewport.width < 1100) {
          await sidebar.waitFor({ state: "hidden" });
          await trigger.click();
          await sidebar.waitFor({ state: "visible" });
          assert.equal(await sidebar.evaluate(panel => getComputedStyle(panel.parentElement).position), "fixed");
        } else {
          await sidebar.waitFor({ state: "visible" });
          assert.equal(await sidebar.evaluate(panel => getComputedStyle(panel.parentElement).position), "relative");
        }
        await assertCleanUiCopy(page, `Studio chat ${tag} ${viewport.width}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow on ${tag} at ${viewport.width}`);
        assert.ok(await canvas.evaluate(el => el === document.querySelector("#st-map-host .maplibregl-canvas")));
        if (viewport.width === 390) {
          await page.screenshot({ path: path.join(out, `assistant-${tag}-390.png`), animations: "disabled" });
        }
        if (viewport.width === 320) {
          await page.screenshot({ path: path.join(out, `assistant-${tag}-320.png`), animations: "disabled" });
        }
        if (viewport.width === 1280) {
          await page.screenshot({ path: path.join(out, `assistant-${tag}-1280.png`), animations: "disabled" });
        }
        if (viewport.width === 1440) {
          await page.screenshot({ path: path.join(out, `assistant-${tag}-1440.png`), animations: "disabled" });
        }
        if (viewport.width < 1100) {
          await sidebar.getByRole("button", { name: "Sembunyikan Kelana AI" }).click();
          await sidebar.waitFor({ state: "hidden" });
        }
      }

      // Return to 1440 desktop — step footer stays unobstructed beside docked rail
      await page.setViewportSize(viewports[0]);
      await sidebar.waitFor({ state: "visible" });
      const footer = page.locator(".studio-map-editor > .studio-stage-actions");
      assert.ok(await footer.isVisible());
      const footerActionsClear = await footer.locator("button").evaluateAll((controls) => controls.every(button => {
        const rect = button.getBoundingClientRect();
        if (!rect.width || !rect.height) return true;
        return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }));
      assert.ok(footerActionsClear, "Docked rail must leave Studio step footer unobstructed");

      // Apply museum per-card via unified KelanaChangeSet API
      const museumCard = sidebar.locator(".kai-op-card").filter({ hasText: new RegExp(`Tambah (landmark|POI) · ${museum}`) });
      const [appliedRes] = await Promise.all([
        page.waitForResponse(r => r.url().includes("/kelana/changesets/") && r.url().endsWith("/apply")),
        museumCard.locator("[data-apply-op]").click(),
      ]);
      const applied = await appliedRes.json();
      assert.ok(appliedRes.ok(), JSON.stringify(applied));
      const seeded = tag === "claim" ? applied.record.pack.geography.landmarks : applied.record.snapshot.pois;
      const found = seeded.find(item => item.name === museum);
      assert.ok(found, "Expected museum added to draft");
      assert.equal(found.osmId, "way/415");
      assert.equal(found.fieldVerified, false);
      assert.ok(!seeded.some(item => item.name === gallery || item.name === unknown));
      assert.ok(applied.record.snapshot.attributions.some(item => item.license === "ODbL 1.0"));
      assert.ok(applied.validation.errors.some(error => error.code.startsWith("unverified-osm")));

      // Verify Step 4 hard field-check gate still blocks submission
      await step(4).press("Enter");
      await page.getByRole("region", { name: "Checklist Verifikasi Lapangan" }).getByText(museum, { exact: true }).waitFor();
      const [submission] = await Promise.all([submitted(page, "submit-draft"), page.getByRole("button", { name: "Ajukan untuk Tinjauan" }).click()]);
      assert.equal(submission.ok(), false);

      // Surgical undo from Riwayat popover inside Kelana AI sidebar
      await sidebar.getByTestId("kelana-history-btn").click();
      await sidebar.getByTestId("kelana-undo-history").waitFor();
      const [undoRes] = await Promise.all([
        page.waitForResponse(r => r.url().endsWith("/kelana/undo")),
        sidebar.locator("[data-undo-apply]").first().click(),
      ]);
      assert.ok(undoRes.ok(), await undoRes.text());
      const restored = (await undoRes.json()).record;
      const remaining = tag === "claim" ? restored.pack.geography.landmarks : restored.snapshot.pois;
      assert.ok(!remaining.some(item => item.name === museum));
      await sidebar.getByTestId("kelana-history-btn").click();

      // Context persistence across full page reload (SQLite) + manual pin check
      await page.reload({ waitUntil: "networkidle" });
      await sidebar.waitFor({ state: "visible" });
      await sidebar.getByTestId("kelana-stage-summary").waitFor({ timeout: 10_000 });
      const unresolved = sidebar.locator(".studio-ai-unresolved").filter({ hasText: unknown });
      await unresolved.getByRole("button", { name: "Tentukan Pin Manual" }).click();
      await page.getByText(`Ketuk posisi ${unknown} di peta.`, { exact: true }).waitFor();
      assert.equal(await page.locator('[data-map-mode="add"]').getAttribute("aria-pressed"), "true");

      // Follow-up in same pack thread supersedes earlier unapplied proposal card
      await composer.fill("Rapikan ringkasan paket agar ringkas.");
      await sidebar.getByTestId("kelana-send-btn").click();
      await sidebar.getByTestId("kelana-superseded-changeset").waitFor({ timeout: 10_000 });

      // Start a second isolated context thread via "+" scope picker
      await sidebar.getByTestId("kelana-new-chat-btn").click();
      await sidebar.getByTestId("kelana-scope-picker").waitFor();
      await sidebar.locator('[data-pick-scope="object"]').click();
      await sidebar.getByTestId("kelana-confirm-scope-btn").click();
      await sidebar.getByTestId("kelana-chat-starter").waitFor();
      assert.equal(await sidebar.locator("[data-chat-turn]").count(), 0);

      if (tag === "seek") {
        // Switching to a brand-new draft has zero leaked threads from the first draft
        await page.getByRole("button", { name: "‹ Studio", exact: true }).click();
        await startDraft(page, format);
        await page.locator("#st-template").selectOption("official-jakarta-compact-seek");
        await page.fill("#st-title", "Draf kedua tanpa riwayat");
        await page.getByRole("button", { name: "Buat draf", exact: true }).click();
        await page.locator("#ed-meta-title").waitFor();
        await sidebar.waitFor({ state: "visible" });
        await sidebar.getByTestId("kelana-chat-starter").waitFor();
        assert.equal(await sidebar.locator("[data-chat-turn]").count(), 0);
      }
    } finally {
      await context.close();
    }
  }
  console.log("Studio chat passed: docked default rail, no draft uploads, SSE stage progress, skip/apply/undo, SQLite thread isolation, supersede, field gates, and six responsive layouts");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
