import rushHero from "./rush/hero.webp";
import type { RulebookFormat } from "@kelana-ria/contracts";
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { CatalogEdition } from "./rulebook-catalog";
import starterCover from "./assets/edition-covers/jakarta-selatan-starter.webp";
import starterDetail from "./assets/edition-covers/jakarta-selatan-starter-detail.webp";
import transitCover from "./assets/edition-covers/jakarta-transit-hunt-wide.webp";
import blokMCover from "./assets/edition-covers/rediscover-blok-m.webp";
import jakartaCover from "./assets/edition-covers/jakarta-edition.webp";
import starterThumb from "./assets/edition-covers/jakarta-selatan-starter-thumb.webp";
import transitThumb from "./assets/edition-covers/jakarta-transit-hunt-wide-thumb.webp";
import blokMThumb from "./assets/edition-covers/rediscover-blok-m-thumb.webp";
import jakartaThumb from "./assets/edition-covers/jakarta-edition-thumb.webp";

export const formatNames = { "hide-and-seek": "Hide & Seek", "claim-the-city": "Claim the City" } as const;
const covers = new Map([
  ["official-jakarta-compact-seek", { cover: starterCover, thumbnail: starterThumb, detail: starterDetail }],
  ["official-jakarta-wide-seek", { cover: transitCover, thumbnail: transitThumb }],
  ["official-rediscover-blok-m", { cover: blokMCover, thumbnail: blokMThumb, detail: rushHero }],
  ["official-jakarta-edition", { cover: jakartaCover, thumbnail: jakartaThumb }],
]);
type FormatFilter = "all" | RulebookFormat;
type BrowseState = { format: FormatFilter; query: string; area: string; page: number; selected: string };
const pageSize = 12;
const filterKeys = ["format", "q", "area", "page", "selected"] as const;
const previewMedia = "(max-width: 700px)";
const normalize = (text: string) => text.normalize("NFKC").toLocaleLowerCase("id-ID").trim();
const matchesFormat = (edition: CatalogEdition, format: FormatFilter) => format === "all" || edition.format === format;

export const editionKey = ({ packId, version }: CatalogEdition) => `${packId}@${version}`;

export function editionTitle({ title, format }: Pick<CatalogEdition, "title" | "format">) {
  const separator = ` · ${formatNames[format]}`;
  const index = title.lastIndexOf(separator);
  const suffix = title.slice(index + separator.length);
  return index > 0 && (suffix === "" || /^ \([^)]+\)$/.test(suffix)) ? title.slice(0, index) + suffix : title;
}

export function price(edition: CatalogEdition) {
  return edition.priceIdr === 0 ? "Gratis" : `Rp${edition.priceIdr.toLocaleString("id-ID")}`;
}

export function playerRange(minimum: number, maximum: number) {
  return `${minimum === maximum ? minimum : `${minimum}–${maximum}`} pemain`;
}

function participants(item: CatalogEdition) {
  if (item.format === "claim-the-city" && item.inviteLobby) return "Tim fleksibel";
  if (item.format === "claim-the-city" && item.minTeams && item.maxTeams) {
    return `${item.minTeams === item.maxTeams ? item.minTeams : `${item.minTeams}–${item.maxTeams}`} tim`;
  }
  return playerRange(item.minPlayers, item.maxPlayers);
}

