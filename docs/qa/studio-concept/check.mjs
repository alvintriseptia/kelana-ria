import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { makeDraft } from "./fixtures.js";
import { geometryFindings } from "./geometry.js";

const origin = process.argv[2] ?? "http://127.0.0.1:8277";
const url = new URL("/docs/qa/studio-concept/", origin);
const results = fileURLToPath(new URL("../../../apps/web/qa-results/studio-concept/", import.meta.url));
await mkdir(results, { recursive: true });

const badShape = makeDraft("claim");
badShape.zones[0].shape = [[10, 100], [800, 100], [500, 200], [80, 300]];
const findings = geometryFindings(badShape);
assert.ok(findings.find(item => item.text.includes("tumpang tindih")));
assert.ok(findings.find(item => item.text.includes("ke dalam batas area")));
const assigned = makeDraft("claim");
assigned.points[0].at = [390, 399];
assert.ok(geometryFindings(assigned).some(item => item.text.includes("di luar zona")));

const browser = await chromium.launch({
  channel: "chromium", executablePath: process.env.CHROMIUM_PATH || undefined,
});
const errors = [];
const openPages = [];
const step = (page, number) => page.locator(`[data-action="step"][data-value="${number}"]`);
const action = (page, name) => page.locator(`button[data-action="${name}"]:visible`);
const click = (page, name, options = {}) => page.getByRole("button", { name, exact: true }).click(options);

async function visit(width, height, query = "") {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
  page.setDefaultTimeout(8_000);
  page.on("pageerror", error => errors.push(error.toString()));
  page.on("request", request => {
    if (!request.url().startsWith(url.origin)) errors.push("External request " + request.url());
  });
  page.on("response", response => {
    if (response.status() >= 400) errors.push(response.status() + " " + response.url());
  });
  openPages.push(page);
  await page.goto(url.href + query);
  await page.locator("h1:visible").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return page;
}

async function screenshot(page, name) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(results, `${name}.png`), animations: "disabled" });
}

