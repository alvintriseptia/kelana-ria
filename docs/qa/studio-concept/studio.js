import { paintBasemap } from "./basemap.js";
import { formats, makeDraft, steps, tokenRoot } from "./fixtures.js";
import { geometryFindings, validShape } from "./geometry.js";
import { $, button, entry, escape, field, heading, icon, iconButton, infoPage, nav, objectsView, rulePage, textarea } from "./ui.js";

const localKey = "kelana-studio-concept-draft-v1";
const narrow = matchMedia("(max-width: 1099px)");
const page = $("page");
const mapPage = $("map-page");
const inspector = $("inspector");
const sheet = $("sheet");
const primary = $("primary");
const asset = name => tokenRoot + name + ".svg";
const pluralObject = format => format === "claim" ? "Landmark" : "Stasiun atau POI";
const draftMetaFields = { "draft-title": "title", "draft-city": "city", "draft-author": "author" };
const fieldLabels = {
  "draft-title": "Judul", "draft-city": "Kota", "draft-author": "Nama Kreator", "draft-summary": "Ringkasan",
  "session-radius": "Radius", "session-duration": "Durasi", "session-players": "Jumlah Pemain",
  "rule-title": "Judul Item", "rule-text": "Instruksi Item",
};
const state = {
  draft: null, saved: restore(), step: 0, status: "saved", tab: 0, selected: "literasi", item: 0, query: "",
  inspector: false, mode: null, zoom: 1, mapUnavailable: false, validated: false,
  failNext: false, error: "", retrySave: null, suggestion: false, addKind: null, nextId: 1, objectEdits: new Map(),
};
paintBasemap($("basemap"));
$("more-button").innerHTML = icon("more");

function restore() {
  try {
    const draft = JSON.parse(localStorage.getItem(localKey));
    return draft && Object.hasOwn(formats, draft.format) && typeof draft.title === "string" ? draft : null;
  } catch {
    return null;
  }
}

function saveLocally() {
  state.saved = structuredClone(state.draft);
  try {
    localStorage.setItem(localKey, JSON.stringify(state.saved));
  } catch {
    // The simulation still works when browser storage is unavailable.
  }
}

function announce(message) {
  $("announcement").textContent = message;
}

function startDraft(format, readOnly = false, imported, persist = !readOnly) {
  closePanels();
  state.draft = makeDraft(format, readOnly, imported);
  state.status = "saved";
  state.zoom = 1;
  state.tab = 0;
  state.item = 0;
  state.selected = "literasi";
  state.query = "";
  state.validated = false;
  state.mapUnavailable = false;
  state.error = "";
  state.objectEdits.clear();
  if (persist) saveLocally();
  go(1);
}

function markDirty() {
  state.status = "dirty";
  state.validated = false;
  state.error = "";
  renderChrome();
}

function saveThen(destination, afterSave) {
  if (!state.draft || state.status === "saving" || state.draft.readOnly) return;
  state.retrySave = { destination, afterSave };
  state.status = "saving";
  state.error = "";
  renderChrome();
  setTimeout(() => {
    if (state.failNext) {
      state.failNext = false;
      state.status = "failed";
      state.error = "Draf belum tersimpan. Perubahanmu masih di sini.";
      renderChrome();
      announce(state.error);
      return;
    }
    state.status = "saved";
    saveLocally();
    renderChrome();
    announce("Draf tersimpan.");
    if (destination !== undefined) go(destination);
    afterSave?.();
  }, 310);
}

function closeInspector() {
  if (inspector.open) inspector.close();
  state.inspector = false;
}

function closePanels() {
  closeInspector();
  if (sheet.open) sheet.close();
  $("more").open = false;
  state.mode = null;
  state.addKind = null;
}

function cancelGeometry() {
  const edit = state.mode;
  if (edit?.newZone) {
    state.draft.zones = state.draft.zones.filter(zone => zone.id !== edit.id);
    state.selected = edit.previous;
  }
  state.mode = null;
  state.addKind = null;
}

