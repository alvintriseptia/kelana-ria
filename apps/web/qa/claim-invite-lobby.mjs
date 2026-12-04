import assert from "node:assert/strict";
import { join } from "node:path";
import { signInQaContext } from "./studio-navigation.mjs";

export async function verifyClaimInviteLobby(browser, origin, results) {
  const mobile = { width: 390, height: 844 };
  const small = { width: 320, height: 640 };
  const contexts = [];
  async function open(viewport) {
    const context = await browser.newContext({ viewport, serviceWorkers: "block" });
    contexts.push(context);
    return { context, page: await context.newPage() };
  }
  const assertFits = async page => assert.ok(await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth), `Horizontal overflow at ${page.url()}`);
  const route = "/catalog?edition=official-jakarta-edition";
  const title = "Jakarta Edition";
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
    await host.page.getByRole("button", { name: "Buat Ruang Gratis" }).click();
    await host.page.getByRole("heading", { name: "Tim di Ruang" }).waitFor();
    const inviteUrl = host.page.url();
    const code = (await host.page.getByTestId("lobby-room-code").textContent()).trim();
    assert.match(code, /^C-[A-Z0-9]{10}$/);
    assert.equal(await host.page.getByRole("button", { name: "Mulai pertandingan" }).isDisabled(), true);
    await host.page.getByRole("button", { name: /QR/ }).click();
    await host.page.getByRole("dialog").waitFor();
    await host.page.keyboard.press("Escape");

    await host.page.getByText("Kelola Tim 1", { exact: true }).click();
    await host.page.getByRole("textbox", { name: "Nama tim", exact: true }).fill("Jelajah Kota");
    await host.page.getByRole("button", { name: "Simpan nama" }).click();
    await host.page.getByText("Kelola Jelajah Kota", { exact: true }).waitFor();
    await host.page.getByRole("button", { name: "Tambah Tim" }).click();
    await host.page.getByRole("textbox", { name: "Nama tim baru" }).fill("Pelacak Tambahan");
    await host.page.getByRole("button", { name: "Simpan tim", exact: true }).click();
    const added = host.page.locator(".claim-lobby-team-list > li").filter({ hasText: "Kelola Pelacak Tambahan" });
    await added.getByText("Kelola Pelacak Tambahan", { exact: true }).click();
    await added.getByRole("button", { name: "Hapus tim kosong" }).click();
    await host.page.getByText("Kelola Pelacak Tambahan", { exact: true }).waitFor({ state: "detached" });
    await assertFits(host.page);

    async function pickTeam(page, name, team) {
      const form = page.getByRole("region", { name: "Gabung Tim" });
      await form.getByRole("textbox", { name: "Nama Pemain" }).fill(name);
      await form.getByRole("combobox", { name: "Tim" }).selectOption(team);
      await form.getByRole("button", { name: "Gabung Tim" }).click();
      await page.getByRole("region", { name: "Tim kamu" }).waitFor();
      await assertFits(page);
    }
    await pickTeam(host.page, "Host Jakarta", "team-1");

    const guest = await open(small);
    await guest.page.goto(inviteUrl);
    await guest.page.getByRole("heading", { name: "Gabung Tim" }).waitFor();
    await assertFits(guest.page);
    await guest.page.screenshot({ path: join(results, "jakarta-invite-guest-320.png"), animations: "disabled" });
    await pickTeam(guest.page, "Dina", "team-2");
    await guest.page.reload();
    const guestTeam = guest.page.getByRole("region", { name: "Tim kamu" });
    await guestTeam.getByText("Kamu kapten", { exact: false }).waitFor();
    assert.equal(await guestTeam.getByRole("button", { name: "Tim siap" }).isDisabled(), true);

    const teammate = await open(mobile);
    await teammate.page.goto(origin + route);
    await teammate.page.getByRole("button", { name: "Gabung Ruang" }).click();
    const dialog = teammate.page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Kode Ruang" }).fill(code.toLowerCase());
    assert.equal(await dialog.getByRole("textbox", { name: "Nama Pemain" }).count(), 0);
    await dialog.getByRole("button", { name: "Gabung Ruang", exact: true }).click();
    await pickTeam(teammate.page, "Rafi", "team-1");

    const second = await open(small);
    await second.page.goto(inviteUrl);
    const joinForm = second.page.getByRole("region", { name: "Gabung Tim" });
    const nameInput = joinForm.getByRole("textbox", { name: "Nama Pemain" });
    const teamSelect = joinForm.getByRole("combobox", { name: "Tim" });
    await nameInput.fill("Dina");
    await teamSelect.selectOption("team-2");
    await joinForm.getByRole("button", { name: "Gabung Tim" }).click();
    await second.page.getByRole("alert").filter({ hasText: "Nama ini sudah dipakai" }).waitFor();
    assert.equal(await nameInput.inputValue(), "Dina");
    assert.equal(await teamSelect.inputValue(), "team-2");
    await pickTeam(second.page, "Nisa", "team-2");
    await guestTeam.getByRole("button", { name: "Tim siap", exact: true }).click();
    await host.page.getByRole("region", { name: "Tim kamu" }).getByRole("button", { name: "Tim siap", exact: true }).click();
    await host.page.getByText("Semua tim siap.", { exact: true }).waitFor();
    await assertFits(host.page);
    await host.page.evaluate(() => window.scrollTo(0, 0));
    await host.page.screenshot({ path: join(results, "jakarta-invite-lobby-390.png"), animations: "disabled" });
    await host.page.getByRole("button", { name: "Mulai pertandingan" }).click();
    await guest.page.getByRole("button", { name: "Skor", exact: true }).click();
    await guest.page.getByRole("list", { name: "Klasemen tim" }).getByText("Jelajah Kota").waitFor();
    await assertFits(guest.page);
    const late = await open(mobile);
    await late.page.goto(inviteUrl);
    await late.page.getByRole("alert").filter({ hasText: "Undangan sudah ditutup" }).waitFor();
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
}
