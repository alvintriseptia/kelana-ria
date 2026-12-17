import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createSoloServer } from "../../api/dist/index.js";
import { contrastRatio } from "./contrast.mjs";
import { expectGameCue, feedbackTrace, observeGameFeedback, resetFeedbackTrace } from "./game-feedback.mjs";
import { signInQaContext } from "./studio-navigation.mjs";

const apiPath = "**/api/rulebooks";
const tablet = { width: 1140, height: 850 };
const phone = { width: 390, height: 844 };

async function send(context, origin, data) {
  const response = await context.request.post(origin + "/api/rulebooks", { data });
  const body = await response.json();
  assert.equal(response.status(), 200, JSON.stringify(body));
  return body;
}

async function assertFits(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

const tab = (page, name) => page.getByRole("navigation", { name: "Tampilan pertandingan" }).getByRole("button", { name });
const boardVisible = page => page.locator("[data-player-board]").waitFor();
const ownScore = page => page.getByRole("table", { name: "Klasemen tim" }).locator("[data-own]");
const points = row => row.locator("td").nth(1);
const choosePlace = (page, name) => page.locator(".tabletop-landmarks").getByRole("button", { name: new RegExp(name) });

export async function verifyClaimPlayerMove(captain, teammate, roomUrl, edition, results) {
  const page = captain.page;
  const member = teammate.page;
  const firstClaim = edition === "jakarta-edition";
  await Promise.all([observeGameFeedback(page), observeGameFeedback(member)]);
  await Promise.all([page.reload(), member.reload()]);
  const pack = JSON.parse(await readFile(new URL(`../../api/packs/official/${edition}/v1/pack.json`, import.meta.url)));
  const [point] = pack.geography.landmarks;
  const [step] = point.challenge.steps;
  const url = new URL(roomUrl);
  const room = { packId: pack.meta.packId, version: 1, publicRoom: url.searchParams.get("claimRoom"), roomMode: "real-gps" };
  const readMatch = () => send(captain.context, url.origin, { ...room, type: "read-claim-team-match" });
  await Promise.all([boardVisible(page), boardVisible(member)]);
  const initial = await readMatch();
  assert.equal(initial.match.attempt, null);
  const map = page.getByTestId("tabletop-map");
  const detail = page.getByRole("dialog", { name: point.name, exact: true });
  const checkIn = detail.getByRole("button", { name: "Periksa posisi" });
  const title = detail.getByRole("heading", { name: point.name, exact: true });
  const task = detail.getByRole("form", { name: "Tantangan aktif" });
  await tab(page, "Skor").press("Enter");
  await expectGameCue(page, "press");
  await ownScore(page).getByText("Tim kamu").waitFor();
  assert.equal(await points(ownScore(page)).innerText(), "0");
  await ownScore(page).getByText("Seri", { exact: true }).waitFor();
  const columns = page.getByRole("columnheader");
  assert.deepEqual(await columns.allTextContents(), firstClaim
    ? ["Peringkat", "Tim", "Poin"] : ["Peringkat", "Tim", "Dikuasai", "Penemuan"]);
  await assertFits(page);
  assert.ok(await contrastRatio(tab(page, "Skor")) >= 4.5);
  const captainTransfer = page.getByText("Ganti kapten", { exact: true });
  if (await captainTransfer.count()) {
    await captainTransfer.click();
    const captainMenu = page.locator("details.tabletop-captain-menu[open]");
    await captainMenu.waitFor();
    assert.equal(await captainMenu.evaluate(el => getComputedStyle(el).position), "static");
    assert.ok(await contrastRatio(captainMenu.locator("select").first()) >= 4.5);
    assert.ok(await contrastRatio(captainMenu.getByRole("button", { name: "Alihkan kapten" }).first()) >= 4.5);
    await captainTransfer.click();
  }
  await tab(page, "Kartu").press("Enter");
  await page.getByText("Belum ada penawaran aktif.").waitFor();
  await page.getByText("0 dari 5 kartu", { exact: true }).waitFor();
  await tab(page, "Peta").press("Enter");
  const memberMenu = member.locator(".tabletop-header > .tabletop-menu > summary");
  await memberMenu.click();
  const sound = member.getByRole("button", { name: "Suara permainan", exact: true });
  assert.equal(await sound.innerText(), "");
  assert.equal(await sound.locator("svg").count(), 1);
  await sound.click();
  assert.equal(await sound.getAttribute("aria-pressed"), "false");
  const vibration = member.getByRole("button", { name: "Getaran", exact: true });
  await vibration.click();
  assert.equal(await vibration.getAttribute("aria-pressed"), "true");
  await member.keyboard.press("Escape");
  if (await memberMenu.evaluate(summary => summary.parentElement.open)) await memberMenu.click();
  await resetFeedbackTrace(member);
  assert.ok(await page.evaluate(() => Array.from(document.querySelectorAll(".tabletop-tabs button"))
    .every(button => button.getBoundingClientRect().height >= 44)));

  if (!firstClaim) {
    await member.getByText(/Peta belum dapat dibuka/).waitFor();
    await choosePlace(member, point.name).click();
    assert.equal(await member.getByRole("button", { name: "Periksa posisi" }).count(), 0);
    await member.getByRole("button", { name: "Kembali ke peta" }).click();
    await map.locator("canvas").waitFor();
    assert.equal(await page.locator(".tabletop-landmarks").count(), 0, "Landmark list must not render when Claim map is active");
    const marker = map.locator(`[data-map-point="${point.id}"]`);
    const oldPosition = await marker.evaluate(el => {
      window.claimMapCanvas = document.querySelector('[data-testid="tabletop-map"] canvas');
      return el.style.transform;
    });
    const box = await map.boundingBox();
    assert.ok(box.height >= 500, `Expected full-screen Claim map height >= 500px, got ${box.height}`);
    await page.mouse.move(box.x + box.width / 4, box.y + box.height / 4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 4 + 55, box.y + box.height / 4 + 38, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(({ id, position }) =>
      document.querySelector(`[data-map-point="${id}"]`)?.style.transform !== position,
    { id: point.id, position: oldPosition });
    await tab(page, "Skor").press("Enter");
    await tab(page, "Peta").press("Enter");
    assert.ok(await map.locator("canvas").evaluate(el => el === window.claimMapCanvas));
    assert.notEqual(await marker.evaluate(el => el.style.transform), oldPosition);
    await page.screenshot({ path: join(results, "claim-player-peta-390.png"), animations: "disabled" });
  }

  await map.locator(`button[data-map-point="${point.id}"]`).press("Enter");
  await title.waitFor();
  const directions = detail.getByTestId("claim-landmark-directions-link");
  const directionsUrl = new URL(await directions.getAttribute("href"));
  assert.equal(directionsUrl.origin + directionsUrl.pathname, "https://www.google.com/maps/dir/");
  assert.equal(directionsUrl.searchParams.get("destination"), `${point.latitude},${point.longitude}`);
  assert.ok(await title.evaluate(el => el === document.activeElement));
  assert.equal(Math.round((await detail.boundingBox()).height), page.viewportSize().height);
  const backSize = await detail.getByRole("button", { name: "Kembali ke peta", exact: true }).boundingBox();
  assert.ok(backSize.width >= 160 && backSize.height >= 48, "The back button needs a 160×48 px target");
  await detail.getByText(`${point.challenge.timeLimitMs / 60_000}:00`, { exact: true }).waitFor();
  assert.equal(await page.getByText(step.prompt, { exact: true }).count(), 0);
  await page.keyboard.press("Escape");
  await detail.waitFor({ state: "hidden" });
  const marker = map.locator(`button[data-map-point="${point.id}"]`);
  assert.ok(await marker.evaluate(el => el === document.activeElement));
  if (!firstClaim) assert.ok(await map.locator("canvas").evaluate(el => el === window.claimMapCanvas));
  await marker.press("Enter");
  if (!firstClaim) {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 430, height: 932 });
    await detail.waitFor();
    assert.equal(Math.round((await detail.boundingBox()).height), 932);
    await assertFits(page);
    await page.screenshot({ path: join(results, "claim-player-brief-430.png"), animations: "disabled" });
    await page.setViewportSize(size);
  }
  await title.waitFor();

  await page.evaluate(({ latitude, longitude, timestamp }) => {
    window.claimGpsMode = "denied";
    Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
      value: (accept, reject) => {
        const mode = window.claimGpsMode;
        if (mode === "denied") reject({ code: 1 });
        else accept({
          coords: { latitude: latitude + (mode === "far" ? 0.02 : 0), longitude, accuracy: 12 },
          timestamp: timestamp - (mode === "stale" ? 60_000 : 0),
        });
      },
    });
  }, { latitude: point.latitude, longitude: point.longitude, timestamp: initial.match.now });
  if (!firstClaim) {
    for (const [mode, message] of [["denied", /Izin lokasi ditolak/], ["far", /harus sudah tiba/], ["stale", /Lokasi sudah kedaluwarsa/]]) {
      await page.evaluate(value => { window.claimGpsMode = value; }, mode);
      await checkIn.click();
      await detail.getByRole("alert").filter({ hasText: message }).waitFor();
      assert.equal((await readMatch()).match.attempt, null);
    }
  }
  await page.evaluate(() => { window.claimGpsMode = "valid"; });
  await resetFeedbackTrace(page);
  await checkIn.click();
  await task.waitFor();
  await expectGameCue(page, "confirm");
  await member.getByRole("button", { name: "Lihat tantangan" }).click();
  const memberTask = member.getByRole("form", { name: "Tantangan aktif" });
  await memberTask.getByRole("list", { name: "Langkah tantangan" }).waitFor();
  for (const step of point.challenge.steps) await memberTask.getByText(step.prompt, { exact: true }).waitFor();
  assert.equal(await memberTask.locator("input").count(), 0);
  await assertFits(member);

  const answer = step.primitive === "observation_input"
    ? task.getByRole("textbox", { name: step.inputMode === "number" ? "Jawaban angka" : "Jawaban teks", exact: true })
    : task.getByRole("radio", { name: step.choices.find(choice => choice.id === step.correctChoiceId).label });
  if (step.primitive === "observation_input") await answer.fill(step.acceptedAnswers[0]);
  else await answer.check();
  await detail.getByRole("button", { name: "Kembali ke peta" }).click();
  await task.waitFor({ state: "hidden" });
  await tab(page, "Skor").press("Enter");
  assert.equal(await points(ownScore(page)).innerText(), "0");
  await page.getByRole("button", { name: "Lanjutkan tantangan" }).press("Enter");
  await task.waitFor();
  if (step.primitive === "observation_input") assert.equal(await answer.inputValue(), step.acceptedAnswers[0]);
  else assert.ok(await answer.isChecked());

  const pause = Promise.withResolvers();
  const requests = [];
  let verifying = false;
  let reads = 0;
  await page.route(apiPath, async route => {
    const request = route.request().postDataJSON();
    if (verifying && request?.type === "read-claim-team-match") reads++;
    if (request?.action?.type !== "submit") return route.continue();
    requests.push(request.action);
    if (requests.length > 1) return route.continue();
    await pause.promise;
    if (firstClaim) await route.fetch();
    return route.abort("connectionreset");
  });
  try {
    await task.getByRole("button", { name: "Kirim jawaban" }).click();
    await page.getByRole("button", { name: "Mengirim jawaban…" }).waitFor();
    await member.getByRole("button", { name: "Kembali ke peta" }).click();
    await tab(member, "Skor").press("Enter");
    assert.equal(await points(ownScore(member)).innerText(), "0");
    assert.equal((await readMatch()).match.discoveries.length, 0);
  } finally {
    pause.resolve();
  }
  await detail.locator(".room-recovery").getByRole("status")
    .filter({ hasText: firstClaim ? "Aksi terakhir diterima" : "Aksi terakhir belum tercatat" }).waitFor();
  if (!firstClaim) {
    await task.getByText(/Jawaban tetap tersimpan/i).waitFor();
    assert.ok(await answer.isChecked());
    assert.equal(requests.length, 1);
    verifying = true;
    await task.getByRole("button", { name: "Periksa kiriman" }).click();
    await task.getByRole("button", { name: "Kirim ulang" }).click();
    assert.ok(reads > 0);
  }
  await detail.getByRole("heading", { name: "Penemuan terkonfirmasi" }).waitFor();
  await marker.and(page.locator("[data-claim-team-owned]")).waitFor({ state: "attached" });
  const lobby = (await send(captain.context, url.origin, { ...room, type: "read-claim-team-lobby" })).lobby;
  const teamColor = lobby.teams.find(team => team.teamId === lobby.teamId).color;
  if (teamColor) assert.equal(await marker.evaluate(el => el.style.getPropertyValue("--map-token-team")), teamColor);
  assert.doesNotMatch(await marker.textContent(), /Dilindungi/);
  assert.equal(await member.getByText(/^Penemuan terakhir ·/).count(), 0);
  await detail.getByText(firstClaim ? /Klaim permanen/ : /perlindungan tersisa/).waitFor();
  assert.equal(await page.locator(".claim-player-queue").count(), 0);
  assert.equal(requests.length, firstClaim ? 1 : 2);
  if (!firstClaim) {
    assert.equal(requests[0].actionId, requests[1].actionId);
    assert.deepEqual(requests[0].responses, requests[1].responses);
  }
  await expectGameCue(page, "claimEast", firstClaim ? 0 : 1);
  await send(captain.context, url.origin, { ...room, type: "claim-team-match-action", action: requests.at(-1) });
  const confirmed = (await readMatch()).match;
  assert.equal(confirmed.discoveries.length, 1);
  assert.equal(confirmed.rewardOffers.length, 1);
  assert.equal(confirmed.standings.find(item => item.teamId === confirmed.teamId).ownedLandmarks, 1);
  await page.unroute(apiPath);
  await member.waitForFunction(() => document.querySelector(".claim-player-standings [data-own] td:nth-of-type(2)")?.textContent === "1");
  await expectGameCue(page, "claimEast", firstClaim ? 0 : 1);
  const muted = await feedbackTrace(member);
  assert.deepEqual(muted.audio, []);
  assert.ok(muted.vibration.some(pattern => pattern === 24), "Muted teammate receives independent vibration and visible updates");
  await detail.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(results, `claim-player-${edition}-confirmed.png`), animations: "disabled" });

  if (!firstClaim) {
    assert.equal(await detail.getByRole("button", { name: /^(Do|Mi|Sol)$/ }).count(), 0);
    await detail.getByRole("button", { name: "Tos tim" }).click();
    await detail.getByText("1/2 tos").waitFor();
    await tab(member, "Skor").click();
    await member.getByRole("button", { name: /Balas tos ·/ }).click();
    await member.getByRole("button", { name: "Balas tos", exact: true }).click();
    await page.getByText(/Tim kompak/).waitFor();
    await page.screenshot({ path: join(results, "claim-high-five-390.png"), animations: "disabled" });
    await member.getByRole("button", { name: "Kembali ke peta" }).click();
    const after = (await readMatch()).match;
    assert.deepEqual(after.standings, confirmed.standings);
  }
  await detail.getByRole("button", { name: "Lihat hadiah tim" }).press("Enter");
  await tab(member, /Kartu.*1/).press("Enter");
  const offer = page.getByRole("region", { name: `Hadiah ${point.name}` });
  const reward = confirmed.rewardOffers[0];
  await offer.getByText(new RegExp(`${reward.drawCount} kartu tersedia.*Simpan hingga ${Math.min(reward.drawCount, reward.keepLimit)}`)).waitFor();
  await expectGameCue(page, "reveal", firstClaim ? 0 : 1);
  if (!firstClaim) await page.screenshot({ path: join(results, "claim-player-kartu-390.png"), animations: "disabled" });
  assert.equal(await member.getByRole("button", { name: "Simpan pilihan" }).count(), 0);
  assert.equal(await member.locator(".claim-player-offered-card").count(), reward.drawCount);
  await offer.getByRole("group", { name: "Kartu yang ditawarkan" }).getByRole("button").first().click();
  await page.route(apiPath, route => route.request().postDataJSON()?.action?.type === "resolve-reward"
    ? route.fulfill({ status: 409, json: { ok: false, error: "invalid-selection" } }) : route.continue());
  await offer.getByRole("button", { name: "Simpan pilihan" }).click();
  await page.getByRole("alert").filter({ hasText: /Pilihan tidak berlaku/ }).waitFor();
  await expectGameCue(page, "card", 0);
  await page.getByText("0 dari 5 kartu", { exact: true }).waitFor();
  assert.equal((await readMatch()).match.hand.length, 0);
  await page.unroute(apiPath);
  await offer.getByRole("button", { name: "Simpan pilihan" }).click();
  await page.getByText("1 dari 5 kartu", { exact: true }).waitFor();
  await member.getByText("1 dari 5 kartu", { exact: true }).waitFor();
  await member.getByRole("region", { name: "Kartu di tangan" }).getByRole("button", { name: /^Rincian/ }).click();
  assert.equal(await member.getByRole("button", { name: /^Gunakan/ }).count(), 0);
  await assertFits(page);
  await assertFits(member);
}

