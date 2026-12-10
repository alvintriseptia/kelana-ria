import type {
  CommunityInvitation,
  CommunityLedgerSummary,
  CommunityMember,
  CommunityPayoutChannel,
  CommunityPayoutRequest,
  CommunityPayoutStatus,
  CommunityProfile,
  CommunityRole,
  RulebookFormat,
  StudioCommunity,
} from "@kelana-ria/contracts";
import {
  CommunityImagePrepareError,
  formatImageSizeKb,
  prepareCommunityImageFile,
  type CommunityMediaSlot,
  type PreparedCommunityImage,
} from "./community-media";
import { escapeText } from "./escape-text";
import type { StudioEarningsRecord, StudioLibraryRecord } from "./studio-types";
import "./studio-communities.css";

export type CommunityEntryMode = "overview" | "create" | "invite";

export type MountStudioCommunitiesOptions = {
  initial: StudioCommunity[];
  userId: string;
  userEmail: string;
  versions: StudioLibraryRecord[];
  communityEarnings?: StudioEarningsRecord[];
  communityPayouts?: CommunityPayoutRequest[];
  communityLedgers?: CommunityLedgerSummary[];
  initialSlug?: string;
  initialMode?: CommunityEntryMode;
  initialTab?: "drafts" | "profile" | "members" | "finance";
  initialInviteToken?: string;
  creatingGame?: boolean;
  onMemberships: (memberships: StudioCommunity[]) => void;
  onVersions?: (versions: StudioLibraryRecord[]) => void;
  onOpenDraft: (record: StudioLibraryRecord) => void;
  onOwnedCommunityReady?: (slug: string) => boolean;
  onCreateDraft: (communitySlug: string) => void;
  onRefreshLibrary: () => Promise<{
    versions: StudioLibraryRecord[];
    communities: StudioCommunity[];
    communityEarnings?: StudioEarningsRecord[];
    communityPayouts?: CommunityPayoutRequest[];
    communityLedgers?: CommunityLedgerSummary[];
  }>;
  onPayoutState?: (next: { payouts: CommunityPayoutRequest[]; ledgers: CommunityLedgerSummary[] }) => void;
};

type ManagedCommunity = {
  community: CommunityProfile & { isPublic: boolean };
  members: CommunityMember[];
  invites: CommunityInvitation[];
};

type CommunityTab = "drafts" | "profile" | "members" | "finance";

const endpoint = "/api/rulebooks/communities";
const payoutEndpoint = "/api/rulebooks/payouts";
const draftEndpoint = "/api/rulebooks";
const date = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" });
const dateTime = new Intl.DateTimeFormat("id-ID", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta",
});
const roles: Record<CommunityRole, string> = { owner: "Pemilik", editor: "Penyunting" };
const payoutStatusLabels: Record<CommunityPayoutStatus, string> = {
  pending: "Menunggu",
  paid: "Selesai",
  rejected: "Ditolak",
  canceled: "Dibatalkan",
};
const payoutChannelLabels: Record<CommunityPayoutChannel, string> = {
  "bank-transfer": "Transfer Bank",
  "e-wallet": "E-Wallet",
  other: "Lainnya",
};
const payoutErrors: Record<string, string> = {
  "insufficient-community-balance": "Nominal melebihi saldo tersedia saat ini. Muat ulang saldo.",
  "invalid-payout-amount": "Masukkan nominal pencairan bulat lebih dari Rp0.",
  "invalid-payout-details": "Lengkapi nama penerima, kanal pencairan, dan catatan tujuan.",
  "invalid-payout-status": "Pengajuan ini sudah diproses dan tidak bisa dibatalkan.",
  "community-owner-only": "Hanya pemilik komunitas yang dapat mengajukan atau membatalkan pencairan.",
  "auth-required": "Masuk lagi untuk mengelola pencairan.",
};

function idr(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
}
const formatLabels: Record<RulebookFormat, string> = {
  "claim-the-city": "Claim the City",
  "hide-and-seek": "Hide & Seek",
};
const statusLabels: Record<string, string> = {
  draft: "Draf",
  "changes-requested": "Perlu Revisi",
  submitted: "Menunggu Tinjauan",
  published: "Terbit",
  paused: "Dijeda",
  archived: "Diarsipkan",
};
const draftLifecycleErrors: Record<string, string> = {
  "invalid-status": "Status edisi tidak memungkinkan tindakan ini.",
  "field-tests-open": "Hentikan Uji Lapangan aktif sebelum menghapus draf.",
  "claim-team-match-started": "Draf tidak bisa dihapus karena sesi uji tim sudah dimulai.",
  "validation-failed": "Perbaiki temuan validasi sebelum mengaktifkan edisi kembali.",
  forbidden: "Hanya pemilik komunitas yang dapat melakukan tindakan ini.",
  "auth-required": "Masuk lagi untuk mengelola edisi komunitas.",
};
const roleDescriptions: Record<CommunityRole, string> = {
  editor: "Penyunting dapat menyunting draf secara bergantian dan menjalankan Uji Lapangan.",
  owner: "Pemilik dapat mengelola profil publik, anggota, dan mengajukan draf untuk ditinjau.",
};
const errors: Record<string, string> = {
  "community-slug-in-use": "Slug ini sudah dipakai. Pilih alamat komunitas lain.",
  "invalid-community-profile": "Periksa nama, slug, dan tautan HTTPS (Instagram memakai instagram.com).",
  "invalid-community-image": "Format gambar tidak valid. Gunakan berkas PNG, JPG, atau WebP.",
  "community-image-too-large": "Ukuran gambar terlalu besar. Gunakan berkas maksimal 2 MB.",
  "invalid-community-invite": "Masukkan email akun yang valid dan pilih peran.",
  "invite-unavailable": "Kode ini sudah kedaluwarsa, dicabut, atau ditujukan ke email akun lain.",
  "community-last-owner": "Undang pemilik lain sebelum mencabut akses pemilik terakhir.",
  "community-owner-only": "Hanya pemilik komunitas yang dapat melakukan tindakan ini.",
  "auth-required": "Masuk lagi untuk membuka komunitas.",
};

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const instagramHandlePattern = /^@([A-Za-z0-9._]{1,30})$/;
const managedMediaPattern = /^\/api\/rulebooks\/communities\/([a-z0-9]+(?:-[a-z0-9]+)*)\/media\/(logo|banner)\?v=[A-Za-z0-9_-]{8,32}$/;
const previewDataImagePattern = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function slugifyCommunityName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}

function communityInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "KR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function isManagedMediaUrl(raw: string, slug?: string, slot?: CommunityMediaSlot): boolean {
  const match = managedMediaPattern.exec(raw.trim());
  if (!match) return false;
  if (slug && match[1] !== slug) return false;
  if (slot && match[2] !== slot) return false;
  return true;
}

function normalizeOptionalUrl(
  raw: string,
  options?: { instagram?: boolean; slug?: string; slot?: CommunityMediaSlot; allowDataImage?: boolean },
): { ok: true; value: string } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: "" };
  if (options?.allowDataImage && previewDataImagePattern.test(trimmed)) {
    return { ok: true, value: trimmed };
  }
  if (options?.slot && isManagedMediaUrl(trimmed, options.slug, options.slot)) {
    return { ok: true, value: trimmed };
  }
  let candidate = trimmed;
  if (options?.instagram) {
    const handle = instagramHandlePattern.exec(trimmed);
    if (handle) candidate = `https://www.instagram.com/${handle[1]}/`;
  }
  try {
    const url = new URL(candidate);
    if (url.protocol !== "https:" || url.username || url.password) return { ok: false };
    if (options?.instagram && url.hostname !== "instagram.com" && url.hostname !== "www.instagram.com") return { ok: false };
    return { ok: true, value: url.href };
  } catch {
    return { ok: false };
  }
}

function publicProfileUrl(slug: string): string {
  return `${location.origin}/komunitas/${encodeURIComponent(slug)}`;
}

function inviteShareUrl(token: string): string {
  const url = new URL("/?play=rulebook-studio&studio=community", location.origin);
  url.hash = `invite=${encodeURIComponent(token)}`;
  return url.href;
}

function renderAvatarContent(logoUrl: string, name: string, size: number): string {
  const safe = normalizeOptionalUrl(logoUrl, { slot: "logo", allowDataImage: true });
  if (safe.ok && safe.value) {
    return `<img src="${escapeText(safe.value)}" alt="" width="${size}" height="${size}" referrerpolicy="no-referrer">`;
  }
  return `<span class="studio-community-monogram">${escapeText(communityInitials(name))}</span>`;
}

function renderBannerContent(bannerUrl: string): string {
  const safe = normalizeOptionalUrl(bannerUrl, { slot: "banner", allowDataImage: true });
  if (safe.ok && safe.value) {
    return `<img src="${escapeText(safe.value)}" alt="" referrerpolicy="no-referrer">`;
  }
  return '<span class="studio-community-banner-placeholder">Belum ada banner</span>';
}

