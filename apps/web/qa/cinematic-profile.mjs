// Bundle the internal entry in a temporary directory. It never enters the public build.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { phoneOptions, profile } from "./profile.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const directory = await mkdtemp(join(tmpdir(), "kelana-journey-"));
const resultDir = join(root, "qa-results/cinematic-landing");
await mkdir(resultDir, { recursive: true });
const api = createSoloServer({ databasePath: ":memory:" });
api.listen(0, "127.0.0.1");
await once(api, "listening");
let server, browser;
try {
  const config = {
    configFile: false,
    root,
    logLevel: "warn",
    build: {
      outDir: directory,
      rolldownOptions: { input: join(root, "design-lab/landing/index.html") },
    },
  };
  await build(config);
  server = await preview({
    ...config,
    preview: {
      host: "127.0.0.1",
      port: 0,
      proxy: { "/api": "http://127.0.0.1:" + api.address().port },
    },
  });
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
      await page.goto(
        "http://127.0.0.1:" +
          server.httpServer.address().port +
          "/design-lab/landing/",
      );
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
        !run.artwork.some((path) =>
          /closing-|memory-|workshop-book/.test(path),
        ),
        "Late chapters loaded on entry",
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
    mode: "Isolated bundled internal entry, CDP encoded script transfer, no service worker",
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
  await server?.close();
  await new Promise((resolve) => api.close(resolve));
  await rm(directory, { recursive: true, force: true });
}