export async function verifyJakartaClaimEffects(captain, rival, teammate, roomUrl, results) {
  const url = new URL(roomUrl);
  const pack = JSON.parse(await readFile(new URL("../../api/packs/official/jakarta-edition/v1/pack.json", import.meta.url)));
  const [, detailPoint, mapPoint] = pack.geography.landmarks;
  const room = { packId: pack.meta.packId, version: 1, publicRoom: url.searchParams.get("claimRoom"), roomMode: "real-gps" };
  const { page } = captain;
  const rivalPage = rival.page;
  const reducedPage = teammate.page;
  await Promise.all([page.emulateMedia({ reducedMotion: "no-preference" }), rivalPage.emulateMedia({ reducedMotion: "no-preference" })]);
  const marker = (viewer, point) => viewer.getByTestId("tabletop-map").locator(`button[data-map-point="${point.id}"]`);
  const selectors = '[data-claim-fx]';
  for (const viewer of [page, rivalPage, reducedPage]) {
    await tab(viewer, "Peta").press("Enter");
    await viewer.evaluate(() => {
      window.claimEffects = [];
      document.addEventListener("animationstart", event => {
        const target = event.target;
        if (event.animationName === "claim-result-fx" && target instanceof HTMLElement) {
          const style = getComputedStyle(target, event.pseudoElement || null);
          window.claimEffects.push([target.dataset.claimFx, style.pointerEvents, style.backgroundImage]);
        }
      });
    });
  }
  await Promise.all([marker(page, detailPoint).press("Enter"), marker(rivalPage, detailPoint).press("Enter")]);
  async function claim(point) {
    const before = (await send(captain.context, url.origin, { ...room, type: "read-claim-team-match" })).match;
    const fix = { latitude: point.latitude, longitude: point.longitude, accuracy: 12, timestamp: before.now };
    const act = action => send(captain.context, url.origin, { ...room, type: "claim-team-match-action", action });
    const { attemptId } = await act({ type: "start", actionId: `fx-start-${point.id}`, landmarkId: point.id, fix });
    const outcome = await act({ type: "submit", actionId: `fx-submit-${point.id}`, attemptId, fix,
      responses: point.challenge.steps.map(step => ({ inputValue: step.acceptedAnswers[0] })) });
    assert.equal(outcome.ownership, "acquired");
  }
  async function waitForEffects(viewer, types) {
    await viewer.waitForFunction(count => window.claimEffects.length >= count, types.length);
    const entries = await viewer.evaluate(() => window.claimEffects);
    assert.deepEqual(entries.map(([kind]) => kind).sort(), [...types].sort());
    for (const [kind, pointerEvents, image] of entries) {
      assert.equal(pointerEvents, "none");
      assert.match(image, new RegExp(`/${kind}-[^/]+\\.webp`));
    }
    await assertFits(viewer);
  }
  await claim(detailPoint);
  await Promise.all([waitForEffects(page, ["own-claim", "reward-offer"]), waitForEffects(rivalPage, ["rival-claim"])]);
  await Promise.all([
    page.screenshot({ path: join(results, "claim-effect-confirmed-390.png") }),
    rivalPage.screenshot({ path: join(results, "claim-effect-rival-320.png") }),
  ]);
  await reducedPage.getByRole("button", { name: /Kartu.*1/ }).waitFor();
  assert.equal(await reducedPage.locator(selectors).count(), 0);
  assert.deepEqual(await reducedPage.evaluate(() => window.claimEffects), []);
  await page.getByRole("button", { name: "Lanjut ke peta", exact: true }).click();
  const canvas = page.getByTestId("tabletop-map").locator("canvas");
  await canvas.evaluate(node => { window.claimEffectCanvas = node; });
  await claim(mapPoint);
  await waitForEffects(page, ["own-claim", "reward-offer", "own-claim", "reward-offer"]);
  assert.ok(await canvas.evaluate(node => node === window.claimEffectCanvas));
  await page.reload();
  await boardVisible(page);
  await tab(page, /Kartu.*2/).waitFor();
  assert.equal(await page.locator(selectors).count(), 0);
}