function renderPublicPreviewMarkup(profile: {
  name: string;
  slug: string;
  description: string;
  website: string;
  instagram: string;
  logoUrl: string;
  bannerUrl: string;
}): string {
  const safeBanner = normalizeOptionalUrl(profile.bannerUrl, { slot: "banner", allowDataImage: true });
  const safeLogo = normalizeOptionalUrl(profile.logoUrl, { slot: "logo", allowDataImage: true });
  const safeWebsite = normalizeOptionalUrl(profile.website);
  const safeInstagram = normalizeOptionalUrl(profile.instagram, { instagram: true });
  const displayName = profile.name.trim() || "Nama komunitas";
  const displaySlug = profile.slug.trim() || "alamat-komunitas";
  const displayDesc = profile.description.trim() || "Ringkasan singkat komunitas akan tampil di halaman profil publik.";
  const links = [
    safeInstagram.ok && safeInstagram.value ? "Instagram" : "",
    safeWebsite.ok && safeWebsite.value ? "Situs web" : "",
  ].filter(Boolean);
  return `<div class="studio-community-preview-card">
    ${safeBanner.ok && safeBanner.value ? `<div class="studio-community-preview-banner"><img src="${escapeText(safeBanner.value)}" alt="" referrerpolicy="no-referrer"></div>` : ""}
    <div class="studio-community-preview-body">
      <div class="studio-community-preview-avatar" aria-hidden="true">
        ${safeLogo.ok && safeLogo.value
          ? `<img class="studio-community-preview-logo" src="${escapeText(safeLogo.value)}" alt="" width="48" height="48" referrerpolicy="no-referrer">`
          : `<span class="studio-community-monogram">${escapeText(communityInitials(displayName))}</span>`}
      </div>
      <div class="studio-community-preview-copy">
        <strong>${escapeText(displayName)}</strong>
        <code class="studio-community-slug-path">/komunitas/${escapeText(displaySlug)}</code>
        <p>${escapeText(displayDesc)}</p>
        ${links.length ? `<div class="studio-community-preview-links">${links.map(label => `<span>${escapeText(label)}</span>`).join("")}</div>` : ""}
      </div>
    </div>
  </div>`;
}

function renderNewCommunityFields(): string {
  return `<div class="rb-grid-2">
    <label class="rb-field"><span>Nama komunitas</span><input name="name" required maxlength="80" placeholder="Mis. Jelajah Kota" value=""></label>
    <label class="rb-field"><span>Slug</span><input name="slug" required maxlength="48" pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="jelajah-kota" value="" aria-describedby="community-slug-help"></label>
  </div>
  <p id="community-slug-help" class="studio-community-hint">Alamat tetap profil: <code data-community-slug-preview>/komunitas/alamat-komunitas</code>. Otomatis mengikuti nama, gunakan huruf kecil, angka, dan tanda hubung.</p>`;
}

function profileForm(profile?: ManagedCommunity["community"], options?: { canCancel?: boolean }): string {
  const isEdit = Boolean(profile);
  const slugVal = profile?.slug ?? "";
  const savedLogo = profile?.logoUrl ?? "";
  const savedBanner = profile?.bannerUrl ?? "";
  const managedLogo = isManagedMediaUrl(savedLogo, slugVal, "logo") ? savedLogo : "";
  const managedBanner = isManagedMediaUrl(savedBanner, slugVal, "banner") ? savedBanner : "";
  const externalLogo = managedLogo ? "" : savedLogo;
  const externalBanner = managedBanner ? "" : savedBanner;
  const hasLogo = Boolean(savedLogo);
  const hasBanner = Boolean(savedBanner);
  const logoMetaText = managedLogo
    ? "Gambar terpasang · PNG, JPG, WebP maks. 2 MB"
    : externalLogo
      ? "Memakai tautan eksternal · dapat diganti unggahan"
      : "PNG, JPG, atau WebP · maks. 2 MB";
  const bannerMetaText = managedBanner
    ? "Banner terpasang · rasio lebar disarankan"
    : externalBanner
      ? "Memakai tautan eksternal · dapat diganti unggahan"
      : "Opsional · PNG, JPG, atau WebP maks. 2 MB";

  return `<form data-community-form="${isEdit ? "update" : "create"}"
      data-initial-managed-logo="${escapeText(managedLogo)}"
      data-initial-managed-banner="${escapeText(managedBanner)}"
      class="studio-community-form" novalidate>
    <div class="studio-community-section-head">
      <div>
        <h4>${isEdit ? "Profil publik" : "Buat komunitas baru"}</h4>
        <p class="studio-community-hint">${isEdit
          ? "Atur identitas, foto profil, dan visibilitas di halaman publik serta katalog."
          : "Siapkan identitas penerbit komunitas untuk edisi gratis maupun berbayar (Hide & Seek dan Claim the City)."}</p>
      </div>
      ${isEdit ? '<span class="studio-community-dirty" data-community-dirty hidden>Perubahan belum disimpan</span>' : ""}
    </div>
    <div class="studio-community-profile-grid">
      <div class="studio-community-profile-fields">
        <div class="studio-community-media-box">
          <div class="studio-community-media-slot" data-media-slot-box="logo">
            <div class="studio-community-logo-thumb" data-media-preview="logo" aria-hidden="true">
              ${renderAvatarContent(savedLogo, profile?.name ?? "", 64)}
            </div>
            <div class="studio-community-media-copy">
              <span class="studio-community-media-title">Foto profil</span>
              <small class="studio-community-hint" data-media-meta="logo">${escapeText(logoMetaText)}</small>
              <div class="studio-community-media-actions">
                <label class="secondary studio-community-file-btn">
                  <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" data-community-file="logo" aria-label="Unggah foto profil">
                  <span data-media-btn-label="logo">${hasLogo ? "Ganti foto" : "Pilih gambar"}</span>
                </label>
                <button type="button" class="studio-tool studio-community-danger" data-community-action="remove-media" data-media-slot="logo" ${hasLogo ? "" : "hidden"}>Hapus</button>
              </div>
            </div>
          </div>

          <div class="studio-community-media-slot studio-community-media-slot-banner" data-media-slot-box="banner">
            <div class="studio-community-banner-thumb" data-media-preview="banner" aria-hidden="true">
              ${renderBannerContent(savedBanner)}
            </div>
            <div class="studio-community-media-copy">
              <span class="studio-community-media-title">Banner profil</span>
              <small class="studio-community-hint" data-media-meta="banner">${escapeText(bannerMetaText)}</small>
              <div class="studio-community-media-actions">
                <label class="secondary studio-community-file-btn">
                  <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" data-community-file="banner" aria-label="Unggah banner komunitas">
                  <span data-media-btn-label="banner">${hasBanner ? "Ganti banner" : "Pilih banner"}</span>
                </label>
                <button type="button" class="studio-tool studio-community-danger" data-community-action="remove-media" data-media-slot="banner" ${hasBanner ? "" : "hidden"}>Hapus</button>
              </div>
            </div>
          </div>

          <details class="rb-accordion studio-community-media" ${externalLogo || externalBanner ? "open" : ""}>
            <summary>Atau gunakan tautan gambar (HTTPS)</summary>
            <div class="rb-grid-2">
              <label class="rb-field"><span>Tautan logo</span><input type="url" name="logoUrl" maxlength="2048" value="${escapeText(externalLogo)}" placeholder="https://.../logo.webp"></label>
              <label class="rb-field"><span>Tautan banner</span><input type="url" name="bannerUrl" maxlength="2048" value="${escapeText(externalBanner)}" placeholder="https://.../banner.webp"></label>
            </div>
          </details>
        </div>

        ${isEdit
          ? `<input type="hidden" name="slug" value="${escapeText(slugVal)}">
             <label class="rb-field"><span>Nama komunitas</span><input name="name" required maxlength="80" value="${escapeText(profile?.name ?? "")}"></label>
             <div class="studio-community-slug-readonly" aria-label="Alamat tetap profil">
               <span class="studio-community-meta-label">Alamat tetap profil</span>
               <div class="studio-community-slug-readonly-row">
                 <code>/komunitas/${escapeText(slugVal)}</code>
                 <button type="button" class="studio-tool" data-community-action="copy-public-url" data-slug="${escapeText(slugVal)}">Salin alamat</button>
               </div>
               <small>Slug bersifat tetap setelah komunitas dibuat.</small>
             </div>`
          : renderNewCommunityFields()}

        <label class="rb-field"><span>Tentang komunitas</span><textarea name="description" maxlength="400" rows="3" placeholder="Ceritakan fokus jelajah atau rute kota komunitasmu.">${escapeText(profile?.description ?? "")}</textarea></label>

        <div class="rb-grid-2">
          <label class="rb-field"><span>Instagram</span><input type="text" inputmode="url" name="instagram" maxlength="2048" value="${escapeText(profile?.instagram ?? "")}" placeholder="@namaakun atau https://instagram.com/..."></label>
          <label class="rb-field"><span>Situs web</span><input type="url" name="website" maxlength="2048" value="${escapeText(profile?.website ?? "")}" placeholder="https://contoh.id"></label>
        </div>
      </div>

      <div class="studio-community-profile-aside">
        <section class="studio-community-preview" aria-label="Pratinjau profil publik">
          <span class="studio-community-meta-label">Pratinjau profil publik</span>
          <div data-community-preview>${renderPublicPreviewMarkup({
            name: profile?.name ?? "",
            slug: slugVal,
            description: profile?.description ?? "",
            website: profile?.website ?? "",
            instagram: profile?.instagram ?? "",
            logoUrl: savedLogo,
            bannerUrl: savedBanner,
          })}</div>
        </section>
        <div class="studio-community-consent-box">
          <label class="studio-community-consent"><input type="checkbox" name="isPublic" ${profile?.isPublic ? "checked" : ""}><span>Tampilkan profil publik</span></label>
          <p class="studio-community-hint">Hanya profil dan edisi terbit yang tampil publik. Draf, tim, dan masukan uji lapangan tetap privat.</p>
        </div>
        <div class="studio-community-form-actions">
          <button type="submit" class="primary">Simpan komunitas</button>
          ${!isEdit && options?.canCancel ? '<button type="button" class="secondary" data-community-action="cancel-create">Batal</button>' : ""}
        </div>
      </div>
    </div>
  </form>`;
}

