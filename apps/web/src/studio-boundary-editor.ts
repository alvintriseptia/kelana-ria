import type { GeoCoordinate } from "@kelana-ria/contracts";
import { isClaimTeamRulebook } from "@kelana-ria/contracts";
import { escapeText } from "./escape-text";
import { isClaimStudioPack, type StudioLibraryRecord, type StudioVersionRecord } from "./studio-types";

export const MAX_BOUNDARY_VERTICES = 50;
export const BOUNDARY_NUDGE_STEP = 0.0005;

export type BoundaryLayout = {
  points: GeoCoordinate[];
  vertex: number | null;
};

export type StudioBoundaryEdit = BoundaryLayout & {
  initial: GeoCoordinate[];
  undo: BoundaryLayout[];
  redo: BoundaryLayout[];
};

export type StudioBoundaryPreview = {
  points: GeoCoordinate[];
  vertex: number | null;
  invalid: boolean;
};

export type BoundaryValidationIssue = {
  code: "too-few-vertices" | "invalid-coordinate" | "duplicate-vertex" | "self-intersecting" | "zero-area" | "points-outside-boundary";
  message: string;
};

export function validBoundaryCoord(point: GeoCoordinate | undefined): point is GeoCoordinate {
  return Boolean(
    point &&
      Number.isFinite(point.latitude) &&
      Math.abs(point.latitude) <= 90 &&
      Number.isFinite(point.longitude) &&
      Math.abs(point.longitude) <= 180,
  );
}

export function roundCoord(coord: GeoCoordinate): GeoCoordinate {
  return {
    latitude: Number(coord.latitude.toFixed(5)),
    longitude: Number(coord.longitude.toFixed(5)),
  };
}

function clonePoints(points: readonly GeoCoordinate[]): GeoCoordinate[] {
  return points.map(p => ({ latitude: p.latitude, longitude: p.longitude }));
}

export function createBoundaryEdit(points: readonly GeoCoordinate[], selectedVertex: number | null = null): StudioBoundaryEdit {
  const initial = clonePoints(points);
  const vertex =
    selectedVertex !== null && selectedVertex >= 0 && selectedVertex < initial.length
      ? selectedVertex
      : initial.length > 0 ? 0 : null;
  return {
    points: clonePoints(initial),
    vertex,
    initial,
    undo: [],
    redo: [],
  };
}

function pushUndo(edit: StudioBoundaryEdit, snapshot: BoundaryLayout) {
  edit.undo.push({ points: clonePoints(snapshot.points), vertex: snapshot.vertex });
  if (edit.undo.length > 30) edit.undo.shift();
  edit.redo = [];
}

export function applyBoundaryChange(edit: StudioBoundaryEdit, nextPoints: GeoCoordinate[], nextVertex: number | null) {
  pushUndo(edit, { points: edit.points, vertex: edit.vertex });
  edit.points = clonePoints(nextPoints);
  edit.vertex = nextVertex !== null && nextVertex >= 0 && nextVertex < edit.points.length
    ? nextVertex
    : edit.points.length > 0 ? Math.min(edit.points.length - 1, Math.max(0, edit.vertex ?? 0)) : null;
}

export function moveBoundaryVertex(edit: StudioBoundaryEdit, index: number, coord: GeoCoordinate): boolean {
  if (index < 0 || index >= edit.points.length || !validBoundaryCoord(coord)) return false;
  const rounded = roundCoord(coord);
  const current = edit.points[index];
  if (current.latitude === rounded.latitude && current.longitude === rounded.longitude) {
    edit.vertex = index;
    return false;
  }
  const next = clonePoints(edit.points);
  next[index] = rounded;
  applyBoundaryChange(edit, next, index);
  return true;
}

export function insertBoundaryVertexAfter(edit: StudioBoundaryEdit, afterIndex: number, coord?: GeoCoordinate): boolean {
  if (edit.points.length >= MAX_BOUNDARY_VERTICES) return false;
  if (edit.points.length === 0) {
    if (!validBoundaryCoord(coord)) return false;
    applyBoundaryChange(edit, [roundCoord(coord)], 0);
    return true;
  }
  const idx = Math.max(0, Math.min(edit.points.length - 1, afterIndex));
  const nextIdx = (idx + 1) % edit.points.length;
  const point = validBoundaryCoord(coord)
    ? roundCoord(coord)
    : midpointOf(edit.points[idx], edit.points[nextIdx]);
  const next = clonePoints(edit.points);
  next.splice(idx + 1, 0, point);
  applyBoundaryChange(edit, next, idx + 1);
  return true;
}

