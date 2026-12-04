import assert from "node:assert/strict";
import { join } from "node:path";
import { createSoloServer } from "../../api/dist/index.js";
import { claimTeamDraft } from "../../api/test/fixtures/claim-team-draft.mjs";
import { buildLargeTestPhotoFile } from "./photo-fixtures.mjs";
import { signInQaContext } from "./studio-navigation.mjs";

export async function verifyClaimFieldPreview(browser, staticDir, results) {
  const contexts = [];
  let clock = 1_800_000_000_000;
  const server = createSoloServer({ databasePath: ":memory:", staticDir, allowSandboxAuthOtp: true, now: () => clock });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const packId = "qa-jakarta-field";
    const version = 1;
    const bundle = claimTeamDraft(packId);
    Object.assign(bundle.pack.session, {
      ownershipPolicy: "first-claim", startPolicy: "dispersed", durationMs: 480 * 60_000, rewardPolicy: "extended-effort",
    });
    const [point] = bundle.pack.geography.landmarks;
    point.district = "Uji";
    point.challenge = {
      effortMinutes: 19, timeLimitMs: 3 * 60_000,
      steps: [
        { primitive: "observation_input", prompt: "Jawaban sintetis", inputMode: "text", acceptedAnswers: ["taman"] },
        { primitive: "photo_proof", prompt: "Foto sintetis" },
      ],
    };
    const second = {
      ...point, id: "q2", name: "Taman Kedua", longitude: 106.805,
      challenge: { ...point.challenge, steps: point.challenge.steps.slice(0, 1) },
    };
    bundle.pack.geography.landmarks.push(second);
    const field = `${origin}/?play=claim-field-preview&pack=${packId}&version=1`;
    const makeActor = async name => {
      clock += 16 * 60_000;
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      contexts.push(context);
      const { user } = await signInQaContext(context, origin, `jakarta-field-${name}@kelana.test`);
      return {
        id: user.userId,
        context,
        page: await context.newPage(),
        send: async (type, extra = {}, status = 200) => {
          const response = await context.request.post(`${origin}/api/rulebooks`, {
            data: { type, packId, version, ...extra },
          });
          const data = await response.json();
          assert.equal(response.status(), status, JSON.stringify(data));
          return data;
        },
      };
    };
    const actors = [];
    for (const name of ["host", "east", "east-member", "west", "west-member", "outsider"]) actors.push(await makeActor(name));
    const [host, east, eastMember, west, westMember, outsider] = actors;
    await host.send("save-draft", { ...bundle, rehashSnapshot: true });
    const eastTeam = { teamId: "east", captainId: east.id, memberIds: [east.id, eastMember.id] };
    const westTeam = { teamId: "west", captainId: west.id, memberIds: [west.id, westMember.id] };
    for (const roster of [[eastTeam], [eastTeam, { ...westTeam, memberIds: [west.id] }],
      [eastTeam, { ...westTeam, memberIds: [west.id, westMember.id, outsider.id, host.id] }]]) {
      assert.equal((await host.send("create-claim-team-lobby", { roster }, 400)).error, "invalid-team-roster");
    }
    await outsider.send("read-claim-team-lobby", {}, 404);
    await host.page.goto(`${origin}/?play=rulebook-studio&studio=editor&format=claim-the-city&draft=${packId}&version=1`);
    const setup = host.page.getByRole("region", { name: "Siapkan ruang lapangan privat" });
    await setup.getByText("Susun tim lapangan", { exact: true }).click();
    const count = setup.getByLabel("Jumlah tim lapangan");
    await count.selectOption("4");
    await setup.getByRole("group", { name: "Tim Utara" }).waitFor();
    await count.selectOption("2");
    for (const [name, captain, member] of [["Tim Timur", east, eastMember], ["Tim Barat", west, westMember]]) {
      const group = setup.getByRole("group", { name });
      await group.getByLabel("ID akun kapten").fill(captain.id);
      await group.getByLabel("ID anggota lain").fill(member.id);
    }
    await setup.getByRole("button", { name: "Buat lobi lapangan" }).click();
    await host.page.waitForURL(field);
    const startMatch = host.page.getByRole("button", { name: "Mulai pertandingan" });
    await startMatch.waitFor();
    assert.ok(await startMatch.isDisabled());
    const briefing = host.page.getByRole("region", { name: "Panduan keberangkatan" });
    assert.match(await briefing.innerText(), /tempat berbeda.*8 jam/s);
    assert.match(await briefing.innerText(), /jam buka.*tarif.*Berhenti di tempat aman/s);
    await host.page.screenshot({ path: join(results, "claim-field-briefing-390.png"), fullPage: true });
    await east.page.goto(field);
    await east.page.getByRole("button", { name: "Tim siap" }).click();
    await west.send("set-claim-team-ready", { ready: true });
    assert.equal((await west.send("start-claim-team-match", {}, 403)).error, "organizer-only");
    assert.equal((await host.send("start-claim-team-match", { durationMs: 60_000 }, 400)).error, "invalid-request");
    clock += 9 * 60_000;
    await startMatch.click();
    const started = await host.send("read-claim-team-match");
    assert.equal(started.match.deadline, clock + 480 * 60_000);
    assert.equal(started.tabletop, undefined);
    const map = east.page.getByRole("region", { name: "Peta dan landmark" });
    await map.waitFor();
    const landmark = east.page.getByLabel("Daftar landmark").getByRole("button", { name: new RegExp(point.name) });
    await landmark.click();
    assert.match(await map.innerText(), /Kecamatan Uji/);
    await map.getByText("Upaya tantangan · 19 menit", { exact: true }).waitFor();
    await map.getByText("Hadiah dasar · Tarik hingga 4 kartu, simpan hingga 2.", { exact: true }).waitFor();
    assert.equal(await east.page.getByText("Jawaban sintetis", { exact: true }).count(), 0);
    assert.equal(await east.page.getByTestId("tabletop-map").locator('[data-map-point="start"]').count(), 0);
    await east.page.evaluate(({ latitude, longitude, timestamp }) => {
      Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
        value: (onSuccess, onFailure) => {
          if (window.fixtureGpsGranted) onSuccess({ coords: { latitude, longitude, accuracy: 15 }, timestamp });
          else onFailure({ code: 1, message: "Synthetic permission denial" });
        },
      });
    }, { latitude: point.latitude, longitude: point.longitude, timestamp: clock });
    await east.page.getByRole("button", { name: "Mulai tantangan" }).click();
    await east.page.getByRole("alert").filter({ hasText: /Izin lokasi ditolak/ }).waitFor();
    assert.equal((await east.send("read-claim-team-match")).match.attempt, null);
    await east.page.evaluate(() => { window.fixtureGpsGranted = true; });
    await east.page.getByRole("button", { name: "Mulai tantangan" }).click();
    await east.page.getByLabel("Jawaban sintetis").fill("taman");
    await east.page.getByLabel("Foto sintetis").setInputFiles(buildLargeTestPhotoFile(64, 64));
    const fix = { latitude: point.latitude, longitude: point.longitude, accuracy: 15, timestamp: clock };
    await west.send("claim-team-match-action", { action: { type: "start", actionId: "west-start", landmarkId: point.id, fix } });
    await east.page.getByRole("button", { name: "Kirim jawaban" }).click();
    await east.page.getByRole("heading", { name: "Penemuan terkonfirmasi" }).waitFor();
    await west.page.goto(field);
    await west.page.getByText(/Tantangan dibatalkan tanpa jeda/).waitFor();
    await west.page.getByLabel("Daftar landmark").getByRole("button", { name: new RegExp(point.name) }).click();
    await west.page.getByText("Sudah diklaim permanen. Pilih landmark lain.").waitFor();
    assert.ok(await west.page.getByRole("button", { name: "Mulai tantangan" }).isDisabled());
    const secondFix = { ...fix, longitude: second.longitude };
    const { attemptId } = await west.send("claim-team-match-action", { action: {
      type: "start", actionId: "west-second-start", landmarkId: second.id, fix: secondFix,
    } });
    await west.send("claim-team-match-action", { action: {
      type: "submit", actionId: "west-second-submit", attemptId, fix: secondFix, responses: [{ inputValue: "taman" }],
    } });
    await west.page.reload();
    await west.page.getByLabel("Daftar landmark").getByRole("button", { name: new RegExp(point.name) }).waitFor();
    assert.ok(await west.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    clock = started.match.deadline;
    await west.page.getByText("Lainnya", { exact: true }).click();
    await west.page.getByRole("button", { name: "Perbarui ruang" }).click();
    const result = (await west.send("read-claim-team-match")).match.result;
    assert.equal(result.endedAt, started.match.deadline);
    assert.deepEqual(new Set(result.winnerTeamIds), new Set(["east", "west"]));
    const summary = west.page.getByRole("region", { name: "Hasil akhir" });
    await summary.getByRole("heading", { name: /Tim Timur.*Tim Barat.*menang bersama|Tim Barat.*Tim Timur.*menang bersama/ }).waitFor();
    assert.equal(await summary.locator("tr[data-winner] small").filter({ hasText: "Seri" }).count(), 2);
    assert.deepEqual(await summary.getByRole("columnheader").allTextContents(), ["Peringkat", "Tim", "Poin"]);
    const openHistory = page => page.getByRole("button", { name: "Riwayat", exact: true }).press("Enter");
    const history = west.page.getByRole("region", { name: "Riwayat privat" });
    const pending = Promise.withResolvers();
    await west.page.route("**/api/rulebooks", async route => {
      if (route.request().postDataJSON()?.type !== "read-claim-team-history") return route.continue();
      await pending.promise;
      await route.fulfill({ status: 503, json: { ok: false } });
    });
    try {
      await openHistory(west.page);
      await history.getByRole("status").filter({ hasText: "Memuat riwayat" }).waitFor();
    } finally {
      pending.resolve();
    }
    await history.getByRole("alert").filter({ hasText: "Riwayat belum dimuat" }).waitFor();
    await west.page.unroute("**/api/rulebooks");
    await history.getByRole("button", { name: "Coba muat ulang" }).press("Enter");
    const accepted = west.page.getByText("Foto diterima · 1 bukti", { exact: true });
    await accepted.waitFor();
    await history.getByLabel("Tim", { exact: true }).selectOption("west");
    await history.getByLabel("Aktivitas", { exact: true }).selectOption("movement");
    await history.getByText("Belum ada catatan yang cocok.").waitFor();
    await history.getByRole("button", { name: "Tampilkan semua catatan" }).press("Enter");
    await accepted.waitFor();
    await history.getByRole("button", { name: "Lihat foto yang tersedia" }).click();
    await history.getByText("Tidak ada foto yang tersedia untuk ditampilkan.").waitFor();
    await west.page.getByRole("button", { name: "Hasil", exact: true }).press("Enter");
    await west.page.waitForFunction(() => document.activeElement?.textContent.endsWith("menang bersama"));
    assert.ok(await west.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await west.page.screenshot({ path: join(results, "claim-jakarta-result-shared-390.png"), fullPage: true });

    await eastMember.page.setViewportSize({ width: 1120, height: 850 });
    await eastMember.page.goto(field);
    await openHistory(eastMember.page);
    await eastMember.page.getByRole("button", { name: "Lihat foto yang tersedia" }).click();
    const photo = eastMember.page.getByRole("link", { name: /^Buka foto 1/ });
    await photo.waitFor();
    const photoUrl = origin + await photo.getAttribute("href");
    const authorized = await eastMember.context.request.get(photoUrl);
    assert.equal(authorized.status(), 200);
    assert.match(authorized.headers()["cache-control"], /private.*no-store/);
    assert.equal((await west.context.request.get(photoUrl)).status(), 403);
    assert.equal((await fetch(photoUrl)).status, 401);
    await eastMember.page.screenshot({ path: join(results, "claim-jakarta-history-desktop.png"), fullPage: true });
    clock += 24 * 60 * 60 * 1000;
    await eastMember.page.getByRole("button", { name: "Perbarui daftar foto" }).click();
    await eastMember.page.getByText("Tidak ada foto yang tersedia untuk ditampilkan.").waitFor();
    await eastMember.page.getByText("Foto diterima · 1 bukti", { exact: true }).waitFor();
    assert.equal((await eastMember.context.request.get(photoUrl)).status(), 404);
    await outsider.send("read-claim-team-match", {}, 404);
    console.log("Private Jakarta field briefing, mock GPS, shared win, history and photo expiry passed");
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await new Promise(resolve => server.close(resolve));
  }
}
