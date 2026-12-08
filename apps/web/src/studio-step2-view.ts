import { openedZoneRing, renderZoneGeometry, studioZoneShapes, type StudioZoneEdit } from "./studio-zone-editor";
import { renderBoundaryEditorPanel, type StudioBoundaryEdit } from "./studio-boundary-editor";
import type {
  ClaimLandmarkDefinition,
  ClaimZoneDefinition,
  GeoCoordinate,
  GeoPoi,
  GeoSnapshot,
  GeoStation,
  StudioPointProvenance,
  TransitMode,
} from "@kelana-ria/contracts";
import { escapeText } from "./escape-text";
import { mapPinIconSvg, studioUiIconSvg } from "./studio-assets";
import { renderClaimChallenges, type ClaimStep3State } from "./studio-claim-builder";
import type {
  StudioMapMode,
  StudioTransitMode,
  StudioTransitPin,
} from "./studio-map-editor";
import type { StudioPointErrorBadge, StudioPointErrorMap } from "./studio-point-errors";
import { isClaimStudioPack, type StudioPack, type StudioVersionRecord } from "./studio-types";

export type JakartaTransitStation = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  mode: StudioTransitMode;
  corridor: string;
};

export type JakartaTransitCatalog = {
  version: string;
  generatedAt: string;
  attribution: string;
  sources: string[];
  stations: JakartaTransitStation[];
};

export type Step2Target = { kind: "start" | "station" | "poi" | "landmark"; id: string };
export type Step2Tab = "primary" | "secondary" | "pois" | "start" | "boundary";

export type Step2UndoEntry = {
  pack: StudioPack;
  snapshot: GeoSnapshot;
  selected: Step2Target | null;
  subTab: Step2Tab;
  zoneId: string | null;
  vertex: number | null;
  label: string;
  assistantRevision?: { pack: string; snapshotHash: string };
};

export type Step2State = {
  mapMode: StudioMapMode;
  subTab: Step2Tab;
  selected: Step2Target | null;
  mapFailed: boolean;
  lastClickedCoord: GeoCoordinate | null;
  transitCatalog: JakartaTransitCatalog | null;
  transitStatus: "idle" | "loading" | "ready" | "error";
  transitPage: number;
  enabledTransitModes: Record<StudioTransitMode, boolean>;
  excludedTransitIds: Set<string>;
  transitQuery: string;
  transitFilter: StudioTransitMode | "all";
  drawer: "points" | "transit" | "osm-pois" | null;
  pointQuery: string;
  pointPage: number;
  zoneId: string | null;
  zoneEdit?: StudioZoneEdit;
  boundaryEdit?: StudioBoundaryEdit;
  vertex: number | null;
  editingChallenges: boolean;
  inspectorCollapsed: boolean;
  leftRailCollapsed: boolean;
  assistantPinName?: string;
  saved: boolean;
  undoStack: Step2UndoEntry[];
  locatingGps: boolean;
  gpsFeedback: string;
  gpsError: string;
};

const TRANSIT_MODE_META: { mode: StudioTransitMode; label: string }[] = [
  { mode: "mrt", label: "MRT" },
  { mode: "lrt", label: "LRT" },
  { mode: "krl", label: "KRL" },
  { mode: "transjakarta", label: "TJ" },
];

export function pointInBoundary(
  coord: { latitude: number; longitude: number },
  polygon: GeoCoordinate[],
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].longitude;
    const yi = polygon[i].latitude;
    const xj = polygon[j].longitude;
    const yj = polygon[j].latitude;
    const intersect =
      yi > coord.latitude !== yj > coord.latitude &&
      coord.longitude < ((xj - xi) * (coord.latitude - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function approxMeters(a: GeoCoordinate, b: GeoCoordinate): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLng = (b.longitude - a.longitude) * rad;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, s)));
}

export function findCatalogStationMatchIndex(
  stations: GeoStation[],
  item: JakartaTransitStation,
): number {
  const exact = stations.findIndex((s) => s.id === item.id);
  if (exact >= 0) return exact;
  return stations.findIndex(
    (s) => approxMeters(s, { latitude: item.lat, longitude: item.lng }) < 60,
  );
}

function buildStationAttributes(
  item: JakartaTransitStation,
  pack: StudioPack,
  existingStations: GeoStation[],
): Record<string, string> {
  const attrs: Record<string, string> = {
    mode: item.mode,
    corridor: item.corridor,
    source: "built-in-jakarta",
  };
  let nearest: GeoStation | null = null;
  let bestDist = Infinity;
  for (const st of existingStations) {
    const dist = approxMeters(st, { latitude: item.lat, longitude: item.lng });
    if (dist < bestDist) {
      bestDist = dist;
      nearest = st;
    }
  }
  if (!isClaimStudioPack(pack)) {
    const matchingItems = pack.investigationBook.families.matching?.items ?? [];
    for (const m of matchingItems) {
      if (m.matchType === "station_attribute" && m.attributeKey) {
        attrs[m.attributeKey] =
          nearest?.attributes?.[m.attributeKey] ?? (m.attributeKey === "corridor" ? item.corridor : "Jakarta");
      }
    }
  }
  if (!attrs.kecamatan) attrs.kecamatan = nearest?.attributes?.kecamatan ?? "Jakarta";
  return attrs;
}

export function createStationFromCatalog(
  item: JakartaTransitStation,
  pack: StudioPack,
  snap: GeoSnapshot,
): GeoStation {
  const coord = { latitude: item.lat, longitude: item.lng };
  const travelMs = Math.round((approxMeters(snap.startPoint, coord) / 5) * 1000 + 300_000);
  return {
    id: item.id,
    name: item.name,
    latitude: item.lat,
    longitude: item.lng,
    transitLines: [item.corridor],
    attributes: buildStationAttributes(item, pack, snap.stations),
    eligibleHidingAnchor: true,
    accessNotes: `Titik transit bawaan Jakarta (${item.mode.toUpperCase()}).`,
    publicHours: "05:00-24:00",
    estimatedTravelFromStartMs: Math.min(Math.max(travelMs, 180_000), 3_600_000),
  };
}

export function buildTransitOverlayPins(
  record: StudioVersionRecord,
  state: Step2State,
): StudioTransitPin[] {
  const stations = state.transitCatalog?.stations ?? [];
  return stations
    .filter(st => state.enabledTransitModes[st.mode] && (state.transitFilter === "all" || st.mode === state.transitFilter))
    .map((st) => {
      const inBoundary = pointInBoundary(
        { latitude: st.lat, longitude: st.lng },
        record.snapshot.boundaryPolygon,
      );
      const included = findCatalogStationMatchIndex(record.snapshot.stations, st) >= 0;
      return { ...st, inBoundary, included };
    });
}

function addPackTransitMode(pack: StudioPack, mode: TransitMode) {
  if (!pack.geography.allowedTransitModes.includes(mode)) {
    pack.geography.allowedTransitModes.push(mode);
  }
}

