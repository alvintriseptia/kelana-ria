import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { contrastRatio } from "./contrast.mjs";
import { signInQaContext } from "./studio-navigation.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "qa-results/cinematic-landing");
const button = (page, name) => page.getByRole("button", { name, exact: true });
const link = (page, name) => page.getByRole("link", { name, exact: true });
const menu = (page) => button(page, "Buka menu");
const clue = (page) => page.locator("#misi");
const focused = (page, selector) =>
  page.waitForFunction((s) => document.activeElement?.matches(s), selector);

async function open(page, url) {
  const response = await page.goto(url);
  assert.equal(response.status(), 200);
  await page.getByRole("heading", { level: 1, name: "Kota ini punya petunjuk." }).waitFor();
  assert.equal(await page.locator("main:visible").count(), 1);
  await page.evaluate(() => document.fonts.ready);
}

async function jump(page, name, id) {
  await menu(page).click();
  await link(page.locator(".uj-menu"), name).click();
  assert.equal(new URL(page.url()).hash, "#" + id);
  await focused(page, "#" + id);
}

async function dimensions(page) {
  const errors = await page.evaluate(() => {
    const bad = [];
    if (document.documentElement.scrollWidth > innerWidth) bad.push("page overflow");
    for (const el of document.querySelectorAll(".uj :is(a,button,summary)")) {
      const b = el.getBoundingClientRect();
      if (b.width && b.height && (b.width < 43.99 || b.height < 43.99)) {
        bad.push(el.textContent.trim() || el.ariaLabel);
      }
    }
    return bad;
  });
  assert.deepEqual(errors, []);
}

async function screenshot(page, name) {
  await page.screenshot({ path: join(output, name + ".jpg"), type: "jpeg", quality: 88, animations: "disabled" });
}

