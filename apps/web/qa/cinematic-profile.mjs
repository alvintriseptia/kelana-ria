// Measure the production home page with a cold phone profile.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { phoneOptions, profile } from "./profile.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const resultDir = join(root, "qa-results/cinematic-landing");
await mkdir(resultDir, { recursive: true });
const api = createSoloServer({ databasePath: ":memory:", staticDir: join(root, "dist") });
api.listen(0, "127.0.0.1");
await once(api, "listening");
let browser;
try {
  browser = await chromium.launch({
    channel: "chromium",
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  const runs = [];
  for (let i = 0; i < profile.runs; i++) {
    const ctx = await browser.newContext({
      ...phoneOptions(browser),
      serviceWorkers: "block",
    });
    try {
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        window.metrics = { lcpMs: 0, cls: 0 };
        new PerformanceObserver((entries) => {
          window.metrics.lcpMs = entries.getEntries().at(-1).startTime;
        }).observe({ type: "largest-contentful-paint", buffered: true });
        // Only the cold opening is measured. Record the largest layout-shift session.
        let start = 0,
          last = 0,
          sum = 0;
        new PerformanceObserver((entries) => {
          for (const shift of entries.getEntries()) {
            if (shift.hadRecentInput) continue;
            if (
              !sum ||
              shift.startTime - last >= 1000 ||
              shift.startTime - start >= 5000
            ) {
              start = shift.startTime;
              sum = 0;
            }
            last = shift.startTime;
            sum += shift.value;
            window.metrics.cls = Math.max(window.metrics.cls, sum);
          }
        }).observe({ type: "layout-shift", buffered: true });
      });
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: profile.latencyMs,
        downloadThroughput: (profile.downKbps * 1000) / 8,
        uploadThroughput: (profile.upKbps * 1000) / 8,
        connectionType: "cellular4g",
      });
      await cdp.send("Emulation.setCPUThrottlingRate", {
        rate: profile.cpuSlowdown,
      });
      const scripts = new Set();
      let transferredJsBytes = 0;
      cdp.on("Network.responseReceived", (e) => {
        if (e.type === "Script") scripts.add(e.requestId);
      });
      cdp.on("Network.loadingFinished", (e) => {
        if (scripts.has(e.requestId)) transferredJsBytes += e.encodedDataLength;
      });
      await page.goto("http://127.0.0.1:" + api.address().port + "/");
      await page.locator(".uj-opening h1").waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForLoadState("networkidle");
      await page.waitForFunction(() => window.metrics.lcpMs > 0);
      const run = await page.evaluate(() => ({
        ...window.metrics,
        artwork: performance
          .getEntriesByType("resource")
          .filter((e) => e.name.includes(".webp"))
          .map((e) => new URL(e.name).pathname),
      }));
      assert.ok(transferredJsBytes > 0);
      assert.ok(
        run.artwork.some((path) => /jakarta-adventure-980-/.test(path)),
        "The phone panorama should load on entry",
      );
      assert.ok(!run.artwork.some((path) => /monas-detail-|jakarta-adventure-1774-/.test(path)),
        "Avoid downloading the old artwork or desktop panorama on phones");
      assert.equal(
        await page.evaluate(() => performance.getEntriesByType("resource").some(
          (entry) => /\/landing-gsap-/.test(entry.name),
        )),
        false,
        "GSAP should wait until the map reaches the viewport",
      );
      runs.push({ ...run, transferredJsBytes });
    } finally {
      await ctx.close();
    }
  }
  const median = (key) => runs.map((r) => r[key]).sort((a, b) => a - b)[1];
  const result = {
    browser: browser.version(),
    profile,
    mode: "Production homepage, CDP encoded script transfer, no service worker",
    runs,
    median: {
      lcpMs: median("lcpMs"),
      cls: median("cls"),
      transferredJsBytes: median("transferredJsBytes"),
    },
  };
  console.log(result.median);
  await writeFile(
    join(resultDir, "profile.json"),
    JSON.stringify(result, null, 2) + "\n",
  );
} finally {
  await browser?.close();
  await new Promise((resolve) => api.close(resolve));
}