export function syncModeStationsInDraft(
  pack: StudioPack,
  snap: GeoSnapshot,
  state: Step2State,
  mode: StudioTransitMode,
  enabled: boolean,
): void {
  const catalog = state.transitCatalog?.stations ?? [];
  const ofMode = catalog.filter((st) => st.mode === mode);
  if (enabled) {
    addPackTransitMode(pack, mode);
    for (const item of ofMode) {
      if (state.excludedTransitIds.has(item.id)) continue;
      if (!pointInBoundary({ latitude: item.lat, longitude: item.lng }, snap.boundaryPolygon)) continue;
      if (findCatalogStationMatchIndex(snap.stations, item) === -1) {
        snap.stations.push(createStationFromCatalog(item, pack, snap));
      }
    }
  } else {
    snap.stations = snap.stations.filter((s) => {
      if (s.attributes?.source === "built-in-jakarta" && s.attributes?.mode === mode) return false;
      const matchesMode = ofMode.some((item) => item.id === s.id);
      return !matchesMode;
    });
  }
}

export function toggleCatalogStationInDraft(
  pack: StudioPack,
  snap: GeoSnapshot,
  state: Step2State,
  stationId: string,
): { name: string; included: boolean } | null {
  const item = state.transitCatalog?.stations.find((s) => s.id === stationId);
  if (!item) return null;
  const idx = findCatalogStationMatchIndex(snap.stations, item);
  if (idx >= 0) {
    snap.stations.splice(idx, 1);
    state.excludedTransitIds.add(item.id);
    return { name: item.name, included: false };
  }
  state.excludedTransitIds.delete(item.id);
  state.enabledTransitModes[item.mode] = true;
  addPackTransitMode(pack, item.mode);
  snap.stations.push(createStationFromCatalog(item, pack, snap));
  return { name: item.name, included: true };
}

export function syncBoundaryTransitStationsInDraft(
  pack: StudioPack,
  snap: GeoSnapshot,
  state: Step2State,
): void {
  const catalog = state.transitCatalog?.stations ?? [];
  const byId = new Map(catalog.map((s) => [s.id, s]));
  snap.stations = snap.stations.filter((st) => {
    if (st.attributes?.source !== "built-in-jakarta") return true;
    const cat = byId.get(st.id);
    if (!cat) return true;
    return state.enabledTransitModes[cat.mode] && pointInBoundary(st, snap.boundaryPolygon);
  });
  for (const item of catalog) {
    if (!state.enabledTransitModes[item.mode] || state.excludedTransitIds.has(item.id)) continue;
    if (!pointInBoundary({ latitude: item.lat, longitude: item.lng }, snap.boundaryPolygon)) continue;
    if (findCatalogStationMatchIndex(snap.stations, item) === -1) {
      snap.stations.push(createStationFromCatalog(item, pack, snap));
    }
  }
}

export function ensureStep2Selection(record: StudioVersionRecord, state: Step2State): Step2Target | null {
  if (state.selected) {
    if (state.selected.kind === "start") return state.selected;
    if (state.selected.kind === "station" && record.snapshot.stations.some((s) => s.id === state.selected!.id)) {
      return state.selected;
    }
    if (state.selected.kind === "poi" && record.snapshot.pois.some((p) => p.id === state.selected!.id)) {
      return state.selected;
    }
    if (
      state.selected.kind === "landmark" &&
      isClaimStudioPack(record.pack) &&
      record.pack.geography.landmarks.some((l) => l.id === state.selected!.id)
    ) {
      return state.selected;
    }
  }
  if (isClaimStudioPack(record.pack)) {
    const first = record.pack.geography.landmarks[0];
    state.selected = first
      ? { kind: "landmark", id: first.id }
      : { kind: "start", id: record.snapshot.startPoint.id };
  } else {
    const first = record.snapshot.stations[0];
    state.selected = first
      ? { kind: "station", id: first.id }
      : { kind: "start", id: record.snapshot.startPoint.id };
  }
  return state.selected;
}

export function updateStationAttributes(
  existing: Record<string, string> | undefined,
  kecamatan: string,
  corridor: string,
): Record<string, string> {
  const next: Record<string, string> = { ...(existing ?? {}) };
  if (kecamatan) next.kecamatan = kecamatan;
  else delete next.kecamatan;
  if (corridor) next.corridor = corridor;
  else delete next.corridor;
  return next;
}

function renderCoordAccordion(
  id: string,
  latId: string,
  lngId: string,
  latitude: number,
  longitude: number,
  dis: string,
): string {
  return `<details class="rb-accordion studio-coord-accordion" data-studio-accordion="coord-inspector" data-testid="coord-advanced">
    <summary>Koordinat &amp; ID (Lanjutan)</summary>
    <div class="studio-coord-body">
      <small>ID: <code>${escapeText(id)}</code></small>
      <div class="rb-grid-2">
        <label class="rb-field"><span>Latitude</span><input id="${latId}" type="number" step="0.00001" value="${latitude}" ${dis}></label>
        <label class="rb-field"><span>Longitude</span><input id="${lngId}" type="number" step="0.00001" value="${longitude}" ${dis}></label>
      </div>
    </div>
  </details>`;
}

function renderPointVerification(point: StudioPointProvenance, editable: boolean, locating: boolean) {
  if (point.source !== "osm-curated" || !editable) return "";
  const distance = point.gpsVerifiedProximityMeters;
  return `<section class="studio-evidence" aria-label="Verifikasi Lapangan">
    <h4>Verifikasi Lapangan</h4>
    <label class="rb-field"><span>Catatan cek lapangan</span><input id="ed-field-note" value="${escapeText(point.fieldVerificationNote ?? "")}"></label>
    <label class="studio-check"><input id="ed-field-verified" type="checkbox" ${point.fieldVerified ? "checked" : ""}> Tandai Terverifikasi di Lapangan</label>
    <button type="button" class="secondary" data-map-action="gps-verify-point" ${locating ? "disabled" : ""}>Cek Jarak GPS Saya</button>
    <span class="rb-badge" data-field-proximity data-near-site="${typeof distance === "number" && distance <= 100}" ${typeof distance !== "number" ? "hidden" : ""}>${typeof distance === "number" ? formatStudioProximity(distance) : ""}</span>
  </section>`;
}

export function formatStudioProximity(distance: number) {
  return distance <= 100 ? `Tercatat di lokasi · ≤ 100 m (${distance} m)` : `Jarak tercatat · ${distance} m`;
}

function renderErrorBadgeHtml(err?: StudioPointErrorBadge | number, summary?: string): string {
  const count = typeof err === "number" ? err : (err?.count ?? 0);
  if (count <= 0) return "";
  const text = count > 1 ? `!${count}` : "!";
  const title = typeof err === "number" ? (summary ?? `${count} masalah perlu diperbaiki`) : err!.summary;
  return `<span class="studio-error-badge" title="${escapeText(title)}" aria-label="${escapeText(`${count} masalah: ${title}`)}">${text}</span>`;
}

