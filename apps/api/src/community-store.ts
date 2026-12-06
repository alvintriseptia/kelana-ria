import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  AuthUser,
  CommunityBrand,
  CommunityInvitation,
  CommunityMember,
  CommunityProfile,
  CommunityRole,
  StudioCommunity,
} from "@kelana-ria/contracts";
import { normalizeEmail } from "./auth-store.js";
import {
  communityMediaUrl,
  parseManagedCommunityMediaAssetId,
  type CommunityMediaSlot,
  type SanitizedCommunityImage,
} from "./community-media.js";

const inviteDurationMs = 7 * 24 * 60 * 60_000;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type CommunityMediaUploads = Partial<Record<CommunityMediaSlot, SanitizedCommunityImage>>;
type StoredProfile = CommunityProfile & { isPublic: boolean };
type Result = { status: 200; data: Record<string, unknown> } | { status: 400 | 403 | 404 | 409; error: string };

function hashToken(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function memberRole(value: unknown): CommunityRole | undefined {
  if (value === "owner" || value === "editor") return value;
}

function profileSlug(value: unknown): string | undefined {
  if (typeof value === "string" && value.length <= 48 && slugPattern.test(value)) return value;
}

function profileText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string" || value.length > maxLength) return;
  return value.trim();
}

function profileUrl(
  value: unknown,
  options?: { instagram?: boolean; managed?: { slug: string; slot: CommunityMediaSlot; currentAssetId?: string } },
): string | undefined {
  if (value === undefined || value === "") return "";
  if (typeof value !== "string" || value.length > 2048) return;
  if (options?.managed?.currentAssetId) {
    const assetId = parseManagedCommunityMediaAssetId(value, options.managed.slug, options.managed.slot);
    if (assetId && assetId === options.managed.currentAssetId) return value;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return;
    if (options?.instagram && url.hostname !== "instagram.com" && url.hostname !== "www.instagram.com") return;
    return url.href;
  } catch {
    return;
  }
}

function parseProfile(
  input: Record<string, unknown>,
  options?: {
    existingAssets?: Partial<Record<CommunityMediaSlot, string>>;
    uploads?: CommunityMediaUploads;
  },
): StoredProfile | undefined {
  const slug = profileSlug(input.slug);
  if (!slug) return;
  const name = profileText(input.name, 80);
  const description = profileText(input.description ?? "", 400);
  const website = profileUrl(input.website);
  const instagram = profileUrl(input.instagram, { instagram: true });
  const logoUrl = options?.uploads?.logo
    ? communityMediaUrl(slug, "logo", options.uploads.logo.assetId)
    : profileUrl(input.logoUrl, { managed: { slug, slot: "logo", currentAssetId: options?.existingAssets?.logo } });
  const bannerUrl = options?.uploads?.banner
    ? communityMediaUrl(slug, "banner", options.uploads.banner.assetId)
    : profileUrl(input.bannerUrl, { managed: { slug, slot: "banner", currentAssetId: options?.existingAssets?.banner } });
  if (!name || typeof input.isPublic !== "boolean" ||
      [description, website, instagram, logoUrl, bannerUrl].some(value => value === undefined)) return;
  return {
    slug, name, description: description ?? "", website: website ?? "", instagram: instagram ?? "",
    logoUrl: logoUrl ?? "", bannerUrl: bannerUrl ?? "", isPublic: input.isPublic,
  };
}

