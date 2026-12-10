import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const web = fileURLToPath(new URL("../", import.meta.url));
const server = await createServer({ root: web, server: { host: "127.0.0.1", port: 0 }, clearScreen: false });
const artifacts = await mkdtemp(join(tmpdir(), "kelana-claim-challenge-"));
const photo = {
  name: "simulasi-paviliun.svg", mimeType: "image/svg+xml",
  buffer: await readFile(join(web, "src/assets/map-tokens/literasi-pavilion.svg")),
};
const exact = name => ({ name, exact: true });
let browser;

try {
  await server.listen();
  const { port } = server.httpServer.address();
  const url = `http://127.0.0.1:${port}/prototype.html?embed=1&game=claim`;
  browser = await chromium.launch();
  for (const [width, height] of [[320, 640], [390, 844], [430, 932]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce", isMobile: true, hasTouch: true });
    page.setDefaultTimeout(4000);
    await page.goto(url, { waitUntil: "networkidle" });
    const marker = page.getByRole("button", { name: /Taman Literasi/ });
    const dialog = page.getByRole("dialog", exact("Taman Literasi"));
    const button = name => dialog.getByRole("button", exact(name));
    const fits = async () => {
      const bounds = await dialog.boundingBox();
      assert.equal(Math.round(bounds.height), height);
      assert.equal(Math.round(bounds.width), width);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    };

    await marker.press("Enter");
    await dialog.waitFor();
    await fits();
    assert.equal(await dialog.getByRole("radio").count(), 0);
    const backSize = await button("Kembali ke peta").boundingBox();
    assert.ok(backSize.width >= 160 && backSize.height >= 48, "The back button needs a 160×48 px target");
    await page.screenshot({ path: join(artifacts, `brief-${width}.png`), animations: "disabled" });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await marker.evaluate(el => el === document.activeElement));
    await marker.tap();
    await button("Periksa posisi").click();
    await dialog.getByText("Langkah 1 dari 3", { exact: true }).waitFor();
    assert.ok(await button("Lanjut").isDisabled());
    await dialog.getByRole("radio", exact("2 lantai")).check();
    await page.screenshot({ path: join(artifacts, `choice-${width}.png`), animations: "disabled" });
    await button("Lanjut").click();
    await dialog.getByRole("textbox", exact("Jawaban angka")).fill("2");
    await button("Kembali ke peta").click();
    await page.getByRole("button", { name: /Stasiun MRT Blok M/ }).click();
    await page.getByRole("dialog").getByText(/Selesaikan tantangan di Taman Literasi/).waitFor();
    await page.getByRole("button", exact("Kembali ke peta")).click();
    await page.getByRole("button", exact("Lanjutkan tantangan")).click();
    assert.equal(await dialog.getByRole("textbox", exact("Jawaban angka")).inputValue(), "2");
    await button("Kembali").click();
    assert.ok(await dialog.getByRole("radio", exact("2 lantai")).isChecked());
    await button("Lanjut").click();
    await button("Lanjut").click();
    await dialog.locator('input[type="file"]').setInputFiles(photo);
    await dialog.getByAltText("Pratinjau foto siap unggah").waitFor();
    await fits();
    assert.ok(await dialog.locator(".photo-capture-btn--retake").evaluate(el => el.getBoundingClientRect().height >= 44));
    await page.screenshot({ path: join(artifacts, `photo-${width}.png`), animations: "disabled" });
    await button("Hapus").click();
    assert.ok(await button("Kirim jawaban").isDisabled());
    await dialog.locator('input[type="file"]').setInputFiles(photo);
    await dialog.getByAltText("Pratinjau foto siap unggah").waitFor();
    await button("Kirim jawaban").click();
    await dialog.getByRole("heading", exact("Penemuan terkonfirmasi")).waitFor();
    await page.screenshot({ path: join(artifacts, `result-${width}.png`), animations: "disabled" });
    await button("Lihat hadiah tim").click();
    await page.getByRole("region", exact("Penawaran hadiah")).waitFor();
    await page.close();
  }

  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(4000);
  const dialog = page.getByRole("dialog");
  const button = name => dialog.getByRole("button", exact(name));
  const open = async (scenario, name) => {
    await page.goto(`${url}&scenario=${scenario}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name }).click();
    await dialog.waitFor();
  };

  await open("location", /Stasiun MRT Blok M/);
  await button("Periksa posisi").click();
  await dialog.getByRole("alert").filter({ hasText: "Izin lokasi ditolak" }).waitFor();
  await page.screenshot({ path: join(artifacts, "location-retry-390.png"), animations: "disabled" });
  await button("Periksa posisi").click();
  await dialog.getByRole("radio", exact("Biru")).check();
  await button("Kirim jawaban").click();
  await dialog.getByRole("heading", exact("Jawaban belum tepat")).waitFor();
  assert.equal(await button("Lihat hadiah tim").count(), 0);

  await open("submission", /M Bloc Space/);
  await button("Periksa posisi").click();
  const text = dialog.getByRole("textbox", exact("Jawaban teks"));
  await text.fill("Peruri");
  await button("Kirim jawaban").click();
  await dialog.getByText(/Kiriman belum terkonfirmasi/).waitFor();
  assert.equal(await text.inputValue(), "Peruri");
  assert.equal(await button("Kirim ulang").count(), 0);
  await page.screenshot({ path: join(artifacts, "submission-retry-390.png"), animations: "disabled" });
  await button("Periksa kiriman").click();
  await button("Kirim ulang").click();
  await dialog.getByRole("heading", exact("Penemuan terkonfirmasi")).waitFor();

  await open("member", /Taman Literasi/);
  await dialog.getByRole("list", { name: "Langkah tantangan" }).waitFor();
  assert.equal(await dialog.locator("input").count(), 0);
  assert.equal(await button("Periksa posisi").count(), 0);

  await open("list", "Taman Literasi");
  await page.keyboard.press("Escape");
  assert.ok(await page.getByRole("button", exact("Taman Literasi")).evaluate(el => el === document.activeElement));
  await page.getByRole("button", exact("Taman Literasi")).click();
  await button("Periksa posisi").click();
  await button("Hentikan tantangan").click();
  await dialog.getByText(/menunggu 20 menit/).waitFor();
  await button("Tetap lanjutkan tantangan").click();
  await button("Hentikan tantangan").click();
  await button("Ya, hentikan").click();
  await dialog.getByRole("heading", exact("Tantangan dihentikan")).waitFor();

  await open("queue", /Stasiun MRT Blok M/);
  await button("Periksa posisi").click();
  await dialog.getByRole("radio", exact("Kuning")).check();
  await button("Kirim jawaban").click();
  const queue = page.getByRole("region", exact("Antrean klaim"));
  await queue.getByRole("heading", exact("Penemuan tercatat")).waitFor();
  await dialog.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.textContent === "Penemuan tercatat");
  await queue.getByRole("button", exact("Ikut antrean")).click();
  await queue.getByRole("heading", exact("Posisi antrean 1")).waitFor();
  await page.close();

  const timed = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  timed.setDefaultTimeout(4000);
  await timed.clock.install();
  await timed.goto(url, { waitUntil: "networkidle" });
  await timed.getByRole("button", { name: /Stasiun MRT Blok M/ }).click();
  await timed.getByRole("button", exact("Periksa posisi")).click();
  await timed.getByRole("radio", exact("Kuning")).waitFor();
  await timed.getByRole("button", exact("Kembali ke peta")).click();
  await timed.clock.runFor(181_000);
  await timed.getByRole("button", { name: /Stasiun MRT Blok M/ }).click();
  await timed.getByRole("heading", exact("Waktu tantangan habis")).waitFor();
  assert.equal(await timed.getByRole("button", exact("Kirim jawaban")).count(), 0);
  await timed.close();

  console.log(`Claim challenge preview passed at 320×640, 390×844, and 430×932, including recovery and role scenarios. Captures in ${artifacts}`);
} finally {
  await browser?.close();
  await server.close();
}
