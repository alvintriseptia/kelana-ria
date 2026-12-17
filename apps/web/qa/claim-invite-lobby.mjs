import assert from "node:assert/strict";
import { join } from "node:path";
import { verifyClaimPlayerMove, verifyJakartaClaimEffects } from "./claim-player-board.mjs";
import { contrastRatio } from "./contrast.mjs";
import { verifyLobbyFeedbackIcons } from "./game-feedback.mjs";
import { signInQaContext } from "./studio-navigation.mjs";

async function verifyLobbyMenu(page) {
  const menu = page.getByLabel("Menu permainan");
  await menu.press("Enter");
  await verifyLobbyFeedbackIcons(page);
  for (const name of ["Panduan", "Perbarui ruang"]) {
    const item = page.getByRole("button", { name, exact: true });
    assert.ok(await contrastRatio(item) >= 4.5, `${name} must meet 4.5:1 contrast at rest`);
    await item.hover();
    assert.ok(await contrastRatio(item) >= 4.5, `${name} must meet 4.5:1 contrast on hover`);
    await page.mouse.move(1, 1);
    await page.keyboard.press("Tab");
    assert.ok(await item.evaluate(node => node === document.activeElement && node.matches(":focus-visible")));
    assert.ok(await contrastRatio(item) >= 4.5, `${name} must meet 4.5:1 contrast on focus`);
    const { width, height } = await item.boundingBox();
    assert.ok(width >= 44 && height >= 44);
  }

  const refreshed = page.waitForResponse(response => response.request().postDataJSON()?.type === "read-claim-team-lobby");
  await page.keyboard.press("Enter");
  assert.ok((await refreshed).ok());
  assert.ok(await menu.evaluate(node => node === document.activeElement));

  await menu.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const guide = page.getByRole("dialog", { name: "Panduan", exact: true });
  await guide.waitFor();
  await page.keyboard.press("Escape");
  await guide.waitFor({ state: "hidden" });
  assert.ok(await menu.evaluate(node => node === document.activeElement));
}

async function renameFromTeamRow(page, oldName, newName, { recover = false } = {}) {
  const sheet = page.getByRole("dialog", { name: "Tim di Ruang" });
  const pencil = sheet.getByRole("button", { name: `Ubah nama tim ${oldName}`, exact: true });
  const input = sheet.getByRole("textbox", { name: "Nama tim", exact: true });
  await pencil.press("Enter");
  await input.waitFor();
  await page.waitForFunction(() => document.activeElement?.matches(".claim-lobby-inline-name input"));
  assert.equal(await input.inputValue(), oldName);
  assert.equal(await sheet.getByRole("heading", { name: oldName, exact: true }).count(), 0);
  if (recover) {
    await input.fill("Nama yang dibatalkan");
    await input.press("Escape");
    await input.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label")?.startsWith("Ubah nama tim "));
    await pencil.press("Enter");
    assert.equal(await input.inputValue(), oldName);
    await input.fill("Tim 2");
    await input.press("Enter");
    const message = sheet.getByRole("alert").filter({ hasText: /Nama tim sudah dipakai/ });
    await message.waitFor();
    assert.equal(await input.inputValue(), "Tim 2");
    assert.equal(await input.getAttribute("aria-invalid"), "true");
  }
  await input.fill(newName);
  await sheet.getByRole("button", { name: "Simpan nama", exact: true }).click();
  await input.waitFor({ state: "detached" });
  await page.waitForFunction(label => document.activeElement?.getAttribute("aria-label") === label, `Ubah nama tim ${newName}`);
}

