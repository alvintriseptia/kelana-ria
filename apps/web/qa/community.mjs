import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { signInQaContext, startDraft } from "./studio-navigation.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(root, "qa-results", "community");
const server = createSoloServer({
  databasePath: ":memory:",
  staticDir: path.join(root, "dist"),
  allowSandboxAuthOtp: true,
  adminEmails: ["community-browser-admin@kelana.test"],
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
  await ownerPage.getByRole("button", { name: "Komunitas", exact: true }).click();
  await ownerPage.getByRole("button", { name: "Buat komunitas", exact: true }).click();
  await ownerPage.getByLabel("Nama komunitas", { exact: true }).fill("Jelajah Kota");
  await ownerPage.getByLabel("Slug", { exact: true }).fill("jelajah-kota");
  await ownerPage.getByLabel("Tentang komunitas", { exact: true }).fill("Jalan kaki bersama di Jakarta.");
  await ownerPage.getByLabel("Tampilkan profil publik").check();
  await ownerPage.getByRole("button", { name: "Simpan komunitas", exact: true }).click();
  await ownerPage.getByLabel("Email akun", { exact: true }).waitFor();
  const description = ownerPage.locator("textarea[name=description]");
  const unsavedDescription = "Catatan profil yang masih diedit.";
  await description.fill(unsavedDescription);
  const manageUrl = "**/api/rulebooks/communities/jelajah-kota?manage=1";
  await ownerPage.route(manageUrl, route => route.fulfill({ status: 503, json: { error: "simulated" } }));
  await ownerPage.getByLabel("Email akun", { exact: true }).fill("community-browser-editor@kelana.test");
  await ownerPage.getByRole("button", { name: "Buat kode undangan", exact: true }).click();
  const codeField = ownerPage.getByLabel("Kode undangan baru");
  await codeField.waitFor({ timeout: 5_000 });
  assert.equal(await description.inputValue(), unsavedDescription, "Inviting a teammate must retain unsaved profile edits");
  await ownerPage.unroute(manageUrl);
  const code = await codeField.inputValue();
  assert.match(code, /^[A-Za-z0-9_-]{43}$/);
  await ownerPage.getByRole("button", { name: "Ke anggota dan undangan" }).click();
  assert.equal(await codeField.inputValue(), code, "Jumping to members must preserve the invitation");
  assert.equal(await ownerPage.locator("#community-members-heading").evaluate(heading => heading === document.activeElement), true);

  const editor = await openAccount("community-browser-editor@kelana.test", "Penyunting QA");
  const editorPage = await editor.newPage();
  await editorPage.goto(`${origin}/?play=rulebook-studio&studio=community`);
  await editorPage.getByLabel("Kode undangan", { exact: true }).fill(code);
  await editorPage.getByRole("button", { name: "Terima undangan", exact: true }).click();
  await editorPage.getByText("Penyunting", { exact: true }).waitFor();
  assert.equal(await editorPage.getByRole("button", { name: "Buat kode undangan" }).count(), 0);
  await ownerPage.reload();
  await ownerPage.getByText("Penyunting QA", { exact: true }).waitFor();
  await checkLayout(ownerPage, "studio-community");

  await ownerPage.getByRole("button", { name: "‹ Studio", exact: true }).click();
  await startDraft(ownerPage, "claim-the-city");
  await ownerPage.locator("#st-title").fill("Jelajah Landmark Bersama");
  await ownerPage.getByLabel("Pemilik draf").selectOption("jelajah-kota");
  assert.equal(await ownerPage.locator("#st-price").inputValue(), "0");
  await ownerPage.getByRole("button", { name: "Buat draf", exact: true }).click();
  await ownerPage.getByText("Claim the City · v1 · Jelajah Kota", { exact: true }).waitFor();
  const draftUrl = new URL(ownerPage.url());
  const packId = draftUrl.searchParams.get("draft");
  const version = Number(draftUrl.searchParams.get("version"));

  await editorPage.goto(draftUrl.href);
  await editorPage.locator("#ed-meta-summary").fill("Kegiatan jalan kaki bersama.");
  await editorPage.getByRole("button", { name: "Simpan", exact: true }).click();
  await editorPage.getByTestId("studio-save-status").filter({ hasText: "Tersimpan" }).waitFor();
  await editorPage.locator("[data-step='4']").first().click();
  await editorPage.getByText("Pemilik komunitas dapat mengajukan versi ini.").waitFor();
  assert.equal(await editorPage.getByRole("button", { name: "Ajukan untuk Tinjauan" }).count(), 0);

  const visitor = await openAccount();
  const publicPage = await visitor.newPage();
  await publicPage.goto(`${origin}/komunitas/jelajah-kota`);
  await publicPage.getByRole("heading", { name: "Jelajah Kota", exact: true }).waitFor();
  await publicPage.getByText("Belum ada edisi terbit.").waitFor();
  await ownerPage.reload();
  await ownerPage.locator("[data-step='4']").first().click();
  await ownerPage.getByRole("button", { name: "Ajukan untuk Tinjauan" }).click();
  await ownerPage.locator('[data-version-state="submitted"]').waitFor();
  const admin = await openAccount("community-browser-admin@kelana.test", "Admin QA");
  const published = await admin.request.post(`${origin}/api/rulebooks`, { data: { type: "publish-version", packId, version } });
  assert.equal(published.status(), 200, await published.text());

  await publicPage.reload();
  await publicPage.getByRole("link", { name: "Jelajah Landmark Bersama", exact: false }).waitFor();
  await checkLayout(publicPage, "public-community");
  await publicPage.getByRole("link", { name: "Jelajah Landmark Bersama", exact: false }).click();
  await publicPage.getByRole("link", { name: "Jelajah Kota", exact: true }).click();
  await publicPage.getByRole("heading", { name: "Jelajah Kota", exact: true }).waitFor();
  console.log("Community QA passed (invite, shared draft, owner review, editorial publication, public page and catalog)");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