function renderInspectorErrorsHtml(messages: readonly string[] | undefined): string {
  if (!messages || messages.length === 0) return "";
  return `<div class="studio-inspector-errors" role="alert" data-testid="studio-inspector-errors">
    <strong>Perlu diperbaiki (${messages.length})</strong>
    <ul>${messages.map((msg) => `<li>${escapeText(msg)}</li>`).join("")}</ul>
  </div>`;
}

function renderInspector(
  record: StudioVersionRecord,
  selected: Step2Target | null,
  editable: boolean,
  locatingGps: boolean,
  pointErrors?: StudioPointErrorMap,
): string {
  if (!selected) return "";
  const dis = editable ? "" : "disabled";
  const selectedErr = pointErrors?.byKey.get(`${selected.kind}:${selected.id}`);
  const errBox = renderInspectorErrorsHtml(selectedErr?.messages);

  if (selected.kind === "start") {
    const sp = record.snapshot.startPoint;
    return `<details class="rb-accordion" open data-testid="step2-inspector">
      <summary data-studio-point-heading>${escapeText(sp.name)} (Titik Awal) ${renderErrorBadgeHtml(selectedErr)}</summary>
      ${errBox}
      <div class="rb-grid-2">
        <label class="rb-field"><span>Nama Titik Awal</span><input id="ed-sp-name" value="${escapeText(sp.name)}" ${dis}></label>
        <label class="rb-field"><span>Catatan Akses</span><input id="ed-sp-notes" value="${escapeText(sp.accessNotes ?? "")}" ${dis}></label>
      </div>
      ${renderCoordAccordion(sp.id, "ed-sp-lat", "ed-sp-lng", sp.latitude, sp.longitude, dis)}
      ${editable ? `<div class="rb-actions"><button type="button" class="primary" data-map-action="apply-selected">Terapkan Titik Awal</button></div>` : ""}
    </details>`;
  }

  if (selected.kind === "station") {
    const idx = record.snapshot.stations.findIndex((s) => s.id === selected.id);
    const st = record.snapshot.stations[idx];
    if (!st) return "";
    const nameInputId = idx === 0 ? "ed-station-name" : "ed-point-name";
    return `<details class="rb-accordion" open data-testid="step2-inspector">
      <summary data-studio-point-heading>${escapeText(st.name)} ${renderErrorBadgeHtml(selectedErr)}</summary>
      ${errBox}
      <div class="rb-grid-2">
        <label class="rb-field"><span>Nama Stasiun</span><input id="${nameInputId}" data-field="name" value="${escapeText(st.name)}" ${dis}></label>
        <label class="rb-field"><span>Jalur Transit (pisahkan koma)</span><input id="ed-st-lines" value="${escapeText(st.transitLines.join(", "))}" ${dis}></label>
        <label class="rb-field"><span>Wilayah / Kecamatan</span><input id="ed-st-attr-kecamatan" value="${escapeText(st.attributes?.kecamatan ?? "")}" placeholder="Mis. Kebayoran Baru" ${dis}></label>
        <label class="rb-field"><span>Koridor / Area</span><input id="ed-st-attr-corridor" value="${escapeText(st.attributes?.corridor ?? "")}" placeholder="Mis. Selatan" ${dis}></label>
        <label class="rb-field"><span>Jam Publik</span><input id="ed-st-hours" value="${escapeText(st.publicHours ?? "05:00-23:00")}" ${dis}></label>
        <label class="rb-field"><span>Estimasi Tempuh (menit)</span><input id="ed-st-travel" type="number" value="${Math.round((st.estimatedTravelFromStartMs ?? 600_000) / 60_000)}" ${dis}></label>
        <label class="rb-field"><span>Bisa Jadi Titik Sembunyi</span>
          <select id="ed-st-anchor" ${dis}>
            <option value="true" ${st.eligibleHidingAnchor ? "selected" : ""}>Ya</option>
            <option value="false" ${!st.eligibleHidingAnchor ? "selected" : ""}>Tidak</option>
          </select>
        </label>
      </div>
      <label class="rb-field"><span>Catatan Akses Publik</span><input id="ed-st-notes" value="${escapeText(st.accessNotes ?? "")}" ${dis}></label>
      ${renderPointVerification(st, editable, locatingGps)}
      ${renderCoordAccordion(st.id, "ed-st-lat", "ed-st-lng", st.latitude, st.longitude, dis)}
      ${
        editable
          ? `<div class="rb-actions">
              <button type="button" class="primary" data-map-action="apply-selected">Simpan titik</button>
              <button type="button" class="secondary" data-map-action="delete-selected">Hapus Stasiun</button>
            </div>`
          : ""
      }
    </details>`;
  }

  if (selected.kind === "poi") {
    const poi = record.snapshot.pois.find((p) => p.id === selected.id);
    if (!poi) return "";
    return `<details class="rb-accordion" open data-testid="step2-inspector">
      <summary data-studio-point-heading>${escapeText(poi.name)} (POI) ${fieldVerificationBadge(poi)} ${renderErrorBadgeHtml(selectedErr)}</summary>
      ${errBox}
      <div class="rb-grid-2">
        <label class="rb-field"><span>Nama POI</span><input id="ed-poi-name" value="${escapeText(poi.name)}" ${dis}></label>
        <label class="rb-field"><span>Kategori POI</span><input id="ed-poi-cat" value="${escapeText(poi.category)}" ${dis}></label>
      </div>
      ${renderPointVerification(poi, editable, locatingGps)}
      ${renderCoordAccordion(poi.id, "ed-poi-lat", "ed-poi-lng", poi.latitude, poi.longitude, dis)}
      ${
        editable
          ? `<div class="rb-actions">
              <button type="button" class="primary" data-map-action="apply-selected">Simpan titik</button>
              <button type="button" class="secondary" data-map-action="delete-selected">Hapus POI</button>
            </div>`
          : ""
      }
    </details>`;
  }

  if (selected.kind === "landmark" && isClaimStudioPack(record.pack)) {
    const idx = record.pack.geography.landmarks.findIndex((l) => l.id === selected.id);
    const lm = record.pack.geography.landmarks[idx];
    if (!lm) return "";
    const nameInputId = idx === 0 ? "ed-claim-landmark-name" : "ed-point-name";
    const challengeCount = (record.pack.challenges.landmarkChallenges[lm.id] ?? []).length;
    return `<details class="rb-accordion" open data-testid="step2-inspector">
      <summary data-studio-point-heading>${escapeText(lm.name)} ${fieldVerificationBadge(lm)} ${renderErrorBadgeHtml(selectedErr)}</summary>
      ${errBox}
      <button type="button" class="studio-challenge-cta" data-map-action="edit-challenges">
        <span>Sunting tantangan landmark</span>
        <span class="studio-count-pill">${challengeCount}</span>
      </button>
      <div class="rb-grid-2">
        <label class="rb-field"><span>Nama Landmark</span><input id="${nameInputId}" data-field="name" value="${escapeText(lm.name)}" ${dis}></label>
        <label class="rb-field"><span>Zona</span>
          <select id="ed-lm-zone" ${dis}>
            ${record.pack.geography.zones
              .map((z) => `<option value="${escapeText(z.id)}" ${z.id === lm.zoneId ? "selected" : ""}>${escapeText(z.label)} · ${escapeText(z.name)}</option>`)
              .join("")}
          </select>
        </label>
        <label class="rb-field"><span>Ringkasan Transit</span><input id="ed-lm-transit" value="${escapeText(lm.transitSummary)}" ${dis}></label>
        <label class="rb-field"><span>Jam Publik</span><input id="ed-lm-hours" value="${escapeText(lm.publicHours)}" ${dis}></label>
        <label class="rb-field"><span>Tempuh dari Mulai (menit)</span><input id="ed-lm-travel" type="number" value="${Math.round((lm.estimatedTravelFromStartMs ?? 600_000) / 60_000)}" ${dis}></label>
        <label class="rb-field"><span>Estimasi Tantangan (menit)</span><input id="ed-lm-chal" type="number" value="${Math.round((lm.estimatedChallengeMs ?? 240_000) / 60_000)}" ${dis}></label>
      </div>
      <label class="rb-field"><span>Catatan Akses Publik</span><input id="ed-lm-notes" value="${escapeText(lm.accessNotes)}" ${dis}></label>
      ${renderPointVerification(lm, editable, locatingGps)}
      ${renderCoordAccordion(lm.id, "ed-lm-lat", "ed-lm-lng", lm.latitude, lm.longitude, dis)}
      ${
        editable
          ? `<div class="rb-actions">
              <button type="button" class="primary" data-map-action="apply-selected">Simpan titik</button>
              <button type="button" class="secondary" data-map-action="delete-selected">Hapus Landmark</button>
            </div>`
          : ""
      }
    </details>`;
  }

  return "";
}