function renderCommunityDrafts(
  active: StudioCommunity,
  drafts: StudioLibraryRecord[],
): string {
  const isOwner = active.role === "owner";
  return `<section class="studio-community-drafts" aria-labelledby="community-drafts-heading">
    <div class="studio-community-section-head">
      <div>
        <h4 id="community-drafts-heading">Draf komunitas (${drafts.length})</h4>
        <p class="studio-community-hint">Sunting draf satu orang dalam satu waktu agar perubahan tidak saling menimpa.</p>
      </div>
      ${isOwner ? `<button type="button" class="primary" data-community-action="create-draft" data-slug="${escapeText(active.slug)}">Buat draf komunitas</button>` : ""}
    </div>
    ${drafts.length
      ? `<ul class="studio-community-draft-list">${drafts.map(record => {
          const subtitle = `${formatLabels[record.format]} · v${record.version}`;
          const draftKey = `${record.packId}@${record.version}`;
          const title = record.pack.meta.title;
          const canDelete = isOwner && (record.status === "draft" || record.status === "changes-requested");
          const canArchive = isOwner && record.status === "published";
          const canUnarchive = isOwner && record.status === "archived";
          const actionBtn = canDelete
            ? `<button type="button" class="studio-tool studio-community-danger" data-community-action="delete-draft" data-draft-key="${escapeText(draftKey)}" aria-label="Hapus draf ${escapeText(title)}">Hapus</button>`
            : canArchive
              ? `<button type="button" class="studio-tool" data-community-action="archive-draft" data-draft-key="${escapeText(draftKey)}" aria-label="Arsipkan ${escapeText(title)}">Arsipkan</button>`
              : canUnarchive
                ? `<button type="button" class="studio-tool" data-community-action="unarchive-draft" data-draft-key="${escapeText(draftKey)}" aria-label="Aktifkan kembali ${escapeText(title)}">Aktifkan kembali</button>`
                : "";
          return `<li class="studio-community-draft-row">
            <button type="button" class="studio-community-draft-btn" data-community-action="open-draft" data-draft-key="${escapeText(draftKey)}">
              <span class="studio-community-draft-copy">
                <strong>${escapeText(title)}</strong>
                <small>${escapeText(subtitle)}</small>
              </span>
              <span class="studio-version-badge" data-version-state="${escapeText(record.status)}">${escapeText(statusLabels[record.status] ?? record.status)}</span>
            </button>
            ${actionBtn ? `<div class="studio-community-draft-actions">${actionBtn}</div>` : ""}
          </li>`;
        }).join("")}</ul>`
      : `<p class="studio-community-empty-copy">${isOwner
          ? "Belum ada draf atas nama komunitas ini. Buat draf gratis atau berbayar (Hide & Seek / Claim the City) dan jalankan Uji Lapangan."
          : "Belum ada draf komunitas. Pemilik komunitas perlu membuat draf terlebih dahulu agar dapat disunting dan diuji bersama."}</p>`}
  </section>`;
}

function renderEditorOverview(active: StudioCommunity, drafts: StudioLibraryRecord[]): string {
  const links = [
    ["Instagram", active.instagram],
    ["Situs web", active.website],
  ].filter(([, href]) => href);
  return `<div class="studio-community-editor-view">
    <section class="studio-community-editor-summary" aria-label="Ringkasan komunitas">
      <div class="studio-community-role-note">
        <strong>Peran Anda: Penyunting</strong>
        <p>Anda dapat menyunting draf komunitas secara bergantian dan menjalankan Uji Lapangan. Pemilik komunitas yang mengatur harga paket, mengelola profil &amp; pencairan saldo, serta mengajukan versi untuk ditinjau.</p>
      </div>
      ${active.description ? `<p class="studio-community-description">${escapeText(active.description)}</p>` : ""}
      ${links.length ? `<div class="studio-community-links-inline">${links.map(([label, href]) =>
        `<a href="${escapeText(href)}" target="_blank" rel="noreferrer">${escapeText(label)} ↗</a>`).join("")}</div>` : ""}
    </section>
    ${renderCommunityDrafts(active, drafts)}
  </div>`;
}

function manageMemberships(
  community: ManagedCommunity,
  userId: string,
  newInvite?: { id: string; token: string; email: string; role: CommunityRole },
): string {
  const soleOwner = community.members.filter(member => member.role === "owner").length === 1;
  return `<section aria-labelledby="community-members-heading" class="studio-community-members">
    <div class="studio-community-section-head">
      <div>
        <h4 id="community-members-heading" tabindex="-1">Tim dan undangan</h4>
        <p class="studio-community-hint">Undang rekan untuk membantu menyunting draf bergantian atau menjalankan Uji Lapangan.</p>
      </div>
    </div>
    <div class="studio-community-members-grid">
      <div class="studio-community-members-list-col">
        <h5>Anggota (${community.members.length})</h5>
        <ul class="studio-community-rows" aria-label="Anggota komunitas">
          ${community.members.map(member => {
            const isSelf = member.userId === userId;
            const isLastOwner = member.role === "owner" && soleOwner;
            return `<li>
              <span><strong>${escapeText(member.displayName)}</strong><small>${roles[member.role]}${isSelf ? " · Anda" : ""}</small></span>
              ${isLastOwner
                ? '<span class="studio-community-muted-pill">Pemilik terakhir</span>'
                : `<button type="button" class="studio-tool studio-community-danger" data-community-action="revoke-member" data-user-id="${escapeText(member.userId)}" data-member-name="${escapeText(member.displayName)}" data-member-role="${member.role}" aria-label="Cabut akses ${escapeText(member.displayName)}">${isSelf ? "Keluar" : "Cabut akses"}</button>`}
            </li>`;
          }).join("")}
        </ul>
        ${community.invites.length ? `<div class="studio-community-pending">
          <h5>Undangan aktif (${community.invites.length})</h5>
          <ul class="studio-community-rows" aria-label="Undangan aktif">${community.invites.map(invite => `<li>
            <span><strong>${escapeText(invite.email)}</strong><small>${roles[invite.role]} · hingga ${date.format(invite.expiresAt)}</small></span>
            <div class="studio-community-row-actions">
              <button type="button" class="studio-tool" data-community-action="regenerate-invite" data-invite-email="${escapeText(invite.email)}" data-invite-role="${invite.role}" aria-label="Buat ulang kode untuk ${escapeText(invite.email)}">Buat ulang kode</button>
              <button type="button" class="studio-tool studio-community-danger" data-community-action="revoke-invite" data-invite-id="${escapeText(invite.id)}" data-invite-email="${escapeText(invite.email)}" data-invite-role="${invite.role}" aria-label="Batalkan undangan ${escapeText(invite.email)}">Batalkan</button>
            </div>
          </li>`).join("")}</ul>
        </div>` : ""}
      </div>

      <div class="studio-community-members-invite-col">
        <form data-community-form="invite" class="studio-community-form studio-community-invite-card">
          <h5>Undang anggota baru</h5>
          <label class="rb-field"><span>Email akun</span><input type="email" name="email" required autocomplete="off" placeholder="rekan@contoh.id"></label>
          <label class="rb-field"><span>Peran</span>
            <select name="role" data-community-role-select>
              <option value="editor">Penyunting</option>
              <option value="owner">Pemilik</option>
            </select>
            <small data-community-role-help>${escapeText(roleDescriptions.editor)}</small>
          </label>
          <button type="submit" class="secondary">Buat kode undangan</button>
        </form>
        ${newInvite ? `<div class="studio-community-code" data-testid="community-invite-output">
          <div class="studio-community-code-meta">
            <strong>Undangan siap dibagikan untuk ${escapeText(newInvite.email)}</strong>
            <small>Peran: ${roles[newInvite.role]} · Berlaku 7 hari · Hanya dapat dipakai sekali dengan akun email tersebut.</small>
          </div>
          <label class="rb-field"><span>Tautan undangan</span><input readonly value="${escapeText(inviteShareUrl(newInvite.token))}" spellcheck="false" data-community-invite-link></label>
          <label class="rb-field"><span>Kode undangan baru</span><input readonly value="${escapeText(newInvite.token)}" spellcheck="false" data-community-invite-code></label>
          <div class="studio-community-code-actions">
            <button type="button" class="primary" data-community-action="copy-link">Salin tautan undangan</button>
            <button type="button" class="secondary" data-community-action="copy">Salin kode</button>
          </div>
        </div>` : ""}
      </div>
    </div>
  </section>`;
}

