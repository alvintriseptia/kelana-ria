import { MAX_CLAIM_ZONE_VERTICES, type ClaimZonePolygon, type GeoCoordinate, type GeoSnapshot } from "@kelana-ria/contracts";

type Tool = "append" | "move" | "select";
type Layout = { points: GeoCoordinate[]; vertex: number | null };
export type StudioZoneEdit = Layout & { zoneId: string; tool: Tool; undo: Layout[] };
export type StudioZonePreview = Pick<StudioZoneEdit, "zoneId" | "points" | "vertex" | "tool">;

export function studioZoneShapes(snapshot: GeoSnapshot): ClaimZonePolygon[] {
  const shapes = snapshot.claimZonePolygons;
  return Array.isArray(shapes) ? shapes.filter(shape => shape && typeof shape.zoneId === "string") : [];
}

export function openedZoneRing(shape?: ClaimZonePolygon) {
  const ring = shape?.ring;
  if (!Array.isArray(ring) || ring.length > MAX_CLAIM_ZONE_VERTICES + 1 || !ring.every(validZoneCoordinate)) return [];
  const first = ring[0];
  const last = ring.at(-1);
  return ring.slice(0, first && last && first.latitude === last.latitude && first.longitude === last.longitude ? -1 : undefined);
}

export function validZoneCoordinate(point: GeoCoordinate) {
  return point && Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90 &&
    Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180;
}

export function changeZoneEdit(edit: StudioZoneEdit, next: Layout) {
  edit.undo.push({ points: edit.points, vertex: edit.vertex });
  if (edit.undo.length > 10) edit.undo.shift();
  edit.points = next.points;
  edit.vertex = next.vertex;
}

export function readZoneEdit(key: string): StudioZoneEdit | undefined {
  try {
    const state: StudioZoneEdit | null = JSON.parse(sessionStorage.getItem(key) ?? "null");
    const validLayout = (layout: Layout) => layout && Array.isArray(layout.points) &&
      layout.points.length <= MAX_CLAIM_ZONE_VERTICES && layout.points.every(validZoneCoordinate) &&
      (layout.vertex === null || Number.isInteger(layout.vertex) && layout.vertex >= 0 && layout.vertex < layout.points.length);
    if (state && typeof state.zoneId === "string" && ["append", "move", "select"].includes(state.tool) &&
        validLayout(state) && Array.isArray(state.undo) && state.undo.length <= 10 && state.undo.every(validLayout)) return state;
  } catch {
    // The edit remains usable in memory if the browser blocks session storage.
  }
}

export function writeZoneEdit(key: string, state?: StudioZoneEdit) {
  try {
    if (state) sessionStorage.setItem(key, JSON.stringify(state));
    else sessionStorage.removeItem(key);
  } catch {
    // The in-memory edit remains usable when storage is unavailable.
  }
}

export function clearZoneEdits(accountPrefix: string) {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(accountPrefix)) sessionStorage.removeItem(key);
    }
  } catch {
    // Nothing is accessible when session storage is unavailable.
  }
}

export function renderZoneGeometry(
  zoneId: string, shape: ClaimZonePolygon | undefined, edit: StudioZoneEdit | undefined, editable: boolean, mapFailed: boolean,
) {
  if (!edit || edit.zoneId !== zoneId) {
    const count = openedZoneRing(shape).length;
    return `<section class="studio-zone-shape" aria-label="Batas zona" data-zone-shape>
      <h5 id="st-zone-shape-heading" tabindex="-1">Batas zona</h5>
      <p>${count >= 3 ? `${count} sudut tersimpan` : "Batas zona belum tersedia."}</p>
      ${editable ? edit ?
        '<button type="button" class="secondary" data-zone-edit="resume">Lanjutkan batas zona yang sedang diedit</button>' :
        `<button type="button" class="primary" data-zone-edit="begin">${count ? "Sunting Batas Zona" : "Gambar Batas Zona"}</button>` : ""}
    </section>`;
  }
  const point = edit.vertex === null ? undefined : edit.points[edit.vertex];
  const canAdd = edit.points.length < MAX_CLAIM_ZONE_VERTICES;
  return `<section class="studio-zone-shape" aria-label="Batas zona" data-zone-shape>
    <h5 id="st-zone-shape-heading" tabindex="-1">Sunting batas zona</h5>
    <p class="studio-zone-stage">Batas belum disimpan · ${edit.points.length} sudut</p>
    ${mapFailed ? "<p>Peta belum dimuat. Gunakan koordinat untuk menyunting batas.</p>" : `<div class="studio-section-tabs" role="group" aria-label="Alat batas zona">
      <button type="button" data-zone-edit="append" aria-pressed="${edit.tool === "append"}" ${canAdd ? "" : "disabled"}>Tambah di Peta</button>
      <button type="button" data-zone-edit="move" aria-pressed="${edit.tool === "move"}" ${point ? "" : "disabled"}>Pindah di Peta</button>
      <button type="button" data-zone-edit="select" aria-pressed="${edit.tool === "select"}">Pilih Sudut</button>
    </div>`}
    ${edit.points.length ? `<label class="rb-field"><span>Sudut batas</span><select data-zone-vertex>
      <option value="">Koordinat baru</option>
      ${edit.points.map((coord, i) =>
        `<option value="${i}" ${edit.vertex === i ? "selected" : ""}>Sudut ${i + 1} · ${coord.latitude.toFixed(5)}, ${coord.longitude.toFixed(5)}</option>`).join("")}
    </select></label>` : ""}
    <div class="rb-grid-2">
      <label class="rb-field"><span>Lintang sudut zona</span><input id="ed-zone-vertex-lat" type="number" step="any" min="-90" max="90" value="${point?.latitude ?? ""}"></label>
      <label class="rb-field"><span>Bujur sudut zona</span><input id="ed-zone-vertex-lng" type="number" step="any" min="-180" max="180" value="${point?.longitude ?? ""}"></label>
    </div>
    <div class="rb-actions">
      <button type="button" class="secondary" data-zone-edit="coordinates" ${!point && !canAdd ? "disabled" : ""}>${point ? "Terapkan koordinat" : "Tambah dari koordinat"}</button>
      <button type="button" class="secondary" data-zone-edit="insert" ${point && edit.points.length >= 2 && canAdd ? "" : "disabled"}>Sisipkan setelah sudut</button>
      <button type="button" class="secondary" data-zone-edit="remove" ${point ? "" : "disabled"}>Hapus sudut</button>
      <button type="button" class="studio-tool" data-zone-edit="undo" ${edit.undo.length ? "" : "disabled"}>Urungkan sudut</button>
    </div>
    <div class="rb-actions">
      <button type="button" class="primary" data-zone-edit="finish" ${edit.points.length >= 3 ? "" : "disabled"}>Simpan Batas Zona</button>
      <button type="button" class="secondary" data-zone-edit="cancel">Batalkan pengeditan</button>
    </div>
    ${edit.points.length < 3 ? '<p>Tambahkan minimal tiga sudut untuk menyimpan batas.</p>' : ""}
  </section>`;
}

export function zoneDraftAccountPrefix(account: string) {
  return `kelana-zone-edit:${encodeURIComponent(account)}:`;
}

export function zoneDraftStorageKey(account: string, packId: string, version: number) {
  return zoneDraftAccountPrefix(account) + `${encodeURIComponent(packId)}@${version}`;
}
