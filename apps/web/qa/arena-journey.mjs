import assert from "node:assert/strict";
import { join } from "node:path";
import { contrastRatio } from "./contrast.mjs";
import { guardChooser } from "./profile.mjs";

const catalog = "/api/rulebooks/catalog";
const claimIds = ["official-rediscover-blok-m", "official-jakarta-edition"];
const seekIds = ["official-jakarta-compact-seek", "official-jakarta-wide-seek"];

export function titleTypography(heading) {
  return heading.evaluate(element => {
    const { fontFamily, fontSize, fontWeight, fontStyle, lineHeight, letterSpacing, color } = getComputedStyle(element);
    return { fontFamily, fontSize, fontWeight, fontStyle, lineHeight, letterSpacing, color };
  });
}

export async function assertPageTitle(container, typography, nextContent) {
  const heading = container.getByRole("heading", { level: 1 });
  await heading.waitFor();
  await heading.evaluate(async () => { await document.fonts.ready; });
  assert.equal(await heading.count(), 1);
  const [titleBox, containerBox, contentBox] = await Promise.all([
    heading.boundingBox(), container.boundingBox(), nextContent.boundingBox(),
  ]);
  assert.ok(titleBox && containerBox && contentBox);
  assert.ok(Math.abs(titleBox.x - containerBox.x) <= 1, "Title aligns with the content column");
  assert.ok(Math.abs(titleBox.y - containerBox.y) <= 1, "Title starts at the top of the content column");
  assert.ok(titleBox.y + titleBox.height <= contentBox.y, "Title precedes the page content");
  assert.deepEqual(await titleTypography(heading), typography);
  assert.ok(await heading.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

async function exerciseStandardPageHeaders(page, origin, results, width, typography) {
  const communityName = "Komunitas Penjelajah Sudut Kota dan Koridor TransportasiJakartaBandungSurabaya";
  await page.route("**/api/rulebooks/communities/qa-page-header", route => route.fulfill({
    json: { community: { name: communityName, description: "Jelajah rutin setiap akhir pekan." }, editions: [] },
  }));

  for (const [href, title, containerSelector, contentSelector] of [
    ["/komunitas/qa-page-header", communityName, ".community-page", ".community-profile"],
    ["/catalog?preview=qa-private-edition", "Pratinjau privat lokal", ".cat-detail", ".cat-actions"],
    ["/?field-test=1", "Undangan Uji Lapangan", ".field-test-invite", "[data-invite-error]"],
    ["/?play=rulebook-seek&room=RB-MISSING", "Undangan Ruang", ".player-lobby", ".player-lobby-frame"],
    ["/?recaps=1", "Riwayat pertandingan", ".recap-shell", 'p:text-is("Pertandingan yang kamu selesaikan akan muncul di sini.")'],
    ["/?shared=SR-000000000000", "Ringkasan komunitas", ".recap-shell", ".recap-panel"],
    ["/?play=rulebook-studio", "Studio Kreator", ".studio-shell", '[data-testid="studio-auth-gate"]'],
  ]) {
    await page.goto(origin + href);
    const container = page.locator(containerSelector).first();
    await container.getByRole("heading", { name: title, level: 1, exact: true }).waitFor();
    const content = container.locator(contentSelector).first();
    await content.waitFor();
    await assertPageTitle(container, typography, content);

    if (href === "/komunitas/qa-page-header" && width <= 390) {
      const titleBox = await container.getByRole("heading", { level: 1 }).boundingBox();
      const backBox = await container.getByRole("link", { name: "‹ Katalog" }).boundingBox();
      assert.ok(backBox.y >= titleBox.y + titleBox.height, "Long titles wrap the action below the heading");
      await page.screenshot({ path: join(results, `page-header-community-${width}.png`) });
    }
  }

  await page.route("**/api/rulebooks/communities/qa-header-title-only", route => route.fulfill({
    json: { community: { name: "Komunitas Tanpa Profil" }, editions: [] },
  }));
  await page.goto(origin + "/komunitas/qa-header-title-only");
  const titleOnlyPage = page.locator(".community-page");
  await titleOnlyPage.getByRole("heading", { name: "Komunitas Tanpa Profil", level: 1 }).waitFor();
  await assertPageTitle(titleOnlyPage, typography, titleOnlyPage.locator(".community-editions"));
  assert.equal(await titleOnlyPage.locator(".community-profile").count(), 0, "A title-only profile has no empty card");

  if (width === 390) {
    for (const [legacyHref, expectedPath, expectedParams] of [
      ["/?play=rulebook-seek", "/catalog", { format: "hide-and-seek" }],
      ["/?play=rulebook-claim", "/catalog", { format: "claim-the-city" }],
      ["/?play=rulebook-seek&room=&resume=1", "/catalog", { format: "hide-and-seek" }],
      ["/?play=rulebook-seek&pack=official-jakarta-compact-seek&launch=1", "/catalog", { edition: "official-jakarta-compact-seek" }],
      ["/?edition=official-jakarta-compact-seek&version=1", "/catalog", { edition: "official-jakarta-compact-seek", version: "1" }],
      ["/catalog/", "/catalog", {}],
    ]) {
      await page.goto(origin + legacyHref);
      await page.waitForFunction((path) => location.pathname === path, expectedPath);
      const current = new URL(page.url());
      assert.equal(current.pathname, expectedPath, `Expected ${legacyHref} to normalize to ${expectedPath}`);
      assert.equal(current.searchParams.has("play"), false, `Expected play param stripped for ${legacyHref}`);
      assert.equal(current.searchParams.has("launch"), false, `Expected launch param stripped for ${legacyHref}`);
      assert.equal(current.searchParams.has("resume"), false, `Expected resume param stripped for ${legacyHref}`);
      for (const [key, value] of Object.entries(expectedParams)) {
        assert.equal(current.searchParams.get(key), value, `Expected ${key}=${value} for ${legacyHref}`);
      }
      if (!expectedParams.edition) {
        await page.getByRole("heading", { name: "Arena", level: 1, exact: true }).waitFor();
      } else {
        await page.locator(".cat-detail").waitFor();
      }
    }

    await page.goto(origin + "/?play=claim-tabletop");
    await page.getByTestId("claim-tabletop-invalid").getByRole("alert").waitFor();
    await page.getByTestId("claim-tabletop-invalid").getByRole("button", { name: "Kembali ke Arena" }).click();
    await page.getByRole("heading", { name: "Arena", level: 1, exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/catalog");
  }
}

export async function exerciseArenaJourney(browser, origin, results) {
  for (const width of [320, 361, 390, 430, 1100]) {
    const mobile = width < 701;
    const context = await browser.newContext({
      viewport: { width, height: width === 320 ? 640 : 844 },
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    try {
      const traffic = await guardChooser(context);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      let fail = false;
      let resolveCatalog;
      const firstCatalog = new Promise(resolve => { resolveCatalog = resolve; });
      let firstLoad = true;
      let removed;
      let hideJakarta = false;
      await page.route(`**${catalog}`, async route => {
        if (route.request().method() !== "GET") return route.continue();
        const removedEdition = removed;
        if (firstLoad) {
          firstLoad = false;
          await firstCatalog;
        }
        if (fail) return route.fulfill({ status: 503, json: { error: "fixture-offline" } });
        const response = await route.fetch();
        const data = await response.json();
        const seek = data.editions.find(edition => edition.packId === seekIds[0]);
        const claim = data.editions.find(edition => edition.packId === claimIds[0]);
        assert.ok(seek && claim, "Expected official published editions in local runtime fixture");
        const community = Array.from({ length: 27 }, (_, index) => ({
          ...seek,
          packId: `qa-seek-${index}`,
          isOfficial: false,
          title: `Rute Pasar ${index + 1}`,
          cityLabel: "Tangerang",
          byline: "Rute Sabtu",
          version: 1,
        })).filter(edition => edition.packId !== removedEdition);
        community.push({ ...claim, packId: "qa-claim-bandung", isOfficial: false, title: "Jelajah Braga", cityLabel: "Bandung", byline: "Rute Minggu" });
        const lineup = data.editions.filter(edition => edition.isOfficial && (!hideJakarta || edition.packId !== claimIds[1]));
        return route.fulfill({ response, json: { ...data, editions: [...lineup, ...community] } });
      });

      const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      const appBar = page.getByRole("banner");
      const studio = appBar.getByRole("button", { name: "Studio Kreator" });
      const signInButton = appBar.getByRole("button", { name: "Masuk", exact: true });
      const official = page.getByRole("region", { name: "Edisi resmi" });
      const community = page.getByRole("region", { name: "Edisi komunitas", exact: true });
      const action = page.getByRole("article", { name: "Edisi terpilih" });
      const assertCover = async (id, asset) => {
        const row = official.locator(`[data-pack-id="${id}"]`);
        await row.press("Enter");
        await official.locator(`[data-pack-id="${id}"][aria-pressed="true"]`).waitFor();
        const image = action.locator("img");
        assert.match(await image.getAttribute("src"), asset);
        await image.evaluate(el => el.decode());
        assert.ok(await noOverflow(), `Arena overflows at ${width}px`);
      };
      await page.goto(`${origin}/catalog?view=community`);
      await page.getByText("Memuat edisi…", { exact: true }).waitFor();
      resolveCatalog();
      await page.getByText("1–12 dari 28 edisi").waitFor();
      assert.ok(await signInButton.isVisible(), "Community edition browsing keeps sign-in in the app bar");
      assert.equal(await studio.count(), 0);
      await page.getByRole("link", { name: /Kembali ke Arena/ }).press("Enter");
      await official.locator(`[data-pack-id="${seekIds[0]}"]`).waitFor();
      const arenaTypography = await titleTypography(page.getByRole("heading", { name: "Arena", exact: true, level: 1 }));
      assert.ok(await studio.isVisible(), "Arena puts Studio Kreator in the app bar");
      assert.ok(await signInButton.isVisible(), "Arena puts sign-in in the app bar");
      assert.ok(await page.getByRole("main").getByRole("button", { name: "Gabung Ruang" }).isVisible());
      let previousRight = 0;
      for (const control of [appBar.getByRole("link", { name: "Kelana Ria" }), studio, signInButton,
        appBar.getByRole("button", { name: "Tentang" })]) {
        const bounds = await control.boundingBox();
        assert.ok(bounds && bounds.width >= 44 && bounds.height >= 44 && bounds.x >= previousRight &&
          bounds.x + bounds.width <= width, `App bar actions fit without overlap at ${width}px`);
        previousRight = bounds.x + bounds.width;
      }
      await studio.press("Enter");
      const studioSignIn = page.getByTestId("auth-modal");
      await studioSignIn.getByText(/menyimpan draf, publikasi, dan pendapatan kreator/).waitFor();
      await page.keyboard.press("Escape");
      await studioSignIn.waitFor({ state: "hidden" });
      assert.ok(await studio.evaluate(button => button === document.activeElement));
      if (width === 390) await page.screenshot({ path: join(results, "arena-app-bar-390.png") });
      await assertCover(seekIds[0], /jakarta-selatan-starter/);
      assert.ok(await contrastRatio(action.locator(".arena-nameplate")) >= 4.5);
      assert.ok(await contrastRatio(action.getByRole("button", { name: "Buat ruang gratis" })) >= 4.5);
      assert.ok(await contrastRatio(official.locator("[aria-pressed=true]")) >= 4.5);
      await assertCover(seekIds[1], /jakarta-transit-hunt-wide/);
      await page.getByRole("button", { name: "Claim the City", exact: true }).press("Enter");
      await community.locator('[data-pack-id="qa-claim-bandung"]').waitFor();
      assert.equal(await official.getByRole("button").count(), 2);
      assert.equal(await community.locator("li").count(), 1);
      await assertCover(claimIds[0], /rediscover-blok-m/);
      await action.getByRole("button", { name: "Buat ruang gratis" }).press("Enter");
      const signIn = page.getByTestId("auth-modal");
      await signIn.waitFor();
      await page.keyboard.press("Escape");
      await signIn.waitFor({ state: "hidden" });
      await assertCover(claimIds[1], /jakarta-edition/);

      for (const [id, result, policy] of [
        [claimIds[0], "Landmark dikuasai!", /dilindungi selama 5 menit/],
        [claimIds[1], "Klaim permanen", /sampai permainan selesai/],
      ]) {
        await official.locator(`[data-pack-id="${id}"]`).press("Enter");
        await action.getByRole("link", { name: "Detail edisi" }).click();
        const detail = page.getByRole("article", { name: "Detail edisi" });
        const guide = detail.getByRole("region", { name: "Cara bermain" });
        const toggle = guide.getByRole("button", { name: "Coba Panduan" });
        const play = detail.getByRole("button", { name: "Buat ruang gratis" });
        await play.waitFor();
        await assertPageTitle(detail, arenaTypography, detail.locator(".arena-detail-hero"));
        if (width === 390 && id === claimIds[0]) {
          await page.screenshot({ path: join(results, "page-header-edition-390.png") });
        }
        assert.ok(await signInButton.isVisible(), "Edition details keep sign-in in the app bar");
        assert.equal(await detail.locator("#edition-action").evaluate((node) =>
          Boolean(node.compareDocumentPosition(document.querySelector("#edition-how-to")) & Node.DOCUMENT_POSITION_FOLLOWING)), true);
        assert.equal(await detail.getByRole("button", { name: /Studio Kreator|Tabletop Privat/ }).count(), 0);

        await toggle.press("Enter");
        const practice = page.getByTestId("edition-practice");
        await practice.getByRole("button", { name: "Pilih landmark latihan" }).click();
        await practice.getByRole("button", { name: "Check-in latihan" }).click();
        assert.match(await practice.getByRole("alert").innerText(), /masih terlalu jauh/);
        await practice.getByRole("button", { name: "Dekati titik latihan" }).click();
        await practice.getByRole("button", { name: "Check-in latihan" }).click();
        await practice.getByRole("button", { name: "Tiga arah" }).click();
        await practice.getByRole("button", { name: "Kirim jawaban" }).click();
        assert.match(await practice.getByRole("alert").innerText(), /Hitung kembali/);
        await practice.getByRole("button", { name: "Dua arah" }).click();
        await practice.getByRole("button", { name: "Kirim jawaban" }).click();
        await practice.getByRole("heading", { name: result, exact: true }).waitFor();
        assert.match(await practice.innerText(), policy);
        assert.ok(await noOverflow(), `Practice overflows at ${width}px`);
        if (width === 390) await page.screenshot({ path: join(results, `arena-practice-${id}.png`), fullPage: true });
        await practice.getByRole("button", { name: "Ulangi latihan" }).click();
        await practice.getByRole("heading", { name: "Pilih landmark" }).waitFor();
        await page.keyboard.press("Escape");
        await toggle.waitFor();
        assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
        await detail.getByRole("link", { name: "‹ Arena", exact: true }).click();
        await page.waitForFunction(packId => document.activeElement?.getAttribute("data-pack-id") === packId, id);
        await official.locator(`[data-pack-id="${id}"][aria-pressed="true"]`).waitFor();
      }

      if (width === 390) {
        hideJakarta = true;
        await page.reload();
        await official.locator(`[data-pack-id="${claimIds[0]}"]`).waitFor();
        await official.locator(`[data-pack-id="${claimIds[1]}"]`).waitFor({ state: "detached" });
        assert.equal(await official.getByRole("button").count(), 1, "Artwork must not publish an edition");
      }

      await page.getByRole("button", { name: "Hide & Seek", exact: true }).press("Enter");
      await community.locator("li").nth(2).waitFor();
      assert.equal(await community.locator("li").count(), 3);
      const browse = page.getByRole("link", { name: /Jelajahi edisi komunitas/ });
      await browse.press("Enter");
      await page.waitForURL(url => url.searchParams.get("view") === "community" && url.searchParams.get("format") === "hide-and-seek");
      await page.getByRole("heading", { name: "Edisi komunitas", level: 1 }).waitFor();
      const search = page.getByRole("searchbox", { name: "Cari edisi" });
      const mode = page.getByRole("combobox", { name: "Mode", exact: true });
      const area = page.getByRole("combobox", { name: "Area", exact: true });
      const list = page.getByRole("region", { name: "Hasil edisi komunitas" });
      const rows = () => list.locator(".arena-row");
      assert.equal(await mode.inputValue(), "hide-and-seek");
      await page.getByText("1–12 dari 27 edisi").waitFor();
      assert.equal(await rows().count(), 12);
      await assertPageTitle(page.locator("#setup"), arenaTypography, page.locator(".community-browser"));
      await search.fill("Tidak ditemukan");
      await page.getByText("0 edisi ditemukan").waitFor();
      await search.fill("Rute Pasar 27");
      await page.getByText("1 dari 1 edisi").waitFor();
      await search.fill("Tangerang");
      await page.getByText("1–12 dari 27 edisi").waitFor();
      await search.fill("Rute Sabtu");
      await area.selectOption("Tangerang");
      await page.getByRole("button", { name: "Berikutnya" }).click();
      await page.getByRole("button", { name: "Berikutnya" }).click();
      await page.getByText("25–27 dari 27 edisi").waitFor();
      assert.ok(await contrastRatio(search) >= 4.5);
      assert.ok(await contrastRatio(mode) >= 4.5);
      assert.equal(await rows().count(), 3);
      assert.equal(await page.getByRole("button", { name: "Berikutnya" }).isDisabled(), true);

      const row = list.locator('[data-pack-id="qa-seek-25"]');
      await row.evaluate(el => el.scrollIntoView({ block: "center" }));
      const before = await page.evaluate(() => scrollY);
      const preview = page.getByRole("dialog", { name: "Pratinjau edisi" });
      await row.press("Enter");
      if (mobile) {
        await preview.waitFor();
        assert.ok(await preview.evaluate(el => el.scrollWidth <= el.clientWidth));
        await page.keyboard.press("Escape");
        await preview.waitFor({ state: "hidden" });
        assert.equal(await row.evaluate(el => el === document.activeElement), true);
        assert.equal(await page.evaluate(() => scrollY), before);
        await row.press("Enter");
        await preview.waitFor();
      } else {
        assert.equal(await preview.isVisible(), false);
        await action.getByRole("heading", { name: "Rute Pasar 26" }).waitFor();
      }
      assert.ok(await noOverflow(), `Community browser overflows at ${width}px`);
      await page.screenshot({ path: join(results, `arena-community-${width}.png`), fullPage: !mobile });
      await action.getByRole("link", { name: "Detail edisi" }).evaluate(link => link.focus({ preventScroll: true }));
      const scrollBeforeDetail = await page.evaluate(() => scrollY);
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "Rute Pasar 26", level: 1 }).waitFor();
      await page.waitForFunction(() => document.activeElement?.matches(".arena-detail h1"));
      await page.getByRole("link", { name: /Kembali ke edisi komunitas/ }).press("Enter");
      await page.waitForURL(url => url.searchParams.get("q") === "Rute Sabtu" && !url.searchParams.has("edition"));
      await row.waitFor({ state: "visible" });
      await page.waitForFunction(() => document.activeElement?.getAttribute("data-pack-id") === "qa-seek-25");
      const restoredScroll = await page.evaluate(top => ({
        actual: scrollY,
        expected: Math.min(top, document.scrollingElement.scrollHeight - innerHeight),
      }), scrollBeforeDetail);
      assert.equal(restoredScroll.actual, restoredScroll.expected);
      assert.equal(await row.getAttribute("aria-pressed"), "true");
      assert.equal(await search.inputValue(), "Rute Sabtu");
      assert.equal(await mode.inputValue(), "hide-and-seek");
      assert.equal(await area.inputValue(), "Tangerang");

      // Let the return refresh finish before withdrawing the edition on the next detail load.
      await list.getByText("Memuat edisi…", { exact: true }).waitFor({ state: "hidden" });
      await row.press("Enter");
      if (mobile) await preview.waitFor();
      removed = "qa-seek-25";
      await action.getByRole("link", { name: "Detail edisi" }).press("Enter");
      await page.getByText("Edisi sudah tidak tersedia.", { exact: false }).waitFor();
      await page.goBack();
      await page.getByText("Edisi sudah tidak tersedia. Pilih edisi lain dari hasil ini.").waitFor();
      assert.equal(await search.inputValue(), "Rute Sabtu");
      assert.equal(await area.inputValue(), "Tangerang");
      await page.getByText("25–26 dari 26 edisi").waitFor();

      fail = true;
      await page.reload();
      await page.getByText("Edisi gagal dimuat", { exact: true }).waitFor();
      assert.equal(await search.inputValue(), "Rute Sabtu");
      fail = false;
      await page.getByRole("button", { name: "Coba lagi" }).press("Enter");
      await page.getByText("Edisi gagal dimuat", { exact: true }).waitFor({ state: "detached" });
      assert.equal(await list.locator('[aria-current="page"]').innerText(), "3 dari 3");
      assert.equal(await search.inputValue(), "Rute Sabtu");
      assert.equal(await area.inputValue(), "Tangerang");

      assert.deepEqual(traffic.locationCalls, [], "Practice and browsing never invoke live location");
      assert.equal(traffic.requests.filter(request => request.method !== "GET").length, 0,
        "Practice and browsing never submit a live action");
      assert.deepEqual(errors, []);

      if (width === 390) {
        await page.goto(`${origin}/catalog?format=hide-and-seek&selected=${seekIds[0]}%403`);
        const create = action.getByRole("button", { name: "Buat ruang gratis" });
        await page.waitForFunction(() => {
          const button = document.querySelector('.arena-actions [data-cat-action="play"]');
          return button && !button.disabled;
        });
        await create.hover();
        assert.deepEqual(await create.evaluate(button => {
          const { backgroundColor, backgroundImage } = getComputedStyle(button);
          return [backgroundColor, backgroundImage];
        }), ["rgb(27, 92, 80)", "none"]);
        await create.click();
        const hostSignIn = page.getByTestId("auth-modal");
        await hostSignIn.getByText(/Masuk dengan email untuk membuat ruang/).waitFor();
        assert.equal(traffic.requests.filter(request => request.method === "POST").length, 0);
        await page.keyboard.press("Escape");
        await hostSignIn.waitFor({ state: "hidden" });
        assert.ok(await create.evaluate(button => button === document.activeElement));
        await create.click();
        await hostSignIn.locator("#auth-email-input").fill("arena-host@kelana.test");
        await hostSignIn.getByTestId("auth-send-otp").click();
        await hostSignIn.getByRole("button", { name: "Pakai kode" }).click();
        const [reply] = await Promise.all([
          page.waitForResponse(response => response.url().endsWith(catalog) && response.request().method() === "POST"),
          hostSignIn.getByTestId("auth-verify-otp").click(),
        ]);
        assert.equal(reply.ok(), true);
        assert.equal(reply.request().postDataJSON().edition, seekIds[0]);
        assert.equal(reply.request().postDataJSON().mode, "group");
        await page.waitForURL(url => url.searchParams.get("play") === "rulebook-seek" && url.searchParams.has("room"));
        const lobby = page.locator(".player-lobby");
        await assertPageTitle(lobby, arenaTypography, lobby.locator(".player-lobby-frame"));
        await page.screenshot({ path: join(results, "page-header-lobby-390.png") });
        await context.request.post(`${origin}/api/auth/logout`, { data: {} });
      }
      await exerciseStandardPageHeaders(page, origin, results, width, arenaTypography);
      // The final catalog header can render while its intercepted response is still being read.
      await page.unrouteAll({ behavior: "wait" });
    } catch (error) {
      await page.screenshot({ path: join(results, `arena-failure-${width}.png`), fullPage: true });
      throw new Error(`Arena journey failed at ${width}px on ${new URL(page.url()).pathname}${new URL(page.url()).search}`, { cause: error });
    } finally {
      await context.close();
    }
  }
}