function renderCommunityFinance(
  active: StudioCommunity,
  ledger: CommunityLedgerSummary,
  earnings: StudioEarningsRecord[],
  payouts: CommunityPayoutRequest[],
): string {
  return `<section class="studio-community-finance" aria-labelledby="community-finance-heading" data-testid="community-finance-section">
    <div class="studio-community-section-head">
      <div>
        <h4 id="community-finance-heading">Pendapatan &amp; pencairan</h4>
        <p class="studio-community-hint">Semua pembayaran pembeli masuk ke akun merchant Kelana Ria (biaya platform 15%, kredit komunitas 85% pada staging). Tidak ada pembagian otomatis ke anggota; ajukan pencairan agar akun resmi/admin mentransfer manual ke rekening tujuan komunitas.</p>
      </div>
    </div>
    <div class="studio-community-finance-stats">
      <div class="studio-stat-box"><small>Saldo Tersedia</small><strong data-testid="community-available-balance">${idr(ledger.availableBalanceIdr)}</strong></div>
      <div class="studio-stat-box"><small>Menunggu Pencairan</small><strong data-testid="community-pending-payout">${idr(ledger.pendingPayoutIdr)}</strong></div>
      <div class="studio-stat-box"><small>Sudah Dicairkan</small><strong data-testid="community-paid-payout">${idr(ledger.paidOutIdr)}</strong></div>
      <div class="studio-stat-box"><small>Total Bruto (Fee ${idr(ledger.platformFeeIdr)})</small><strong>${idr(ledger.grossIdr)}</strong></div>
    </div>
    ${ledger.availableBalanceIdr > 0
      ? `<form data-community-form="request-payout" class="studio-community-form studio-community-payout-form">
          <h5>Ajukan pencairan saldo</h5>
          <div class="rb-grid-2">
            <label class="rb-field"><span>Nominal pencairan (IDR)</span><input name="amountIdr" type="number" required min="1" max="${ledger.availableBalanceIdr}" step="1" value="${ledger.availableBalanceIdr}"></label>
            <label class="rb-field"><span>Kanal pencairan</span>
              <select name="payoutChannel">
                <option value="bank-transfer">Transfer Bank</option>
                <option value="e-wallet">E-Wallet</option>
                <option value="other">Lainnya</option>
              </select>
            </label>
          </div>
          <label class="rb-field"><span>Nama penerima</span><input name="recipientLabel" required minlength="2" maxlength="80" placeholder="Mis. Bendahara ${escapeText(active.name)}"></label>
          <label class="rb-field"><span>Tujuan rekening / e-wallet &amp; catatan konfirmasi</span><textarea name="recipientNote" required minlength="2" maxlength="240" rows="2" placeholder="Mis. BCA 1234567890 a.n. Bendahara — konfirmasi via email pemilik"></textarea></label>
          <div class="studio-community-form-actions">
            <button type="submit" class="primary">Ajukan pencairan</button>
          </div>
        </form>`
      : '<p class="studio-community-empty-copy">Belum ada saldo tersedia untuk dicairkan. Saldo bertambah otomatis setelah pembeli menyelesaikan pembayaran edisi berbayar komunitas ini.</p>'}
    ${payouts.length
      ? `<div class="studio-community-finance-list">
          <h5>Riwayat pencairan (${payouts.length})</h5>
          <ul class="studio-community-rows" aria-label="Riwayat pencairan komunitas">${payouts.map(item => `<li>
            <span>
              <strong>${idr(item.amountIdr)} · ${escapeText(item.recipientLabel)}</strong>
              <small>${escapeText(payoutChannelLabels[item.payoutChannel])} · ${escapeText(payoutStatusLabels[item.status])} · Diajukan ${escapeText(dateTime.format(item.requestedAt))} WIB</small>
              <small>${escapeText(item.recipientNote)}</small>
              ${item.transferReference ? `<small>Referensi transfer: <code>${escapeText(item.transferReference)}</code></small>` : ""}
              ${item.resolutionNote ? `<small>Catatan: ${escapeText(item.resolutionNote)}</small>` : ""}
            </span>
            <div class="studio-community-row-actions">
              <span class="studio-community-payout-pill" data-payout-state="${item.status}">${escapeText(payoutStatusLabels[item.status])}</span>
              ${item.status === "pending" ? `<button type="button" class="studio-tool studio-community-danger" data-community-action="cancel-payout" data-payout-id="${escapeText(item.payoutId)}" data-payout-amount="${item.amountIdr}">Batalkan</button>` : ""}
            </div>
          </li>`).join("")}</ul>
        </div>` : ""}
    ${earnings.length
      ? `<div class="studio-community-finance-list">
          <h5>Riwayat penjualan (${earnings.length})</h5>
          <ul class="studio-community-rows" aria-label="Riwayat penjualan komunitas">${earnings.map(entry => `<li>
            <span>
              <strong>${escapeText(entry.title)} (v${entry.version})</strong>
              <small>Order <code>${escapeText(entry.orderId)}</code> · Bruto ${idr(entry.grossAmountIdr)} · Kredit komunitas ${idr(entry.creatorShareIdr)}</small>
            </span>
          </li>`).join("")}</ul>
        </div>` : ""}
  </section>`;
}

function renderAcceptInviteForm(userEmail: string, prefillToken: string, compact: boolean, open: boolean): string {
  const emailHint = userEmail
    ? `Akun masuk saat ini: ${userEmail}. Pastikan kode undangan ditujukan ke email ini.`
    : "Masuk dengan email akun yang diundang sebelum menempelkan kode.";
  const inner = `<form data-community-form="accept" class="studio-community-accept">
    <div class="studio-community-accept-copy">
      ${compact ? "" : "<h4>Terima undangan komunitas</h4>"}
      <p class="studio-community-hint">${escapeText(emailHint)}</p>
    </div>
    <div class="studio-community-accept-row">
      <label class="rb-field"><span>Kode undangan</span><input name="token" required spellcheck="false" autocomplete="off" maxlength="43" value="${escapeText(prefillToken)}" placeholder="Tempel 43 karakter kode undangan"></label>
      <button type="submit" class="secondary">Terima undangan</button>
    </div>
  </form>`;
  if (!compact) return inner;
  return `<details class="rb-accordion studio-community-accept-disclosure" ${open ? "open" : ""}>
    <summary>Punya kode undangan komunitas lain?</summary>
    <div class="studio-community-accept-body">${inner}</div>
  </details>`;
}

