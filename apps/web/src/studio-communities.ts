import type { CommunityInvitation, CommunityMember, CommunityProfile, StudioCommunity } from "@kelana-ria/contracts";
import { escapeText } from "./escape-text";
import "./studio-communities.css";

type ManagedCommunity = {
  community: CommunityProfile & { isPublic: boolean };
  members: CommunityMember[];
  invites: CommunityInvitation[];
};

const endpoint = "/api/rulebooks/communities";
const date = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" });
const roles = { owner: "Pemilik", editor: "Penyunting" };
const errors: Record<string, string> = {
  "community-slug-in-use": "Slug ini sudah dipakai. Pilih alamat komunitas lain.",
  "invalid-community-profile": "Periksa nama, slug, dan tautan HTTPS.",
  "invalid-community-invite": "Masukkan email akun dan pilih peran.",
  "invite-unavailable": "Kode ini sudah kedaluwarsa, dicabut, atau memakai email lain.",
  "community-last-owner": "Undang pemilik lain sebelum mencabut akses pemilik terakhir.",
  "community-owner-only": "Hanya pemilik komunitas yang dapat melakukan tindakan ini.",
  "auth-required": "Masuk lagi untuk membuka komunitas.",
};

function profileForm(profile?: ManagedCommunity["community"]): string {
  return `<form data-community-form="${profile ? "update" : "create"}" class="studio-community-form">
    <h4>${profile ? "Profil komunitas" : "Komunitas baru"}</h4>
    <div class="rb-grid-2">
      <label class="rb-field"><span>Nama komunitas</span><input name="name" required maxlength="80" value="${escapeText(profile?.name ?? "")}"></label>
      <label class="rb-field"><span>Slug</span><input name="slug" required maxlength="48" pattern="[a-z0-9]+(-[a-z0-9]+)*" value="${escapeText(profile?.slug ?? "")}" ${profile ? "readonly" : ""} aria-describedby="community-slug-help"></label>
    </div>
    <p id="community-slug-help">Slug adalah alamat tetap profil. Gunakan huruf kecil, angka, dan tanda hubung.</p>
    <label class="rb-field"><span>Tentang komunitas</span><textarea name="description" maxlength="400" rows="3">${escapeText(profile?.description ?? "")}</textarea></label>
    <details class="rb-accordion studio-community-media">
      <summary>Tautan dan gambar profil</summary>
      <div class="rb-grid-2">
      <label class="rb-field"><span>Situs web</span><input type="url" name="website" maxlength="2048" value="${escapeText(profile?.website ?? "")}" placeholder="https://"></label>
      <label class="rb-field"><span>Instagram</span><input type="url" name="instagram" maxlength="2048" value="${escapeText(profile?.instagram ?? "")}" placeholder="https://"></label>
      <label class="rb-field"><span>Tautan logo</span><input type="url" name="logoUrl" maxlength="2048" value="${escapeText(profile?.logoUrl ?? "")}" placeholder="https://"></label>
      <label class="rb-field"><span>Tautan banner</span><input type="url" name="bannerUrl" maxlength="2048" value="${escapeText(profile?.bannerUrl ?? "")}" placeholder="https://"></label>
      </div>
    </details>
    <label class="studio-community-consent"><input type="checkbox" name="isPublic" ${profile?.isPublic ? "checked" : ""}><span>Tampilkan profil publik</span></label>
    <button type="submit" class="primary">Simpan komunitas</button>
  </form>`;
}

