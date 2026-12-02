import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const results = join(root, "qa-results", "design-lab");
await mkdir(results, { recursive: true });
const server = await createServer({
  root,
  server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [430, 932],
  ]) {
    const reduced = width === 430;
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: true,
      hasTouch: true,
      reducedMotion: reduced ? "reduce" : "no-preference",
    });
    await context.tracing.start({ screenshots: true, snapshots: true });
    const page = await context.newPage();
    const faults = [];
    page.on("pageerror", (e) => faults.push(e.message));
    page.on("request", (req) => {
      if (req.url().startsWith("http") && !req.url().startsWith(origin + "/"))
        faults.push(req.url());
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    async function capture(name) {
      const play = page.locator(".exp-play");
      await play.scrollIntoViewIfNeeded();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth === innerWidth,
        ),
      );
      assert.ok(await play.evaluate((el) => el.scrollWidth <= el.clientWidth));
      await play.screenshot({
        path: join(results, name + "-" + width + ".jpg"),
        type: "jpeg",
        quality: 82,
      });
    }
    await page.goto(origin + "/design-lab/");
    await page.locator(".exp-board[data-map-ready=true]").waitFor();
    await page.evaluate(() => {
      window.labCanvas = document.querySelector(".exp-board canvas");
    });
    await page.evaluate(() => document.fonts.ready);
    await capture("board");
    const chooseState = (value) =>
      page.getByLabel("Status misi").selectOption(value);
    for (const count of [2, 3, 5, 6, 10]) {
      await page.getByLabel("Jumlah tim").selectOption(String(count));
      await button("Skor").click();
      assert.equal(await page.locator(".exp-standings li").count(), count);
    }
    await button("Peta").click();
    await page.getByLabel("Nama tim panjang").check();
    assert.equal(
      await page.locator(".exp-score strong").innerText(),
      "Komunitas Penjelajah Jakarta Selatan",
    );
    await page.getByLabel("Skor dan waktu tersedia").uncheck();
    assert.equal(
      await page.locator(".exp-clock,.exp-metric,.exp-rank").count(),
      0,
    );
    await page.getByLabel("Skor dan waktu tersedia").check();
    await button("Kartu").click();
    await page.getByText("Belum ada kartu di tangan.").waitFor();
    await button("Peta").click();
    await page.getByLabel("Status peta").selectOption("loading");
    assert.ok(await button("Buka misi ↗").isDisabled());
    await page.getByLabel("Status peta").selectOption("error");
    await page.getByRole("button", { name: /Galeri Melawai Terkunci/ }).click();
    assert.ok(await button("Buka misi ↗").isDisabled());
    await page
      .getByRole("button", { name: /Taman Literasi Belum diklaim/ })
      .click();
    await page.getByLabel("Status peta").selectOption("ready");
    await button("Buka misi ↗").press("Enter");
    const input = page.getByLabel("Jawaban observasi");
    assert.ok(await input.evaluate((el) => el === document.activeElement));
    await input.fill("Taman");
    await capture("mission");
    await button("Kirim jawaban →").click();
    await page.getByRole("heading", { name: "Belum berhasil" }).waitFor();
    await capture("rejected");
    await button("Kembali ke peta →").click();
    assert.ok(await button("Buka misi ↗").isDisabled());
    await chooseState("pending");
    await button("Simulasikan sambung ulang").click();
    assert.equal(await input.inputValue(), "LITERASI");
    await input.press("Enter");
    await page.getByRole("heading", { name: "Misi selesai" }).waitFor();
    const stamp = page.locator('[data-fx-kind="stamp"]');
    if (reduced) assert.equal(await stamp.count(), 0);
    else await stamp.waitFor();
    await button("Simulasikan sambung ulang").click();
    await button("Kirim ulang peristiwa klaim").click();
    assert.equal(await stamp.count(), 0);
    await button("Kembali ke peta →").click();
    assert.equal(await page.locator(".exp-metric b").innerText(), "3");
    assert.ok(await button("Buka misi ↗").isDisabled());
    assert.ok(
      await page.evaluate(
        () => window.labCanvas === document.querySelector(".exp-board canvas"),
      ),
    );
    await capture("settled");
    assert.deepEqual(faults, []);
    await context.tracing.stop({
      path: join(results, "flow-" + width + ".zip"),
    });
    await context.close();
    console.log(
      width +
        "×" +
        height +
        " passed · " +
        (reduced ? "reduced" : "normal") +
        " motion",
    );
  }
  for (const path of [".vite/manifest.json", "sw.js"]) {
    assert.doesNotMatch(
      await readFile(join(root, "dist", path), "utf8"),
      /design-lab|literasi-pavilion|ClaimExperience/,
    );
  }
} finally {
  await browser.close();
  await server.close();
}
