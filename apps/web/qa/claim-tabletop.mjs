import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { createClaimTeamTacticalDeck } from "../../api/dist/claim-engine/claim-team-tactical-deck.js";
import { createSoloServer } from "../../api/dist/index.js";
import { signInQaContext } from "./studio-navigation.mjs";

export async function verifyClaimTabletop(browser, staticDir, results) {
  const fixtures = new URL("../../../docs/qa/claim-tabletop/", import.meta.url);
  const [draft, routes, challenges] = await Promise.all(["draft", "routes", "challenges"].map(async name =>
    JSON.parse(await readFile(new URL(`${name}.json`, fixtures), "utf8"))));
  const { packId, version } = draft.pack.meta;
  const [garden] = draft.pack.geography.landmarks;
  garden.challenge.effortMinutes = 7;
  // Short synthetic routes and outcomes let the browser exercise the 60-second overlap at 4×.
  const rewardStops = [7, 7, 3].map((effortMinutes, index) => ({
    ...garden, id: `reward-${index}`, name: `Pos Hadiah ${index + 1}`,
    latitude: garden.latitude + (index + 1) * 0.00002,
    challenge: { ...garden.challenge, effortMinutes },
  }));
  draft.pack.geography.landmarks.push(...rewardStops);
  for (const stop of rewardStops) {
    routes.push({ from: garden.id, to: stop.id, path: [garden, stop].map(({ latitude, longitude }) => ({ latitude, longitude })) });
    challenges.push({ landmarkId: stop.id, durationMs: 4_000, successProbability: 1 });
  }
  const directory = await mkdtemp(join(tmpdir(), "kelana-tabletop-"));
  const databasePath = join(directory, "tabletop.sqlite");
  const contexts = [];
  let clock = 1_800_000_000_000;
  let port = 0;
  let server;
  async function startServer() {
    server = createSoloServer({
      databasePath, staticDir, now: () => clock, allowSandboxAuthOtp: true,
    });
    await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
    port = server.address().port;
  }
  async function stopServer() {
    if (!server) return;
    const running = server;
    server = undefined;
    await new Promise(resolve => running.close(resolve));
  }
  try {
    await startServer();
    const origin = `http://127.0.0.1:${port}`;
    const invitation = `${origin}/?play=claim-tabletop&pack=${packId}&version=${version}`;
    async function actor(name, viewport, reducedMotion = "no-preference") {
      const context = await browser.newContext({ viewport, reducedMotion, serviceWorkers: "block" });
      contexts.push(context);
      const { user } = await signInQaContext(context, origin, `tabletop-${name}@kelana.test`);
      const page = await context.newPage();
      const send = async (type, fields = {}, expected = 200) => {
        const response = await context.request.post(`${origin}/api/rulebooks`, {
          data: { type, packId, version, roomMode: "competitive-tabletop", ...fields },
        });
        const data = await response.json();
        assert.equal(response.status(), expected, JSON.stringify(data));
        return data;
      };
      return { context, page, user, send };
    }
    const east = await actor("east", { width: 1280, height: 900 });
    const west = await actor("west", { width: 320, height: 640 }, "reduce");
    const member = await actor("member", { width: 390, height: 844 });
    const outsider = await actor("outsider", { width: 390, height: 844 });
    let quotaExhausted = false;
    const fixtureTile = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN49/A0AAVbApvGu9c0AAAAAElFTkSuQmCC", "base64");
    await west.page.route("**/api/map/config", route => route.fulfill({ json: {
      mode: "geoapify-vector", styleUrl: "/tabletop-quota-style.json", attribution: "Synthetic",
      mapLibreLicenseUrl: "/licenses/maplibre-gl.txt",
    } }));
    await west.page.route("**/tabletop-quota-style.json", route => route.fulfill({ json: {
      version: 8,
      sources: { fixture: { type: "raster", tileSize: 256, tiles: [`${origin}/tabletop-test-tile/{z}/{x}/{y}.png`] } },
      layers: [{ id: "fixture", type: "raster", source: "fixture" }],
    } }));
    await west.page.route("**/tabletop-test-tile/**", route => quotaExhausted
      ? route.fulfill({ status: 429, json: { error: "map-quota-exhausted" } })
      : route.fulfill({ contentType: "image/png", body: fixtureTile }));
    const click = (page, name) => page.getByRole("button", { name, exact: true }).click();
    const fit = async page => assert.ok(await page.evaluate(() =>
      document.documentElement.scrollWidth <= window.innerWidth), `Overflow at ${page.viewportSize().width}px`);
    const place = (page, name) => page.getByRole("button", { name: new RegExp(`^${name} ·?|^${name} `) })
      .and(page.locator(".tabletop-landmarks button")).click();
    const advance = gameMs => { clock += Math.ceil(gameMs / 4); };
    const cards = page => page.getByRole("button", { name: /^Kartu(?: \(\d+\))?$/ }).click();
    const offer = (page, name) => page.getByRole("region", { name: `Hadiah ${name}` });
    const chooseCard = (panel, index) => panel.getByLabel("Kartu yang ditawarkan", { exact: true }).getByRole("button").nth(index).click();
    const inventory = page => page.getByRole("list", { name: "Inventaris tim" }).getByRole("listitem");
    async function walkTo(person, name) {
      await place(person.page, name);
      await click(person.page, "Jalan ke sini");
      await person.page.getByText(`Berjalan ke ${name}.`, { exact: true }).waitFor();
      const { match, tabletop } = await person.send("read-claim-team-match");
      advance(tabletop.movement.travel.arrivesAt - match.now);
      await person.page.getByText(`Tim berada di ${name}.`, { exact: true }).waitFor();
    }
    async function shortSuccess(person, stop) {
      await walkTo(person, stop.name);
      await click(person.page, "Mulai tantangan");
      await person.page.getByText(`Tantangan virtual di ${stop.name} sedang berlangsung.`, { exact: true }).waitFor();
      advance(4_000);
      await person.page.getByText(`Penemuan terakhir · ${stop.name} · Klaim diperoleh.`, { exact: false }).waitFor();
    }

    await east.page.goto(`${origin}/?play=rulebook-studio`);
    await click(east.page, "Buat Game");
    await east.page.locator('[data-format="claim-the-city"]').click();
    await east.page.getByLabel("Alat Lanjutan").click();
    await east.page.getByRole("menuitem", { name: "Impor JSON" }).click();
    await east.page.getByLabel("JSON Bundel").fill(JSON.stringify(draft));
    await click(east.page, "Impor & Validasi JSON");
    await east.page.getByRole("heading", { name: "Competitive Tabletop", exact: true }).waitFor();
    assert.equal(await east.page.getByLabel("Tautan undangan").inputValue(), invitation);
    await east.page.getByLabel("Mode uji privat").selectOption("sandbox");
    assert.equal(await east.page.getByLabel("Tautan undangan").inputValue(), invitation.replace("claim-tabletop", "claim-sandbox"));
    await east.page.getByLabel("Mode uji privat").selectOption("competitive-tabletop");
    await east.page.getByText("Siapkan ruang privat", { exact: true }).click();
    await fit(east.page);
    await east.page.setViewportSize({ width: 390, height: 844 });
    await fit(east.page);
    assert.equal(await east.page.getByLabel("Kecepatan tetap").inputValue(), "2");
    await east.page.getByLabel("Kecepatan tetap").selectOption("4");
    await east.page.getByRole("group", { name: "Tim Barat" }).getByLabel("ID akun kapten").fill(west.user.userId);
    await east.page.getByRole("group", { name: "Tim Timur" }).getByLabel("ID anggota lain").fill(member.user.userId);
    await east.page.getByLabel("Rute jalan yang telah disiapkan").fill("[]");
    await click(east.page, "Bekukan draf dan buat lobi");
    await east.page.getByRole("alert").getByText(/memerlukan rute/).waitFor();
    await east.page.getByLabel("Rute jalan yang telah disiapkan").fill(JSON.stringify(routes));
    await east.page.getByLabel("Parameter tantangan per landmark").fill(JSON.stringify(challenges));
    await Promise.all([
      east.page.waitForURL(invitation),
      click(east.page, "Bekukan draf dan buat lobi"),
    ]);

    await west.page.goto(invitation);
    await member.page.goto(invitation);
    await outsider.page.goto(invitation);
    await outsider.page.getByRole("alert").getByText(/Ruang belum tersedia/).waitFor();
    await outsider.send("read-claim-team-lobby", {}, 404);
    await member.page.getByText("Anggota · hanya lihat", { exact: false }).waitFor();
    assert.equal(await member.page.getByRole("button", { name: "Tim siap" }).count(), 0);
    await member.page.getByText("Susunan tim", { exact: true }).click();
    await member.page.getByText(`Kapten · ${east.user.userId}`, { exact: true }).waitFor();
    assert.equal(await member.page.getByText(`Kapten · ${west.user.userId}`, { exact: true }).count(), 0);
    const westLobby = await west.send("read-claim-team-lobby");
    assert.deepEqual(westLobby.lobby.roster.map(team => team.teamId), ["west"]);
    await click(east.page, "Tim siap");
    await click(west.page, "Tim siap");
    await click(east.page, "Mulai pertandingan");
    await east.page.getByTestId("tabletop-map").locator("canvas").waitFor();
    const canvas = await east.page.getByTestId("tabletop-map").locator("canvas").elementHandle();
    seedDeck(databasePath, packId, "a");
    await click(east.page, "Skor");
    const standings = east.page.getByRole("list", { name: "Klasemen tim" });
    await standings.getByText("Tim kamu", { exact: true }).waitFor();
    assert.deepEqual(await standings.locator("[data-rank]").evaluateAll(rows => rows.map(row => row.dataset.rank)), ["1", "1"]);
    await click(east.page, "Peta");
    assert.equal(await canvas.evaluate(node => node.isConnected), true);
    const westMap = west.page.getByTestId("tabletop-map");
    await westMap.and(west.page.locator('[data-map-ready="true"]')).waitFor();
    quotaExhausted = true;
    const tileDenied = west.page.waitForResponse(response =>
      response.status() === 429 && response.url().includes("/tabletop-test-tile/"));
    await westMap.locator(".maplibregl-ctrl-zoom-in").click();
    await tileDenied;
    await west.page.getByText(/Peta belum dapat dibuka/).waitFor();
    const mapPin = east.page.getByTestId("tabletop-map").getByRole("button", { name: /Taman Uji Pusat/ });
    await mapPin.focus();
    await mapPin.press("Enter");
    const eastPlace = east.page.getByRole("region", { name: garden.name, exact: true });
    await eastPlace.getByRole("heading", { name: garden.name }).and(east.page.locator(":focus")).waitFor();
    await eastPlace.getByRole("button", { name: "Tutup detail landmark" }).press("Escape");
    await eastPlace.waitFor({ state: "hidden" });
    assert.ok(await mapPin.evaluate(node => document.activeElement === node));
    assert.equal(await canvas.evaluate(node => node.isConnected), true);
    await fit(west.page);
    await fit(east.page);
    assert.equal(await west.page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches), true);
    await outsider.send("read-claim-team-match", {}, 404);
    await member.send("claim-team-match-action", { action: { type: "start", landmarkId: "garden", actionId: "read-only" } }, 403);

    await place(west.page, "Taman Uji Pusat");
    await click(west.page, "Jalan ke sini");
    await west.page.getByText("Berjalan ke Taman Uji Pusat.", { exact: true }).waitFor();
    assert.equal(await west.page.getByRole("button", { name: "Mulai tantangan" }).count(), 0);
    advance(45_000);
    await place(west.page, "Menara Uji Timur");
    await click(west.page, "Ubah tujuan");
    await west.page.getByText("Berjalan ke Menara Uji Timur.", { exact: true }).waitFor();
    await click(west.page, "Batalkan perjalanan");
    await west.page.getByText("Tim berada di antara landmark.", { exact: true }).waitFor();
    await place(west.page, "Taman Uji Pusat");
    await click(west.page, "Jalan ke sini");
    await west.page.getByText("Berjalan ke Taman Uji Pusat.", { exact: true }).waitFor();
    const { match, tabletop } = await west.send("read-claim-team-match");
    advance(tabletop.movement.travel.arrivesAt - match.now + 4);
    await west.page.getByText("Tim berada di Taman Uji Pusat.", { exact: true }).waitFor();
    await place(east.page, "Taman Uji Pusat");
    await click(east.page, "Mulai tantangan");
    await click(west.page, "Mulai tantangan");
    await east.page.getByText(/Tantangan virtual di Taman Uji Pusat sedang berlangsung/).waitFor();
    await west.page.getByText(/Tantangan virtual di Taman Uji Pusat sedang berlangsung/).waitFor();
    const eastAttempt = (await east.send("read-claim-team-match")).match.attempt;
    assert.deepEqual(eastAttempt.steps, []);
    await cards(west.page);
    await click(west.page, "Lihat tantangan");
    const westPlace = west.page.getByRole("region", { name: garden.name, exact: true });
    await westPlace.getByRole("heading", { name: "Tantangan virtual" }).waitFor();
    assert.equal(await westPlace.getByText(garden.challenge.learningExplanation, { exact: true }).count(), 0);
    await west.page.screenshot({ path: join(results, "claim-tabletop-mission-320.png"), fullPage: true });
    const abandon = westPlace.getByRole("button", { name: "Hentikan tantangan" });
    await abandon.press("Enter");
    await westPlace.getByText(/20 menit/).and(west.page.locator(":focus")).waitFor();
    await westPlace.getByRole("button", { name: "Tetap lanjutkan tantangan" }).press("Enter");
    await abandon.and(west.page.locator(":focus")).waitFor();
    await click(westPlace, "Tutup detail landmark");
    assert.equal((await west.send("read-claim-team-match")).match.attempt.landmarkId, garden.id);
    await member.page.getByRole("button", { name: "Lihat tantangan" }).click();
    assert.equal(await member.page.getByRole("button", { name: "Hentikan tantangan" }).count(), 0);
    assert.doesNotMatch(await west.page.locator(".claim-tabletop").innerText(), /synthetic-answer|Pertanyaan draf/);
    await stopServer();
    advance(5_000);
    await startServer();
    await west.page.reload();
    await west.page.getByText(/Tantangan virtual di Taman Uji Pusat sedang berlangsung/).waitFor();
    assert.deepEqual((await east.send("read-claim-team-match")).match.attempt, eastAttempt);
    advance(55_000);
    await east.page.getByText(/Penemuan terakhir · Taman Uji Pusat · Klaim diperoleh/).waitFor();
    await click(east.page, "Lihat penemuan terakhir");
    await eastPlace.getByText(garden.challenge.learningExplanation, { exact: true }).waitFor();
    await east.page.screenshot({ path: join(results, "claim-tabletop-discovery-390.png"), fullPage: true });
    await west.page.getByRole("button", { name: "Ikut antrean" }).waitFor();
    await cards(west.page);
    const westOffer = offer(west.page, garden.name);
    await westOffer.waitFor();
    assert.ok(await westOffer.getByLabel("Kartu yang ditawarkan").locator(".tabletop-card-kind").count() > 0);
    assert.equal(await westOffer.locator("[data-game-motion]").count(), 0);
    const queueButton = await west.page.getByRole("button", { name: "Ikut antrean" }).boundingBox();
    const rewardPanel = await westOffer.boundingBox();
    assert.ok(queueButton.height >= 44 && queueButton.y < rewardPanel.y);
    const decisionBottom = await west.page.getByRole("button", { name: "Ikut antrean" }).evaluate(button =>
      button.getBoundingClientRect().bottom + window.scrollY);
    assert.ok(decisionBottom <= west.page.viewportSize().height, "Wait should be reachable in the first phone viewport");
    assert.ok((await westOffer.getByRole("button", { name: "Lewati hadiah" }).boundingBox()).height >= 44);
    const westCards = (await west.send("read-claim-team-match")).match.rewardOffers[0].cards;
    const eastCards = (await east.send("read-claim-team-match")).match.rewardOffers[0].cards;
    assert.equal(eastCards[0].cardType, "shield");
    assert.ok(!westCards.some(card => eastCards.some(eastCard => eastCard.instanceId === card.instanceId)));
    await fit(west.page);
    let releaseReward;
    const pausedReward = new Promise(resolve => { releaseReward = resolve; });
    let markRewardPending;
    const rewardPending = new Promise(resolve => { markRewardPending = resolve; });
    const delayReward = async route => {
      if (route.request().postDataJSON()?.action?.type !== "resolve-reward") return route.continue();
      markRewardPending();
      await pausedReward;
      return route.abort();
    };
    await west.page.route("**/api/rulebooks", delayReward);
    try {
      await click(westOffer, "Lewati hadiah");
      await rewardPending;
      await west.page.getByRole("status").getByText("Menunggu konfirmasi kartu…").waitFor();
      await click(west.page, "Ikut antrean");
      await west.page.getByText(/Posisi antrean 1/).waitFor();
    } finally {
      releaseReward();
      await west.page.unroute("**/api/rulebooks", delayReward);
    }
    await west.page.getByRole("alert").getByText(/Aksi belum dapat dikonfirmasi/).waitFor();
    await westOffer.waitFor();
    await click(west.page, "Keluar dari antrean");
    await west.page.getByText(/Penemuan dan hak hadiah tetap tercatat/).waitFor();
    await click(west.page, "Tetap mengantre");
    assert.equal((await west.send("read-claim-team-match")).match.claimRight.status, "queued");
    await west.page.screenshot({ path: join(results, "claim-tabletop-queue-320.png"), fullPage: true });
    await click(west.page, "Lihat landmark antrean");
    await westPlace.getByText(/Antrean tim · Posisi 1/).waitFor();

    await cards(east.page);
    const normalOffer = offer(east.page, garden.name);
    await chooseCard(normalOffer, 0);
    await member.page.reload();
    await cards(member.page);
    const restoredOffer = offer(member.page, garden.name);
    await restoredOffer.getByLabel("Kartu yang ditawarkan").getByRole("button").first().waitFor();
    assert.equal(await restoredOffer.locator("[data-game-motion]").count(), 0);
    assert.equal(await restoredOffer.getByRole("button", { name: "Simpan pilihan" }).count(), 0);
    await setTabletopTabHidden(member.page, true);
    await click(east.page, "Peta");
    await shortSuccess(east, rewardStops[0]);
    await setTabletopTabHidden(member.page, false);
    await member.page.getByRole("button", { name: /^Pos Hadiah 1 ·/ }).click();
    const resumedOffer = offer(member.page, rewardStops[0].name);
    await resumedOffer.getByLabel("Kartu yang ditawarkan").getByRole("button").first().waitFor();
    assert.equal(await resumedOffer.locator("[data-game-motion]").count(), 0);
    await east.page.getByRole("button", { name: "Kartu (2)", exact: true }).click();
    const firstReward = offer(east.page, garden.name);
    const secondReward = offer(east.page, rewardStops[0].name);
    await east.page.getByRole("button", { name: /^Pos Hadiah 1 ·/ }).click();
    const dealing = secondReward.locator('[data-game-motion^="draw:"]');
    await dealing.first().waitFor({ state: "attached" });
    const dealtCount = await dealing.count();
    const dealElements = await dealing.elementHandles();
    const settleCards = await east.page.waitForFunction(elements => elements.every(element =>
      Number(getComputedStyle(element.querySelector(".sg-offer-face")).opacity) > 0.95), dealElements);
    assert.equal(await settleCards.jsonValue(), true);
    await east.page.screenshot({ path: join(results, "claim-tabletop-reward-390.png"), fullPage: true });
    await click(east.page, "Skor");
    await cards(east.page);
    assert.equal(await dealing.count(), 0);
    await writeFile(join(results, "claim-tabletop-motion.json"), JSON.stringify({
      newOfferCardsAnimated: dealtCount, replayedAfterTabReturn: 0, restoredOfferCardsAnimated: 0,
      resumedOfferCardsAnimated: 0, reducedMotionOfferCardsAnimated: 0,
    }, null, 2));
    await chooseCard(secondReward, 0);
    await chooseCard(secondReward, 1);
    await click(secondReward, "Simpan pilihan");
    await inventory(east.page).nth(1).waitFor();
    assert.equal(await firstReward.getByLabel("Kartu yang ditawarkan").getByRole("button").first().getAttribute("aria-pressed"), "true");
    await chooseCard(firstReward, 1);
    await click(firstReward, "Simpan pilihan");
    await inventory(east.page).nth(3).waitFor();
    await cards(member.page);
    await member.page.getByRole("list", { name: "Inventaris tim" }).getByText("Shield", { exact: true }).first().waitFor();
    assert.equal(await member.page.getByRole("button", { name: "Pilih Shield" }).count(), 0);

    await click(east.page, "Peta");
    assert.equal(await east.page.getByRole("button", { name: "Pilih Shield" }).count(), 0);
    await walkTo(east, garden.name);
    await east.page.setViewportSize({ width: 320, height: 640 });
    await east.page.emulateMedia({ reducedMotion: "reduce" });
    await cards(east.page);
    const pickShield = east.page.getByRole("button", { name: "Pilih Shield" });
    await pickShield.first().press("Enter");
    const panel = east.page.getByRole("region", { name: "Aktivasi Shield" });
    await panel.getByRole("heading", { name: "Shield" }).and(east.page.locator(":focus")).waitFor();
    await panel.getByRole("button", { name: "Batal" }).press("Enter");
    await pickShield.first().and(east.page.locator(":focus")).waitFor();
    await pickShield.first().press("Enter");
    const confirm = panel.getByRole("button", { name: "Gunakan 1 Shield" });
    assert.ok(await confirm.isDisabled());
    const targets = panel.getByLabel("Target Shield").getByRole("button");
    assert.equal(await targets.count(), 1);
    assert.match(await targets.first().innerText(), new RegExp(garden.name));
    await targets.first().click();
    await fit(east.page);
    assert.ok((await confirm.boundingBox()).height >= 44);

    const before = (await west.send("read-claim-team-match")).match;
    const oldUntil = before.landmarks.find(point => point.id === garden.id).ownership.protectedUntil;
    let attempted = 0;
    let resumeRequest;
    const blocked = new Promise(resolve => { resumeRequest = resolve; });
    const endpoint = "**/api/rulebooks";
    await east.page.route(endpoint, async route => {
      const body = route.request().postDataJSON();
      if (body?.action?.type !== "activate-shield") return route.continue();
      attempted++;
      if (attempted === 1) {
        body.action.expectedProtectedUntil = oldUntil - 1;
        return route.continue({ postData: JSON.stringify(body) });
      }
      await blocked;
      return route.continue();
    });
    await confirm.click();
    await east.page.getByRole("alert").getByText(/Perlindungan berubah/).waitFor();
    assert.equal(await inventory(east.page).count(), 4);
    await confirm.click();
    try {
      assert.ok(await confirm.isDisabled());
      await east.page.screenshot({ path: join(results, "claim-tabletop-shield-320.png"), fullPage: true });
    } finally {
      resumeRequest();
    }
    await east.page.getByRole("status").getByText(/Shield digunakan di Taman Uji Pusat/).waitFor();
    await east.page.unroute(endpoint);
    const after = (await west.send("read-claim-team-match")).match;
    assert.equal(after.claimRight.position, 1);
    assert.equal(after.claimRight.estimatedWaitMs, before.claimRight.estimatedWaitMs + 120_000);
    assert.equal(after.landmarks.find(point => point.id === garden.id).ownership.protectedUntil, oldUntil + 120_000);
    await west.page.reload();
    await west.page.getByText(/Perkiraan tunggu 6:/).waitFor();
    await cards(west.page);

    assert.equal(await pickShield.count(), 1);
    await pickShield.click();
    await panel.getByText(/Tidak ada landmark yang memenuhi syarat/).waitFor();
    assert.ok(await confirm.isDisabled());
    await click(panel, "Batal");
    await east.page.setViewportSize({ width: 390, height: 844 });
    await click(east.page, "Peta");
    await east.page.getByRole("region", { name: garden.name }).getByText(/6:\d{2} perlindungan tersisa/).waitFor();
    await click(east.page, "Kunci permanen");
    await click(east.page, "Gunakan token kunci");
    await west.page.getByText(/Dibatalkan karena landmark dikunci/).waitFor();
    assert.equal(await canvas.evaluate(node => node.isConnected), true);
    assert.equal(await canvas.evaluate(node => node.isConnected), true);

    await shortSuccess(east, rewardStops[1]);
    await cards(east.page);
    const thirdReward = offer(east.page, rewardStops[1].name);
    await chooseCard(thirdReward, 0);
    await chooseCard(thirdReward, 1);
    await click(thirdReward, "Simpan pilihan");
    await inventory(east.page).nth(4).waitFor();
    await click(east.page, "Peta");
    await shortSuccess(east, rewardStops[2]);
    await cards(east.page);
    const replacementOffer = offer(east.page, rewardStops[2].name);
    await chooseCard(replacementOffer, 0);
    assert.equal(await replacementOffer.getByRole("button", { name: "Simpan pilihan" }).isDisabled(), true);
    await replacementOffer.getByLabel("Kartu tim untuk diganti").getByRole("button").first().click();
    await fit(east.page);
    await east.page.screenshot({ path: join(results, "claim-tabletop-replacement-390.png"), fullPage: true });
    await click(replacementOffer, "Simpan pilihan");
    await east.page.getByText(`${rewardStops[2].name} · Kartu disimpan`, { exact: true }).waitFor();
    assert.equal(await inventory(east.page).count(), 5);
    await click(east.page, "Peta");

    await click(west.page, "Peta");
    await place(west.page, "Balai Uji Barat");
    await click(west.page, "Jalan ke sini");
    await west.page.getByText("Berjalan ke Balai Uji Barat.", { exact: true }).waitFor();
    const walking = await west.send("read-claim-team-match");
    advance(walking.tabletop.movement.travel.arrivesAt - walking.match.now + 4);
    await west.page.getByText("Tim berada di Balai Uji Barat.", { exact: true }).waitFor();
    await click(west.page, "Mulai tantangan");
    await west.page.getByText(/Tantangan virtual di Balai Uji Barat sedang berlangsung/).waitFor();
    advance(60_000);
    await west.page.getByText(/Tantangan virtual gagal.*Jeda/).waitFor();
    assert.equal(await west.page.getByRole("button", { name: "Mulai tantangan" }).isDisabled(), true);

    await cards(west.page);
    await west.page.getByText(`${garden.name} · Waktu hadiah habis`, { exact: true }).waitFor();
    assert.equal(await inventory(west.page).count(), 0);
    await fit(west.page);

    await place(east.page, "Menara Uji Timur");
    await click(east.page, "Jalan ke sini");
    await east.page.getByText("Berjalan ke Menara Uji Timur.", { exact: true }).waitFor();
    const lastTravel = await east.send("read-claim-team-match");
    advance(lastTravel.match.deadline - lastTravel.match.now - 20_000);
    await east.page.getByText("Tim berada di Menara Uji Timur.", { exact: true }).waitFor();
    await click(east.page, "Mulai tantangan");
    await east.page.getByText(/Tantangan virtual di Menara Uji Timur sedang berlangsung/).waitFor();
    advance(20_000);
    await east.page.getByRole("heading", { name: "Hasil akhir · Uji virtual" }).waitFor();
    await west.page.getByRole("heading", { name: "Hasil akhir · Uji virtual" }).waitFor();
    const frozen = await east.send("read-claim-team-match");
    assert.deepEqual(frozen.match.result, (await west.send("read-claim-team-match")).match.result);
    assert.deepEqual(frozen.match.result.winnerTeamIds, ["east"]);
    assert.equal(frozen.match.lastAttemptCancellation.reason, "game-ended");
    await click(east.page, "Buka riwayat virtual");
    await east.page.getByRole("heading", { name: "Riwayat virtual" }).and(east.page.locator(":focus")).waitFor();
    assert.equal(await east.page.getByText(/Perlindungan diperpanjang 2 menit/).count(), 1);
    await east.page.getByRole("combobox", { name: /Aktivitas/ }).selectOption("challenge");
    await east.page.getByText(/Hasil tantangan virtual gagal/).waitFor();
    await fit(east.page);
    await east.page.screenshot({ path: join(results, "claim-tabletop-results-390.png"), fullPage: true });
    const curseFixture = {
      origin, version, draft, routes, challenges, databasePath, results, east, west, member,
      click, fit, place, advance, cards, offer, walkTo, shortSuccess,
    };
    await verifySandboxControls(curseFixture);
    await verifyPlaytestReports(curseFixture);
    await verifyChallengeAbandonment(curseFixture);
    await verifySharedFinish(curseFixture);
    await verifyFirstClaim(curseFixture);
    await verifyCurseCards(curseFixture);
    await verifyChallengeRestrictions(curseFixture);
    await verifyInformationCurses(curseFixture);
    await verifyOpenHand(curseFixture);
    await verifySecondChance(curseFixture);
    await verifyEspionage(curseFixture);
    await verifySacrificeMaster(curseFixture);
    await verifyExtraDraw(curseFixture);
    await verifyDecoyAndStakeout(curseFixture);
    await verifyDoubleAgent(curseFixture);
    await verifyRecycle(curseFixture);
    await verifyEmptyPocket(curseFixture);
    await verifyFiltering(curseFixture);
    await verifyWiretap(curseFixture);
    await verifyBlokMPreview({ ...curseFixture, outsider });
    console.log(`Competitive Tabletop passed on Chromium ${browser.version()} at 1280×900, 390×844 and 320×640 (synthetic)`);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await stopServer();
    await rm(directory, { force: true, recursive: true });
  }
}

