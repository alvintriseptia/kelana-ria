import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

const communities = "/api/rulebooks/communities";
const payouts = "/api/rulebooks/payouts";
const rulebooks = "/api/rulebooks";
const adminEmail = "community-admin@kelana.test";
const officialEmail = "community-official@kelana.test";

async function communityServer(t) {
  let now = Date.UTC(2026, 10, 29);
  const server = createSoloServer({
    databasePath: ":memory:",
    adminEmails: [adminEmail],
    officialEditionEmail: officialEmail,
    allowSandboxAuthOtp: true,
    allowRulebookSandboxCheckout: true,
    now: () => now,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const client = () => makeClient(baseUrl);
  async function getRaw(account, path, extraHeaders = {}) {
    const cookie = [...account.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(`${baseUrl}${path}`, {
      headers: { ...(cookie ? { cookie } : {}), ...extraHeaders },
    });
    return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
  }
  async function signIn(email, name) {
    now += 16 * 60_000;
    const account = client();
    const { body } = await signInWithSandboxOtp(account, email, name);
    return { ...account, user: body.user };
  }
  return { client, getRaw, signIn, advance: milliseconds => { now += milliseconds; } };
}

const profile = {
  slug: "jelajah-kota", name: "Jelajah Kota", description: "Jalan kaki bersama.",
  website: "https://example.com", instagram: "https://www.instagram.com/jelajahkota/",
  logoUrl: "https://example.com/logo.webp", bannerUrl: "https://example.com/banner.webp", isPublic: false,
};

test("community membership is account-scoped and invitations are single-use, revocable and expiring", async t => {
  const { client, signIn, advance } = await communityServer(t);
  const guest = client();
  const [owner, editor, outsider] = await Promise.all([
    signIn("community-owner@kelana.test", "Pemilik"),
    signIn("community-editor@kelana.test", "Penyunting"),
    signIn("community-outsider@kelana.test", "Tamu"),
  ]);
  assert.equal((await guest.get(`${communities}?mine=1`)).status, 401);
  assert.equal((await guest.post(communities, { type: "create", ...profile })).status, 401);
  const created = await owner.post(communities, { type: "create", ...profile });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal(created.body.community.slug, profile.slug);
  assert.equal((await outsider.post(communities, { type: "create", ...profile })).status, 409);
  assert.equal((await guest.get(`${communities}/${profile.slug}`)).status, 404);
  assert.equal((await outsider.get(`${communities}/${profile.slug}?manage=1`)).status, 403);

  const invite = async (role = "editor") => {
    const result = await owner.post(communities, {
      type: "invite", slug: profile.slug, email: "community-editor@kelana.test", role,
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return result.body.invite;
  };
  const expired = await invite();
  advance(8 * 24 * 60 * 60_000);
  await signInWithSandboxOtp(owner, "community-owner@kelana.test", "Pemilik");
  await signInWithSandboxOtp(editor, "community-editor@kelana.test", "Penyunting");
  await signInWithSandboxOtp(outsider, "community-outsider@kelana.test", "Tamu");
  assert.equal((await editor.post(communities, { type: "accept", token: expired.token })).status, 404);

  const revoked = await invite();
  assert.equal((await owner.post(communities, {
    type: "revoke-invite", slug: profile.slug, inviteId: revoked.id,
  })).status, 200);
  assert.equal((await editor.post(communities, { type: "accept", token: revoked.token })).status, 404);

  const active = await invite();
  assert.equal((await outsider.post(communities, { type: "accept", token: active.token })).status, 404);
  const accepted = await editor.post(communities, { type: "accept", token: active.token });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(accepted.body.community.role, "editor");
  assert.equal((await editor.post(communities, { type: "accept", token: active.token })).status, 404);
  assert.deepEqual((await editor.get(`${communities}?mine=1`)).body.communities.map(({ slug, role }) => ({ slug, role })),
    [{ slug: profile.slug, role: "editor" }]);
  assert.equal((await editor.post(communities, { type: "update", ...profile, isPublic: true })).status, 403);
  assert.equal((await editor.post(communities, { type: "invite", slug: profile.slug, email: "other@kelana.test", role: "editor" })).status, 403);
  assert.equal((await owner.post(communities, {
    type: "revoke-member", slug: profile.slug, userId: owner.user.userId,
  })).status, 409);
  const managed = await owner.get(`${communities}/${profile.slug}?manage=1`);
  assert.equal(managed.status, 200);
  assert.deepEqual(managed.body.members.map(member => member.role).sort(), ["editor", "owner"]);
  assert.ok(!JSON.stringify(managed.body).includes(active.token));
  assert.equal((await owner.post(communities, {
    type: "revoke-member", slug: profile.slug, userId: editor.user.userId,
  })).status, 200);
  assert.deepEqual((await editor.get(`${communities}?mine=1`)).body.communities, []);
  const inviteAgain = await invite();
  assert.equal((await editor.post(communities, { type: "accept", token: inviteAgain.token })).status, 200);
  const promotion = await invite("owner");
  assert.equal((await editor.post(communities, { type: "accept", token: promotion.token })).body.community.role, "owner");
  const redundant = await owner.post(communities, {
    type: "invite", slug: profile.slug, email: owner.user.email, role: "owner",
  });
  assert.equal(redundant.status, 200);
  assert.equal((await owner.post(communities, {
    type: "revoke-member", slug: profile.slug, userId: owner.user.userId,
  })).status, 200);
  assert.equal((await owner.post(communities, { type: "accept", token: redundant.body.invite.token })).status, 404);
  assert.equal((await editor.post(communities, {
    type: "revoke-member", slug: profile.slug, userId: editor.user.userId,
  })).status, 409);
});

test("community drafts keep ownership, enforce owner-only paid pricing, settle sandbox checkout, and support Option B payouts", async t => {
  const { client, signIn } = await communityServer(t);
  const guest = client();
  const owner = await signIn("community-owner@kelana.test", "Pemilik");
  const editor = await signIn("community-editor@kelana.test", "Penyunting");
  const outsider = await signIn("community-outsider@kelana.test", "Tamu");
  const admin = await signIn(adminEmail, "Admin Uji");
  const official = await signIn(officialEmail, "Pengelola Resmi");
  const buyer1 = await signIn("buyer-1@kelana.test", "Pembeli Satu");
  const buyer2 = await signIn("buyer-2@kelana.test", "Pembeli Dua");
  assert.equal((await owner.post(communities, { type: "create", ...profile, isPublic: true })).status, 200);
  const invitation = await owner.post(communities, { type: "invite", slug: profile.slug, email: editor.user.email, role: "editor" });
  assert.equal((await editor.post(communities, { type: "accept", token: invitation.body.invite.token })).status, 200);

  const clone = {
    type: "clone-official", templatePackId: "official-jakarta-compact-seek", packId: "test-komunitas",
    title: "Jelajah Landmark", byline: "Jelajah Kota", priceIdr: 25_000, communitySlug: profile.slug,
  };
  for (const nonOwner of [editor, outsider]) {
    assert.equal((await nonOwner.post(rulebooks, clone)).status, 400);
  }
  // Invalid negative price rejected
  assert.equal((await owner.post(rulebooks, { ...clone, priceIdr: -5000 })).status, 400);

  // Owner creates paid community draft (Rp 25.000)
  const created = await owner.post(rulebooks, clone);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const { record } = created.body;
  assert.equal(record.communitySlug, profile.slug);
  assert.equal(record.pack.meta.priceIdr, 25_000);
  assert.equal(record.ownerHash, undefined);
  const listing = () => guest.get(`${communities}/${profile.slug}`);
  assert.deepEqual((await listing()).body.editions, []);
  assert.ok(!(await guest.get(`${rulebooks}/catalog`)).body.editions.some(item => item.packId === record.packId));
  assert.deepEqual((await editor.get(`${rulebooks}?role=writer`)).body.versions.map(({ packId }) => packId), [record.packId]);
  assert.deepEqual((await outsider.get(`${rulebooks}?role=writer`)).body.versions, []);

  // Editor can edit content but CANNOT change priceIdr
  const pack = structuredClone(record.pack);
  pack.meta.summary = "Rute baru bersama komunitas.";
  const save = { type: "save-draft", pack, snapshot: record.snapshot };
  assert.equal((await outsider.post(rulebooks, save)).status, 400);
  const editorPriceAttempt = await editor.post(rulebooks, {
    ...save, pack: { ...pack, meta: { ...pack.meta, priceIdr: 0 } },
  });
  assert.equal(editorPriceAttempt.status, 403);
  assert.equal(editorPriceAttempt.body.error, "community-owner-only");
  const updated = await editor.post(rulebooks, save);
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  assert.equal(updated.body.record.communitySlug, profile.slug);
  assert.equal(updated.body.record.pack.meta.summary, pack.meta.summary);
  assert.equal(updated.body.record.pack.meta.priceIdr, 25_000);

  // Draft playtest & revocation isolation
  const reference = { packId: record.packId, version: record.version };
  assert.equal((await editor.post(rulebooks, { ...reference, type: "delete-draft" })).status, 403);
  assert.equal((await editor.post(rulebooks, { ...reference, type: "submit-draft" })).status, 400);
  const playtest = { type: "start-draft-playtest", ...reference };
  assert.equal((await outsider.post(rulebooks, playtest)).status, 403);
  const editorRoom = await editor.post(rulebooks, playtest);
  const ownerRoom = await owner.post(rulebooks, playtest);
  assert.equal(editorRoom.status, 200, JSON.stringify(editorRoom.body));
  assert.equal(ownerRoom.status, 200, JSON.stringify(ownerRoom.body));
  assert.equal((await editor.get(`${rulebooks}/rooms/${editorRoom.body.roomCode}`)).status, 200);
  assert.equal((await owner.post(communities, {
    type: "revoke-member", slug: profile.slug, userId: editor.user.userId,
  })).status, 200);
  assert.equal((await editor.get(`${rulebooks}/rooms/${editorRoom.body.roomCode}`)).status, 404);
  assert.equal((await owner.get(`${rulebooks}/rooms/${ownerRoom.body.roomCode}`)).status, 200);
  assert.equal((await editor.post(rulebooks, playtest)).status, 403);
  assert.equal((await editor.post(rulebooks, save)).status, 400);

  // Re-invite editor so we verify editor never sees financials after publication & checkout
  const reInvite = await owner.post(communities, { type: "invite", slug: profile.slug, email: editor.user.email, role: "editor" });
  assert.equal((await editor.post(communities, { type: "accept", token: reInvite.body.invite.token })).status, 200);

  // Owner submits -> Admin publishes -> Public page & catalog show real Rp 25.000 price
  const submit = { type: "submit-draft", packId: record.packId, version: record.version };
  assert.equal((await editor.post(rulebooks, submit)).status, 400);
  assert.equal((await owner.post(rulebooks, submit)).status, 200);
  assert.equal((await owner.post(rulebooks, { ...submit, type: "publish-version" })).status, 403);
  assert.equal((await admin.post(rulebooks, { ...submit, type: "publish-version" })).status, 200);
  assert.equal((await editor.post(rulebooks, save)).status, 400);

  const publicData = await listing();
  assert.equal(publicData.status, 200);
  assert.deepEqual(
    publicData.body.editions.map(item => [item.packId, item.version, item.byline, item.priceIdr]),
    [[record.packId, record.version, clone.byline, 25_000]],
  );
  const catalog = await guest.get(`${rulebooks}/catalog`);
  const catItem = catalog.body.editions.find(item => item.packId === record.packId);
  assert.equal(catItem.community.slug, profile.slug);
  assert.equal(catItem.priceIdr, 25_000);
  assert.ok(!JSON.stringify(publicData.body).includes("kelana.test"));
  assert.ok(!JSON.stringify(publicData.body).includes("ownerHash"));

  // Buyer 1 completes sandbox checkout: pending -> verified settlement -> duplicate idempotency -> single earnings entry
  const req1 = "req-comm-seek-buy-001";
  const buy1 = await buyer1.post(`${rulebooks}/catalog`, {
    type: "buy", edition: record.packId, version: record.version, mode: "group", requestId: req1, hostName: "Pembeli Satu",
  });
  assert.equal(buy1.status, 200, JSON.stringify(buy1.body));
  assert.equal(buy1.body.order.status, "pending");
  const settle1 = await buyer1.post(`${rulebooks}/catalog`, {
    type: "simulate-payment", edition: record.packId, version: record.version, mode: "group", requestId: req1, hostName: "Pembeli Satu",
  });
  assert.equal(settle1.status, 200, JSON.stringify(settle1.body));
  assert.equal(settle1.body.order.status, "settled");
  assert.equal(settle1.body.duplicate, false);
  const firstRoomCode = settle1.body.pass.roomCode;
  const dupSettle = await buyer1.post(`${rulebooks}/catalog`, {
    type: "simulate-payment", edition: record.packId, version: record.version, mode: "group", requestId: req1, hostName: "Pembeli Satu",
  });
  assert.equal(dupSettle.status, 200);
  assert.equal(dupSettle.body.duplicate, true);
  assert.equal(dupSettle.body.pass.roomCode, firstRoomCode);

  // Buyer 1 cannot buy twice; personal earnings stay empty while owner sees community credit (85% = Rp 21.250)
  const rebuy = await buyer1.post(`${rulebooks}/catalog`, {
    type: "buy", edition: record.packId, version: record.version, mode: "group", requestId: "req-comm-seek-buy-002", hostName: "Pembeli Satu",
  });
  assert.equal(rebuy.status, 409);
  assert.equal(rebuy.body.error, "pack-already-owned");

  const ownerStudio = await owner.get(`${rulebooks}?role=writer`);
  assert.deepEqual(ownerStudio.body.earnings, []);
  assert.equal(ownerStudio.body.communityEarnings.length, 1);
  assert.equal(ownerStudio.body.communityEarnings[0].communitySlug, profile.slug);
  assert.equal(ownerStudio.body.communityEarnings[0].grossAmountIdr, 25_000);
  assert.equal(ownerStudio.body.communityEarnings[0].platformFeeIdr, 3_750);
  assert.equal(ownerStudio.body.communityEarnings[0].creatorShareIdr, 21_250);
  assert.deepEqual(ownerStudio.body.communityLedgers[0], {
    communitySlug: profile.slug,
    grossIdr: 25_000,
    platformFeeIdr: 3_750,
    totalCreditIdr: 21_250,
    pendingPayoutIdr: 0,
    paidOutIdr: 0,
    availableBalanceIdr: 21_250,
  });

  // Editor NEVER sees community earnings, ledgers, or payouts, and cannot request/operate payouts
  const editorStudio = await editor.get(`${rulebooks}?role=writer`);
  assert.deepEqual(editorStudio.body.communityEarnings, []);
  assert.deepEqual(editorStudio.body.communityPayouts, []);
  assert.deepEqual(editorStudio.body.communityLedgers, []);
  assert.equal((await editor.post(payouts, {
    type: "request", communitySlug: profile.slug, amountIdr: 10_000,
    recipientLabel: "Editor", payoutChannel: "bank-transfer", recipientNote: "Tidak berwenang",
  })).status, 403);
  assert.equal((await editor.get(payouts)).status, 403);
  assert.equal((await owner.get(payouts)).status, 403);

  // Owner requests partial payout, over-balance is blocked atomically, cancel restores balance
  const reqPayout1 = await owner.post(payouts, {
    type: "request", communitySlug: profile.slug, amountIdr: 15_000,
    recipientLabel: "Bendahara Jelajah Kota", payoutChannel: "bank-transfer", recipientNote: "BCA 000111222 a.n. Bendahara",
  });
  assert.equal(reqPayout1.status, 200, JSON.stringify(reqPayout1.body));
  assert.equal(reqPayout1.body.ledger.availableBalanceIdr, 6_250);
  assert.equal(reqPayout1.body.ledger.pendingPayoutIdr, 15_000);

  const overBalance = await owner.post(payouts, {
    type: "request", communitySlug: profile.slug, amountIdr: 7_000,
    recipientLabel: "Bendahara Jelajah Kota", payoutChannel: "bank-transfer", recipientNote: "Melebihi saldo",
  });
  assert.equal(overBalance.status, 409);
  assert.equal(overBalance.body.error, "insufficient-community-balance");

  const canceled = await owner.post(payouts, {
    type: "cancel", communitySlug: profile.slug, payoutId: reqPayout1.body.payout.payoutId,
  });
  assert.equal(canceled.status, 200);
  assert.equal(canceled.body.payout.status, "canceled");
  assert.equal(canceled.body.ledger.availableBalanceIdr, 21_250);

  // Owner submits full payout request -> Official Edition Manager marks it transferred with reference
  const reqPayout2 = await owner.post(payouts, {
    type: "request", communitySlug: profile.slug, amountIdr: 21_250,
    recipientLabel: "Bendahara Jelajah Kota", payoutChannel: "e-wallet", recipientNote: "GoPay Bendahara",
  });
  assert.equal(reqPayout2.status, 200);
  const opQueue = await official.get(`${payouts}?status=pending`);
  assert.equal(opQueue.status, 200);
  assert.equal(opQueue.body.payouts.length, 1);
  assert.equal(opQueue.body.payouts[0].payoutId, reqPayout2.body.payout.payoutId);

  const paidRes = await official.post(payouts, {
    type: "mark-paid", payoutId: reqPayout2.body.payout.payoutId, transferReference: "TRF-STAGING-2026-01",
    resolutionNote: "Transfer manual terverifikasi.",
  });
  assert.equal(paidRes.status, 200, JSON.stringify(paidRes.body));
  assert.equal(paidRes.body.payout.status, "paid");
  assert.equal(paidRes.body.payout.transferReference, "TRF-STAGING-2026-01");
  assert.equal(paidRes.body.ledger.paidOutIdr, 21_250);
  assert.equal(paidRes.body.ledger.pendingPayoutIdr, 0);
  assert.equal(paidRes.body.ledger.availableBalanceIdr, 0);

  // Buyer 2 buys -> Admin rejects payout -> balance restored; owner transition preserves ledger history
  const req2 = "req-comm-seek-buy-003";
  assert.equal((await buyer2.post(`${rulebooks}/catalog`, {
    type: "buy", edition: record.packId, version: record.version, mode: "group", requestId: req2, hostName: "Pembeli Dua",
  })).status, 200);
  assert.equal((await buyer2.post(`${rulebooks}/catalog`, {
    type: "simulate-payment", edition: record.packId, version: record.version, mode: "group", requestId: req2, hostName: "Pembeli Dua",
  })).status, 200);
  const reqPayout3 = await owner.post(payouts, {
    type: "request", communitySlug: profile.slug, amountIdr: 21_250,
    recipientLabel: "Bendahara Salah", payoutChannel: "bank-transfer", recipientNote: "Nomor tidak lengkap",
  });
  assert.equal(reqPayout3.status, 200);
  const rejected = await admin.post(payouts, {
    type: "reject", payoutId: reqPayout3.body.payout.payoutId, resolutionNote: "Nomor rekening belum lengkap.",
  });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.payout.status, "rejected");
  assert.equal(rejected.body.ledger.availableBalanceIdr, 21_250);

  // Promote editor to owner, revoke original owner -> new owner retains full ledger and payout history
  const promote = await owner.post(communities, { type: "invite", slug: profile.slug, email: editor.user.email, role: "owner" });
  assert.equal((await editor.post(communities, { type: "accept", token: promote.body.invite.token })).status, 200);
  assert.equal((await owner.post(communities, { type: "revoke-member", slug: profile.slug, userId: owner.user.userId })).status, 200);
  const newOwnerStudio = await editor.get(`${rulebooks}?role=writer`);
  assert.equal(newOwnerStudio.body.communityEarnings.length, 2);
  assert.equal(newOwnerStudio.body.communityLedgers[0].paidOutIdr, 21_250);
  assert.equal(newOwnerStudio.body.communityLedgers[0].availableBalanceIdr, 21_250);

  // Public profile hide/byline preservation
  assert.equal((await editor.post(communities, { type: "update", ...profile, name: "Nama Baru", isPublic: true })).status, 200);
  assert.equal((await listing()).body.editions[0].byline, clone.byline);
  assert.equal((await editor.post(communities, { type: "update", ...profile, isPublic: false })).status, 200);
  assert.equal((await listing()).status, 404);
  const unbrandedEdition = (await guest.get(`${rulebooks}/catalog`)).body.editions.find(item => item.packId === record.packId);
  assert.equal(unbrandedEdition.community, undefined);
  assert.equal(unbrandedEdition.byline, clone.byline);
  assert.equal((await editor.post(rulebooks, { ...clone, communitySlug: undefined })).body.error, "community-required");
});

test("community image uploads sanitize to WebP, enforce privacy, reject spoofing, and clean up on removal", async t => {
  const { client, getRaw, signIn } = await communityServer(t);
  const guest = client();
  const [owner, editor, outsider] = await Promise.all([
    signIn("media-owner@kelana.test", "Pemilik Media"),
    signIn("media-editor@kelana.test", "Penyunting Media"),
    signIn("media-outsider@kelana.test", "Tamu Media"),
  ]);

  const logoPng = await sharp({
    create: { width: 96, height: 96, channels: 4, background: { r: 22, g: 57, b: 46, alpha: 0.9 } },
  }).png().toBuffer();
  const bannerPng = await sharp({
    create: { width: 400, height: 160, channels: 4, background: { r: 194, g: 220, b: 146, alpha: 1 } },
  }).png().toBuffer();

  // Reject SVG / non-image uploads
  const svgBase64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString("base64");
  const badUpload = await owner.post(communities, {
    type: "create",
    slug: "media-bad",
    name: "Media Buruk",
    description: "",
    website: "",
    instagram: "",
    logoUrl: "",
    bannerUrl: "",
    logoUpload: svgBase64,
    isPublic: false,
  });
  assert.equal(badUpload.status, 400);
  assert.equal(badUpload.body.error, "invalid-community-image");

  // Create private community with uploaded PNG logo & banner
  const created = await owner.post(communities, {
    type: "create",
    slug: "media-kota",
    name: "Media Kota",
    description: "Komunitas dengan foto profil unggahan.",
    website: "",
    instagram: "",
    logoUrl: "",
    bannerUrl: "",
    logoUpload: logoPng.toString("base64"),
    bannerUpload: bannerPng.toString("base64"),
    isPublic: false,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const { logoUrl, bannerUrl } = created.body.community;
  assert.match(logoUrl, /^\/api\/rulebooks\/communities\/media-kota\/media\/logo\?v=[A-Za-z0-9_-]{16}$/);
  assert.match(bannerUrl, /^\/api\/rulebooks\/communities\/media-kota\/media\/banner\?v=[A-Za-z0-9_-]{16}$/);

  // Private community media: hidden from guests/outsiders, readable by owner and invited editor
  assert.equal((await getRaw(guest, logoUrl)).status, 404);
  assert.equal((await getRaw(outsider, logoUrl)).status, 404);
  const ownerLogo = await getRaw(owner, logoUrl);
  assert.equal(ownerLogo.status, 200);
  assert.equal(ownerLogo.headers.get("content-type"), "image/webp");
  assert.equal(ownerLogo.headers.get("cache-control"), "private, no-store");
  assert.equal(ownerLogo.headers.get("x-content-type-options"), "nosniff");
  assert.equal(ownerLogo.headers.get("content-security-policy"), "default-src 'none'");
  assert.equal(ownerLogo.bytes.toString("latin1", 0, 4), "RIFF");
  assert.equal(ownerLogo.bytes.toString("latin1", 8, 12), "WEBP");

  const invite = await owner.post(communities, {
    type: "invite", slug: "media-kota", email: editor.user.email, role: "editor",
  });
  assert.equal((await editor.post(communities, { type: "accept", token: invite.body.invite.token })).status, 200);
  assert.equal((await getRaw(editor, bannerUrl)).status, 200);

  // Editor cannot upload media on owner-only update
  const editorUpload = await editor.post(communities, {
    type: "update",
    slug: "media-kota",
    name: "Media Kota",
    description: "Coba ubah",
    website: "",
    instagram: "",
    logoUrl,
    bannerUrl,
    logoUpload: logoPng.toString("base64"),
    isPublic: false,
  });
  assert.equal(editorUpload.status, 403);
  assert.equal(editorUpload.body.error, "community-owner-only");

  // Cross-community managed media URL spoofing is rejected
  const spoofed = await outsider.post(communities, {
    type: "create",
    slug: "komunitas-lain",
    name: "Komunitas Lain",
    description: "",
    website: "",
    instagram: "",
    logoUrl,
    bannerUrl: "",
    isPublic: true,
  });
  assert.equal(spoofed.status, 400);
  assert.equal(spoofed.body.error, "invalid-community-profile");

  // Text-only update preserves uploaded media and publishing exposes public cacheable WebP + ETag
  const published = await owner.post(communities, {
    type: "update",
    slug: "media-kota",
    name: "Media Kota Publik",
    description: "Profil kini publik.",
    website: "",
    instagram: "",
    logoUrl,
    bannerUrl,
    isPublic: true,
  });
  assert.equal(published.status, 200, JSON.stringify(published.body));
  assert.equal(published.body.community.logoUrl, logoUrl);
  assert.equal(published.body.community.bannerUrl, bannerUrl);

  const publicLogo = await getRaw(guest, logoUrl);
  assert.equal(publicLogo.status, 200);
  assert.equal(publicLogo.headers.get("cache-control"), "public, max-age=300");
  const etag = publicLogo.headers.get("etag");
  assert.ok(etag);
  const notModified = await getRaw(guest, logoUrl, { "if-none-match": etag });
  assert.equal(notModified.status, 304);

  // Removing logo and switching banner to external HTTPS cleans up stored blobs
  const cleaned = await owner.post(communities, {
    type: "update",
    slug: "media-kota",
    name: "Media Kota Publik",
    description: "Logo dihapus, banner pakai tautan.",
    website: "",
    instagram: "",
    logoUrl: "",
    bannerUrl: "https://example.com/external-banner.webp",
    isPublic: true,
  });
  assert.equal(cleaned.status, 200, JSON.stringify(cleaned.body));
  assert.equal(cleaned.body.community.logoUrl, "");
  assert.equal(cleaned.body.community.bannerUrl, "https://example.com/external-banner.webp");
  assert.equal((await getRaw(owner, logoUrl)).status, 404);
  assert.equal((await getRaw(owner, bannerUrl)).status, 404);
});

test("published editions can be archived and unarchived by owners while preserving paid buyer replay and admin pause authority", async t => {
  const { client, signIn } = await communityServer(t);
  const guest = client();
  const [owner, editor, buyer1, buyer2, admin] = await Promise.all([
    signIn("archive-owner@kelana.test", "Pemilik Arsip"),
    signIn("archive-editor@kelana.test", "Penyunting Arsip"),
    signIn("archive-buyer1@kelana.test", "Pembeli Lama"),
    signIn("archive-buyer2@kelana.test", "Pembeli Baru"),
    signIn(adminEmail, "Admin Arsip"),
  ]);

  assert.equal((await owner.post(communities, {
    type: "create", slug: "arsip-kota", name: "Arsip Kota", description: "Uji arsip edisi.",
    website: "", instagram: "", logoUrl: "", bannerUrl: "", isPublic: true,
  })).status, 200);
  const inv = await owner.post(communities, { type: "invite", slug: "arsip-kota", email: editor.user.email, role: "editor" });
  assert.equal((await editor.post(communities, { type: "accept", token: inv.body.invite.token })).status, 200);

  // Create and publish a paid edition and a free edition
  const paidCreated = await owner.post(rulebooks, {
    type: "clone-official", templatePackId: "official-jakarta-compact-seek", packId: "arsip-paid-seek",
    title: "Berbayar Arsip", byline: "Arsip Kota", priceIdr: 20_000, communitySlug: "arsip-kota",
  });
  assert.equal(paidCreated.status, 200);
  assert.equal((await owner.post(rulebooks, { type: "submit-draft", packId: "arsip-paid-seek", version: 1 })).status, 200);
  assert.equal((await admin.post(rulebooks, { type: "publish-version", packId: "arsip-paid-seek", version: 1 })).status, 200);

  const freeCreated = await owner.post(rulebooks, {
    type: "clone-official", templatePackId: "official-jakarta-compact-seek", packId: "arsip-free-seek",
    title: "Gratis Arsip", byline: "Arsip Kota", priceIdr: 0, communitySlug: "arsip-kota",
  });
  assert.equal(freeCreated.status, 200);
  assert.equal((await owner.post(rulebooks, { type: "submit-draft", packId: "arsip-free-seek", version: 1 })).status, 200);
  assert.equal((await admin.post(rulebooks, { type: "publish-version", packId: "arsip-free-seek", version: 1 })).status, 200);

  // Buyer 1 purchases, settles paid edition, and exits initial room so replay can be exercised later
  assert.equal((await buyer1.post(`${rulebooks}/catalog`, {
    type: "buy", edition: "arsip-paid-seek", version: 1, mode: "group", requestId: "req-archive-buy-0001", hostName: "Pembeli Lama",
  })).status, 200);
  const settled1 = await buyer1.post(`${rulebooks}/catalog`, {
    type: "simulate-payment", edition: "arsip-paid-seek", version: 1, mode: "group", requestId: "req-archive-buy-0001", hostName: "Pembeli Lama",
  });
  assert.equal(settled1.status, 200);
  assert.equal((await buyer1.post(rulebooks, {
    type: "room-action", roomCode: settled1.body.pass.roomCode, action: { type: "leave", actionId: "leave-initial-01" },
  })).status, 200);

  // Editor and outsider cannot archive
  assert.equal((await editor.post(rulebooks, { type: "archive-version", packId: "arsip-paid-seek", version: 1 })).status, 403);
  assert.equal((await buyer2.post(rulebooks, { type: "archive-version", packId: "arsip-paid-seek", version: 1 })).status, 403);

  // Owner archives both paid and free published editions
  const archPaid = await owner.post(rulebooks, { type: "archive-version", packId: "arsip-paid-seek", version: 1 });
  assert.equal(archPaid.status, 200, JSON.stringify(archPaid.body));
  assert.equal(archPaid.body.record.status, "archived");
  const archFree = await owner.post(rulebooks, { type: "archive-version", packId: "arsip-free-seek", version: 1 });
  assert.equal(archFree.status, 200);

  // Archived editions are hidden from guest catalog, non-buyer catalog, and public community page
  assert.equal((await guest.get(`${rulebooks}/catalog`)).body.editions.some(e => e.packId === "arsip-paid-seek" || e.packId === "arsip-free-seek"), false);
  assert.equal((await buyer2.get(`${rulebooks}/catalog`)).body.editions.some(e => e.packId === "arsip-paid-seek"), false);
  assert.deepEqual((await guest.get(`${communities}/arsip-kota`)).body.editions, []);

  // New purchases and new free rooms are blocked; archived edition cannot be hard-deleted
  assert.equal((await buyer2.post(`${rulebooks}/catalog`, {
    type: "buy", edition: "arsip-paid-seek", version: 1, mode: "group", requestId: "req-archive-buy-0002", hostName: "Pembeli Baru",
  })).body.error, "pack-unavailable");
  assert.equal((await buyer2.post(`${rulebooks}/catalog`, {
    type: "play", edition: "arsip-free-seek", version: 1, mode: "group", requestId: "req-archive-free-001", hostName: "Pembeli Baru",
  })).body.error, "pack-unavailable");
  assert.equal((await owner.post(rulebooks, { type: "delete-draft", packId: "arsip-paid-seek", version: 1 })).status, 400);

  // Existing paid buyer still sees archived edition in private catalog response and can start a replay room
  const buyer1Catalog = await buyer1.get(`${rulebooks}/catalog`);
  assert.equal(buyer1Catalog.headers.get("cache-control"), "private, no-store");
  const ownedArchived = buyer1Catalog.body.editions.find(e => e.packId === "arsip-paid-seek");
  assert.ok(ownedArchived, "Existing paid buyer must still see their archived edition for replay");
  assert.equal(ownedArchived.archived, true);
  const replay = await buyer1.post(`${rulebooks}/catalog`, {
    type: "play", edition: "arsip-paid-seek", version: 1, mode: "group", requestId: "req-archive-replay-01", hostName: "Pembeli Lama",
  });
  assert.equal(replay.status, 200, JSON.stringify(replay.body));
  assert.ok(replay.body.roomCode);
  assert.equal((await buyer1.post(rulebooks, {
    type: "room-action", roomCode: replay.body.roomCode, action: { type: "leave", actionId: "leave-replay-01" },
  })).status, 200);

  // Owner can unarchive back to published; editor cannot
  assert.equal((await editor.post(rulebooks, { type: "unarchive-version", packId: "arsip-paid-seek", version: 1 })).status, 403);
  const unarchived = await owner.post(rulebooks, { type: "unarchive-version", packId: "arsip-paid-seek", version: 1 });
  assert.equal(unarchived.status, 200, JSON.stringify(unarchived.body));
  assert.equal(unarchived.body.record.status, "published");
  assert.equal((await guest.get(`${communities}/arsip-kota`)).body.editions.some(e => e.packId === "arsip-paid-seek"), true);

  // Admin can pause an archived edition directly, and owner CANNOT override admin pause via unarchive
  assert.equal((await owner.post(rulebooks, { type: "archive-version", packId: "arsip-paid-seek", version: 1 })).status, 200);
  const adminPaused = await admin.post(rulebooks, {
    type: "pause-version", packId: "arsip-paid-seek", version: 1, reason: "Peninjauan keselamatan lokasi",
  });
  assert.equal(adminPaused.status, 200, JSON.stringify(adminPaused.body));
  assert.equal(adminPaused.body.record.status, "paused");
  assert.equal((await owner.post(rulebooks, { type: "unarchive-version", packId: "arsip-paid-seek", version: 1 })).status, 400);
  assert.equal((await buyer1.post(`${rulebooks}/catalog`, {
    type: "play", edition: "arsip-paid-seek", version: 1, mode: "group", requestId: "req-archive-replay-02", hostName: "Pembeli Lama",
  })).body.error, "pack-unavailable");
});
