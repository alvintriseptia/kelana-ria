import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as api from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";
import { claimTeamDraft } from "./fixtures/claim-team-draft.mjs";

const apiRoot = fileURLToPath(new URL("..", import.meta.url));
const repoRoot = path.resolve(apiRoot, "../..");
const seedScript = path.join(apiRoot, "scripts/seed-official.mjs");

test("E15d toPublicClaimListing projects Blok M and synthetic Jakarta v2 metadata truthfully without zone/solo copy or answers", () => {
  const [blokM] = api.loadVersionedOfficialClaimBundles(undefined, { edition: "rediscover-blok-m", version: 1 });
  const blokMListing = api.toPublicClaimListing({
    packId: blokM.pack.meta.packId,
    version: blokM.pack.meta.version,
    format: "claim-the-city",
    isOfficial: true,
    status: "published",
    ownerHash: "official",
    pack: blokM.pack,
    snapshot: blokM.snapshot,
    updatedAt: 1_800_000_000_000,
    publishedAt: 1_800_000_000_000,
    reviewNote: null,
    pausedReason: null,
  });
  assert.equal(blokMListing.schemaVersion, "claim-city-rulebook-v2");
  assert.equal(blokMListing.zoneFree, true);
  assert.equal(blokMListing.teamMode, "teams");
  assert.equal(blokMListing.soloTargets, null);
  assert.deepEqual(blokMListing.zones, []);
  assert.equal(blokMListing.durationMinutes, 120);
  assert.equal(blokMListing.landmarkCount, 16);
  assert.equal(blokMListing.minTeams, 2);
  assert.equal(blokMListing.maxTeams, 6);
  assert.deepEqual(blokMListing.allowedTransitModes, ["walk"]);
  assert.equal(blokMListing.tacticalDeckSummary.totalCards, 60);
  assert.equal(blokMListing.tacticalDeckSummary.maxHandSize, 5);
  assert.doesNotMatch(JSON.stringify(blokMListing), /correctChoiceId|acceptedAnswers|numericRange|learningExplanation/);

  // Validated synthetic Jakarta-shape v2 metadata (transit-enabled, 180m) without introducing Jakarta engine logic.
  const jakartaSynth = claimTeamDraft("official-jakarta-synth-v2");
  jakartaSynth.pack.meta.isOfficial = true;
  jakartaSynth.pack.meta.title = "Jakarta Transit Edition (Synthetic Shape)";
  jakartaSynth.pack.meta.cityLabel = "DKI Jakarta";
  jakartaSynth.pack.session.durationMs = 180 * 60_000;
  jakartaSynth.pack.geography.allowedTransitModes = ["walk", "mrt", "transjakarta"];
  const jakartaListing = api.toPublicClaimListing({
    packId: jakartaSynth.pack.meta.packId,
    version: 1,
    format: "claim-the-city",
    isOfficial: true,
    status: "published",
    ownerHash: "official",
    pack: jakartaSynth.pack,
    snapshot: jakartaSynth.snapshot,
    updatedAt: 1_800_000_000_000,
    publishedAt: 1_800_000_000_000,
    reviewNote: null,
    pausedReason: null,
  });
  assert.equal(jakartaListing.schemaVersion, "claim-city-rulebook-v2");
  assert.equal(jakartaListing.zoneFree, true);
  assert.equal(jakartaListing.durationMinutes, 180);
  assert.deepEqual(jakartaListing.allowedTransitModes, ["walk", "mrt", "transjakarta"]);
  assert.deepEqual(jakartaListing.zones, []);
  assert.equal(jakartaListing.soloTargets, null);
});