function fieldVerificationBadge(point?: StudioPointProvenance) {
  return point?.source === "osm-curated"
    ? `<span class="rb-badge">${point.fieldVerified ? "Terverifikasi ✓" : "Perlu Cek Lapangan"}</span>`
    : "";
}

export function renderStep2Top(state: Step2State, editable: boolean): string {
  const mapAction = state.mapMode === "add" ? state.assistantPinName
    ? `Ketuk posisi ${state.assistantPinName} di peta.` : "Ketuk peta untuk menambah titik."
    : state.mapMode === "move" ? "Ketuk lokasi baru untuk titik terpilih."
    : state.mapMode === "boundary" ? "Seret sudut batas di peta, klik + untuk menyisipkan sudut, atau pakai tombol arah."
    : state.mapMode === "zone" ? state.zoneEdit?.tool === "move" ? "Ketuk posisi baru untuk sudut zona."
      : state.zoneEdit?.tool === "append" ? "Ketuk peta untuk menambah sudut zona." : "Pilih sudut zona di peta atau daftar."
    : editable ? "Ketuk pin untuk menyunting, atau seret pin terpilih."
    : "Ketuk pin untuk melihat rincian titik.";
  const lastUndo = state.undoStack[state.undoStack.length - 1];
  const activeMode = state.mapMode !== "select" || Boolean(state.assistantPinName);
  return `<div class="studio-map-overlay-bar" data-map-failed="${state.mapFailed}">
      <div class="studio-map-toolbar">
        ${!state.mapFailed && editable ? `<div class="studio-section-tabs studio-map-modes" role="group" aria-label="Mode interaksi peta">
          <button type="button" data-map-mode="select" aria-pressed="${state.mapMode === "select"}">${studioUiIconSvg("cursor")}<span>${state.mapMode === "move" || state.mapMode === "boundary" || state.mapMode === "zone" || state.assistantPinName ? "Kembali ke pilih titik" : "Pilih titik"}</span></button>
          <button type="button" data-map-mode="add" aria-pressed="${state.mapMode === "add"}">${studioUiIconSvg("plus-pin")}<span>Tambah di peta</span></button>
        </div>` : ""}
        <div class="studio-map-tools" role="group" aria-label="Cari lokasi dan atur tampilan peta">
          <button type="button" class="studio-tool studio-find-location" data-map-drawer="points" aria-expanded="${state.drawer === "points"}">${studioUiIconSvg("search")}<span>Cari lokasi</span></button>
          ${state.mapFailed ? "" : `<button type="button" class="studio-tool" data-map-action="recenter">${studioUiIconSvg("recenter")}<span>Pusatkan</span></button>`}
          ${editable ? `<button type="button" class="studio-tool" data-map-action="undo-map" data-testid="studio-map-undo" ${state.undoStack.length === 0 ? "disabled" : ""} aria-label="${lastUndo ? escapeText(`Urungkan: ${lastUndo.label}`) : "Urungkan"}">${studioUiIconSvg("undo")}<span>Urungkan${state.undoStack.length > 0 ? ` (${state.undoStack.length})` : ""}</span></button>` : ""}
          ${state.mapFailed ? "" : `<button type="button" class="studio-tool studio-legend-trigger" popovertarget="st-map-legend" aria-label="Legenda peta">${studioUiIconSvg("legend")}<span>Legenda</span></button>`}
        </div>
      </div>
      <div class="studio-map-hint" data-active-mode="${activeMode}">
        <p>${state.mapFailed ? "Pakai daftar lokasi untuk menyunting titik." : escapeText(mapAction)}</p>
      </div>
      ${state.gpsError ? `<p class="studio-gps-feedback studio-gps-error" role="alert" data-testid="studio-gps-status">${escapeText(state.gpsError)}</p>`
        : state.gpsFeedback ? `<p class="studio-gps-feedback" role="status" data-testid="studio-gps-status">${escapeText(state.gpsFeedback)}</p>` : ""}
      <div id="st-map-legend" popover="auto" class="studio-popover studio-legend-popover" aria-label="Legenda simbol peta">
        <div class="studio-popover-head">
          <strong>Simbol peta</strong>
          <button type="button" class="studio-tool studio-popover-close" popovertarget="st-map-legend" popovertargetaction="hide" aria-label="Tutup legenda">×</button>
        </div>
        <ul class="studio-legend-list">
          <li><span class="studio-legend-swatch" data-kind="start">A</span><span>Titik mulai permainan</span></li>
          <li><span class="studio-legend-swatch" data-kind="landmark"></span><span>Landmark (Claim)</span></li>
          <li><span class="studio-legend-swatch" data-kind="station"></span><span>Stasiun transit (Hide &amp; Seek)</span></li>
          <li><span class="studio-legend-swatch" data-kind="poi"></span><span>POI publik</span></li>
          <li><span class="studio-legend-swatch" data-kind="boundary"></span><span>Garis batas area permainan</span></li>
          <li><span class="studio-legend-swatch" data-kind="error">!</span><span>Pin bermasalah (perlu diperbaiki)</span></li>
        </ul>
      </div>
    </div>`;
}