export function removeBoundaryVertex(edit: StudioBoundaryEdit, index: number): boolean {
  if (edit.points.length <= 3 || index < 0 || index >= edit.points.length) return false;
  const next = clonePoints(edit.points);
  next.splice(index, 1);
  const nextVertex = Math.min(index, next.length - 1);
  applyBoundaryChange(edit, next, nextVertex);
  return true;
}

export function undoBoundaryEdit(edit: StudioBoundaryEdit): boolean {
  const prev = edit.undo.pop();
  if (!prev) return false;
  edit.redo.push({ points: clonePoints(edit.points), vertex: edit.vertex });
  edit.points = clonePoints(prev.points);
  edit.vertex = prev.vertex;
  return true;
}

export function redoBoundaryEdit(edit: StudioBoundaryEdit): boolean {
  const next = edit.redo.pop();
  if (!next) return false;
  edit.undo.push({ points: clonePoints(edit.points), vertex: edit.vertex });
  edit.points = clonePoints(next.points);
  edit.vertex = next.vertex;
  return true;
}

export function midpointOf(a: GeoCoordinate, b: GeoCoordinate): GeoCoordinate {
  return roundCoord({
    latitude: (a.latitude + b.latitude) / 2,
    longitude: (a.longitude + b.longitude) / 2,
  });
}

export function isBoundaryDirty(edit: StudioBoundaryEdit): boolean {
  if (edit.points.length !== edit.initial.length) return true;
  return edit.points.some(
    (p, i) => p.latitude !== edit.initial[i].latitude || p.longitude !== edit.initial[i].longitude,
  );
}

function orientation(a: GeoCoordinate, b: GeoCoordinate, c: GeoCoordinate): number {
  const v = (b.longitude - a.longitude) * (c.latitude - a.latitude) -
    (b.latitude - a.latitude) * (c.longitude - a.longitude);
  if (Math.abs(v) < 1e-12) return 0;
  return v > 0 ? 1 : -1;
}

function onSegment(a: GeoCoordinate, b: GeoCoordinate, c: GeoCoordinate): boolean {
  return (
    Math.min(a.longitude, b.longitude) - 1e-12 <= c.longitude &&
    c.longitude <= Math.max(a.longitude, b.longitude) + 1e-12 &&
    Math.min(a.latitude, b.latitude) - 1e-12 <= c.latitude &&
    c.latitude <= Math.max(a.latitude, b.latitude) + 1e-12
  );
}

function segmentsIntersect(a1: GeoCoordinate, a2: GeoCoordinate, b1: GeoCoordinate, b2: GeoCoordinate): boolean {
  const o1 = orientation(a1, a2, b1);
  const o2 = orientation(a1, a2, b2);
  const o3 = orientation(b1, b2, a1);
  const o4 = orientation(b1, b2, a2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a1, a2, b1)) return true;
  if (o2 === 0 && onSegment(a1, a2, b2)) return true;
  if (o3 === 0 && onSegment(b1, b2, a1)) return true;
  if (o4 === 0 && onSegment(b1, b2, a2)) return true;
  return false;
}

function polygonArea(points: readonly GeoCoordinate[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.longitude * b.latitude - b.longitude * a.latitude;
  }
  return Math.abs(sum) / 2;
}