async function verifyPlaytestReports({ origin, version, draft, routes, east, west, member, click, fit, results }) {
  async function openStudio(packId) {
    await east.page.goto(`${origin}/?play=rulebook-studio`);
    await east.page.locator(`button[data-draft="${packId}@${version}"]`).click();
  }

  await openStudio(draft.pack.meta.packId);
  await click(east.page, "Lihat laporan uji privat");
  await east.page.getByRole("status").getByText(/kurang dari 3 tim/).waitFor();

  const bundle = structuredClone(draft);
  const packId = "qa-studio-playtest-report";
  bundle.pack.meta.packId = packId;
  await east.send("save-draft", { ...bundle, rehashSnapshot: true });
  await openStudio(packId);
  await click(east.page, "Lihat laporan uji privat");
  await east.page.getByRole("status").getByText("Belum ada sesi dimulai untuk mode ini.").waitFor();
  await east.page.getByLabel("Mode uji privat").selectOption("sandbox");
  await east.page.getByText("Siapkan ruang privat", { exact: true }).click();
  await east.page.getByLabel("Jumlah tim uji").selectOption("3");
  await east.page.getByRole("group", { name: "Tim Barat" }).getByLabel("ID akun kapten").fill(west.user.userId);
  await east.page.getByRole("group", { name: "Tim Tengah" }).getByLabel("ID akun kapten").fill(member.user.userId);
  await east.page.getByLabel("Rute jalan yang telah disiapkan").fill(JSON.stringify(routes));
  const link = `${origin}/?play=claim-sandbox&pack=${packId}&version=${version}`;
  await Promise.all([east.page.waitForURL(link), click(east.page, "Bekukan draf dan buat lobi")]);

  const send = (actor, type, fields = {}, expected = 200) =>
    actor.send(type, { packId, roomMode: "sandbox", ...fields }, expected);
  for (const actor of [east, west, member]) await send(actor, "set-claim-team-ready", { ready: true });
  await send(east, "start-claim-team-match");
  const control = (type, fields = {}) => send(east, "claim-sandbox-control", {
    actionId: `report-${type}`, action: { type, ...fields },
  });
  await control("pause");
  const challenge = await send(east, "claim-team-match-action", {
    action: { type: "start", landmarkId: bundle.pack.geography.landmarks[0].id, actionId: "report-challenge" },
  });
  await control("force-outcome", { teamId: "east", attemptId: challenge.attemptId, success: true });
  await control("advance", { durationMs: bundle.pack.session.durationMs });
  await send(member, "read-claim-playtest-report", {}, 404);

  await openStudio(packId);
  await east.page.getByLabel("Mode uji privat").selectOption("sandbox");
  await click(east.page, "Lihat laporan uji privat");
  await east.page.getByRole("status").getByText("Laporan Sandbox tersedia.").waitFor();
  const report = east.page.getByRole("region", { name: "Laporan uji privat" });
  await report.getByText(/Kecepatan 2× · 3 tim mulai/).waitFor();
  await report.getByText("1/1 selesai", { exact: true }).waitFor();
  await report.getByRole("heading", { name: "Kontrol Sandbox yang diterima" }).waitFor();
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
    await east.page.setViewportSize(viewport);
    await fit(east.page);
    await report.screenshot({ path: join(results, `claim-playtest-report-${viewport.width}.png`) });
  }
  await east.page.getByLabel("Mode uji privat").selectOption("competitive-tabletop");
  await click(east.page, "Lihat laporan uji privat");
  await east.page.getByRole("status").getByText("Belum ada sesi dimulai untuk mode ini.").waitFor();
  assert.equal(await report.getByRole("heading", { name: "Kontrol Sandbox yang diterima" }).count(), 0);
}

