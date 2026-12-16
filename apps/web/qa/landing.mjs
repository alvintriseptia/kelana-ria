import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { exerciseCinematicLanding } from "./cinematic-landing.mjs";
import { exerciseRush } from "./rush.mjs";
import { assertCleanUiCopy } from "./copy-guard.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const distDir = join(root, "dist");
const defaultResultsDir = join(root, "qa-results");

async function assertNoOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    scrollWidth <= innerWidth,
    `Horizontal overflow on ${label}: scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`,
  );
}

export async function exerciseLandingPage({ browser, results = defaultResultsDir }) {
  await mkdir(results, { recursive: true });

  // 1. Server WITHOUT DEMO_VIDEO_YOUTUBE_ID: facade is cleanly omitted, /catalog direct reload works
  const unconfiguredServer = createSoloServer({
    databasePath: ":memory:",
    staticDir: distDir,
    allowSimulatedLocation: true,
    allowSandboxAuthOtp: true,
  });
  unconfiguredServer.listen(0, "127.0.0.1");
  await once(unconfiguredServer, "listening");
  const unconfiguredBase = `http://127.0.0.1:${unconfiguredServer.address().port}`;

  // 2. Server WITH DEMO_VIDEO_YOUTUBE_ID configured via youtu.be URL
  const demoVideoId = "K3lAnA_R1a0";
  const configuredServer = createSoloServer({
    databasePath: ":memory:",
    staticDir: distDir,
    allowSimulatedLocation: true,
    allowSandboxAuthOtp: true,
    demoVideoYoutubeId: `https://youtu.be/${demoVideoId}?si=kelana-qa`,
  });
  configuredServer.listen(0, "127.0.0.1");
  await once(configuredServer, "listening");
  const configuredBase = `http://127.0.0.1:${configuredServer.address().port}`;

  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    try {
      const page = await context.newPage();
      await page.goto(unconfiguredBase, { waitUntil: "networkidle" });
      await page.getByRole("heading", { name: "Kota ini punya petunjuk.", level: 1 }).waitFor();
      const appLogo = await page.locator("header.mast .brand img").getAttribute("src");
      const landingLogos = page.locator(".uj .uj-brand img");
      assert.deepEqual(await landingLogos.evaluateAll(images => images.map(image => image.getAttribute("src"))), [appLogo, appLogo]);
      await landingLogos.first().evaluate(image => image.decode());
      assert.equal(await page.getByRole("button", { name: "Tonton demo" }).count(), 0);
      await assertCleanUiCopy(page, "landing");
      await page.getByTestId("landing-choose-game").click();
      assert.equal(new URL(page.url()).pathname, "/catalog");
      const response = await page.reload();
      assert.equal(response.status(), 200);
      await page.getByRole("heading", { name: "Arena", level: 1 }).waitFor();
      assert.equal(await page.evaluate(() => performance.getEntriesByType("resource").some(
        ({ name }) => /\/assets\/(landing-(page|gsap)|monas-detail|jakarta-adventure|jakarta-trail|jakarta-seek|jakarta-claim)-/.test(name),
      )), false, "Catalog entry must not request landing code or art");
      await page.locator('header.mast a.brand[href="/"]').click();
      await page.getByRole("heading", { name: "Kota ini punya petunjuk.", level: 1 }).waitFor();
      assert.equal(new URL(page.url()).pathname, "/");
    } finally {
      await context.close();
    }

    await exerciseCinematicLanding(browser, configuredBase);
    await exerciseRush(browser, unconfiguredBase, results);

    // 5. PWA Install Prompt: simulated beforeinstallprompt (Android/Chrome) + iOS Safari fallback + dismissal + standalone suppression
    {
      // 5a. Simulated beforeinstallprompt on Android Chrome
      const androidCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      const androidPage = await androidCtx.newPage();
      try {
        await androidPage.goto(configuredBase, { waitUntil: "networkidle" });
        assert.equal(await androidPage.getByTestId("pwa-install-banner").count(), 0, "Banner hidden until beforeinstallprompt fires");

        await androidPage.evaluate(() => {
          window.__pwaPromptCalled = 0;
          const ev = new Event("beforeinstallprompt", { cancelable: true });
          ev.prompt = async () => { window.__pwaPromptCalled += 1; };
          ev.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
          window.dispatchEvent(ev);
        });
        await androidPage.getByTestId("pwa-install-trigger").waitFor();
        assert.match(await androidPage.getByTestId("pwa-install-trigger").innerText(), /Pasang Aplikasi/);
        await assertNoOverflow(androidPage, "Landing with Android PWA banner");
        await androidPage.getByTestId("pwa-install-trigger").click();
        await androidPage.waitForFunction(() => window.__pwaPromptCalled === 1);
        assert.equal(await androidPage.getByTestId("pwa-install-banner").count(), 0, "Banner hides after prompt resolves");

        // Re-fire on /catalog and verify persistent dismissal in localStorage
        await androidPage.goto(`${configuredBase}/catalog`, { waitUntil: "networkidle" });
        await androidPage.evaluate(() => {
          const ev = new Event("beforeinstallprompt", { cancelable: true });
          ev.prompt = async () => {};
          ev.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });
          window.dispatchEvent(ev);
        });
        await androidPage.getByTestId("pwa-install-trigger").waitFor();
        await androidPage.getByTestId("pwa-install-dismiss").click();
        assert.equal(await androidPage.getByTestId("pwa-install-banner").count(), 0);

        await androidPage.reload({ waitUntil: "networkidle" });
        await androidPage.evaluate(() => {
          const ev = new Event("beforeinstallprompt", { cancelable: true });
          ev.prompt = async () => {};
          ev.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });
          window.dispatchEvent(ev);
        });
        assert.equal(await androidPage.getByTestId("pwa-install-banner").count(), 0, "Dismissed PWA banner must remain hidden after reload");
      } finally {
        await androidCtx.close();
      }

      // 5b. iOS Safari fallback (non-standalone) on 320x640 -> opens 2-step guide dialog, persistent dismiss works
      const iosCtx = await browser.newContext({
        viewport: { width: 320, height: 640 },
        serviceWorkers: "block",
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      });
      const iosPage = await iosCtx.newPage();
      try {
        await iosPage.goto(configuredBase, { waitUntil: "networkidle" });
        await iosPage.getByTestId("pwa-ios-trigger").waitFor();
        assert.match(await iosPage.getByTestId("pwa-ios-trigger").innerText(), /Pasang di iPhone/);
        await assertNoOverflow(iosPage, "Landing iOS Safari PWA banner 320x640");
        await iosPage.getByTestId("pwa-ios-trigger").click();
        const iosDialog = iosPage.getByTestId("pwa-ios-dialog");
        await iosDialog.waitFor();
        const dialogText = await iosDialog.innerText();
        assert.match(dialogText, /1\. Ketuk ikon Bagikan/);
        assert.match(dialogText, /2\. Pilih Tambah ke Layar Utama/);
        await assertNoOverflow(iosPage, "iOS Safari install guide dialog 320x640");
        await iosPage.screenshot({ path: join(results, "pwa-ios-install-guide.png") });
        await iosPage.getByTestId("pwa-ios-dismiss").click();
        await iosDialog.waitFor({ state: "hidden" });
        assert.equal(await iosPage.getByTestId("pwa-install-banner").count(), 0);
        await iosPage.goto(`${configuredBase}/catalog`, { waitUntil: "networkidle" });
        assert.equal(await iosPage.getByTestId("pwa-install-banner").count(), 0, "Dismissed iOS prompt stays hidden on /catalog");
      } finally {
        await iosCtx.close();
      }

      // 5c. Standalone display-mode hides install prompt completely
      const standaloneCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        serviceWorkers: "block",
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      });
      await standaloneCtx.addInitScript(() => {
        Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
      });
      const standalonePage = await standaloneCtx.newPage();
      try {
        await standalonePage.goto(`${configuredBase}/catalog`, { waitUntil: "networkidle" });
        assert.equal(await standalonePage.getByTestId("pwa-install-banner").count(), 0, "Standalone mode hides PWA install prompt");
      } finally {
        await standaloneCtx.close();
      }
    }

    console.log("Mission landing, catalog routing, and PWA install checks passed.");
  } finally {
    await new Promise((resolve) => unconfiguredServer.close(resolve));
    await new Promise((resolve) => configuredServer.close(resolve));
  }
}

if (import.meta.main) {
  const launch = { channel: "chromium", executablePath: process.env.CHROMIUM_PATH || undefined };
  const browser = await chromium.launch(launch);
  try {
    await exerciseLandingPage({ browser, results: defaultResultsDir });
  } finally {
    await browser.close();
  }
}