export function mountStudioCommunities(
  root: HTMLElement,
  options: MountStudioCommunitiesOptions,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  let memberships = options.initial;
  let versions = options.versions;
  let communityEarnings = options.communityEarnings ?? [];
  let communityPayouts = options.communityPayouts ?? [];
  let communityLedgers = options.communityLedgers ?? [];
  let selected = options.initialSlug && memberships.some(c => c.slug === options.initialSlug)
    ? options.initialSlug
    : (memberships[0]?.slug ?? "");
  let creating = options.initialMode === "create" && !memberships.some(community => community.role === "owner");
  let activeTab: CommunityTab = options.initialTab ?? "drafts";
  let managed: ManagedCommunity | undefined;
  let busy = false;
  let loading = false;
  let profileDirty = false;
  let slugManual = false;
  let stagedMedia: Partial<Record<CommunityMediaSlot, PreparedCommunityImage | null>> = {};
  let prefillInviteToken = options.initialInviteToken ?? "";
  let inviteDisclosureOpen = Boolean(prefillInviteToken) || options.initialMode === "invite";
  let newInvite: { id: string; token: string; email: string; role: CommunityRole } | undefined;
  let notice = prefillInviteToken ? "Kode undangan dari tautan sudah diisi. Periksa email akun lalu klik Terima undangan." : "";
  let errored = false;
  let activeDialog: HTMLDialogElement | null = null;

  function closeConfirmDialog() {
    const dialog = activeDialog;
    activeDialog = null;
    if (dialog?.open) dialog.close();
    dialog?.remove();
  }

  signal.addEventListener("abort", closeConfirmDialog);

  function openConfirmDialog(config: {
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
    trigger?: HTMLElement | null;
  }) {
    closeConfirmDialog();
    const dialog = document.createElement("dialog");
    dialog.className = "studio-modal studio-community-dialog";
    dialog.setAttribute("aria-labelledby", "community-confirm-title");
    dialog.innerHTML = `<h3 id="community-confirm-title">${escapeText(config.title)}</h3>
      <p>${escapeText(config.message)}</p>
      <div class="studio-community-dialog-actions">
        <button type="button" class="secondary" data-dialog-cancel>Batal</button>
        <button type="button" class="studio-danger-btn" data-dialog-confirm>${escapeText(config.confirmLabel)}</button>
      </div>`;
    activeDialog = dialog;
    root.append(dialog);
    const restoreFocus = () => {
      if (activeDialog === dialog) activeDialog = null;
      dialog.remove();
      if (config.trigger?.isConnected) config.trigger.focus();
    };
    dialog.addEventListener("close", restoreFocus, { once: true });
    dialog.querySelector("[data-dialog-cancel]")?.addEventListener("click", () => dialog.close());
    dialog.querySelector("[data-dialog-confirm]")?.addEventListener("click", () => {
      dialog.close();
      config.onConfirm();
    });
    dialog.showModal();
  }

  function showNotice(message: string, error = false) {
    notice = message;
    errored = error;
    const region = root.querySelector<HTMLElement>("[data-community-status]");
    if (region) {
      region.textContent = message;
      region.dataset.error = String(error);
    }
  }

  function setDirty(next: boolean) {
    profileDirty = next;
    const badge = root.querySelector<HTMLElement>("[data-community-dirty]");
    if (badge) badge.hidden = !next;
    const navDot = root.querySelector<HTMLElement>("[data-community-nav-dirty]");
    if (navDot) navDot.hidden = !next;
  }

  function guardDirty(onProceed: () => void, trigger?: HTMLElement | null) {
    if (!profileDirty) {
      onProceed();
      return;
    }
    openConfirmDialog({
      title: "Buang perubahan profil?",
      message: "Perubahan pada profil komunitas belum disimpan. Lanjutkan tanpa menyimpan?",
      confirmLabel: "Buang perubahan",
      trigger,
      onConfirm: () => {
        profileDirty = false;
        stagedMedia = {};
        onProceed();
      },
    });
  }

  function draftsFor(slug: string): StudioLibraryRecord[] {
    return versions.filter(record => !record.isOfficial && record.communitySlug === slug);
  }

  function earningsFor(slug: string): StudioEarningsRecord[] {
    return communityEarnings.filter(entry => entry.communitySlug === slug);
  }

  function payoutsFor(slug: string): CommunityPayoutRequest[] {
    return communityPayouts.filter(entry => entry.communitySlug === slug);
  }

  function ledgerFor(slug: string): CommunityLedgerSummary {
    const existing = communityLedgers.find(item => item.communitySlug === slug);
    if (existing) return existing;
    const slugEarnings = earningsFor(slug);
    const slugPayouts = payoutsFor(slug);
    const grossIdr = slugEarnings.reduce((sum, entry) => sum + entry.grossAmountIdr, 0);
    const platformFeeIdr = slugEarnings.reduce((sum, entry) => sum + (entry.platformFeeIdr ?? (entry.grossAmountIdr - entry.creatorShareIdr)), 0);
    const totalCreditIdr = slugEarnings.reduce((sum, entry) => sum + entry.creatorShareIdr, 0);
    const pendingPayoutIdr = slugPayouts.filter(item => item.status === "pending").reduce((sum, item) => sum + item.amountIdr, 0);
    const paidOutIdr = slugPayouts.filter(item => item.status === "paid").reduce((sum, item) => sum + item.amountIdr, 0);
    return {
      communitySlug: slug,
      grossIdr,
      platformFeeIdr,
      totalCreditIdr,
      pendingPayoutIdr,
      paidOutIdr,
      availableBalanceIdr: Math.max(0, totalCreditIdr - pendingPayoutIdr - paidOutIdr),
    };
  }

  function syncTabState() {
    const workspace = root.querySelector<HTMLElement>("[data-community-workspace]");
    if (workspace) workspace.dataset.activeTab = activeTab;
    root.querySelectorAll<HTMLButtonElement>("button[data-community-tab]").forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.communityTab === activeTab));
    });
  }

  function effectiveMediaSrc(form: HTMLFormElement, slot: CommunityMediaSlot): string {
    const staged = stagedMedia[slot];
    if (staged === null) return "";
    if (staged) return staged.dataUrl;
    const inputName = slot === "logo" ? "logoUrl" : "bannerUrl";
    const urlInput = form.querySelector<HTMLInputElement>(`input[name="${inputName}"]`);
    const typed = urlInput?.value.trim() ?? "";
    if (typed) return typed;
    return slot === "logo"
      ? (form.dataset.initialManagedLogo ?? "")
      : (form.dataset.initialManagedBanner ?? "");
  }

  function syncMediaSlotUi(form: HTMLFormElement, slot: CommunityMediaSlot) {
    const previewHost = form.querySelector<HTMLElement>(`[data-media-preview="${slot}"]`);
    const metaEl = form.querySelector<HTMLElement>(`[data-media-meta="${slot}"]`);
    const btnLabel = form.querySelector<HTMLElement>(`[data-media-btn-label="${slot}"]`);
    const removeBtn = form.querySelector<HTMLButtonElement>(`button[data-community-action="remove-media"][data-media-slot="${slot}"]`);
    const nameVal = form.querySelector<HTMLInputElement>('input[name="name"]')?.value ?? "";
    const src = effectiveMediaSrc(form, slot);
    const staged = stagedMedia[slot];

    if (previewHost) {
      previewHost.innerHTML = slot === "logo"
        ? renderAvatarContent(src, nameVal, 64)
        : renderBannerContent(src);
    }
    if (removeBtn) removeBtn.hidden = !src;
    if (btnLabel) {
      btnLabel.textContent = slot === "logo"
        ? (src ? "Ganti foto" : "Pilih gambar")
        : (src ? "Ganti banner" : "Pilih banner");
    }
    if (metaEl) {
      if (staged) {
        metaEl.textContent = `Siap disimpan · ${staged.filename} (${formatImageSizeKb(staged.byteLength)})`;
      } else if (staged === null) {
        metaEl.textContent = slot === "logo"
          ? "Foto akan dihapus saat disimpan."
          : "Banner akan dihapus saat disimpan.";
      } else if (src && isManagedMediaUrl(src)) {
        metaEl.textContent = slot === "logo"
          ? "Gambar terpasang · PNG, JPG, WebP maks. 2 MB"
          : "Banner terpasang · rasio lebar disarankan";
      } else if (src) {
        metaEl.textContent = "Memakai tautan eksternal · dapat diganti unggahan";
      } else {
        metaEl.textContent = slot === "logo"
          ? "PNG, JPG, atau WebP · maks. 2 MB"
          : "Opsional · PNG, JPG, atau WebP maks. 2 MB";
      }
    }
  }

  function render() {
    if (signal.aborted) return;
    closeConfirmDialog();
    profileDirty = false;
    slugManual = false;
    stagedMedia = {};
    const active = memberships.find(community => community.slug === selected);
    const activeDrafts = active ? draftsFor(active.slug) : [];
    const hasCommunities = memberships.length > 0;
    const hasOwnedCommunity = memberships.some(community => community.role === "owner");

    if (creating) {
      root.innerHTML = `<section class="rb-card studio-community">
        <p class="studio-community-status" data-community-status data-error="${errored}" role="status">${escapeText(notice)}</p>
        ${options.creatingGame ? `<form data-community-form="create" class="studio-community-form" novalidate>
          <h4>Buat komunitas</h4>
          ${renderNewCommunityFields()}
          <p class="studio-community-hint">Profil komunitas dimulai sebagai privat. Anda dapat melengkapi profil dari tab Profil.</p>
          <div class="studio-community-form-actions">
            <button type="submit" class="primary">Simpan komunitas</button>
          </div>
        </form>` : profileForm(undefined, { canCancel: hasCommunities })}
      </section>`;
      return;
    }

    if (!hasCommunities) {
      root.innerHTML = `<section class="rb-card studio-community">
        <div class="studio-library-heading">
          <div>
            <h3>Profil Komunitas</h3>
            <p class="studio-community-lead">Identitas penerbit publik di katalog, ruang Uji Lapangan, dan pengelolaan draf komunitas secara bergantian.</p>
          </div>
        </div>
        <p class="studio-community-status" data-community-status data-error="${errored}" role="status">${escapeText(notice)}</p>
        <div class="studio-community-onboarding" data-testid="community-onboarding">
          <div class="studio-community-value-card">
            <h4>Apa fungsi Profil Komunitas?</h4>
            <ul>
              <li><strong>Identitas penerbit publik:</strong> halaman tetap <code>/komunitas/nama-anda</code> dan tautan penerbit di katalog untuk edisi terbit.</li>
              <li><strong>Uji Lapangan &amp; analitik privat:</strong> buka ruang uji GPS, kumpulkan survei peserta, dan bandingkan iterasi draf komunitas.</li>
              <li><strong>Kelola bersama secara bergantian:</strong> Pemilik mengatur profil, harga edisi gratis atau berbayar (Hide &amp; Seek dan Claim the City), pencairan saldo, &amp; pengajuan terbit; Penyunting membantu menyunting draf bergantian.</li>
            </ul>
            <button type="button" class="primary" data-community-action="create">Buat komunitas</button>
          </div>
          <div class="studio-community-join-card">
            ${renderAcceptInviteForm(options.userEmail, prefillInviteToken, false, true)}
          </div>
        </div>
      </section>`;
      return;
    }

    if (!active) {
      root.innerHTML = `<section class="rb-card studio-community">
        <p class="studio-community-status" data-community-status data-error="${errored}" role="status">${escapeText(notice)}</p>
      </section>`;
      return;
    }

    const publicUrl = `/komunitas/${encodeURIComponent(active.slug)}`;
    const activeLedger = active.role === "owner" ? ledgerFor(active.slug) : undefined;
    const activeEarnings = active.role === "owner" ? earningsFor(active.slug) : [];
    const activePayouts = active.role === "owner" ? payoutsFor(active.slug) : [];

    let navMarkup = "";
    let mainMarkup = "";
    if (loading) {
      mainMarkup = '<p role="status" class="studio-community-loading">Memuat pengaturan komunitas…</p>';
    } else if (active.role === "owner" && managed && activeLedger) {
      navMarkup = `<nav class="studio-community-nav studio-section-tabs" aria-label="Bagian komunitas">
        <button type="button" data-community-tab="drafts" aria-pressed="${activeTab === "drafts"}">
          <span class="studio-community-nav-label">Draf</span>
          <span class="studio-community-nav-count" data-community-drafts-count>${activeDrafts.length}</span>
        </button>
        <button type="button" data-community-tab="profile" aria-pressed="${activeTab === "profile"}">
          <span class="studio-community-nav-label">Profil</span>
          <span class="studio-community-nav-dot" data-community-nav-dirty hidden aria-label="Perubahan belum disimpan"></span>
        </button>
        <button type="button" data-community-tab="members" aria-pressed="${activeTab === "members"}">
          <span class="studio-community-nav-label">Tim</span>
          <span class="studio-community-nav-count" data-community-members-count>${managed.members.length}</span>
        </button>
        <button type="button" data-community-tab="finance" aria-pressed="${activeTab === "finance"}">
          <span class="studio-community-nav-label">Saldo</span>
          <span class="studio-community-nav-balance" data-community-nav-balance ${activeLedger.availableBalanceIdr > 0 ? "" : "hidden"}>${activeLedger.availableBalanceIdr > 0 ? idr(activeLedger.availableBalanceIdr) : ""}</span>
        </button>
      </nav>`;
      mainMarkup = `<div class="studio-community-workspace" data-community-workspace data-active-tab="${activeTab}">
        <div class="studio-community-panel" data-community-panel="drafts">
          ${renderCommunityDrafts(active, activeDrafts)}
        </div>
        <div class="studio-community-panel" data-community-panel="profile">
          ${profileForm(managed.community)}
        </div>
        <div class="studio-community-panel" data-community-panel="members">
          ${manageMemberships(managed, options.userId, newInvite)}
        </div>
        <div class="studio-community-panel" data-community-panel="finance">
          ${renderCommunityFinance(active, activeLedger, activeEarnings, activePayouts)}
        </div>
      </div>`;
    } else if (active.role === "owner") {
      mainMarkup = `${renderCommunityDrafts(active, activeDrafts)}
        <div class="studio-community-retry">
          <button type="button" class="secondary" data-community-action="retry-load">Muat ulang pengaturan</button>
        </div>`;
    } else {
      mainMarkup = renderEditorOverview(active, activeDrafts);
    }

    const switcherMarkup = memberships.length > 1
      ? `<div class="studio-community-switcher">
          <span class="studio-community-meta-label">Komunitas saya (${memberships.length})</span>
          <ul class="studio-community-choices" aria-label="Komunitas saya">${memberships.map(community => `<li>
            <button type="button" class="studio-tool" data-community-action="select" data-slug="${escapeText(community.slug)}" aria-pressed="${selected === community.slug}">
              <strong>${escapeText(community.name)}</strong><small>${roles[community.role]} · ${community.isPublic ? "Publik" : "Privat"}</small>
            </button>
          </li>`).join("")}</ul>
        </div>`
      : "";

    root.innerHTML = `<section class="rb-card studio-community studio-community-managed">
      <div class="studio-community-shell">
        <aside class="studio-community-sidebar" aria-label="Navigasi komunitas">
          <div class="studio-community-identity">
            <div class="studio-community-avatar" aria-hidden="true">
              ${renderAvatarContent(active.logoUrl, active.name, 44)}
            </div>
            <div class="studio-community-identity-copy">
              <h3 class="studio-community-name">${escapeText(active.name)}</h3>
              <div class="studio-community-badges">
                <span class="studio-community-role-pill">${roles[active.role]}</span>
                <span class="studio-community-vis-pill" data-public="${active.isPublic}">${active.isPublic ? "Publik" : "Privat"}</span>
              </div>
            </div>
            <p class="studio-community-slug-line"><code>/komunitas/${escapeText(active.slug)}</code></p>
          </div>
          ${active.isPublic ? `<a class="studio-community-public" href="${publicUrl}">Lihat profil publik <span aria-hidden="true">↗</span></a>` : ""}
          ${switcherMarkup}
          ${navMarkup}
        </aside>

        <div class="studio-community-main">
          <p class="studio-community-status" data-community-status data-error="${errored}" role="status">${escapeText(notice)}</p>
          ${mainMarkup}
        </div>

        <div class="studio-community-footer">
          ${!hasOwnedCommunity ? '<button type="button" class="secondary studio-community-create-btn" data-community-action="create">Buat komunitas</button>' : ""}
          ${renderAcceptInviteForm(options.userEmail, prefillInviteToken, true, inviteDisclosureOpen)}
        </div>
      </div>
    </section>`;
  }

  async function openCommunity(slug: string) {
    if (selected !== slug) newInvite = undefined;
    selected = slug;
    creating = false;
    managed = undefined;
    if (!memberships.some(community => community.slug === slug && community.role === "owner")) {
      render();
      return;
    }
    loading = true;
    render();
    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(slug)}?manage=1`, { signal });
      if (!response.ok) throw new Error("manage");
      managed = await response.json() as ManagedCommunity;
    } catch {
      if (!signal.aborted) showNotice("Pengaturan belum bisa dimuat. Pilih komunitas atau muat ulang untuk mencoba lagi.", true);
    } finally {
      loading = false;
      render();
    }
  }

  async function refreshLibrarySnapshot() {
    try {
      const refreshed = await options.onRefreshLibrary();
      if (signal.aborted) return;
      versions = refreshed.versions;
      if (refreshed.communities.length || memberships.length === 0) {
        memberships = refreshed.communities;
      }
      if (refreshed.communityEarnings) communityEarnings = refreshed.communityEarnings;
      if (refreshed.communityPayouts) communityPayouts = refreshed.communityPayouts;
      if (refreshed.communityLedgers) communityLedgers = refreshed.communityLedgers;
    } catch {
      // Keep current in-memory library if refresh fails.
    }
  }

  async function change(body: Record<string, unknown>, trigger?: HTMLElement | null) {
    if (busy || loading) return;
    busy = true;
    root.setAttribute("aria-busy", "true");
    const controls = root.querySelectorAll<HTMLButtonElement>("button:enabled");
    const forms = root.querySelectorAll<HTMLFormElement>("form");
    controls.forEach(button => { button.disabled = true; });
    forms.forEach(form => { form.inert = true; });
    showNotice("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
      const result = await response.json().catch(() => ({})) as {
        error?: string;
        community?: StudioCommunity;
        invite?: CommunityInvitation & { token: string };
        revokedInvites?: string[];
      };
      if (signal.aborted) return;
      if (!response.ok) {
        showNotice(errors[result.error ?? ""] ?? "Perubahan belum tersimpan. Coba lagi.", true);
        return;
      }
      if (result.community) {
        const community = result.community;
        memberships = [...memberships.filter(item => item.slug !== community.slug), community];
        options.onMemberships(memberships);
        if ((body.type === "create" || body.type === "accept") && community.role === "owner" &&
            options.onOwnedCommunityReady?.(community.slug)) return;
        if (body.type === "accept") {
          prefillInviteToken = "";
          inviteDisclosureOpen = false;
          await refreshLibrarySnapshot();
          showNotice(`Bergabung dengan ${community.name} sebagai ${roles[community.role]}.`);
          activeTab = "drafts";
          await openCommunity(community.slug);
        } else if (body.type === "update" && managed?.community.slug === community.slug) {
          managed.community = community;
          showNotice("Profil komunitas tersimpan.");
          render();
        } else {
          showNotice("Komunitas dibuat. Profil dan ruang Uji Lapangan siap digunakan.");
          activeTab = "drafts";
          await openCommunity(community.slug);
        }
      } else if (body.type === "revoke-member" && body.userId === options.userId) {
        memberships = memberships.filter(item => item.slug !== selected);
        options.onMemberships(memberships);
        newInvite = undefined;
        await refreshLibrarySnapshot();
        showNotice("Anda telah keluar dari komunitas.");
        await openCommunity(memberships[0]?.slug ?? "");
      } else if (managed) {
        if (result.invite) {
          const { token, ...pendingInvite } = result.invite;
          newInvite = { id: pendingInvite.id, token, email: pendingInvite.email, role: pendingInvite.role };
          managed.invites = [pendingInvite, ...managed.invites.filter(item => item.email !== pendingInvite.email)];
        } else {
          const revoked = new Set<unknown>(result.revokedInvites);
          revoked.add(body.inviteId);
          managed.invites = managed.invites.filter(item => !revoked.has(item.id));
          managed.members = managed.members.filter(member => member.userId !== body.userId);
          if (newInvite && revoked.has(newInvite.id)) newInvite = undefined;
        }
        showNotice(result.invite ? `Tautan & kode undangan siap dibagikan ke ${result.invite.email}.` : "Akses dicabut.");
        const membersPanel = root.querySelector(".studio-community-members");
        if (membersPanel) membersPanel.outerHTML = manageMemberships(managed, options.userId, newInvite);
        const memberCount = root.querySelector<HTMLElement>("[data-community-members-count]");
        if (memberCount) memberCount.textContent = String(managed.members.length);
      }
      if (!signal.aborted) {
        if (result.invite) {
          root.querySelector<HTMLElement>(".studio-community-code input")?.focus();
        } else if (trigger?.isConnected) {
          trigger.focus();
        } else {
          root.querySelector<HTMLElement>("[aria-pressed='true']")?.focus();
        }
      }
    } catch {
      if (!signal.aborted) showNotice("Koneksi terganggu. Coba lagi.", true);
    } finally {
      root.removeAttribute("aria-busy");
      controls.forEach(button => { button.disabled = false; });
      forms.forEach(form => { form.inert = false; });
      busy = false;
    }
  }

  function updateLivePreview(form: HTMLFormElement) {
    const host = form.querySelector<HTMLElement>("[data-community-preview]");
    if (!host) return;
    const fields = new FormData(form);
    host.innerHTML = renderPublicPreviewMarkup({
      name: String(fields.get("name") ?? ""),
      slug: String(fields.get("slug") ?? selected),
      description: String(fields.get("description") ?? ""),
      website: String(fields.get("website") ?? ""),
      instagram: String(fields.get("instagram") ?? ""),
      logoUrl: effectiveMediaSrc(form, "logo"),
      bannerUrl: effectiveMediaSrc(form, "banner"),
    });
  }

  function validateProfileForm(form: HTMLFormElement): Record<string, unknown> | null {
    const fields = new FormData(form);
    const name = String(fields.get("name") ?? "").trim();
    const slug = String(fields.get("slug") ?? selected).trim();
    const description = String(fields.get("description") ?? "").trim();
    if (!name) {
      showNotice("Isi nama komunitas terlebih dahulu.", true);
      form.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
      return null;
    }
    if (!slug || slug.length > 48 || !slugPattern.test(slug)) {
      showNotice("Slug hanya boleh memakai huruf kecil, angka, dan tanda hubung (maks. 48 karakter).", true);
      form.querySelector<HTMLInputElement>('input[name="slug"]')?.focus();
      return null;
    }

    const websiteParsed = normalizeOptionalUrl(String(fields.get("website") ?? ""));
    if (!websiteParsed.ok) {
      showNotice("Situs web harus memakai tautan HTTPS yang valid (https://...).", true);
      form.querySelector<HTMLInputElement>('input[name="website"]')?.focus();
      return null;
    }
    const instagramParsed = normalizeOptionalUrl(String(fields.get("instagram") ?? ""), { instagram: true });
    if (!instagramParsed.ok) {
      showNotice("Tautan Instagram harus memakai https://instagram.com/... atau @namaakun.", true);
      form.querySelector<HTMLInputElement>('input[name="instagram"]')?.focus();
      return null;
    }

    const mediaPayload: Record<string, string> = {};
    const slots: Array<{ slot: CommunityMediaSlot; urlKey: "logoUrl" | "bannerUrl"; uploadKey: "logoUpload" | "bannerUpload"; label: string }> = [
      { slot: "logo", urlKey: "logoUrl", uploadKey: "logoUpload", label: "Tautan logo" },
      { slot: "banner", urlKey: "bannerUrl", uploadKey: "bannerUpload", label: "Tautan banner" },
    ];
    for (const item of slots) {
      const staged = stagedMedia[item.slot];
      if (staged) {
        mediaPayload[item.urlKey] = "";
        mediaPayload[item.uploadKey] = staged.base64;
      } else if (staged === null) {
        mediaPayload[item.urlKey] = "";
      } else {
        const typed = String(fields.get(item.urlKey) ?? "").trim();
        if (typed) {
          const parsed = normalizeOptionalUrl(typed, { slug, slot: item.slot });
          if (!parsed.ok) {
            const mediaDetails = form.querySelector<HTMLDetailsElement>(".studio-community-media");
            if (mediaDetails) mediaDetails.open = true;
            showNotice(`${item.label} harus memakai tautan HTTPS yang valid (https://...).`, true);
            form.querySelector<HTMLInputElement>(`input[name="${item.urlKey}"]`)?.focus();
            return null;
          }
          mediaPayload[item.urlKey] = parsed.value;
        } else {
          const managedFallback = item.slot === "logo"
            ? (form.dataset.initialManagedLogo ?? "")
            : (form.dataset.initialManagedBanner ?? "");
          mediaPayload[item.urlKey] = managedFallback;
        }
      }
    }

    return {
      slug,
      name,
      description,
      website: websiteParsed.value,
      instagram: instagramParsed.value,
      ...mediaPayload,
      isPublic: fields.has("isPublic"),
    };
  }

  async function handleFileAttachment(input: HTMLInputElement) {
    const slot = input.dataset.communityFile === "banner" ? "banner" : "logo";
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const form = input.closest<HTMLFormElement>('form[data-community-form="create"], form[data-community-form="update"]');
    if (!form) return;
    const metaEl = form.querySelector<HTMLElement>(`[data-media-meta="${slot}"]`);
    if (metaEl) metaEl.textContent = "Memproses gambar…";
    showNotice("");
    try {
      const prepared = await prepareCommunityImageFile(file, slot);
      if (signal.aborted || !form.isConnected) return;
      stagedMedia[slot] = prepared;
      const urlInput = form.querySelector<HTMLInputElement>(`input[name="${slot === "logo" ? "logoUrl" : "bannerUrl"}"]`);
      if (urlInput) urlInput.value = "";
      if (form.dataset.communityForm === "update") setDirty(true);
      syncMediaSlotUi(form, slot);
      updateLivePreview(form);
    } catch (error) {
      if (signal.aborted || !form.isConnected) return;
      syncMediaSlotUi(form, slot);
      const message = error instanceof CommunityImagePrepareError
        ? error.message
        : "Gambar belum bisa diproses. Gunakan PNG, JPG, atau WebP.";
      showNotice(message, true);
    }
  }

  root.addEventListener("input", event => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return;
    if (target.matches("[data-community-role-select]")) {
      const help = root.querySelector<HTMLElement>("[data-community-role-help]");
      const role = target.value === "owner" ? "owner" : "editor";
      if (help) help.textContent = roleDescriptions[role];
      return;
    }
    const form = target.closest<HTMLFormElement>('form[data-community-form="create"], form[data-community-form="update"]');
    if (!form) return;
    if (form.dataset.communityForm === "update") setDirty(true);
    if (target.name === "logoUrl" || target.name === "bannerUrl") {
      const slot: CommunityMediaSlot = target.name === "logoUrl" ? "logo" : "banner";
      stagedMedia[slot] = undefined;
      syncMediaSlotUi(form, slot);
    }
    if (target.name === "name" && !effectiveMediaSrc(form, "logo")) {
      syncMediaSlotUi(form, "logo");
    }
    if (form.dataset.communityForm === "create") {
      const slugInput = form.querySelector<HTMLInputElement>('input[name="slug"]');
      const slugPreview = form.querySelector<HTMLElement>("[data-community-slug-preview]");
      if (target.name === "name" && slugInput && !slugManual) {
        slugInput.value = slugifyCommunityName(target.value);
      } else if (target.name === "slug") {
        slugManual = Boolean(target.value.trim());
      }
      if (slugPreview && slugInput) {
        slugPreview.textContent = `/komunitas/${slugInput.value.trim() || "alamat-komunitas"}`;
      }
    }
    updateLivePreview(form);
  }, { signal });

  root.addEventListener("change", event => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    if (target instanceof HTMLInputElement && target.type === "file" && target.dataset.communityFile) {
      void handleFileAttachment(target);
      return;
    }
    if (target.matches("[data-community-role-select]")) {
      const help = root.querySelector<HTMLElement>("[data-community-role-help]");
      const role = target.value === "owner" ? "owner" : "editor";
      if (help) help.textContent = roleDescriptions[role];
      return;
    }
    const form = target.closest<HTMLFormElement>('form[data-community-form="update"]');
    if (form) {
      setDirty(true);
      updateLivePreview(form);
    }
  }, { signal });

  async function mutateDraft(
    actionType: "delete-draft" | "archive-version" | "unarchive-version",
    record: StudioLibraryRecord,
    trigger?: HTMLElement | null,
  ) {
    if (busy || loading) return;
    busy = true;
    root.setAttribute("aria-busy", "true");
    const controls = root.querySelectorAll<HTMLButtonElement>("button:enabled");
    const forms = root.querySelectorAll<HTMLFormElement>("form");
    controls.forEach(button => { button.disabled = true; });
    forms.forEach(form => { form.inert = true; });
    showNotice("");
    try {
      const res = await fetch(draftEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: actionType, packId: record.packId, version: record.version }),
        signal,
      });
      const result = await res.json().catch(() => ({})) as {
        ok?: boolean;
        error?: string;
        record?: StudioLibraryRecord;
      };
      if (signal.aborted) return;
      if (!res.ok || !result.ok) {
        showNotice(draftLifecycleErrors[result.error ?? ""] ?? "Tindakan pada edisi belum bisa diproses. Coba lagi.", true);
        return;
      }
      if (actionType === "delete-draft") {
        versions = versions.filter(item => !(item.packId === record.packId && item.version === record.version));
        showNotice(`Draf ${record.pack.meta.title} (v${record.version}) dihapus.`);
      } else if (result.record) {
        versions = versions.map(item =>
          item.packId === record.packId && item.version === record.version ? result.record! : item,
        );
        showNotice(
          actionType === "archive-version"
            ? `${record.pack.meta.title} (v${record.version}) diarsipkan dari katalog publik.`
            : `${record.pack.meta.title} (v${record.version}) aktif kembali di katalog publik.`,
        );
      }
      options.onVersions?.(versions);
      const active = memberships.find(community => community.slug === selected);
      if (active) {
        const nextDrafts = draftsFor(active.slug);
        const draftsPanel = root.querySelector<HTMLElement>('[data-community-panel="drafts"]');
        if (draftsPanel) draftsPanel.innerHTML = renderCommunityDrafts(active, nextDrafts);
        const draftCount = root.querySelector<HTMLElement>("[data-community-drafts-count]");
        if (draftCount) draftCount.textContent = String(nextDrafts.length);
      }
      if (!signal.aborted) {
        if (trigger?.isConnected) trigger.focus();
        else root.querySelector<HTMLElement>('[data-community-panel="drafts"] button')?.focus();
      }
    } catch {
      if (!signal.aborted) showNotice("Koneksi terganggu. Coba lagi.", true);
    } finally {
      root.removeAttribute("aria-busy");
      controls.forEach(button => { button.disabled = false; });
      forms.forEach(form => { form.inert = false; });
      busy = false;
    }
  }

  async function submitPayoutAction(
    body: Record<string, unknown>,
    successMessage: string,
    trigger?: HTMLElement | null,
  ) {
    if (busy || loading) return;
    busy = true;
    root.setAttribute("aria-busy", "true");
    const controls = root.querySelectorAll<HTMLButtonElement>("button:enabled");
    const forms = root.querySelectorAll<HTMLFormElement>("form");
    controls.forEach(button => { button.disabled = true; });
    forms.forEach(form => { form.inert = true; });
    showNotice("");
    try {
      const res = await fetch(payoutEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
      const result = await res.json().catch(() => ({})) as {
        ok?: boolean;
        error?: string;
        payout?: CommunityPayoutRequest;
        ledger?: CommunityLedgerSummary;
      };
      if (signal.aborted) return;
      if (!res.ok || !result.payout) {
        showNotice(payoutErrors[result.error ?? ""] ?? "Pengajuan pencairan belum bisa diproses. Coba lagi.", true);
        return;
      }
      communityPayouts = [result.payout, ...communityPayouts.filter(item => item.payoutId !== result.payout!.payoutId)];
      if (result.ledger) {
        communityLedgers = [...communityLedgers.filter(item => item.communitySlug !== result.ledger!.communitySlug), result.ledger];
      }
      options.onPayoutState?.({ payouts: communityPayouts, ledgers: communityLedgers });
      showNotice(successMessage);
      const active = memberships.find(community => community.slug === selected);
      const financePanel = root.querySelector<HTMLElement>('[data-community-panel="finance"]');
      if (active && financePanel) {
        const nextLedger = ledgerFor(active.slug);
        financePanel.innerHTML = renderCommunityFinance(active, nextLedger, earningsFor(active.slug), payoutsFor(active.slug));
        const navBalance = root.querySelector<HTMLElement>("[data-community-nav-balance]");
        if (navBalance) {
          navBalance.hidden = nextLedger.availableBalanceIdr <= 0;
          navBalance.textContent = nextLedger.availableBalanceIdr > 0 ? idr(nextLedger.availableBalanceIdr) : "";
        }
      }
      if (!signal.aborted && trigger?.isConnected) trigger.focus();
    } catch {
      if (!signal.aborted) showNotice("Koneksi terganggu. Coba lagi.", true);
    } finally {
      root.removeAttribute("aria-busy");
      controls.forEach(button => { button.disabled = false; });
      forms.forEach(form => { form.inert = false; });
      busy = false;
    }
  }

  root.addEventListener("submit", event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.dataset.communityForm) return;
    event.preventDefault();
    const type = form.dataset.communityForm;
    if (type === "create" || type === "update") {
      const payload = validateProfileForm(form);
      if (!payload) return;
      void change({ type, ...payload });
      return;
    }
    if (type === "accept") {
      const tokenInput = form.querySelector<HTMLInputElement>('input[name="token"]');
      const token = tokenInput?.value.trim() ?? "";
      if (!token) {
        showNotice("Masukkan kode undangan terlebih dahulu.", true);
        tokenInput?.focus();
        return;
      }
      void change({ type: "accept", token });
      return;
    }
    if (type === "invite") {
      const fields = new FormData(form);
      const email = String(fields.get("email") ?? "").trim();
      const role = fields.get("role") === "owner" ? "owner" : "editor";
      if (!email || !form.reportValidity()) return;
      void change({ type: "invite", slug: selected, email, role });
      return;
    }
    if (type === "request-payout") {
      if (!form.reportValidity()) return;
      const fields = new FormData(form);
      const amountIdr = Number(fields.get("amountIdr") ?? 0);
      const recipientLabel = String(fields.get("recipientLabel") ?? "").trim();
      const payoutChannel = String(fields.get("payoutChannel") ?? "bank-transfer");
      const recipientNote = String(fields.get("recipientNote") ?? "").trim();
      void submitPayoutAction(
        { type: "request", communitySlug: selected, amountIdr, recipientLabel, payoutChannel, recipientNote },
        `Pengajuan pencairan ${idr(amountIdr)} terkirim ke antrean akun resmi/admin.`,
      );
    }
  }, { signal });

  function copyText(value: string, successMessage: string, fallbackSelector?: string) {
    void navigator.clipboard.writeText(value).then(() => showNotice(successMessage), () => {
      const field = fallbackSelector ? root.querySelector<HTMLInputElement>(fallbackSelector) : null;
      field?.focus();
      field?.select();
      showNotice("Salin teks yang dipilih secara manual.");
    });
  }

  root.addEventListener("click", event => {
    const tabBtn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button[data-community-tab]");
    if (tabBtn && !busy && !loading) {
      const nextTab = tabBtn.dataset.communityTab;
      if (nextTab === "drafts" || nextTab === "profile" || nextTab === "members" || nextTab === "finance") {
        activeTab = nextTab;
        syncTabState();
      }
      return;
    }

    const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button[data-community-action]");
    if (!button || busy || loading) return;
    const action = button.dataset.communityAction;

    if (action === "create") {
      if (memberships.some(community => community.role === "owner")) return;
      guardDirty(() => {
        newInvite = undefined;
        showNotice("");
        creating = true;
        render();
        root.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
      }, button);
    } else if (action === "cancel-create") {
      creating = false;
      showNotice("");
      render();
      root.querySelector<HTMLElement>("[aria-pressed='true']")?.focus();
    } else if (action === "remove-media") {
      const slot: CommunityMediaSlot = button.dataset.mediaSlot === "banner" ? "banner" : "logo";
      const form = button.closest<HTMLFormElement>('form[data-community-form="create"], form[data-community-form="update"]');
      if (!form) return;
      stagedMedia[slot] = null;
      const urlInput = form.querySelector<HTMLInputElement>(`input[name="${slot === "logo" ? "logoUrl" : "bannerUrl"}"]`);
      if (urlInput) urlInput.value = "";
      const fileInput = form.querySelector<HTMLInputElement>(`input[data-community-file="${slot}"]`);
      if (fileInput) fileInput.value = "";
      if (form.dataset.communityForm === "update") setDirty(true);
      syncMediaSlotUi(form, slot);
      updateLivePreview(form);
    } else if (action === "select" && button.dataset.slug) {
      const targetSlug = button.dataset.slug;
      if (!creating && targetSlug === selected) return;
      guardDirty(() => {
        newInvite = undefined;
        showNotice("");
        activeTab = "drafts";
        void openCommunity(targetSlug).then(() => {
          if (!signal.aborted) root.querySelector<HTMLElement>("[aria-pressed='true']")?.focus();
        });
      }, button);
    } else if (action === "retry-load" && selected) {
      void openCommunity(selected);
    } else if (action === "open-draft" && button.dataset.draftKey) {
      const draft = versions.find(item => `${item.packId}@${item.version}` === button.dataset.draftKey);
      if (draft) options.onOpenDraft(draft);
    } else if (action === "delete-draft" && button.dataset.draftKey) {
      const draft = versions.find(item => `${item.packId}@${item.version}` === button.dataset.draftKey);
      if (!draft) return;
      openConfirmDialog({
        title: "Hapus draf permanen?",
        message: `Draf ${draft.pack.meta.title} (v${draft.version}) dan ruang uji draf aktifnya akan dihapus permanen.`,
        confirmLabel: "Hapus permanen",
        trigger: button,
        onConfirm: () => void mutateDraft("delete-draft", draft, button),
      });
    } else if (action === "archive-draft" && button.dataset.draftKey) {
      const draft = versions.find(item => `${item.packId}@${item.version}` === button.dataset.draftKey);
      if (!draft) return;
      openConfirmDialog({
        title: "Arsipkan edisi ini?",
        message: `${draft.pack.meta.title} (v${draft.version}) disembunyikan dari katalog publik dan halaman komunitas. Pembelian baru dihentikan, tetapi pembeli lama tetap dapat memainkannya kembali. Anda dapat mengaktifkannya kembali kapan saja.`,
        confirmLabel: "Ya, arsipkan",
        trigger: button,
        onConfirm: () => void mutateDraft("archive-version", draft, button),
      });
    } else if (action === "unarchive-draft" && button.dataset.draftKey) {
      const draft = versions.find(item => `${item.packId}@${item.version}` === button.dataset.draftKey);
      if (draft) void mutateDraft("unarchive-version", draft, button);
    } else if (action === "create-draft" && button.dataset.slug) {
      guardDirty(() => options.onCreateDraft(button.dataset.slug!), button);
    } else if (action === "copy" && newInvite) {
      copyText(newInvite.token, "Kode undangan disalin.", "[data-community-invite-code]");
    } else if (action === "copy-link" && newInvite) {
      copyText(inviteShareUrl(newInvite.token), "Tautan undangan disalin.", "[data-community-invite-link]");
    } else if (action === "copy-public-url" && button.dataset.slug) {
      copyText(publicProfileUrl(button.dataset.slug), "Alamat profil publik disalin.");
    } else if (action === "regenerate-invite" && button.dataset.inviteEmail) {
      const role: CommunityRole = button.dataset.inviteRole === "owner" ? "owner" : "editor";
      void change({ type: "invite", slug: selected, email: button.dataset.inviteEmail, role }, button);
    } else if (action === "revoke-invite" && button.dataset.inviteId) {
      const inviteId = button.dataset.inviteId;
      const email = button.dataset.inviteEmail ?? "email ini";
      const roleLabel = roles[button.dataset.inviteRole === "owner" ? "owner" : "editor"];
      openConfirmDialog({
        title: "Batalkan undangan?",
        message: `Kode undangan untuk ${email} (${roleLabel}) tidak dapat dipakai lagi.`,
        confirmLabel: "Ya, batalkan",
        trigger: button,
        onConfirm: () => void change({ type: "revoke-invite", slug: selected, inviteId }, button),
      });
    } else if (action === "cancel-payout" && button.dataset.payoutId) {
      const payoutId = button.dataset.payoutId;
      const amount = Number(button.dataset.payoutAmount ?? 0);
      openConfirmDialog({
        title: "Batalkan pengajuan pencairan?",
        message: `Pengajuan pencairan ${idr(amount)} akan dibatalkan dan saldo kembali ke Saldo Tersedia.`,
        confirmLabel: "Ya, batalkan",
        trigger: button,
        onConfirm: () => void submitPayoutAction(
          { type: "cancel", communitySlug: selected, payoutId },
          "Pengajuan pencairan dibatalkan. Saldo kembali tersedia.",
          button,
        ),
      });
    } else if (action === "revoke-member" && button.dataset.userId) {
      const targetUserId = button.dataset.userId;
      const isSelf = targetUserId === options.userId;
      const memberName = button.dataset.memberName ?? "anggota ini";
      const roleLabel = roles[button.dataset.memberRole === "owner" ? "owner" : "editor"];
      const communityName = managed?.community.name ?? "komunitas ini";
      openConfirmDialog({
        title: isSelf ? `Keluar dari ${communityName}?` : `Cabut akses ${memberName}?`,
        message: isSelf
          ? "Anda akan kehilangan akses ke pengaturan dan draf komunitas ini. Ruang uji draf komunitas yang Anda buka akan langsung ditutup."
          : `${memberName} (${roleLabel}) tidak lagi dapat mengakses draf komunitas. Undangan tertunda miliknya dibatalkan dan ruang uji draf komunitas yang ia buka akan langsung ditutup.`,
        confirmLabel: isSelf ? "Ya, keluar" : "Ya, cabut akses",
        trigger: button,
        onConfirm: () => void change({ type: "revoke-member", slug: selected, userId: targetUserId }, button),
      });
    }
  }, { signal });

  if (creating) {
    render();
    requestAnimationFrame(() => {
      if (!signal.aborted) root.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
    });
  } else {
    void openCommunity(selected).then(() => {
      if (signal.aborted) return;
      if (prefillInviteToken || options.initialMode === "invite") {
        root.querySelector<HTMLInputElement>('form[data-community-form="accept"] input[name="token"]')?.focus();
      }
    });
  }

  return () => {
    closeConfirmDialog();
    controller.abort();
  };
}