async function noOverflow(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow at ${page.viewportSize().width}`);
}

async function waitStep(page, number) {
  await page.waitForFunction(number => document.querySelector(`[data-action="step"][data-value="${number}"]`)
    ?.getAttribute("aria-current") === "step", number);
  await noOverflow(page);
}

async function waitSaved(page) {
  await page.locator('#save-status[data-state="saved"]').waitFor();
}

async function validate(page) {
  await action(page, "validate").first().click();
  await page.locator('#save-status[data-state="validating"]').waitFor();
  await waitSaved(page);
}

async function finishLocation(page, name) {
  await page.locator("#object-notes").fill("Akses dari trotoar umum sudah diperiksa.");
  await page.locator("#point-review").check();
  await click(page, "Terapkan Perubahan");
  assert.equal(await page.locator("#save-status").getAttribute("data-state"), "dirty");
  assert.equal(await page.getByRole("button", { name: name + " pada peta", exact: true }).count(), 1);
}

try {
  for (const [width, height] of [[1440, 900], [1280, 800], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
    const page = await visit(width, height, "?format=claim&step=2");
    await noOverflow(page);
    const actual = await page.evaluate(() => ({
      inline: document.querySelector("#inspector").open,
      smallestTool: Math.min(...[...document.querySelectorAll("#tools button")].filter(el => el.offsetWidth).map(el => el.offsetHeight)),
      submitHeight: document.querySelector("#primary").offsetHeight,
    }));
    assert.equal(actual.inline, width >= 1100);
    assert.ok(actual.smallestTool >= 44 && actual.submitHeight >= 44);
    await screenshot(page, `claim-map-${width}`);
    if (width < 1100) {
      await click(page, "Detail");
      await page.locator("#inspector:modal").waitFor();
      await noOverflow(page);
      await screenshot(page, `claim-inspector-${width}`);
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("#inspector").evaluate(dialog => dialog.open), false);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.action), "open-inspector");
    }
    await page.close();
  }

  const claim = await visit(1440, 900);
  await screenshot(claim, "entry-desktop");
  await click(claim, "Pakai Templat Claim");
  await waitStep(claim, 1);
  await claim.locator("#draft-title").fill("Rute Taman Pesisir dan Jejak Pasar Arunika di Sepanjang Jalur Kuning");
  await screenshot(claim, "claim-info-desktop");
  await claim.locator("#more summary").click();
  await click(claim, "Simulasikan gagal simpan");
  await claim.locator("#primary").click();
  await claim.locator('#save-status[data-state="saving"]').waitFor();
  await screenshot(claim, "saving-desktop");
  await claim.locator('#save-status[data-state="failed"]').waitFor();
  assert.match(await claim.locator("#draft-title").inputValue(), /Rute Taman/);
  await screenshot(claim, "save-retry-desktop");
  await click(claim, "Coba Simpan Lagi");
  await waitStep(claim, 2);
  const map = await claim.locator("#basemap").elementHandle();
  await click(claim, "Zona");
  const zoneRows = await claim.locator("#objects .object-row").count();
  await click(claim, "Tambah Zona");
  await click(claim, "Tambah sudut");
  await click(claim, "Batal");
  assert.equal(await claim.locator("#objects .object-row").count(), zoneRows);
  await click(claim, "Edit Sudut");
  await action(claim, "vertex").first().click();
  await click(claim, "Kiri");
  await click(claim, "Urungkan");
  await action(claim, "vertex").first().click();
  await action(claim, "vertex").first().click();
  for (let i = 0; i < 4; i++) await click(claim, "Kiri");
  await screenshot(claim, "zone-edit-desktop");
  await click(claim, "Selesai Gambar");
  assert.match(await claim.locator("#inspector .notice.error").first().textContent(), /batas area/);
  await screenshot(claim, "zone-finding-desktop");
  await click(claim, "Edit Sudut");
  await action(claim, "vertex").first().click();
  for (let i = 0; i < 4; i++) await click(claim, "Kanan");
  await click(claim, "Selesai Gambar");
  assert.equal(await claim.locator("#inspector .notice.error").count(), 0);
  assert.ok(await map.evaluate(element => element.isConnected && element === document.getElementById("basemap")));

  await claim.locator("#primary").click();
  await waitStep(claim, 3);
  await click(claim, "Tantangan");
  await claim.locator("#rule-text").fill("Cari simbol arah yang terlihat dari pelataran umum.");
  await screenshot(claim, "claim-rules-desktop");
  await claim.locator("#primary").click();
  await waitStep(claim, 4);
  await validate(claim);
  assert.match(await claim.locator("[data-validation-summary]").textContent(), /1 perbaikan wajib/);
  assert.ok(await claim.locator("#primary").isDisabled());
  await screenshot(claim, "claim-validation-desktop");
  await click(claim, "Buka Taman Literasi");
  await waitStep(claim, 2);
  assert.equal(await claim.evaluate(() => document.activeElement.id), "point-review");
  await finishLocation(claim, "Taman Literasi");
  await step(claim, 4).click();
  await waitStep(claim, 4);
  await validate(claim);
  assert.match(await claim.locator("[data-validation-summary]").textContent(), /siap diajukan/);
  await click(claim, "Buka Uji Coba");
  await claim.locator("#sheet:modal").waitFor();
  await click(claim, "Kembali ke Validasi");
  await click(claim, "Ajukan Tinjauan");
  await click(claim, "Ajukan Draf");
  assert.match(await claim.locator("#save-status").textContent(), /Hanya baca/);
  await screenshot(claim, "claim-submitted-desktop");

  const seek = await visit(390, 844);
  await screenshot(seek, "entry-mobile");
  await click(seek, "Pakai Templat Hide & Seek");
  await waitStep(seek, 1);
  await screenshot(seek, "seek-info-mobile");
  await seek.locator("#primary").click();
  await waitStep(seek, 2);
  await screenshot(seek, "seek-map-mobile");
  const seekerMap = await seek.locator("#basemap").elementHandle();
  await click(seek, "Stasiun Taman Literasi pada peta");
  await seek.locator("#object-name").fill("Stasiun Taman Literasi dan Perpustakaan Arunika Barat");
  await seek.setViewportSize({ width: 1440, height: 900 });
  await seek.locator("#inspector[open]:not(:modal)").waitFor();
  assert.equal(await seek.locator("#object-name").inputValue(), "Stasiun Taman Literasi dan Perpustakaan Arunika Barat");
  assert.equal(await seek.evaluate(() => document.activeElement.id), "object-name");
  await seek.setViewportSize({ width: 1024, height: 768 });
  await seek.locator("#inspector:modal").waitFor();
  assert.equal(await seek.locator("#object-name").inputValue(), "Stasiun Taman Literasi dan Perpustakaan Arunika Barat");
  await noOverflow(seek);
  await seek.setViewportSize({ width: 390, height: 844 });
  await screenshot(seek, "seek-inspector-mobile");
  await finishLocation(seek, "Stasiun Taman Literasi dan Perpustakaan Arunika Barat");
  assert.ok(await seekerMap.evaluate(element => element.isConnected && element === document.getElementById("basemap")));
  await seek.locator("#primary").click();
  await waitStep(seek, 3);
  await click(seek, "Buku Petunjuk");
  await seek.locator("#rule-text").fill("Foto bagian papan arah umum tanpa merekam orang.");
  await screenshot(seek, "seek-rules-mobile");
  await seek.locator("#rule-text").fill("");
  await click(seek, "Sesi");
  await seek.locator("#session-radius").fill("0");
  await seek.locator("#primary").click();
  await waitStep(seek, 4);
  await validate(seek);
  await screenshot(seek, "seek-validation-mobile");
  assert.ok(await seek.locator("#primary").isDisabled());
  await click(seek, "Buka Radius");
  await waitStep(seek, 3);
  assert.equal(await seek.evaluate(() => document.activeElement.id), "session-radius");
  await seek.locator("#session-radius").fill("130");
  await seek.locator("#primary").click();
  await waitStep(seek, 4);
  await validate(seek);
  await click(seek, "Buka Instruksi Item");
  await waitStep(seek, 3);
  assert.equal(await seek.evaluate(() => document.activeElement.id), "rule-text");
  assert.equal(await seek.locator("#rule-title").inputValue(), "Foto papan petunjuk");
  await seek.locator("#rule-text").fill("Foto bagian papan arah umum tanpa merekam orang.");
  await seek.locator("#primary").click();
  await waitStep(seek, 4);
  await validate(seek);
  assert.ok(await seek.locator("#primary").isEnabled());
  await click(seek, "Buka Uji Coba");
  await seek.keyboard.press("Escape");
  await click(seek, "Ajukan Tinjauan");
  await click(seek, "Ajukan Draf");
  assert.match(await seek.locator("#save-status").textContent(), /Hanya baca/);
  await screenshot(seek, "seek-submitted-mobile");

  const recover = await visit(1280, 800, "?format=claim&step=2");
  const canvas = await recover.locator("#basemap").elementHandle();
  const count = await recover.locator("#objects .object-row").count();
  await click(recover, "Asisten AI");
  await click(recover, "Lihat Usulan Latihan");
  assert.match(await recover.locator("#sheet").textContent(), /Usulan · Taman Sagara/);
  assert.equal(await recover.locator("#objects .object-row").count(), count);
  await screenshot(recover, "assistant-desktop");
  await recover.keyboard.press("Escape");
  await recover.locator("#more summary").click();
  await click(recover, "Simulasikan peta gagal");
  await recover.locator("#map-fallback").waitFor();
  await recover.locator("#objects .object-row").first().focus();
  await recover.keyboard.press("Enter");
  await recover.locator("#object-name").waitFor();
  await screenshot(recover, "map-fallback-desktop");
  await recover.locator("#more summary").click();
  await click(recover, "Pulihkan peta");
  assert.ok(await canvas.evaluate(element => element.isConnected && element === document.getElementById("basemap")));
  await click(recover, "Pasar Pesisir pada peta");
  assert.ok(await recover.locator("#point-review").isChecked());
  await recover.locator("#object-x").fill("700");
  await click(recover, "Terapkan Perubahan");
  assert.match(await recover.locator("#feedback").textContent(), /Posisi berubah/);
  assert.equal(await recover.locator("#point-review").isChecked(), false);
  await step(recover, 4).click();
  await waitStep(recover, 4);
  await validate(recover);
  await recover.getByRole("button", { name: "Buka Pasar Pesisir", exact: true }).waitFor();

  const version = await visit(390, 844, "?format=claim&step=2");
  const openNewVersion = async () => {
    await version.locator("#more summary").click();
    await click(version, "Buat Versi Baru");
  };
  const notes = version.locator("#object-notes");
  const appliedNote = "Catatan akses dari trotoar umum.";
  await click(version, "Detail");
  await notes.fill(appliedNote);
  await version.keyboard.press("Escape");
  await openNewVersion();
  const editPrompt = version.getByRole("dialog", { name: "Perubahan belum diterapkan" });
  await editPrompt.waitFor();
  await screenshot(version, "pending-note-new-version");
  await version.keyboard.press("Escape");
  await editPrompt.waitFor({ state: "hidden" });
  await waitStep(version, 2);
  assert.match(await version.locator(".mobile-draft:visible").textContent(), /v1$/);
  await openNewVersion();
  await click(version, "Buka Detail");
  assert.equal(await notes.inputValue(), appliedNote);
  await click(version, "Terapkan Perubahan");
  await openNewVersion();
  await waitStep(version, 1);
  assert.match(await version.locator(".mobile-draft:visible").textContent(), /v2$/);
  await step(version, 2).click();
  await click(version, "Detail");
  assert.equal(await notes.inputValue(), appliedNote);
  await notes.fill("Catatan yang akan dibuang.");
  await version.keyboard.press("Escape");
  await openNewVersion();
  await click(version, "Buang Perubahan Detail");
  await waitStep(version, 1);
  assert.match(await version.locator(".mobile-draft:visible").textContent(), /v3$/);
  await step(version, 2).click();
  await click(version, "Detail");
  assert.equal(await notes.inputValue(), appliedNote);

  const readonly = await visit(320, 640, "?format=claim&step=1&state=readonly");
  assert.ok(await readonly.locator("#draft-title").isDisabled());
  await noOverflow(readonly);
  await screenshot(readonly, "readonly-compact");
  await step(readonly, 2).click();
  await waitStep(readonly, 2);
  const originalPointCount = await readonly.locator("#objects .object-row").count();
  assert.ok(await action(readonly, "add-point").isDisabled());
  await click(readonly, "Alat Peta");
  assert.ok(await readonly.getByRole("button", { name: "Kurasi tempat OSM" }).isDisabled());
  assert.match(await readonly.locator("#sheet").innerText(), /Buat versi baru untuk menambahkan titik/);
  await screenshot(readonly, "readonly-map-sources");
  await click(readonly, "Simulasikan Peta Gagal");
  await readonly.locator("#map-fallback").waitFor();
  assert.equal(await readonly.locator("#objects .object-row").count(), originalPointCount);
  await step(readonly, 1).click();
  await waitStep(readonly, 1);
  await click(readonly, "Buat Versi Baru");
  assert.ok(await readonly.locator("#draft-title").isEnabled());
  assert.match(await readonly.locator(".mobile-draft:visible").textContent(), /v3/);
  await step(readonly, 2).click();
  await waitStep(readonly, 2);
  await click(readonly, "Alat Peta");
  await click(readonly, "Kurasi tempat OSM");
  await click(readonly, "Pilih Tempat Contoh");
  await click(readonly, "Pakai Posisi Contoh");
  assert.equal(await readonly.locator("#objects .object-row").count(), originalPointCount + 1);
  await readonly.keyboard.press("Escape");
  await step(readonly, 1).click();
  await waitStep(readonly, 1);
  await readonly.locator("#draft-title").fill("Draf latihan tersimpan");
  await readonly.locator("#more summary").click();
  await click(readonly, "Semua Draf");
  await readonly.locator('[data-action="continue"]').getByText("Draf latihan tersimpan", { exact: true }).waitFor();
  await action(readonly, "readonly").click();
  await readonly.locator("#more summary").click();
  await click(readonly, "Semua Draf");
  await readonly.locator('[data-action="continue"]').getByText("Draf latihan tersimpan", { exact: true }).waitFor();
  await readonly.goto(url.href + "?format=seek&step=2");
  await readonly.locator("#more summary").click();
  await click(readonly, "Semua Draf");
  await action(readonly, "continue").click();
  assert.equal(await readonly.locator("#draft-title").inputValue(), "Draf latihan tersimpan");
  assert.deepEqual(errors, []);
  console.log("Studio concept QA passed: six layouts, two creator journeys, map state, focus, geometry, and recovery.");
} finally {
  await Promise.all(openPages.map(page => page.close()));
  await browser.close();
}
