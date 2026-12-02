import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";
import { createSoloServer } from "../../api/dist/index.js";
import { contrastRatio } from "./contrast.mjs";
import { openEdition } from "./catalog.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "qa-results/cinematic-landing");
await mkdir(output, { recursive: true });
const api = createSoloServer({
  databasePath: ":memory:",
  allowSimulatedLocation: true,
  allowSandboxAuthOtp: true,
  demoVideoYoutubeId: "K3lAnA_R1a0",
});
api.listen(0, "127.0.0.1");
await once(api, "listening");
const server = await createServer({
  root,
  server: {
    host: "127.0.0.1",
    port: 0,
    proxy: { "/api": "http://127.0.0.1:" + api.address().port },
  },
});
await server.listen();
const base = "http://127.0.0.1:" + server.httpServer.address().port;
const preview = base + "/design-lab/landing/";
const browser = await chromium.launch({
  channel: "chromium",
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
const report = {
  browser: browser.version(),
  mode: "Synthetic Chromium, local in-memory API",
  viewports: [],
  passed: [],
};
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
async function open(page) {
  await page.goto(preview);
  await page.locator(".uj-opening h1").waitFor();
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
    for (const el of document.querySelectorAll(".uj :is(a,button)")) {
      const b = el.getBoundingClientRect();
      if (b.width && b.height && (b.width < 43.99 || b.height < 43.99))
        bad.push(el.textContent || el.ariaLabel);
    }
    return bad;
  });
  assert.deepEqual(errors, []);
}
try {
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
      await open(page);
      assert.deepEqual(
        await page
          .locator("main section")
          .evaluateAll((els) => els.map((e) => e.id)),
        chapters,
      );
      if (width === 390 || width === 430) {
        const train = page.locator(".uj-transit-train");
        const atRest = await train.evaluate(
          (el) => getComputedStyle(el).transform,
        );
        await page.evaluate(() => window.scrollTo(0, 180));
        if (width === 390) {
          await page.waitForFunction(
            () =>
              document.querySelector(".uj-transit-train").getCTM().e !==
              document.querySelector(".uj-transit-train").parentElement.getCTM()
                .e,
          );
        } else {
          await page.waitForSelector('.uj[data-landing-gsap="reduced"]');
          assert.equal(
            await train.evaluate((el) => getComputedStyle(el).transform),
            atRest,
          );
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForFunction(() => window.scrollY === 0);
      }
      for (const id of chapters) {
        if (id !== "pembuka") await jump(page, id);
        await dimensions(page);
        if (width === 390 || width === 1440) {
          if (id === "pembuka")
            assert.ok(await page.locator(".uj-transit-art").isVisible());
          else
            await page
              .locator("#" + id + " .uj-picture img")
              .first()
              .evaluate((img) => img.decode());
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
      const mapLink = page.getByRole("link", {
        name: "Jelajahi peta Jakarta",
      });
      assert.ok(
        await mapLink.evaluate((link) => {
          const box = link.getBoundingClientRect();
          return box.left >= 0 && box.right <= innerWidth;
        }),
      );
      await mapLink.focus();
      await page.keyboard.press("Enter");
      await page.waitForURL("**/#dunia");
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
      await button(page, "Periksa Monas").click();
      await active(page, ".uj-mission-state h3");
      await button(page, "Daun palma").click();
      assert.match(
        await page.locator(".uj-mission-state").textContent(),
        /Itu lidah api/,
      );
      await button(page, "Ulangi misi").click();
      await active(page, ".uj-mission-state button");
      await button(page, "Periksa Monas").click();
      await button(page, "Lidah api").click();
      assert.match(
        await page.locator(".uj-mission-state").textContent(),
        /Tepat/,
      );
      await button(page, "Ulangi misi").click();
      await page.getByRole("link", { name: "Lewati misi" }).click();
      assert.equal(new URL(page.url()).hash, "#jalur");
      await page.locator(".uj-paths button").last().click();
      assert.match(
        await page.locator(".uj-path-detail").textContent(),
        /verifikasi lapangan/,
      );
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
    "Seven chapter jumps, opening city-map link, hotspots, answers, replay, skip, format availability, journal, keyboard/focus, reduced motion and 44px controls at five sizes",
  );

  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await open(page);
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
  await open(page);
  report.passed.push(
    "Install capability event, about dialog, history destination and primary CTA contrast",
  );
  await menu(page).click();
  await button(page.locator(".uj-menu"), "Gabung dengan kode").click();
  await page.getByTestId("join-room-modal").waitFor();
  await active(page, "#cat-join-code");
  await page.locator("#cat-join-code").fill("RB-ABSENT");
  await page.getByTestId("join-modal-submit").click();
  await page.getByTestId("join-modal-alert").waitFor();
  await page.keyboard.press("Escape");
  await active(page, ".uj-menu-toggle");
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
  await button(page, "Main Grup").click();
  const code = (await page.getByTestId("lobby-room-code").innerText()).trim();
  await open(page);
  await page.locator(".uj-resume a").click();
  await page.getByTestId("lobby-invite-card").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("room"), code);
  const guest = await browser.newPage({
    viewport: { width: 320, height: 640 },
  });
  await open(guest);
  await menu(guest).click();
  await button(guest.locator(".uj-menu"), "Gabung dengan kode").click();
  await guest.locator("#cat-join-code").fill(code);
  await guest.getByTestId("join-modal-submit").click();
  await guest.getByTestId("lobby-room-code").waitFor();
  assert.equal(
    (await guest.getByTestId("lobby-room-code").innerText()).trim(),
    code,
  );
  await open(page);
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
  await button(page, "Periksa Monas").click();
  await button(page, "Lidah api").click();
  assert.match(
    await page.locator(".uj-mission-state").textContent(),
    /semangat perjuangan/,
  );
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
  // Exercise the same unmount used on real pagehide without destroying the JS realm.
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: false }),
    ),
  );
  assert.equal(await page.locator(".uj").count(), 0);
  assert.equal(
    await page.evaluate(async () => {
      const entry = performance
        .getEntriesByType("resource")
        .find((e) => /gsap_ScrollTrigger.*\.js/.test(e.name));
      if (!entry) throw Error("ScrollTrigger module missing");
      const { ScrollTrigger } = await import(entry.name);
      return ScrollTrigger.getAll().length;
    }),
    0,
  );
  const excluded =
    /urban-journey|design-lab\/landing|opening-jakarta|jakarta-diorama|workshop-book|memory-terminal/;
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
  report.passed.push(
    "Motion unmount and public manifest, sourcemaps, worker isolation",
  );
  console.log(JSON.stringify(report, null, 2));
  await writeFile(
    join(output, "journeys.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
} finally {
  await browser.close();
  await server.close();
  await new Promise((resolve) => api.close(resolve));
}
