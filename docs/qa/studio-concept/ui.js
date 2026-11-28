import { artRoot, formats, shortSteps, steps, tokenRoot } from "./fixtures.js";

export const $ = id => document.getElementById(id);

const paths = {
  check: "m5 12 4 4L19 6",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  back: "M20 12H5m6-6-6 6 6 6",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  close: "m6 6 12 12M18 6 6 18",
  more: "M5 12h.1M12 12h.1m6.9 0h.1",
  edit: "m4 16 12-12 4 4L8 20H4zm10-10 4 4",
  layers: "m12 4 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5",
  click: "m5 3 14 10-7 1-3 6L5 3Z",
  pin: "M18 10c0 4-6 9-6 9s-6-5-6-9a6 6 0 0 1 12 0Zm-6-2v4m-2-2h4",
  area: "m4 6 13-2 4 11-15 5Z",
  list: "M4 6h2m3 0h11M4 12h2m3 0h11m-16 6h2m3 0h11",
  locate: "M3 12h4m10 0h4M12 3v4m0 10v4m5-9a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z",
  alert: "M12 8v5m0 3h.01m9-4a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  clock: "M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  dock: "M4 5h16v14H4Zm10 0v14",
  sparkle: "m12 3 2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3Z",
  redo: "M5 6v6h6M5 12a7 7 0 1 1 3 6",
  play: "m8 5 11 7-11 7Z",
  book: "M4 5h7c2 0 3 1 3 3v12c0-2-1-3-3-3H4Zm10 3c0-2 1-3 3-3h3v12h-3c-2 0-3 1-3 3",
  cards: "M7 5h12v15H7Zm-3 11V3h12",
  file: "M6 4h8l4 4v12H6Zm7 0v5h5",
  delete: "M4 7h16m-13 0 1 13h8l1-13M9 7V4h6v3",
};

export function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}