export function createCommunityStore(
  db: DatabaseSync,
  transact: <T>(work: () => T) => T,
  onMemberRevoked: (slug: string, userId: string) => void,
) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS communities (
      slug TEXT PRIMARY KEY,
      profile TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS community_members (
      slug TEXT NOT NULL REFERENCES communities(slug),
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner', 'editor')),
      PRIMARY KEY (slug, user_id)
    );
    CREATE INDEX IF NOT EXISTS community_members_by_user ON community_members (user_id, slug);
    CREATE TABLE IF NOT EXISTS community_invites (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL REFERENCES communities(slug),
      token_hash TEXT UNIQUE NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner', 'editor')),
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS community_invites_by_slug ON community_invites (slug, expires_at);
    CREATE TABLE IF NOT EXISTS community_media (
      slug TEXT NOT NULL REFERENCES communities(slug),
      slot TEXT NOT NULL CHECK (slot IN ('logo', 'banner')),
      asset_id TEXT NOT NULL,
      content_type TEXT NOT NULL,
      bytes BLOB NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (slug, slot)
    );
  `);

  const getProfile = db.prepare("SELECT profile FROM communities WHERE slug = ?");
  const insertProfile = db.prepare("INSERT OR IGNORE INTO communities (slug, profile) VALUES (?, ?)");
  const updateProfile = db.prepare("UPDATE communities SET profile = ? WHERE slug = ?");
  const getMedia = db.prepare("SELECT asset_id AS assetId, content_type AS contentType, bytes FROM community_media WHERE slug = ? AND slot = ?");
  const getMediaAssetId = db.prepare("SELECT asset_id AS assetId FROM community_media WHERE slug = ? AND slot = ?");
  const upsertMedia = db.prepare(`
    INSERT INTO community_media (slug, slot, asset_id, content_type, bytes, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (slug, slot) DO UPDATE SET
      asset_id = excluded.asset_id,
      content_type = excluded.content_type,
      bytes = excluded.bytes,
      updated_at = excluded.updated_at
  `);
  const deleteMedia = db.prepare("DELETE FROM community_media WHERE slug = ? AND slot = ?");
  const getRole = db.prepare("SELECT role, email FROM community_members WHERE slug = ? AND user_id = ?");
  const getMember = db.prepare(`
    SELECT user_id AS userId, display_name AS displayName, role FROM community_members WHERE slug = ? ORDER BY role DESC, display_name
  `);
  const mine = db.prepare(`
    SELECT profile, role FROM communities JOIN community_members USING (slug) WHERE user_id = ? ORDER BY slug
  `);
  const addMember = db.prepare(`
    INSERT INTO community_members (slug, user_id, email, display_name, role) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (slug, user_id) DO UPDATE SET email = excluded.email, display_name = excluded.display_name,
      role = CASE WHEN community_members.role = 'owner' THEN 'owner' ELSE excluded.role END
  `);
  const deleteMember = db.prepare("DELETE FROM community_members WHERE slug = ? AND user_id = ?");
  const countOwners = db.prepare("SELECT count(*) AS total FROM community_members WHERE slug = ? AND role = 'owner'");
  const newInvite = db.prepare("INSERT INTO community_invites VALUES (?, ?, ?, ?, ?, ?)");
  const findInvite = db.prepare(`
    SELECT slug, id, role FROM community_invites WHERE token_hash = ? AND email = ? AND expires_at > ?
  `);
  const getInvites = db.prepare(`
    SELECT id, email, role, expires_at AS expiresAt FROM community_invites WHERE slug = ? AND expires_at > ? ORDER BY expires_at DESC
  `);
  const deleteInvite = db.prepare("DELETE FROM community_invites WHERE slug = ? AND id = ?");
  const deleteEmailInvites = db.prepare("DELETE FROM community_invites WHERE slug = ? AND email = ? RETURNING id");
  const pruneInvites = db.prepare("DELETE FROM community_invites WHERE expires_at <= ?");

  function profile(slug: string): StoredProfile | undefined {
    const row = getProfile.get(slug) as { profile: string } | undefined;
    return row && JSON.parse(row.profile) as StoredProfile;
  }

  function role(slug: string, userId: string): CommunityRole | undefined {
    return memberRole(getRole.get(slug, userId)?.role);
  }

  function list(userId: string): StudioCommunity[] {
    return (mine.all(userId) as { profile: string; role: CommunityRole }[])
      .map(row => ({ ...JSON.parse(row.profile) as StoredProfile, role: row.role }));
  }

  function publicProfile(slug: string): CommunityProfile | undefined {
    const stored = profile(slug);
    if (!stored?.isPublic) return;
    const { isPublic: _isPublic, ...publicData } = stored;
    return publicData;
  }

  function publicBrand(slug: string): CommunityBrand | undefined {
    const page = publicProfile(slug);
    if (page) return { slug: page.slug, name: page.name, logoUrl: page.logoUrl };
  }

  function manage(slug: string, userId: string, now: number) {
    if (role(slug, userId) !== "owner") return;
    const community = profile(slug);
    if (!community) return;
    return {
      community,
      members: getMember.all(slug) as CommunityMember[],
      invites: getInvites.all(slug, now) as CommunityInvitation[],
    };
  }

  function readMedia(slug: string, slot: CommunityMediaSlot, viewerUserId?: string): {
    bytes: Buffer;
    contentType: string;
    assetId: string;
    isPublic: boolean;
  } | undefined {
    const stored = profile(slug);
    if (!stored) return;
    if (!stored.isPublic && (!viewerUserId || !role(slug, viewerUserId))) return;
    const row = getMedia.get(slug, slot) as { assetId: string; contentType: string; bytes: Uint8Array } | undefined;
    if (!row) return;
    return {
      bytes: Buffer.from(row.bytes),
      contentType: row.contentType,
      assetId: row.assetId,
      isPublic: stored.isPublic,
    };
  }

  function currentMediaAssets(slug: string): Partial<Record<CommunityMediaSlot, string>> {
    const logo = (getMediaAssetId.get(slug, "logo") as { assetId: string } | undefined)?.assetId;
    const banner = (getMediaAssetId.get(slug, "banner") as { assetId: string } | undefined)?.assetId;
    return {
      ...(logo ? { logo } : {}),
      ...(banner ? { banner } : {}),
    };
  }

  function syncMedia(slug: string, community: StoredProfile, uploads: CommunityMediaUploads | undefined, now: number) {
    const slots: Array<{ slot: CommunityMediaSlot; url: string }> = [
      { slot: "logo", url: community.logoUrl },
      { slot: "banner", url: community.bannerUrl },
    ];
    for (const { slot, url } of slots) {
      const uploaded = uploads?.[slot];
      if (uploaded) {
        upsertMedia.run(slug, slot, uploaded.assetId, uploaded.contentType, uploaded.bytes, now);
      } else if (!parseManagedCommunityMediaAssetId(url, slug, slot)) {
        deleteMedia.run(slug, slot);
      }
    }
  }

  function change(
    user: AuthUser,
    body: Record<string, unknown>,
    now: number,
    uploads?: CommunityMediaUploads,
  ): Result {
    const accountEmail = normalizeEmail(user.email);
    if (!accountEmail) return { status: 400, error: "invalid-request" };
    return transact(() => {
      if (body.type === "create") {
        const community = parseProfile(body, { uploads });
        if (!community) return { status: 400, error: "invalid-community-profile" };
        if (!insertProfile.run(community.slug, JSON.stringify(community)).changes) {
          return { status: 409, error: "community-slug-in-use" };
        }
        syncMedia(community.slug, community, uploads, now);
        addMember.run(community.slug, user.userId, accountEmail, user.displayName, "owner");
        return { status: 200, data: { community: { ...community, role: "owner" } } };
      }
      if (body.type === "accept") {
        const token = body.token;
        if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
          return { status: 404, error: "invite-unavailable" };
        }
        const invitation = findInvite.get(hashToken(token), accountEmail, now) as
          { slug: string; id: string; role: CommunityRole } | undefined;
        if (!invitation) return { status: 404, error: "invite-unavailable" };
        const community = profile(invitation.slug);
        if (!community) return { status: 404, error: "invite-unavailable" };
        addMember.run(invitation.slug, user.userId, accountEmail, user.displayName, invitation.role);
        deleteInvite.run(invitation.slug, invitation.id);
        return { status: 200, data: { community: { ...community, role: role(invitation.slug, user.userId) } } };
      }

      const slug = profileSlug(body.slug);
      if (!slug) return { status: 400, error: "invalid-community-profile" };
      if (role(slug, user.userId) !== "owner") return { status: 403, error: "community-owner-only" };
      switch (body.type) {
        case "update": {
          const community = parseProfile(body, { existingAssets: currentMediaAssets(slug), uploads });
          if (!community) return { status: 400, error: "invalid-community-profile" };
          updateProfile.run(JSON.stringify(community), slug);
          syncMedia(slug, community, uploads, now);
          return { status: 200, data: { community: { ...community, role: "owner" } } };
        }
        case "invite": {
          const email = normalizeEmail(body.email);
          const requestedRole = memberRole(body.role);
          if (!email || !requestedRole) return { status: 400, error: "invalid-community-invite" };
          pruneInvites.run(now);
          deleteEmailInvites.all(slug, email);
          const invite = {
            id: randomUUID(), email, role: requestedRole, token: randomBytes(32).toString("base64url"),
            expiresAt: now + inviteDurationMs,
          };
          newInvite.run(invite.id, slug, hashToken(invite.token), email, invite.role, invite.expiresAt);
          return { status: 200, data: { invite } };
        }
        case "revoke-invite": {
          if (typeof body.inviteId !== "string" || !deleteInvite.run(slug, body.inviteId).changes) {
            return { status: 404, error: "invite-unavailable" };
          }
          return { status: 200, data: {} };
        }
        case "revoke-member": {
          if (typeof body.userId !== "string") return { status: 400, error: "invalid-community-member" };
          const member = getRole.get(slug, body.userId) as { role: CommunityRole; email: string } | undefined;
          if (!member) return { status: 404, error: "member-not-found" };
          if (member.role === "owner" && countOwners.get(slug)?.total === 1) {
            return { status: 409, error: "community-last-owner" };
          }
          deleteMember.run(slug, body.userId);
          const revokedInvites = deleteEmailInvites.all(slug, member.email).map(invite => invite.id);
          onMemberRevoked(slug, body.userId);
          return { status: 200, data: { revokedInvites } };
        }
        default:
          return { status: 400, error: "invalid-request" };
      }
    });
  }

  return { change, list, manage, publicProfile, publicBrand, readMedia, role, name: (slug: string) => profile(slug)?.name };
}