async function verifySandboxControls({ origin, version, draft, routes, east, west, member, click, fit, place, results }) {
  const { packId } = draft.pack.meta;
  const [garden, hall] = draft.pack.geography.landmarks;
  const sandbox = (actor, type, fields, status) => actor.send(type, { roomMode: "sandbox", ...fields }, status);
  await sandbox(east, "create-claim-team-lobby", {
    speed: 2,
    roster: [
      { teamId: "east", captainId: east.user.userId, memberIds: [east.user.userId, member.user.userId] },
      { teamId: "west", captainId: west.user.userId, memberIds: [west.user.userId] },
    ],
    manifest: {
      starts: [{ teamId: "east", landmarkId: garden.id }, { teamId: "west", landmarkId: hall.id }],
      routes, challenges: [{ landmarkId: hall.id, durationMs: 4_000, successProbability: 0 }],
    },
  });
  for (const actor of [east, west]) await sandbox(actor, "set-claim-team-ready", { ready: true });
  await sandbox(east, "start-claim-team-match");
  const link = `${origin}/?play=claim-sandbox&pack=${packId}&version=${version}`;
  await east.page.setViewportSize({ width: 390, height: 844 });
  await Promise.all([east, west, member].map(({ page }) => page.goto(link)));
  await east.page.getByRole("heading", { name: "Sandbox fasilitator", exact: true }).waitFor();
  const controls = east.page.getByText("Kontrol fasilitator Sandbox", { exact: true });
  await controls.click();
  await click(east.page, "Jeda waktu");
  const paused = page => page.getByRole("status").getByText("Waktu permainan dijeda", { exact: true });
  await paused(east.page).waitFor();
  await paused(west.page).waitFor();
  assert.equal(await west.page.getByText("Kontrol fasilitator Sandbox", { exact: true }).count(), 0);
  await sandbox(west, "claim-sandbox-control", { actionId: "untrusted", action: { type: "resume" } }, 403);

  await place(west.page, hall.name);
  await click(west.page, "Mulai tantangan");
  await west.page.getByText(`Tantangan virtual di ${hall.name} sedang berlangsung.`, { exact: true }).waitFor();
  const force = east.page.getByRole("form", { name: "Tetapkan hasil" });
  await force.getByLabel("Tantangan aktif").selectOption({ label: `Tim Barat · ${hall.name}` });
  await click(force, "Tetapkan hasil");

  const grant = east.page.getByRole("form", { name: "Berikan kartu" });
  await grant.locator("select[name=team]").selectOption("west");
  const granted = await grant.getByLabel("Kartu dari tumpukan tarik").selectOption({ index: 1 });
  await click(grant, "Berikan kartu");
  await grant.locator(`option[value="${granted[0]}"]`).waitFor({ state: "detached" });
  const teleport = east.page.getByRole("form", { name: "Teleportasi" });
  await teleport.getByLabel("Tujuan").selectOption(hall.id);
  await click(teleport, "Teleportasi");
  await east.page.getByText(`Tim berada di ${hall.name}.`, { exact: true }).waitFor();
  await fit(east.page);
  await east.page.screenshot({ path: join(results, "claim-sandbox-controls-390.png"), fullPage: true });

  await east.page.reload();
  await paused(east.page).waitFor();
  await controls.click();
  await east.page.getByLabel("Waktu maju (detik)").fill("4");
  await click(east.page, "Majukan waktu");
  await west.page.getByRole("button", { name: "Kartu (1)", exact: true }).waitFor();
  await east.page.getByLabel("Waktu maju (detik)").fill("86400");
  await click(east.page, "Majukan waktu");
  await east.page.getByRole("heading", { name: "Hasil akhir · Uji Sandbox" }).waitFor();
  await click(east.page, "Buka riwayat virtual");
  await east.page.getByText("Riwayat kontrol Sandbox (6)", { exact: true }).waitFor();
  await member.page.getByRole("heading", { name: "Hasil akhir · Uji Sandbox" }).waitFor();
  await click(member.page, "Buka riwayat virtual");
  await member.page.getByRole("heading", { name: "Riwayat virtual", exact: true }).waitFor();
  assert.equal(await member.page.getByText(/Riwayat kontrol Sandbox/).count(), 0);
}

