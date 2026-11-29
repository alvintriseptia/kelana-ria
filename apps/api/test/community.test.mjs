import assert from "node:assert/strict";
import { test } from "node:test";
import { createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

const communities = "/api/rulebooks/communities";
const rulebooks = "/api/rulebooks";
const adminEmail = "community-admin@kelana.test";

async function communityServer(t) {
  let now = Date.UTC(2026, 10, 29);
  const server = createSoloServer({
    databasePath: ":memory:",
    adminEmails: [adminEmail],
    allowSandboxAuthOtp: true,
    now: () => now,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const client = () => makeClient(`http://127.0.0.1:${server.address().port}`);
  async function signIn(email, name) {
    const account = client();
    const { body } = await signInWithSandboxOtp(account, email, name);
    return { ...account, user: body.user };
  }
  return { client, signIn, advance: milliseconds => { now += milliseconds; } };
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

test("community drafts keep their ownership through moderation, without enabling paid editions", async t => {
  const { client, signIn } = await communityServer(t);
  const guest = client();
  const [owner, editor, outsider, admin] = await Promise.all([
    signIn("community-owner@kelana.test", "Pemilik"),
    signIn("community-editor@kelana.test", "Penyunting"),
    signIn("community-outsider@kelana.test", "Tamu"),
    signIn(adminEmail, "Admin Uji"),
  ]);
  assert.equal((await owner.post(communities, { type: "create", ...profile, isPublic: true })).status, 200);
  const invitation = await owner.post(communities, { type: "invite", slug: profile.slug, email: editor.user.email, role: "editor" });
  assert.equal((await editor.post(communities, { type: "accept", token: invitation.body.invite.token })).status, 200);

  const clone = {
    type: "clone-official", templatePackId: "official-jakarta-compact-claim", packId: "test-komunitas",
    title: "Jelajah Landmark", byline: "Jelajah Kota", priceIdr: 0, communitySlug: profile.slug,
  };
  for (const nonOwner of [editor, outsider]) {
    assert.equal((await nonOwner.post(rulebooks, clone)).status, 400);
  }
  assert.equal((await owner.post(rulebooks, { ...clone, priceIdr: 25_000 })).body.error, "community-paid-disabled");
  const created = await owner.post(rulebooks, clone);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const { record } = created.body;
  assert.equal(record.communitySlug, profile.slug);
  assert.equal(record.ownerHash, undefined);
  const listing = () => guest.get(`${communities}/${profile.slug}`);
  assert.deepEqual((await listing()).body.editions, []);
  assert.ok(!(await guest.get(`${rulebooks}/catalog`)).body.editions.some(item => item.packId === record.packId));
  assert.deepEqual((await editor.get(`${rulebooks}?role=writer`)).body.versions.map(({ packId }) => packId), [record.packId]);
  assert.deepEqual((await outsider.get(`${rulebooks}?role=writer`)).body.versions, []);
  const pack = structuredClone(record.pack);
  pack.meta.summary = "Rute baru bersama komunitas.";
  const save = { type: "save-draft", pack, snapshot: record.snapshot };
  assert.equal((await outsider.post(rulebooks, save)).status, 400);
  const updated = await editor.post(rulebooks, save);
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  assert.equal(updated.body.record.communitySlug, profile.slug);
  assert.equal(updated.body.record.pack.meta.summary, pack.meta.summary);
  assert.equal((await editor.post(rulebooks, {
    ...save, pack: { ...pack, meta: { ...pack.meta, priceIdr: 25_000 } },
  })).body.error, "community-paid-disabled");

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

  const submit = { type: "submit-draft", packId: record.packId, version: record.version };
  assert.equal((await editor.post(rulebooks, submit)).status, 400);
  assert.equal((await owner.post(rulebooks, submit)).status, 200);
  assert.equal((await owner.post(rulebooks, { ...submit, type: "publish-version" })).status, 403);
  assert.equal((await admin.post(rulebooks, { ...submit, type: "publish-version" })).status, 200);
  assert.equal((await editor.post(rulebooks, save)).status, 400);
  const publicData = await listing();
  assert.equal(publicData.status, 200);
  assert.deepEqual(publicData.body.editions.map(item => [item.packId, item.version, item.byline]), [[record.packId, record.version, clone.byline]]);
  const catalog = await guest.get(`${rulebooks}/catalog`);
  assert.equal(catalog.body.editions.find(item => item.packId === record.packId).community.slug, profile.slug);
  assert.ok(!JSON.stringify(publicData.body).includes("kelana.test"));
  assert.ok(!JSON.stringify(publicData.body).includes("ownerHash"));
  assert.equal((await owner.post(communities, { type: "update", ...profile, name: "Nama Baru", isPublic: true })).status, 200);
  assert.equal((await listing()).body.editions[0].byline, clone.byline);
  assert.equal((await owner.post(communities, { type: "update", ...profile, isPublic: false })).status, 200);
  assert.equal((await listing()).status, 404);
  const unbrandedEdition = (await guest.get(`${rulebooks}/catalog`)).body.editions.find(item => item.packId === record.packId);
  assert.equal(unbrandedEdition.community, undefined);
  assert.equal(unbrandedEdition.byline, clone.byline);
  assert.equal((await owner.post(rulebooks, { ...clone, communitySlug: undefined })).body.error, "pack-unavailable");
  assert.deepEqual((await owner.get(`${rulebooks}?role=writer`)).body.earnings, []);
});
