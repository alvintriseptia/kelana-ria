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
  priceIdr?: number;
};

const formats = { "claim-the-city": "Claim the City", "hide-and-seek": "Hide & Seek" };

function formatEditionPrice(priceIdr?: number): string {
  return typeof priceIdr === "number" && Number.isFinite(priceIdr) && priceIdr > 0
    ? `Rp ${Math.round(priceIdr).toLocaleString("id-ID")}`
    : "Gratis";
}

function communityProfile(community: CommunityProfile, editions: CommunityEdition[]) {
  const profileLinks = [
    ["Instagram", community.instagram],
    ["Situs web", community.website],
  ].filter(([, href]) => href);
  const profileCopy = community.logoUrl || community.description || profileLinks.length
    ? `<div class="community-profile-copy">
      ${community.logoUrl ? `<img class="community-logo" src="${escapeText(community.logoUrl)}" alt="" width="72" height="72" referrerpolicy="no-referrer">` : ""}
      ${community.description ? `<p>${escapeText(community.description)}</p>` : ""}
      ${profileLinks.length ? `<nav class="community-links" aria-label="Tautan komunitas">${profileLinks.map(([label, href]) =>
        `<a href="${escapeText(href)}" rel="noreferrer">${label}</a>`).join("")}</nav>` : ""}
    </div>` : "";
  const profile = community.bannerUrl || profileCopy ? `<div class="community-profile">
    ${community.bannerUrl ? `<div class="community-banner"><img src="${escapeText(community.bannerUrl)}" alt="" width="960" height="280" referrerpolicy="no-referrer"></div>` : ""}
    ${profileCopy}
  </div>` : "";

  return `${profile}
  <section class="community-editions" aria-labelledby="community-editions-heading">
    <h2 id="community-editions-heading">Edisi terbit</h2>
    ${editions.length ? `<ul class="community-edition-list">${editions.map(item => {
      const query = new URLSearchParams({ edition: item.packId, version: String(item.version) });
      return `<li><a href="/catalog?${escapeText(query.toString())}" class="community-edition ${item.format}">
        <span class="community-edition-format">${escapeText(formats[item.format])}</span>
        <strong>${escapeText(item.title)}</strong>
        <span>${escapeText(item.cityLabel)} · v${item.version} · ${escapeText(formatEditionPrice(item.priceIdr))}</span>
        ${item.summary ? `<p>${escapeText(item.summary)}</p>` : ""}
      </a></li>`;
    }).join("")}</ul>` : "<p>Belum ada edisi terbit.</p>"}
  </section>`;
}

export async function mountCommunityPage(
  root: HTMLElement, slug: string, signal: AbortSignal, focusHeading: boolean,
): Promise<void> {
  root.innerHTML = `<section class="community-page">
    <header class="page-header">
      <h1 class="page-title" tabindex="-1">Komunitas</h1>
      <div class="page-header-actions"><a class="community-back" href="/catalog">‹ Katalog</a></div>
    </header>
    <div data-community-page-content><p role="status">Membuka komunitas…</p></div>
  </section>`;
  const heading = root.querySelector<HTMLElement>(".page-title")!;
  const content = root.querySelector<HTMLElement>("[data-community-page-content]")!;
  try {
    const response = await fetch(`/api/rulebooks/communities/${encodeURIComponent(slug)}`, { signal });
    const result = response.ok
      ? await response.json() as { community: CommunityProfile; editions: CommunityEdition[] } : undefined;
    if (signal.aborted) return;
    if (result) {
      heading.textContent = result.community.name;
      content.innerHTML = communityProfile(result.community, result.editions);
    } else if (response.status === 404) {
      heading.textContent = "Komunitas belum tersedia";
      content.innerHTML = '<p>Periksa alamat profil atau kembali ke katalog.</p>';
    } else {
      throw new Error("community-load");
    }
  } catch {
    if (signal.aborted) return;
    heading.textContent = "Profil belum bisa dimuat";
    content.innerHTML = '<p>Coba muat ulang setelah memeriksa koneksi.</p>';
  }
  if (focusHeading) heading.focus();
}
