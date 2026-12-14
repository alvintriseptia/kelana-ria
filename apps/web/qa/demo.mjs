import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const staticDir = join(root, "dist");
const results = join(root, "qa-results", "demo");
await mkdir(results, { recursive: true });
const worker = await readFile(join(staticDir, "sw.js"), "utf8");
assert.doesNotMatch(worker, /"path": "\/(demo\.html|assets\/demo-)/);

const server = createSoloServer({ staticDir, databasePath: ":memory:" });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  for (const [width, height] of [
    [390, 844],
    [320, 640],
    [1366, 768],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: width < 700,
      reducedMotion: width === 320 ? "reduce" : "no-preference",
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (response) => {
      if (!response.ok() && response.status() >= 400)
        errors.push(response.url());
    });
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (
        url.protocol.startsWith("http") &&
        (url.origin !== origin || url.pathname.startsWith("/api/"))
      )
        errors.push(url.pathname);
    });
    // Always choose the first available clue. Replays must skip the previous one.
    await page.addInitScript(() => {
      Math.random = () => 0;
    });
    await page.clock.install();
    const button = (name) =>
      page.getByRole("button", { name, exact: typeof name === "string" });
    const click = async (name) =>
      width < 700 ? button(name).tap() : button(name).click();
    async function check(step) {
      await page.evaluate(() => document.fonts.ready);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        step + " at " + width,
      );
      if (step === "park" || step === "bloc") {
        const box = await button(/Kirim jawaban/).boundingBox();
        assert.ok(
          box && box.y >= 0 && box.y + box.height <= height,
          "Submit visible on " +
            step +
            " at " +
            width +
            "px: " +
            JSON.stringify(box),
        );
      }
      if (width !== 320 || step === "park" || step === "intro") {
        await page.screenshot({
          path: join(results, width + "-" + step + ".png"),
          fullPage: true,
          animations: "disabled",
        });
      }
    }
    await page.goto(origin + "/demo");
    await click(/Menu demo/);
    await button(/Taman Literasi/).waitFor();
    await click("Cara main");
    await click("Mengerti");
    const sound = button("Suara");
    const enabled = await sound.getAttribute("aria-pressed");
    await click("Suara");
    assert.notEqual(await sound.getAttribute("aria-pressed"), enabled);
    await page.goto(origin + "/demo?from=meetup");
    await click(/Menu demo/);
    await button(/Taman Literasi/).waitFor();
    await page.reload();
    await click(/Menu demo/);
    await button(/Taman Literasi/).waitFor();
    await check("intro");
    assert.doesNotMatch(
      await page.innerText("main"),
      /Untuk komunitas|Studio Kreator/i,
    );
    await click(/Taman Literasi/);
    const timer = page.getByRole("timer");
    await timer.waitFor();
    await check("park");
    assert.ok(await button(/Kirim jawaban/).isDisabled());
    assert.ok(
      await page
        .locator(".letters button")
        .evaluateAll((items) =>
          items.every((el) => el.offsetWidth >= 44 && el.offsetHeight >= 44),
        ),
    );
    await click("Jeda");
    const paused = await timer.textContent();
    await page.clock.fastForward(65_000);
    assert.equal(await timer.textContent(), paused);
    await click("Lanjut main");
    await click("Minta petunjuk pemandu");
    await click("B");
    await click("Titik A");
    await click(/Kirim jawaban A/);
    await page.getByRole("heading", { name: /Menang tipis/i }).waitFor();
    assert.deepEqual(await page.locator(".score b").allTextContents(), [
      "5",
      "5",
    ]);
    await check("win");
    await click(/Tantang teman/);
    await click("F");
    const message = "Pilih <b>teman</b> di depan & kanan";
    await page.getByLabel("Petunjuk untuk temanmu").fill(message);
    await check("edit");
    await click(/Sembunyikan jawaban/);

    await button(/Mulai · 60/).waitFor();
    assert.equal(await page.locator(".pin, input").count(), 0);
    assert.ok(!(await page.locator("body").innerText()).includes(message));
    await click(/Mulai · 60/);
    assert.equal(
      await page.locator(".clue").textContent(),
      "“" + message + "”",
    );
    assert.equal(await page.locator(".clue b").count(), 0);
    assert.equal(await page.locator('.pin[aria-pressed="true"]').count(), 0);
    await page.keyboard.press("f");
    await click(/Kirim jawaban F/);
    await page.getByRole("heading", { name: /Ketebak/i }).waitFor();
    await click(/Pindah ke M Bloc/);
    await check("bloc");
    await click("A");
    await click(/Kirim jawaban A/);
    await page.getByRole("heading", { name: /M Bloc direbut/i }).waitFor();
    assert.deepEqual(await page.locator(".score b").allTextContents(), [
      "5",
      "4",
    ]);
    await click(/Coba misi lain/);
    await click("A");
    await click(/Kirim jawaban A/);
    await page.getByRole("heading", { name: /Kuning menang/i }).waitFor();
    await click(/Coba misi lain/);
    await timer.waitFor();
    await page.clock.fastForward(61_000);
    await page.getByRole("heading", { name: /Waktu habis/i }).waitFor();
    await click("Awal");
    await click("Main tanpa batas waktu");
    await click(/M Bloc Space/);
    assert.equal(await timer.count(), 0);
    await page.clock.fastForward(65_000);
    await button("Titik A").waitFor();
    await page.goto(origin + "/demo/");
    await click(/Menu demo/);
    await click(/Lost in Little Tokyo/);
    await check("street");
    await click(/Pilih tantangan/);
    await click(/Nekat/);
    await click(/Buka kedai/);
    const secret = await page.locator(".lt-sign").getAttribute("src");
    await page.clock.fastForward(15010);
    const pad = page.locator("canvas");
    const b = await pad.boundingBox();
    assert.ok(b);
    if (width < 700) await pad.tap();
    await page.mouse.move(b.x + 24, b.y + 25);
    await page.mouse.down();
    await page.mouse.move(b.x + 108, b.y + 124, { steps: 5 });
    await page.mouse.up();
    await page.clock.fastForward(15100);
    assert.equal(await page.locator("main img, canvas").count(), 0);
    await click(/Aku penebak/);
    await check("guess");
    await page
      .locator(".lt-strip button")
      .nth(width === 320 ? 1 : 0)
      .click();
    await click(/Kunci kedai/);
    assert.equal(
      await page.locator(".lt-pair img").last().getAttribute("src"),
      secret,
    );
    assert.match(
      await page.innerText(".lt"),
      width === 320 ? /0 kartu/ : /3 kartu/,
    );
    await check("reveal");
    const file = page.waitForEvent("download");
    await click(/Simpan kartu/);
    assert.ok((await readFile(await (await file).path())).length > 5000);
    await click(/Tukar peran/);
    await click(/Santai/);
    await click(/Buka kedai/);
    assert.notEqual(await page.locator(".lt-sign").getAttribute("src"), secret);
    await click(/Mulai menggambar/);
    await page.clock.fastForward(60100);
    await page.getByRole("heading", { name: /Kertas masih kosong/i }).waitFor();
    await click("Keluar ×");
    await button(/Taman Literasi/).waitFor();
    await click(/Buku ini punya soundtrack/i);
    await check("soundtrack");
    await click(/Masuk ke rak/);
    await click(/Malam di Solo/);
    await click(/Oper ke B/);
    assert.ok(await button(/Malam di Solo/).isDisabled());
    await click(/Hujan Pertama/);
    await click(/Ke sentra musik/);
    await click(/Intip tiga/);
    await check("peek");
    await page.clock.fastForward(15100);
    await click(/Malam di Solo/);
    await click(/Kunci buku/);
    await click(/Buka peti 1/);
    await click(/Buka peti 3/);
    assert.ok(await button(/Buka peti 2/).isDisabled());
    await check("hunt");
    await click(width === 320 ? /Kehujanan/ : /Malam Panjang/);
    await click(/Kunci “/);
    assert.match(
      await page.innerText("h1"),
      width === 320 ? /Hampir/i : /Ketemu/i,
    );
    await check("matched");
    await click(/Acak peti/);
    await click(/Langit Timur/);
    await click(/Oper ke B/);
    await click(/Laut Tenang/);
    await click(/Ke sentra musik/);
    await click(/Intip tiga/);
    await click(/Tutup peti/);
    await click(/Laut Tenang/);
    await click(/Kunci buku/);
    await page.clock.fastForward(45100);
    assert.match(await page.innerText("h1"), /Waktu habis/i);
    await click("Keluar ×");
    await page.goto(origin + "/demo#tour");
    await check("map");
    await click(/Gambar kedai/);
    await click(/Pilih tantangan/);
    await click(/Latihan tanpa waktu/);
    await click(/Buka kedai/);
    await click(/Mulai menggambar/);
    await page.locator("canvas").click();
    await click(/Kunci gambar/);
    await click(/Aku penebak/);
    await click(/Kedai 1/);
    await click(/Kunci kedai/);
    await click(/Lanjut ke Blok M/);
    await click(/Menu demo/);
    await click(/Sore di Blok M/);
    assert.match(await page.innerText("main"), /1\/3 cap/i);
    await click(/Berburu buku/);
    await click(/Masuk ke rak/);
    await click(/Malam di Solo/);
    await click(/Oper ke B/);
    await click(/Hujan Pertama/);
    await click(/Ke sentra musik/);
    await click(/Intip tiga/);
    await click(/Tutup peti/);
    await click(/Malam di Solo/);
    await click(/Kunci buku/);
    await page.clock.fastForward(45100);
    await click(/Lanjut ke Bulungan/);
    await click(/Takar dua/);
    await check("gultik");
    await click(/Sudah ingat/);
    async function pourFor(ms) {
      await button(/Mulai tuang/).evaluate((el) => el.click());
      await page.clock.fastForward(ms);
      await button(/Stop · Kunci/).evaluate((el) => el.click());
    }
    await pourFor(width === 320 ? 3600 : 2700);
    await click(/Aku B/);
    assert.match(await page.innerText("main"), /berlebih/);
    assert.doesNotMatch(await page.innerText("main"), /\d+ g\b/);
    await pourFor(width === 320 ? 1200 : 2100);
    await check("weigh");
    await click(/Lihat hasil perjalanan/);
    assert.match(
      await page.innerText("main"),
      width === 320 ? /1\/3 cap/i : /2\/3 cap/i,
    );
    const souvenir = page.getByRole("link", { name: /Simpan kenang/ });
    const saved = page.waitForEvent("download");
    await souvenir.click();
    const png = await readFile(await (await saved).path());
    assert.equal(png.readUInt32BE(16), 1080);
    assert.equal(png.readUInt32BE(20), 1620);
    await page.locator(".postcard summary").click();
    await page
      .locator(".postcard img")
      .screenshot({ path: join(results, width + "-card.png") });
    await check("recap");
    assert.match(
      await page.innerText("main"),
      /cerita dan rute komunitas kalian/,
    );
    assert.doesNotMatch(
      await page.innerText("main"),
      /Buat perjalanan versi|Studio Kreator/i,
    );
    await page.goto(origin + "/demo#mitra");
    await check("partner");
    await click(/Little Tokyo, Melawai/);
    await check("story");
    await click(/Buat tantangan/);
    await click(/Coba sebagai pemain/);
    assert.equal(await page.locator("textarea,input").count(), 0);
    await click(/Aku pemain/);
    assert.doesNotMatch(await page.innerText("main"), /wajah Little Tokyo/);
    await check("partner-play");
    await click("Hijau");
    await click("Kunci jawaban");
    assert.match(await page.innerText("main"), /wajah Little Tokyo/);
    await click(/Lihat paket tur/);
    await page.locator(".pt summary").click();
    await click(/Gunakan lokasi sendiri/);
    await page.getByLabel("Nama paket tur").fill("Jalan bareng");
    await page.getByLabel("Nama lokasi").fill("Kios pojok");
    await page.getByLabel(/Cerita yang dibuka/).fill("Kios <b>lama</b>.");
    await click(/Buat tantangan/);
    await page.getByLabel("Tantangan untuk pemain").fill("Apa motif pintunya?");
    await click("Teks singkat");
    await page.getByLabel("Kunci jawaban").fill("Bunga");
    await click(/Coba sebagai pemain/);
    await click(/Aku pemain/);
    await page.getByLabel("Jawabanmu").fill("  bunga ");
    await click("Kunci jawaban");
    assert.match(await page.innerText("h1"), /ketemu/i);
    await click(/Lihat paket tur/);
    await click(/Naik/);
    await page.getByRole("button", { name: "Edit & uji" }).first().click();
    await page.getByLabel("Nama paket tur").fill("Jangan simpan");
    await click("Batal dan kembali");
    assert.match(await page.innerText("h1"), /Jalan bareng/i);
    await check("pack");
    const draftDownload = page.waitForEvent("download");
    await page.getByRole("link", { name: /Unduh draf/ }).click();
    const draft = await readFile(await (await draftDownload).path(), "utf8");
    assert.match(draft, /1\. Kios pojok/);
    assert.match(draft, /Kios <b>lama<\/b>/);
    assert.match(draft, /2\. Little Tokyo/);
    await click(/Kembali ke demo/);
    await souvenir.waitFor();
    await click(/Mulai perjalanan baru/);
    assert.match(await page.innerText("main"), /0\/3 cap/i);
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Demo passed at " + width + "x" + height);
  }
} finally {
  await browser?.close();
  server.close();
}
