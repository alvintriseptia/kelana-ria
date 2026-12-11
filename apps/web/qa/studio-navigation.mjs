export async function signInQaContext(context, baseUrl, email, displayName = "Pemain QA") {
  const req = await context.request.post(`${baseUrl}/api/auth/request-otp`, {
    data: { email },
  });
  if (req.status() !== 200) {
    throw new Error(`request-otp failed (${req.status()}): ${await req.text()}`);
  }
  const { challengeId, sandboxCode } = await req.json();
  const ver = await context.request.post(`${baseUrl}/api/auth/verify-otp`, {
    data: { challengeId, code: sandboxCode, displayName },
  });
  if (ver.status() !== 200) {
    throw new Error(`verify-otp failed (${ver.status()}): ${await ver.text()}`);
  }
  return ver.json();
}

export async function startDraft(page, format) {
  await page.getByRole("button", { name: "Buat Game", exact: true }).click();
  await page.locator(`button[data-format="${format}"]`).click();
}

async function goToStudioHome(page) {
  const backToStudio = page.locator('#st-header-slot button[data-studio-view="home"]');
  if (await backToStudio.isVisible()) await backToStudio.click();
}

export async function openDraft(page, packId, version = 1) {
  await goToStudioHome(page);
  await page.locator(`button[data-draft="${packId}@${version}"]`).click();
  await page.locator("#ed-meta-title").waitFor();
}

export async function openAdminPanel(page) {
  await goToStudioHome(page);
  await page.getByRole("button", { name: /^Panel Admin/ }).click();
  await page.getByRole("heading", { name: "Panel Admin", exact: true }).waitFor();
  await page.locator('button[data-admin-status="submitted"]').waitFor();
}

export function adminPack(page, packId, version = 1) {
  return page.locator(`article[data-admin-pack="${packId}"][data-version="${version}"]`);
}

export async function openAdminAction(page, trigger) {
  await trigger.click();
  const dialog = page.locator("dialog[data-admin-dialog][open]");
  await dialog.waitFor();
  return dialog;
}

export async function moderateAdminPack(page, packId, action, note) {
  const trigger = adminPack(page, packId).getByRole("button", { name: action, exact: true });
  const dialog = await openAdminAction(page, trigger);
  if (note) await dialog.getByRole("textbox").fill(note);
  await dialog.getByRole("button", { name: action, exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
}

export async function buyPublishedDraft(page, packId, version = 1) {
  await page.locator(`.arena-row[data-pack-id="${packId}"][data-version="${version}"]`).click();
  await page.getByRole("button", { name: "Beli paket · Uji pembayaran" }).click();
  await page.getByRole("button", { name: "Simulasikan pembayaran berhasil" }).click();
}

export async function addQaZoneVertex(page, latitude, longitude) {
  const vertex = page.locator("[data-zone-vertex]");
  if (await vertex.count()) await vertex.selectOption("");
  await page.fill("#ed-zone-vertex-lat", String(latitude));
  await page.fill("#ed-zone-vertex-lng", String(longitude));
  await page.locator('[data-zone-edit="coordinates"]').press("Enter");
}

export async function placeQaLandmarkInZone(page, zoneId) {
  async function save(selector) {
    const [response] = await Promise.all([
      page.waitForResponse(item => item.url().endsWith("/api/rulebooks") && item.request().method() === "POST" &&
        item.request().postDataJSON().type === "save-draft"),
      page.locator(selector).click(),
    ]);
    if (!response.ok()) throw new Error(`Could not save QA zone fixture: ${await response.text()}`);
    await page.getByTestId("studio-save-status").filter({ hasNotText: "Menyimpan…" }).waitFor();
  }

  const center = { latitude: -6.255, longitude: 106.822 };
  const coords = page.getByTestId("step2-inspector").getByTestId("coord-advanced");
  if (await coords.getAttribute("open") === null) await coords.locator("summary").click();
  await page.fill("#ed-lm-lat", String(center.latitude));
  await page.fill("#ed-lm-lng", String(center.longitude));
  await save('[data-map-action="apply-selected"]');
  await page.locator('[data-map-tab="secondary"]').click();
  await page.locator(`[data-select-kind="zone"][data-select-id="${zoneId}"]`).click();
  await page.locator('[data-zone-edit="begin"]').click();
  for (const [lat, lng] of [
    [-6.257, 106.82], [-6.257, 106.824], [-6.253, 106.824], [-6.253, 106.82],
  ]) await addQaZoneVertex(page, lat, lng);
  await save('[data-zone-edit="finish"]');
  await page.locator('[data-zone-edit="begin"]').waitFor();
  await page.locator('[data-map-tab="primary"]').click();
}

export async function createQaCommunity(context, origin, slug = "studio-qa") {
  const response = await context.request.post(`${origin}/api/rulebooks/communities`, {
    data: { type: "create", slug, name: "Komunitas Studio QA", isPublic: false },
  });
  if (!response.ok()) throw new Error(`Could not create QA community: ${await response.text()}`);
  return slug;
}
