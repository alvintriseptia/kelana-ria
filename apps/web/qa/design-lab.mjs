import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer, preview } from "vite";
import { contrastRatio } from "./contrast.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const results = join(root, "qa-results", "design-lab");
const dist = join(root, "dist");
await mkdir(results, { recursive: true });
const server = await createServer({ root, server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const browser = await chromium.launch({
  channel: "chromium",
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--enable-unsafe-swiftshader"],
});
const report = { browser: browser.version(), mode: "synthetic Chromium", phones: [], contrast: {} };

async function measureContrast(page, focusedPrimary = false) {
  const ratios = {};
  for (const [name, selector] of Object.entries({
    primary: ".exp-primary:not(:disabled)",
    activeDock: ".exp-dock [aria-current]",
    rank: ".exp-rank",
    emblem: ".exp-score .exp-emblem",
    context: ".exp-score",
    disabledSubmit: ".exp-mission .exp-primary:disabled",
  })) {
    if (await page.locator(selector).isVisible()) {
      ratios[name] = Number((await contrastRatio(page.locator(selector))).toFixed(2));
      assert.ok(ratios[name] >= 4.5, `${name} contrast: ${ratios[name]}`);
    }
  }
  if (!focusedPrimary) return ratios;
  const focus = await page.locator(".exp-primary:not(:disabled)").evaluate((el) => {
    const style = getComputedStyle(el);
    const luminance = (color) => {
      const [r, g, b] = color.match(/[\d.]+/g).map((channel) => {
        const normalized = Number(channel) / 255;
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return r * 0.2126 + g * 0.7152 + b * 0.0722;
    };
    if (style.outlineStyle !== "solid" || Number.parseFloat(style.outlineWidth) < 2) {
      throw new Error("Focus outline is unavailable");
    }
    const [a, b] = [luminance(style.outlineColor), luminance(style.backgroundColor)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  assert.ok(focus >= 3, "Focus outline contrast");
  ratios.focus = Number(focus.toFixed(2));
  return ratios;
}

try {
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  for (const [width, height] of [[320, 640], [390, 844], [430, 932]]) {
    const reduced = width === 430;
    const context = await browser.newContext({
      viewport: { width, height }, isMobile: true, hasTouch: true,
      reducedMotion: reduced ? "reduce" : "no-preference",
    });
    await context.tracing.start({ screenshots: true, snapshots: true });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      if (reduced) await page.addInitScript(() => {
        Object.defineProperty(window, "AudioContext", { value: undefined });
        Object.defineProperty(navigator, "vibrate", { value: undefined });
      });
      if (width === 390) await page.addInitScript(() => {
        window.sensoryPreview = { sound: 0, vibration: 0 };
        const start = OscillatorNode.prototype.start;
        OscillatorNode.prototype.start = function (...args) {
          window.sensoryPreview.sound++;
          return start.apply(this, args);
        };
        Object.defineProperty(navigator, "vibrate", { value: () => { window.sensoryPreview.vibration++; return true; } });
      });
      if (width === 390) await page.clock.install();
      const faults = [];
      page.on("pageerror", (error) => faults.push(error.message));
      page.on("request", (request) => {
        if (request.url().startsWith("http") &&
            (!request.url().startsWith(origin + "/") || request.url().startsWith(origin + "/api/"))) {
          faults.push(request.url());
        }
      });
      const button = (name) => page.getByRole("button", { name, exact: true });
      const play = page.locator(".exp-play");
      const stamp = page.locator('[data-fx-kind="stamp"]');
      async function capture(name) {
        await play.scrollIntoViewIfNeeded();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth));
        assert.ok(await play.evaluate((el) => el.scrollWidth <= el.clientWidth));
        const undersized = await play.locator("button,input").evaluateAll((controls) => controls.flatMap((control) => {
          const box = control.getBoundingClientRect();
          return box.width && box.height && !control.closest("[inert]") && (box.width < 43.99 || box.height < 43.99)
            ? [{ button: control.getAttribute("aria-label") || control.textContent, width: box.width, height: box.height,
              minHeight: getComputedStyle(control).minHeight }]
            : [];
        }));
        assert.deepEqual(undersized, [], "44 px controls");
        await play.screenshot({ path: join(results, name + "-" + width + ".jpg"), type: "jpeg", quality: 84 });
      }

      await page.goto(origin + "/design-lab/");
      const sound = page.getByLabel(/Bunyi konfirmasi/);
      const vibration = page.getByLabel(/Getaran konfirmasi/);
      assert.equal(await sound.isChecked(), false);
      assert.equal(await vibration.isChecked(), false);
      if (reduced) {
        assert.ok(await sound.isDisabled());
        assert.ok(await vibration.isDisabled());
      }
      await page.locator(".exp-board[data-map-ready=true]").waitFor();
      await page.evaluate(() => { window.labCanvas = document.querySelector(".exp-board canvas"); });
      await page.evaluate(() => document.fonts.ready);
      await capture("board");
      assert.match(await play.ariaSnapshot(), /Tim kamu[\s\S]*?Lintas/);
      const open = button("Buka misi");
      if (width === 390) {
        await open.focus();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Shift+Tab");
        assert.equal(await open.evaluate((el) => el.matches(":focus-visible")), true);
        report.contrast = await measureContrast(page, true);
      }

      const chooseState = (value) => page.getByLabel("Status misi").selectOption(value);
      const scorePanel = page.locator(".exp-standings");
      for (const count of [2, 3, 5, 6, 10]) {
        await page.getByLabel("Jumlah tim").selectOption(String(count));
        await button("Skor").click();
        assert.equal(await scorePanel.locator("li").count(), count);
      }
      await page.getByLabel("Nama tim panjang").check();
      await page.evaluate(() => { document.querySelector(".exp-standings").scrollTop = 100; });
      assert.ok(await scorePanel.evaluate((el) => el.scrollTop > 0));
      await button("Kartu").click();
      await page.getByText("Belum ada kartu di tangan.").waitFor();
      await button("Skor").click();
      assert.ok(await scorePanel.evaluate((el) => el.scrollTop > 0));
      await capture("standings");
      await button("Peta").click();
      assert.equal(await page.locator(".exp-score strong").innerText(), "Komunitas Penjelajah Jakarta Selatan");
      const hud = page.locator(".exp-score");
      await hud.press("Enter");
      assert.ok(await scorePanel.getByRole("heading").evaluate((el) => el === document.activeElement));
      await button("Peta").press("Enter");
      assert.ok(await hud.evaluate((el) => el === document.activeElement));

      for (const [value, missing] of [
        ["no-rank", ".exp-rank,.exp-leader"], ["no-clock", ".exp-clock"],
        ["no-score", ".exp-metric"], ["none", ".exp-clock,.exp-metric,.exp-rank,.exp-leader"],
      ]) {
        await page.getByLabel("Data HUD").selectOption(value);
        assert.equal(await page.locator(missing).count(), 0);
      }
      await page.getByLabel("Data HUD").selectOption("all");

      const target = page.locator('[data-map-point="taman"]');
      const rival = page.locator('[data-map-point="galeri"]');
      await rival.press("Enter");
      await page.getByRole("heading", { name: "Galeri Melawai" }).waitFor();
      assert.equal(await open.count(), 0);
      await button("Daftar lokasi").press("Enter");
      assert.ok(await page.locator(".exp-directory [aria-pressed=true]").evaluate((el) => el === document.activeElement));
      await button("Tutup daftar").press("Enter");
      assert.ok(await button("Daftar lokasi").evaluate((el) => el === document.activeElement));
      const pinDistance = async () => {
        const first = await target.boundingBox();
        const second = await rival.boundingBox();
        return Math.hypot(first.x - second.x, first.y - second.y);
      };
      const cameraDistance = await pinDistance();
      await page.getByLabel("Status peta").selectOption("loading");
      await page.getByText("Menyiapkan peta…").waitFor();
      assert.equal(await open.count(), 0);
      await page.getByLabel("Status peta").selectOption("error");
      await page.getByRole("button", { name: /Galeri Melawai Terkunci/ }).click();
      assert.equal(await open.count(), 0);
      await page.getByRole("button", { name: /Taman Literasi Belum diklaim/ }).tap();
      await capture("fallback");
      await page.getByLabel("Status peta").selectOption("ready");
      await open.press("Enter");
      const input = page.getByLabel("Jawaban observasi");
      assert.ok(await input.evaluate((el) => el === document.activeElement));
      if (width === 390) Object.assign(report.contrast, await measureContrast(page));
      await input.fill("Taman");
      await button("Kartu").click();
      await page.getByRole("button", { name: "Lanjutkan misi" }).press("Enter");
      assert.equal(await input.inputValue(), "Taman");
      assert.ok(await input.evaluate((el) => el === document.activeElement));
      await capture("mission");

      // Chromium does not open an OS keyboard in this emulated profile.
      // Exercise the same resize, safe-area and focus constraints in the viewport.
      const insets = await page.addStyleTag({ content: ".exp-play{--exp-safe-top:32px;--exp-safe-bottom:24px;--exp-safe-left:20px;--exp-safe-right:20px}" });
      await input.focus();
      await page.setViewportSize({ width, height: 420 });
      assert.equal(await page.locator(".exp-header").evaluate((el) => getComputedStyle(el).paddingTop), "32px");
      assert.equal(await page.locator(".exp-dock").evaluate((el) => getComputedStyle(el).paddingBottom), "24px");
      await input.scrollIntoViewIfNeeded();
      assert.ok(await input.evaluate((el) => el === document.activeElement));
      await capture("resized");
      await insets.evaluate((style) => style.remove());
      await page.setViewportSize({ width, height });

      await button("Kirim jawaban").click();
      await page.getByText("Jawaban sedang diperiksa.").waitFor();
      assert.equal(await input.inputValue(), "Taman");
      assert.ok(await input.evaluate((el) => el.readOnly));
      await capture("pending");
      await page.getByRole("heading", { name: "Belum berhasil" }).waitFor();
      await capture("rejected");
      await button("Kembali ke peta").click();
      assert.equal(await open.count(), 0);

      await chooseState("pending");
      await button("Simulasikan sambung ulang").click();
      assert.equal(await input.inputValue(), "LITERASI");
      await input.press("Enter");
      await page.locator(".exp-mission form").dispatchEvent("submit");
      const successHeading = page.getByRole("heading", { name: "Misi selesai" });
      if (reduced) {
        await button("Skor").click();
        await button("Misi selesai · Lihat hasil").press("Enter");
        assert.ok(await successHeading.evaluate((el) => el === document.activeElement));
      }
      await successHeading.waitFor();
      assert.match(await play.ariaSnapshot(), /Penemuan Taman Literasi tercatat/);
      if (reduced) assert.equal(await stamp.count(), 0);
      else {
        await stamp.waitFor();
        assert.equal(await stamp.count(), 1);
      }
      await capture("confirmed");
      await button("Lihat hadiah").press("Enter");
      await play.getByRole("heading", { name: "Kartu", exact: true }).and(page.locator(":focus")).waitFor();
      const reward = page.getByRole("region", { name: "Hadiah Taman Literasi" });
      await reward.getByRole("button", { name: "Shield", exact: true }).waitFor();
      const firstDeal = await reward.locator('[data-game-motion^="draw:"]').count();
      assert.equal(firstDeal, reduced ? 0 : 3);
      await button("Peta").click();
      await button("Simulasikan sambung ulang").click();
      await button("Kirim ulang peristiwa klaim").click();
      assert.equal(await stamp.count(), 0);
      await button("Putar ulang efek klaim").click();
      if (reduced) assert.equal(await stamp.count(), 0);
      else {
        await stamp.waitFor();
        await page.emulateMedia({ reducedMotion: "reduce" });
        await stamp.waitFor({ state: "detached" });
        await page.emulateMedia({ reducedMotion: "no-preference" });
      }
      await button("Kembali ke peta").click();
      assert.equal(await page.locator(".exp-metric b").innerText(), "3");
      assert.equal(await target.getAttribute("data-protected"), "true");
      assert.ok(await page.evaluate(() => window.labCanvas === document.querySelector(".exp-board canvas")));
      assert.ok(Math.abs(await pinDistance() - cameraDistance) < 2, "Marker spacing and camera zoom preserved");
      await capture("settled");
      await button("Kartu").click();
      await reward.getByRole("button", { name: "Shield", exact: true }).waitFor();
      assert.equal(await reward.locator("[data-game-motion]").count(), 0);
      const keep = reward.getByRole("button", { name: "Simpan pilihan" });
      assert.ok(await keep.isDisabled());
      await reward.getByRole("button", { name: "Shield", exact: true }).press("Enter");
      if (width === 390) await capture("reward-choice");
      await keep.click();
      await reward.getByText(/Menunggu konfirmasi/).waitFor();
      const shield = button("Periksa Shield");
      await shield.waitFor();
      await shield.press("Enter");
      const inspection = page.getByRole("region", { name: "Periksa Shield" });
      const cast = inspection.getByRole("button", { name: "Gunakan 1 Shield" });
      assert.ok(await inspection.getByRole("heading").evaluate(node => node === document.activeElement));
      assert.ok(await cast.isDisabled());
      await inspection.getByRole("heading").press("Escape");
      await shield.and(page.locator(":focus")).waitFor();
      await shield.press("Enter");
      await inspection.getByRole("button", { name: "Taman Literasi", exact: true }).click();
      if (width === 390) await capture("card-inspection");
      await cast.click();
      await page.getByText(/Shield digunakan · Perlindungan bertambah 2 menit/).waitFor();
      const cardStamp = page.locator('[data-fx-key^="fixture-shield-"]');
      if (reduced) assert.equal(await cardStamp.count(), 0);
      else await cardStamp.waitFor();
      await button("Simulasikan sambung ulang").click();
      await button("Kirim ulang peristiwa Shield").click();
      assert.equal(await cardStamp.count(), 0);
      await button("Skor").click();
      await scorePanel.getByText("Peringkat 1 bersama", { exact: false }).waitFor();
      await capture("reward-to-standings");
      if (width === 390) {
        assert.deepEqual(await page.evaluate(() => window.sensoryPreview), { sound: 0, vibration: 0 });
        await page.clock.fastForward(5 * 60_000);
        await button("Peta").click();
        assert.equal(await target.getAttribute("data-protected"), "true");
        await page.clock.fastForward(2 * 60_000);
        await page.locator('[data-map-point="taman"]:not([data-protected])').waitFor();
        assert.equal(await page.locator(".exp-metric b").innerText(), "3");
        const mode = page.getByLabel("Contoh hadiah");
        await vibration.check();
        await mode.selectOption("full");
        await button("Kartu").click();
        const offeredShield = reward.getByRole("button", { name: "Shield", exact: true });
        await offeredShield.click();
        assert.equal(await reward.locator("[data-game-motion]").count(), 0);
        assert.ok(await keep.isDisabled());
        await reward.getByRole("group", { name: "Kartu untuk diganti" }).getByRole("button", { name: "Fog" }).click();
        await keep.click();
        await reward.waitFor({ state: "hidden" });
        await page.getByRole("list", { name: "Inventaris tim" }).getByRole("listitem").nth(4).waitFor();
        assert.equal(await page.getByRole("list", { name: "Inventaris tim" }).getByRole("listitem").count(), 5);
        assert.deepEqual(await page.evaluate(() => window.sensoryPreview), { sound: 0, vibration: 1 });
        await vibration.uncheck();
        await sound.check();
        await mode.selectOption("reject");
        await offeredShield.click();
        await keep.click();
        await reward.getByText(/Menunggu konfirmasi/).waitFor();
        await button("Simulasikan sambung ulang").press("Enter");
        assert.equal(await offeredShield.getAttribute("aria-pressed"), "true");
        await keep.click();
        await page.getByRole("alert").getByText(/Pilihan belum dikonfirmasi/).waitFor();
        assert.equal(await offeredShield.getAttribute("aria-pressed"), "true");
        await keep.and(page.locator(":focus")).waitFor();
        await keep.click();
        await shield.waitFor();
        assert.deepEqual(await page.evaluate(() => window.sensoryPreview), { sound: 1, vibration: 1 });
        await sound.uncheck();
        await mode.selectOption("expired");
        await page.getByText("Waktu hadiah habis. Penemuan tetap tercatat.").waitFor();
        assert.equal(await keep.count(), 0);
        await page.getByLabel("Tema visual").selectOption("arunika");
        await play.getByRole("heading", { name: "Kota Arunika" }).waitFor();
        await capture("second-theme");
      }
      await button("Peta").click();
      assert.ok(await page.evaluate(() => window.labCanvas === document.querySelector(".exp-board canvas")));
      const statePicker = page.getByLabel("Status misi");
      await statePicker.focus();
      await chooseState("confirmed");
      assert.equal(await stamp.count(), 0);
      assert.ok(await statePicker.evaluate((el) => el === document.activeElement));
      await button("Ulangi simulasi").click();
      assert.equal(await page.locator(".exp-metric b").innerText(), "2");
      assert.ok(await open.isVisible());
      await page.getByLabel("Jumlah tim").selectOption("10");
      await page.getByLabel("Nama tim panjang").check();
      await button("Pratinjau lobi tim").click();
      const ownTile = play.locator('[aria-pressed="true"]');
      assert.match(await ownTile.innerText(), /Komunitas Penjelajah Jakarta Selatan/);
      assert.match(await ownTile.innerText(), /Tim kamu/);
      assert.equal(await ownTile.locator(".entry-stack").innerText(), "A\nB\nC\n+5");
      await play.getByText("Anggota · Kamu").waitFor();
      await play.getByText("Kapten", { exact: true }).waitFor();
      await capture("entry-lobby");
      await play.getByRole("button", { name: /Jelajah 3 anggota/ }).press("Enter");
      const rosterTitle = play.getByRole("region", { name: "Anggota Jelajah" }).getByRole("heading");
      assert.ok(await rosterTitle.evaluate((el) => el === document.activeElement));
      await page.getByLabel("Cakupan daftar tim").selectOption("own");
      assert.match(await ownTile.innerText(), /Tim kamu/);
      await page.getByLabel("Cakupan daftar tim").selectOption("empty");
      await play.getByText("Belum ada tim di ruang ini.").waitFor();
      await page.getByLabel("Cakupan daftar tim").selectOption("full");
      await button("Simulasikan koneksi ruang").click();
      await play.getByText("Menyambungkan ulang ke ruang…").waitFor();

      const readiness = page.getByLabel("Kesiapan sesi");
      await readiness.selectOption("instant");
      await button("Pratinjau persiapan").click();
      await page.getByRole("navigation", { name: "Navigasi permainan" }).waitFor();
      const remaining = await play.locator(".exp-clock b").innerText();
      await readiness.selectOption("slow");
      await button("Pratinjau persiapan").click();
      await play.getByRole("heading", { name: "Menyiapkan permainan" }).waitFor();
      await capture("entry-preparing");
      await button("Lewati animasi").press("Enter");
      assert.ok(await play.getByRole("heading", { name: "Menyiapkan permainan" }).evaluate((el) => el === document.activeElement));
      await play.getByText("Menunggu persiapan yang diperlukan…").waitFor();
      await button("Simulasikan koneksi ruang").click();
      await play.getByText("Menyambungkan ulang ke ruang…").waitFor();
      assert.ok(await button("Papan siap dalam simulasi").isDisabled());
      await button("Simulasikan koneksi ruang").click();
      assert.equal(await button("Lewati animasi").count(), 0);
      await button("Papan siap dalam simulasi").click();
      assert.equal(await play.locator(".exp-clock b").innerText(), remaining);

      await readiness.selectOption("failed");
      await button("Pratinjau persiapan").click();
      await play.getByText("Papan permainan gagal dimuat.").waitFor();
      await capture("entry-retry");
      assert.ok(await button("Papan siap dalam simulasi").isDisabled());
      await button("Coba lagi").press("Enter");
      await play.getByText("Menunggu persiapan yang diperlukan…").waitFor();
      assert.equal(await play.locator(".entry-tasks li").first().locator("strong").innerText(), "Siap");
      await button("Papan siap dalam simulasi").click();
      assert.equal(await play.locator(".exp-clock b").innerText(), remaining);
      const resultScenario = page.getByLabel("Keadaan hasil");
      const history = page.getByLabel("Cakupan riwayat");
      const openResults = button("Pratinjau hasil akhir");
      await resultScenario.selectOption("shared");
      await openResults.click();
      await play.getByRole("heading", { name: "Menang bersama" }).waitFor();
      const final = play.getByRole("region", { name: "Peringkat akhir" });
      assert.equal(await final.locator("li").count(), 10);
      assert.deepEqual(await final.locator(".result-rank").allTextContents().then((ranks) => ranks.slice(0, 2)), ["#1", "#1"]);
      assert.ok(await contrastRatio(play.locator(".result-hero-copy")) >= 4.5);
      await capture("results-shared");
      const picker = play.getByRole("group", { name: "Pilih perjalanan" });
      const journey = play.getByRole("region", { name: "Perjalanan tim" });
      await picker.getByRole("button", { name: "Jelajah", exact: true }).press("Enter");
      assert.ok(await journey.getByRole("heading", { name: "Jelajah" }).evaluate((el) => el === document.activeElement));
      await journey.getByText("Galeri Melawai").first().waitFor();
      await button("Simulasikan sambung ulang hasil").click();
      await journey.getByText("Galeri Melawai").first().waitFor();
      assert.equal(await button("Lewati animasi hasil").count(), 0);
      await history.selectOption("own");
      assert.equal(await picker.getByRole("button", { name: "Jelajah", exact: true }).count(), 0);
      assert.equal(await journey.getByText("Galeri Melawai").count(), 0);
      await journey.getByText("Taman Literasi").first().waitFor();
      await capture("results-journey");
      await history.selectOption("empty");
      await journey.getByText("Belum ada catatan perjalanan tim.").waitFor();
      await history.selectOption("unavailable");
      await journey.getByText("Riwayat perjalanan tidak tersedia.").waitFor();
      await page.getByLabel("Data HUD").selectOption("none");
      assert.equal(await final.locator(".result-score strong").count(), 0);
      assert.equal(await final.locator(".result-rank").first().textContent(), "");
      assert.equal(await final.locator("li").count(), 10);
      await page.getByLabel("Data HUD").selectOption("all");
      await page.getByLabel("Jumlah tim").selectOption("3");
      await history.selectOption("all");
      for (const [scenario, title] of [["win", "Tim kamu menang"], ["loss", "Pertandingan selesai"]]) {
        await resultScenario.selectOption(scenario);
        await openResults.click();
        await play.getByRole("heading", { name: title, exact: true }).waitFor();
        assert.equal(await final.locator("li").count(), 3);
        assert.ok(await contrastRatio(play.locator(".result-hero-copy")) >= 4.5);
        await button("Lewati animasi hasil").press("Enter");
        assert.ok(await play.getByRole("heading", { name: title }).evaluate((el) => el === document.activeElement));
        await capture("results-" + scenario);
      }
      await resultScenario.selectOption("unavailable");
      await openResults.click();
      await play.getByRole("heading", { name: "Hasil belum tersedia" }).waitFor();
      assert.equal(await final.count(), 0);
      await capture("results-unavailable");
      await button("Coba lagi").press("Enter");
      await play.getByRole("heading", { name: "Menyiapkan hasil" }).waitFor();
      await capture("results-pending");
      assert.equal(await final.count(), 0);
      await button("Konfirmasi hasil simulasi").click();
      await play.getByRole("heading", { name: "Menang bersama" }).waitFor();
      await button("Tutup pratinjau hasil").click();
      await page.getByRole("navigation", { name: "Navigasi permainan" }).waitFor();
      assert.deepEqual(faults, []);
      report.phones.push({ width, height, reduced, firstDeal, replayedAfterReconnect: 0 });
      console.log(width + "×" + height + " passed · " + (reduced ? "reduced" : "normal") + " motion");
    } finally {
      await context.tracing.stop({ path: join(results, "flow-" + width + ".zip") });
      await context.close();
    }
  }

  const desktop = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await desktop.goto(origin + "/design-lab/");
  const box = await desktop.locator(".exp-play").boundingBox();
  assert.equal(box.width, 440);
  assert.ok(Math.abs(box.x + box.width / 2 - 640) < 1);
  await desktop.close();

  const labNames = /design-lab|literasi-pavilion|ClaimExperience|ExperienceBoard|EntryExperience|ResultExperience|ExperienceCards|experience-cards/;
  for (const filename of await readdir(dist, { recursive: true })) assert.doesNotMatch(filename, labNames);
  for (const path of [".vite/manifest.json", "sw.js"]) {
    assert.doesNotMatch(await readFile(join(dist, path), "utf8"), labNames);
  }
  const production = await preview({ root, preview: { host: "127.0.0.1", port: 0 } });
  try {
    const productionOrigin = "http://127.0.0.1:" + production.httpServer.address().port;
    for (const path of ["/", "/catalog", "/design-lab/", "/src/design-lab/main.tsx"]) {
      assert.doesNotMatch(await (await fetch(productionOrigin + path)).text(), /Design Lab|src\/design-lab|Indeks pratinjau/);
    }
  } finally {
    await new Promise((resolve) => production.httpServer.close(resolve));
  }
  console.log("Contrast", report.contrast);
} finally {
  await writeFile(join(results, "report.json"), JSON.stringify(report, null, 2) + "\n");
  await browser.close();
  await server.close();
}