async function verifyProtectedQueue({ room, origin, roomUrl, point, owner, head, teammate, tail, clock, advance, results }) {
  const [step] = point.challenge.steps;
  const read = async player => (await send(player.context, origin, { ...room, type: "read-claim-team-match" })).match;
  const action = (player, fields) => send(player.context, origin, { ...room, type: "claim-team-match-action", action: fields });
  const queue = player => player.page.locator(".claim-player-queue");
  const [page, memberPage, tailPage] = [head.page, teammate.page, tail.page];
  const position = (player, number) => queue(player).getByRole("heading", { name: `Posisi antrean ${number}`, exact: true }).waitFor();
  const ownedPoint = match => match.landmarks.find(landmark => landmark.id === point.id).ownership;
  const ownerMatch = await read(owner);
  const protectionEnds = ownedPoint(ownerMatch).protectedUntil;
  advance(protectionEnds - 10_000);
  const fix = { latitude: point.latitude, longitude: point.longitude, accuracy: 12, timestamp: clock() };
  async function discover(player, index) {
    const { attemptId } = await action(player, { type: "start", actionId: `start-queue-${index}`, landmarkId: point.id, fix });
    const outcome = await action(player, { type: "submit", actionId: `discover-queue-${index}`, attemptId, fix,
      responses: [{ choiceId: step.correctChoiceId }] });
    assert.equal(outcome.ownership, "conditional-right");
  }
  await observeGameFeedback(page);
  await memberPage.setViewportSize(tablet);
  await Promise.all([page.goto(roomUrl), memberPage.goto(roomUrl), tailPage.goto(roomUrl)]);
  for (const player of [head, tail]) {
    await player.page.evaluate(fix => {
      window.queueFixtureFix = fix;
      window.queueFixtureMode = "valid";
      Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
        value: (accept, reject) => {
          if (window.queueFixtureMode === "denied") return reject({ code: 1 });
          const sample = window.queueFixtureFix;
          accept({
            coords: sample,
            timestamp: sample.timestamp - (window.queueFixtureMode === "stale" ? 60_000 : 0),
          });
        },
      });
    }, fix);
  }
  const dialog = page.getByRole("dialog", { name: point.name, exact: true });
  await page.getByTestId("tabletop-map").locator(`button[data-map-point="${point.id}"]`).press("Enter");
  await dialog.getByRole("button", { name: "Periksa posisi" }).click();
  await dialog.getByRole("radio", { name: step.choices.find(choice => choice.id === step.correctChoiceId).label, exact: true }).check();
  await page.screenshot({ path: join(results, "claim-player-challenge-320.png"), animations: "disabled" });
  await dialog.getByRole("button", { name: "Kirim jawaban" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.id === "claim-queue-title");
  await queue(head).getByRole("heading", { name: "Penemuan tercatat" }).waitFor();
  await expectGameCue(page, "claimWest", 0);
  await queue(head).getByText(/Dilindungi · Tim Timur · Perlindungan/).waitFor();
  await queue(head).getByText(/Penemuan dan hak hadiah tetap tercatat/).waitFor();
  await queue(teammate).getByText("Kapten memilih langkah tim.").waitFor();
  assert.equal(await queue(teammate).getByRole("button", { name: "Ikut antrean" }).count(), 0);
  await assertFits(page);
  assert.ok(await contrastRatio(queue(head).getByRole("button", { name: "Ikut antrean" })) >= 4.5);
  await page.screenshot({ path: join(results, "claim-queue-decision-320.png"), animations: "disabled" });
  await tab(page, "Skor").press("Enter");
  assert.equal(await points(ownScore(page)).innerText(), "0");
  assert.equal(await ownScore(page).locator("td").nth(2).innerText(), "1");
  assert.equal(await ownScore(page).getAttribute("data-rank"), "2");
  assert.equal(await page.getByRole("row").filter({ hasText: "Tim Utara" }).getAttribute("data-rank"), "3");
  await discover(tail, 1);

  const setMode = mode => page.evaluate(value => { window.queueFixtureMode = value; }, mode);
  const setTimestamp = player => player.page.evaluate(timestamp => { window.queueFixtureFix.timestamp = timestamp; }, clock());
  const wait = queue(head).getByRole("button", { name: "Ikut antrean" });
  for (const [mode, message] of [["denied", /Izin lokasi ditolak/], ["stale", /Lokasi sudah kedaluwarsa/]]) {
    await setMode(mode);
    await wait.press("Enter");
    await queue(head).getByRole("alert").filter({ hasText: message }).waitFor();
    assert.equal((await read(head)).claimRight.status, "decision");
  }
  await setMode("valid");
  const requests = [];
  let renewals = 0;
  await page.route(apiPath, async route => {
    const request = route.request().postDataJSON();
    if (request?.action?.type === "queue-presence") renewals++;
    if (request?.action?.type !== "wait") return route.continue();
    requests.push(request.action);
    if (requests.length > 1) await route.fetch();
    return route.abort("connectionreset");
  });
  await wait.press("Enter");
  await queue(head).getByText(/Aksi belum terkonfirmasi/).waitFor();
  assert.equal((await read(head)).claimRight.status, "decision");
  await queue(head).getByRole("button", { name: "Periksa antrean" }).press("Enter");
  await queue(head).getByRole("button", { name: "Kirim ulang" }).press("Enter");
  await position(head, 1);
  await position(teammate, 1);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].actionId, requests[1].actionId);
  await action(head, requests[1]);
  await queue(tail).getByRole("button", { name: "Ikut antrean" }).click();
  await position(tail, 2);
  assert.equal(await queue(teammate).getByRole("button", { name: "Periksa lokasi" }).count(), 0);

  await tab(page, "Peta").press("Enter");
  const canvas = page.getByTestId("tabletop-map").locator("canvas");
  await canvas.evaluate(el => { window.queueMapCanvas = el; });
  await queue(head).getByRole("button", { name: "Lihat antrean" }).press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "claim-queue-title");
  await queue(head).getByRole("button", { name: "Tutup detail antrean" }).press("Enter");
  await page.waitForFunction(() => document.activeElement?.textContent === "Lihat antrean");
  await tab(page, /Kartu/).press("Enter");
  const offer = page.getByRole("region", { name: `Hadiah ${point.name}` });
  if (!renewals) await page.waitForRequest(request =>
    request.method() === "POST" && request.url().endsWith("/api/rulebooks") &&
    request.postDataJSON()?.action?.type === "queue-presence", { timeout: 8_000 });
  await offer.getByRole("group", { name: "Kartu yang ditawarkan" }).getByRole("button").first().click();
  await offer.getByRole("button", { name: "Simpan pilihan" }).click();
  await page.getByText("1 dari 5 kartu", { exact: true }).waitFor();
  await position(head, 1);
  await page.screenshot({ path: join(results, "claim-queue-kartu-320.png"), animations: "disabled" });
  await tab(memberPage, "Skor").press("Enter");
  await position(teammate, 1);
  assert.equal(await points(ownScore(memberPage)).innerText(), "0");
  await tab(page, "Peta").press("Enter");
  assert.ok(await canvas.evaluate(el => el === window.queueMapCanvas));
  await queue(head).getByText(point.name, { exact: true }).waitFor();

  await queue(head).getByRole("button", { name: "Lihat antrean" }).press("Enter");
  await setMode("denied");
  await queue(head).getByRole("button", { name: "Periksa lokasi", exact: true }).click();
  await queue(head).getByText("Kehadiran perlu diverifikasi", { exact: true }).waitFor();
  await queue(tail).getByText(/Tim di depan masih memverifikasi posisi/).waitFor();
  await position(tail, 2);
  assert.ok(renewals > 0);
  assert.equal((await read(tail)).claimRight.blockedByUnverifiedTeam, true);
  await page.screenshot({ path: join(results, "claim-queue-grace-320.png"), animations: "disabled" });
  advance(protectionEnds);
  assert.deepEqual(ownedPoint(await read(owner)), { status: "claimed", ownerTeamId: ownerMatch.teamId });
  assert.equal((await read(tail)).claimRight.position, 2);
  await Promise.all([setTimestamp(head), setTimestamp(tail)]);
  await setMode("valid");
  await queue(head).getByRole("button", { name: "Periksa lokasi", exact: true }).click();
  await queue(head).getByRole("heading", { name: "Klaim berpindah ke timmu" }).waitFor();
  await expectGameCue(page, "claimWest");
  await expectGameCue(owner.page, "claimWest");
  await page.screenshot({ path: join(results, "claim-queue-transfer-320.png"), animations: "disabled" });
  await position(tail, 1);
  const transfer = await read(head);
  assert.deepEqual(ownedPoint(transfer), { status: "protected", ownerTeamId: transfer.teamId, protectedUntil: clock() + 300_000 });
  assert.equal(transfer.hand.length, 1);
  assert.equal(transfer.discoveries.length, 1);
  assert.equal(transfer.standings.filter(team => team.ownedLandmarks === 1).length, 1);
  await tab(memberPage, "Skor").press("Enter");
  await memberPage.waitForFunction(() => document.querySelector(".claim-player-standings [data-own] td:nth-of-type(2)")?.textContent === "1");

  await queue(tail).getByRole("button", { name: "Lihat antrean" }).press("Enter");
  await queue(tail).getByRole("button", { name: "Keluar dari antrean", exact: true }).press("Enter");
  await queue(tail).getByRole("heading", { name: "Keluar dari antrean?" }).waitFor();
  await tailPage.waitForFunction(() => document.activeElement?.textContent === "Keluar dari antrean?");
  await tailPage.keyboard.press("Escape");
  await tailPage.waitForFunction(() => document.activeElement?.textContent === "Keluar dari antrean");
  await position(tail, 1);
  await queue(head).getByRole("button", { name: "Lihat landmark" }).press("Enter");
  const detail = page.getByRole("dialog", { name: point.name, exact: true });
  await detail.getByRole("button", { name: "Kunci permanen" }).click();
  await detail.getByText(/Gunakan satu token tim untuk mengunci/).waitFor();
  assert.equal((await read(head)).permanentLockToken.status, "available");
  await detail.getByRole("button", { name: "Gunakan token kunci" }).click();
  await detail.getByText(/Dikunci permanen · Tim Barat/).waitFor();
  await detail.getByRole("button", { name: "Kembali ke peta" }).click();
  await queue(tail).getByRole("heading", { name: "Pemilik mengunci landmark" }).waitFor();
  await expectGameCue(page, "claimWest");
  assert.equal((await read(head)).permanentLockToken.status, "spent");
  assert.equal((await read(tail)).discoveries.length, 1);
  assert.ok((await read(tail)).rewardOffers.some(reward => reward.status === "pending"));
  await assertFits(page);
  await assertFits(memberPage);
  await assertFits(tailPage);
}

