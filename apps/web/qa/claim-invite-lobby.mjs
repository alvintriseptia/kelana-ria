import assert from "node:assert/strict";
import { join } from "node:path";
import { verifyClaimPlayerMove } from "./claim-player-board.mjs";
import { contrastRatio } from "./contrast.mjs";
import { signInQaContext } from "./studio-navigation.mjs";

export async function verifyClaimInviteLobby(browser, origin, results) {
  const mobile = { width: 390, height: 844 };
  const small = { width: 320, height: 640 };
  const contexts = [];
  async function open(viewport) {
    const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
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
    await host.page.getByRole("heading", { name: "Tim di Ruang" }).waitFor();
    const inviteUrl = host.page.url();
    assert.ok(await contrastRatio(host.page.locator(".player-lobby-name")) >= 4.5);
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
      await form.locator(`input[value="${team}"]`).press("Space");
      await form.getByRole("button", { name: "Gabung Tim" }).press("Enter");
      const confirmation = page.getByRole("region", { name: "Tim kamu" });
      await confirmation.getByRole("heading").waitFor();
      await page.waitForFunction(() => document.activeElement?.matches('[aria-label="Tim kamu"] h2'));
      await assertFits(page);
    }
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
    assert.equal(await guestTeam.getByRole("button", { name: "Tim siap" }).isDisabled(), true);

    const teammate = await open({ width: 1140, height: 850 });
    await teammate.page.goto(origin + route);
    await teammate.page.getByRole("button", { name: "Gabung Ruang" }).click();
    const dialog = teammate.page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Kode Ruang" }).fill(code.toLowerCase());
    assert.equal(await dialog.getByRole("textbox", { name: "Nama Pemain" }).count(), 0);
    await dialog.getByRole("button", { name: "Gabung Ruang", exact: true }).click();
    await pickTeam(teammate.page, "Rafiqul Adyatama Kurnia Wijaya", "team-1");
    assert.equal(await teammate.page.getByRole("button", { name: "Tim siap" }).count(), 0);
    assert.equal(await teammate.page.getByRole("button", { name: "Mulai pertandingan" }).count(), 0);
    await teammate.page.getByText("Lihat anggota", { exact: true }).click();
    await teammate.page.getByText("Host Jakarta · Kapten", { exact: true }).waitFor();
    assert.equal(await teammate.page.getByText("Dina · Kapten", { exact: true }).count(), 0);
    await teammate.page.getByRole("button", { name: "Keluar", exact: true }).click();
    await teammate.page.getByRole("dialog", { name: "Keluar dari ruang?" }).getByTestId("confirm-dialog-submit").click();
    await teammate.page.getByRole("heading", { name: "Arena", level: 1 }).waitFor();
    await teammate.page.goto(inviteUrl);
    await pickTeam(teammate.page, "Rafiqul Adyatama Kurnia Wijaya", "team-1");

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
    await guestTeam.getByRole("button", { name: "Tim siap", exact: true }).click();
    await guestTeam.getByRole("button", { name: "Batalkan kesiapan", exact: true }).waitFor();
    await guest.page.getByText("Ganti kapten", { exact: true }).click();
    await guest.page.getByLabel("Kapten baru · Tim 2").selectOption({ label: "Nisa" });
    await guest.page.getByRole("button", { name: "Alihkan kapten" }).click();
    await guestTeam.getByText("Kamu anggota", { exact: false }).waitFor();
    const newCaptain = second.page.getByRole("region", { name: "Tim kamu" });
    await newCaptain.getByText("Kamu kapten", { exact: false }).waitFor();
    assert.equal(await newCaptain.getByRole("button", { name: "Batalkan kesiapan" }).count(), 0);
    await newCaptain.getByRole("button", { name: "Tim siap", exact: true }).click();
    await host.page.getByText("Aturan dan panduan keberangkatan", { exact: true }).click();
    await host.page.getByText(/lokasi masing-masing/).waitFor();
    await host.page.getByRole("region", { name: "Tim kamu" }).getByRole("button", { name: "Tim siap", exact: true }).click();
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
    await guest.page.getByRole("table", { name: "Klasemen tim" }).getByText("Jelajah Kota").waitFor();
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