function renderTransitModes(record: StudioVersionRecord, state: Step2State) {
  const inArea = state.transitCatalog?.stations.filter(st => pointInBoundary({ latitude: st.lat, longitude: st.lng }, record.snapshot.boundaryPolygon)) ?? [];
  return `<div class="st-transit-chips" role="group" aria-label="Moda transit dalam draf">
    ${TRANSIT_MODE_META.map(({ mode, label }) => `<button type="button" class="st-pill-icon st-transit-chip" data-transit-mode="${mode}"
      aria-pressed="${state.enabledTransitModes[mode]}">${mapPinIconSvg(mode)}<span>${label} ${inArea.filter(item => item.mode === mode).length}</span></button>`).join("")}
    </div>`;
}

export function renderBuiltInTransitPanel(
  record: StudioVersionRecord,
  state: Step2State,
  editable: boolean,
): string {
  const stations = state.transitCatalog?.stations ?? [];
  const q = state.transitQuery.trim().toLowerCase();
  const inArea = stations.filter(
    (st) =>
      state.enabledTransitModes[st.mode] &&
      (state.transitFilter === "all" || st.mode === state.transitFilter) &&
      pointInBoundary({ latitude: st.lat, longitude: st.lng }, record.snapshot.boundaryPolygon),
  );
  const matching = q
    ? inArea.filter(
        (st) =>
          st.name.toLowerCase().includes(q) ||
          st.corridor.toLowerCase().includes(q) ||
          st.mode.toLowerCase().includes(q),
      )
    : inArea;
  const activeCount = inArea.filter(
    (st) => findCatalogStationMatchIndex(record.snapshot.stations, st) >= 0,
  ).length;
  const page = listPage(state.transitPage, matching.length);

  return `<div class="st-transit-panel" data-testid="jakarta-transit-panel">
    <div class="st-transit-panel-head">
      <strong>Transit Jakarta Bawaan · ${activeCount}/${inArea.length} aktif di area</strong>
      <small class="st-attribution">${escapeText(state.transitCatalog?.attribution ?? "© OpenStreetMap · Transjakarta")}</small>
    </div>
    ${renderTransitModes(record, state)}
    <label class="rb-field"><span>Filter tampilan transit</span><select id="st-transit-filter">
      <option value="all">Semua moda</option>
      ${TRANSIT_MODE_META.map(({ mode, label }) => `<option value="${mode}" ${state.transitFilter === mode ? "selected" : ""}>${label}</option>`).join("")}
    </select></label>
    ${
      state.transitStatus === "error"
        ? '<p role="alert">Katalog transit belum dapat dimuat.</p><button type="button" class="secondary" data-map-action="retry-transit">Coba lagi</button>'
        : state.transitStatus !== "ready"
        ? '<p role="status">Memuat katalog stasiun…</p>'
        : `<label class="rb-field"><span>Cari stasiun di area</span><input id="st-transit-search" type="search" placeholder="MRT, KRL, LRT, atau Halte TJ..." value="${escapeText(state.transitQuery)}"></label>
           <ul class="st-transit-list">
             ${
               matching.length === 0
                 ? "<li><small>Tidak ada stasiun cocok di dalam batas area.</small></li>"
                 : matching.slice(page * pageSize, (page + 1) * pageSize)
                     .map((st) => {
                       const included = findCatalogStationMatchIndex(record.snapshot.stations, st) >= 0;
                       return `<li>
                         <div class="st-pill-icon">
                           ${mapPinIconSvg(st.mode)}
                           <div><strong>${escapeText(st.name)}</strong><br><small>${escapeText(st.corridor)}</small></div>
                         </div>
                         ${editable ? `<button type="button" class="st-toggle-btn" data-toggle-transit-id="${escapeText(st.id)}" aria-pressed="${included}">${included ? "ON" : "OFF"}</button>` : `<span class="rb-badge">${included ? "ON" : "OFF"}</span>`}
                       </li>`;
                     })
                     .join("")
             }
           </ul>${renderListControls(page, matching.length, "transit")}`
    }
    ${editable && !isClaimStudioPack(record.pack) ? '<button type="button" class="secondary" data-map-action="seed-geo">Muat Ulang Data Peta</button>' : ""}
  </div>`;
}

const pageSize = 8;

function listPage(requested: number, count: number) {
  return Math.min(Math.max(0, requested), Math.max(0, Math.ceil(count / pageSize) - 1));
}

function renderListControls(page: number, count: number, panel: "point" | "transit" = "point") {
  if (count <= pageSize) return "";
  return `<div class="rb-actions">
    <button type="button" class="secondary" data-${panel}-page="${page - 1}" ${page === 0 ? "disabled" : ""}>Sebelumnya</button>
    <button type="button" class="secondary" data-${panel}-page="${page + 1}" ${(page + 1) * pageSize >= count ? "disabled" : ""}>Berikutnya</button>
  </div>`;
}

function renderPointList(record: StudioVersionRecord, state: Step2State, pointErrors?: StudioPointErrorMap) {
  const pack = isClaimStudioPack(record.pack) ? record.pack : null;
  const rows: { kind: string; id: string; name: string; detail: string; point?: StudioPointProvenance }[] = state.subTab === "boundary"
    ? record.snapshot.boundaryPolygon.map((point, index) => ({ kind: "vertex", id: String(index), name: `Sudut ${index + 1}`, detail: `${point.latitude}, ${point.longitude}` }))
    : state.subTab === "start" ? [{ kind: "start", id: record.snapshot.startPoint.id, name: record.snapshot.startPoint.name, detail: "" }]
    : state.subTab === "pois" || (state.subTab === "secondary" && !pack)
      ? record.snapshot.pois.map(poi => ({ kind: "poi", id: poi.id, name: poi.name, detail: poi.category, point: poi }))
      : state.subTab === "secondary" && pack
        ? pack.geography.zones.map(zone => ({ kind: "zone", id: zone.id, name: zone.name, detail: zone.label }))
        : pack ? pack.geography.landmarks.map(point => ({ kind: "landmark", id: point.id, name: point.name, detail: point.zoneId, point }))
        : record.snapshot.stations.map(point => ({ kind: "station", id: point.id, name: point.name, detail: point.transitLines.join(", ") }));
  const q = state.pointQuery.trim().toLocaleLowerCase("id-ID");
  const matches = rows.filter(row => `${row.name} ${row.detail} ${row.id}`.toLocaleLowerCase("id-ID").includes(q));
  const page = listPage(state.pointPage, matches.length);
  return `<section class="studio-point-list" aria-label="Daftar lokasi">
    <label class="rb-field"><span>Cari lokasi</span><input type="search" id="st-point-search" value="${escapeText(state.pointQuery)}"></label>
    <ul class="rb-list">
      ${matches.length ? matches.slice(page * pageSize, (page + 1) * pageSize).map(row => {
        const err = pointErrors?.byKey.get(`${row.kind}:${row.id}`);
        return `<li><button type="button" class="secondary studio-point-item${err ? " studio-point-item-error" : ""}" data-select-kind="${row.kind}" data-select-id="${escapeText(row.id)}">
          <strong>${escapeText(row.name)}</strong><small>${escapeText(row.detail)}</small>${fieldVerificationBadge(row.point)}${renderErrorBadgeHtml(err)}
        </button></li>`;
      }).join("") : "<li>Tidak ada lokasi yang cocok.</li>"}
    </ul>
    ${renderListControls(page, matches.length)}
  </section>`;
}