test("E15d /catalog keeps Claim candidates private, enforces auth/ownership/no-store/prod-denial on previews, and preserves Hide & Seek", async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "kelana-catalog-preview-"));
  const dbPath = path.join(dir, "catalog-preview.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  let clock = Date.parse("2026-12-02T04:00:00Z");
  const server1 = api.createSoloServer({ databasePath: dbPath, allowSandboxAuthOtp: true, now: () => clock });
  await new Promise(resolve => server1.listen(0, "127.0.0.1", resolve));
  const origin1 = `http://127.0.0.1:${server1.address().port}`;
  const org1 = (await signInWithSandboxOtp(makeClient(origin1), "org-cat@kelana.test", "Panitia Katalog")).body.user;
  await signInWithSandboxOtp(makeClient(origin1), "outsider-cat@kelana.test", "Tamu Katalog");
  await new Promise(resolve => server1.close(resolve));

  // Seed Rediscover Blok M v1 private preview for organizer only (Jakarta candidate absent — must NOT fake a Jakarta card).
  const seeded = JSON.parse(execFileSync("node", [
    seedScript, "--mode", "preview", "--edition", "rediscover-blok-m", "--version", "1",
    "--organizer", org1.userId, "--db", dbPath,
  ], { cwd: repoRoot, encoding: "utf8" }));
  assert.equal(seeded.ok, true);

  clock += 120_000;
  const server = api.createSoloServer({ databasePath: dbPath, allowSandboxAuthOtp: true, now: () => clock });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const guest = makeClient(origin);
  const org = makeClient(origin);
  const outsider = makeClient(origin);
  await signInWithSandboxOtp(org, "org-cat@kelana.test", "Panitia Katalog");
  await signInWithSandboxOtp(outsider, "outsider-cat@kelana.test", "Tamu Katalog");

  // 1. Public /api/rulebooks/catalog NEVER lists private Claim candidates or obsolete dummy packs, and preserves Hide & Seek.
  const pubCat = await guest.get("/api/rulebooks/catalog");
  assert.equal(pubCat.status, 200);
  assert.equal(pubCat.body.editions.some(e => e.format === "claim-the-city"), false);
  assert.equal(pubCat.body.editions.some(e => e.packId.includes("blok-m")), false);
  assert.ok(pubCat.body.editions.some(e => e.packId === "official-jakarta-compact-seek"));
  assert.equal("previews" in pubCat.body, false);

  // 2. Unauthenticated preview endpoint is strictly denied (401 + private, no-store).
  const guestPreview = await guest.get("/api/rulebooks/catalog/previews");
  assert.equal(guestPreview.status, 401);
  assert.match(guestPreview.headers.get("cache-control") ?? "", /no-store/i);

  // 3. Authenticated outsider receives empty previews (zero leakage of organizer's candidate).
  const outPreview = await outsider.get("/api/rulebooks/catalog/previews");
  assert.equal(outPreview.status, 200);
  assert.match(outPreview.headers.get("cache-control") ?? "", /private.*no-store|no-store/i);
  assert.deepEqual(outPreview.body.previews, []);

  // 4. Authorized organizer receives ONLY registered seeded Blok M candidate with truthful metadata and zero answers.
  const orgPreview = await org.get("/api/rulebooks/catalog/previews");
  assert.equal(orgPreview.status, 200);
  assert.match(orgPreview.headers.get("cache-control") ?? "", /private.*no-store|no-store/i);
  assert.equal(orgPreview.body.previews.length, 1);
  const [blokM] = orgPreview.body.previews;
  assert.equal(blokM.packId, "official-rediscover-blok-m");
  assert.equal(blokM.version, 1);
  assert.equal(blokM.stage, "private-candidate");
  assert.equal(blokM.zoneFree, true);
  assert.equal(blokM.durationMinutes, 120);
  assert.equal(blokM.landmarkCount, 16);
  assert.deepEqual(blokM.allowedTransitModes, ["walk"]);
  assert.equal(blokM.hasTabletopPreset, true);
  assert.equal(blokM.tabletopHref, "/?play=claim-tabletop&pack=official-rediscover-blok-m&version=1");
  assert.doesNotMatch(JSON.stringify(blokM), /correctChoiceId|acceptedAnswers|numericRange|learningExplanation/);

  // 5. Public Claim catalog launch/checkout remains strictly denied (#278).
  const blockedPlay = await org.post("/api/rulebooks/catalog", {
    type: "play", edition: "official-rediscover-blok-m", version: 1, mode: "group", requestId: "req-blocked-blokm",
  });
  assert.ok(blockedPlay.status >= 400 && blockedPlay.status < 500, `Expected 4xx, got ${blockedPlay.status}`);

  // 6. Production / public runtime profiles strictly disable authorized catalog previews (fail-closed).
  const store = api.rulebookStore(dbPath);
  t.after(() => store.close());
  assert.deepEqual(store.listAuthorizedClaimPreviews(`user:${org1.userId}`, { NODE_ENV: "production" }), []);
  assert.deepEqual(store.listAuthorizedClaimPreviews(`user:${org1.userId}`, { KELANA_ENV: "production" }), []);
  assert.deepEqual(store.listAuthorizedClaimPreviews(`user:${org1.userId}`, { KELANA_ENV: "public" }), []);
});
