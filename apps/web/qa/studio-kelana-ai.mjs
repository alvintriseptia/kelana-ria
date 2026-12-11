import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createSoloServer } from "../../api/dist/index.js";
import { assertCleanUiCopy } from "./copy-guard.mjs";
import { signInQaContext } from "./studio-navigation.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const resultsDir = path.join(root, "qa-results", "kelana-ai");
await mkdir(resultsDir, { recursive: true });

let serverNow = Date.UTC(2026, 11, 7, 2, 0, 0);
const server = createSoloServer({
  databasePath: ":memory:",
  now: () => serverNow,
  staticDir: path.join(root, "dist"),
  allowSandboxAuthOtp: true,
  osmPoi: {
    mode: "fixture",
    recordedResults: {
      "Taman Literasi Blok M": [
        {
          osm_type: "node",
          osm_id: 91201,
          lat: "-6.2440",
          lon: "106.7985",
          display_name: "Taman Literasi Blok M, Jakarta",
          name: "Taman Literasi Blok M",
          class: "leisure",
          type: "park",
        },
      ],
      "M Bloc Space": [
        {
          osm_type: "way",
          osm_id: 91202,
          lat: "-6.2412",
          lon: "106.7989",
          display_name: "M Bloc Space, Jakarta",
          name: "M Bloc Space",
          class: "amenity",
          type: "community_centre",
        },
      ],
      "Tempat Fiktif Rahasia": [],
    },
  },
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  channel: "chromium",
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});

const viewports = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 320, height: 640 },
];