export async function verifyClaimInviteLobby(browser, origin, results) {
  const mobile = { width: 390, height: 844 };
  const small = { width: 320, height: 640 };
  const largePhone = { width: 430, height: 932 };
  const contexts = [];
  async function open(viewport) {
    const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
    contexts.push(context);
    return { context, page: await context.newPage() };
  }
  const assertFits = async page => assert.ok(await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth), `Horizontal overflow at ${page.url()}`);
  async function verifyCompactTeamSheet(page, name, edition, { full = false } = {}) {
    const previousViewport = page.viewportSize();
    const trigger = page.getByRole("button", { name: "Tim di Ruang" });
    const sheet = page.getByRole("dialog", { name: "Tim di Ruang" });
    const disclosure = sheet.getByRole("button", { name: `Kelola ${name}, tim kamu`, exact: true });
    const pencil = sheet.getByRole("button", { name: `Ubah nama tim ${name}`, exact: true });
    for (const viewport of [small, mobile, largePhone]) {
      await page.setViewportSize(viewport);
      await trigger.press("Enter");
      await sheet.waitFor();
      assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
      const metaId = await disclosure.getAttribute("aria-describedby");
      const row = sheet.locator(`[id="${metaId}"]`).locator("xpath=..");
      await assertFits(page);
      assert.ok(await sheet.evaluate(node => node.scrollWidth <= node.clientWidth));
      const nameMetrics = await row.locator(".claim-lobby-team-name").evaluate(node => ({
        text: node.textContent,
        whiteSpace: getComputedStyle(node).whiteSpace,
        textOverflow: getComputedStyle(node).textOverflow,
        truncated: node.scrollWidth > node.clientWidth,
      }));
      assert.equal(nameMetrics.text, name);
      assert.equal(nameMetrics.whiteSpace, "nowrap");
      assert.equal(nameMetrics.textOverflow, "ellipsis");
      if (viewport.width === small.width) assert.ok(nameMetrics.truncated);
      const meta = row.locator(".claim-lobby-team-meta");
      assert.ok(await meta.evaluate(node => node.offsetHeight <= node.firstElementChild.offsetHeight + 1));
      if (full) await meta.getByText("Penuh", { exact: true }).waitFor();
      const [editBox, detailBox] = await Promise.all([pencil.boundingBox(), disclosure.boundingBox()]);
      assert.ok(editBox.width >= 44 && editBox.height >= 44 && detailBox.width >= 44 && detailBox.height >= 44);
      assert.ok(Math.abs(editBox.x + editBox.width - detailBox.x) <= 1, "The icon hit areas meet without overlapping");
      const [pencilGlyph, chevronGlyph] = await Promise.all([pencil.locator("span").boundingBox(), disclosure.locator("span").boundingBox()]);
      assert.ok(chevronGlyph.x + chevronGlyph.width / 2 - (pencilGlyph.x + pencilGlyph.width / 2) < 40);
      await page.screenshot({ path: join(results, `${edition}-team-sheet-${viewport.width}.png`), animations: "disabled" });

      const [rowBefore, nameBefore] = await Promise.all([row.boundingBox(), row.locator(".claim-lobby-team-name").boundingBox()]);
      await pencil.press("Enter");
      const field = row.getByRole("textbox", { name: "Nama tim", exact: true });
      await field.waitFor();
      const [rowWhileEditing, fieldBox] = await Promise.all([row.boundingBox(), field.boundingBox()]);
      assert.equal(rowWhileEditing.height, rowBefore.height);
      assert.equal(fieldBox.x, nameBefore.x);
      if (viewport.width === small.width) {
        await page.screenshot({ path: join(results, `${edition}-team-rename-${viewport.width}.png`), animations: "disabled" });
        await field.fill("Draf tersimpan sementara");
        await row.locator(".claim-lobby-team-emblem").click();
        assert.equal(await field.inputValue(), "Draf tersimpan sementara");
      }
      await row.getByRole("button", { name: "Batal", exact: true }).click();
      await field.waitFor({ state: "detached" });
      await pencil.and(page.locator(":focus")).waitFor();

      await disclosure.press("Enter");
      const fullName = sheet.getByRole("heading", { name, exact: true });
      await fullName.waitFor();
      assert.ok(await fullName.evaluate(node => node.scrollWidth <= node.clientWidth));
      assert.ok(await sheet.evaluate(node => node.scrollWidth <= node.clientWidth));
      await sheet.getByLabel("Warna tim").waitFor();
      await sheet.getByLabel("Kapten baru", { exact: true }).waitFor();
      await sheet.getByLabel("Pemain", { exact: true }).waitFor();
      assert.equal(await sheet.getByLabel("Pindah ke", { exact: true }).count(), 1);
      await sheet.getByRole("button", { name: "Kelola Tim 2", exact: true }).press("Enter");
      assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
      await page.keyboard.press("Escape");
      await sheet.waitFor({ state: "hidden" });
      assert.ok(await trigger.evaluate(node => node === document.activeElement));
    }
    await page.setViewportSize(previousViewport);
  }
  const route = "/catalog?edition=official-jakarta-edition";
  const title = "Jakarta Edition";
  const jakartaTeam = "Jelajah Kota dan Ruang Baca";
  try {
    const host = await open(mobile);
    await host.page.goto(origin + route + "&version=99");
    await host.page.getByRole("alert").filter({ hasText: "Edisi sudah tidak tersedia" }).waitFor();
    await host.page.goto(origin + route + "&version=1");
    await host.page.getByRole("heading", { name: title, exact: true }).waitFor();
    await host.page.goto(origin + route);
    await host.page.getByRole("heading", { name: title, exact: true }).waitFor();
    await assertFits(host.page);
    await host.page.screenshot({ path: join(results, "jakarta-invite-edition-390.png"), animations: "disabled" });
    await host.page.getByRole("button", { name: "Buat Ruang Gratis" }).click();
    await host.page.getByRole("dialog").waitFor();
    await host.page.keyboard.press("Escape");
    await signInQaContext(host.context, origin, "jakarta-room-host@kelana.test", "Host Jakarta");
    await host.page.reload();
    const creation = Promise.withResolvers();
    const creatingResponse = host.page.waitForResponse(response => response.request().method() === "POST" &&
      response.request().url().endsWith("/api/rulebooks") &&
      response.request().postDataJSON().type === "create-public-claim-lobby");
    await host.page.route("**/api/rulebooks", async route => {
      if (route.request().method() === "POST" && route.request().postDataJSON().type === "create-public-claim-lobby") {
        await creation.promise;
      }
      await route.continue();
    });
    try {
      await host.page.getByRole("button", { name: "Buat Ruang Gratis" }).click();
      const creating = host.page.getByRole("button", { name: "Membuat ruang…" });
      await creating.waitFor();
      assert.ok(await creating.isDisabled());
      assert.ok(await host.page.getByRole("heading", { name: title, exact: true }).isVisible());
    } finally {
      creation.resolve();
    }
    assert.ok((await creatingResponse).ok());
    await host.page.unroute("**/api/rulebooks");
    const hostTeams = host.page.getByRole("button", { name: "Tim di Ruang" });
    await hostTeams.waitFor();
    const inviteUrl = host.page.url();
    assert.ok(await contrastRatio(host.page.locator(".player-lobby-name")) >= 4.5);
    await verifyLobbyMenu(host.page);
    assert.equal(await host.page.getByTestId("lobby-room-code").isVisible(), false);
    await host.page.getByRole("button", { name: "Undang" }).press("Enter");
    const code = (await host.page.getByTestId("lobby-room-code").innerText()).trim();
    assert.match(code, /^C-[A-Z0-9]{10}$/);
    assert.equal(await host.page.getByRole("button", { name: "Mulai pertandingan" }).count(), 0);
    await host.page.getByRole("button", { name: /QR/ }).click();
    await host.page.getByRole("dialog").waitFor();
    await host.page.keyboard.press("Escape");
    assert.equal(await host.page.getByRole("button", { name: "Undang" }).evaluate(node => node === document.activeElement), true);

    await hostTeams.click();
    await renameFromTeamRow(host.page, "Tim 1", jakartaTeam, { recover: true });
    await host.page.getByLabel(`Kelola ${jakartaTeam}`, { exact: true }).waitFor();
    await host.page.getByRole("button", { name: "Tambah Tim" }).click();
    await host.page.getByRole("textbox", { name: "Nama tim baru" }).fill("Pelacak Tambahan");
    await host.page.getByRole("button", { name: "Simpan tim", exact: true }).click();
    const addedTeam = host.page.getByLabel("Kelola Pelacak Tambahan", { exact: true });
    await addedTeam.click();
    const added = host.page.locator(".claim-lobby-team-list > li").filter({ has: addedTeam });
    await added.getByRole("button", { name: "Hapus tim kosong" }).click();
    await addedTeam.waitFor({ state: "detached" });
    await assertFits(host.page);
    await host.page.keyboard.press("Escape");

    async function pickTeam(page, name, team) {
      const form = page.getByRole("region", { name: "Gabung Tim" });
      await form.getByRole("textbox", { name: "Nama Pemain" }).fill(name);
      await form.locator(`input[value="${team}"]`).press("Space");
      await form.getByRole("button", { name: "Gabung Tim" }).press("Enter");
      const confirmation = page.getByRole("region", { name: "Tim kamu" });
      await confirmation.getByRole("heading").waitFor();
      await page.waitForFunction(() => document.activeElement?.matches('[aria-label="Tim kamu"] h2'));
      await assertFits(page);
    }
    await host.page.getByRole("button", { name: "Gabung Tim", exact: true }).click();
    await pickTeam(host.page, "Host Jakarta", "team-1");

    const guest = await open(small);
    await guest.page.goto(inviteUrl);
    await guest.page.getByRole("heading", { name: "Gabung Tim" }).waitFor();
    assert.ok(await contrastRatio(guest.page.getByRole("button", { name: "Gabung Tim" })) >= 4.5);
    await assertFits(guest.page);
    await guest.page.screenshot({ path: join(results, "jakarta-invite-guest-320.png"), animations: "disabled" });
    await pickTeam(guest.page, "Dina", "team-2");
    await guest.page.reload();
    const guestTeam = guest.page.getByRole("region", { name: "Tim kamu" });
    await guestTeam.getByText("Kamu kapten", { exact: false }).waitFor();
    assert.equal(await guest.page.getByRole("button", { name: "Tim siap" }).isDisabled(), true);

    const teammate = await open({ width: 1140, height: 850 });
    await teammate.page.goto(`${origin}/catalog`);
    await teammate.page.getByRole("button", { name: "Gabung Ruang" }).click();
    const dialog = teammate.page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Kode Ruang" }).fill(code.toLowerCase());
    assert.equal(await dialog.getByRole("textbox", { name: "Nama Pemain" }).count(), 0);
    await dialog.getByRole("button", { name: "Gabung Ruang", exact: true }).click();
    await pickTeam(teammate.page, "Rafiqul Adyatama Kurnia Wijaya", "team-1");
    assert.equal(await teammate.page.getByRole("button", { name: "Tim siap" }).count(), 0);
    assert.equal(await teammate.page.getByRole("button", { name: "Mulai pertandingan" }).count(), 0);
    await teammate.page.getByRole("button", { name: new RegExp(`${jakartaTeam}, kamu`) }).press("Enter");
    await teammate.page.getByText("Host Jakarta · Kapten", { exact: true }).waitFor();
    assert.equal(await teammate.page.getByRole("button", { name: /^Ubah nama tim|Tambah Tim$/ }).count(), 0);
    assert.equal(await teammate.page.getByText("Dina · Kapten", { exact: true }).count(), 0);
    assert.equal(await teammate.page.getByLabel("Lihat anggota Tim 2").count(), 0);
    await teammate.page.keyboard.press("Escape");
    await teammate.page.getByLabel("Menu permainan").click();
    await teammate.page.getByRole("button", { name: "Keluar", exact: true }).click();
    await teammate.page.getByRole("dialog", { name: "Keluar dari ruang?" }).getByTestId("confirm-dialog-submit").click();
    await teammate.page.getByRole("heading", { name: "Arena", level: 1 }).waitFor();
    await teammate.page.goto(inviteUrl);
    await pickTeam(teammate.page, "Rafiqul Adyatama Kurnia Wijaya", "team-1");
    await host.page.getByRole("button", { name: "Tim siap", exact: true }).click();
    await teammate.page.getByRole("button", { name: "Tim di Ruang" }).click();
    const teammateSheet = teammate.page.getByRole("dialog", { name: "Tim di Ruang" });
    await teammateSheet.getByRole("button", { name: `Lihat anggota ${jakartaTeam}, tim kamu`, exact: true }).click();
    assert.equal(await teammateSheet.getByLabel("Pemain", { exact: true }).count(), 0);
    await teammateSheet.getByLabel("Pindah ke", { exact: true }).selectOption("team-2");
    await teammateSheet.getByRole("button", { name: "Pindahkan", exact: true }).click();
    await teammateSheet.getByRole("button", { name: "Lihat anggota Tim 2, tim kamu", exact: true }).click();
    await host.page.getByText(`${jakartaTeam} butuh 1 pemain lagi.`, { exact: true }).waitFor();
    assert.ok(await host.page.getByRole("button", { name: "Tim siap", exact: true }).isDisabled());
    await teammateSheet.getByLabel("Pindah ke", { exact: true }).selectOption("team-1");
    await teammateSheet.getByRole("button", { name: "Pindahkan", exact: true }).click();
    await teammateSheet.getByRole("button", { name: `Lihat anggota ${jakartaTeam}, tim kamu`, exact: true }).waitFor();
    await teammate.page.keyboard.press("Escape");
    await verifyCompactTeamSheet(host.page, jakartaTeam, "jakarta");

    const second = await open(small);
    await second.page.goto(inviteUrl);
    const joinForm = second.page.getByRole("region", { name: "Gabung Tim" });
    const nameInput = joinForm.getByRole("textbox", { name: "Nama Pemain" });
    const teamSelect = joinForm.locator('input[value="team-2"]');
    await nameInput.fill("Dina");
    await teamSelect.press("Space");
    await joinForm.getByRole("button", { name: "Gabung Tim" }).click();
    await second.page.getByRole("alert").filter({ hasText: "Nama ini sudah dipakai" }).waitFor();
    assert.equal(await nameInput.inputValue(), "Dina");
    assert.equal(await teamSelect.isChecked(), true);
    await pickTeam(second.page, "Nisa", "team-2");
    await guest.page.getByRole("button", { name: "Tim siap", exact: true }).click();
    await guest.page.getByRole("button", { name: "Tim di Ruang" }).click();
    const guestSheet = guest.page.getByRole("dialog", { name: "Tim di Ruang" });
    assert.equal(await guestSheet.getByText("Ganti kapten", { exact: true }).count(), 0);
    await guestSheet.getByRole("button", { name: "Lihat anggota Tim 2, tim kamu" }).press("Enter");
    await guest.page.getByRole("button", { name: "Batalkan kesiapan", exact: true }).waitFor();
    const destination = guestSheet.getByLabel("Pindah ke", { exact: true });
    await destination.selectOption("team-1");
    await guestSheet.getByRole("button", { name: "Pindahkan", exact: true }).click();
    await guestSheet.getByRole("alert").filter({ hasText: /kapten/i }).waitFor();
    assert.equal(await destination.inputValue(), "team-1");
    await guest.page.getByLabel("Kapten baru", { exact: true }).selectOption({ label: "Nisa" });
    await guest.page.getByRole("button", { name: "Alihkan kapten" }).click();
    await guestTeam.getByText("Kamu anggota", { exact: false }).waitFor();
    const newCaptain = second.page.getByRole("region", { name: "Tim kamu" });
    await newCaptain.getByText("Kamu kapten", { exact: false }).waitFor();
    assert.equal(await second.page.getByRole("button", { name: "Batalkan kesiapan" }).count(), 0);
    await second.page.getByRole("button", { name: "Tim siap", exact: true }).click();
    await host.page.getByLabel("Menu permainan").click();
    await host.page.getByRole("button", { name: "Panduan", exact: true }).click();
    await host.page.getByText(/lokasi masing-masing/).waitFor();
    await host.page.keyboard.press("Escape");
    await host.page.getByRole("button", { name: "Tim siap", exact: true }).click();
    await host.page.getByText("Semua tim siap.", { exact: true }).waitFor();
    await assertFits(host.page);
    await host.page.evaluate(() => window.scrollTo(0, 0));
    await host.page.screenshot({ path: join(results, "jakarta-invite-lobby-390.png"), animations: "disabled" });
    const start = host.page.getByRole("button", { name: "Mulai pertandingan" });
    const rejected = Promise.withResolvers();
    let attempts = 0;
    await host.page.route("**/api/rulebooks", async route => {
      if (route.request().method() === "POST" && route.request().postDataJSON().type === "start-claim-team-match") {
        attempts++;
        await rejected.promise;
        await route.fulfill({ status: 409, json: { ok: false, error: "teams-not-ready" } });
        return;
      }
      await route.continue();
    });
    try {
      await start.press("Enter");
      await host.page.getByText("Memulai pertandingan…").waitFor();
      assert.ok(await start.isDisabled());
      await host.page.keyboard.press("Enter");
    } finally {
      rejected.resolve();
    }
    await host.page.getByRole("region", { name: "Langkah berikutnya" }).getByRole("alert").waitFor();
    assert.equal(attempts, 1);
    await host.page.unroute("**/api/rulebooks");
    let starts = 0;
    await host.page.route("**/api/rulebooks", async route => {
      if (route.request().postDataJSON()?.type !== "start-claim-team-match") return route.continue();
      starts++;
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort("connectionreset");
    });
    await start.click();
    await host.page.locator(".room-recovery").getByRole("status").filter({ hasText: "Pertandingan sudah dimulai." }).waitFor();
    assert.equal(starts, 1);
    await host.page.unroute("**/api/rulebooks");
    await guest.page.getByRole("button", { name: "Skor", exact: true }).click();
    await guest.page.getByRole("table", { name: "Klasemen tim" }).getByText(jakartaTeam).waitFor();
    await assertFits(guest.page);
    await guest.page.goto(origin + "/catalog");
    const resume = guest.page.getByTestId("resume-room-banner");
    await resume.getByRole("button", { name: "Lanjutkan permainan" }).press("Enter");
    await guest.page.getByText("Anggota", { exact: true }).waitFor();
    await guest.page.goto(origin + "/catalog");
    await resume.getByRole("button", { name: /^Tutup sesi/ }).click();
    await guest.page.reload();
    await guest.page.locator(".arena-row").first().waitFor();
    assert.equal(await resume.count(), 0);
    await guest.page.goto(inviteUrl);
    await guest.page.getByText("Anggota", { exact: true }).waitFor();
    const late = await open(mobile);
    await late.page.goto(inviteUrl);
    await late.page.getByRole("alert").filter({ hasText: "Undangan sudah ditutup" }).waitFor();
    await verifyClaimPlayerMove(host, teammate, inviteUrl, "jakarta-edition", results);
    await verifyJakartaClaimEffects(host, guest, teammate, inviteUrl, results);

    const blokM = await open(mobile);
    await signInQaContext(blokM.context, origin, "blok-m-room-host@kelana.test", "Host Blok M");
    await blokM.page.goto(origin);
    await blokM.page.getByTestId("landing-play").click();
    await blokM.page.locator(".arena-detail[data-rush] .rush-title").waitFor();
    await blokM.page.getByText("16 landmark", { exact: true }).first().waitFor();
    await assertFits(blokM.page);
    await blokM.page.locator(".arena-detail-hero img").evaluate(img => img.decode());
    await blokM.page.evaluate(() => document.fonts.ready);
    await blokM.page.screenshot({ path: join(results, "rush-online-edition-390.png") });
    await blokM.page.getByRole("button", { name: "Buat ruang gratis", exact: true }).click();
    await blokM.page.getByRole("button", { name: "Tim di Ruang" }).waitFor();
    await verifyLobbyMenu(blokM.page);
    const blokMTeam = "Penjelajah Museum dan Ruang Baca";
    await blokM.page.getByRole("button", { name: "Tim di Ruang" }).click();
    await renameFromTeamRow(blokM.page, "Tim 1", blokMTeam);
    await blokM.page.getByLabel(`Kelola ${blokMTeam}`, { exact: true }).waitFor();
    await blokM.page.keyboard.press("Escape");
    assert.equal(await blokM.page.getByLabel(/ID akun/).count(), 0);
    const blokMLink = blokM.page.url();
    assert.equal(new URL(blokMLink).searchParams.get("invite"), "1");
    await assertFits(blokM.page);
    await blokM.page.screenshot({ path: join(results, "blok-m-invite-lobby-390.png"), animations: "disabled" });
    await blokM.page.getByRole("button", { name: "Undang" }).click();
    const blokMCode = (await blokM.page.getByTestId("lobby-room-code").innerText()).trim();
    await blokM.page.keyboard.press("Escape");
    const [rival, partner, rivalPartner, thirdMember, fourthMember] = await Promise.all(
      Array.from({ length: 5 }, () => open(small)),
    );
    await rival.page.goto(`${origin}/catalog`);
    await rival.page.getByRole("button", { name: "Gabung Ruang" }).click();
    await rival.page.getByRole("textbox", { name: "Kode Ruang" }).fill(blokMCode);
    await rival.page.getByRole("dialog").getByRole("button", { name: "Gabung Ruang", exact: true }).click();
    await pickTeam(rival.page, "Kapten Blok M", "team-2");
    await blokM.page.getByRole("button", { name: "Gabung Tim", exact: true }).click();
    await pickTeam(blokM.page, "Host Blok M", "team-1");
    for (const [player, name, team] of [[partner, "Nia", "team-1"], [rivalPartner, "Ari", "team-2"],
      [thirdMember, "Salma", "team-1"], [fourthMember, "Rafi", "team-1"]]) {
      await player.page.goto(blokMLink);
      await pickTeam(player.page, name, team);
    }
    await verifyCompactTeamSheet(blokM.page, blokMTeam, "blok-m", { full: true });
    await rival.page.reload();
    await rival.page.getByRole("region", { name: "Tim kamu" }).getByText("Kamu kapten").waitFor();
    await rival.page.getByRole("button", { name: "Tim di Ruang" }).press("Enter");
    const rivalSheet = rival.page.getByRole("dialog", { name: "Tim di Ruang" });
    assert.equal(await rivalSheet.getByRole("heading", { name: "Tim 2", exact: true }).count(), 0);
    await rivalSheet.getByLabel("Lihat anggota Tim 2, tim kamu", { exact: true }).press("Enter");
    await rivalSheet.getByText("Kapten Blok M · Kapten", { exact: true }).waitFor();
    assert.equal(await rivalSheet.getByText("Host Blok M · Kapten", { exact: true }).count(), 0);
    assert.ok(await rivalSheet.getByLabel("Pindah ke", { exact: true }).locator('option[value="team-1"]').isDisabled());
    assert.ok(await rivalSheet.getByRole("button", { name: "Pindahkan", exact: true }).isDisabled());
    await rival.page.keyboard.press("Escape");
    for (const captain of [blokM, rival]) await captain.page.getByRole("button", { name: "Tim siap", exact: true }).click();
    await blokM.page.getByText("Semua tim siap.", { exact: true }).waitFor();
    await blokM.page.getByRole("button", { name: "Tim di Ruang" }).click();
    await renameFromTeamRow(blokM.page, blokMTeam, "Penjelajah Ruang Baca");
    const renamedTeam = blokM.page.getByRole("button", { name: "Kelola Penjelajah Ruang Baca, tim kamu", exact: true });
    assert.match(await renamedTeam.locator("xpath=../..").locator(".claim-lobby-team-readiness").innerText(), /Siap/);
    await blokM.page.keyboard.press("Escape");
    await blokM.page.getByRole("button", { name: "Mulai pertandingan" }).click();
    await rival.page.getByRole("button", { name: "Peta", exact: true }).waitFor();

    await host.page.goto(origin + "/catalog");
    const hostResume = host.page.getByTestId("resume-room-banner");
    await hostResume.waitFor();
    await host.page.getByTestId("auth-chip-account").click();
    const refreshing = Promise.withResolvers();
    await host.page.route("**/api/rulebooks/catalog", async route => {
      await refreshing.promise;
      await route.continue();
    });
    try {
      await host.page.getByTestId("auth-logout").click();
      await hostResume.waitFor({ state: "hidden" });
    } finally {
      refreshing.resolve();
    }
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
}
