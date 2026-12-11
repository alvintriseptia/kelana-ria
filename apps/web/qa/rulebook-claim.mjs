import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createRecordedMidtransAdapter, createSoloServer } from "../../api/dist/index.js";
import { buildSyntheticLegacyClaimFixture } from "../../api/test/fixtures/legacy-claim-fixture.mjs";
import { catalogUrl } from "./catalog.mjs";
import { verifyClaimTabletop } from "./claim-tabletop.mjs";
import { verifyClaimTeamReconnect } from "./claim-team-reconnect.mjs";
import { verifyClaimFieldPreview } from "./claim-field-preview.mjs";
import { verifyClaimInviteLobby } from "./claim-invite-lobby.mjs";
import { verifyBlokMPlayerBoard } from "./claim-player-board.mjs";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { createQaCommunity, signInQaContext } from "./studio-navigation.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const results = join(root, "qa-results");
await mkdir(results, { recursive: true });

const midtrans = createRecordedMidtransAdapter();
let providerCalls = 0;
const server = createSoloServer({
  databasePath: ":memory:",
  runtimeMode: "local",
  now: () => 1_800_000_000_000,
  staticDir: join(root, "dist"),
  midtrans: {
    ...midtrans,
    async createSnapTransaction(input) {
      providerCalls++;
      return midtrans.createSnapTransaction(input);
    },
  },
  allowRulebookSandboxCheckout: true,
  allowSandboxAuthOtp: true,
  adminEmails: ["claim-admin@kelana.test"],
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const rulebooks = `${origin}/api/rulebooks`;
const catalog = `${rulebooks}/catalog`;
const packId = "qa-legacy-claim-checkout";
const title = "QA Legacy Claim Checkout";

async function writeVersion(context, data) {
  const response = await context.request.post(rulebooks, { data });
  const body = await response.json();
  assert.equal(response.status(), 200, JSON.stringify(body));
  assert.equal(body.ok, true);
  return body;
}

let browser;
try {
  browser = await chromium.launch({
    channel: "chromium",
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  const creator = await browser.newContext();
  const admin = await browser.newContext();
  try {
    await signInQaContext(creator, origin, "claim-creator@kelana.test", "Kreator QA");
    await signInQaContext(admin, origin, "claim-admin@kelana.test", "Admin QA");
    const fixture = buildSyntheticLegacyClaimFixture({
      packId, title, byline: "Kelana QA", priceIdr: 30_000,
    });
    const communitySlug = await createQaCommunity(creator, origin);
    await writeVersion(creator, {
      type: "save-draft", communitySlug,
      pack: fixture.pack,
      snapshot: fixture.snapshot,
    });
    await writeVersion(creator, { type: "submit-draft", packId, version: 1 });
    await writeVersion(admin, { type: "publish-version", packId, version: 1 });
  } finally {
    await creator.close();
    await admin.close();
  }

  const buyer = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  try {
    await signInQaContext(buyer, origin, "claim-buyer@kelana.test", "Pembeli QA");
    const page = await buyer.newPage();
    await page.goto(catalogUrl(origin));
    const card = page.locator(`.arena-row[data-pack-id="${packId}"][data-version="1"]`);
    assert.match(await card.innerText(), /Rp30\.000/);
    await card.click();
    const detail = page.getByRole("article", { name: "Detail edisi" });
    await detail.getByRole("heading", { name: title, exact: true }).waitFor();
    const purchase = detail.getByRole("button", { name: "Beli paket · Uji pembayaran", exact: true })
      .and(page.locator("button:enabled"));
    for (const mode of ["solo", "group"]) {
      if (mode === "group") await detail.getByRole("button", { name: "Grup", exact: true }).click();
      const editionUrl = page.url();
      const [denied] = await Promise.all([
        page.waitForResponse((reply) => reply.url() === catalog && reply.request().method() === "POST"),
        purchase.press("Enter"),
      ]);
      const attempt = denied.request().postDataJSON();
      assert.equal(attempt.type, "buy");
      assert.equal(attempt.edition, packId);
      assert.equal(attempt.version, 1);
      assert.equal(attempt.mode, mode);
      assert.equal(denied.status(), 400);
      assert.deepEqual(await denied.json(), { ok: false, error: "pack-unavailable" });
      const alert = detail.getByRole("alert").filter({ hasText: "Edisi ini sudah tidak tersedia" });
      await alert.waitFor();
      assert.doesNotMatch(await alert.innerText(), /pack-unavailable/i);
      assert.equal(page.url(), editionUrl);
      assert.equal(await detail.getByRole("region", { name: "Pembayaran uji" }).count(), 0);
      assert.equal(await page.getByTestId("owned-badge").count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      for (const type of ["check-payment", "simulate-payment"]) {
        const retry = await buyer.request.post(catalog, { data: { ...attempt, type } });
        assert.equal(retry.status(), 404);
        assert.deepEqual(await retry.json(), { error: "order-not-found" });
      }
      const direct = await buyer.request.post(rulebooks, {
        data: { type: "create-order", packId, version: 1, mode, requestId: attempt.requestId },
      });
      assert.equal(direct.status(), 400);
      assert.deepEqual(await direct.json(), { ok: false, error: "pack-unavailable" });
    }
    assert.equal(providerCalls, 0);
    await assertCleanUiCopy(page, "Claim checkout unavailable");
    await page.screenshot({ path: join(results, "rulebook-claim-checkout-unavailable.png") });
    await page.reload();
    await purchase.waitFor();
    assert.equal(await detail.getByRole("region", { name: "Pembayaran uji" }).count(), 0);
    const stored = await buyer.request.get(catalog).then((response) => response.json());
    assert.equal(stored.ownedPackIds.includes(packId), false);
  } finally {
    await buyer.close();
  }
  await verifyClaimTeamReconnect(browser, join(root, "dist"));
  await verifyClaimFieldPreview(browser, join(root, "dist"), results);
  await verifyClaimInviteLobby(browser, origin, results);
  await verifyBlokMPlayerBoard(browser, join(root, "dist"), results);
  await verifyClaimTabletop(browser, join(root, "dist"), results);
  console.log("qa:rulebook-claim passed (public admission denial and authorized private team SSE reconnect)");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