function renderZoneDirectory(record: StudioVersionRecord, state: Step2State, pointErrors?: StudioPointErrorMap) {
  if (!isClaimStudioPack(record.pack)) return "";
  return `<div class="studio-zone-directory" role="group" aria-label="Daftar zona">
    ${record.pack.geography.zones.map(zone => {
      const count = openedZoneRing(studioZoneShapes(record.snapshot).find(shape => shape.zoneId === zone.id)).length;
      const zErrs = pointErrors?.zonesById.get(zone.id);
      return `<button type="button" class="studio-tool${zErrs?.length ? " studio-rail-item-error" : ""}" data-select-kind="zone" data-select-id="${escapeText(zone.id)}"
        aria-pressed="${zone.id === state.zoneId}"><strong>${escapeText(zone.name)}</strong>
        <small>${zone.id === state.zoneEdit?.zoneId ? "Sedang disunting" : count >= 3 ? `${count} sudut` : "Belum ada batas"}</small>${zErrs?.length ? renderErrorBadgeHtml(zErrs.length, zErrs.join(" • ")) : ""}</button>`;
    }).join("")}
  </div>`;
}

function renderZoneEditor(record: StudioVersionRecord, state: Step2State, editable: boolean, pointErrors?: StudioPointErrorMap): string {
  if (!isClaimStudioPack(record.pack)) return "";
  const zone = record.pack.geography.zones.find(item => item.id === state.zoneId);
  const dis = editable ? "" : "disabled";
  if (zone) return `<section class="studio-point-inspector" aria-label="Editor zona">
    <h4 tabindex="-1" data-studio-point-heading>${escapeText(zone.name)}</h4>
    ${renderInspectorErrorsHtml(pointErrors?.zonesById.get(zone.id))}
    <div class="rb-grid-2">
      <label class="rb-field"><span>Nama zona</span><input id="ed-zone-name" value="${escapeText(zone.name)}" ${dis}></label>
      <label class="rb-field"><span>Label zona</span><input id="ed-zone-label" value="${escapeText(zone.label)}" maxlength="3" ${dis}></label>
    </div>
    ${editable ? `<div class="rb-actions">
      <button type="button" class="secondary" data-map-action="save-zone">Simpan nama dan label</button>
      <button type="button" class="secondary" data-map-action="delete-zone" data-zone-id="${escapeText(zone.id)}">Hapus zona</button>
      <button type="button" class="studio-tool" data-map-action="new-zone">Zona baru</button>
    </div>` : ""}
    ${renderZoneGeometry(zone.id, studioZoneShapes(record.snapshot).find(shape => shape.zoneId === zone.id), state.zoneEdit, editable, state.mapFailed)}
  </section>`;
  return editable ? `<section class="studio-point-inspector" aria-label="Tambah zona">
    <h4 tabindex="-1" data-studio-point-heading>Zona baru</h4>
    <div class="rb-grid-2">
      <label class="rb-field"><span>ID Zona Baru</span><input id="ed-new-zone-id" placeholder="senopati"></label>
      <label class="rb-field"><span>Nama Zona</span><input id="ed-new-zone-name" placeholder="Senopati"></label>
      <label class="rb-field"><span>Label zona</span><input id="ed-new-zone-label" placeholder="SP" maxlength="3"></label>
      <label class="rb-field"><span>Ikon</span><input id="ed-new-zone-icon" value="pin"></label>
    </div>
    <button type="button" class="secondary" data-map-action="add-zone">Tambah Zona</button>
  </section>` : "";
}

function renderBoundaryEditor(record: StudioVersionRecord, state: Step2State, editable: boolean): string {
  return renderBoundaryEditorPanel(record, state.boundaryEdit, state.vertex, editable, state.mapFailed);
}

function renderRailItems(record: StudioVersionRecord, state: Step2State, pointErrors?: StudioPointErrorMap): string {
  const claim = isClaimStudioPack(record.pack);
  if (state.drawer === "points") return renderPointList(record, state, pointErrors);
  if (state.drawer === "transit" || state.drawer === "osm-pois") return "";
  if (claim && state.subTab === "secondary") return renderZoneDirectory(record, state, pointErrors);

  const selected = ensureStep2Selection(record, state);
  type RailRow = { kind: string; id: string; name: string; meta: string; active: boolean; needsCheck?: boolean; error?: StudioPointErrorBadge };
  let rows: RailRow[] = [];
  let label = "";

  if (state.subTab === "boundary") {
    label = "Sudut batas";
    const pts = state.boundaryEdit?.points ?? record.snapshot.boundaryPolygon;
    const activeVertex = state.boundaryEdit ? state.boundaryEdit.vertex : state.vertex;
    rows = pts.map((p, idx) => ({
      kind: "vertex",
      id: String(idx),
      name: `Sudut ${idx + 1}`,
      meta: `${p.latitude.toFixed(4)}, ${p.longitude.toFixed(4)}`,
      active: activeVertex === idx,
    }));
  } else if (state.subTab === "start") {
    label = "Titik mulai";
    const sp = record.snapshot.startPoint;
    rows = [{ kind: "start", id: sp.id, name: sp.name, meta: "Awal permainan", active: selected?.kind === "start", error: pointErrors?.byKey.get(`start:${sp.id}`) }];
  } else if (state.subTab === "pois" || (state.subTab === "secondary" && !claim)) {
    label = "POI dalam draf";
    rows = record.snapshot.pois.map((poi) => ({
      kind: "poi",
      id: poi.id,
      name: poi.name,
      meta: poi.category,
      active: selected?.kind === "poi" && selected.id === poi.id,
      needsCheck: poi.source === "osm-curated" && !poi.fieldVerified,
      error: pointErrors?.byKey.get(`poi:${poi.id}`),
    }));
  } else if (claim && isClaimStudioPack(record.pack)) {
    label = "Landmark";
    const zoneNames = new Map(record.pack.geography.zones.map((z) => [z.id, z.label]));
    rows = record.pack.geography.landmarks.map((lm) => ({
      kind: "landmark",
      id: lm.id,
      name: lm.name,
      meta: zoneNames.get(lm.zoneId) ?? lm.zoneId,
      active: selected?.kind === "landmark" && selected.id === lm.id,
      needsCheck: lm.source === "osm-curated" && !lm.fieldVerified,
      error: pointErrors?.byKey.get(`landmark:${lm.id}`),
    }));
  } else {
    label = "Stasiun transit";
    rows = record.snapshot.stations.map((st) => ({
      kind: "station",
      id: st.id,
      name: st.name,
      meta: st.transitLines[0] ?? "",
      active: selected?.kind === "station" && selected.id === st.id,
      needsCheck: st.source === "osm-curated" && !st.fieldVerified,
      error: pointErrors?.byKey.get(`station:${st.id}`),
    }));
  }

  const maxVisible = 10;
  const shown = rows.slice(0, maxVisible);
  const more = rows.length - shown.length;

  return `<div class="studio-rail-items" aria-label="${escapeText(label)}">
    <div class="studio-rail-section-head">
      <span class="studio-rail-eyebrow">${escapeText(label)}</span>
      <span class="studio-count-pill">${rows.length}</span>
    </div>
    ${
      shown.length === 0
        ? `<p class="studio-rail-empty">Belum ada objek di lapisan ini.</p>`
        : `<ul class="studio-rail-list">
            ${shown
              .map(
                (row) => `<li><button type="button" class="studio-rail-item${row.error ? " studio-rail-item-error" : ""}" data-select-kind="${row.kind}" data-select-id="${escapeText(row.id)}" aria-current="${row.active ? "true" : "false"}">
                  <span class="studio-rail-item-name">${escapeText(row.name)}</span>
                  ${row.meta ? `<small>${escapeText(row.meta)}</small>` : ""}
                  ${row.error ? renderErrorBadgeHtml(row.error) : row.needsCheck ? '<span class="studio-rail-dot" title="Perlu Cek Lapangan" aria-label="Perlu Cek Lapangan">!</span>' : ""}
                </button></li>`,
              )
              .join("")}
          </ul>`
    }
    ${
      more > 0
        ? `<button type="button" class="studio-tool studio-rail-more" data-map-action="open-points-drawer">Lihat semua (${rows.length})…</button>`
        : ""
    }
  </div>`;
}