function go(step, focus = true) {
  if (state.status === "saving") return;
  closePanels();
  state.step = step;
  state.error = "";
  render();
  if (focus) {
    $("page-title")?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

function protectMapEdits(destination) {
  if (state.mode) {
    openSheet("Akhiri pengeditan peta", '<p>Selesaikan atau batalkan gambar sebelum melanjutkan.</p>');
    return true;
  }
  if (destination === state.step || !state.objectEdits.size) return false;
  const [id] = state.objectEdits.keys();
  const instruction = destination === "clone"
    ? "Buka detail untuk menerapkan perubahan, atau buang perubahan detail untuk membuat versi baru."
    : "Buka detail yang masih diedit atau buang perubahan pada detail objek.";
  openSheet("Perubahan belum diterapkan", `<p>${instruction}</p>` +
    button("resume-object-edit", "Buka Detail", { attrs: `data-value="${id}"` }) +
    button("discard-object-edits", "Buang Perubahan Detail", { className: "destructive", attrs: `data-value="${destination}"` }));
  return true;
}

function goToStep(step) {
  if (protectMapEdits(step)) return;
  if (state.status === "dirty" || state.status === "failed") {
    saveThen(step);
    return;
  }
  go(step);
}

function selectObject(id, { focus = true, reveal = true } = {}) {
  const object = allObjects().find(item => item.id === id);
  if (!object) return;
  state.selected = id;
  state.inspector = reveal;
  renderMap();
  if (focus && reveal) $("inspector-title")?.focus({ preventScroll: true });
}

function allObjects() {
  const draft = state.draft;
  return [
    ...draft.points, ...draft.zones,
    { id: "batas", type: "boundary", kind: "Batas", name: "Batas area permainan", shape: draft.boundary },
  ];
}

function newId(prefix) {
  const existing = new Set(allObjects().map(object => object.id));
  let id;
  do id = `${prefix}-${state.nextId++}`;
  while (existing.has(id));
  return id;
}

function findings() {
  const draft = state.draft;
  const result = Object.entries(draftMetaFields).flatMap(([fieldId, key]) =>
    draft[key]?.trim() ? [] : [{ severity: "error", step: 1, field: fieldId, text: "Lengkapi judul, kota, dan nama kreator." }]);
  result.push(...geometryFindings(draft).map(finding => ({ ...finding, severity: "error", step: 2 })));
  for (const point of draft.points.filter(item => !item.reviewed)) {
    result.push({ severity: "error", step: 2, id: point.id, field: "point-review", text: `Cek akses di ${point.name} dan catat hasilnya.` });
  }
  if (draft.session.duration <= 0) result.push({ severity: "error", step: 3, field: "session-duration", text: "Durasi sesi harus lebih dari nol." });
  if (draft.session.players < 2) result.push({ severity: "error", step: 3, field: "session-players", text: "Masukkan sedikitnya dua pemain untuk contoh ini." });
  if (draft.session.radius < 1) result.push({ severity: "error", step: 3, field: "session-radius", text: "Radius harus lebih dari nol dalam simulasi ini." });
  for (const [list, tab] of [[draft.items, 1], [draft.cards, 2]]) {
    if (!list.length) result.push({ severity: "error", step: 3, tab, text: tab === 1 ? "Tambahkan sedikitnya satu tugas." : "Tambahkan sedikitnya satu kartu." });
    list.forEach((item, index) => {
      if (!item.title.trim()) result.push({ severity: "error", step: 3, tab, index, field: "rule-title", text: `Isi judul item ${index + 1}.` });
      if (!item.text.trim()) result.push({ severity: "error", step: 3, tab, index, field: "rule-text", text: `Isi instruksi item ${index + 1}.` });
    });
  }
  if (!draft.summary.trim()) result.push({ severity: "warning", step: 1, field: "draft-summary", text: "Tambahkan ringkasan agar pemain tahu tujuan permainan." });
  return result;
}

function renderChrome() {
  const { draft, step, status, validated, error } = state;
  const editor = Boolean(step && draft);
  const isMap = step === 2;
  $("shell").classList.toggle("editing", editor);
  $("rail").hidden = !editor;
  $("more").hidden = !editor;
  $("draft-label").hidden = !editor;
  $("save-status").textContent = "";
  const label = $("draft-label");
  if (editor) {
    label.innerHTML = `<strong>${escape(draft.title || "Draf tanpa judul")}</strong><small>v${draft.version} · ${escape(draft.status)}</small>`;
    const states = {
      saved: ["check", "Tersimpan"], dirty: ["edit", "Belum tersimpan"],
      saving: ["clock", "Menyimpan…"], failed: ["alert", "Gagal simpan"], validating: ["clock", "Memeriksa…"],
    };
    $("save-status").dataset.state = status;
    $("save-status").innerHTML = draft.readOnly ? icon("book") + " Hanya baca" : icon(states[status][0]) + " " + states[status][1];
    const issues = findings();
    const readiness = steps.map((_, index) => {
      if (issues.some(item => item.step === index + 1 && item.severity === "error")) return "Perlu perhatian";
      return index < 3 || validated ? "Siap" : "Belum diperiksa";
    });
    $("steps").innerHTML = nav(state.step, readiness);
    const nextAction = ["", "Lanjut ke Peta", "Lanjut ke Aturan", "Lanjut ke Validasi"][step];
    const canSubmit = !issues.some(item => item.severity === "error");
    const action = draft.readOnly ? "clone" : status === "failed" ? "retry" : step < 4 ? "next"
      : !validated || status === "dirty" ? "validate" : "submit";
    const title = draft.readOnly ? (draft.status === "Diajukan" ? "Kembali ke Draf" : "Buat Versi Baru")
      : status === "failed" ? "Coba Simpan Lagi" : status === "saving" ? "Menyimpan…"
        : status === "validating" ? "Memeriksa…" : step < 4
          ? status === "dirty" ? "Simpan & Lanjut" : nextAction
          : !validated || status === "dirty" ? status === "dirty" ? "Simpan & Periksa" : "Periksa Draf" : "Ajukan Tinjauan";
    primary.dataset.action = draft.status === "Diajukan" ? "home" : action;
    primary.innerHTML = `<span>${escape(title)}</span>${icon(status === "saving" || status === "validating" ? "clock" : "arrow")}`;
    primary.disabled = status === "saving" || status === "validating" || (step === 4 && !canSubmit && action === "submit") || Boolean(state.mode || state.addKind);
    if (primary.disabled && action === "submit") primary.setAttribute("aria-describedby", "submit-reason");
    else primary.removeAttribute("aria-describedby");
    $("draft-menu").innerHTML = button("home", "Semua Draf", { iconName: "back" }) +
      (!draft.readOnly ? button("save", "Simpan Draf", { iconName: "check", attrs: state.mode || state.addKind ? "disabled" : "" }) : "") +
      button("export", "Ekspor JSON", { iconName: "file" }) + button("clone", "Buat Versi Baru", { iconName: "plus" }) +
      (isMap ? button("map-failure", state.mapUnavailable ? "Pulihkan peta" : "Simulasikan peta gagal", { iconName: "layers" }) : "") +
      (!draft.readOnly ? '<hr>' + button("fail-save", "Simulasikan gagal simpan", { iconName: "alert" }) : "");
  }
  primary.hidden = !editor;
  const feedback = $("feedback");
  feedback.hidden = !error;
  feedback.className = "feedback" + (status === "failed" ? " error" : "");
  feedback.innerHTML = error ? `<span>${icon("alert")} ${escape(error)}</span>${button("dismiss-feedback", "Tutup", { className: "quiet" })}` : "";
}

function render() {
  renderChrome();
  const { draft, step, tab, item } = state;
  mapPage.hidden = step !== 2;
  page.hidden = step === 2;
  if (!step) page.innerHTML = entry(state.saved);
  if (step === 1) page.innerHTML = infoPage(draft);
  if (step === 2) {
    page.innerHTML = "";
    renderMap();
  }
  if (step === 3) page.innerHTML = rulePage(draft, tab, item);
  if (step === 4) page.innerHTML = validationView();
  if (step > 0) {
    const first = $("page-title");
    if (first && !isMobileTitleAdded(first)) {
      first.insertAdjacentHTML("beforebegin", `<span class="mobile-draft">${escape(draft.title)} · v${draft.version}</span>`);
    }
  }
}

function isMobileTitleAdded(title) {
  return title.previousElementSibling?.classList.contains("mobile-draft");
}

function polygonMarkup(object, points, active) {
  const coords = points.map(point => point.join(",")).join(" ");
  const stroke = object.type === "boundary" ? "#49705b" : active ? "#336747" : "#66875f";
  const fill = object.type === "boundary" ? "none" : active ? "#95bf7190" : "#afcfa368";
  return `<polygon points="${coords}" fill="${fill}" stroke="${stroke}" vector-effect="non-scaling-stroke" stroke-width="${active ? 2 : 1.4}" ${object.type === "boundary" ? 'stroke-dasharray="7 5"' : ""}/>`;
}

function geometryControls() {
  const { mode, addKind } = state;
  const modeHelp = $("mode-help");
  modeHelp.hidden = !mode && !addKind;
  if (addKind) {
    modeHelp.innerHTML = '<p>Pilih tempat pada peta atau mulai dari posisi contoh dan sesuaikan koordinat.</p>' +
      button("place-default", "Pakai Posisi Contoh", { iconName: "pin" }) + button("cancel-map-edit", "Batal", { iconName: "close" });
    return;
  }
  if (!mode) return;
  const vertex = mode.vertex;
  modeHelp.innerHTML = `<p><strong>${mode.points.length} sudut</strong> · ${vertex === null ? "Klik peta untuk tambah sudut. Pilih kotak untuk memindahkannya." : "Klik peta atau gunakan tombol arah untuk memindahkan sudut."}</p>` +
    button("undo-vertex", "Urungkan", { iconName: "redo", attrs: mode.history.length ? "" : "disabled" }) +
    (vertex !== null ? `<div class="vertex-tools" aria-label="Geser sudut">
      ${["Kiri", "Atas", "Bawah", "Kanan"].map((dir, i) => button("move-vertex", dir, { attrs: `data-value="${i}"` })).join("")}
      ${button("remove-vertex", "Hapus sudut", { className: "quiet destructive" })}</div>` : "") +
    button("add-default-vertex", "Tambah sudut", { className: "quiet", iconName: "plus" }) +
    button("cancel-map-edit", "Batal") +
    button("finish-geometry", "Selesai Gambar", { attrs: mode.points.length < 3 ? "disabled" : "" });
}

function renderMap() {
  const { draft, selected, mapUnavailable, zoom, mode } = state;
  const objects = allObjects();
  const selectedObject = objects.find(object => object.id === selected);
  $("map-heading").innerHTML = heading("Peta & Lokasi", "Tentukan area main, titik awal, dan tempat yang akan digunakan pemain.",
    button("assistant", "Asisten AI", { iconName: "sparkle", attrs: 'aria-haspopup="dialog"' }));
  $("tools").innerHTML = button("select-mode", "Pilih", { iconName: "click", attrs: `aria-pressed="${!mode && !state.addKind}"` }) +
    button("add-point", "Tambah Titik", { iconName: "pin", attrs: draft.readOnly || mapUnavailable ? "disabled" : "" }) +
    (draft.format === "claim" ? button("zones", "Zona", { iconName: "layers", attrs: `aria-pressed="${selectedObject?.type === "zone"}"` }) : "") +
    button("boundary", "Batas", { iconName: "area", attrs: `aria-pressed="${selected === "batas"}"` }) +
    '<span class="tool-divider"></span>' + button("map-utilities", "Alat Peta", { iconName: "more", attrs: 'aria-haspopup="dialog"' }) +
    button("open-inspector", "Detail", { iconName: "dock", className: "mobile-inspector", attrs: 'aria-haspopup="dialog"' });
  $("map").hidden = mapUnavailable;
  $("map").classList.toggle("is-drawing", Boolean(mode || state.addKind));
  $("map-fallback").hidden = !mapUnavailable;
  $("world").style.transform = `scale(${zoom})`;
  $("geometry").innerHTML = [
    ...objects.filter(obj => obj.type === "zone" || obj.type === "boundary").map(object => {
      const shape = mode?.id === object.id ? mode.points : object.shape;
      return polygonMarkup(object, shape, object.id === selected);
    }),
  ].join("");
  $("pins").innerHTML = mode ? mode.points.map(([x, y], index) =>
    `<button type="button" class="vertex" style="left:${x / 9}%;top:${y / 5}%" data-action="vertex" data-value="${index}"
      aria-label="Sudut ${index + 1}" aria-pressed="${mode.vertex === index}"></button>`).join("")
    : draft.points.map(location => `<button class="map-pin" type="button" data-action="object" data-value="${location.id}"
      style="left:${location.at[0] / 9}%;top:${location.at[1] / 5}%" aria-label="${escape(location.name)} pada peta"
      aria-pressed="${location.id === selected}"><img src="${asset(location.icon)}" alt=""></button>`).join("");
  $("map-buttons").innerHTML = iconButton("zoom-in", "Perbesar", "plus") + iconButton("zoom-out", "Perkecil", "minus") +
    iconButton("reset-map", "Atur ulang tampilan", "locate");
  $("map-legend").innerHTML = '<span><i class="swatch"></i> Batas area</span>' +
    (draft.format === "claim" ? '<span><i class="swatch zone"></i> Zona</span>' : "") +
    '<span><i class="swatch pin"></i> Titik permainan</span>';
  $("objects-header").innerHTML = `<h2 id="objects-title">${draft.format === "claim" ? "Zona & titik" : "Titik permainan"}</h2>
    <input type="search" id="object-search" aria-label="Cari objek peta" placeholder="Cari objek" value="${escape(state.query)}">`;
  $("objects").innerHTML = objectsView(objects, selected, state.query);
  geometryControls();
  renderInspector(selectedObject);
  const title = $("page-title");
  if (!isMobileTitleAdded(title)) title.insertAdjacentHTML("beforebegin", `<span class="mobile-draft">${escape(draft.title)} · v${draft.version}</span>`);
}

function renderInspector(object) {
  const { draft, mode, selected, mapUnavailable } = state;
  const shouldOpen = !mode && (narrow.matches ? state.inspector : true);
  if (!shouldOpen && inspector.open) inspector.close();
  if (!shouldOpen) return;
  const disabled = draft.readOnly ? "disabled" : "";
  const top = `<header><h2 id="inspector-title" tabindex="-1">${escape(object?.name || "Detail objek")}</h2>
    ${iconButton("close-inspector", "Tutup detail", "close")}</header>`;
  const close = top.replace('class="icon-btn" data-action="close-inspector"', 'class="icon-btn close-inspector" data-action="close-inspector"');
  if (!object) {
    inspector.innerHTML = close + '<div class="inspector-body"><p>Pilih titik atau zona dari peta dan daftar objek.</p></div>';
  } else if (object.type === "zone" || object.type === "boundary") {
    const issues = geometryFindings(draft).filter(item => item.id === selected);
    inspector.innerHTML = close + `<div class="inspector-body"><span class="badge">${object.kind}</span>
      <p>${object.shape.length} sudut${object.type === "zone" ? ` · ${draft.points.filter(point => point.zone === selected).length} landmark` : ""}</p>
      ${issues.map(item => `<p class="notice error">${escape(item.text)}</p>`).join("")}
      ${object.type === "zone" ? field("Nama zona", "object-name", object.name, disabled) : ""}
      <div class="inspector-footer">
        ${button("edit-geometry", object.shape.length ? "Edit Sudut" : "Gambar Zona", { iconName: "edit", attrs: draft.readOnly || mapUnavailable ? "disabled" : "" })}
        ${object.type === "zone" ? button("apply-object", "Terapkan", { attrs: disabled }) : ""}
      </div>
      ${mapUnavailable ? '<p class="inline-note">Pulihkan peta untuk mengubah bentuk.</p>' : ""}
      ${object.type === "zone" ? button("new-zone", "Tambah Zona", { className: "quiet", iconName: "plus", attrs: disabled }) : ""}
      </div>`;
  } else {
    inspector.innerHTML = close + `<div class="inspector-body"><span class="badge">${object.kind}</span>
      <fieldset class="block-fields" ${disabled}>
        ${field("Nama", "object-name", object.name, 'maxlength="120"')}
        ${object.type === "landmark" ? `<label for="object-zone">Zona<select id="object-zone">${draft.zones.map(zone =>
          `<option value="${zone.id}" ${object.zone === zone.id ? "selected" : ""}>${escape(zone.name)}</option>`).join("")}</select></label>` : ""}
        <div class="coordinates">${field("Posisi X (simulasi)", "object-x", object.at[0], 'type="number" min="0" max="900"')}
        ${field("Posisi Y (simulasi)", "object-y", object.at[1], 'type="number" min="0" max="500"')}</div>
        ${textarea("Catatan akses publik", "object-notes", object.notes)}
        <div class="check-panel"><label class="checkbox"><input type="checkbox" id="point-review" ${object.reviewed ? "checked" : ""}> Sudah cek di lapangan</label>
        <p>${object.reviewed ? "Catatan ini ikut diperiksa saat tinjauan." : "Cek akses dan kondisi di lokasi. Isi catatan sebelum menandai selesai."}</p></div>
      </fieldset>
      <div class="inspector-footer">
        ${button("apply-object", "Terapkan Perubahan", { iconName: "check", attrs: disabled })}
      </div>
      ${object.type !== "start" ? button("delete-object", "Hapus Titik", { iconName: "delete", className: "quiet destructive", attrs: disabled }) : ""}
      </div>`;
  }
  for (const [id, value] of Object.entries(state.objectEdits.get(selected) ?? {})) {
    const control = $(id);
    if (!control) continue;
    if (control.type === "checkbox") control.checked = value;
    else control.value = value;
  }
  if (object?.type !== "boundary") inspector.insertAdjacentHTML("beforeend",
    '<p id="object-edit-status" class="status object-edit-status" role="status"' +
    (state.objectEdits.has(selected) ? '>Perubahan detail belum diterapkan</p>' : ' hidden></p>'));
  if (!inspector.open) narrow.matches ? inspector.showModal() : inspector.show();
}

function validationView() {
  const { draft, validated } = state;
  const list = findings();
  const blocking = list.filter(item => item.severity === "error");
  const advisory = list.filter(item => item.severity === "warning");
  const summary = !validated ? "Jalankan pemeriksaan untuk mengetahui kesiapan draf."
    : blocking.length ? `Ada ${blocking.length} perbaikan wajib${advisory.length ? ` dan ${advisory.length} saran` : ""}.`
      : advisory.length ? `Draf siap ditinjau. Ada ${advisory.length} saran opsional.` : "Draf siap diajukan untuk tinjauan.";
  const waitLabel = !validated || blocking.length ? '<p id="submit-reason" class="fine">Selesaikan pemeriksaan dan perbaikan wajib untuk uji coba dan pengajuan.</p>' : "";
  return heading("Validasi & Ajukan", "Periksa draf, lalu uji permainan atau kirim ke peninjau.") +
    `<div class="form-layout"><div class="stack">
      <section class="panel"><h2>Hasil pemeriksaan</h2><p data-validation-summary>${summary}</p>
      ${validated && list.length ? '<div style="margin-top:12px">' + list.map((item, i) => `<div class="finding">
        <div><span class="badge">${item.severity === "error" ? "Wajib" : "Saran"}</span><p>${escape(item.text)}</p></div>
        ${button("jump", "Buka " + (item.id ? allObjects().find(object => object.id === item.id)?.name ?? "Objek" : fieldLabels[item.field] ?? "Bagian"), { iconName: "arrow", attrs: `data-value="${i}"` })}</div>`).join("") + '</div>' : ""}
      ${validated ? button("validate", "Periksa Ulang", { iconName: "redo", className: "quiet" }) : ""}</section>
      <section class="panel"><h2>Cek lapangan</h2>
        ${draft.points.map(point => `<div class="ready-row">${icon(point.reviewed ? "check" : "alert")}<div><strong>${escape(point.name)}</strong><p>${point.reviewed ? "Sudah dicek" : "Perlu cek akses publik"}</p></div></div>`).join("")}
      </section>
      </div><aside class="stack">
      <section class="panel"><h2>Uji coba draf</h2><p>Pratinjau alur permainan dari versi yang diperiksa.</p>
        ${button("playtest", "Buka Uji Coba", { iconName: "play", attrs: !validated || blocking.length ? 'disabled aria-describedby="submit-reason"' : "" })}
        ${waitLabel}
      </section>
      <section class="panel"><h2>Tinjauan editorial</h2><p>${draft.status === "Diajukan" ? "Draf latihan sudah dikirim. Menunggu peninjau." : "Peninjau memeriksa akses publik, isi permainan, dan aturan sebelum terbit."}</p></section></aside>
    </div>`;
}

function openSheet(title, content, dock = false) {
  if (inspector.matches(":modal")) closeInspector();
  if (sheet.open) sheet.close();
  sheet.classList.toggle("as-dock", dock);
  sheet.innerHTML = `<header><h2 id="sheet-title">${escape(title)}</h2>${iconButton("close-sheet", "Tutup panel", "close")}</header>
    <div class="sheet-body">${content}</div>`;
  if (dock && !narrow.matches) sheet.show();
  else sheet.showModal();
}

function startGeometry(newZone = false, previous) {
  const selected = allObjects().find(item => item.id === state.selected);
  if (!selected?.shape || state.draft.readOnly || state.mapUnavailable) return;
  closeInspector();
  state.mode = { id: selected.id, points: structuredClone(selected.shape), history: [], vertex: null, newZone, previous };
  state.addKind = null;
  setZoom(1);
  renderChrome();
  renderMap();
  $("mode-help").scrollIntoView({ block: "nearest" });
  announce("Mode edit sudut.");
}

function pushPoint(point) {
  const { mode } = state;
  if (!mode) return;
  mode.history.push({ points: structuredClone(mode.points), vertex: mode.vertex });
  if (mode.vertex === null) mode.points.push(point);
  else mode.points[mode.vertex] = point;
  renderMap();
}

function setZoom(value) {
  state.zoom = Math.min(1.8, Math.max(1, value));
  $("world").style.transform = `scale(${state.zoom})`;
}

function checkDraft() {
  if (state.status === "dirty" || state.status === "failed") {
    saveThen(undefined, checkDraft);
    return;
  }
  if (state.status !== "saved") return;
  state.status = "validating";
  renderChrome();
  setTimeout(() => {
    state.validated = true;
    state.status = "saved";
    render();
    announce(page.querySelector("[data-validation-summary]")?.textContent ?? "Pemeriksaan selesai.");
  }, 280);
}

function applyObject() {
  const object = allObjects().find(item => item.id === state.selected);
  const name = $("object-name");
  if (!object || !name || !name.value.trim()) {
    name?.reportValidity();
    return;
  }
  let recheck = false;
  if (object.at) {
    const coordinates = [$("object-x"), $("object-y")];
    for (const input of coordinates) {
      input.required = true;
      if (!input.reportValidity()) return;
    }
    const notes = $("object-notes").value.trim();
    const reviewed = $("point-review").checked;
    const position = coordinates.map(input => Number(input.value));
    const moved = position.some((value, index) => value !== object.at[index]);
    recheck = moved && (object.reviewed || reviewed);
    if (reviewed && !moved && !notes) {
      $("object-notes").setCustomValidity("Tambahkan catatan hasil cek lapangan.");
      $("object-notes").reportValidity();
      return;
    }
    object.notes = recheck ? "" : notes;
    object.reviewed = !moved && reviewed;
    object.at = position;
    if ($("object-zone")) object.zone = $("object-zone").value;
  }
  object.name = name.value.trim();
  state.objectEdits.delete(object.id);
  closeInspector();
  markDirty();
  renderMap();
  if (recheck) {
    state.error = "Posisi berubah. Cek akses di lokasi baru sebelum mengajukan draf.";
    renderChrome();
  }
  announce(recheck ? state.error : "Perubahan diterapkan. Simpan draf untuk meneruskan.");
}

function updateInput(event) {
  const control = event.target;
  const draft = state.draft;
  if (control.id === "object-search") {
    state.query = control.value;
    $("objects").innerHTML = objectsView(allObjects(), state.selected, state.query);
    return;
  }
  if (control.id === "object-notes") control.setCustomValidity("");
  if (inspector.contains(control) && control.id && !draft?.readOnly) {
    const edits = state.objectEdits.get(state.selected) ?? {};
    edits[control.id] = control.type === "checkbox" ? control.checked : control.value;
    state.objectEdits.set(state.selected, edits);
    if ($("object-edit-status")) {
      $("object-edit-status").hidden = false;
      $("object-edit-status").textContent = "Perubahan detail belum diterapkan";
    }
  }
  if (!draft || draft.readOnly || !control.dataset.field) return;
  const { field: fieldType, key } = control.dataset;
  const value = control.type === "number" ? Number(control.value) : control.value;
  if (fieldType === "meta") {
    draft[key] = value;
    if ($("listing-preview")) $("listing-preview").textContent = draft.title;
    if ($("listing-summary")) $("listing-summary").textContent = draft.summary;
  }
  if (fieldType === "session") {
    draft.session[key] = value;
    $("rule-preview-text").textContent = `${draft.session.players} pemain · ${draft.session.duration} menit`;
  }
  if (fieldType === "rule") {
    const list = state.tab === 2 ? draft.cards : draft.items;
    list[state.item][key] = value;
    $(key === "title" ? "rule-preview-title" : "rule-preview-text").textContent = value;
  }
  markDirty();
}

function advancedMap() {
  const { format, readOnly } = state.draft;
  const sourceAttrs = value => `data-value="${value}"${readOnly ? " disabled" : ""}`;
  openSheet("Alat Peta", (readOnly ? '<p>Versi ini hanya baca. Buat versi baru untuk menambahkan titik.</p>'
    : '<p>Pilih sumber titik atau batasi pengeditan dengan daftar objek.</p>') +
    (format === "seek" ? button("map-source", "Telusuri transit", { iconName: "locate", attrs: sourceAttrs("transit") }) : "") +
    button("map-source", "Kurasi tempat OSM", { iconName: "layers", attrs: sourceAttrs("osm") }) +
    button("map-failure", state.mapUnavailable ? "Pulihkan Peta" : "Simulasikan Peta Gagal", { iconName: "alert" }));
}

function assistant() {
  const proposal = state.suggestion;
  openSheet("Asisten AI", `<p>Usulan latihan menunggu pilihanmu. Periksa tempat baru sebelum menandai cek lapangan.</p>
    ${proposal ? '<div class="notice"><strong>Usulan · Taman Sagara</strong><p>Tambahkan sebagai ' +
      (state.draft.format === "claim" ? "landmark" : "POI") + ' yang perlu dicek.</p></div>' +
      button("add-suggestion", "Tambahkan ke Draf", { iconName: "plus", className: "primary", attrs: state.draft.readOnly ? "disabled" : "" })
      : textarea("Ide atau cuplikan panduan", "assistant-idea", "", 'placeholder="Contoh: tambah satu taman untuk rute kami"') +
      button("show-suggestion", "Lihat Usulan Latihan", { iconName: "sparkle", className: "primary" })}`, true);
}

function setAction(action, value) {
  const draft = state.draft;
  if (state.status === "saving" || state.status === "validating") return;
  $("more").open = false;
  switch (action) {
    case "new": return startDraft(value);
    case "readonly": return startDraft("claim", true);
    case "continue":
      if (state.saved) return startDraft(state.saved.format, state.saved.readOnly, structuredClone(state.saved), false);
      return;
    case "home": return goToStep(0);
    case "step": return goToStep(Number(value));
    case "next": return goToStep(state.step + 1);
    case "save": return saveThen();
    case "retry": return saveThen(state.retrySave?.destination, state.retrySave?.afterSave);
    case "fail-save":
      state.failNext = true;
      state.error = "Penyimpanan berikutnya akan gagal sekali dalam simulasi ini.";
      return renderChrome();
    case "dismiss-feedback":
      state.error = "";
      return renderChrome();
    case "close-sheet": return sheet.close();
    case "resume-object-edit":
      sheet.close();
      return selectObject(value);
    case "discard-object-edits":
      state.objectEdits.clear();
      sheet.close();
      return value === "clone" ? setAction("clone") : goToStep(Number(value));
    case "close-inspector": {
      closeInspector();
      const origin = state.inspectorOrigin;
      const target = origin && [...$(origin.region).querySelectorAll("button")].find(button =>
        button.dataset.action === origin.action && button.dataset.value === origin.value);
      return (target ?? $("tools").querySelector('[data-action="open-inspector"]'))?.focus();
    }
    case "open-inspector":
      state.inspector = true;
      renderMap();
      return $("inspector-title")?.focus();
    case "object": return !state.mode && !state.addKind && selectObject(value);
    case "select-mode": return setAction("cancel-map-edit");
    case "zones": return !state.mode && selectObject(draft.zones[0]?.id);
    case "boundary": return !state.mode && selectObject("batas");
    case "zoom-in": return setZoom(state.zoom + .2);
    case "zoom-out": return setZoom(state.zoom - .2);
    case "reset-map": return setZoom(1);
    case "edit-geometry": return startGeometry();
    case "vertex":
      if (state.mode) {
        state.mode.vertex = state.mode.vertex === Number(value) ? null : Number(value);
        renderMap();
        $("pins").querySelector(`[data-value="${Number(value)}"]`)?.focus();
      }
      return;
    case "move-vertex": {
      const mode = state.mode;
      if (!mode || mode.vertex === null) return;
      const offset = [[-15, 0], [0, -15], [0, 15], [15, 0]][Number(value)];
      const [x, y] = mode.points[mode.vertex];
      pushPoint([Math.min(900, Math.max(0, x + offset[0])), Math.min(500, Math.max(0, y + offset[1]))]);
      return $("mode-help").querySelector(`[data-value="${Number(value)}"]`)?.focus();
    }
    case "undo-vertex": {
      const change = state.mode?.history.pop();
      if (change) Object.assign(state.mode, change);
      return renderMap();
    }
    case "remove-vertex": {
      const mode = state.mode;
      if (!mode || mode.vertex === null) return;
      mode.history.push({ points: structuredClone(mode.points), vertex: mode.vertex });
      mode.points.splice(mode.vertex, 1);
      mode.vertex = null;
      return renderMap();
    }
    case "add-default-vertex": {
      const mode = state.mode;
      if (!mode) return;
      mode.vertex = null;
      const [x, y] = mode.points.at(-1) ?? [440, 230];
      const offset = [[16, 20], [28, -8], [8, 27], [-24, 10]][mode.points.length % 4];
      return pushPoint([Math.min(880, x + offset[0]), Math.min(480, y + offset[1])]);
    }
    case "finish-geometry":
      if (state.mode) {
        const { points, id } = state.mode;
        if (!validShape(points)) {
          state.error = "Gunakan sedikitnya tiga sudut berbeda tanpa sisi yang berpotongan.";
          return renderChrome();
        }
        if (id === "batas") draft.boundary = points;
        else draft.zones.find(item => item.id === id).shape = points;
        state.mode = null;
        markDirty();
        selectObject(id);
        announce("Bentuk disimpan ke draf. Periksa temuan pada detail objek.");
      }
      return;
    case "cancel-map-edit":
      cancelGeometry();
      renderChrome();
      renderMap();
      return;
    case "new-zone": {
      const id = newId("zona-baru");
      const previous = state.selected;
      draft.zones.push({ id, type: "zone", kind: "Zona", name: "Zona baru", shape: [] });
      state.selected = id;
      return startGeometry(true, previous);
    }
    case "add-point":
      return openSheet("Tambah Titik", `<p>Pilih jenis titik, lalu tentukan posisinya di peta.</p>
        ${(draft.format === "claim" ? ["landmark"] : ["station", "poi"]).map(kind => button("place-pin",
          { landmark: "Landmark", station: "Stasiun", poi: "POI" }[kind], { iconName: "pin", attrs: `data-value="${kind}"` })).join("")}`);
    case "place-pin":
      if (draft.readOnly) return;
      sheet.close();
      closeInspector();
      state.addKind = value;
      return render();
    case "place-default": return addPoint(state.addKind, [274, 249]);
    case "apply-object": return applyObject();
    case "delete-object":
      return openSheet("Hapus titik ini?", '<p>Titik tidak akan muncul lagi di peta setelah draf disimpan.</p>' +
        button("confirm-delete", "Hapus Titik", { className: "destructive", iconName: "delete" }));
    case "confirm-delete":
      draft.points = draft.points.filter(point => point.id !== state.selected);
      state.objectEdits.delete(state.selected);
      sheet.close();
      state.selected = draft.points[0]?.id;
      markDirty();
      return renderMap();
    case "map-utilities": return advancedMap();
    case "map-failure":
      if (sheet.open) sheet.close();
      state.mapUnavailable = !state.mapUnavailable;
      cancelGeometry();
      return render();
    case "map-source": return !draft.readOnly && openSheet(value === "transit" ? "Telusuri Transit" : "Kurasi Tempat OSM",
      `<p>Contoh hasil pencarian. Pilih untuk menempatkan titik di peta.</p>${button("place-pin", value === "transit" ? "Pilih Stasiun Contoh" : "Pilih Tempat Contoh",
        { iconName: "pin", attrs: `data-value="${value === "transit" ? "station" : draft.format === "claim" ? "landmark" : "poi"}"` })}`);
    case "assistant": return assistant();
    case "show-suggestion":
      state.suggestion = true;
      return assistant();
    case "add-suggestion":
      if (draft.readOnly) return;
      sheet.close();
      addPoint(draft.format === "claim" ? "landmark" : "poi", [185, 260], "Taman Sagara");
      state.suggestion = false;
      return;
    case "rule-tab":
      state.tab = Number(value);
      state.item = 0;
      render();
      return page.querySelector(`[data-action="rule-tab"][data-value="${state.tab}"]`)?.focus();
    case "rule-item":
      state.item = Number(value);
      render();
      return $("rule-title")?.focus();
    case "add-rule": {
      const list = state.tab === 2 ? draft.cards : draft.items;
      state.item = list.push({ title: "", text: "" }) - 1;
      markDirty();
      render();
      return $("rule-title")?.focus();
    }
    case "remove-rule":
      return openSheet("Hapus item aturan?", '<p>Item dalam draf akan dihapus setelah kamu menyimpan.</p>' +
        button("confirm-remove-rule", "Hapus Item", { className: "destructive", iconName: "delete" }));
    case "confirm-remove-rule": {
      const list = state.tab === 2 ? draft.cards : draft.items;
      list.splice(state.item, 1);
      state.item = Math.max(0, state.item - 1);
      sheet.close();
      markDirty();
      return render();
    }
    case "validate": return checkDraft();
    case "jump": {
      const finding = findings()[Number(value)];
      if (!finding) return;
      state.tab = finding.tab ?? 0;
      state.item = finding.index ?? 0;
      go(finding.step);
      if (finding.id) selectObject(finding.id);
      if (finding.field) $(finding.field)?.focus();
      else if (finding.tab) page.querySelector('[data-action="add-rule"]')?.focus();
      return;
    }
    case "playtest":
      return openSheet("Uji Coba Draf", `<p>${escape(formats[draft.format].label)} · ${draft.session.players} pemain · ${draft.session.duration} menit</p>
        <p>Simulasi uji coba siap dibuka dari versi draf ini.</p>${button("close-sheet", "Kembali ke Validasi")}`);
    case "submit":
      if (!state.validated || findings().some(item => item.severity === "error")) return;
      return openSheet("Ajukan untuk Tinjauan?", '<p>Versi latihan ini akan menjadi hanya baca saat menunggu tinjauan.</p>' +
        button("confirm-submit", "Ajukan Draf", { className: "primary", iconName: "check" }));
    case "confirm-submit":
      draft.status = "Diajukan";
      draft.readOnly = true;
      saveLocally();
      sheet.close();
      render();
      return announce("Draf diajukan.");
    case "clone":
      if (protectMapEdits("clone")) return;
      return startDraft(draft.format, false, { ...structuredClone(draft), version: draft.version + 1, status: "Draf", readOnly: false });
    case "export": {
      const link = document.createElement("a");
      link.download = "kelana-ria-draf-latihan.json";
      link.href = URL.createObjectURL(new Blob([JSON.stringify({ format: draft.format, title: draft.title, city: draft.city, summary: draft.summary }, null, 2)], { type: "application/json" }));
      link.click();
      return setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    case "import":
      return openSheet("Impor Draf JSON", `<p>Gunakan JSON latihan dari menu Ekspor atau tempel contoh di bawah.</p>
       ${textarea("Isi JSON", "import-json", '{"format":"seek","title":"Rute latihan baru"}')}
       <p id="import-error" role="alert"></p>${button("do-import", "Buka Draf", { className: "primary", iconName: "file" })}`);
    case "do-import": {
      try {
        const value = JSON.parse($("import-json").value);
        if (!Object.hasOwn(formats, value.format) || typeof value.title !== "string" || !value.title.trim()) throw new Error();
        return startDraft(value.format, false, { title: value.title.slice(0, 140),
          ...(typeof value.summary === "string" ? { summary: value.summary.slice(0, 500) } : {}) });
      } catch {
        $("import-error").textContent = "Pakai format claim atau seek dan isi judul draf.";
        return;
      }
    }
  }
}

function addPoint(kind, position, name) {
  if (state.draft.readOnly) return;
  const id = newId("titik");
  const label = { landmark: "Landmark", station: "Stasiun", poi: "POI" }[kind];
  state.draft.points.push({ id, type: kind, kind: label, name: name ?? label + " baru", notes: "", reviewed: false,
    at: position, icon: kind === "poi" ? "park" : kind, ...(kind === "landmark" ? { zone: state.draft.zones[0]?.id } : {}) });
  state.addKind = null;
  markDirty();
  selectObject(id);
}

$("all-drafts").innerHTML = icon("back") + "<span>Semua Draf</span>";
document.addEventListener("click", event => {
  const control = event.target.closest("button[data-action]");
  if (!control || control.disabled) return;
  const { action, value } = control.dataset;
  const region = control.closest("#pins, #objects, #tools");
  if (region && ["object", "open-inspector", "zones", "boundary"].includes(action)) {
    state.inspectorOrigin = { region: region.id, action, value };
  }
  setAction(action, value);
});
$("map").addEventListener("click", event => {
  if ((!state.mode && !state.addKind) || event.target.closest("button")) return;
  const rect = $("world").getBoundingClientRect();
  const point = [Math.round((event.clientX - rect.left) / rect.width * 900), Math.round((event.clientY - rect.top) / rect.height * 500)];
  if (state.mode) pushPoint(point);
  else addPoint(state.addKind, point);
});
document.addEventListener("input", updateInput);
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && sheet.open && !sheet.matches(":modal")) {
    sheet.close();
    $("map-heading").querySelector('[data-action="assistant"]')?.focus();
    return;
  }
  if (event.key === "Escape" && !sheet.open && !inspector.matches(":modal")) {
    if (state.mode || state.addKind) setAction("cancel-map-edit");
    $("more").open = false;
  }
});
inspector.addEventListener("cancel", event => {
  event.preventDefault();
  setAction("close-inspector");
});
narrow.addEventListener("change", () => {
  if (state.step !== 2) return;
  const active = document.activeElement;
  const focusedInspector = inspector.contains(active);
  if (focusedInspector) state.inspector = true;
  if (inspector.open) inspector.close();
  if (sheet.open && sheet.classList.contains("as-dock")) {
    sheet.close();
    if (narrow.matches) sheet.showModal();
    else sheet.show();
  }
  renderMap();
  if (focusedInspector && inspector.open) {
    const target = active.id ? $(active.id) : [...inspector.querySelectorAll("button")].find(button =>
      button.dataset.action === active.dataset.action);
    (target ?? $("inspector-title"))?.focus({ preventScroll: true });
  }
});
const query = new URLSearchParams(location.search);
if (Object.hasOwn(formats, query.get("format"))) {
  startDraft(query.get("format"), query.get("state") === "readonly", undefined, false);
  const initial = Math.max(1, Math.min(4, Number(query.get("step")) || 1));
  if (initial > 1) go(initial, false);
} else render();
