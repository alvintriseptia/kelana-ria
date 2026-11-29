import type { CommunityProfile, RulebookFormat } from "@kelana-ria/contracts";
import { escapeText } from "./escape-text";
import "./community-page.css";

type CommunityEdition = {
  packId: string;
  version: number;
  format: RulebookFormat;
  title: string;
  cityLabel: string;
  summary: string;
};

const formats = { "claim-the-city": "Claim the City", "hide-and-seek": "Hide & Seek" };

function communityProfile(community: CommunityProfile, editions: CommunityEdition[]) {
  const profileLinks = [
    ["Instagram", community.instagram],
    ["Situs web", community.website],
  ].filter(([, href]) => href);
  return `<header class="community-profile">
    ${community.bannerUrl ? `<div class="community-banner"><img src="${escapeText(community.bannerUrl)}" alt="" width="960" height="280" referrerpolicy="no-referrer"></div>` : ""}
    <div class="community-profile-copy">
      ${community.logoUrl ? `<img class="community-logo" src="${escapeText(community.logoUrl)}" alt="" width="72" height="72" referrerpolicy="no-referrer">` : ""}
      <h1 tabindex="-1">${escapeText(community.name)}</h1>
      ${community.description ? `<p>${escapeText(community.description)}</p>` : ""}
      ${profileLinks.length ? `<nav class="community-links" aria-label="Tautan komunitas">${profileLinks.map(([label, href]) =>
        `<a href="${escapeText(href)}" rel="noreferrer">${label}</a>`).join("")}</nav>` : ""}
    </div>
  </header>
  <section class="community-editions" aria-labelledby="community-editions-heading">
    <h2 id="community-editions-heading">Edisi terbit</h2>
    ${editions.length ? `<ul class="community-edition-list">${editions.map(item => {
      const query = new URLSearchParams({ edition: item.packId, version: String(item.version) });
      return `<li><a href="/catalog?${escapeText(query.toString())}" class="community-edition ${item.format}">
        <span class="community-edition-format">${escapeText(formats[item.format])}</span>
        <strong>${escapeText(item.title)}</strong>
        <span>${escapeText(item.cityLabel)} · v${item.version} · Gratis</span>
        ${item.summary ? `<p>${escapeText(item.summary)}</p>` : ""}
      </a></li>`;
    }).join("")}</ul>` : "<p>Belum ada edisi terbit.</p>"}
  </section>`;
}

export async function mountCommunityPage(
  root: HTMLElement, slug: string, signal: AbortSignal, focusHeading: boolean,
): Promise<void> {
  root.innerHTML = `<section class="community-page">
    <a class="community-back" href="/catalog">‹ Katalog</a>
    <div data-community-page-content><p role="status">Membuka komunitas…</p></div>
  </section>`;
  const content = root.querySelector<HTMLElement>("[data-community-page-content]")!;
  try {
    const response = await fetch(`/api/rulebooks/communities/${encodeURIComponent(slug)}`, { signal });
    const result = response.ok
      ? await response.json() as { community: CommunityProfile; editions: CommunityEdition[] } : undefined;
    if (signal.aborted) return;
    if (result) {
      content.innerHTML = communityProfile(result.community, result.editions);
    } else if (response.status === 404) {
      content.innerHTML = '<h1 tabindex="-1">Komunitas belum tersedia</h1><p>Periksa alamat profil atau kembali ke katalog.</p>';
    } else {
      throw new Error("community-load");
    }
  } catch {
    if (signal.aborted) return;
    content.innerHTML = '<h1 tabindex="-1">Profil belum bisa dimuat</h1><p>Coba muat ulang setelah memeriksa koneksi.</p>';
  }
  if (focusHeading) content.querySelector("h1")?.focus();
}