export function renderStep2Layers(
  record: StudioVersionRecord,
  state: Step2State,
  pointErrors?: StudioPointErrorMap,
): string {
  const claim = isClaimStudioPack(record.pack);
  const boundaryCount = (state.boundaryEdit?.points ?? record.snapshot.boundaryPolygon).length;
  const lc = pointErrors?.layerCounts;
  const layers: { tab: Step2Tab; label: string; count: number; errCount: number; icon: Parameters<typeof studioUiIconSvg>[0] }[] = claim && isClaimStudioPack(record.pack)
    ? [
        { tab: "primary", label: "Landmark", count: record.pack.geography.landmarks.length, errCount: lc?.primary ?? 0, icon: "landmark" },
        { tab: "secondary", label: "Zona", count: record.pack.geography.zones.length, errCount: lc?.secondary ?? 0, icon: "zone" },
        { tab: "pois", label: "POI", count: record.snapshot.pois.length, errCount: lc?.pois ?? 0, icon: "poi" },
        { tab: "start", label: "Titik mulai", count: 1, errCount: lc?.start ?? 0, icon: "start" },
        { tab: "boundary", label: "Batas", count: boundaryCount, errCount: lc?.boundary ?? 0, icon: "boundary" },
      ]
    : [
        { tab: "primary", label: "Stasiun", count: record.snapshot.stations.length, errCount: lc?.primary ?? 0, icon: "station" },
        { tab: "secondary", label: "POI", count: record.snapshot.pois.length, errCount: lc?.secondary ?? 0, icon: "poi" },
        { tab: "start", label: "Titik mulai", count: 1, errCount: lc?.start ?? 0, icon: "start" },
        { tab: "boundary", label: "Batas", count: boundaryCount, errCount: lc?.boundary ?? 0, icon: "boundary" },
      ];

  return `<div class="studio-rail-head">
      <span class="studio-rail-eyebrow">Objek peta</span>
      <button type="button" class="studio-tool studio-rail-collapse" data-map-action="toggle-left-rail"
        aria-expanded="${!state.leftRailCollapsed}"
        aria-label="${state.leftRailCollapsed ? "Buka panel objek" : "Ciutkan panel objek"}"
        title="${state.leftRailCollapsed ? "Buka panel objek" : "Ciutkan panel objek"}">${studioUiIconSvg("panel-left")}</button>
    </div>
    <div class="studio-section-tabs studio-map-layers" role="group" aria-label="Jenis lokasi yang disunting">
      ${layers
        .map(
          ({ tab, label, count, errCount, icon }) => `<button type="button" data-map-tab="${tab}" aria-pressed="${state.subTab === tab}" title="${escapeText(errCount > 0 ? `${label} (${errCount} bermasalah)` : label)}">
            ${studioUiIconSvg(icon)}
            <span class="studio-layer-label">${escapeText(label)}</span>
            ${errCount > 0 ? renderErrorBadgeHtml(errCount, `${errCount} ${label.toLowerCase()} bermasalah`) : ""}
            <span class="studio-count-pill">${count}</span>
          </button>`,
        )
        .join("")}
    </div>`;
}

export function renderStep2RailList(
  record: StudioVersionRecord,
  state: Step2State,
  pointErrors?: StudioPointErrorMap,
): string {
  return renderRailItems(record, state, pointErrors);
}

export function renderStep2Bottom(
  record: StudioVersionRecord,
  state: Step2State,
  editable: boolean,
  claimStep3?: ClaimStep3State,
  pointErrors?: StudioPointErrorMap,
): string {
  const claim = isClaimStudioPack(record.pack);
  const selected = ensureStep2Selection(record, state);
  const poiView = state.subTab === "pois" || (state.subTab === "secondary" && !claim);
  const currentPoint = poiView && selected?.kind !== "poi" ? null : selected;
  const zoneView = claim && state.subTab === "secondary";
  const boundaryView = state.subTab === "boundary";
  const addPoint = editable && (state.subTab === "primary" || poiView);
  const showLandmarkChallenges =
    state.editingChallenges &&
    claim &&
    isClaimStudioPack(record.pack) &&
    !zoneView &&
    !boundaryView &&
    currentPoint?.kind === "landmark" &&
    claimStep3 !== undefined;
  if (showLandmarkChallenges && isClaimStudioPack(record.pack) && claimStep3) {
    if (!["backup", "hand", currentPoint.id].includes(claimStep3.challengeTarget)) {
      claimStep3.challengeTarget = currentPoint.id;
    }
  }
  const inspectorTitle = showLandmarkChallenges
    ? "Tantangan landmark"
    : zoneView
      ? "Detail zona"
      : boundaryView
        ? "Batas permainan"
        : state.subTab === "start"
          ? "Titik mulai"
          : poiView
            ? "Detail POI"
            : claim
              ? "Detail landmark"
              : "Detail stasiun";

  return `<div class="studio-inspector-heading">
      <div class="studio-inspector-title-group">
        <span class="studio-rail-eyebrow">Inspector</span>
        <h4>${escapeText(inspectorTitle)}</h4>
      </div>
      <button type="button" class="studio-tool studio-inspector-toggle" data-map-action="toggle-inspector"
        aria-controls="st-map-details" aria-expanded="${!state.inspectorCollapsed}">${state.inspectorCollapsed ? "Buka detail" : "Tutup detail"}</button>
    </div>
    <div id="st-map-details" class="studio-map-details" data-collapsed="${state.inspectorCollapsed}">
    ${showLandmarkChallenges && isClaimStudioPack(record.pack) && claimStep3
      ? `<fieldset class="studio-point-inspector" data-challenge-fields aria-label="Editor tantangan lokasi">
          <button type="button" class="studio-tool" data-map-action="close-challenges">‹ Kembali ke lokasi</button>
          ${renderClaimChallenges(record.pack, claimStep3, editable ? "" : "disabled", editable)}
        </fieldset>`
      : `<fieldset data-point-fields aria-label="Editor lokasi">
      ${zoneView ? renderZoneEditor(record, state, editable, pointErrors) : boundaryView ? `${renderInspectorErrorsHtml(!state.boundaryEdit ? pointErrors?.boundary : undefined)}${renderBoundaryEditor(record, state, editable)}`
        : renderInspector(record, currentPoint, editable, state.locatingGps, pointErrors)}
      ${editable && currentPoint && !zoneView && !boundaryView && !state.mapFailed
        ? `<button type="button" class="studio-tool studio-inline-action" data-map-mode="move" aria-pressed="${state.mapMode === "move"}">Pindahkan titik di peta</button>` : ""}
      ${addPoint ? `<button type="button" class="studio-tool studio-inline-action" data-map-action="${poiView ? "add-poi" : claim ? "add-landmark" : "add-station"}">+ Tambah ${poiView ? "POI" : claim ? "landmark" : "stasiun"}</button>` : ""}
      ${editable ? `<div class="studio-pending-detail" data-map-edits-note hidden>
        <p>Perubahan detail belum diterapkan.</p>
        <button type="button" class="studio-tool" data-map-action="discard-local">Batalkan perubahan detail</button>
      </div>` : ""}
    </fieldset>`}
    </div>`;
}

