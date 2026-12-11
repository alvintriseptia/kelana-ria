import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { crc32, deflateSync } from "node:zlib";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { signInQaContext } from "./studio-navigation.mjs";

function makeSolidPng(width, height, rgba) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body) >>> 0, 0);
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const row = Buffer.alloc(1 + width * 4);
  for (let x = 0; x < width; x++) {
    row[1 + x * 4] = rgba[0];
    row[2 + x * 4] = rgba[1];
    row[3 + x * 4] = rgba[2];
    row[4 + x * 4] = rgba[3];
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const root = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(root, "qa-results", "community");
const officialEmail = "community-browser-official@kelana.test";
const server = createSoloServer({
  databasePath: ":memory:",
  staticDir: path.join(root, "dist"),
  allowSandboxAuthOtp: true,
  allowRulebookSandboxCheckout: true,
  adminEmails: ["community-browser-admin@kelana.test"],
  officialEditionEmail: officialEmail,
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chromium", executablePath: process.env.CHROMIUM_PATH || undefined });

async function openAccount(email, name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  if (email) await signInQaContext(context, origin, email, name);
  return context;
}

async function checkLayout(page, label) {
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 640 }, { width: 768, height: 1024 }, { width: 1100, height: 850 }]) {
    await page.setViewportSize(viewport);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label} overflows at ${viewport.width}px`);
    await assertCleanUiCopy(page, `${label} at ${viewport.width}px`);
    await page.screenshot({ path: path.join(output, `${label}-${viewport.width}.png`), animations: "disabled" });
  }
}

try {
  await mkdir(output, { recursive: true });
  const owner = await openAccount("community-browser-owner@kelana.test", "Kreator QA");
  const ownerPage = await owner.newPage();
  await ownerPage.goto(`${origin}/?play=rulebook-studio`);

  // Option 1: Dedicated Profil Komunitas card in Studio Home sidebar (not inside Draf Saya header)
  const homeCommunityCard = ownerPage.getByTestId("studio-home-community");
  await homeCommunityCard.waitFor();
  assert.equal(await ownerPage.locator(".studio-home .studio-library-heading").getByRole("button", { name: "Komunitas" }).count(), 0);
  await checkLayout(ownerPage, "studio-home-empty");
  await ownerPage.setViewportSize({ width: 390, height: 844 });

  await homeCommunityCard.getByRole("button", { name: "Buat Komunitas", exact: true }).click();
  await ownerPage.getByLabel("Nama komunitas", { exact: true }).fill("Jelajah Kota");
  assert.equal(await ownerPage.getByLabel("Slug", { exact: true }).inputValue(), "jelajah-kota", "Slug must auto-generate from Nama komunitas");
  await ownerPage.getByLabel("Tentang komunitas", { exact: true }).fill("Jalan kaki bersama di Jakarta.");
  await ownerPage.getByLabel("Tampilkan profil publik").check();
  await ownerPage.getByRole("button", { name: "Simpan komunitas", exact: true }).click();

  // Created community opens in Hub with immutable slug display and mobile section tabs
  await ownerPage.getByRole("button", { name: "Buat draf komunitas", exact: true }).waitFor();
  assert.equal(await ownerPage.getByRole("button", { name: "Buat komunitas", exact: true }).count(), 0, "Owner with existing community must not see Buat komunitas button");
  await ownerPage.locator('button[data-community-tab="profile"]').click();
  assert.equal(await ownerPage.locator('input[name="slug"][type="text"]').count(), 0, "Existing community slug must not render as an editable text field");

  const description = ownerPage.locator("textarea[name=description]");
  const unsavedDescription = "Catatan profil yang masih diedit.";
  await description.fill(unsavedDescription);
  await ownerPage.locator("[data-community-dirty]").waitFor({ state: "visible" });
  await ownerPage.locator("[data-community-nav-dirty]").waitFor({ state: "visible" });

  // Attach profile logo and banner files from device -> immediate local preview & preserved across tabs
  const logoFixture = makeSolidPng(96, 96, [24, 78, 56, 255]);
  const bannerFixture = makeSolidPng(320, 120, [196, 224, 152, 255]);
  await ownerPage.locator('input[data-community-file="logo"]').setInputFiles({
    name: "jelajah-logo.png",
    mimeType: "image/png",
    buffer: logoFixture,
  });
  await ownerPage.locator('input[data-community-file="banner"]').setInputFiles({
    name: "jelajah-banner.png",
    mimeType: "image/png",
    buffer: bannerFixture,
  });
  await ownerPage.waitForFunction(() => {
    const logo = document.querySelector('[data-community-preview] .studio-community-preview-logo');
    const banner = document.querySelector('[data-community-preview] .studio-community-preview-banner img');
    return Boolean(logo?.getAttribute("src")?.startsWith("data:image/") && banner?.getAttribute("src")?.startsWith("data:image/"));
  });

  // Switch to Tim tab on mobile and invite teammate while preserving unsaved profile edits & staged media
  await ownerPage.locator('button[data-community-tab="members"]').click();
  const manageUrl = "**/api/rulebooks/communities/jelajah-kota?manage=1";
  await ownerPage.route(manageUrl, route => route.fulfill({ status: 503, json: { error: "simulated" } }));
  await ownerPage.getByLabel("Email akun", { exact: true }).fill("community-browser-editor@kelana.test");
  await ownerPage.getByRole("button", { name: "Buat kode undangan", exact: true }).click();
  const codeField = ownerPage.locator("[data-community-invite-code]");
  const linkField = ownerPage.locator("[data-community-invite-link]");
  await codeField.waitFor({ timeout: 5_000 });
  const initialCode = await codeField.inputValue();
  assert.match(initialCode, /^[A-Za-z0-9_-]{43}$/);

  // Regenerate pending invite code via 1-click recovery button
  await ownerPage.getByRole("button", { name: "Buat ulang kode untuk community-browser-editor@kelana.test", exact: true }).click();
  await ownerPage.waitForFunction(
    prev => document.querySelector("[data-community-invite-code]")?.value !== prev,
    initialCode,
  );
  const code = await codeField.inputValue();
  const inviteLink = await linkField.inputValue();
  assert.match(code, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(inviteLink.includes(`#invite=${code}`), "Shareable invite link must place token in URL hash");

  // Unsaved profile edits and staged images survive tab switching and invite actions
  await ownerPage.locator('button[data-community-tab="profile"]').click();
  assert.equal(await description.inputValue(), unsavedDescription, "Inviting and switching tabs must retain unsaved profile edits");
  assert.ok(
    await ownerPage.locator('[data-community-preview] .studio-community-preview-logo').getAttribute("src").then(src => src?.startsWith("data:image/")),
    "Staged logo attachment must survive tab switching",
  );
  // Restore original description and save the attached logo & banner
  await description.fill("Jalan kaki bersama di Jakarta.");
  await ownerPage.unroute(manageUrl);
  await ownerPage.getByRole("button", { name: "Simpan komunitas", exact: true }).click();
  await ownerPage.getByText("Profil komunitas tersimpan.", { exact: true }).waitFor();
  await ownerPage.waitForFunction(() => {
    const avatar = document.querySelector(".studio-community-avatar img");
    return Boolean(avatar?.getAttribute("src")?.startsWith("/api/rulebooks/communities/jelajah-kota/media/logo?v=") && avatar.complete && avatar.naturalWidth > 0);
  });
  await checkLayout(ownerPage, "studio-community-profile");
  await ownerPage.setViewportSize({ width: 390, height: 844 });

  await ownerPage.locator('button[data-community-tab="members"]').click();
  assert.equal(await codeField.inputValue(), code, "Returning to Tim tab must preserve the invitation");

  // Destructive confirmation dialog on invite revocation (cancel keeps, confirm deletes)
  await ownerPage.getByLabel("Email akun", { exact: true }).fill("temp-cancel@kelana.test");
  await ownerPage.getByRole("button", { name: "Buat kode undangan", exact: true }).click();
  await ownerPage.getByRole("button", { name: "Batalkan undangan temp-cancel@kelana.test", exact: true }).click();
  const cancelDialog = ownerPage.locator("dialog.studio-community-dialog");
  await cancelDialog.waitFor({ state: "visible" });
  await cancelDialog.getByRole("button", { name: "Batal", exact: true }).click();
  await ownerPage.getByRole("button", { name: "Batalkan undangan temp-cancel@kelana.test", exact: true }).waitFor();
  await ownerPage.getByRole("button", { name: "Batalkan undangan temp-cancel@kelana.test", exact: true }).click();
  await cancelDialog.getByRole("button", { name: "Ya, batalkan", exact: true }).click();
  await ownerPage.waitForFunction(() => !document.body.innerText.includes("temp-cancel@kelana.test"));

  // Editor opens shareable #invite= link directly: hash strips and code prefills
  const editor = await openAccount("community-browser-editor@kelana.test", "Penyunting QA");
  const editorPage = await editor.newPage();
  await editorPage.goto(inviteLink);
  const tokenInput = editorPage.getByLabel("Kode undangan", { exact: true });
  await tokenInput.waitFor();
  assert.equal(await tokenInput.inputValue(), code, "Invite link hash must prefill Kode undangan");
  assert.equal(await editorPage.evaluate(() => location.hash), "", "Invite hash must be stripped from URL");
  await editorPage.getByRole("button", { name: "Terima undangan", exact: true }).click();
  await editorPage.getByText("Peran Anda: Penyunting", { exact: true }).waitFor();
  await editorPage.getByText("Jalan kaki bersama di Jakarta.", { exact: true }).waitFor();
  assert.equal(await editorPage.getByRole("button", { name: "Buat kode undangan" }).count(), 0);
  assert.equal(await editorPage.getByRole("button", { name: "Buat draf komunitas" }).count(), 0);
  assert.equal(await editorPage.getByRole("button", { name: "Buat komunitas", exact: true }).count(), 1, "Editor without an owned community can still create their own");
  assert.equal(await editorPage.getByTestId("community-finance-section").count(), 0, "Editor must not see community finance section");

  await ownerPage.reload();
  await ownerPage.locator('button[data-community-tab="members"]').click();
  await ownerPage.getByText("Penyunting QA", { exact: true }).waitFor();
  // Verify compact single-context desktop sidebar layout (only active context visible at 1100px, no single-item switcher)
  await ownerPage.setViewportSize({ width: 1100, height: 850 });
  assert.equal(await ownerPage.locator(".studio-community-switcher").count(), 0, "Single-community owner must not see redundant switcher");
  assert.equal(await ownerPage.locator('[data-community-panel="members"]').isVisible(), true);
  assert.equal(await ownerPage.locator('[data-community-panel="profile"]').isVisible(), false, "Inactive Profil panel must stay hidden on desktop");
  assert.equal(await ownerPage.locator('[data-community-panel="drafts"]').isVisible(), false, "Inactive Draf panel must stay hidden on desktop");
  assert.equal(await ownerPage.locator('[data-community-panel="finance"]').isVisible(), false, "Inactive Saldo panel must stay hidden on desktop");
  await checkLayout(ownerPage, "studio-community");
  await ownerPage.setViewportSize({ width: 390, height: 844 });

  // Owner launches pre-selected PAID community draft (Rp 25.000) directly from the Komunitas hub
  await ownerPage.locator('button[data-community-tab="drafts"]').click();
  await ownerPage.getByRole("button", { name: "Buat draf komunitas", exact: true }).click();
  await ownerPage.locator('button[data-format="hide-and-seek"]').click();
  await ownerPage.locator("#st-title").waitFor();
  await ownerPage.getByText("Pemilik draf · Jelajah Kota", { exact: true }).waitFor();
  assert.equal(await ownerPage.locator("#st-price").evaluate(el => el.readOnly), false, "Community owner must be able to set paid price");
  await ownerPage.locator("#st-price").fill("25000");
  await ownerPage.locator("#st-title").fill("Jelajah Landmark Bersama");
  await ownerPage.getByRole("button", { name: "Buat draf", exact: true }).click();
  await ownerPage.getByText("Hide & Seek · v1 · Jelajah Kota", { exact: true }).waitFor();
  const draftUrl = new URL(ownerPage.url());
  const packId = draftUrl.searchParams.get("draft");
  const version = Number(draftUrl.searchParams.get("version"));

  // Studio Home shows Profil Komunitas card with membership + scope filter on Draf Saya
  await ownerPage.getByRole("button", { name: "‹ Studio", exact: true }).click();
  await ownerPage.getByTestId("studio-home-community").getByText("Jelajah Kota").waitFor();
  await ownerPage.getByRole("button", { name: "Pribadi (0)", exact: true }).click();
  await ownerPage.getByText("Belum ada draf pada filter ini.").waitFor();
  await ownerPage.getByRole("button", { name: "Jelajah Kota (1)", exact: true }).click();
  await ownerPage.locator("button.studio-draft", { hasText: "Jelajah Landmark Bersama" }).waitFor();
  await checkLayout(ownerPage, "studio-home-community");
  await ownerPage.setViewportSize({ width: 390, height: 844 });

  // Editor sees the draft directly inside Komunitas, cannot delete it, sees price readonly, edits summary, and cannot submit
  await editorPage.reload();
  await editorPage.getByRole("button", { name: /Jelajah Landmark Bersama/ }).waitFor();
  assert.equal(await editorPage.locator('button[data-community-action="delete-draft"]').count(), 0, "Editor must not see draft delete button");
  assert.equal(await editorPage.locator('button[data-community-action="archive-draft"]').count(), 0, "Editor must not see archive button");
  await editorPage.getByRole("button", { name: /Jelajah Landmark Bersama/ }).click();
  assert.equal(await editorPage.locator("#ed-meta-price").evaluate(el => el.readOnly), true, "Community editor must see price as readonly");
  await editorPage.locator("#ed-meta-summary").fill("Kegiatan jalan kaki bersama.");
  await editorPage.getByRole("button", { name: "Simpan", exact: true }).click();
  await editorPage.getByTestId("studio-save-status").filter({ hasText: "Tersimpan" }).waitFor();
  await editorPage.locator("[data-step='4']").first().click();
  await editorPage.getByText("Pemilik komunitas dapat mengajukan versi ini.").waitFor();
  assert.equal(await editorPage.getByRole("button", { name: "Ajukan untuk Tinjauan" }).count(), 0);

  // Visitor & Admin editorial publication -> public page renders real Rp 25.000 price (not Gratis)
  const visitor = await openAccount();
  const publicPage = await visitor.newPage();
  await publicPage.goto(`${origin}/komunitas/jelajah-kota`);
  await publicPage.getByRole("heading", { name: "Jelajah Kota", exact: true }).waitFor();
  await publicPage.getByText("Belum ada edisi terbit.").waitFor();

  await ownerPage.goto(draftUrl.href);
  await ownerPage.locator("[data-step='4']").first().click();
  await ownerPage.getByRole("button", { name: "Ajukan untuk Tinjauan" }).click();
  await ownerPage.locator('[data-version-state="submitted"]').waitFor();
  const admin = await openAccount("community-browser-admin@kelana.test", "Admin QA");
  const published = await admin.request.post(`${origin}/api/rulebooks`, { data: { type: "publish-version", packId, version } });
  assert.equal(published.status(), 200, await published.text());

  await publicPage.reload();
  await publicPage.getByRole("link", { name: "Jelajah Landmark Bersama", exact: false }).waitFor();
  await publicPage.getByText("Rp 25.000", { exact: false }).waitFor();
  await publicPage.waitForFunction(() => {
    const logo = document.querySelector(".community-logo");
    const banner = document.querySelector(".community-banner img");
    return Boolean(logo?.complete && logo.naturalWidth > 0 && banner?.complete && banner.naturalWidth > 0);
  });
  await checkLayout(publicPage, "public-community");
  await publicPage.getByRole("link", { name: "Jelajah Landmark Bersama", exact: false }).click();
  await publicPage.waitForFunction(() => {
    const bylineLogo = document.querySelector(".cat-community-byline img");
    return Boolean(bylineLogo?.complete && bylineLogo.naturalWidth > 0);
  });
  await publicPage.getByRole("link", { name: "Jelajah Kota", exact: true }).click();
  await publicPage.getByRole("heading", { name: "Jelajah Kota", exact: true }).waitFor();

  // Buyer completes sandbox checkout via API (simulating Midtrans settlement) -> Owner sees Rp 21.250 Saldo & requests payout
  const buyer = await openAccount("community-browser-buyer@kelana.test", "Pembeli QA");
  const buyRes = await buyer.request.post(`${origin}/api/rulebooks/catalog`, {
    data: { type: "buy", edition: packId, version, mode: "group", requestId: "req-browser-comm-buy-01", hostName: "Pembeli QA" },
  });
  assert.equal(buyRes.status(), 200, await buyRes.text());
  const settleRes = await buyer.request.post(`${origin}/api/rulebooks/catalog`, {
    data: { type: "simulate-payment", edition: packId, version, mode: "group", requestId: "req-browser-comm-buy-01", hostName: "Pembeli QA" },
  });
  assert.equal(settleRes.status(), 200, await settleRes.text());
  const settledBuyerBody = await settleRes.json();
  if (settledBuyerBody?.pass?.roomCode) {
    const leaveBuyer = await buyer.request.post(`${origin}/api/rulebooks`, {
      data: { type: "room-action", roomCode: settledBuyerBody.pass.roomCode, action: { type: "leave", actionId: "leave-buyer-initial-01" } },
    });
    assert.equal(leaveBuyer.status(), 200, await leaveBuyer.text());
  }

  await ownerPage.goto(`${origin}/?play=rulebook-studio&studio=community`);
  await ownerPage.setViewportSize({ width: 390, height: 844 });
  await ownerPage.locator('button[data-community-tab="finance"]').click();
  assert.equal((await ownerPage.getByTestId("community-available-balance").innerText()).trim(), "Rp 21.250");
  await checkLayout(ownerPage, "studio-community-saldo");
  await ownerPage.setViewportSize({ width: 1100, height: 850 });
  await ownerPage.getByTestId("community-finance-section").scrollIntoViewIfNeeded();
  await ownerPage.screenshot({ path: path.join(output, "studio-community-saldo-finance-1100.png"), animations: "disabled" });
  await ownerPage.setViewportSize({ width: 390, height: 844 });

  await ownerPage.getByLabel("Nama penerima", { exact: true }).fill("Bendahara Jelajah Kota");
  await ownerPage.getByLabel("Tujuan rekening / e-wallet & catatan konfirmasi", { exact: true }).fill("BCA 1234567890 a.n. Bendahara");
  await ownerPage.getByRole("button", { name: "Ajukan pencairan", exact: true }).click();
  await ownerPage.waitForFunction(() => document.querySelector('[data-testid="community-pending-payout"]')?.textContent?.trim() === "Rp 21.250");

  // Official Edition Manager opens Studio -> Pencairan Komunitas -> marks transfer paid with reference
  const official = await openAccount(officialEmail, "Pengelola Resmi");
  const officialPage = await official.newPage();
  await officialPage.goto(`${origin}/?play=rulebook-studio`);
  const officialEditions = officialPage.getByTestId("studio-official-editions");
  await officialEditions.getByRole("button", { name: "Buat Edisi Resmi", exact: true }).click();
  await officialPage.reload();
  await officialPage.getByText("Pemilik draf · Edisi Resmi", { exact: true }).waitFor();
  await officialPage.getByRole("button", { name: "‹ Studio", exact: true }).click();

  await officialPage.getByRole("button", { name: "Buat Game", exact: true }).click();
  await officialPage.getByRole("region", { name: "Pilih komunitas" })
    .getByRole("button", { name: "Buat Komunitas", exact: true }).click();
  await officialPage.getByLabel("Nama komunitas", { exact: true }).fill("Klub Penjelajah");
  await officialPage.getByRole("button", { name: "Simpan komunitas", exact: true }).click();
  await officialPage.getByText("Pemilik draf · Klub Penjelajah", { exact: true }).waitFor();
  assert.ok(await officialPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await officialPage.getByRole("button", { name: "‹ Studio", exact: true }).click();

  assert.equal(await officialEditions.getByRole("button", { name: /Pencairan/ }).count(), 0);
  await officialPage.getByRole("region", { name: "Operasional Studio" })
    .getByRole("button", { name: "Antrean Pencairan Komunitas", exact: true }).click();
  await officialPage.getByTestId("studio-payouts-panel").waitFor();
  await officialPage.getByText("Bendahara Jelajah Kota", { exact: false }).waitFor();
  await checkLayout(officialPage, "studio-payouts");
  await officialPage.setViewportSize({ width: 390, height: 844 });

  await officialPage.getByRole("button", { name: "Tandai Ditransfer", exact: true }).click();
  const resolveDialog = officialPage.locator("dialog.studio-payout-dialog");
  await resolveDialog.waitFor({ state: "visible" });
  await resolveDialog.getByLabel("Referensi transfer manual", { exact: true }).fill("TRF-QA-2026-01");
  await resolveDialog.getByRole("button", { name: "Konfirmasi Ditransfer", exact: true }).click();
  await officialPage.getByText("ditandai selesai ditransfer", { exact: false }).waitFor();

  // Owner reloads Saldo -> sees Sudah Dicairkan = Rp 21.250 and transfer reference
  await ownerPage.reload();
  await ownerPage.locator('button[data-community-tab="finance"]').click();
  assert.equal((await ownerPage.getByTestId("community-paid-payout").innerText()).trim(), "Rp 21.250");
  await ownerPage.getByText("TRF-QA-2026-01").waitFor();

  // Owner archives published edition from Komunitas -> Draf: hidden publicly, buyer retains replay, owner can reactivate
  await ownerPage.locator('button[data-community-tab="drafts"]').click();
  await checkLayout(ownerPage, "studio-community-drafts");
  await ownerPage.setViewportSize({ width: 390, height: 844 });
  await ownerPage.getByRole("button", { name: "Arsipkan Jelajah Landmark Bersama", exact: true }).click();
  const archiveDialog = ownerPage.locator("dialog.studio-community-dialog");
  await archiveDialog.waitFor({ state: "visible" });
  await archiveDialog.getByRole("button", { name: "Ya, arsipkan", exact: true }).click();
  await ownerPage.getByText("Jelajah Landmark Bersama (v1) diarsipkan dari katalog publik.", { exact: true }).waitFor();
  await ownerPage.locator('[data-community-panel="drafts"] [data-version-state="archived"]').waitFor();

  // Public community page hides archived edition while existing paid buyer still sees owned replay page
  await publicPage.goto(`${origin}/komunitas/jelajah-kota`);
  await publicPage.getByText("Belum ada edisi terbit.").waitFor();
  const buyerPage = await buyer.newPage();
  await buyerPage.goto(`${origin}/catalog?edition=${encodeURIComponent(packId)}&version=${version}`);
  await buyerPage.getByText("✓ Dimiliki · Diarsipkan", { exact: true }).waitFor();
  await buyerPage.getByText("Edisi ini diarsipkan dari katalog publik, tetapi kamu tetap dapat memainkannya kembali.", { exact: true }).waitFor();
  await buyerPage.getByRole("button", { name: "Buat ruang", exact: true }).waitFor();
  await buyerPage.close();

  // Owner reactivates archived edition from Komunitas -> Draf -> public community page lists it again
  await ownerPage.getByRole("button", { name: "Aktifkan kembali Jelajah Landmark Bersama", exact: true }).click();
  await ownerPage.getByText("Jelajah Landmark Bersama (v1) aktif kembali di katalog publik.", { exact: true }).waitFor();
  await publicPage.reload();
  await publicPage.getByRole("link", { name: "Jelajah Landmark Bersama", exact: false }).waitFor();

  // Owner creates a second throwaway draft and deletes it directly from Komunitas -> Draf
  const tempDraftRes = await owner.request.post(`${origin}/api/rulebooks`, {
    data: {
      type: "clone-official", templatePackId: "official-jakarta-compact-seek", packId: "jelajah-hapus-qa",
      title: "Draf Sementara QA", byline: "Jelajah Kota", priceIdr: 0, communitySlug: "jelajah-kota",
    },
  });
  assert.equal(tempDraftRes.status(), 200, await tempDraftRes.text());
  await ownerPage.reload();
  await ownerPage.getByRole("button", { name: "Hapus draf Draf Sementara QA", exact: true }).click();
  const deleteDraftDialog = ownerPage.locator("dialog.studio-community-dialog");
  await deleteDraftDialog.waitFor({ state: "visible" });
  await deleteDraftDialog.getByRole("button", { name: "Hapus permanen", exact: true }).click();
  await ownerPage.getByText("Draf Draf Sementara QA (v1) dihapus.", { exact: true }).waitFor();
  assert.equal(await ownerPage.locator("[data-community-drafts-count]").innerText(), "1");

  // Destructive confirmation dialog on member revocation
  await ownerPage.locator('button[data-community-tab="members"]').click();
  await ownerPage.getByRole("button", { name: "Cabut akses Penyunting QA", exact: true }).click();
  const revokeDialog = ownerPage.locator("dialog.studio-community-dialog");
  await revokeDialog.waitFor({ state: "visible" });
  await revokeDialog.getByRole("button", { name: "Batal", exact: true }).click();
  await ownerPage.getByText("Penyunting QA", { exact: true }).waitFor();
  await ownerPage.getByRole("button", { name: "Cabut akses Penyunting QA", exact: true }).click();
  await revokeDialog.getByRole("button", { name: "Ya, cabut akses", exact: true }).click();
  await ownerPage.waitForFunction(() => !document.body.innerText.includes("Penyunting QA"));

  // Owner removes uploaded banner via Hapus -> saves cleanly and removes banner from public preview
  await ownerPage.locator('button[data-community-tab="profile"]').click();
  await ownerPage.locator('button[data-community-action="remove-media"][data-media-slot="banner"]').click();
  await ownerPage.getByRole("button", { name: "Simpan komunitas", exact: true }).click();
  await ownerPage.getByText("Profil komunitas tersimpan.", { exact: true }).waitFor();
  assert.equal(await ownerPage.locator('[data-community-preview] .studio-community-preview-banner').count(), 0, "Removed banner must disappear from preview after save");
  assert.equal(await ownerPage.locator(".studio-community-avatar img").count(), 1, "Unchanged logo must remain after removing banner");

  console.log("Community QA passed (compact sidebar/tabs, image attachments, paid draft, readonly editor price, public Rp price, saldo, payout & revocation)");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