function manageMemberships(community: ManagedCommunity, userId: string, code: string): string {
  const soleOwner = community.members.filter(member => member.role === "owner").length === 1;
  return `<section aria-labelledby="community-members-heading" class="studio-community-members">
    <h4 id="community-members-heading" tabindex="-1">Anggota dan undangan</h4>
    <ul class="studio-community-rows">
      ${community.members.map(member => `<li>
        <span><strong>${escapeText(member.displayName)}</strong><small>${roles[member.role]}${member.userId === userId ? " · Anda" : ""}</small></span>
        ${member.role === "owner" && soleOwner ? "" : `<button type="button" class="studio-tool" data-community-action="revoke-member" data-user-id="${escapeText(member.userId)}" aria-label="Cabut akses ${escapeText(member.displayName)}">Cabut akses</button>`}
      </li>`).join("")}
    </ul>
    <form data-community-form="invite" class="studio-community-form">
      <label class="rb-field"><span>Email akun</span><input type="email" name="email" required autocomplete="off"></label>
      <label class="rb-field"><span>Peran</span><select name="role"><option value="editor">Penyunting</option><option value="owner">Pemilik</option></select></label>
      <button type="submit" class="secondary">Buat kode undangan</button>
    </form>
    ${code ? `<div class="studio-community-code">
      <label class="rb-field"><span>Kode undangan baru</span><input readonly value="${escapeText(code)}" spellcheck="false"></label>
      <button type="button" class="studio-tool" data-community-action="copy">Salin kode</button>
      <p>Bagikan ke pemilik email yang diundang. Berlaku tujuh hari dan hanya dapat dipakai sekali.</p>
    </div>` : ""}
    ${community.invites.length ? `<ul class="studio-community-rows" aria-label="Undangan aktif">${community.invites.map(invite => `<li>
      <span><strong>${escapeText(invite.email)}</strong><small>${roles[invite.role]} · hingga ${date.format(invite.expiresAt)}</small></span>
      <button type="button" class="studio-tool" data-community-action="revoke-invite" data-invite-id="${escapeText(invite.id)}" aria-label="Batalkan undangan ${escapeText(invite.email)}">Batalkan</button>
    </li>`).join("")}</ul>` : ""}
  </section>`;
}