export function renderStudioSources(state: Step2State, editable: boolean) {
  return `<div class="studio-rail-section-head studio-sources-head">
      <span class="studio-rail-eyebrow">Sumber lokasi</span>
    </div>
    <div class="studio-section-tabs studio-source-tabs" role="group" aria-label="Sumber lokasi">
      <button type="button" data-map-drawer="transit" aria-controls="st-transit-source" aria-expanded="${state.drawer === "transit"}" title="Transit Jakarta">${studioUiIconSvg("transit")}<span class="studio-layer-label">Transit Jakarta</span></button>
      ${editable ? `<button type="button" data-map-drawer="osm-pois" aria-controls="st-poi-drawer" aria-expanded="${state.drawer === "osm-pois"}" title="Kurasi POI">${studioUiIconSvg("curate")}<span class="studio-layer-label">Kurasi POI</span></button>` : ""}
    </div>`;
}

export function renderStep2View(
  record: StudioVersionRecord,
  state: Step2State,
  editable: boolean,
  claimStep3?: ClaimStep3State,
  pointErrors?: StudioPointErrorMap,
): string {
  return `<div class="studio-map-editor" data-studio-slot="map-editor" data-left-collapsed="${state.leftRailCollapsed}">
    <aside class="studio-map-source" data-collapsed="${state.leftRailCollapsed}" aria-label="Sumber lokasi">
      <div id="st-step2-layers">${renderStep2Layers(record, state, pointErrors)}</div>
      <div id="st-source-tabs">${renderStudioSources(state, editable)}</div>
      <div class="studio-rail-body">
        <div id="st-step2-list">${renderStep2RailList(record, state, pointErrors)}</div>
        <div id="st-transit-source" role="region" aria-label="Katalog transit" tabindex="-1" ${state.drawer === "transit" ? "" : "hidden"}>${state.drawer === "transit" ? renderBuiltInTransitPanel(record, state, editable) : ""}</div>
        <div id="st-poi-drawer" hidden></div>
      </div>
    </aside>
    <div class="studio-split-gutter" data-split-gutter="left" role="separator" aria-orientation="vertical" aria-label="Ubah lebar panel objek" tabindex="0"></div>
    <section class="studio-map-board" aria-label="Peta permainan">
      <div id="st-step2-top" class="studio-map-top">${renderStep2Top(state, editable)}</div>
      <div id="st-map-host" class="rb-map-host" data-testid="studio-map-host" ${state.mapFailed ? "hidden" : ""}></div>
      <div id="st-map-fallback" data-testid="studio-map-fallback" ${state.mapFailed ? "" : "hidden"}>
        <p role="status">Peta belum bisa dimuat. Pilih lokasi dari daftar untuk menyuntingnya.</p>
        <button type="button" class="secondary" data-map-action="retry-map">Coba muat peta</button>
      </div>
    </section>
    <div class="studio-split-gutter" data-split-gutter="right" role="separator" aria-orientation="vertical" aria-label="Ubah lebar panel detail" tabindex="0"></div>
    <aside class="studio-map-side" data-inspector-collapsed="${state.inspectorCollapsed}" aria-label="Editor lokasi dan peta">
      <div id="st-step2-bottom">${renderStep2Bottom(record, state, editable, claimStep3, pointErrors)}</div>
    </aside>
    <div class="studio-stage-actions">
      <button type="button" class="studio-tool" data-step="1">← Draf &amp; Info</button>
      <button type="button" class="primary" data-step="3">Aturan &amp; Kartu →</button>
    </div>
  </div>`;
}

export function createNewStation(coord: GeoCoordinate, count: number): GeoStation {
  const id = `st-custom-${Date.now().toString(36)}-${count}`;
  return {
    id,
    name: `Stasiun Baru ${count + 1}`,
    latitude: coord.latitude,
    longitude: coord.longitude,
    transitLines: ["Transjakarta"],
    attributes: { kecamatan: "Kebayoran Baru", corridor: "Selatan" },
    eligibleHidingAnchor: true,
    accessNotes: "Area pejalan kaki publik di luar pintu stasiun.",
    publicHours: "05:00-23:00",
    estimatedTravelFromStartMs: 600_000,
  };
}

export function createNewPoi(coord: GeoCoordinate, count: number): GeoPoi {
  return {
    id: `poi-custom-${Date.now().toString(36)}-${count}`,
    name: `POI Publik ${count + 1}`,
    category: "taman",
    latitude: coord.latitude,
    longitude: coord.longitude,
  };
}

export function createNewLandmark(coord: GeoCoordinate, zoneId: string, count: number): ClaimLandmarkDefinition {
  return {
    id: `lm-custom-${Date.now().toString(36)}-${count}`,
    name: `Landmark Baru ${count + 1}`,
    zoneId,
    latitude: coord.latitude,
    longitude: coord.longitude,
    transitSummary: "Jalan kaki / Transjakarta",
    accessNotes: "Area publik pejalan kaki bebas tiket masuk.",
    publicHours: "06:00-22:00",
    estimatedTravelFromStartMs: 600_000,
    estimatedChallengeMs: 240_000,
  };
}

export function createNewZone(id: string, name: string, label: string, icon: string): ClaimZoneDefinition {
  return { id, name, label: label || name.slice(0, 2).toUpperCase(), icon: icon || "pin" };
}