async function checkNoHorizontalOverflow(page, label) {
  await assertCleanUiCopy(page, label);
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth,
    `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  );
}

const startedMs = performance.now();
const evidence = {
  kind: "synthetic-fixture-browser-qa",
  liveInference: false,
  browser: browser.version(),
  viewportsChecked: viewports.map((v) => `${v.width}x${v.height}`),
  timingsMs: {},
};

try {
  // 0) Verify /catalog cold-load isolation (no Studio / MapLibre / Kelana AI chunks)
  const coldCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const coldPage = await coldCtx.newPage();
  const coldUrls = [];
  coldPage.on("response", (res) => coldUrls.push(res.url()));
  await coldPage.goto(`${origin}/catalog`, { waitUntil: "networkidle" });
  const leaked = coldUrls.filter((u) => /rulebook-studio|studio-map-editor|studio-kelana|maplibre-gl/i.test(u));
  assert.deepEqual(leaked, [], `Studio/Kelana chunks leaked into /catalog: ${leaked.join(", ")}`);
  await coldCtx.close();

  // 1) Main end-to-end journey (Flows 01 -> 02 -> 03 -> 04 -> 05 -> 06 -> field verify -> eligible private playtest)
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await signInQaContext(context, origin, "kelana-e2e@kelana.test", "Kreator Kelana");

  // Flow 01 — Entry on blank Studio Home
  await page.goto(`${origin}/?play=rulebook-studio`, { waitUntil: "networkidle" });
  const hero = page.getByTestId("kelana-ai-entry-hero");
  await hero.waitFor();
  assert.equal(await hero.getAttribute("data-compact"), "false", "New creator should see full editorial hero");
  await checkNoHorizontalOverflow(page, "home-empty-1280");
  await page.screenshot({ path: path.join(resultsDir, "01-home-desktop.png"), animations: "disabled" });

  // Open Kelana AI creation workspace via keyboard Enter
  const startBtn = page.getByTestId("kelana-ai-start-btn");
  await startBtn.focus();
  await startBtn.press("Enter");
  const chooser = page.getByRole("region", { name: "Pilih komunitas" });
  await chooser.getByRole("button", { name: "Buat Komunitas", exact: true }).click();
  await page.getByLabel("Nama komunitas", { exact: true }).fill("Jelajah AI");
  await page.locator('form[data-community-form="create"] button[type="submit"]').click();
  await page.getByTestId("kelana-imagine-composer").waitFor();
  await page.getByText("Pemilik draf · Jelajah AI", { exact: true }).waitFor();
  const community = await context.request.get(`${origin}/api/rulebooks?role=writer`).then(response => response.json());
  assert.equal(community.communities[0].isPublic, false);

  // Draft recovery in sessionStorage before submitting
  await page.fill("#kai-prompt-input", "Aku mau bikin game eksplorasi Blok M buat mahasiswa");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("kelana-imagine-composer").waitFor();
  assert.equal(
    await page.locator("#kai-prompt-input").inputValue(),
    "Aku mau bikin game eksplorasi Blok M buat mahasiswa",
    "Composer text should recover after reload",
  );

  // Paste private local guide including one unresolved place name (zero fabricated coords!)
  await page.getByRole("button", { name: "Tempel teks panduan" }).click();
  await page.fill("#kai-guide-title", "Catatan Blok M Privat");
  await page.fill("#kai-guide-text", "- Taman Literasi Blok M\n- M Bloc Space\n- Tempat Fiktif Rahasia");
  await checkNoHorizontalOverflow(page, "imagine-1280");
  await page.screenshot({ path: path.join(resultsDir, "01-imagine-desktop.png"), animations: "disabled" });

  // Flow 02 — Creative Brief (short prompt -> adaptive open decisions + Living Brief)
  await page.getByTestId("kelana-start-brief-btn").click();
  await page.getByTestId("kelana-brief-stage").waitFor();
  assert.match(await page.getByTestId("kelana-living-brief").innerText(), /Dari kreator/);
  assert.match(await page.getByTestId("kelana-living-brief").innerText(), /Usulan AI/);

  // Reload recovers server-persisted pre-draft session; no rulebook draft mutated yet
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("kelana-brief-stage").waitFor();
  const writerBefore = await context.request.get(`${origin}/api/rulebooks?role=writer`).then((r) => r.json());
  assert.equal(writerBefore.versions.length, 0, "No draft should be created during pre-draft briefing");

  // Pick creative direction 'Lintas Masa' & edit Living Brief directly
  await page.locator('[data-decision-option="pick-theme:lintas-masa"]').click();
  await page.getByTestId("kelana-brief-ready-banner").waitFor();
  await page.screenshot({ path: path.join(resultsDir, "02-brief-desktop.png"), animations: "disabled" });
  evidence.timingsMs.briefReady = Math.round(performance.now() - startedMs);

  // Flow 03 — Versioned Game Design Plan (6 sections, revise to v2, diff, approve)
  await page.getByTestId("kelana-to-plan-btn").click();
  await page.getByTestId("kelana-plan-stage").waitFor();
  const planText = await page.getByTestId("kelana-plan-stage").innerText();
  assert.match(planText, /tanpa zona/i);
  assert.match(planText, /Belum terverifikasi lapangan/i);

  // Revise plan directly -> creates v2 with explicit diff
  await page.locator("details summary", { hasText: "Sunting rencana langsung" }).click();
  await page.fill("#kai-plan-title-input", "Lintas Masa: Blok M Uji");
  await page.getByTestId("kelana-save-plan-revision-btn").click();
  await page.getByTestId("kelana-plan-diff").waitFor();
  await page.screenshot({ path: path.join(resultsDir, "03-plan-desktop.png"), animations: "disabled" });

  // Flow 04 — Approve plan & progressive generation on persistent MapLibre canvas
  await page.getByTestId("kelana-approve-plan-btn").click();
  await page.getByTestId("kelana-build-stage").waitFor();
  await page.locator('[data-testid="kelana-job-status"][data-status="completed"]').waitFor({ timeout: 10_000 });

  const buildCanvas = await page.locator('[data-testid="kelana-build-map"] .maplibregl-canvas').elementHandle({ timeout: 10_000 });
  assert.ok(buildCanvas, "Expected MapLibre canvas inside Flow 04 Build stage");
  await page.waitForFunction(() => {
    const canvas = document.querySelector('[data-testid="kelana-build-map"] canvas');
    return canvas instanceof HTMLCanvasElement && canvas.clientWidth > 0 && canvas.clientHeight > 200;
  });
  assert.match(await page.getByTestId("kelana-build-stage").innerText(), /Tempat Fiktif Rahasia/);

  // Clicking candidate filters keeps the exact same MapLibre canvas mounted!
  await page.getByRole("button", { name: /^Belum terpetakan/ }).click();
  await page.getByRole("button", { name: /^Semua/ }).click();
  assert.ok(
    await buildCanvas.evaluate((el) => el === document.querySelector('[data-testid="kelana-build-map"] .maplibregl-canvas')),
    "Flow 04 MapLibre canvas must stay mounted without teardown",
  );
  await page.screenshot({ path: path.join(resultsDir, "04-build-desktop.png"), animations: "disabled" });

  await page.locator('[data-kai-stage="plan"]').click();
  await page.locator('[data-kai-stage="build"]').click();
  await page.waitForFunction(previous => {
    const canvas = document.querySelector('[data-testid="kelana-build-map"] canvas');
    return canvas instanceof HTMLCanvasElement && canvas !== previous && canvas.clientHeight > 200;
  }, buildCanvas);

  // Dependency coupling: uncheck first landmark -> dependent challenge automatically unchecks & disables
  const firstLmBox = page.locator('input[data-job-op^="op-lm-"]').first();
  const firstChBox = page.locator('input[data-job-op^="op-ch-"]').first();
  assert.equal(await firstLmBox.isChecked(), true);
  assert.equal(await firstChBox.isChecked(), true);
  await firstLmBox.uncheck();
  assert.equal(await firstChBox.isChecked(), false, "Dependent challenge must auto-uncheck");
  assert.equal(await firstChBox.isDisabled(), true, "Dependent challenge must disable when landmark unchecked");
  evidence.timingsMs.buildReviewed = Math.round(performance.now() - startedMs);

  // Mobile phone check (390x844 & 320x640) on Build stage before applying
  for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(vp);
    await checkNoHorizontalOverflow(page, `build-${vp.width}x${vp.height}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(resultsDir, "04-build-mobile-390.png"), animations: "disabled" });
  await page.setViewportSize({ width: 1280, height: 800 });

  // Apply selected candidates -> opens real private Claim v2 draft on Step 3 (Tantangan sub-tab, without post-apply Kelana AI banner)
  await page.getByTestId("kelana-apply-job-btn").click();
  await page.getByTestId("studio-claim-team-draft").waitFor({ timeout: 10_000 });
  await page.getByTestId("kelana-team-inline-ai").waitFor({ timeout: 10_000 });
  assert.equal(await page.getByTestId("kelana-applied-banner").count(), 0, "Editor post-apply Kelana AI banner should be removed");

  // Verify zero horizontal overflow on newly created draft + returning Home hero is compact
  const urlAfterApply = new URL(page.url());
  const packId = urlAfterApply.searchParams.get("draft");
  assert.ok(packId, "Expected real private packId in URL after apply");

  // Flow 05 — Contextual single edit (pre-filled scoped thread) + SSE step-by-step diff + apply + surgical undo
  const sidebar = page.getByTestId("kelana-ai-sidebar");
  await sidebar.waitFor({ state: "visible" });
  await page.getByTestId("kelana-refine-selected-btn").click();
  await page.waitForFunction(() => (document.querySelector("#st-ai-composer")?.value?.length ?? 0) > 10);
  await sidebar.getByTestId("kelana-send-btn").click();
  await sidebar.getByTestId("kelana-stage-summary").waitFor({ timeout: 10_000 });
  await sidebar.getByTestId("kelana-edit-diff-list").waitFor({ timeout: 10_000 });
  await page.screenshot({ path: path.join(resultsDir, "05-cocreate-diff-desktop.png"), animations: "disabled" });
  await sidebar.locator("[data-apply-op]").first().click();
  await page.locator('[data-testid="kelana-draft-revision"]', { hasText: "r2" }).waitFor({ timeout: 10_000 });

  // Batch edit across multiple landmarks (separate context thread)
  await page.getByTestId("kelana-batch-edit-btn").click();
  await sidebar.getByTestId("kelana-quick-actions-btn").click();
  await sidebar.locator('[data-edit-action="simplify"]').click();
  await sidebar.getByTestId("kelana-send-btn").click();
  await sidebar.getByTestId("kelana-edit-diff-list").waitFor({ timeout: 10_000 });
  await sidebar.getByTestId("kelana-apply-edit-btn").click();
  await page.locator('[data-testid="kelana-draft-revision"]', { hasText: "r3" }).waitFor({ timeout: 10_000 });

  // Undo latest AI batch via Riwayat popover inside sidebar
  await sidebar.getByTestId("kelana-history-btn").click();
  await sidebar.getByTestId("kelana-undo-history").waitFor();
  await sidebar.locator("[data-undo-apply]").first().click();
  await page.locator('[data-testid="kelana-draft-revision"]', { hasText: "r4" }).waitFor({ timeout: 10_000 });
  await sidebar.getByTestId("kelana-history-btn").click();

  // Hide docked rail via Escape, then reopen via Step 4 shortcut into Tinjau mode
  await page.locator("#st-ai-heading").focus();
  await page.keyboard.press("Escape");
  await sidebar.waitFor({ state: "hidden" });

  // Flow 06 — On-demand Experience Review inside Kelana AI sidebar (Tinjau tab; hard gates stay in Step 4)
  await page.locator('#st-stepper-slot [data-step="4"]').click();
  await page.getByTestId("kelana-open-review-btn").click();
  await sidebar.getByTestId("kelana-experience-review").waitFor();
  await sidebar.getByTestId("kelana-run-review-btn").click();
  await sidebar.getByTestId("kelana-readiness-separation").waitFor({ timeout: 10_000 });
  const readinessText = await sidebar.getByTestId("kelana-readiness-separation").innerText();
  assert.match(readinessText, /Valid/);
  assert.match(readinessText, /Siap/, "Private playtest is directly eligible without manual fieldVerified checkbox");
  await page.screenshot({ path: path.join(resultsDir, "06-review-desktop.png"), animations: "disabled" });

  // Survey plan toggle keeps fieldVerified false
  await sidebar.getByTestId("kelana-survey-tab").click();
  await sidebar.getByTestId("kelana-survey-plan").waitFor();
  const firstSurveyCheck = sidebar.locator("input[data-survey-check]").first();
  await firstSurveyCheck.check();
  assert.match(await sidebar.getByTestId("kelana-survey-plan").innerText(), /Belum terverifikasi lapangan/);

  // Private Sandbox playtest is immediately eligible without manual field verification checkmarks
  const playtestRes = await context.request.post(`${origin}/api/rulebooks`, {
    data: { type: "start-claim-playtest", packId, version: 1, roomMode: "sandbox" },
  });
  const playtestJson = await playtestRes.json();
  assert.equal(playtestJson.ok, true, `Expected eligible private sandbox playtest directly: ${JSON.stringify(playtestJson)}`);
  evidence.timingsMs.eligiblePrivatePlaytest = Math.round(performance.now() - startedMs);

  // Edit draft to advance revision so Tinjau marks the previous review stale
  const libAfter = await context.request.get(`${origin}/api/rulebooks?role=writer`).then((r) => r.json());
  const draftRec = libAfter.versions.find((v) => v.packId === packId && v.version === 1);
  assert.ok(draftRec);
  draftRec.pack.geography.landmarks[0].accessNotes = `${draftRec.pack.geography.landmarks[0].accessNotes} (diperbarui)`.trim();
  const editSave = await context.request.post(`${origin}/api/rulebooks`, {
    data: {
      type: "save-draft",
      pack: draftRec.pack,
      snapshot: draftRec.snapshot,
      intent: "studio-edit",
      rehashSnapshot: true,
      expectedRevision: draftRec.revision,
    },
  });
  assert.equal(editSave.status(), 200, await editSave.text());

  // Verify Tinjau stale badge after reload + mobile 390x844 & all 6 viewports zero overflow
  await page.reload({ waitUntil: "networkidle" });
  await page.locator('#st-stepper-slot [data-step="4"]').click();
  await page.getByTestId("kelana-open-review-btn").click();
  await sidebar.getByTestId("kelana-experience-review").waitFor();
  await sidebar.getByTestId("kelana-review-stale").waitFor();
  for (const vp of viewports) {
    await page.setViewportSize(vp);
    await checkNoHorizontalOverflow(page, `review-${vp.width}x${vp.height}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("kelana-open-review-btn").click();
  await sidebar.getByTestId("kelana-experience-review").waitFor();
  await page.screenshot({ path: path.join(resultsDir, "06-review-mobile-390.png"), animations: "disabled" });

  // Returning user Home shows compact hero & existing draft
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${origin}/?play=rulebook-studio`, { waitUntil: "networkidle" });
  const compactHero = page.getByTestId("kelana-ai-entry-hero");
  await compactHero.waitFor();
  assert.equal(await compactHero.getAttribute("data-compact"), "true", "Returning creator should see compact hero");
  await checkNoHorizontalOverflow(page, "home-returning-1280");
  await page.setViewportSize({ width: 390, height: 844 });
  await checkNoHorizontalOverflow(page, "home-returning-390");
  await page.screenshot({ path: path.join(resultsDir, "01-home-mobile-390.png"), animations: "disabled" });

  await writeFile(path.join(resultsDir, "evidence.json"), JSON.stringify(evidence, null, 2));
  console.log("PASS studio-kelana-ai.mjs", JSON.stringify(evidence));
  await context.close();
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