async function stubCaptainGps(page, fix, state = "granted") {
  await page.addInitScript(({ fix, state }) => {
    const permission = Object.assign(new EventTarget(), { state });
    const browserQuery = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = descriptor =>
      descriptor.name === "geolocation" ? Promise.resolve(permission) : browserQuery(descriptor);
    const gps = window.captainGps = { fix, permission, reads: 0 };
    Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
      configurable: true,
      value: (accept, reject) => {
        gps.reads++;
        if (permission.state === "denied") reject({ code: 1 });
        else accept({ coords: gps.fix, timestamp: gps.fix.timestamp });
      },
    });
  }, { fix, state });
}

export async function verifyBlokMPlayerBoard(browser, staticDir, results) {
  const contexts = [];
  let clock = 1_800_000_000_000;
  const server = createSoloServer({ databasePath: ":memory:", runtimeMode: "local", staticDir,
    allowSandboxAuthOtp: true, now: () => clock });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const players = [];
    for (const [index, viewport] of [phone, tablet, { width: 320, height: 640 }, phone, phone, phone].entries()) {
      clock += 16 * 60_000;
      const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
      contexts.push(context);
      const { user } = await signInQaContext(context, origin, `blok-m-board-${index}@kelana.test`);
      players.push({ context, id: user.userId, page: await context.newPage() });
    }
    const [captain, member, rival, rivalMember, north, northMember] = players;
    await member.page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type.startsWith("webgl") ? null : getContext.call(this, type, ...args);
      };
    });
    const packId = "official-rediscover-blok-m";
    const version = 1;
    const { publicRoom } = await send(captain.context, origin, {
      type: "create-public-claim-lobby", packId, version, requestId: "qa-blok-m-first-move",
      roster: [
        { teamId: "east", captainId: captain.id, memberIds: [captain.id, member.id], name: "Jelajah Kota dan Ruang Baca" },
        { teamId: "west", captainId: rival.id, memberIds: [rival.id, rivalMember.id] },
        { teamId: "north", captainId: north.id, memberIds: [north.id, northMember.id] },
      ],
    });
    const roomUrl = origin + "/?" + new URLSearchParams({ play: "claim-field", pack: packId, version, claimRoom: publicRoom });
    const pack = JSON.parse(await readFile(new URL("../../api/packs/official/rediscover-blok-m/v1/pack.json", import.meta.url)));
    const point = pack.geography.landmarks[0];
    const gpsFix = { latitude: point.latitude, longitude: point.longitude, accuracy: 12, timestamp: clock };
    const memberFix = { ...gpsFix, longitude: gpsFix.longitude + 0.001 };
    const geolocation = { latitude: gpsFix.latitude, longitude: gpsFix.longitude, accuracy: gpsFix.accuracy };
    await captain.context.grantPermissions(["geolocation"], { origin });
    await captain.context.setGeolocation(geolocation);
    await rivalMember.context.grantPermissions(["geolocation"], { origin });
    await rivalMember.context.setGeolocation(geolocation);
    await Promise.all([
      stubCaptainGps(captain.page, gpsFix),
      stubCaptainGps(member.page, memberFix),
      stubCaptainGps(rival.page, { ...gpsFix, longitude: gpsFix.longitude - 0.001 }, "denied"),
    ]);
    await Promise.all([captain.page.goto(roomUrl), member.page.goto(roomUrl), rival.page.goto(roomUrl)]);
    const room = { packId, version, publicRoom };
    await captain.page.getByText(/posisi GPS kapten otomatis terlihat/).waitFor();
    assert.equal(await captain.page.evaluate(() => window.captainGps.reads), 0);
    const colorPicker = captain.page.getByLabel("Warna tim");
    await colorPicker.selectOption({ label: "Ungu" });
    await captain.page.waitForFunction(() => document.querySelector(".claim-team-color-field select")?.value === "#684297");
    for (const other of [rival, north]) await send(other.context, origin, { type: "set-claim-team-ready", ...room, ready: true });
    await captain.page.getByRole("button", { name: "Tim siap", exact: true }).click();
    await captain.page.getByRole("button", { name: "Mulai pertandingan", exact: true }).click();
    await Promise.all([boardVisible(captain.page), boardVisible(member.page), boardVisible(rival.page)]);
    assert.equal(await captain.page.getByRole("button", { name: "Bagikan posisi kapten" }).count(), 0);
    assert.equal(await member.page.evaluate(() => window.captainGps.reads), 0);
    await rival.page.getByText("Izin lokasi ditolak. Aktifkan izin lokasi di pengaturan browser.").waitFor();
    for (const player of [captain, rival]) {
      const hud = player.page.locator("[data-player-board][data-rush] .claim-player-hud");
      assert.equal(await hud.locator(".rush-team").count(), 2);
      assert.equal(await hud.locator(".rush-team[data-own]").count(), 1);
      assert.equal(await player.page.locator(".claim-map-strip button").count(), pack.geography.landmarks.length);
    }
    const captainMap = captain.page.getByTestId("tabletop-map");
    await captainMap.getByRole("img", { name: "Posisimu saat ini" }).waitFor();
    assert.equal(await captainMap.locator('[data-map-point="captain-east"]').count(), 0);
    const rivalPin = captainMap.locator('[data-map-point="captain-west"]');
    const rivalMap = rival.page.getByTestId("tabletop-map");
    const remotePin = rivalMap.locator('[data-map-point="captain-east"]');
    await remotePin.waitFor();
    assert.equal(await rivalMap.getByTestId("map-self-dot").count(), 0);
    assert.equal(await rivalPin.count(), 0);
    await rival.context.grantPermissions(["geolocation"], { origin });
    await rival.context.setGeolocation(geolocation);
    await rival.page.evaluate(() => {
      const { permission } = window.captainGps;
      permission.state = "granted";
      permission.dispatchEvent(new Event("change"));
    });
    await rivalPin.waitFor();
    await rivalMap.getByTestId("map-self-dot").waitFor();

    // A member's watch updates their own dot without sending a location fix to the room.
    const memberGpsRequests = [];
    rivalMember.page.on("request", request => {
      if (request.method() !== "POST" || request.url() !== `${origin}/api/rulebooks`) return;
      const data = request.postDataJSON();
      if (data.fix || data.action?.fix) memberGpsRequests.push(data.type);
    });
    await rivalMember.page.goto(roomUrl);
    const memberMap = rivalMember.page.getByTestId("tabletop-map");
    const memberDot = memberMap.getByTestId("map-self-dot");
    await memberDot.waitFor();
    const originalDot = await memberDot.elementHandle();
    const canvas = memberMap.locator(".maplibregl-canvas");
    const originalCanvas = await canvas.elementHandle();
    const moved = { ...geolocation, longitude: geolocation.longitude + 0.0007, accuracy: 18 };
    await rivalMember.context.setGeolocation(moved);
    const location = `${moved.latitude.toFixed(6)},${moved.longitude.toFixed(6)},${moved.accuracy}`;
    await memberMap.and(rivalMember.page.locator(`[data-self-location="${location}"]`)).waitFor();
    await memberMap.getByRole("button", { name: "Pusatkan ke posisiku" }).press("Enter");
    assert.ok(await memberDot.evaluate((dot, original) => dot === original, originalDot));
    assert.ok(await canvas.evaluate((element, original) => element === original, originalCanvas));
    assert.deepEqual(memberGpsRequests, []);
    await assertFits(rivalMember.page);
    await rivalMember.page.screenshot({ path: join(results, "claim-live-self-location-390.png"), animations: "disabled" });

    // Exercise the real player shell with local streets, existing GPS and a denied WebGL peer.
    const picker = rival.page.locator(".claim-map-picker");
    await rivalMap.locator('a[href="https://www.openstreetmap.org/copyright"]').waitFor();
    await member.page.locator(".claim-player-map-fallback").waitFor();
    const originalMap = await rivalMap.locator("canvas").elementHandle();
    await rivalMap.getByRole("button", { name: "Lihat peta 3D" }).press("Enter");
    await rivalMap.getByRole("button", { name: "Lihat peta 2D" }).waitFor();
    await rivalMap.getByRole("button", { name: "Tampilkan semua landmark" }).press("Enter");
    await rivalMap.getByRole("button", { name: "Lihat peta 3D" }).waitFor();
    await picker.locator("summary").press("Enter");
    assert.equal(await picker.getByRole("button").count(), pack.geography.landmarks.length);
    const square = picker.getByRole("button", { name: /Blok M Square/ });
    await square.focus();
    await assertFits(rival.page);
    await rival.page.screenshot({ path: join(results, "claim-blok-m-picker-320.png"), animations: "disabled" });
    await square.press("Enter");
    const preview = rival.page.getByRole("dialog", { name: /Blok M Square/ });
    await preview.locator("img.claim-challenge-scene").evaluate(image => image.decode());
    await preview.getByRole("button", { name: /Kembali ke peta/ }).press("Enter");
    await rival.page.waitForFunction(() => document.activeElement?.closest(".claim-map-strip"));
    await square.press("Escape");
    assert.ok(await rivalMap.locator("canvas").evaluate((node, original) => node === original, originalMap));
    await assertFits(rival.page);

    const previousPin = await remotePin.evaluate(pin => pin.style.transform);
    await tab(captain.page, "Kartu").click();
    await captain.page.evaluate(() => { window.captainGps.fix.longitude += 0.0006; });
    await rival.page.waitForFunction(transform => {
      const pin = document.querySelector('[data-map-point="captain-east"]');
      return pin && pin.style.transform !== transform;
    }, previousPin);
    await tab(captain.page, "Peta").click();
    await assertFits(captain.page);
    await captain.page.screenshot({ path: join(results, "claim-captain-positions-390.png"), animations: "disabled" });

    await captain.context.setOffline(true);
    await captain.page.getByText("Berbagi posisi dijeda saat ruang terputus.").waitFor();
    clock += 15_000;
    await remotePin.waitFor({ state: "detached" });
    await captain.page.evaluate(timestamp => { window.captainGps.fix.timestamp = timestamp; }, clock);
    await member.page.evaluate(timestamp => { window.captainGps.fix.timestamp = timestamp; }, clock);
    await captain.context.setOffline(false);
    await remotePin.waitFor();

    const transfer = memberId => send(captain.context, origin, { ...room, type: "transfer-claim-captain", teamId: "east", memberId });
    const publishedPosition = async (reader = rival) =>
      (await send(reader.context, origin, { ...room, type: "read-claim-team-match" }))
        .captainPositions.find(position => position.teamId === "east");
    await transfer(member.id);
    await member.page.getByText("Posisi kapten terlihat di peta ruang.").waitFor();
    assert.equal((await publishedPosition()).longitude, memberFix.longitude);
    await captain.page.getByText("Anggota", { exact: true }).waitFor();
    await transfer(captain.id);
    await captain.page.getByText("Posisi kapten terlihat di peta ruang.").waitFor();
    assert.notEqual((await publishedPosition(member)).longitude, memberFix.longitude);
    await verifyClaimPlayerMove(captain, member, roomUrl, "rediscover-blok-m", results);

    await verifyProtectedQueue({ room, origin, roomUrl, point: pack.geography.landmarks[0], owner: captain,
      head: rival, teammate: rivalMember, tail: north, clock: () => clock, advance: next => { clock = next; }, results });
    const rivalView = await send(rival.context, origin, { ...room, type: "read-claim-team-match" });
    assert.equal(rivalView.match.highFives, undefined);
    const next = pack.geography.landmarks.slice(1).find(point =>
      point.challenge?.steps.every(step => step.primitive === "observation_mcq"));
    const fixForWrong = { latitude: next.latitude, longitude: next.longitude, accuracy: 12, timestamp: clock };
    const wrongAttempt = await send(north.context, origin, { ...room, type: "claim-team-match-action", action: {
      type: "start", actionId: "cooldown-start", landmarkId: next.id, fix: fixForWrong,
    } });
    const wrong = await north.context.request.post(origin + "/api/rulebooks", { data: {
      ...room, type: "claim-team-match-action", action: {
        type: "submit", actionId: "cooldown-wrong", attemptId: wrongAttempt.attemptId, fix: fixForWrong,
        responses: next.challenge.steps.map(step => ({ choiceId: step.choices.find(choice => choice.id !== step.correctChoiceId).id })),
      },
    } });
    assert.equal((await wrong.json()).error, "wrong-answer");
    await northMember.page.goto(roomUrl);
    const cooldownSelector = `[data-map-point="${next.id}"][data-claim-cooldown]`;
    const marked = northMember.page.getByTestId("tabletop-map").locator(cooldownSelector);
    await marked.waitFor();
    assert.equal(await captain.page.getByTestId("tabletop-map").locator(cooldownSelector).count(), 0);
    const northMatch = await send(north.context, origin, { ...room, type: "read-claim-team-match" });
    clock = northMatch.match.landmarks.find(point => point.id === next.id).cooldown.until;
    await marked.waitFor({ state: "detached" });
    const action = fields => send(captain.context, origin, { ...room, type: "claim-team-match-action", action: fields });
    const fix = { latitude: next.latitude, longitude: next.longitude, accuracy: 12, timestamp: clock };
    const { attemptId } = await action({ type: "start", actionId: "final-next-start", landmarkId: next.id, fix });
    await action({ type: "submit", actionId: "final-next-submit", attemptId, fix,
      responses: next.challenge.steps.map(step => ({ choiceId: step.correctChoiceId })) });
    const read = () => send(captain.context, origin, { ...room, type: "read-claim-team-match" });
    await captain.page.reload();
    await captain.page.locator(".tabletop-header > .tabletop-menu > summary").click();
    await captain.page.getByRole("button", { name: "Akhiri Pertandingan", exact: true }).click();
    await captain.page.getByRole("dialog").getByRole("button", { name: "Akhiri pertandingan", exact: true }).click();
    await captain.page.getByRole("region", { name: "Hasil akhir" }).waitFor();
    const finished = await read();
    assert.deepEqual(finished.captainPositions, []);
    const { result } = finished.match;
    assert.equal(result.endedAt, clock);
    assert.deepEqual(result.winnerTeamIds, ["east"]);
    assert.deepEqual(result.standings.map(row => [row.rank, row.ownedLandmarks, row.uniqueDiscoveries]),
      [[1, 1, 2], [2, 1, 1], [3, 0, 1]]);
    await rival.page.goto(origin + "/?recaps=1");
    await rival.page.getByRole("region", { name: "Koleksi paspor" }).getByText(/1\/16 cap unik/).waitFor();
    await rival.page.locator(`.recap-history a[href*="${publicRoom}"]`).click();
    await rival.page.getByRole("heading", { name: "Tim Timur menang", exact: true }).waitFor();
    await rival.page.getByText("2–1 penemuan", { exact: true }).waitFor();
    await rival.page.getByText(/Kepemilikan sama.*unggul pada penemuan unik/).waitFor();
    assert.equal(await rival.page.getByRole("table", { name: "Klasemen tim" }).locator("[data-winner]").count(), 1);
    await assertFits(rival.page);
    await rival.page.screenshot({ path: join(results, "claim-blok-m-result-320.png"), fullPage: true });
    const recap = captain.page;
    const openResult = name => recap.getByRole("button", { name, exact: true }).click();
    await openResult("Replay");
    const replay = recap.getByRole("region", { name: "Replay privat" });
    const slider = replay.getByRole("slider");
    await slider.waitFor();
    await slider.press("End");
    await replay.getByLabel("Riwayat landmark").selectOption(point.id);
    const takeover = replay.getByRole("button", { name: /merebut.*dari Tim Timur/ });
    await takeover.click();
    await replay.getByText("Perebut wilayah", { exact: true }).waitFor();
    await assertFits(recap);
    const viewport = recap.viewportSize();
    await recap.setViewportSize({ width: viewport.width, height: 1350 });
    await replay.screenshot({ path: join(results, "claim-replay-390.png"), animations: "disabled" });
    await recap.setViewportSize(viewport);
    await openResult("Paspor");
    const passport = recap.getByRole("region", { name: "Paspor tim" });
    await passport.getByRole("button", { name: /Taman Literasi/ }).click();
    await passport.getByText("Penemuan tercatat", { exact: true }).waitFor();
    assert.equal(await passport.getByRole("button", { name: "Putar nada" }).count(), 0);
    await assertFits(recap);
    await recap.setViewportSize({ width: viewport.width, height: 1350 });
    await passport.screenshot({ path: join(results, "claim-passport-390.png"), animations: "disabled" });
    await recap.setViewportSize(viewport);
    await openResult("Hasil");
    const download = recap.waitForEvent("download");
    await openResult("Unduh poster");
    const poster = await download;
    assert.equal(poster.suggestedFilename(), "claim-the-city.png");
    await poster.saveAs(join(results, "claim-poster.png"));
    if (await recap.getByRole("button", { name: "Unduh video" }).count()) {
      const video = recap.waitForEvent("download");
      await openResult("Unduh video");
      const clip = await video;
      assert.match(clip.suggestedFilename(), /^claim-the-city\.(webm|mp4)$/);
      await clip.saveAs(join(results, clip.suggestedFilename()));
    }
    await recap.getByText("Tanding ulang", { exact: true }).click();
    await openResult("Buat lobi baru");
    await recap.waitForURL(url => url.searchParams.get("invite") === "1" && url.searchParams.get("claimRoom") !== publicRoom);
    const afterEnd = await captain.context.request.post(origin + "/api/rulebooks", { data: {
      ...room, type: "claim-high-five", landmarkId: point.id,
    } });
    assert.equal(afterEnd.status(), 409);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await new Promise(resolve => server.close(resolve));
  }
}
