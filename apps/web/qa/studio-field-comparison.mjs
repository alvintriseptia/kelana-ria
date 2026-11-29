import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { signInQaContext } from "./studio-navigation.mjs";

const webRoot = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(webRoot, "qa-results", "field-comparison");
let now = Date.UTC(2026, 10, 29);
const server = createSoloServer({ databasePath: ":memory:", staticDir: path.join(webRoot, "dist"),
  allowSandboxAuthOtp: true, now: () => now });
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const api = base + "/api/rulebooks";
const field = api + "/field-tests";
const browser = await chromium.launch({ channel: "chromium", executablePath: process.env.CHROMIUM_PATH || undefined });
const readiness = { publicAccess: true, openingHours: true, startAndRegroup: true,
  organizerContact: "Pos panitia", weatherPlan: "Tunda saat hujan", stopPlan: "Pulang dari halte" };

async function post(context, url, data) {
  const response = await context.request.post(url, { data });
  const result = await response.json();
  assert.equal(response.status(), 200, JSON.stringify(result));
  assert.equal(result.error, undefined, JSON.stringify(result));
  return result;
}

try {
  await mkdir(output, { recursive: true });
  const owner = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await signInQaContext(owner, base, "comparison-browser@kelana.test", "Koordinator");
  await post(owner, api + "/communities", { type: "create", slug: "banding-uji", name: "Kelana", isPublic: false });
  const page = await owner.newPage();
  for (const [format, variant] of [["claim-the-city", "claim"], ["hide-and-seek", "seek"]]) {
    const first = await post(owner, api, {
      type: "clone-official", templatePackId: `official-jakarta-compact-${variant}`, packId: `banding-${variant}`,
      communitySlug: "banding-uji", title: "Rute yang diuji", byline: "Kelana", priceIdr: 0,
    });
    const { packId, version, pack, snapshot } = first.record;
    const query = new URLSearchParams({ play: "rulebook-studio", studio: "editor", format, draft: packId, version: String(version) });
    await page.goto(base + "/?" + query);
    await page.locator("[data-step='4']").first().click();
    const panel = page.getByTestId("studio-field-playtests");
    await panel.getByLabel("Nama uji").fill("Acuan");
    for (const name of ["publicAccess", "openingHours", "startAndRegroup"]) await panel.locator(`input[name="${name}"]`).check();
    for (const name of ["organizerContact", "weatherPlan", "stopPlan"]) await panel.locator(`[name="${name}"]`).fill(readiness[name]);
    await panel.getByText("Rencana dan kondisi uji (opsional)", { exact: true }).click();
    await panel.getByLabel("Hipotesis").fill("Petunjuk awal membantu pemain.");
    await panel.getByLabel("Kondisi lapangan", { exact: true }).fill("Pagi berawan");
    await panel.getByLabel("Jumlah peserta menurut penyelenggara").fill("3");
    await panel.getByRole("button", { name: "Buat uji lapangan", exact: true }).click();
    await panel.getByRole("heading", { name: "Acuan", exact: true }).waitFor();
    const priorId = await panel.locator("[data-field-test]").first().getAttribute("data-field-test");
    const { test: later } = await post(owner, field, {
      type: "create", packId, version, readiness, label: "Petunjuk diperjelas",
      plan: { changeSummary: "Perjelas urutan petunjuk.", conditions: "Siang cerah", participantCount: 3 },
    });
    const newVersion = {
      ...pack, meta: { ...pack.meta, version: version + 1 },
      geography: { ...pack.geography, checkInRadiusMeters: pack.geography.checkInRadiusMeters + 1 },
    };
    await post(owner, api, { type: "save-draft", pack: newVersion, snapshot });
    const { test: next } = await post(owner, field, {
      type: "create", packId, version: version + 1, readiness, label: "Aturan GPS baru",
    });

    const guests = [await browser.newContext(), await browser.newContext()];
    try {
      const participants = [owner, ...guests];
      async function exercise(testId, elapsed, enjoyment, yesCount) {
        const { invitation: { roomCode, token } } = await post(owner, field, { type: "open-room", testId, mode: "group" });
        for (const guest of guests) await post(guest, field, { type: "join", token, name: "Peserta QA", consent: true });
        const action = (context, type, fields = {}) => post(context, api, {
          type: "room-action", roomCode, action: { type, actionId: `field-compare-${type}`, ...fields },
        });
        for (const participant of participants) {
          await action(participant, "check-in-start", { fix: { latitude: snapshot.startPoint.latitude,
            longitude: snapshot.startPoint.longitude, accuracy: 8, timestamp: now } });
          await action(participant, "ready", { ready: true });
        }
        await action(owner, "start");
        now += elapsed;
        await post(owner, field, { type: "stop", testId });
        for (const [index, participant] of participants.entries()) {
          await post(participant, field + "/feedback", { roomCode, type: "survey", revision: 0,
            response: { enjoyment, discovered: index < yesCount } });
        }
      }
      await exercise(priorId, 90_000, 3, 2);
      await exercise(later.id, 150_000, 4, 3);
      await panel.getByRole("button", { name: "Segarkan status" }).click();
      await panel.getByText("Bandingkan iterasi uji", { exact: true }).click();
      const comparison = panel.getByTestId("studio-field-comparison");
      await comparison.getByLabel("Putaran acuan").selectOption(priorId);
      await comparison.locator(`input[value="${later.id}"]`).check();
      await comparison.locator(`input[value="${next.id}"]`).check();
      await comparison.getByRole("button", { name: "Bandingkan putaran", exact: true }).click();
      const table = comparison.getByTestId("field-comparison-table");
      await table.waitFor();
      await table.getByText("Selisih +1 menit", { exact: true }).waitFor();
      await table.getByText("Selisih +1 poin nilai", { exact: true }).waitFor();
      await table.getByText("Selisih +33,3 poin persentase", { exact: true }).waitFor();
      await table.getByText("Uji masih terbuka", { exact: true }).first().waitFor();
      await table.getByText("Belum ada data", { exact: true }).first().waitFor();
      await comparison.getByText("Aturan berbeda", { exact: true }).waitFor();
      await comparison.getByText("Pagi berawan", { exact: true }).waitFor();

      const history = comparison.getByRole("region", { name: "Acuan", exact: true });
      await history.getByText("Riwayat catatan", { exact: true }).click();
      await history.getByLabel("Catatan untuk iterasi ini").fill("Uji urutan baru saat hujan.");
      await page.route("**/api/rulebooks/field-tests", async route => {
        const committed = await route.fetch();
        assert.equal(committed.status(), 200);
        await route.abort("failed");
      }, { times: 1 });
      await history.getByRole("button", { name: "Tambahkan catatan", exact: true }).click();
      await history.getByText("Periksa koneksi, lalu coba simpan lagi.", { exact: true }).waitFor();
      await comparison.getByRole("button", { name: "Bandingkan putaran", exact: true }).click();
      const savedNote = history.getByText("Uji urutan baru saat hujan.", { exact: true });
      await savedNote.first().waitFor();
      assert.equal(await history.getByLabel("Catatan untuk iterasi ini").inputValue(), "Uji urutan baru saat hujan.");
      await history.getByRole("button", { name: "Tambahkan catatan", exact: true }).click();
      await history.getByText("Catatan disimpan.", { exact: true }).waitFor();
      assert.equal(await history.locator("[data-iteration-note-id]").count(), 1);
      for (const width of [320, 390, 1024]) {
        await page.setViewportSize({ width, height: 844 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${format} comparison overflows at ${width}px`);
        const region = comparison.getByRole("region", { name: "Tabel perbandingan uji", exact: true });
        await region.evaluate(node => node.scrollIntoView({ block: "start" }));
        assert.ok(await region.evaluate(node => node.clientWidth > 200), `comparison table region too narrow at width ${width}`);
        await assertCleanUiCopy(page, `${format} comparison at ${width}px`);
        await page.screenshot({ path: path.join(output, `${variant}-${width}.png`), animations: "disabled",
          mask: [panel.locator("input[readonly]")], maskColor: "#e3eadc" });
      }
    } finally {
      for (const guest of guests) await guest.close();
    }
  }
  await owner.close();
  console.log("Studio field comparison passed in both formats with controlled clocks, survey fixtures, cross-version selection, unit labels and historical notes");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