async function setTabletopTabHidden(page, hidden) {
  await page.evaluate(value => {
    Object.defineProperty(document, "hidden", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

async function verifySharedFinish(fixture) {
  const { click, advance, results } = fixture;
  const { a, b, observer } = await openTacticalTestRoom(fixture, "shared-finish", "a");
  const { match } = await a.send("read-claim-team-match");
  advance(match.deadline - match.now);
  await a.page.getByRole("heading", { name: "Menang bersama" }).waitFor();
  await b.page.getByRole("heading", { name: "Menang bersama" }).waitFor();
  const result = (await observer.send("read-claim-team-match")).match.result;
  assert.deepEqual(result.winnerTeamIds, ["east", "west"]);
  const ranks = a.page.getByRole("list", { name: "Klasemen tim" }).locator("[data-rank]");
  assert.deepEqual(await ranks.evaluateAll(rows => rows.map(row => row.dataset.rank)), ["1", "1"]);
  await b.page.reload();
  await b.page.getByRole("heading", { name: "Menang bersama" }).waitFor();
  await click(b.page, "Buka riwayat virtual");
  await b.page.getByRole("combobox", { name: "Aktivitas" }).selectOption("tactical");
  await b.page.getByText("Belum ada catatan yang cocok.").waitFor();
  await click(b.page, "Tampilkan semua catatan");
  await b.page.getByText("Belum ada catatan yang cocok.").waitFor({ state: "hidden" });
  await b.page.screenshot({ path: join(results, "claim-tabletop-tied-results-320.png"), fullPage: true });
}

async function verifyChallengeAbandonment(fixture) {
  const { cards, click } = fixture;
  const { a, observer, garden, start } = await openTacticalTestRoom(fixture, "abandon", "a");
  await start(a, garden);
  const originalAttempt = (await a.send("read-claim-team-match")).match.attempt;
  await click(a.page, "Skor");
  await a.page.getByText("Ganti kapten", { exact: true }).click();
  await a.page.getByLabel(/Kapten baru/).selectOption(observer.user.userId);
  await click(a.page, "Alihkan kapten");
  await observer.page.getByText(/^Tim Timur · Kapten/).waitFor();
  assert.deepEqual((await observer.send("read-claim-team-match")).match.attempt, originalAttempt);
  await a.send("claim-team-match-action", { action: { type: "abandon", attemptId: originalAttempt.id } }, 403);
  await cards(observer.page);
  await click(observer.page, "Lihat tantangan");
  await click(observer.page, "Hentikan tantangan");
  await click(observer.page, "Ya, hentikan");
  await observer.page.getByText(/Taman Uji Pusat · Percobaan ditutup/).waitFor();
  const { match } = await a.send("read-claim-team-match");
  assert.equal(match.attempt, null);
  assert.equal(match.landmarks.find(point => point.id === garden.id).cooldown.reason, "abandoned");
  assert.equal(match.discoveries.length, 0);
  assert.equal(match.rewardOffers.length, 0);
}

async function verifyFirstClaim(fixture) {
  const { click, advance, fit, place, results, cards, offer } = fixture;
  const { a, b, garden, start } = await openTacticalTestRoom(fixture, "first-claim", "a", {}, {
    ownershipPolicy: "first-claim", tacticalDeckPreset: "no-fog-or-shields",
  });
  await b.page.setViewportSize({ width: 390, height: 844 });
  await start(a, garden);
  await start(b, garden);
  advance(4_000);
  await b.page.getByText(/Tantangan dibatalkan tanpa jeda/).waitFor();
  await cards(a.page);
  const offered = offer(a.page, garden.name).getByLabel("Kartu yang ditawarkan", { exact: true });
  await offered.waitFor();
  assert.equal(await offered.getByRole("button").count(), 3);
  assert.deepEqual(await offered.getByRole("button", { name: /^(Fog|Fragile Shield|Shield)$/ }).all(), []);
  await place(b.page, garden.name);
  await b.page.getByText("Sudah diklaim permanen. Pilih landmark lain.", { exact: true }).waitFor();
  assert.ok(await b.page.getByRole("button", { name: "Mulai tantangan" }).isDisabled());
  assert.equal(await b.page.getByText(/Token kunci/).count(), 0);
  await b.page.reload();
  await b.page.getByText(/Tantangan dibatalkan tanpa jeda/).waitFor();
  await click(b.page, "Skor");
  await b.page.getByText("Satu poin per landmark. Jika jumlah poin sama, peringkat dibagi.").waitFor();
  await fit(b.page);
  await b.page.screenshot({ path: join(results, "claim-tabletop-first-claim-390.png"), fullPage: true });
}

function seedDeck(databasePath, packId, seed) {
  // Fix only the shuffled draw in the synthetic room. Teams still earn and keep every card.
  const db = new DatabaseSync(databasePath);
  try {
    const row = db.prepare("SELECT room_key, payload FROM claim_team_rooms").all()
      .find(candidate => JSON.parse(candidate.payload).pack.meta.packId === packId);
    const state = JSON.parse(row.payload);
    state.match.tacticalDeck = createClaimTeamTacticalDeck(
      ["east", "west"], undefined, seed.padStart(64, "0"), state.pack.session.tacticalDeckPreset,
    ).snapshot();
    db.prepare("UPDATE claim_team_rooms SET payload = ?, revision = revision + 1 WHERE room_key = ?")
      .run(JSON.stringify(state), row.room_key);
  } finally {
    db.close();
  }
}

async function openTacticalTestRoom({
  origin, version, draft, routes, challenges, databasePath, east, west, member, click, place, cards, offer,
}, suffix, seed, challengeOverrides = {}, session = {}) {
  const bundle = structuredClone(draft);
  const packId = `${bundle.pack.meta.packId}-${suffix}`;
  bundle.pack.meta.packId = packId;
  Object.assign(bundle.pack.session, session);
  const [garden, hall] = bundle.pack.geography.landmarks;
  hall.challenge.effortMinutes = 7;
  const stop = bundle.pack.geography.landmarks.find(point => point.id === "reward-0");
  const inRoom = actor => ({
    ...actor, send: (type, fields, expected) => actor.send(type, { ...fields, packId }, expected),
  });
  const [a, b, observer] = [east, west, member].map(inRoom);
  await a.send("save-draft", { ...bundle, rehashSnapshot: true });
  await a.send("create-claim-team-lobby", {
    speed: 4,
    roster: [
      { teamId: "east", captainId: east.user.userId, memberIds: [east.user.userId, member.user.userId] },
      { teamId: "west", captainId: west.user.userId, memberIds: [west.user.userId] },
    ],
    manifest: {
      starts: [{ teamId: "east", landmarkId: garden.id },
        { teamId: "west", landmarkId: bundle.pack.session.ownershipPolicy === "first-claim" ? garden.id : hall.id }],
      routes, challenges: challenges.map(challenge => ({
        ...challenge, durationMs: 4_000, successProbability: 1, ...challengeOverrides[challenge.landmarkId],
      })),
    },
  });
  const url = `${origin}/?play=claim-tabletop&pack=${packId}&version=${version}`;
  await a.page.setViewportSize({ width: 1280, height: 900 });
  await Promise.all([a, b, observer].map(actor => actor.page.goto(url)));
  for (const actor of [a, b]) await actor.send("set-claim-team-ready", { ready: true });
  await a.send("start-claim-team-match");
  seedDeck(databasePath, packId, seed);

  async function start(actor, checkpoint) {
    await place(actor.page, checkpoint.name);
    await click(actor.page, "Mulai tantangan");
    await actor.page.getByText(`Tantangan virtual di ${checkpoint.name} sedang berlangsung.`, { exact: true }).waitFor();
  }
  async function keep(actor, checkpoint, types) {
    await cards(actor.page);
    const panel = offer(actor.page, checkpoint.name);
    for (const name of types) await click(panel, name);
    await click(panel, "Simpan pilihan");
    await panel.waitFor({ state: "hidden" });
  }
  const panel = (actor, name) => actor.page.getByRole("region", { name: `Aktivasi ${name}` });
  const effect = actor => actor.page.getByRole("region", { name: "Efek kartu tim" });
  const status = (actor, text) => actor.page.getByRole("status").getByText(text);
  return { a, b, observer, garden, hall, stop, start, keep, panel, effect, status };
}

async function verifyCurseCards(fixture) {
  const { results, click, fit, advance, cards, walkTo, shortSuccess } = fixture;
  const { a, b, observer, garden, hall, stop, start, keep, panel, effect, status } =
    await openTacticalTestRoom(fixture, "curse", "12c4");
  await start(a, garden);
  await start(b, hall);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await b.page.getByText(/Penemuan terakhir · Balai Uji Barat/).waitFor();
  await keep(a, garden, ["Fragile Shield", "Silent Hand"]);
  await keep(b, hall, ["Counter", "Safe Passage"]);
  await cards(observer.page);
  await observer.page.getByRole("list", { name: "Inventaris tim" }).getByText("Fragile Shield", { exact: true }).waitFor();
  assert.equal(await observer.page.getByRole("button", { name: "Pilih Fragile Shield" }).count(), 0);

  await click(b.page, "Pilih Counter");
  assert.ok(await panel(b, "Counter").getByRole("button", { name: "Gunakan Counter" }).isDisabled());
  await click(panel(b, "Counter"), "Batal");
  await click(a.page, "Pilih Fragile Shield");
  const attack = panel(a, "Fragile Shield");
  const confirmAttack = attack.getByRole("button", { name: "Gunakan Fragile Shield" });
  await click(attack, "Tim Barat");
  assert.ok(await confirmAttack.isDisabled());
  await click(attack, "Silent Hand");
  await confirmAttack.click();
  await status(a, "Fragile Shield digunakan.").waitFor();
  await effect(b).getByText(/Shield tidak dapat digunakan/).waitFor();
  const started = (await b.send("read-claim-team-match")).match.curse.active;
  await click(b.page, "Pilih Safe Passage");
  assert.ok(await panel(b, "Safe Passage").getByRole("button", { name: "Gunakan Safe Passage" }).isDisabled());
  await click(panel(b, "Safe Passage"), "Batal");
  await fit(b.page);
  await b.page.screenshot({ path: join(results, "claim-tabletop-curse-active-320.png"), fullPage: true });

  await click(a.page, "Peta");
  await shortSuccess(a, stop);
  await keep(a, stop, ["Fragile Shield", "Detour"]);
  await click(a.page, "Pilih Fragile Shield");
  assert.ok(await attack.getByRole("button", { name: "Tim Barat · Terlindung" }).isDisabled());
  await click(attack, "Batal");

  await click(b.page, "Peta");
  await walkTo(b, garden.name);
  await start(b, garden);
  advance(4_000);
  await b.page.getByRole("button", { name: "Ikut antrean" }).waitFor();
  await cards(b.page);
  const before = (await b.send("read-claim-team-match")).match;
  await click(b.page, "Pilih Counter");
  const defense = panel(b, "Counter");
  assert.ok((await defense.getByRole("button", { name: "Gunakan Counter" }).boundingBox()).height >= 44);
  await click(defense, "Gunakan Counter");
  await status(b, "Counter digunakan.").waitFor();
  await effect(b).getByText(/Kebal terhadap Curse baru/).waitFor();
  await effect(b).getByText(/Shield tidak dapat digunakan/).waitFor({ state: "hidden" });
  const after = (await b.send("read-claim-team-match")).match;
  assert.equal(after.claimRight.id, before.claimRight.id);
  assert.equal(after.claimRight.decisionExpiresAt, before.claimRight.decisionExpiresAt);
  assert.deepEqual(after.rewardOffers, before.rewardOffers);

  const immunityAt = after.curse.immunityUntil;
  assert.equal(immunityAt, started.expiresAt + 900_000);
  advance(immunityAt - after.now);
  await click(b.page, "Pilih Safe Passage");
  await click(panel(b, "Safe Passage"), "Gunakan Safe Passage");
  await status(b, "Safe Passage digunakan.").waitFor();
  await effect(b).getByText(/Safe Passage · Terlindung dari Curse/).waitFor();
  await b.page.reload();
  await effect(b).getByText(/Safe Passage · Terlindung dari Curse/).waitFor();
  await click(a.page, "Pilih Fragile Shield");
  assert.ok(await attack.getByRole("button", { name: "Tim Barat · Terlindung" }).isDisabled());

  advance(300_000);
  await effect(b).getByText(/Safe Passage · Terlindung dari Curse/).waitFor({ state: "hidden" });
  await click(attack, "Tim Barat");
  await click(attack, "Detour");
  await confirmAttack.click();
  await effect(b).getByText(/Shield tidak dapat digunakan/).waitFor();
  advance(300_000);
  await effect(b).getByText(/Shield tidak dapat digunakan/).waitFor({ state: "hidden" });
  await effect(b).getByText(/Kebal terhadap Curse baru/).waitFor();
  const last = (await b.send("read-claim-team-match")).match;
  advance(last.deadline - last.now);
  await a.page.getByRole("heading", { name: "Hasil akhir · Uji virtual" }).waitFor();
  await click(a.page, "Skor");
  await click(a.page, "Buka riwayat virtual");
  await a.page.getByRole("combobox", { name: /Aktivitas/ }).selectOption("tactical");
  await a.page.getByText(/Fragile Shield diakhiri oleh Counter/).waitFor();
  await a.page.getByText(/Safe Passage berakhir/).waitFor();
  await a.page.getByText(/Fragile Shield berakhir · Target Tim Barat/).waitFor();
}

async function verifyChallengeRestrictions(fixture) {
  const { results, advance, cards, click, fit, place, shortSuccess, walkTo } = fixture;
  const { a, b, observer, garden, hall, stop, start, keep, panel, effect, status } =
    await openTacticalTestRoom(fixture, "restrictions", "2dc8");
  await start(a, garden);
  await start(b, hall);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await b.page.getByText(/Penemuan terakhir · Balai Uji Barat/).waitFor();
  await keep(a, garden, ["Silent Hand", "Safe Passage"]);
  await keep(b, hall, ["Counter", "Silent Hand"]);
  await cards(observer.page);
  await observer.page.getByRole("list", { name: "Inventaris tim" }).getByText("Silent Hand", { exact: true }).waitFor();
  assert.equal(await observer.page.getByRole("button", { name: "Pilih Silent Hand" }).count(), 0);

  await click(a.page, "Pilih Silent Hand");
  const attack = panel(a, "Silent Hand");
  await click(attack, "Tim Barat");
  assert.ok(await attack.getByRole("button", { name: "Gunakan Silent Hand" }).isDisabled());
  await click(attack, "Safe Passage");
  await click(attack, "Gunakan Silent Hand");
  await status(a, "Silent Hand digunakan.").waitFor();
  await effect(b).getByText(/Curse baru tidak dapat digunakan/).waitFor();
  assert.equal(await effect(observer).count(), 0);
  await click(b.page, "Pilih Silent Hand");
  const blocked = panel(b, "Silent Hand");
  await blocked.getByText(/Silent Hand memblokir/).waitFor();
  assert.ok(await blocked.getByRole("button", { name: "Gunakan Silent Hand" }).isDisabled());
  await fit(b.page);
  await b.page.screenshot({ path: join(results, "claim-tabletop-silent-hand-320.png"), fullPage: true });
  await click(b.page, "Pilih Counter");
  await click(panel(b, "Counter"), "Gunakan Counter");
  await status(b, "Counter digunakan.").waitFor();
  await effect(b).getByText(/Curse baru tidak dapat digunakan/).waitFor({ state: "hidden" });
  await effect(b).getByText(/Kebal terhadap Curse baru/).waitFor();

  await click(a.page, "Peta");
  await shortSuccess(a, stop);
  await keep(a, stop, ["Detour", "Shield"]);
  await click(a.page, "Pilih Detour");
  const detour = panel(a, "Detour");
  assert.ok(await detour.getByRole("button", { name: "Tim Barat · Tidak tersedia" }).isDisabled());
  await click(a.page, "Peta");
  const waiting = (await b.send("read-claim-team-match")).match;
  advance(waiting.curse.immunityUntil - waiting.now);
  const rivalStop = { name: "Pos Hadiah 2" };
  const alternative = { name: "Pos Hadiah 3" };
  await shortSuccess(a, rivalStop);
  await keep(a, rivalStop, ["Double Agent"]);
  await click(b.page, "Peta");
  await walkTo(b, rivalStop.name);
  await start(b, rivalStop);
  advance(4_000);
  await b.page.getByRole("button", { name: "Ikut antrean" }).waitFor();
  await cards(b.page);
  const queued = (await b.send("read-claim-team-match")).match;

  await click(a.page, "Pilih Detour");
  await click(detour, "Tim Barat");
  const eligibleLandmarks = detour.getByRole("group", { name: "Landmark Detour" });
  assert.equal(await eligibleLandmarks.getByRole("button", { name: rivalStop.name, exact: true }).count(), 0);
  await click(eligibleLandmarks, stop.name);
  const confirmDetour = detour.getByRole("button", { name: "Gunakan Detour" });
  await click(detour, "Shield");
  assert.ok(await confirmDetour.isDisabled());
  await click(detour, "Double Agent");
  await confirmDetour.click();
  await status(a, "Detour digunakan.").waitFor();
  await effect(b).getByText(/Tantangan baru di Pos Hadiah 1 diblokir/).waitFor();
  assert.equal(await effect(observer).count(), 0);
  const affected = (await b.send("read-claim-team-match")).match;
  assert.deepEqual(affected.claimRight, queued.claimRight);
  assert.deepEqual(affected.rewardOffers, queued.rewardOffers);
  await b.page.getByRole("button", { name: "Ikut antrean" }).waitFor();
  await fit(b.page);
  await b.page.screenshot({ path: join(results, "claim-tabletop-detour-320.png"), fullPage: true });

  await click(b.page, "Lanjut eksplorasi");
  await click(b.page, "Peta");
  await walkTo(b, stop.name);
  await place(b.page, stop.name);
  await b.page.getByText(/Detour memblokir tantangan baru di sini/).waitFor();
  assert.ok(await b.page.getByRole("button", { name: "Mulai tantangan" }).isDisabled());
  await shortSuccess(b, alternative);
  await effect(b).getByText(/Tantangan baru di Pos Hadiah 1 diblokir/).waitFor({ state: "hidden" });
  await effect(b).getByText(/Kebal terhadap Curse baru/).waitFor();

  const last = (await b.send("read-claim-team-match")).match;
  advance(last.deadline - last.now);
  await a.page.getByRole("heading", { name: "Hasil akhir · Uji virtual" }).waitFor();
  await click(a.page, "Skor");
  await click(a.page, "Buka riwayat virtual");
  await a.page.getByRole("combobox", { name: /Aktivitas/ }).selectOption("tactical");
  await a.page.getByText(/Detour berakhir karena penemuan di landmark lain/).waitFor();
}

async function verifyInformationCurses(fixture) {
  const { results, advance, cards, click, fit, offer, place, walkTo } = fixture;
  const { a, b, observer, garden, hall, stop, start, keep, panel, effect, status } =
    await openTacticalTestRoom(fixture, "information", "2b");
  await start(a, garden);
  await start(b, hall);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await b.page.getByText(/Penemuan terakhir · Balai Uji Barat/).waitFor();
  await keep(a, garden, ["Memory", "Trade-off"]);
  await keep(b, hall, ["Fog", "Fragile Shield"]);
  await click(a.page, "Peta");

  const map = a.page.getByTestId("tabletop-map");
  const canvas = await map.locator("canvas").elementHandle();
  const list = actor => actor.page.getByLabel("Daftar landmark");
  const point = (actor, landmark) => actor.page.getByRole("region", { name: landmark.name, exact: true });
  const ownershipPin = map.getByRole("button", { name: /Taman Uji Pusat.*Dilindungi/ });
  await ownershipPin.waitFor({ state: "attached" });
  assert.match(await ownershipPin.getAttribute("class"), /board-map-pin-mine/);
  await place(a.page, garden.name);
  await point(a, garden).getByText(/Dilindungi · Tim Timur/).waitFor();

  await click(b.page, "Pilih Fog");
  const fog = panel(b, "Fog");
  await click(fog, "Tim Timur");
  assert.ok(await fog.getByRole("button", { name: "Gunakan Fog" }).isDisabled());
  await click(fog, "Fragile Shield");
  await click(fog, "Gunakan Fog");
  await status(b, "Fog digunakan.").waitFor();
  await effect(a).getByText(/Identitas pemilik landmark disembunyikan/).waitFor();
  await list(a).getByRole("button", { name: /Taman Uji Pusat.*Pemilik disembunyikan/ }).waitFor();
  await list(a).getByRole("button", { name: /Balai Uji Barat.*Pemilik disembunyikan/ }).waitFor();
  await point(a, garden).getByText(/Dilindungi · Pemilik disembunyikan.*perlindungan tersisa/).waitFor();
  assert.equal(await point(a, garden).getByRole("button", { name: "Kunci permanen" }).isEnabled(), true);
  const foggedPin = map.getByRole("button", { name: /Taman Uji Pusat.*Pemilik disembunyikan/ });
  await foggedPin.waitFor({ state: "attached" });
  assert.match(await foggedPin.getAttribute("class"), /board-map-pin-shielded/);
  assert.doesNotMatch(await foggedPin.getAttribute("class"), /board-map-pin-(mine|rival)/);
  await a.page.setViewportSize({ width: 390, height: 844 });
  await fit(a.page);
  await a.page.screenshot({ path: join(results, "claim-tabletop-fog-390.png"), fullPage: true });
  await observer.page.reload();
  await list(observer).getByRole("button", { name: /Taman Uji Pusat.*Pemilik disembunyikan/ }).waitFor();
  assert.equal(await list(observer).getByRole("button", { name: /Taman Uji Pusat.*Tim Timur/ }).count(), 0);

  await cards(a.page);
  await click(a.page, "Pilih Memory");
  const memory = panel(a, "Memory");
  await click(memory, "Tim Barat");
  assert.ok(await memory.getByRole("button", { name: "Gunakan Memory" }).isDisabled());
  await click(memory, "Trade-off");
  await click(memory, "Gunakan Memory");
  await status(a, "Memory digunakan.").waitFor();
  await effect(b).getByText(/Upaya dan hadiah landmark yang belum ditemukan disembunyikan/).waitFor();
  await click(b.page, "Peta");
  await place(b.page, hall.name);
  await point(b, hall).getByText(/Upaya tantangan · 7 menit/).waitFor();
  await place(b.page, garden.name);
  await point(b, garden).getByText(/Upaya tantangan · Disembunyikan/).waitFor();
  await point(b, garden).getByText(/Dilindungi · Tim Timur/).waitFor();
  await fit(b.page);
  await b.page.screenshot({ path: join(results, "claim-tabletop-memory-320.png"), fullPage: true });
  await b.page.reload();
  await place(b.page, garden.name);
  await point(b, garden).getByText(/Upaya tantangan · Disembunyikan/).waitFor();

  await walkTo(b, garden.name);
  await start(b, garden);
  const mission = point(b, garden);
  await mission.getByText(/Server menghitung hasil tantangan/).waitFor();
  assert.equal(await mission.getByText(/Upaya tantangan|Tantangan berhasil membuka hadiah kartu tim|Penemuan tercatat/).count(), 0);
  assert.equal((await b.send("read-claim-team-match")).match.landmarks.find(item => item.id === garden.id).effortMinutes, undefined);
  advance(4_000);
  await b.page.getByRole("button", { name: "Ikut antrean" }).waitFor();
  await point(b, garden).getByText(/Upaya tantangan · 7 menit/).waitFor();
  await cards(b.page);
  const reward = offer(b.page, garden.name);
  await reward.getByText(/3 kartu tersedia · simpan hingga 2/).waitFor();
  const kept = (await b.send("read-claim-team-match")).match.rewardOffers.find(item => item.landmarkId === garden.id).cards[0];
  await reward.getByLabel("Kartu yang ditawarkan").getByRole("button").first().click();
  let releaseSelection;
  const pauseSelection = new Promise(resolve => { releaseSelection = resolve; });
  const queueWhileSelecting = async route => {
    if (route.request().postDataJSON()?.action?.type === "resolve-reward") await pauseSelection;
    return route.continue();
  };
  await b.page.route("**/api/rulebooks", queueWhileSelecting);
  const queueContext = b.page.getByRole("button", { name: "Lihat landmark antrean" });
  try {
    await click(reward, "Simpan pilihan");
    await b.page.getByRole("status").getByText("Menunggu konfirmasi kartu…").waitFor();
    await click(b.page, "Ikut antrean");
    await queueContext.focus();
  } finally {
    releaseSelection();
    await b.page.unroute("**/api/rulebooks", queueWhileSelecting);
  }
  await reward.waitFor({ state: "hidden" });
  await queueContext.and(b.page.locator(":focus")).waitFor();
  await b.page.getByText(/Posisi antrean 1/).waitFor();
  const first = (await b.send("read-claim-team-match")).match;
  assert.equal(first.rewardOffers.find(item => item.landmarkId === garden.id).status, "confirmed");
  assert.equal(first.hand.filter(card => card.instanceId === kept.instanceId).length, 1);
  const protection = first.landmarks.find(point => point.id === garden.id).ownership.protectedUntil;
  const memoryEnd = first.curse.active.expiresAt;
  const fogEnd = (await a.send("read-claim-team-match")).match.curse.active.expiresAt;

  await click(a.page, "Peta");
  advance(protection - first.now);
  await list(a).getByRole("button", { name: /Taman Uji Pusat.*Pemilik disembunyikan/ }).waitFor();
  await click(b.page, "Peta");
  await place(b.page, garden.name);
  await point(b, garden).getByText(/Dilindungi · Tim Barat/).waitFor();

  await place(b.page, stop.name);
  await point(b, stop).getByText(/Upaya tantangan · Disembunyikan/).waitFor();
  advance(memoryEnd - protection);
  await point(b, stop).getByText(/Upaya tantangan · 7 menit/).waitFor();
  advance(fogEnd - memoryEnd);
  await list(a).getByRole("button", { name: /Taman Uji Pusat.*Tim Barat/ }).waitFor();
  const restoredPin = map.getByRole("button", { name: /Taman Uji Pusat.*Tim Barat/ });
  await restoredPin.waitFor({ state: "attached" });
  assert.match(await restoredPin.getAttribute("class"), /board-map-pin-rival/);
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
}

async function verifyOpenHand(fixture) {
  const { results, advance, cards, click, fit, offer, shortSuccess } = fixture;
  const { a, b, observer, garden, hall, stop, start, keep, panel, effect, status } =
    await openTacticalTestRoom(fixture, "open-hand", "17");
  await start(a, garden);
  await start(b, hall);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await b.page.getByText(/Penemuan terakhir · Balai Uji Barat/).waitFor();
  const canvas = await a.page.getByTestId("tabletop-map").locator("canvas").elementHandle();
  await keep(a, garden, ["Open Hand", "Fog"]);
  await keep(b, hall, ["Counter", "Detour"]);
  await a.page.setViewportSize({ width: 390, height: 844 });
  const disclosure = actor => actor.page.getByRole("region", { name: "Open Hand · Tim Barat" });
  assert.equal(await disclosure(a).count(), 0);

  await click(a.page, "Pilih Open Hand");
  const form = panel(a, "Open Hand");
  await click(form, "Tim Barat");
  const confirm = form.getByRole("button", { name: "Gunakan Open Hand", exact: true });
  assert.ok(await confirm.isDisabled());
  await click(form, "Fog");
  assert.ok(await confirm.isEnabled());
  await confirm.press("Enter");
  await status(a, "Open Hand digunakan.").waitFor();
  await disclosure(a).getByText("Counter × 1", { exact: true }).waitFor();
  await disclosure(a).getByText("Detour × 1", { exact: true }).waitFor();
  assert.equal(await disclosure(b).count(), 0);
  await effect(b).getByText(/Jenis dan jumlah kartu tim terlihat oleh tim lawan/).waitFor();
  await fit(a.page);
  await fit(b.page);
  await a.page.screenshot({ path: join(results, "claim-tabletop-open-hand-390.png"), fullPage: true });

  await observer.page.reload();
  await cards(observer.page);
  await disclosure(observer).getByText("Counter × 1", { exact: true }).waitFor();
  assert.equal(await disclosure(observer).getByRole("button").count(), 0);
  await click(b.page, "Peta");
  await shortSuccess(b, stop);
  await cards(b.page);
  await offer(b.page, stop.name).getByRole("button", { name: "Extra Draw", exact: true }).waitFor();
  assert.equal(await disclosure(a).getByText(/Extra Draw/).count(), 0);
  await click(offer(b.page, stop.name), "Extra Draw");
  await click(offer(b.page, stop.name), "Simpan pilihan");
  await disclosure(a).getByText("Extra Draw × 1", { exact: true }).waitFor();
  await disclosure(observer).getByText("Extra Draw × 1", { exact: true }).waitFor();
  await click(b.page, "Pilih Counter");
  await click(panel(b, "Counter"), "Gunakan Counter");
  await status(b, "Counter digunakan.").waitFor();
  await disclosure(a).waitFor({ state: "detached" });
  await disclosure(observer).waitFor({ state: "detached" });
  await click(a.page, "Peta");
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
}

async function verifySecondChance(fixture) {
  const { results, advance, cards, click, fit, place, walkTo } = fixture;
  const { a, b, observer, garden, stop, start, keep, panel, status } =
    await openTacticalTestRoom(fixture, "second-chance", "11", { "reward-0": { successProbability: 0 } });
  const canvas = await a.page.getByTestId("tabletop-map").locator("canvas").elementHandle();
  await start(a, garden);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await keep(a, garden, ["Second Chance"]);
  await cards(observer.page);
  await observer.page.getByRole("list", { name: "Inventaris tim" }).getByText("Second Chance", { exact: true }).waitFor();
  assert.equal(await observer.page.getByRole("button", { name: "Pilih Second Chance" }).count(), 0);
  await cards(b.page);
  assert.equal(await b.page.getByText("Second Chance", { exact: true }).count(), 0);

  await click(a.page, "Pilih Second Chance");
  const card = panel(a, "Second Chance");
  const confirm = card.getByRole("button", { name: "Gunakan 1 Second Chance", exact: true });
  await card.getByText("Tidak ada waktu tunggu yang dapat dihapus saat ini.").waitFor();
  assert.ok(await confirm.isDisabled());
  await click(card, "Batal");
  await click(a.page, "Peta");
  await walkTo(a, stop.name);
  await start(a, stop);
  advance(4_000);
  await a.page.getByText(/Pos Hadiah 1 · Tantangan virtual gagal/).waitFor();
  assert.ok(await a.page.getByRole("button", { name: "Mulai tantangan", exact: true }).isDisabled());

  await a.page.setViewportSize({ width: 390, height: 844 });
  await cards(a.page);
  await click(a.page, "Pilih Second Chance");
  const target = card.getByRole("button", { name: /Pos Hadiah 1/ });
  await target.click();
  assert.equal(await target.getAttribute("aria-pressed"), "true");
  assert.ok((await target.boundingBox()).height >= 44);
  await fit(a.page);
  await fit(b.page);
  await a.page.screenshot({ path: join(results, "claim-tabletop-second-chance-390.png"), fullPage: true });
  await confirm.press("Enter");
  await status(a, "Second Chance digunakan di Pos Hadiah 1. Percobaan ulang tersedia.").waitFor();
  await click(a.page, "Peta");
  await a.page.getByRole("button", { name: "Mulai tantangan", exact: true }).isEnabled().then(enabled => assert.ok(enabled));
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
  assert.equal((await a.send("read-claim-team-match")).match.attempt, null);
  await place(a.page, stop.name);
  await start(a, stop);
  advance(4_000);
  await a.page.getByText(/Pos Hadiah 1 · Tantangan virtual gagal/).waitFor();
}

async function verifyEspionage(fixture) {
  const { results, advance, cards, click, fit, shortSuccess, walkTo } = fixture;
  await fixture.west.page.unroute("**/api/map/config");
  const { a, b, observer, garden, hall, stop, start, keep, panel, effect, status } =
    await openTacticalTestRoom(fixture, "espionage", "2d8", { "reward-1": { durationMs: 8 * 60_000 } });
  await start(a, garden);
  await start(b, hall);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await b.page.getByText(/Penemuan terakhir · Balai Uji Barat/).waitFor();
  await keep(a, garden, ["Undercover"]);
  await keep(b, hall, ["Broken Signal", "Shield"]);
  await click(a.page, "Peta");
  await shortSuccess(a, stop);
  await keep(a, stop, ["Undercover"]);

  const challenge = { name: "Pos Hadiah 2" };
  await click(a.page, "Peta");
  await click(b.page, "Peta");
  await walkTo(a, challenge.name);
  await start(a, challenge);
  const rivalList = b.page.getByLabel("Daftar landmark").getByRole("button", { name: /Pos Hadiah 2.*Tantangan aktif.*Tim Timur/ });
  const rivalMap = b.page.getByTestId("tabletop-map").getByRole("button", { name: /Pos Hadiah 2.*Tantangan aktif.*Tim Timur/ });
  await rivalList.waitFor();
  await rivalMap.waitFor({ state: "attached" });
  const canvas = await b.page.getByTestId("tabletop-map").locator("canvas").elementHandle();
  await a.page.setViewportSize({ width: 390, height: 844 });
  await cards(a.page);
  await a.page.getByRole("button", { name: "Pilih Undercover", exact: true }).first().click();
  await panel(a, "Undercover").getByRole("button", { name: "Gunakan 1 Undercover", exact: true }).press("Enter");
  await status(a, "Undercover digunakan.").waitFor();
  await rivalList.waitFor({ state: "hidden" });
  await rivalMap.waitFor({ state: "detached" });
  await b.page.getByLabel("Daftar landmark").getByRole("button", { name: /Pos Hadiah 2.*Belum dikuasai/ }).waitFor();

  await observer.page.reload();
  await observer.page.getByText(/Tantangan virtual di Pos Hadiah 2 sedang berlangsung/).waitFor();
  await observer.page.getByLabel("Daftar landmark").getByRole("button", { name: /Pos Hadiah 2.*Tantangan aktif.*Tim Timur/ }).waitFor();
  await cards(b.page);
  await click(b.page, "Pilih Broken Signal");
  const signal = panel(b, "Broken Signal");
  await click(signal, "Tim Timur");
  await click(signal, "Shield");
  await click(signal, "Gunakan Broken Signal");
  await status(b, "Broken Signal digunakan.").waitFor();
  await effect(a).getByText(/Espionage baru tidak dapat digunakan/).waitFor();
  await click(a.page, "Pilih Undercover");
  const confirm = panel(a, "Undercover").getByRole("button", { name: "Gunakan 1 Undercover", exact: true });
  assert.ok(await confirm.isDisabled());
  await a.page.getByText(/Undercover · Tantangan tim tersembunyi/).waitFor();
  await a.page.getByText(/Tantangan virtual di Pos Hadiah 2 sedang berlangsung/).waitFor();
  await fit(a.page);
  await fit(b.page);
  await a.page.screenshot({ path: join(results, "claim-tabletop-broken-signal-390.png"), fullPage: true });

  await click(b.page, "Peta");
  advance(5 * 60_000);
  await rivalList.waitFor();
  await rivalMap.waitFor({ state: "attached" });
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
  await a.page.getByText("Broken Signal memblokir penggunaan Espionage baru.", { exact: true }).waitFor({ state: "hidden" });
  await panel(a, "Undercover").locator("button:enabled").filter({ hasText: "Gunakan 1 Undercover" }).waitFor();
}

async function verifySacrificeMaster(fixture) {
  const { results, advance, cards, click, fit } = fixture;
  const { a, b, observer, garden, stop, start, keep, panel, effect, status } =
    await openTacticalTestRoom(fixture, "sacrifice-master", "202");
  await start(a, garden);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await keep(a, garden, ["Detour", "Sacrifice Master"]);
  const inventory = actor => actor.page.getByRole("list", { name: "Inventaris tim" });
  await cards(observer.page);
  await inventory(observer).getByText(/Sacrifice Master · Pembayaran Curse/).waitFor();
  assert.equal(await inventory(observer).getByRole("button", { name: /^Pilih/ }).count(), 0);
  const readOnlyMaster = inventory(observer).getByRole("button", { name: "Rincian Sacrifice Master", exact: true });
  await readOnlyMaster.press("Enter");
  const masterInfo = observer.page.getByRole("region", { name: "Rincian Sacrifice Master" });
  await masterInfo.getByText(/sebagai pembayaran/).waitFor();
  assert.equal(await masterInfo.getByRole("button", { name: /^Gunakan/ }).count(), 0);
  await masterInfo.getByRole("heading", { name: "Sacrifice Master" }).press("Escape");
  await readOnlyMaster.and(observer.page.locator(":focus")).waitFor();
  assert.equal(await inventory(a).getByRole("button", { name: "Pilih Sacrifice Master" }).count(), 0);

  await a.page.setViewportSize({ width: 390, height: 844 });
  await click(a.page, "Pilih Detour");
  const detour = panel(a, "Detour");
  const confirm = detour.getByRole("button", { name: "Gunakan Detour", exact: true });
  await click(detour, "Tim Barat");
  await click(detour.getByRole("group", { name: "Landmark Detour" }), stop.name);
  assert.ok(await confirm.isDisabled());
  const master = detour.getByRole("button", { name: "Sacrifice Master · Menutup 2 slot", exact: true });
  await master.click();
  await detour.getByText("2 dari 2 slot biaya tambahan dipenuhi.", { exact: true }).waitFor();
  assert.equal(await master.getAttribute("aria-pressed"), "true");
  assert.ok((await master.boundingBox()).height >= 44);
  await fit(a.page);
  await fit(b.page);
  await a.page.screenshot({ path: join(results, "claim-tabletop-sacrifice-master-390.png"), fullPage: true });
  await confirm.press("Enter");
  await status(a, "Detour digunakan.").waitFor();
  await effect(b).getByText(/Tantangan baru di Pos Hadiah 1 diblokir/).waitFor();
  await inventory(observer).waitFor({ state: "detached" });
  assert.equal((await a.send("read-claim-team-match")).match.hand.length, 0);
}

async function verifyExtraDraw(fixture) {
  const { results, advance, cards, click, fit, shortSuccess, offer } = fixture;
  const { a, b, observer, garden, stop, start, keep, panel, status } =
    await openTacticalTestRoom(fixture, "extra-draw", "3");
  const canvas = await a.page.getByTestId("tabletop-map").locator("canvas").elementHandle();
  await start(a, garden);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await keep(a, garden, ["Extra Draw"]);
  await click(a.page, "Peta");
  await shortSuccess(a, stop);
  const [earlier] = (await a.send("read-claim-team-match")).match.rewardOffers.filter(item => item.status === "pending");
  assert.equal(earlier.landmarkId, stop.id);
  await cards(a.page);
  await a.page.setViewportSize({ width: 390, height: 844 });
  await click(a.page, "Pilih Extra Draw");
  const confirm = panel(a, "Extra Draw").getByRole("button", { name: "Gunakan 1 Extra Draw", exact: true });
  assert.ok((await confirm.boundingBox()).height >= 44);
  await confirm.press("Enter");
  await status(a, "Extra Draw digunakan.").waitFor();
  const pending = actor => status(actor, "Extra Draw aktif untuk penemuan berikutnya.");
  await pending(a).waitFor();
  await observer.page.reload();
  await cards(observer.page);
  await pending(observer).waitFor();
  assert.equal(await observer.page.getByRole("button", { name: "Pilih Extra Draw" }).count(), 0);
  await cards(b.page);
  assert.equal(await pending(b).count(), 0);

  const next = { name: "Pos Hadiah 2" };
  await click(a.page, "Peta");
  await shortSuccess(a, next);
  await cards(a.page);
  await click(a.page, /^Pos Hadiah 2 ·/);
  await offer(a.page, next.name).getByText(/4 kartu tersedia · simpan hingga 2/).waitFor();
  assert.deepEqual((await a.send("read-claim-team-match")).match.rewardOffers.find(item => item.id === earlier.id), earlier);
  await pending(a).waitFor({ state: "detached" });
  await pending(observer).waitFor({ state: "detached" });
  await fit(a.page);
  await fit(b.page);
  await a.page.screenshot({ path: join(results, "claim-tabletop-extra-draw-390.png"), fullPage: true });
  await click(a.page, "Peta");
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
}

async function verifyDecoyAndStakeout(fixture) {
  const { results, advance, cards, click, fit, walkTo } = fixture;
  const { a, b, observer, garden, hall, stop, start, keep, panel, status } =
    await openTacticalTestRoom(fixture, "decoy-stakeout", "46", { "reward-1": { durationMs: 8 * 60_000 } });
  await start(a, garden);
  await start(b, hall);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await b.page.getByText(/Penemuan terakhir · Balai Uji Barat/).waitFor();
  await keep(a, garden, ["Decoy"]);
  await keep(b, hall, ["Stakeout"]);
  await click(b.page, "Pilih Stakeout");
  const watch = panel(b, "Stakeout");
  const confirm = watch.getByRole("button", { name: "Gunakan 1 Stakeout", exact: true });
  assert.ok(await confirm.isDisabled());
  await click(watch.getByRole("group", { name: "Target Stakeout" }), stop.name);
  await confirm.press("Enter");
  await status(b, "Stakeout digunakan.").waitFor();
  const signal = actor => status(actor, "Stakeout · Aktivitas Tim Timur terlihat di Pos Hadiah 1.");
  assert.equal(await signal(b).count(), 0);

  const real = { name: "Pos Hadiah 2" };
  await click(a.page, "Peta");
  await click(b.page, "Peta");
  const canvas = await b.page.getByTestId("tabletop-map").locator("canvas").elementHandle();
  await walkTo(a, real.name);
  await start(a, real);
  const marker = (actor, name) => actor.page.getByLabel("Daftar landmark").getByRole("button", {
    name: new RegExp(`${name}.*Tantangan aktif.*Tim Timur`),
  });
  const fakeMap = b.page.getByTestId("tabletop-map").getByRole("button", { name: /Pos Hadiah 1.*Tantangan aktif.*Tim Timur/ });
  await marker(b, real.name).waitFor();
  assert.equal(await signal(b).count(), 0);
  await a.page.setViewportSize({ width: 390, height: 844 });
  await cards(a.page);
  await click(a.page, "Pilih Decoy");
  const decoy = panel(a, "Decoy");
  const targets = decoy.getByRole("group", { name: "Target Decoy" });
  assert.equal(await targets.getByRole("button", { name: real.name, exact: true }).count(), 0);
  const pick = targets.getByRole("button", { name: stop.name, exact: true });
  await pick.click();
  assert.ok((await pick.boundingBox()).height >= 44);
  await click(decoy, "Gunakan 1 Decoy");
  await status(a, "Decoy digunakan.").waitFor();
  await marker(b, stop.name).waitFor();
  await fakeMap.waitFor({ state: "attached" });
  await marker(b, real.name).waitFor();
  await signal(b).waitFor();
  assert.equal(await signal(a).count(), 0);
  assert.equal(await signal(observer).count(), 0);
  assert.equal(await marker(observer, stop.name).count(), 0);
  await fit(a.page);
  await fit(b.page);
  await b.page.screenshot({ path: join(results, "claim-tabletop-stakeout-320.png"), fullPage: true });
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
  await b.page.reload();
  await signal(b).waitFor();
  assert.equal(await signal(b).count(), 1);
  advance(3 * 60_000);
  await marker(b, stop.name).waitFor({ state: "hidden" });
  await marker(b, real.name).waitFor();
}

async function verifyDoubleAgent(fixture) {
  const { results, advance, cards, click, fit } = fixture;
  const { a, b, observer, garden, hall, start, keep, panel, status } =
    await openTacticalTestRoom(fixture, "double-agent", "1");
  const canvas = await a.page.getByTestId("tabletop-map").locator("canvas").elementHandle();
  await start(a, garden);
  await start(b, hall);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await b.page.getByText(/Penemuan terakhir · Balai Uji Barat/).waitFor();
  await keep(a, garden, ["Double Agent"]);
  await keep(b, hall, ["Shield"]);

  await a.page.setViewportSize({ width: 390, height: 844 });
  await click(a.page, "Pilih Double Agent");
  const agent = panel(a, "Double Agent");
  const confirm = agent.getByRole("button", { name: "Gunakan 1 Double Agent", exact: true });
  assert.ok(await confirm.isDisabled());
  await click(agent.getByRole("group", { name: "Target Double Agent" }), "Tim Barat");
  assert.ok(await confirm.isDisabled());
  const namedCard = agent.getByLabel("Jenis kartu", { exact: true });
  await namedCard.selectOption("shield");
  assert.ok((await namedCard.boundingBox()).height >= 44);
  await confirm.press("Enter");
  await status(a, "Double Agent digunakan.").waitFor();
  const answer = actor => actor.page.getByRole("status").filter({ hasText: /Double Agent · Tim Barat memegang Shield saat diperiksa\? Ya/ });
  await answer(a).waitFor();
  assert.equal(await answer(b).count(), 0);

  await observer.page.reload();
  await cards(observer.page);
  await answer(observer).waitFor();
  assert.equal(await observer.page.getByRole("button", { name: "Pilih Double Agent" }).count(), 0);
  await click(b.page, "Pilih Shield");
  const shield = panel(b, "Shield");
  await shield.getByRole("button", { name: /Balai Uji Barat ·/ }).click();
  await click(shield, "Gunakan 1 Shield");
  await status(b, "Shield digunakan di Balai Uji Barat. Perlindungan bertambah 2 menit.").waitFor();
  assert.equal((await b.send("read-claim-team-match")).match.hand.length, 0);
  await answer(a).waitFor();
  await fit(a.page);
  await fit(b.page);
  await a.page.screenshot({ path: join(results, "claim-tabletop-double-agent-390.png"), fullPage: true });
  await click(a.page, "Peta");
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
}

async function verifyRecycle(fixture) {
  const { results, advance, cards, click, fit } = fixture;
  const { a, b, observer, garden, start, keep, panel, status } =
    await openTacticalTestRoom(fixture, "recycle", "3b");
  const canvas = await a.page.getByTestId("tabletop-map").locator("canvas").elementHandle();
  await start(a, garden);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  // Keep Recycle and Shield; Double Agent is declined ("released") and must NOT be recyclable.
  await keep(a, garden, ["Recycle", "Shield"]);
  const shieldId = (await a.send("read-claim-team-match")).match.hand.find(c => c.cardType === "shield")?.instanceId;
  assert.ok(shieldId, "Expected earned Shield instanceId");

  await cards(observer.page);
  const inventory = actor => actor.page.getByRole("list", { name: "Inventaris tim" });
  await inventory(observer).getByText("Recycle", { exact: true }).waitFor();
  assert.equal(await inventory(observer).getByRole("button", { name: "Pilih Recycle" }).count(), 0);

  // Before playing Shield, declined Double Agent is excluded and Recycle has no eligible targets.
  await click(a.page, "Pilih Recycle");
  const recyclePanel = panel(a, "Recycle");
  await recyclePanel.getByText("Belum ada kartu Defense atau Espionage yang dapat diambil kembali dari buangan tim.").waitFor();
  assert.ok(await recyclePanel.getByRole("button", { name: "Gunakan 1 Recycle", exact: true }).isDisabled());
  await click(recyclePanel, "Batal");

  // Play Shield on Taman Uji Pusat so Shield moves to Team A's played discard.
  await click(a.page, "Pilih Shield");
  const shieldPanel = panel(a, "Shield");
  await shieldPanel.getByRole("button", { name: /Taman Uji Pusat ·/ }).click();
  await click(shieldPanel, "Gunakan 1 Shield");
  await status(a, "Shield digunakan di Taman Uji Pusat. Perlindungan bertambah 2 menit.").waitFor();
  assert.deepEqual((await b.send("read-claim-team-match")).match.recyclableCards, []);

  // Recover the exact played Shield instance via keyboard at phone width (390×844) with zero overflow.
  await a.page.setViewportSize({ width: 390, height: 844 });
  await click(a.page, "Pilih Recycle");
  const target = recyclePanel.getByRole("group", { name: "Target Recycle" }).getByRole("button", { name: "Shield", exact: true });
  await target.click();
  assert.equal(await target.getAttribute("aria-pressed"), "true");
  assert.ok((await target.boundingBox()).height >= 44);
  assert.equal(await recyclePanel.getByRole("group", { name: "Target Recycle" }).getByRole("button").count(), 1);
  await fit(a.page);
  await fit(b.page);
  await a.page.screenshot({ path: join(results, "claim-tabletop-recycle-390.png"), fullPage: true });
  const confirm = recyclePanel.getByRole("button", { name: "Gunakan 1 Recycle", exact: true });
  assert.ok((await confirm.boundingBox()).height >= 44);
  await confirm.press("Enter");
  await status(a, "Shield diambil kembali ke inventaris tim.").waitFor();

  const after = (await a.send("read-claim-team-match")).match;
  assert.deepEqual(after.hand, [{ instanceId: shieldId, cardType: "shield" }]);
  assert.deepEqual(after.recyclableCards, []);
  await observer.page.reload();
  await cards(observer.page);
  await inventory(observer).getByText("Shield", { exact: true }).waitFor();
  await click(a.page, "Peta");
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
}

async function verifyEmptyPocket(fixture) {
  const { results, advance, cards, click, fit, offer } = fixture;
  // Seed "00" first 3 cards: ['empty-pocket', 'recycle', 'fortune'].
  const { a, b, observer, garden, hall, start, keep, panel, status } =
    await openTacticalTestRoom(fixture, "empty-pocket", "00");
  const canvas = await a.page.getByTestId("tabletop-map").locator("canvas").elementHandle();

  // Team A earns Empty Pocket + Recycle (sacrifice) from garden (effort 7 -> draw 3, keep 2).
  await start(a, garden);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await keep(a, garden, ["Empty Pocket", "Recycle"]);

  // Cast Empty Pocket on Tim Barat at phone width (390×844) with 44px controls & zero overflow.
  await a.page.setViewportSize({ width: 390, height: 844 });
  await click(a.page, "Pilih Empty Pocket");
  const epPanel = panel(a, "Empty Pocket");
  const targetBtn = epPanel.getByRole("group", { name: "Target Empty Pocket" }).getByRole("button", { name: "Tim Barat", exact: true });
  await targetBtn.click();
  assert.ok((await targetBtn.boundingBox()).height >= 44);
  const sacBtn = epPanel.getByRole("group", { name: "Kartu tambahan untuk dibuang" }).getByRole("button", { name: "Recycle", exact: true });
  await sacBtn.click();
  assert.ok((await sacBtn.boundingBox()).height >= 44);
  await fit(a.page);
  const confirm = epPanel.getByRole("button", { name: "Gunakan Empty Pocket", exact: true });
  assert.ok((await confirm.boundingBox()).height >= 44);
  await confirm.press("Enter");
  await status(a, "Empty Pocket digunakan.").waitFor();

  // Team B (320×640 reduced-motion viewport) sees active Empty Pocket restriction in CurseStatus.
  await b.page.getByText(/Empty Pocket · Hadiah penemuan berikutnya dibatasi maksimal simpan 1 kartu/).waitFor();
  await fit(b.page);
  await b.page.screenshot({ path: join(results, "claim-tabletop-empty-pocket-320.png"), fullPage: true });

  // Team B solves hall (effort 7 -> normally draw 3, keep 2) and is capped to simpan hingga 1; Curse clears immediately on issuance.
  await start(b, hall);
  advance(4_000);
  await b.page.getByText(/Penemuan terakhir · Balai Uji Barat/).waitFor();
  await cards(b.page);
  const hallOffer = offer(b.page, hall.name);
  await hallOffer.getByText(/3 kartu tersedia · simpan hingga 1/).waitFor();
  const choices = hallOffer.getByLabel("Kartu yang ditawarkan", { exact: true }).getByRole("button");
  await choices.nth(0).click();
  assert.equal(await choices.nth(1).isDisabled(), true, "Second card must be disabled under Empty Pocket keep-1 cap");
  await click(hallOffer, "Simpan pilihan");
  await b.page.getByText(`${hall.name} · Kartu disimpan`, { exact: true }).waitFor();
  assert.equal((await b.send("read-claim-team-match")).match.curse.active, null);
  await fit(b.page);

  await observer.page.reload();
  await click(a.page, "Peta");
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
}

async function verifyFiltering(fixture) {
  const { results, advance, cards, click, fit, offer, walkTo } = fixture;
  // Seed "1d" first 3 cards: ['fortune', 'extra-draw', 'trade-off']; next 4: ['double-agent', 'double-agent', 'shield', 'broken-signal'].
  const { a, observer, garden, hall, start, keep, panel, status } =
    await openTacticalTestRoom(fixture, "filtering", "1d");
  const canvas = await a.page.getByTestId("tabletop-map").locator("canvas").elementHandle();

  // Team A earns Fortune and Trade-off from garden (effort 7 -> draw 3, keep 2).
  await start(a, garden);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await keep(a, garden, ["Fortune", "Trade-off"]);

  // Cast Fortune at phone width (390×844) with >=44px controls, Enter confirm, and zero overflow.
  await a.page.setViewportSize({ width: 390, height: 844 });
  await click(a.page, "Pilih Fortune");
  const fortPanel = panel(a, "Fortune");
  const confirmFort = fortPanel.getByRole("button", { name: "Gunakan 1 Fortune", exact: true });
  assert.ok((await confirmFort.boundingBox()).height >= 44);
  await fit(a.page);
  await confirmFort.press("Enter");
  await status(a, "Fortune digunakan.").waitFor();

  // Fortune issues a 4-card, keep-1 offer and consumes the shared filtering limit (blocking Trade-off).
  const fortOffer = offer(a.page, "Fortune");
  await fortOffer.getByText(/4 kartu tersedia · simpan hingga 1/).waitFor();
  await click(a.page, "Pilih Trade-off");
  const blockedTradePanel = panel(a, "Trade-off");
  await blockedTradePanel.getByText(/Batas aktivasi filter sudah terpakai/).waitFor();
  assert.equal(await blockedTradePanel.getByRole("button", { name: "Gunakan 1 Trade-off", exact: true }).isDisabled(), true);
  await click(blockedTradePanel, "Batal");

  // Keep Shield from Fortune offer (ordinary card for Trade-off sacrifice); verify second selection is disabled.
  await click(fortOffer, "Shield");
  assert.equal(await fortOffer.getByRole("button", { name: "Broken Signal", exact: true }).isDisabled(), true);
  await click(fortOffer, "Simpan pilihan");
  await a.page.getByText("Fortune · Kartu disimpan", { exact: true }).waitFor();
  await a.page.screenshot({ path: join(results, "claim-tabletop-filtering-390.png"), fullPage: true });

  // Solve a second unique landmark (hall) to reset the shared filtering limit and leave its discovery offer pending.
  await click(a.page, "Peta");
  await walkTo(a, hall.name);
  await start(a, hall);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Balai Uji Barat/).waitFor();

  // Cast Trade-off paying Shield at 320×640 reduced-motion; verify independent pending discovery + Trade-off offers.
  await a.page.emulateMedia({ reducedMotion: "reduce" });
  await a.page.setViewportSize({ width: 320, height: 640 });
  await cards(a.page);
  await click(a.page, "Pilih Trade-off");
  const tradePanel = panel(a, "Trade-off");
  const sacBtn = tradePanel.getByRole("group", { name: "Kartu tambahan untuk Trade-off" }).getByRole("button", { name: "Shield", exact: true });
  await sacBtn.click();
  assert.ok((await sacBtn.boundingBox()).height >= 44);
  const confirmTrade = tradePanel.getByRole("button", { name: "Gunakan 1 Trade-off", exact: true });
  assert.ok((await confirmTrade.boundingBox()).height >= 44);
  await confirmTrade.click();
  await status(a, "Trade-off digunakan.").waitFor();

  // Both Balai Uji Barat and Trade-off offers are independently pending; select Trade-off and keep 2 cards.
  await a.page.getByLabel("Pilih penawaran hadiah", { exact: true }).getByRole("button", { name: /Trade-off ·/ }).click();
  const tradeOffer = offer(a.page, "Trade-off");
  await tradeOffer.getByText(/3 kartu tersedia · simpan hingga 2/).waitFor();
  const tradeChoices = tradeOffer.getByLabel("Kartu yang ditawarkan", { exact: true }).getByRole("button");
  await tradeChoices.nth(0).click();
  await tradeChoices.nth(1).click();
  await click(tradeOffer, "Simpan pilihan");
  await a.page.getByText("Trade-off · Kartu disimpan", { exact: true }).waitFor();
  await fit(a.page);

  // Observer sees updated hand in read-only mode after reload; MapLibre canvas stays mounted on Peta.
  await observer.page.reload();
  await cards(observer.page);
  assert.equal(await observer.page.getByRole("button", { name: /^Pilih / }).count(), 0);
  assert.equal((await a.send("read-claim-team-match")).match.hand.length, 2);
  await click(a.page, "Peta");
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
}

async function verifyWiretap(fixture) {
  const { results, advance, cards, click, fit } = fixture;
  // Seed "21" first 3 cards: ['wiretap', 'silent-hand', 'double-agent']; next 3: ['undercover', 'memory', 'double-agent'].
  const { a, b, observer, garden, hall, start, keep, panel, status } =
    await openTacticalTestRoom(fixture, "wiretap", "21");
  const canvas = await a.page.getByTestId("tabletop-map").locator("canvas").elementHandle();

  // Team A solves garden first (gets Wiretap), then Team B solves hall (gets Undercover + Double Agent).
  await start(a, garden);
  advance(4_000);
  await a.page.getByText(/Penemuan terakhir · Taman Uji Pusat/).waitFor();
  await keep(a, garden, ["Wiretap"]);

  await start(b, hall);
  advance(4_000);
  await b.page.getByText(/Penemuan terakhir · Balai Uji Barat/).waitFor();
  await keep(b, hall, ["Undercover", "Double Agent"]);

  // Team A activates Wiretap on Tim Barat at phone width (390×844) with >=44px controls, Enter confirm, and zero overflow.
  await a.page.setViewportSize({ width: 390, height: 844 });
  await click(a.page, "Pilih Wiretap");
  const wtPanel = panel(a, "Wiretap");
  const targetBtn = wtPanel.getByRole("group", { name: "Target Wiretap" }).getByRole("button", { name: "Tim Barat", exact: true });
  await targetBtn.click();
  assert.ok((await targetBtn.boundingBox()).height >= 44);
  const confirmWt = wtPanel.getByRole("button", { name: "Gunakan 1 Wiretap", exact: true });
  assert.ok((await confirmWt.boundingBox()).height >= 44);
  await fit(a.page);
  await confirmWt.press("Enter");
  await status(a, "Wiretap digunakan.").waitFor();
  await a.page.getByRole("status").filter({ hasText: /Wiretap aktif · Tim Barat/ }).waitFor();

  // Team B casts Double Agent querying Shield on Tim Timur, then Undercover.
  await click(b.page, "Pilih Double Agent");
  const daPanel = panel(b, "Double Agent");
  await daPanel.getByRole("group", { name: "Target Double Agent" }).getByRole("button", { name: "Tim Timur", exact: true }).click();
  await daPanel.getByLabel("Jenis kartu").selectOption("shield");
  await click(daPanel, "Gunakan 1 Double Agent");
  await status(b, "Double Agent digunakan.").waitFor();

  await click(b.page, "Pilih Undercover");
  const ucPanel = panel(b, "Undercover");
  await click(ucPanel, "Gunakan 1 Undercover");
  await status(b, "Undercover digunakan.").waitFor();

  // Team A sees strictly allowlisted Intel Wiretap (no queried card name, no yes/no result, no target for Undercover).
  const intel = actor => actor.page.getByRole("region", { name: "Intel Wiretap" });
  await intel(a).getByText("Tim Barat menggunakan Double Agent pada Tim Timur", { exact: true }).waitFor();
  await intel(a).getByText("Tim Barat menggunakan Undercover", { exact: true }).waitFor();
  const intelText = await intel(a).textContent();
  assert.equal(intelText.includes("Shield"), false, `Wiretap leaked queried card: ${intelText}`);
  assert.equal(await intel(b).count(), 0);
  await a.page.screenshot({ path: join(results, "claim-tabletop-wiretap-390.png"), fullPage: true });

  // Reduced-motion 320×640 check + observer reload deduplication.
  await a.page.emulateMedia({ reducedMotion: "reduce" });
  await a.page.setViewportSize({ width: 320, height: 640 });
  await fit(a.page);
  await observer.page.reload();
  await cards(observer.page);
  assert.equal(await intel(observer).getByRole("listitem").count(), 2);
  await intel(observer).getByText("Tim Barat menggunakan Double Agent pada Tim Timur", { exact: true }).waitFor();
  await intel(observer).getByText("Tim Barat menggunakan Undercover", { exact: true }).waitFor();
  assert.equal(await observer.page.getByRole("button", { name: /^Pilih / }).count(), 0);
  await click(a.page, "Peta");
  assert.equal(await canvas.evaluate(node => node.isConnected), true);
}

async function verifyBlokMPreview({ origin, databasePath, east, west, outsider, click, fit, results }) {
  const seedScript = fileURLToPath(new URL("../../api/scripts/seed-official.mjs", import.meta.url));
  const out = JSON.parse(execFileSync("node", [
    seedScript, "--mode", "preview", "--edition", "rediscover-blok-m", "--version", "1",
    "--organizer", east.user.userId, "--db", databasePath,
  ], { encoding: "utf8" }));
  assert.equal(out.ok, true);
  assert.equal(out.results[0].status, "seeded");

  // E15d: Verify /catalog hides private candidate from outsider and denies direct preview deep link.
  await outsider.page.setViewportSize({ width: 390, height: 844 });
  await outsider.page.goto(`${origin}/catalog`);
  await outsider.page.getByRole("region", { name: "Edisi resmi" })
    .locator('[data-pack-id="official-jakarta-compact-seek"]').waitFor();
  assert.equal(await outsider.page.getByTestId("catalog-private-previews").count(), 0);
  assert.equal(await outsider.page.getByText(/Rediscover Blok M/).count(), 0);
  await outsider.page.goto(`${origin}/catalog?preview=official-rediscover-blok-m&version=1`);
  await outsider.page.getByTestId("catalog-preview-unavailable").waitFor();
  assert.equal(await outsider.page.getByText(/Rediscover Blok M/).count(), 0);

  // E15d: Organizer sees unmistakable private preview section in /catalog at 390×844 & 320×640, with truthful v2 metadata and Studio entry.
  await east.page.setViewportSize({ width: 390, height: 844 });
  await east.page.goto(`${origin}/catalog`);
  const previewSection = east.page.getByTestId("catalog-private-previews");
  await previewSection.waitFor();
  const previewCard = previewSection.locator('[data-preview-pack-id="official-rediscover-blok-m"]');
  await previewCard.click();
  const detail = east.page.getByTestId("catalog-preview-detail");
  await detail.waitFor();
  await detail.getByTestId("preview-unverified-badge").waitFor();
  await detail.getByText(/16 lokasi · tanpa zona/).waitFor();
  await detail.getByText(/Jalan kaki/).waitFor();
  await detail.getByText(/120 menit/).waitFor();
  const detailText = await detail.innerText();
  assert.equal(/kuasai zona|Main Solo/i.test(detailText), false, `Old zone/solo copy leaked: ${detailText}`);
  const studioBtn = detail.getByRole("button", { name: "Siapkan di Studio Kreator", exact: true });
  assert.ok((await studioBtn.boundingBox()).height >= 44);
  await fit(east.page);
  await east.page.setViewportSize({ width: 320, height: 640 });
  await fit(east.page);
  await east.page.setViewportSize({ width: 390, height: 844 });
  await studioBtn.click();
  await east.page.getByText("Rediscover Blok M (Kandidat Privat)").first().click();
  await east.page.getByRole("heading", { name: "Competitive Tabletop", exact: true }).waitFor();
  await east.page.getByRole("status").filter({ hasText: /dimuat otomatis/ }).waitFor();
  await fit(east.page);

  // Fill only the second captain ID — routes & challenges are preloaded with zero manual JSON import.
  await east.page.getByRole("group", { name: "Tim Barat" }).getByLabel("ID akun kapten").fill(west.user.userId);
  const blokMLink = `${origin}/?play=claim-tabletop&pack=official-rediscover-blok-m&version=1`;
  await Promise.all([
    east.page.waitForURL(blokMLink),
    click(east.page, "Bekukan draf dan buat lobi"),
  ]);

  await west.page.goto(blokMLink);
  await outsider.page.goto(blokMLink);
  await outsider.page.getByRole("alert").getByText(/Ruang belum tersedia/).waitFor();
  await click(east.page, "Tim siap");
  await click(west.page, "Tim siap");
  await click(east.page, "Mulai pertandingan");
  await east.page.getByTestId("tabletop-map").locator("canvas").waitFor();
  await east.page.getByLabel("Daftar landmark").getByRole("button", { name: /Taman Literasi Martha Christina Tiahahu/ }).waitFor();
  assert.equal(await east.page.getByLabel("Daftar landmark").getByRole("button").count(), 16);
  await fit(east.page);
  await east.page.screenshot({ path: join(results, "claim-tabletop-blok-m-390.png"), fullPage: true });
}
