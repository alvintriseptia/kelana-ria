import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  const rewardStops = [7, 5, 3].map((effortMinutes, index) => ({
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
  const contexts = [];
  let clock = 1_800_000_000_000;
  let port = 0;
  let server;
  async function startServer() {
    server = createSoloServer({
      databasePath: join(directory, "tabletop.sqlite"), staticDir, now: () => clock, allowSandboxAuthOtp: true,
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
    await west.page.route("**/api/map/config", route => route.fulfill({ json: {
      mode: "geoapify-vector", styleUrl: "/tabletop-missing-style.json", attribution: "Synthetic",
    } }));
    await west.page.route("**/tabletop-missing-style.json", route => route.abort());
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
    const westLobby = await west.send("read-claim-team-lobby");
    assert.deepEqual(westLobby.lobby.roster.map(team => team.teamId), ["west"]);
    await click(east.page, "Tim siap");
    await click(west.page, "Tim siap");
    await click(east.page, "Mulai pertandingan");
    await east.page.getByTestId("tabletop-map").locator("canvas").waitFor();
    const canvas = await east.page.getByTestId("tabletop-map").locator("canvas").elementHandle();
    await click(east.page, "Skor");
    await click(east.page, "Peta");
    assert.equal(await canvas.evaluate(node => node.isConnected), true);
    await west.page.getByText(/Peta belum dapat dibuka/).waitFor();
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
    assert.doesNotMatch(await west.page.locator(".claim-tabletop").innerText(), /synthetic-answer|Pertanyaan draf/);
    await stopServer();
    advance(5_000);
    await startServer();
    await west.page.reload();
    await west.page.getByText(/Tantangan virtual di Taman Uji Pusat sedang berlangsung/).waitFor();
    assert.deepEqual((await east.send("read-claim-team-match")).match.attempt, eastAttempt);
    advance(55_000);
    await east.page.getByText(/Penemuan terakhir · Taman Uji Pusat · Klaim diperoleh/).waitFor();
    await west.page.getByRole("button", { name: "Ikut antrean" }).waitFor();
    await cards(west.page);
    const westOffer = offer(west.page, garden.name);
    await westOffer.waitFor();
    const queueButton = await west.page.getByRole("button", { name: "Ikut antrean" }).boundingBox();
    const rewardPanel = await westOffer.boundingBox();
    assert.ok(queueButton.height >= 44 && queueButton.y < rewardPanel.y);
    const decisionBottom = await west.page.getByRole("button", { name: "Ikut antrean" }).evaluate(button =>
      button.getBoundingClientRect().bottom + window.scrollY);
    assert.ok(decisionBottom <= west.page.viewportSize().height, "Wait should be reachable in the first phone viewport");
    assert.ok((await westOffer.getByRole("button", { name: "Lewati hadiah" }).boundingBox()).height >= 44);
    const westCards = (await west.send("read-claim-team-match")).match.rewardOffers[0].cards;
    const eastCards = (await east.send("read-claim-team-match")).match.rewardOffers[0].cards;
    assert.ok(!westCards.some(card => eastCards.some(eastCard => eastCard.instanceId === card.instanceId)));
    await fit(west.page);
    await click(west.page, "Ikut antrean");
    await west.page.getByText(/Posisi antrean 1/).waitFor();
    await west.page.screenshot({ path: join(results, "claim-tabletop-queue-320.png"), fullPage: true });
    await click(east.page, "Kunci permanen");
    await click(east.page, "Gunakan token kunci");
    await west.page.getByText(/Dibatalkan karena landmark dikunci/).waitFor();
    assert.equal(await canvas.evaluate(node => node.isConnected), true);

    await cards(east.page);
    await chooseCard(offer(east.page, garden.name), 0);
    await click(east.page, "Peta");
    await shortSuccess(east, rewardStops[0]);
    await east.page.getByRole("button", { name: "Kartu (2)", exact: true }).click();
    const firstReward = offer(east.page, garden.name);
    const secondReward = offer(east.page, rewardStops[0].name);
    await east.page.getByRole("button", { name: /^Pos Hadiah 1 ·/ }).click();
    await chooseCard(secondReward, 0);
    await chooseCard(secondReward, 1);
    await click(secondReward, "Simpan pilihan");
    await inventory(east.page).nth(1).waitFor();
    assert.equal(await firstReward.getByLabel("Kartu yang ditawarkan").getByRole("button").first().getAttribute("aria-pressed"), "true");
    await chooseCard(firstReward, 1);
    await click(firstReward, "Simpan pilihan");
    await inventory(east.page).nth(3).waitFor();
    await click(east.page, "Peta");
    assert.equal(await canvas.evaluate(node => node.isConnected), true);

    await shortSuccess(east, rewardStops[1]);
    await cards(east.page);
    const thirdReward = offer(east.page, rewardStops[1].name);
    await chooseCard(thirdReward, 0);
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
    await east.page.getByRole("heading", { name: "Riwayat virtual" }).waitFor();
    await east.page.getByRole("combobox", { name: /Aktivitas/ }).selectOption("challenge");
    await east.page.getByText(/Hasil tantangan virtual gagal/).waitFor();
    await fit(east.page);
    await east.page.screenshot({ path: join(results, "claim-tabletop-results-390.png"), fullPage: true });
    console.log(`Competitive Tabletop passed on Chromium ${browser.version()} at 1280×900, 390×844 and 320×640 (synthetic)`);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await stopServer();
    await rm(directory, { force: true, recursive: true });
  }
}