function pointInsidePolygon(coord: GeoCoordinate, polygon: readonly GeoCoordinate[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const yi = polygon[i].latitude;
    const xi = polygon[i].longitude;
    const yj = polygon[j].latitude;
    const xj = polygon[j].longitude;
    const intersect =
      yi > coord.latitude !== yj > coord.latitude &&
      coord.longitude < ((xj - xi) * (coord.latitude - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function validateBoundaryPolygon(
  points: readonly GeoCoordinate[],
  record: StudioLibraryRecord,
): BoundaryValidationIssue[] {
  const issues: BoundaryValidationIssue[] = [];
  if (points.length < 3) {
    issues.push({
      code: "too-few-vertices",
      message: "Batas area harus memiliki minimal 3 sudut.",
    });
    return issues;
  }
  if (points.some(p => !validBoundaryCoord(p))) {
    issues.push({
      code: "invalid-coordinate",
      message: "Semua sudut batas harus memiliki lintang (-90..90) dan bujur (-180..180) yang valid.",
    });
    return issues;
  }
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    if (Math.abs(a.latitude - b.latitude) < 1e-7 && Math.abs(a.longitude - b.longitude) < 1e-7) {
      issues.push({
        code: "duplicate-vertex",
        message: `Sudut ${i + 1} dan Sudut ${((i + 1) % n) + 1} berada di posisi yang sama.`,
      });
      break;
    }
  }
  let selfIntersects = false;
  for (let i = 0; i < n && !selfIntersects; i++) {
    const a1 = points[i];
    const a2 = points[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const b1 = points[j];
      const b2 = points[(j + 1) % n];
      if (segmentsIntersect(a1, a2, b1, b2)) {
        selfIntersects = true;
        break;
      }
    }
  }
  if (selfIntersects) {
    issues.push({
      code: "self-intersecting",
      message: "Garis batas saling berpotongan. Geser sudut agar poligon tidak bersilangan.",
    });
  } else if (polygonArea(points) < 1e-10) {
    issues.push({
      code: "zero-area",
      message: "Luas area batas terlalu kecil atau segaris. Sebarkan sudut untuk membentuk area.",
    });
  }

  if (issues.length === 0) {
    const outsideNames: string[] = [];
    if ((record.snapshot.startPoint.id || !isClaimTeamRulebook(record.pack)) &&
        !pointInsidePolygon(record.snapshot.startPoint, points)) {
      outsideNames.push(`Titik mulai (${record.snapshot.startPoint.name})`);
    }
    if (isClaimStudioPack(record.pack) || isClaimTeamRulebook(record.pack)) {
      for (const lm of record.pack.geography.landmarks) {
        if (!pointInsidePolygon(lm, points)) outsideNames.push(lm.name);
      }
    } else {
      for (const st of record.snapshot.stations) {
        if (!pointInsidePolygon(st, points)) outsideNames.push(st.name);
      }
    }
    if (outsideNames.length > 0) {
      const preview = outsideNames.slice(0, 3).join(", ");
      const extra = outsideNames.length > 3 ? ` (+${outsideNames.length - 3} lainnya)` : "";
      issues.push({
        code: "points-outside-boundary",
        message: `${outsideNames.length} lokasi berada di luar batas: ${preview}${extra}. Perluas batas agar semua lokasi tetap di dalam.`,
      });
    }
  }
  return issues;
}

export function renderBoundaryEditorPanel(
  record: StudioVersionRecord,
  edit: StudioBoundaryEdit | undefined,
  selectedVertex: number | null,
  editable: boolean,
  mapFailed: boolean,
): string {
  if (!edit) {
    const count = record.snapshot.boundaryPolygon.length;
    const vertex = selectedVertex !== null ? record.snapshot.boundaryPolygon[selectedVertex] : undefined;
    return `<section class="studio-point-inspector studio-boundary-panel" aria-label="Editor batas" data-boundary-panel>
      <h4 tabindex="-1" data-studio-point-heading>${vertex ? `Sudut ${selectedVertex! + 1}` : "Batas area permainan"}</h4>
      <p>${count} sudut tersimpan.${editable ? " Masuk ke mode sunting untuk menyeret sudut di peta atau mengubah koordinat." : " Mode baca saja."}</p>
      ${editable ? `<div class="rb-actions">
        <button type="button" class="primary" data-boundary-action="begin" data-testid="studio-boundary-begin">Sunting batas di peta</button>
      </div>` : ""}
      ${count > 0 ? `<ul class="rb-list studio-boundary-readonly-list" aria-label="Daftar sudut batas">
        ${record.snapshot.boundaryPolygon.slice(0, 8).map((p, i) =>
          `<li><small>Sudut ${i + 1}: ${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}</small></li>`).join("")}
        ${count > 8 ? `<li><small>+${count - 8} sudut lainnya</small></li>` : ""}
      </ul>` : ""}
    </section>`;
  }

  const issues = validateBoundaryPolygon(edit.points, record);
  const invalid = issues.length > 0;
  const dirty = isBoundaryDirty(edit);
  const idx = edit.vertex;
  const point = idx !== null ? edit.points[idx] : undefined;
  const canAdd = edit.points.length < MAX_BOUNDARY_VERTICES;
  const canRemove = idx !== null && edit.points.length > 3;

  return `<section class="studio-point-inspector studio-boundary-panel" aria-label="Editor batas" data-boundary-panel data-boundary-editing="true">
    <h4 tabindex="-1" data-studio-point-heading>Sunting batas area</h4>
    <p class="studio-zone-stage" role="status" data-testid="studio-boundary-stage">
      ${dirty ? "Perubahan batas belum diterapkan" : "Mode sunting batas aktif"} · ${edit.points.length} sudut${idx !== null ? ` · Sudut ${idx + 1} terpilih` : ""}
    </p>
    ${mapFailed
      ? "<p>Peta belum dimuat. Gunakan kontrol koordinat dan tombol arah di bawah untuk menyunting sudut.</p>"
      : "<p><small>Seret titik sudut di peta, klik tanda + di tengah sisi untuk menyisipkan sudut, atau pakai tombol keyboard/koordinat di bawah.</small></p>"}
    ${issues.length > 0 ? `<div class="studio-boundary-issues" role="alert" data-testid="studio-boundary-issues">
      ${issues.map(issue => `<p data-boundary-issue="${issue.code}">${escapeText(issue.message)}</p>`).join("")}
    </div>` : ""}
    ${edit.points.length > 0 ? `<label class="rb-field"><span>Pilih sudut batas</span><select data-boundary-select data-testid="studio-boundary-select">
      ${edit.points.map((coord, i) =>
        `<option value="${i}" ${idx === i ? "selected" : ""}>Sudut ${i + 1} · ${coord.latitude.toFixed(5)}, ${coord.longitude.toFixed(5)}</option>`).join("")}
    </select></label>` : ""}
    <div class="rb-grid-2">
      <label class="rb-field"><span>Lintang</span><input id="ed-v-lat" type="number" step="any" min="-90" max="90" value="${point?.latitude ?? ""}" data-testid="studio-boundary-lat"></label>
      <label class="rb-field"><span>Bujur</span><input id="ed-v-lng" type="number" step="any" min="-180" max="180" value="${point?.longitude ?? ""}" data-testid="studio-boundary-lng"></label>
    </div>
    <div class="rb-actions">
      <button type="button" class="secondary" data-boundary-action="apply-coord" ${point ? "" : "disabled"}>Terapkan koordinat</button>
      <button type="button" class="secondary" data-boundary-action="insert" data-testid="studio-boundary-insert" ${canAdd && idx !== null ? "" : "disabled"}>Sisipkan sudut</button>
      <button type="button" class="secondary" data-boundary-action="remove" data-testid="studio-boundary-remove" ${canRemove ? "" : "disabled"}>Hapus sudut</button>
    </div>
    <div class="rb-actions" role="group" aria-label="Geser sudut dengan keyboard">
      <button type="button" class="studio-tool" data-boundary-nudge="north" ${point ? "" : "disabled"} aria-label="Geser sudut ke utara">↑ Utara</button>
      <button type="button" class="studio-tool" data-boundary-nudge="south" ${point ? "" : "disabled"} aria-label="Geser sudut ke selatan">↓ Selatan</button>
      <button type="button" class="studio-tool" data-boundary-nudge="west" ${point ? "" : "disabled"} aria-label="Geser sudut ke barat">← Barat</button>
      <button type="button" class="studio-tool" data-boundary-nudge="east" ${point ? "" : "disabled"} aria-label="Geser sudut ke timur">→ Timur</button>
    </div>
    <div class="rb-actions">
      <button type="button" class="studio-tool" data-boundary-action="undo" data-testid="studio-boundary-undo" ${edit.undo.length ? "" : "disabled"}>Urungkan (${edit.undo.length})</button>
      <button type="button" class="studio-tool" data-boundary-action="redo" data-testid="studio-boundary-redo" ${edit.redo.length ? "" : "disabled"}>Ulangi (${edit.redo.length})</button>
    </div>
    <div class="rb-actions">
      <button type="button" class="primary" data-boundary-action="finish" data-testid="studio-boundary-finish" ${invalid ? "disabled" : ""}>Terapkan batas</button>
      <button type="button" class="secondary" data-boundary-action="cancel" data-testid="studio-boundary-cancel">Batalkan</button>
    </div>
  </section>`;
}