export function mountStudioCommunities(
  root: HTMLElement,
  initial: StudioCommunity[],
  userId: string,
  onMemberships: (memberships: StudioCommunity[]) => void,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  let memberships = initial;
  let selected = initial[0]?.slug ?? "";
  let creating = false;
  let managed: ManagedCommunity | undefined;
  let busy = false;
  let loading = false;
  let newInvite: { id: string; token: string } | undefined;
  let notice = "";
  let errored = false;

  function showNotice(message: string, error = false) {
    notice = message;
    errored = error;
    const region = root.querySelector<HTMLElement>("[data-community-status]");
    if (region) {
      region.textContent = message;
      region.dataset.error = String(error);
    }
  }

  function render() {
    if (signal.aborted) return;
    const active = memberships.find(community => community.slug === selected);
    root.innerHTML = `<section class="rb-card studio-community">
      <div class="studio-library-heading">
        <h3>Komunitas saya</h3>
        <button type="button" class="secondary" data-community-action="create">Buat komunitas</button>
      </div>
      ${memberships.length ? `<ul class="studio-community-choices" aria-label="Komunitas saya">${memberships.map(community => `<li>
        <button type="button" class="studio-tool" data-community-action="select" data-slug="${escapeText(community.slug)}" aria-pressed="${!creating && selected === community.slug}">
          <strong>${escapeText(community.name)}</strong><small>${roles[community.role]}</small>
        </button>
      </li>`).join("")}</ul>` : '<p>Gabung lewat undangan atau buat komunitas untuk menyiapkan permainan bersama.</p>'}
      <p class="studio-community-status" data-community-status data-error="${errored}" role="status">${escapeText(notice)}</p>
      ${managed && !creating ? '<button type="button" class="studio-tool studio-community-members-jump" data-community-action="members">Ke anggota dan undangan</button>' : ""}
      ${creating ? profileForm()
        : loading ? '<p role="status">Memuat anggota…</p>'
          : managed && active?.role === "owner" ? `<div class="studio-community-layout">${profileForm(managed.community)}${manageMemberships(managed, userId, newInvite?.token ?? "")}</div>`
            : active?.role === "editor" ? '<p>Anda dapat menyunting dan menguji draf komunitas dari Studio.</p>' : ""}
      ${!creating && active?.isPublic ? `<a class="studio-community-public" href="/komunitas/${encodeURIComponent(active.slug)}">Lihat profil publik <span aria-hidden="true">›</span></a>` : ""}
      <form data-community-form="accept" class="studio-community-accept">
        <label class="rb-field"><span>Kode undangan</span><input name="token" required spellcheck="false" autocomplete="off" maxlength="43"></label>
        <button type="submit" class="secondary">Terima undangan</button>
      </form>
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
      if (!signal.aborted) showNotice("Pengaturan belum bisa dimuat. Pilih komunitas untuk mencoba lagi.", true);
    } finally {
      loading = false;
      render();
    }
  }

  async function change(body: Record<string, unknown>) {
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
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
      });
      const result = await response.json() as {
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
        onMemberships(memberships);
        showNotice(body.type === "accept" ? `Bergabung dengan ${community.name}.` : "Profil komunitas tersimpan.");
        if (body.type === "update" && managed?.community.slug === community.slug) {
          managed.community = community;
          render();
        } else {
          await openCommunity(community.slug);
        }
      } else if (body.type === "revoke-member" && body.userId === userId) {
        memberships = memberships.filter(item => item.slug !== selected);
        onMemberships(memberships);
        newInvite = undefined;
        showNotice("Akses dicabut.");
        await openCommunity(memberships[0]?.slug ?? "");
      } else if (managed) {
        if (result.invite) {
          const { token, ...pendingInvite } = result.invite;
          newInvite = { id: pendingInvite.id, token };
          managed.invites = [pendingInvite, ...managed.invites.filter(item => item.email !== pendingInvite.email)];
        } else {
          const revoked = new Set<unknown>(result.revokedInvites);
          revoked.add(body.inviteId);
          managed.invites = managed.invites.filter(item => !revoked.has(item.id));
          managed.members = managed.members.filter(member => member.userId !== body.userId);
          if (newInvite && revoked.has(newInvite.id)) newInvite = undefined;
        }
        showNotice(result.invite ? "Kode siap dibagikan." : "Akses dicabut.");
        const membersPanel = root.querySelector(".studio-community-members");
        if (membersPanel) membersPanel.outerHTML = manageMemberships(managed, userId, newInvite?.token ?? "");
      }
      if (!signal.aborted) {
        const focus = result.invite ? ".studio-community-code input" : "[aria-pressed='true']";
        root.querySelector<HTMLElement>(focus)?.focus();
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

  root.addEventListener("submit", event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.dataset.communityForm) return;
    event.preventDefault();
    const fields = new FormData(form);
    const type = form.dataset.communityForm;
    void change({
      slug: selected, ...Object.fromEntries(fields), type,
      ...(type === "create" || type === "update" ? { isPublic: fields.has("isPublic") } : {}),
    });
  }, { signal });

  root.addEventListener("click", event => {
    const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>("button[data-community-action]");
    if (!button || busy || loading) return;
    const action = button.dataset.communityAction;
    if (action === "create" || action === "select") {
      newInvite = undefined;
      showNotice("");
      if (action === "create") {
        creating = true;
        render();
        root.querySelector<HTMLInputElement>("input[name='name']")?.focus();
      } else if (button.dataset.slug) {
        void openCommunity(button.dataset.slug).then(() => {
          if (!signal.aborted) root.querySelector<HTMLElement>("[aria-pressed='true']")?.focus();
        });
      }
    } else if (action === "members") {
      root.querySelector<HTMLElement>("#community-members-heading")?.focus();
    } else if (action === "copy" && newInvite) {
      void navigator.clipboard.writeText(newInvite.token).then(() => showNotice("Kode undangan disalin."), () => {
        const field = root.querySelector<HTMLInputElement>(".studio-community-code input");
        field?.focus();
        field?.select();
        showNotice("Salin kode yang dipilih.");
      });
    } else if (action === "revoke-invite" || action === "revoke-member") {
      void change({ type: action, slug: selected, inviteId: button.dataset.inviteId, userId: button.dataset.userId });
    }
  }, { signal });

  void openCommunity(selected);
  return () => controller.abort();
}