export async function exerciseCinematicLanding(browser, origin) {
  await mkdir(output, { recursive: true });
  const report = {
    browser: browser.version(),
    mode: "Synthetic Chromium, production web bundle and local in-memory API",
    viewports: [],
    passed: [],
  };
  for (const [width, height] of [[320, 640], [390, 844], [430, 932], [768, 1024], [1440, 900]]) {
    console.log("Checking landing at", width, height);
    const reduce = width === 430;
    const ctx = await browser.newContext({
      viewport: { width, height },
      isMobile: width < 768,
      hasTouch: width < 768,
      reducedMotion: reduce ? "reduce" : "no-preference",
      serviceWorkers: "block",
    });
    try {
      const page = await ctx.newPage();
      page.setDefaultTimeout(7000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await open(page, origin);
      assert.deepEqual(await page.locator(".uj main > section").evaluateAll(
        (sections) => sections.map(({ id }) => id)
      ), ["pembuka", "dunia", "jalur"]);
      if (width <= 390) assert.equal(await page.locator(".uj[data-landing-gsap]").count(), 0);
      await dimensions(page);
      const start = button(clue(page), "Buka petunjuk");
      const bounds = await start.boundingBox();
      assert.ok(bounds.y + bounds.height <= height, "Clue action must be in the first viewport");
      if (width === 390 || width === 1440) {
        await page.locator("#misi img").evaluate((image) => image.decode());
        await screenshot(page, width + "-pembuka");
      }

      if (width === 1440) {
        await start.focus();
        await page.keyboard.press("Enter");
      } else {
        await start.click();
      }
      await focused(page, "#uj-mission-title");
      await button(clue(page), "Bunga").click();
      assert.match(await clue(page).getByRole("status").textContent(), /bukan bunga/);
      assert.equal(await button(clue(page), "Bunga").getAttribute("data-incorrect"), "true");
      await dimensions(page);
      await button(clue(page), "Lidah api").click();
      await clue(page).getByRole("heading", { name: "Tepat, lidah api!" }).waitFor();
      await focused(page, "#uj-mission-title");
      if (width === 390) await screenshot(page, width + "-misi");
      await link(clue(page), "Pilih edisi").click();
      await focused(page, "#jalur");
      await page.goBack();
      await clue(page).getByRole("heading", { name: "Tepat, lidah api!" }).waitFor();
      await button(clue(page), "Ulangi petunjuk").click();
      await focused(page, "#misi button.uj-btn");

      await jump(page, "Jelajahi kota", "dunia");
      await page.locator(`.uj[data-landing-gsap=${reduce ? "reduced" : "active"}]`).waitFor();
      assert.equal(await page.locator(".pin-spacer").count(), 0);
      assert.equal(await button(page, "Monas").getAttribute("aria-pressed"), "true");
      await button(page, "Kota Tua").focus();
      await page.keyboard.press("Enter");
      await page.locator(".uj-place-detail").getByRole("heading", { name: "Kota Tua" }).waitFor();
      await button(page, "Jalur transit").click();
      await page.locator(".uj-place-detail").getByRole("heading", { name: "Jalur transit" }).waitFor();
      await dimensions(page);
      if (width === 390 || width === 1440) {
        await page.locator("#dunia img").evaluate((image) => image.decode());
        await screenshot(page, width + "-dunia");
      }

      await jump(page, "Pilih edisi", "jalur");
      await button(page, "Claim the City").click();
      const claimFormatText = await page.locator(".uj-path-detail").innerText();
      assert.match(claimFormatText, /landmark bersama tim/i);
      assert.doesNotMatch(claimFormatText, /Solo\s*\/\s*Grup|Tim Dinamis|Klaim Zona|kuasai zona|Kunci zona/i);
      assert.match(claimFormatText, /verifikasi lapangan/);
      assert.equal(await page.locator(".uj-edition-links a").count(), 0);
      await button(page, "Hide & Seek").click();
      await page.locator(".uj-edition-links a").first().waitFor();
      if (width === 390 || width === 1440) await screenshot(page, width + "-jalur");
      await dimensions(page);

      await menu(page).focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
      await focused(page, ".uj-menu-toggle");
      assert.deepEqual(errors, []);
      report.viewports.push({ width, height, sections: 3, overflow: 0 });
    } finally {
      await ctx.close();
    }
  }
  report.passed.push("First-viewport clue, retry, replay, history, landmark input, format availability, reduced motion, and 44px controls at five sizes");

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  try {
    await open(page, origin);
    report.primaryContrast = Number((await contrastRatio(button(clue(page), "Buka petunjuk"))).toFixed(2));
    assert.ok(report.primaryContrast >= 4.5);

    await menu(page).click();
    await button(page, "Tentang Kelana Ria").click();
    await page.getByRole("heading", { name: "Tentang Kelana Ria" }).waitFor();
    await page.keyboard.press("Escape");
    await menu(page).click();
    await link(page, "Riwayat & rekap").click();
    await page.waitForURL("**/?recaps=1");
    await page.locator("#play h1, #play h2").first().waitFor();
    await open(page, origin);

    await button(page, "Punya kode?").click();
    await page.getByTestId("join-room-modal").waitFor();
    await focused(page, "#cat-join-code");
    await page.locator("#cat-join-code").fill("RB-ABSENT");
    await page.getByTestId("join-modal-submit").click();
    await page.getByTestId("join-modal-alert").waitFor();
    await page.keyboard.press("Escape");
    await focused(page, ".uj-join");
    await menu(page).click();
    await button(page, "Masuk ke akun").click();
    await page.getByTestId("auth-send-otp").waitFor();
    await page.keyboard.press("Escape");
    await link(page, "Studio Kreator").click();
    await page.waitForURL("**/?play=rulebook-studio");
    await page.getByTestId("studio-auth-gate").waitFor();
    await page.goBack();
    await page.locator(".uj").waitFor();

    await signInQaContext(page.context(), origin, "landing-host@kelana.test");
    await jump(page, "Pilih edisi", "jalur");
    const edition = page.locator(".uj-edition-links a").first();
    const href = await edition.getAttribute("href");
    assert.match(href, /edition=.+&version=\d+/);
    await edition.click();
    await page.waitForURL(new URL(href, origin).href);
    await button(page, "Buat ruang gratis").click();
    await button(page, "Undang").click();
    const code = (await page.getByTestId("lobby-room-code").innerText()).trim();
    await open(page, origin);
    await link(page.getByTestId("resume-room-banner"), "Lanjutkan sesi").click();
    await button(page, "Undang").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("room"), code);

    const guest = await browser.newPage({ viewport: { width: 320, height: 640 } });
    try {
      await open(guest, origin);
      await menu(guest).click();
      await button(guest.locator(".uj-menu"), "Gabung dengan kode").click();
      await guest.locator("#cat-join-code").fill(code);
      await guest.getByTestId("join-modal-submit").click();
      await button(guest, "Undang").click();
      await guest.getByTestId("lobby-room-code").waitFor();
    } finally {
      await guest.close();
    }
    await open(page, origin);
    await button(page, "Tutup sesi tersimpan").click();
    assert.equal(await page.getByTestId("resume-room-banner").count(), 0);
    report.passed.push("Published edition handoff, local lobby, guest join, resume/dismiss, utility routes, and CTA contrast");

    await page.route("**/*youtube-nocookie.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<p>QA video</p>" })
    );
    assert.equal(await page.locator(".uj-video iframe").count(), 0);
    await button(page, "Tonton demo").click();
    await page.locator(".uj-video iframe").waitFor();
    await context.setOffline(true);
    await page.locator(".uj-video iframe").waitFor({ state: "detached" });
    await jump(page, "Coba petunjuk", "misi");
    await button(clue(page), "Tutup petunjuk").click();
    await focused(page, "#misi button.uj-btn");
    await button(clue(page), "Buka petunjuk").click();
    await button(clue(page), "Lidah api").click();
    assert.match(await clue(page).textContent(), /semangat perjuangan/);
    await context.setOffline(false);
    await page.locator(".uj-edition-links a").first().waitFor({ state: "attached" });

    await page.route("**/api/rulebooks/catalog", (route) => route.abort());
    await page.route("**/*.webp", (route) => route.abort());
    await page.route("**/assets/landing-gsap-*.js", (route) => route.abort());
    await open(page, origin);
    await clue(page).locator("[data-failed=true]").waitFor();
    assert.match(await clue(page).locator(".uj-art-fallback").textContent(), /meliuk/);
    await button(clue(page), "Buka petunjuk").click();
    await button(clue(page), "Lidah api").click();
    const motionFailed = page.waitForEvent("requestfailed", {
      predicate: (request) => /\/assets\/landing-gsap-/.test(request.url()),
    });
    await jump(page, "Jelajahi kota", "dunia");
    await motionFailed;
    await page.locator("#dunia [data-failed=true]").waitFor();
    assert.equal(await page.locator(".uj-route-trace").evaluate(
      (path) => Number.parseFloat(getComputedStyle(path).strokeDashoffset),
    ), 0);
    await button(page, "Kota Tua").click();
    await jump(page, "Pilih edisi", "jalur");
    assert.ok(await link(page, "Lihat semua edisi").isVisible());
    await page.unroute("**/api/rulebooks/catalog");
    await button(page, "Coba lagi").click();
    await page.locator(".uj-edition-links a").first().waitFor({ state: "attached" });
    report.passed.push("Opt-in video, offline clue, failed image and animation fallbacks, catalog outage, and retry");
  } finally {
    await context.close();
  }

  const motion = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await motion.context().tracing.start({ screenshots: true, snapshots: true });
    await open(motion, origin);
    const map = motion.locator(".uj-world-model");
    const mapTop = await map.evaluate((element) => element.getBoundingClientRect().top + scrollY);
    const scroll = (top) => motion.evaluate((y) => scrollTo(0, y), top);
    const offset = () => motion.locator(".uj-route-trace").evaluate(
      (path) => Number.parseFloat(getComputedStyle(path).strokeDashoffset)
    );
    await scroll(mapTop - 750);
    await motion.locator(".uj[data-landing-gsap=active]").waitFor();
    await motion.waitForFunction(() => Number.parseFloat(getComputedStyle(document.querySelector(".uj-route-trace")).strokeDashoffset) > 0);
    const first = await offset();
    await scroll(mapTop - 260);
    await motion.waitForFunction((before) => Number.parseFloat(getComputedStyle(document.querySelector(".uj-route-trace")).strokeDashoffset) < before, first);
    await motion.emulateMedia({ reducedMotion: "reduce" });
    await motion.locator(".uj[data-landing-gsap=reduced]").waitFor();
    assert.equal(await offset(), 0);
    await motion.emulateMedia({ reducedMotion: "no-preference" });
    await motion.locator(".uj[data-landing-gsap=active]").waitFor();
    await motion.context().tracing.stop({ path: join(output, "city-scroll.zip") });
    await jump(motion, "Pilih edisi", "jalur");
    await link(motion, "Lihat semua edisi").click();
    await motion.waitForURL("**/catalog");
    await motion.getByRole("heading", { name: "Arena", level: 1 }).waitFor();
    assert.equal(await motion.locator(".uj").count(), 0);
    const gsap = await readFile(join(root, "dist", ".vite/manifest.json"), "utf8")
      .then((data) => JSON.parse(data)["src/landing-gsap.ts"].file);
    const triggers = await motion.evaluate(async (path) => {
      const { mountLandingGsap } = await import("/" + path);
      let count;
      const probe = mountLandingGsap(document.createElement("div"), ({ ScrollTrigger }) => {
        count = ScrollTrigger.getAll().length;
      });
      probe.revert();
      return count;
    }, gsap);
    assert.equal(triggers, 0);
  } finally {
    await motion.close();
  }

  const fragments = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    for (const [hash, target] of [["misi", "misi"], ["jurnal", "dunia"], ["studio", "studio"], ["cakrawala", "jalur"]]) {
      await open(fragments, origin + "/?fragment-check=" + hash + "#" + hash);
      await focused(fragments, "#" + target);
      assert.equal(new URL(fragments.url()).hash, "#" + hash);
    }
  } finally {
    await fragments.close();
  }

  const excluded = /design-lab\/landing/;
  for (const file of [
    ".vite/manifest.json", "sw.js",
    ...(await readdir(join(root, "dist/assets"))).filter((file) => file.endsWith(".map")).map((file) => "assets/" + file),
  ]) {
    assert.doesNotMatch(await readFile(join(root, "dist", file), "utf8"), excluded, file);
  }
  assert.doesNotMatch(await readFile(join(root, "dist/sw.js"), "utf8"),
    /landing-page|landing-gsap|monas-detail|jakarta-adventure|jakarta-trail|jakarta-seek|jakarta-claim/);
  assert.equal((await fetch(origin + "/landing/")).status, 404);
  report.passed.push("Native scroll progress, live motion preference changes, route cleanup, legacy fragments, and service-worker isolation");
  console.log(JSON.stringify(report, null, 2));
  await writeFile(join(output, "journeys.json"), JSON.stringify(report, null, 2) + "\n");
}

if (import.meta.main) {
  const api = createSoloServer({
    databasePath: ":memory:",
    staticDir: join(root, "dist"),
    allowSimulatedLocation: true,
    allowSandboxAuthOtp: true,
    demoVideoYoutubeId: "K3lAnA_R1a0",
  });
  api.listen(0, "127.0.0.1");
  await once(api, "listening");
  const browser = await chromium.launch({ channel: "chromium", executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    await exerciseCinematicLanding(browser, "http://127.0.0.1:" + api.address().port);
  } finally {
    await browser.close();
    await new Promise((resolve) => api.close(resolve));
  }
}
