import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { contrastRatio } from "./contrast.mjs";
import { openEdition } from "./catalog.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "qa-results/cinematic-landing");
const chapters = [
  "pembuka",
  "dunia",
  "misi",
  "jalur",
  "jurnal",
  "studio",
  "cakrawala",
];
const button = (page, name) => page.getByRole("button", { name, exact: true });
const menu = (page) => button(page, "Buka menu");
const active = (page, selector) =>
  page.waitForFunction((s) => document.activeElement?.matches(s), selector);
async function open(page, origin) {
  const response = await page.goto(origin);
  assert.equal(response.status(), 200);
  await page.locator(".uj-opening h1").waitFor();
  assert.equal(await page.locator("main:visible").count(), 1);
  await page.evaluate(() => document.fonts.ready);
}
async function jump(page, id) {
  await menu(page).click();
  await page.locator('.uj-menu nav a[href="#' + id + '"]').click();
  await page
    .waitForFunction(
      (id) =>
        document.querySelector(".uj-stations [aria-current]")?.hash ===
        "#" + id,
      id,
    )
    .catch(async (error) => {
      throw new Error(
        "Jump to " +
          id +
          " reached " +
          (await page
            .locator(".uj-stations [aria-current]")
            .getAttribute("href")),
        { cause: error },
      );
    });
}
async function dimensions(page) {
  const errors = await page.evaluate(() => {
    const bad = [];
    if (document.documentElement.scrollWidth > innerWidth)
      bad.push("page overflow");
    for (const el of document.querySelectorAll(".uj :is(a,button,summary)")) {
      const b = el.getBoundingClientRect();
      if (b.width && b.height && (b.width < 43.99 || b.height < 43.99))
        bad.push(el.textContent || el.ariaLabel);
    }
    return bad;
  });
  assert.deepEqual(errors, []);
}
export async function exerciseCinematicLanding(browser, origin) {
  await mkdir(output, { recursive: true });
  const report = {
    browser: browser.version(),
    mode: "Synthetic Chromium, production web bundle and local in-memory API",
    viewports: [],
    passed: [],
  };
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [430, 932],
    [768, 1024],
    [1440, 900],
  ]) {
    console.log("Checking viewport", width, height);
    const ctx = await browser.newContext({
      viewport: { width, height },
      isMobile: width < 768,
      hasTouch: width < 900,
      reducedMotion: width === 430 ? "reduce" : "no-preference",
      serviceWorkers: "block",
    });
    try {
      const page = await ctx.newPage();
      page.setDefaultTimeout(7000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await open(page, origin);
      assert.deepEqual(
        await page
          .locator("main > section")
          .evaluateAll((els) => els.map((e) => e.id)),
        chapters,
      );
      for (const id of chapters) {
        if (id !== "pembuka") await jump(page, id);
        await dimensions(page);
        if (width === 390 || width === 1440) {
          if (id === "pembuka")
            assert.ok(await page.locator(".festival-friends img").isVisible());
          else
            await page
              .locator("#" + id + " .uj-picture img")
              .first()
              .evaluate((img) => img.decode());
          if (id === "misi") await page.locator(".festival-sample .exp-primary").waitFor();
          await page.screenshot({
            path: join(output, width + "-" + id + ".jpg"),
            type: "jpeg",
            quality: 86,
            animations: "disabled",
          });
        }
      }
      await jump(page, "pembuka");
      assert.equal(await page.locator("#pembuka button").count(), 0);
      for (const title of ["Jakarta Edition", "Rediscover Blok M"]) {
        const cover = page.locator("summary").filter({ hasText: title });
        await cover.focus();
        await page.keyboard.press("Enter");
        assert.ok(await cover.locator("..").locator(".festival-edition-copy a").isVisible());
      }
      await jump(page, "dunia");
      assert.equal(
        await page.locator(".uj-place-detail h3").textContent(),
        "Monas",
      );
      await button(page, "Jelajahi Kota Tua").focus();
      await page.keyboard.press("Enter");
      assert.equal(
        await page.locator(".uj-place-detail h3").textContent(),
        "Kota Tua",
      );
      await button(page, "Jelajahi Jalur transit").click();
      assert.equal(
        await page.locator(".uj-place-detail h3").textContent(),
        "Jalur transit",
      );
      await jump(page, "misi");
      for (const [answer, outcome] of [["Daun palma", "Belum berhasil"], ["Lidah api", "Misi selesai"]]) {
        await page.locator(".festival-sample .exp-primary").click();
        await active(page, ".festival-sample input");
        await page.getByLabel("Jawaban observasi").fill(answer);
        await page.locator(".festival-sample button[type=submit]").click();
        await page.getByRole("heading", { name: outcome }).waitFor();
        await page.locator(".festival-sample .exp-primary").click();
        assert.equal(new URL(page.url()).hash, "#dunia");
        await jump(page, "misi");
      }
      await page.getByRole("link", { name: "Lewati misi" }).click();
      assert.equal(new URL(page.url()).hash, "#jalur");
      await page.locator(".uj-paths button").last().click();
      const claimFormatText = await page.locator(".uj-path-detail").innerText();
      assert.match(claimFormatText, /landmark bersama tim/i);
      assert.doesNotMatch(claimFormatText, /Solo\s*\/\s*Grup|Tim Dinamis|Klaim Zona|kuasai zona|Kunci zona/i);
      assert.match(claimFormatText, /verifikasi lapangan/);
      assert.equal(
        await page.locator(".uj-path-detail a[href*='edition=']").count(),
        0,
      );
      await page.locator(".uj-paths button").first().click();
      assert.ok(
        (await page.locator(".uj-path-detail a[href*='edition=']").count()) >=
          1,
      );
      await button(page, "Foto berikutnya").click();
      assert.match(
        await page.locator(".uj-journal-spread figcaption").textContent(),
        /Menyusuri gang/,
      );
      await button(page, "Foto sebelumnya").click();
      assert.match(
        await page.locator(".uj-journal-spread figcaption").textContent(),
        /Di lorong terminal/,
      );
      await button(page, "Buka sketsa").click();
      await page.locator(".uj-sketch-sheet").waitFor();
      await button(page, "Lihat miniatur").click();
      await menu(page).focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
      await active(page, ".uj-menu-toggle");
      if (width === 430) {
        assert.equal(
          await page.locator(".uj").getAttribute("data-landing-gsap"),
          "reduced",
        );
        assert.equal(await page.locator(".pin-spacer").count(), 0);
      }
      assert.deepEqual(errors, []);
      report.viewports.push({ width, height, chapters: 7, overflow: 0 });
    } finally {
      await ctx.close();
    }
  }
  report.passed.push(
    "Seven chapter jumps, edition covers, hotspots, answers, replay, skip, format availability, journal, keyboard/focus, reduced motion and 44px controls at five sizes",
  );

  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await open(page, origin);
  report.primaryContrast = Number(
    (await contrastRatio(page.locator(".uj-hero-buttons .uj-btn"))).toFixed(2),
  );
  assert.ok(report.primaryContrast >= 4.5);
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => {
      window.journeyInstallCount = (window.journeyInstallCount ?? 0) + 1;
    };
    event.userChoice = Promise.resolve({
      outcome: "accepted",
      platform: "web",
    });
    window.dispatchEvent(event);
  });
  await page.getByTestId("pwa-install-trigger").click();
  await page.waitForFunction(() => window.journeyInstallCount === 1);
  await menu(page).click();
  await button(page, "Tentang Kelana Ria").click();
  await page.getByRole("heading", { name: "Tentang Kelana Ria" }).waitFor();
  await page.keyboard.press("Escape");
  await menu(page).click();
  await page.getByRole("link", { name: "Riwayat & rekap" }).click();
  await page.waitForURL("**/?recaps=1");
  await page.locator("#play h1, #play h2").first().waitFor();
  await open(page, origin);
  report.passed.push(
    "Install capability event, about dialog, history destination and primary CTA contrast",
  );
  await button(page, "Punya kode?").click();
  await page.getByTestId("join-room-modal").waitFor();
  await active(page, "#cat-join-code");
  await page.locator("#cat-join-code").fill("RB-ABSENT");
  await page.getByTestId("join-modal-submit").click();
  await page.getByTestId("join-modal-alert").waitFor();
  await page.keyboard.press("Escape");
  await active(page, ".festival-join");
  await menu(page).click();
  await button(page, "Masuk ke akun").click();
  await page.getByTestId("auth-send-otp").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".uj-studio a").click();
  await page.waitForURL("**/?play=rulebook-studio");
  await page.getByTestId("studio-auth-gate").waitFor();
  await page.goBack();
  await page.locator(".uj").waitFor();
  await page.locator(".uj-hero-buttons a").first().click();
  await page.waitForURL("**/catalog");
  await openEdition(page, "hide-and-seek");
  await button(page, "Buat ruang gratis").click();
  await button(page, "Undang").click();
  const code = (await page.getByTestId("lobby-room-code").innerText()).trim();
  await open(page, origin);
  await page.locator(".uj-resume a").click();
  await button(page, "Undang").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("room"), code);
  const guest = await browser.newPage({
    viewport: { width: 320, height: 640 },
  });
  await open(guest, origin);
  await menu(guest).click();
  await button(guest.locator(".uj-menu"), "Gabung dengan kode").click();
  await guest.locator("#cat-join-code").fill(code);
  await guest.getByTestId("join-modal-submit").click();
  await button(guest, "Undang").click();
  await guest.getByTestId("lobby-room-code").waitFor();
  assert.equal(
    (await guest.getByTestId("lobby-room-code").innerText()).trim(),
    code,
  );
  await open(page, origin);
  await button(page, "Tutup sesi tersimpan").click();
  assert.equal(await page.locator(".uj-resume").count(), 0);
  report.passed.push(
    "Catalog to real local lobby, guest join by code, resume, dismissal, Studio, account, invalid join and focus restoration",
  );

  await page.route("**/*youtube-nocookie.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>QA video</p>" }),
  );
  assert.equal(await page.locator(".uj-video iframe").count(), 0);
  await button(page, "Tonton demo").click();
  await page.locator(".uj-video iframe").waitFor();
  await page.context().setOffline(true);
  await page.locator(".uj-video iframe").waitFor({ state: "detached" });
  await jump(page, "misi");
  await page.locator(".festival-sample .exp-primary").click();
  await page.getByLabel("Jawaban observasi").fill("Api");
  await page.locator(".festival-sample button[type=submit]").click();
  assert.match(await page.locator(".festival-sample").textContent(), /semangat perjuangan/);
  await page.context().setOffline(false);
  await page
    .locator(".uj-path-detail [href*='edition=']")
    .first()
    .waitFor({ state: "attached" });
  await page.route("**/api/rulebooks/catalog", (route) => route.abort());
  await page.route("**/*.webp", (route) => route.abort());
  await page.reload();
  await jump(page, "dunia");
  await page
    .locator(".uj-world [data-failed=true], #dunia [data-failed=true]")
    .first()
    .waitFor();
  await button(page, "Jelajahi Kota Tua").click();
  await page.unroute("**/api/rulebooks/catalog");
  await button(page, "Coba lagi").click();
  await page
    .locator(".uj-path-detail [href*='edition=']")
    .first()
    .waitFor({ state: "attached" });
  report.passed.push(
    "Opt-in video and offline close, offline mission, reconnect, failed artwork with hotspots, catalog retry",
  );

  await page.locator(".uj[data-landing-gsap=active]").waitFor();
  await page.locator(".uj-hero-buttons a").click();
  await page.waitForURL("**/catalog");
  await page.getByRole("heading", { name: "Arena", level: 1 }).waitFor();
  assert.equal(await page.locator(".uj").count(), 0);
  await page.goBack();
  await page.locator(".uj-opening h1").waitFor();
  await page.goto(origin + "/#misi");
  await page.waitForFunction(() => document.getElementById("misi")?.getBoundingClientRect().top < 180);
  await page.locator(".festival-sample .exp-primary").click();
  await page.getByLabel("Jawaban observasi").fill("Api");
  await page.locator('.uj-menu-toggle').click();
  await page.locator('.uj-menu nav a[href="#jurnal"]').click();
  await page.goBack();
  assert.equal(await page.getByLabel("Jawaban observasi").inputValue(), "Api");
  const excluded = /design-lab\/landing/;
  for (const f of [
    ".vite/manifest.json",
    "sw.js",
    ...(await readdir(join(root, "dist/assets")))
      .filter((f) => f.endsWith(".map"))
      .map((f) => "assets/" + f),
  ]) {
    assert.doesNotMatch(
      await readFile(join(root, "dist", f), "utf8"),
      excluded,
      f,
    );
  }
  assert.doesNotMatch(
    await readFile(join(root, "dist/sw.js"), "utf8"),
    /landing-page|festival-friends|landing-gsap|jakarta-print|blok-m-print/,
  );
  assert.equal((await fetch(origin + "/landing/")).status, 404);
  report.passed.push("Landing unmount, chapter history, deep links and service worker isolation");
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
  const browser = await chromium.launch({
    channel: "chromium",
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    await exerciseCinematicLanding(browser, "http://127.0.0.1:" + api.address().port);
  } finally {
    await browser.close();
    await new Promise(resolve => api.close(resolve));
  }
}