export function escape(value = "") {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

export function button(action, text, { iconName, className = "", attrs = "" } = {}) {
  return `<button type="button" class="button ${className}" data-action="${action}" ${attrs}>${iconName ? icon(iconName) : ""}<span>${escape(text)}</span></button>`;
}

export function iconButton(action, label, name, attrs = "") {
  return `<button type="button" class="icon-btn" data-action="${action}" aria-label="${escape(label)}" title="${escape(label)}" ${attrs}>${icon(name)}</button>`;
}

export function field(label, id, value, attrs = "") {
  return `<label for="${id}">${escape(label)}<input id="${id}" value="${escape(value)}" ${attrs}></label>`;
}

export function textarea(label, id, value, attrs = "") {
  return `<label for="${id}">${escape(label)}<textarea id="${id}" ${attrs}>${escape(value)}</textarea></label>`;
}

export function heading(title, description = "", actions = "") {
  return `<div class="page-heading"><div><h1 tabindex="-1" id="page-title">${escape(title)}</h1>${description ? `<p>${escape(description)}</p>` : ""}</div>${actions ? `<div class="page-heading-actions">${actions}</div>` : ""}</div>`;
}

export function nav(current, readiness) {
  return steps.map((name, i) => {
    const number = i + 1;
    const status = readiness[i] ?? "Belum diperiksa";
    return `<button class="step-btn" data-action="step" data-value="${number}" aria-label="${number}. ${name}, ${status}" ${number === current ? 'aria-current="step"' : ""}>
      <span class="step-mark" aria-hidden="true">${readiness[i] === "Siap" && number !== current ? icon("check") : number}</span>
      <span class="step-copy"><span class="step-full">${name}</span><span class="step-short" aria-hidden="true">${shortSteps[i]}</span><span class="step-detail">${status}</span></span>
    </button>`;
  }).join("");
}

export function entry(draft) {
  return `<div class="intro">
    ${heading("Draf saya", "Pilih templat untuk memulai atau buka kembali draf yang sudah ada.",
      button("import", "Impor JSON", { iconName: "file" }))}
    <div class="templates">${Object.entries(formats).map(([key, format]) => `
      <article class="template ${key}">
        <img src="${artRoot + format.art}" alt="">
        <div class="template-body"><h2>${format.label}</h2><p>${format.summary}</p>
        ${button("new", format.action, { iconName: "plus", attrs: `data-value="${key}"`, className: key === "claim" ? "primary" : "" })}</div>
      </article>`).join("")}</div>
    <section class="draft-list" aria-labelledby="draft-list-title"><h2 id="draft-list-title">Draf &amp; edisi</h2>
      ${draft ? `<button class="draft-row" data-action="continue"><span class="row-name">${icon("file")}<span><strong>${escape(draft.title)}</strong><small>${formats[draft.format].label} · v${draft.version}</small></span></span><span class="row-state">${escape(draft.status)} ${icon("arrow")}</span></button>` : `<p class="inline-note">Belum ada draf latihan. Pilih salah satu templat.</p>`}
      <button class="draft-row" data-action="readonly"><span class="row-name">${icon("file")}<span><strong>Jelajah Kota Arunika</strong><small>Claim the City · v2</small></span></span><span class="row-state">Terbit · Hanya baca ${icon("arrow")}</span></button>
    </section><p class="inline-note" style="margin-top:14px">Pratinjau konsep · Data latihan</p>
  </div>`;
}

export function infoPage(draft) {
  const format = formats[draft.format];
  return heading("Draf & Info", "Lengkapi identitas yang akan dilihat pemain.") +
    (draft.readOnly ? '<p class="notice">Edisi terbit hanya bisa dibaca. Buat versi baru untuk mengedit.</p>' : "") +
    `<div class="form-layout">
      <section class="panel"><h2>Identitas permainan</h2><fieldset class="block-fields" ${draft.readOnly ? "disabled" : ""}>
        ${field("Judul paket", "draft-title", draft.title, 'data-field="meta" data-key="title" maxlength="140"')}
        <div class="input-grid">
          ${field("Kota atau wilayah", "draft-city", draft.city, 'data-field="meta" data-key="city"')}
          ${field("Nama kreator", "draft-author", draft.author, 'data-field="meta" data-key="author"')}
        </div>
        ${textarea("Ringkasan untuk pemain", "draft-summary", draft.summary, 'data-field="meta" data-key="summary"')}
        ${field("Harga (Rp)", "draft-price", draft.price, 'type="number" min="0" data-field="meta" data-key="price"')}
      </fieldset></section>
      <aside class="panel preview-card"><img src="${artRoot + format.art}" alt=""><div class="card-body"><span class="fine">Pratinjau katalog</span><h2 id="listing-preview">${escape(draft.title)}</h2><p id="listing-summary">${escape(draft.summary)}</p><span class="fine">${format.label}</span></div></aside>
    </div>`;
}

export function rulePage(draft, tab, selected) {
  const { tabs, itemLabel, art, label } = formats[draft.format];
  const list = tab === 2 ? draft.cards : draft.items;
  const item = list[selected];
  const title = tab === 2 ? "Kartu" : itemLabel;
  const tabList = tabs.map((name, i) => button("rule-tab", name, {
    attrs: `data-value="${i}" aria-pressed="${i === tab}"`,
    className: i === tab ? "is-selected" : "",
  })).join("");
  const session = `<section class="panel"><h2>Pengaturan sesi</h2><fieldset class="block-fields" ${draft.readOnly ? "disabled" : ""}>
    ${field(draft.format === "seek" ? "Durasi fase cari (menit)" : "Durasi sesi (menit)", "session-duration", draft.session.duration, 'type="number" min="1" data-field="session" data-key="duration"')}
    <div class="input-grid">
      ${field("Jumlah pemain", "session-players", draft.session.players, 'type="number" min="2" data-field="session" data-key="players"')}
      ${field(draft.format === "seek" ? "Radius zona sembunyi (m)" : "Radius check-in (m)", "session-radius", draft.session.radius, 'type="number" min="1" data-field="session" data-key="radius"')}
    </div>
  </fieldset></section>`;
  const listPanel = `<section class="panel"><h2>${title}</h2>
    ${list.length ? list.map((entry, i) => `<button class="rule-row" type="button" data-action="rule-item" data-value="${i}" aria-pressed="${i === selected}">
      <span class="row-name">${icon(tab === 2 ? "cards" : "book")}<strong>${escape(entry.title || "Tanpa judul")}</strong></span>${icon("arrow")}
    </button>`).join("") : `<p>Belum ada ${title.toLowerCase()}. Tambahkan satu untuk paket ini.</p>`}
    ${!draft.readOnly ? button("add-rule", "Tambah " + title, { iconName: "plus", className: "quiet" }) : ""}
  </section>`;
  const editor = item ? `<section class="panel"><h2>Edit ${title}</h2><fieldset class="block-fields" ${draft.readOnly ? "disabled" : ""}>
    ${field("Judul", "rule-title", item.title, 'data-field="rule" data-key="title"')}
    ${textarea(tab === 2 ? "Efek kartu" : "Instruksi untuk pemain", "rule-text", item.text, 'data-field="rule" data-key="text"')}
    ${button("remove-rule", "Hapus " + title, { iconName: "delete", className: "quiet destructive", attrs: draft.readOnly ? "disabled" : "" })}
  </fieldset></section>` : "";
  return heading("Aturan & Kartu", "Susun sesi dan materi yang akan dipakai pemain.") +
    `<div class="tabs" role="group" aria-label="Bagian aturan">${tabList}</div><div class="form-layout">
      <div class="stack">${tab === 0 ? session : listPanel + editor}</div>
      <aside class="panel preview-card"><img src="${artRoot + (tab === 2 ? "seek-rewards.webp" : art)}" alt="">
      <div class="card-body"><span class="fine">Pratinjau pemain · ${label}</span><h2 id="rule-preview-title">${escape(tab === 0 ? draft.title : item?.title || "Belum ada item")}</h2>
      <p id="rule-preview-text">${escape(tab === 0 ? `${draft.session.players} pemain · ${draft.session.duration} menit` : item?.text || "Pilih item untuk melihat pratinjau.")}</p></div></aside>
    </div>`;
}

export function objectsView(objects, selected, query) {
  const q = query.trim().toLowerCase();
  const matches = objects.filter(object => `${object.name} ${object.kind}`.toLowerCase().includes(q));
  if (matches.length === 0) return '<p class="inline-note" style="padding-block:10px">Tidak ada objek yang sesuai.</p>';
  return matches.map(object => `<button class="object-row" type="button" data-action="object" data-value="${object.id}" aria-pressed="${object.id === selected}">
    <span class="row-name">${object.icon ? `<img src="${tokenRoot + object.icon}.svg" alt="">` : icon("area")}<span><strong>${escape(object.name)}</strong><small>${object.kind}</small></span></span>
    <span class="row-state">${object.reviewed === false ? icon("alert") + "Perlu cek" : object.type === "zone" ? `${object.shape.length} sudut` : object.type === "boundary" ? icon("area") : icon("check")}</span></button>`).join("");
}