function roundTime(item: CatalogEdition) {
  const minutes = item.format === "claim-the-city" ? item.durationMinutes : item.searchLimitMinutes;
  return minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} jam` : `${minutes} mnt`;
}

function readBrowse(params: URLSearchParams): BrowseState {
  const format = params.get("format");
  const page = Number(params.get("page"));
  return {
    format: format === "claim-the-city" || format === "hide-and-seek" ? format : "all",
    query: params.get("q") ?? "",
    area: params.get("area") ?? "",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    selected: params.get("selected") ?? "",
  };
}

function browseHref(community: boolean, state: BrowseState) {
  const params = new URLSearchParams();
  if (community) params.set("view", "community");
  if (state.format !== "all") params.set("format", state.format);
  if (state.query) params.set("q", state.query);
  if (state.area) params.set("area", state.area);
  if (state.page > 1) params.set("page", String(state.page));
  if (state.selected) params.set("selected", state.selected);
  return params.size ? `/catalog?${params}` : "/catalog";
}

export function editionHref(item: CatalogEdition, from?: string) {
  const params = new URLSearchParams(from?.split("?")[1]);
  params.set("edition", item.packId);
  params.set("version", String(item.version));
  return `/catalog?${params}`;
}

export function catalogBackHref(params: URLSearchParams) {
  const community = params.get("view") === "community";
  const source = new URLSearchParams();
  if (community) source.set("view", "community");
  for (const key of filterKeys) {
    const value = params.get(key);
    if (value) source.set(key, value);
  }
  return source.size ? `/catalog?${source}` : "/catalog";
}

export function catalogLink(event: MouseEvent & { currentTarget: HTMLAnchorElement }, go: (href: string) => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  go(event.currentTarget.getAttribute("href")!);
}

export function EditionCover({ item, detail = false, thumbnail = false }: {
  item: CatalogEdition;
  detail?: boolean;
  thumbnail?: boolean;
}) {
  const art = item.isOfficial ? covers.get(item.packId) : undefined;
  const src = thumbnail ? art?.thumbnail : detail ? art?.detail ?? art?.cover : art?.cover;
  return (
    <span class={`arena-cover ${item.format}${detail ? " arena-cover--wide" : ""}`} aria-hidden="true">
      {src ? <img key={src} src={src} alt="" loading={thumbnail ? "lazy" : "eager"}
        fetchPriority={thumbnail ? "low" : "high"} decoding="async" onError={event => { event.currentTarget.hidden = true; }} /> :
        <span>{item.format === "hide-and-seek" ? "◎" : "◆"}</span>}
    </span>
  );
}

export function EditionFacts({ item }: { item: CatalogEdition }) {
  const count = item.format === "claim-the-city" ? item.landmarkCount : item.stationCount;
  return (
    <dl class="arena-facts">
      <div><dt>Peserta</dt><dd>{participants(item)}</dd></div>
      <div><dt>Area main</dt><dd>{count ? `${count} ${item.format === "claim-the-city" ? "landmark" : "stasiun"}` : item.cityLabel}</dd></div>
      <div><dt>{item.format === "claim-the-city" ? "Per ronde" : "Per pencarian"}</dt><dd>{roundTime(item)}</dd></div>
    </dl>
  );
}

function AccessBadge({ item, owned }: { item: CatalogEdition; owned: boolean }) {
  return <span class="arena-access" data-testid={owned ? "owned-badge" : undefined} data-access={owned ? "owned" : item.priceIdr ? "paid" : "free"}>
    {owned ? (item.archived ? "✓ Dimiliki · Diarsipkan" : "✓ Dimiliki") : price(item)}
  </span>;
}

export function EditionNameplate({ item, detail = false, owned }: { item: CatalogEdition; detail?: boolean; owned: boolean }) {
  return (
    <div class="arena-nameplate">
      {!detail && <h2>{editionTitle(item)}</h2>}
      <p>{formatNames[item.format]} · {item.cityLabel}{detail ? ` · v${item.version}` :
        !item.isOfficial && (item.community?.name || item.byline) ? ` · Oleh ${item.community?.name ?? item.byline}` : ""}</p>
      <AccessBadge item={item} owned={owned} />
    </div>
  );
}

type CatalogListingsProps = {
  editions: CatalogEdition[] | undefined;
  community: boolean;
  loading: boolean;
  failed: boolean;
  busy: boolean;
  fresh: boolean;
  isOwned: (id: string) => boolean;
  navigate: (href: string, fromArenaListing?: boolean) => void;
  focusHeading: boolean;
  retry: () => void;
  action: (item: CatalogEdition, detail: string, follow: (href: string) => void) => ComponentChildren;
  roomSetup: (item: CatalogEdition) => ComponentChildren;
  resetAction: () => void;
  alert: ComponentChildren;
};

export function CatalogListings({
  editions, community, loading, failed, busy, fresh, isOwned, navigate, focusHeading, retry, action, roomSetup, resetAction, alert,
}: CatalogListingsProps) {
  const [state, setState] = useState(() => readBrowse(new URLSearchParams(location.search)));
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLElement>(null);
  const arena = useRef<HTMLDivElement>(null);
  const [mobile, setMobile] = useState(() => matchMedia(previewMedia).matches);
  const [modalOpen, setModalOpen] = useState(false);
  const restoreOnEntry = useRef<{ scroll: number; focusId?: string } | null>(history.state?.arenaReturn ?? null);
  const hasReturn = Boolean(restoreOnEntry.current);

  const byPack = new Map<string, CatalogEdition>();
  for (const edition of editions ?? []) {
    const existing = byPack.get(edition.packId);
    if (!existing || editionKey(edition) === state.selected ||
        (editionKey(existing) !== state.selected && edition.version > existing.version)) {
      byPack.set(edition.packId, edition);
    }
  }
  const official = [...byPack.values()].filter(item => item.isOfficial && matchesFormat(item, state.format));
  const communityEditions = [...byPack.values()].filter(item => !item.isOfficial);
  const areas = [...new Set(communityEditions.map(item => item.cityLabel).filter(Boolean))].sort((a, b) => a.localeCompare(b, "id"));
  if (state.area && !areas.includes(state.area)) areas.push(state.area);
  const words = normalize(state.query).split(/\s+/).filter(Boolean);
  const filtered = communityEditions.filter(item => matchesFormat(item, state.format) &&
    (!community || ((!state.area || item.cityLabel === state.area) &&
      words.every(word => [editionTitle(item), item.cityLabel, item.byline, item.community?.name ?? ""]
        .some(value => normalize(value).includes(word))))));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(state.page, totalPages);
  const results = community ? filtered.slice((page - 1) * pageSize, page * pageSize) : filtered.slice(0, 3);
  const selection = (community ? results : official);
  const exactSelection = selection.find(item => editionKey(item) === state.selected);
  const unavailable = Boolean(community && state.selected && fresh &&
    !filtered.some(item => editionKey(item) === state.selected));
  const selected = exactSelection ?? (unavailable ? undefined : selection[0]);
  const selectedKey = selected && editionKey(selected);
  const selectId = (item: CatalogEdition) => `arena-pick-${editionKey(item)}`;

  useLayoutEffect(() => {
    if (!restoreOnEntry.current) return;
    const { scroll, focusId } = restoreOnEntry.current;
    const target = document.getElementById(focusId ?? "");
    if (!target && loading) return;
    restoreOnEntry.current = null;
    // A background refresh should not move focus after the player starts interacting.
    if (document.activeElement !== document.body) return;
    (target ?? list.current ?? arena.current)?.focus({ preventScroll: true });
    window.scrollTo({ top: scroll, behavior: "instant" });
  }, [editions, loading]);

  useLayoutEffect(() => {
    if (!hasReturn && focusHeading) {
      document.querySelector<HTMLElement>("#arena-heading")?.focus();
    }
  }, []);

  useLayoutEffect(() => {
    const media = matchMedia(previewMedia);
    const onResize = () => setMobile(media.matches);
    media.addEventListener("change", onResize);
    return () => media.removeEventListener("change", onResize);
  }, []);

  useLayoutEffect(() => {
    if (!mobile) dismissPreview();
  }, [mobile]);

  function update(next: BrowseState) {
    resetAction();
    setState(next);
    history.replaceState(history.state, "", browseHref(community, next));
  }

  function choose(item: CatalogEdition) {
    const key = editionKey(item);
    update({ ...state, page, selected: key });
    if (community && mobile && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      setModalOpen(true);
    }
  }

  function dismissPreview() {
    if (!dialog.current?.open) return;
    dialog.current.close();
    setModalOpen(false);
    resetAction();
    const row = selected && document.getElementById(selectId(selected));
    (row || list.current)?.focus({ preventScroll: true });
  }

  function changeFilters(next: Partial<BrowseState>) {
    update({ ...state, ...next, page: 1, selected: "" });
  }

  function changePage(next: number) {
    update({ ...state, page: next, selected: "" });
    list.current?.focus();
  }

  function follow(href: string, focusId: string, selected = state.selected) {
    const arenaReturn = { scroll: window.scrollY, focusId };
    history.replaceState({ ...history.state, arenaReturn }, "", browseHref(community, { ...state, page, selected }));
    history.scrollRestoration = "manual";
    navigate(href, true);
  }

  function spotlight(item: CatalogEdition) {
    const destination = { ...state, page, selected: editionKey(item) };
    const href = editionHref(item, browseHref(community, destination));
    return (
      <article class="arena-spotlight" aria-label="Edisi terpilih">
        <EditionCover item={item} />
        <EditionNameplate item={item} owned={isOwned(item.packId)} />
        <div class="arena-stage">
          <EditionFacts item={item} />
          <div class="cat-actions arena-actions" aria-busy={busy}>
            {action(item, href, next => follow(next, selectId(item), editionKey(item)))}
            <a class="arena-button" href={href} onClick={event => catalogLink(event, next => follow(next, selectId(item), editionKey(item)))}>
              Detail edisi
            </a>
          </div>
          {alert}
          {roomSetup(item)}
        </div>
      </article>
    );
  }

  function row(item: CatalogEdition, active = false) {
    const label = <>
      <EditionCover item={item} thumbnail />
      <span class="arena-row-copy">
        <strong>{editionTitle(item)}</strong>
        <span>{item.cityLabel}{!item.isOfficial && (item.community?.name || item.byline) ? ` · ${item.community?.name ?? item.byline}` : ""}</span>
        {community && <small>{participants(item)} · {roundTime(item)}</small>}
        {active && <small class="arena-selected">✓ Dipilih</small>}
      </span>
      <AccessBadge item={item} owned={isOwned(item.packId)} />
    </>;
    if (community || item.isOfficial) return (
      <button type="button" id={selectId(item)} class="arena-row" data-pack-id={item.packId}
        data-version={item.version} disabled={busy} aria-pressed={active} aria-haspopup={community && mobile ? "dialog" : undefined} onClick={() => choose(item)}>
        {label}
      </button>
    );
    const href = editionHref(item, browseHref(false, state));
    return <a class="arena-row" id={selectId(item)} data-pack-id={item.packId} data-version={item.version}
      href={href} onClick={event => catalogLink(event, next => follow(next, selectId(item)))}>{label}</a>;
  }

  const loadStatus = loading
    ? <p class="arena-state" role="status">Memuat edisi…</p>
    : failed ? <div class="arena-state" role="alert">
        <strong>Edisi gagal dimuat</strong>
        <p>Periksa koneksi, lalu coba lagi.</p>
        <button type="button" class="arena-button" data-cat-action="retry" disabled={loading} onClick={retry}>Coba lagi</button>
      </div>
    : null;

  if (!community) {
    const browse = browseHref(true, { ...state, page: 1, selected: "", query: "", area: "" });
    return (
      <div class="arena-catalog" ref={arena} tabIndex={-1}>
        <div class="arena-mode" role="group" aria-label="Mode permainan">
          {(["all", "hide-and-seek", "claim-the-city"] as const).map(format => (
            <button key={format} type="button" class="arena-button" aria-pressed={state.format === format} disabled={busy}
              onClick={() => changeFilters({ format })}>{format === "all" ? "Semua" : formatNames[format]}</button>
          ))}
        </div>
        {failed && !loading && loadStatus}
        <div class="arena-columns">
          {selected ? spotlight(selected) : loading && <div class="arena-skeleton"><div aria-hidden="true" />{loadStatus}</div>}
          {(!loading || editions) && <section class="arena-roster" aria-labelledby="arena-official">
            <h2 id="arena-official">Edisi resmi</h2>
            {official.length > 0 ? <ul>{official.map(item => <li key={editionKey(item)}>{row(item, editionKey(item) === selectedKey)}</li>)}</ul> :
              !loading && !failed && <p>Belum ada edisi resmi untuk mode ini.</p>}
          </section>}
        </div>
        {(!loading || editions) && <section class="arena-roster" aria-labelledby="arena-community">
          <h2 id="arena-community">Edisi komunitas</h2>
          {results.length > 0 && <ul class="arena-community-preview">{results.map(item => <li key={editionKey(item)}>{row(item)}</li>)}</ul>}
          {!results.length && !loading && !failed && <p>Belum ada edisi komunitas untuk mode ini.</p>}
          <a id="arena-browse" class="arena-button" href={browse} onClick={event => catalogLink(event, next => follow(next, "arena-browse"))}>
            Jelajahi edisi komunitas <span aria-hidden="true">→</span>
          </a>
        </section>}
      </div>
    );
  }

  const count = filtered.length;
  const first = (page - 1) * pageSize + 1;
  const last = first + results.length - 1;
  return (
    <div class="arena-columns community-browser">
      <section ref={list} tabIndex={-1} class="arena-roster arena-results" aria-label="Hasil edisi komunitas">
        <div class="arena-field">
          <label for="community-query">Cari edisi</label>
          <input id="community-query" type="search" value={state.query} disabled={busy}
            placeholder="Nama edisi, area, atau kreator"
            onInput={event => changeFilters({ query: event.currentTarget.value })} />
        </div>
        <div class="arena-filters">
          <div class="arena-field">
            <label for="community-mode">Mode</label>
            <select id="community-mode" value={state.format} disabled={busy}
              onChange={event => changeFilters({ format: event.currentTarget.value as FormatFilter })}>
              <option value="all">Semua mode</option>
              {Object.entries(formatNames).map(([format, label]) => <option key={format} value={format}>{label}</option>)}
            </select>
          </div>
          <div class="arena-field">
            <label for="community-area">Area</label>
            <select id="community-area" value={state.area} disabled={busy}
              onChange={event => changeFilters({ area: event.currentTarget.value })}>
              <option value="">Semua area</option>
              {areas.map(area => <option key={area} value={area}>{area}</option>)}
            </select>
          </div>
        </div>
        {loadStatus}
        {editions && <p class="arena-count" role="status">{count ? `${first === last ? first : `${first}–${last}`} dari ${count} edisi` : "0 edisi ditemukan"}</p>}
        {unavailable && <p class="arena-state" role="alert">Edisi sudah tidak tersedia. Pilih edisi lain dari hasil ini.</p>}
        {results.length > 0 && <ul>{results.map(item => <li key={editionKey(item)}>{row(item, editionKey(item) === selectedKey)}</li>)}</ul>}
        {!count && fresh && (
          <div class="arena-state">
            {state.query || state.area || state.format !== "all" ? (
              <>
                <p>Coba nama lain atau perluas filter.</p>
                {state.area && <button type="button" class="arena-button" onClick={() => changeFilters({ area: "" })}>Semua area</button>}
                {!state.area && state.format !== "all" && <button type="button" class="arena-button" onClick={() => changeFilters({ format: "all" })}>Semua mode</button>}
              </>
            ) : <p>Belum ada edisi komunitas. Edisi resmi tersedia di Arena.</p>}
          </div>
        )}
        {totalPages > 1 && (
          <nav class="arena-pagination" aria-label="Halaman hasil">
            <button type="button" class="arena-button" disabled={busy || page === 1} onClick={() => changePage(page - 1)}>Sebelumnya</button>
            <span aria-current="page">{page} dari {totalPages}</span>
            <button type="button" class="arena-button" disabled={busy || page === totalPages} onClick={() => changePage(page + 1)}>Berikutnya</button>
          </nav>
        )}
      </section>
      <div class="arena-desktop-preview">{!mobile && !modalOpen && selected && spotlight(selected)}</div>
      <dialog class="arena-preview-dialog" aria-labelledby="arena-preview-title" ref={dialog} onCancel={event => {
        event.preventDefault();
        dismissPreview();
      }}>
        <header class="arena-preview-header">
          <strong id="arena-preview-title">Pratinjau edisi</strong>
          <button type="button" class="arena-button" onClick={dismissPreview}>Tutup</button>
        </header>
        {modalOpen && selected && spotlight(selected)}
        {modalOpen && unavailable && <p class="arena-state" role="alert">Edisi sudah tidak tersedia.</p>}
      </dialog>
    </div>
  );
}
