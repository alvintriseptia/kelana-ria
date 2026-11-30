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
    await click(west.page, "Ikut antrean");
    await west.page.getByText(/Posisi antrean 1/).waitFor();
    await west.page.screenshot({ path: join(results, "claim-tabletop-queue-320.png"), fullPage: true });
    await click(east.page, "Kunci permanen");
    await click(east.page, "Gunakan token kunci");
    await west.page.getByText(/Dibatalkan karena landmark dikunci/).waitFor();
    assert.equal(await canvas.evaluate(node => node.isConnected), true);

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
