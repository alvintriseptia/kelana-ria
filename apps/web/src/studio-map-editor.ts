import { openedZoneRing, studioZoneShapes, type StudioZonePreview } from "./studio-zone-editor";
import { BOUNDARY_NUDGE_STEP, MAX_BOUNDARY_VERTICES, midpointOf, roundCoord, type StudioBoundaryPreview } from "./studio-boundary-editor";
import * as maplibregl from "maplibre-gl";
import { isClaimTeamRulebook, MAX_CLAIM_ZONE_POLYGONS, type GeoCoordinate, type MapConfig, type StudioPoiCandidate } from "@kelana-ria/contracts";
import { absolutizeMapUrl, absolutizeStyleSpec, circlePolygon, mapAttributionMarkup, mapProviderUnavailable, sameOriginMapRequest } from "./board-map";
import type { StudioLibraryRecord } from "./studio-types";
import { isClaimStudioPack } from "./studio-types";

export type StudioMapMode = "select" | "add" | "move" | "boundary" | "zone";
export type StudioMapLayer = "start" | "primary" | "poi" | "zone";
export type StudioTransitMode = "mrt" | "lrt" | "krl" | "transjakarta";

export type StudioTransitPin = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  mode: StudioTransitMode;
  corridor: string;
  inBoundary: boolean;
  included: boolean;
};

export type StudioMapEditorOptions = {
  container: HTMLElement;
  config: MapConfig;
  record: StudioLibraryRecord;
  mode: StudioMapMode;
  editable?: boolean;
  selectedTarget: { kind: "start" | "station" | "poi" | "landmark"; id: string } | null;
  transitStations?: StudioTransitPin[];
  errorBadges?: ReadonlyMap<string, { count: number; summary: string }>;
  zoneSelected?: string | null;
  zonePreview?: StudioZonePreview;
  boundaryPreview?: StudioBoundaryPreview;
  onSelectZone?: (id: string) => void;
  onSelectZoneVertex?: (index: number) => void;
  onSelectBoundaryVertex?: (index: number) => void;
  onMoveBoundaryVertex?: (index: number, coord: GeoCoordinate) => void;
  onInsertBoundaryVertex?: (afterIndex: number, coord: GeoCoordinate) => void;
  onRemoveBoundaryVertex?: (index: number) => void;
  onToggleTransitStation?: (stationId: string) => void;
  onMapClick: (coord: GeoCoordinate) => void;
  onSelectTarget: (target: { kind: "start" | "station" | "poi" | "landmark"; id: string }) => void;
  onMoveTarget?: (target: { kind: "start" | "station" | "poi" | "landmark"; id: string }, coord: GeoCoordinate) => void;
  onSelectPoiCandidate: (id: string) => void;
  onError: () => void;
};

export type StudioMapUpdate = Pick<
  StudioMapEditorOptions,
  | "record"
  | "mode"
  | "editable"
  | "selectedTarget"
  | "transitStations"
  | "errorBadges"
  | "zoneSelected"
  | "zonePreview"
  | "boundaryPreview"
  | "onSelectZone"
  | "onSelectZoneVertex"
  | "onSelectBoundaryVertex"
  | "onMoveBoundaryVertex"
  | "onInsertBoundaryVertex"
  | "onRemoveBoundaryVertex"
  | "onToggleTransitStation"
  | "onMapClick"
  | "onSelectTarget"
  | "onMoveTarget"
>;

type StudioMapCandidate = Pick<StudioPoiCandidate, "osmId" | "latitude" | "longitude">;

export type StudioMapEditorHandle = {
  update: (next: StudioMapUpdate) => void;
  setPoiCandidates: (candidates: readonly StudioMapCandidate[], selectedId: string | null) => void;
  recenter: () => void;
  panTo: (coord: GeoCoordinate, zoom?: number) => void;
  resize: () => void;
  destroy: () => void;
};

function buildRadiusFeatures(
  record: StudioLibraryRecord,
  selectedTarget: StudioMapEditorOptions["selectedTarget"],
  overrideCoord?: GeoCoordinate,
) {
  let radiusCenter: GeoCoordinate | null = null;
  let radiusMeters = 0;
  if (selectedTarget) {
    if (selectedTarget.kind === "start") {
      radiusCenter = overrideCoord ?? record.snapshot.startPoint;
      radiusMeters = isClaimStudioPack(record.pack) || isClaimTeamRulebook(record.pack)
        ? record.pack.geography.checkInRadiusMeters
        : record.pack.geography.hidingZoneRadiusMeters;
    } else if (selectedTarget.kind === "station") {
      const st = record.snapshot.stations.find((s) => s.id === selectedTarget.id);
      if (st) {
        radiusCenter = overrideCoord ?? st;
        radiusMeters = isClaimStudioPack(record.pack) || isClaimTeamRulebook(record.pack) ? 100 : record.pack.geography.hidingZoneRadiusMeters;
      }
    } else if (selectedTarget.kind === "landmark" && (isClaimStudioPack(record.pack) || isClaimTeamRulebook(record.pack))) {
      const lm = record.pack.geography.landmarks.find((l) => l.id === selectedTarget.id);
      if (lm) {
        radiusCenter = overrideCoord ?? lm;
        radiusMeters = ("interactionRadiusMeters" in lm ? lm.interactionRadiusMeters : undefined) ?? record.pack.geography.checkInRadiusMeters;
      }
    }
  }
  return radiusCenter && radiusMeters > 0
    ? [
        {
          type: "Feature" as const,
          properties: {},
          geometry: { type: "Polygon" as const, coordinates: [circlePolygon(radiusCenter, radiusMeters)] },
        },
      ]
    : [];
}

function buildBoundaryFeatures(points: readonly GeoCoordinate[], editing: boolean, invalid: boolean) {
  const coords = points.map((p) => [p.longitude, p.latitude]);
  const props = { editing, invalid };
  if (coords.length >= 3) {
    return [
      {
        type: "Feature" as const,
        properties: props,
        geometry: { type: "Polygon" as const, coordinates: [[...coords, coords[0]]] },
      },
    ];
  }
  if (coords.length === 2) {
    return [
      {
        type: "Feature" as const,
        properties: props,
        geometry: { type: "LineString" as const, coordinates: coords },
      },
    ];
  }
  return [];
}

function buildGeoJson(
  record: StudioLibraryRecord,
  selectedTarget: StudioMapEditorOptions["selectedTarget"],
  transitStations: StudioTransitPin[] = [],
  boundaryPreview?: StudioBoundaryPreview,
) {
  const boundaryFeatures = boundaryPreview
    ? buildBoundaryFeatures(boundaryPreview.points, true, boundaryPreview.invalid)
    : buildBoundaryFeatures(record.snapshot.boundaryPolygon, false, false);

  const radiusFeatures = buildRadiusFeatures(record, selectedTarget);

  const transitFeatures = transitStations.map((st) => ({
    type: "Feature" as const,
    properties: {
      id: st.id,
      name: st.name,
      mode: st.mode,
      corridor: st.corridor,
      inBoundary: st.inBoundary,
      included: st.included,
    },
    geometry: { type: "Point" as const, coordinates: [st.lng, st.lat] },
  }));

  return { boundaryFeatures, radiusFeatures, transitFeatures };
}

function zoneFeatures(record: StudioLibraryRecord, selected?: string | null, preview?: StudioZonePreview): GeoJSON.Feature[] {
  if (!isClaimStudioPack(record.pack)) return [];
  const features: GeoJSON.Feature[] = [];
  function add(zoneId: string, points: GeoCoordinate[], draft: boolean) {
    const coordinates = points.map(({ longitude, latitude }) => [longitude, latitude]);
    const properties = { zoneId, draft, selected: zoneId === selected };
    if (coordinates.length >= 3) {
      features.push({ type: "Feature", properties, geometry: {
        type: "Polygon", coordinates: [[...coordinates, coordinates[0]]],
      } });
    } else if (coordinates.length === 2 && draft) {
      features.push({ type: "Feature", properties, geometry: { type: "LineString", coordinates } });
    }
    if (draft) coordinates.forEach((coordinate, vertex) => features.push({
      type: "Feature", properties: { ...properties, vertex, focus: vertex === preview?.vertex },
      geometry: { type: "Point", coordinates: coordinate },
    }));
  }
  for (const shape of studioZoneShapes(record.snapshot).slice(0, MAX_CLAIM_ZONE_POLYGONS)) {
    if (shape.zoneId !== preview?.zoneId) add(shape.zoneId, openedZoneRing(shape), false);
  }
  if (preview) add(preview.zoneId, preview.points, true);
  return features;
}

function mountZoneLayers(map: maplibregl.Map) {
  map.addSource("studio-zone-shapes", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "studio-zone-fill", type: "fill", source: "studio-zone-shapes", filter: ["==", ["geometry-type"], "Polygon"],
    paint: { "fill-color": ["case", ["get", "selected"], "#28755d", "#59857c"], "fill-opacity": ["case", ["get", "selected"], 0.23, 0.10] } });
  map.addLayer({ id: "studio-zone-outline", type: "line", source: "studio-zone-shapes", filter: ["!=", ["geometry-type"], "Point"],
    paint: { "line-color": ["case", ["get", "selected"], "#235f4d", "#4c6e65"], "line-width": ["case", ["get", "selected"], 3, 1.5] } });
  map.addLayer({ id: "studio-zone-vertices", type: "circle", source: "studio-zone-shapes", filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": ["case", ["get", "focus"], 8, 6], "circle-color": ["case", ["get", "focus"], "#ffce55", "#ffffff"],
      "circle-stroke-color": "#235f4d", "circle-stroke-width": 2 } });
}

function ensureOverlayLayers(
  map: maplibregl.Map,
  geo: ReturnType<typeof buildGeoJson>,
) {
  if (!map.getSource("studio-boundary")) {
    map.addSource("studio-boundary", {
      type: "geojson",
      data: { type: "FeatureCollection", features: geo.boundaryFeatures as never },
    });
    map.addLayer({
      id: "studio-boundary-fill",
      type: "fill",
      source: "studio-boundary",
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: {
        "fill-color": ["case", ["boolean", ["get", "invalid"], false], "#dc2626", "#0f766e"],
        "fill-opacity": ["case", ["boolean", ["get", "editing"], false], 0.14, 0.06],
      },
    });
    map.addLayer({
      id: "studio-boundary-line",
      type: "line",
      source: "studio-boundary",
      paint: {
        "line-color": ["case", ["boolean", ["get", "invalid"], false], "#dc2626", ["case", ["boolean", ["get", "editing"], false], "#0f766e", "#153d34"]],
        "line-width": ["case", ["boolean", ["get", "editing"], false], 3, 2],
        "line-dasharray": [4, 2],
      },
    });
  }
  if (!map.getSource("studio-radius")) {
    map.addSource("studio-radius", {
      type: "geojson",
      data: { type: "FeatureCollection", features: geo.radiusFeatures as never },
    });
    map.addLayer({
      id: "studio-radius-fill",
      type: "fill",
      source: "studio-radius",
      paint: { "fill-color": "#d97706", "fill-opacity": 0.16 },
    });
    map.addLayer({
      id: "studio-radius-line",
      type: "line",
      source: "studio-radius",
      paint: { "line-color": "#d97706", "line-width": 2 },
    });
  }
  if (!map.getSource("studio-transit")) {
    map.addSource("studio-transit", {
      type: "geojson",
      data: { type: "FeatureCollection", features: geo.transitFeatures as never },
    });
    map.addLayer({
      id: "studio-transit-circles",
      type: "circle",
      source: "studio-transit",
      paint: {
        "circle-radius": ["case", ["boolean", ["get", "included"], false], 7.5, 5],
        "circle-color": [
          "match",
          ["get", "mode"],
          "mrt",
          "#0f766e",
          "lrt",
          "#9333ea",
          "krl",
          "#dc2626",
          "#2563eb",
        ],
        "circle-opacity": [
          "case",
          ["boolean", ["get", "included"], false],
          0.95,
          ["case", ["boolean", ["get", "inBoundary"], false], 0.42, 0.18],
        ],
        "circle-stroke-width": ["case", ["boolean", ["get", "included"], false], 2, 1],
        "circle-stroke-color": "#ffffff",
      },
    });
  }
}

function offlineStudioStyle(): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [{ id: "bg", type: "background", paint: { "background-color": "#f3f4eb" } }],
  };
}

type StudioTarget = NonNullable<StudioMapEditorOptions["selectedTarget"]>;
type MarkerEntry = {
  marker: maplibregl.Marker;
  el: HTMLButtonElement;
  customClassList: string[];
  target: StudioTarget;
  lat: number;
  lng: number;
  draggable: boolean;
  lastDragEnd: number;
};

function syncStudioPinClasses(el: HTMLElement, prev: string[], next: string[]): string[] {
  if (prev.length === next.length && prev.every((c, i) => c === next[i])) return prev;
  for (const cls of prev) {
    if (cls) el.classList.remove(cls);
  }
  for (const cls of next) {
    if (cls) el.classList.add(cls);
  }
  return next;
}

function computeStudioBounds(record: StudioLibraryRecord): maplibregl.LngLatBounds {
  const bounds = new maplibregl.LngLatBounds();
  const start = record.snapshot.startPoint;
  if (start.id || !isClaimTeamRulebook(record.pack)) bounds.extend([start.longitude, start.latitude]);
  if (isClaimStudioPack(record.pack) || isClaimTeamRulebook(record.pack)) {
    for (const lm of record.pack.geography.landmarks) bounds.extend([lm.longitude, lm.latitude]);
  } else {
    for (const st of record.snapshot.stations) bounds.extend([st.longitude, st.latitude]);
  }
  if (bounds.isEmpty()) {
    for (const point of record.snapshot.boundaryPolygon) bounds.extend([point.longitude, point.latitude]);
  }
  if (bounds.isEmpty()) bounds.extend([106.827, -6.175]);
  return bounds;
}

export function mountStudioMapEditor(options: StudioMapEditorOptions): StudioMapEditorHandle {
  const { container, config, onError, onSelectPoiCandidate } = options;
  let current: StudioMapUpdate = {
    record: options.record,
    mode: options.mode,
    editable: options.editable,
    selectedTarget: options.selectedTarget,
    transitStations: options.transitStations,
    errorBadges: options.errorBadges,
    zoneSelected: options.zoneSelected,
    zonePreview: options.zonePreview,
    boundaryPreview: options.boundaryPreview,
    onSelectZone: options.onSelectZone,
    onSelectZoneVertex: options.onSelectZoneVertex,
    onSelectBoundaryVertex: options.onSelectBoundaryVertex,
    onMoveBoundaryVertex: options.onMoveBoundaryVertex,
    onInsertBoundaryVertex: options.onInsertBoundaryVertex,
    onRemoveBoundaryVertex: options.onRemoveBoundaryVertex,
    onToggleTransitStation: options.onToggleTransitStation,
    onMapClick: options.onMapClick,
    onSelectTarget: options.onSelectTarget,
    onMoveTarget: options.onMoveTarget,
  };

  container.innerHTML = `<div class="board-map-shell">
    <div class="board-map-canvas" role="region" aria-label="Editor peta interaktif Studio Kreator"></div>
    ${mapAttributionMarkup(config)}
  </div>`;

  const canvasHost = container.querySelector<HTMLElement>(".board-map-canvas")!;

  let map: maplibregl.Map | undefined;
  let destroyed = false;
  let styleLoaded = false;
  const markerMap = new Map<string, MarkerEntry>();
  type BoundaryVertexEntry = {
    marker: maplibregl.Marker;
    el: HTMLButtonElement;
    index: number;
    lat: number;
    lng: number;
    draggable: boolean;
    lastDragEnd: number;
  };
  type BoundaryMidpointEntry = {
    marker: maplibregl.Marker;
    el: HTMLButtonElement;
    afterIndex: number;
    lat: number;
    lng: number;
  };
  const boundaryVertexMarkers = new Map<number, BoundaryVertexEntry>();
  const boundaryMidpointMarkers = new Map<number, BoundaryMidpointEntry>();
  let draggingBoundary = false;

  function releaseBoundaryDrag() {
    if (!draggingBoundary) return;
    draggingBoundary = false;
    map?.dragPan.enable();
  }

  const onWindowPointerRelease = () => releaseBoundaryDrag();
  window.addEventListener("pointercancel", onWindowPointerRelease);
  window.addEventListener("blur", onWindowPointerRelease);

  function updateLiveBoundaryDrag(dragIndex: number, coord: GeoCoordinate) {
    if (!map || !styleLoaded || destroyed || !current.boundaryPreview) return;
    const boundarySrc = map.getSource<maplibregl.GeoJSONSource>("studio-boundary");
    if (!boundarySrc) return;
    const points = current.boundaryPreview.points.map((p, i) => (i === dragIndex ? coord : p));
    const features = buildBoundaryFeatures(points, true, current.boundaryPreview.invalid);
    boundarySrc.setData({ type: "FeatureCollection", features: features as never });
  }

  function clearBoundaryHandles() {
    releaseBoundaryDrag();
    for (const entry of boundaryVertexMarkers.values()) entry.marker.remove();
    boundaryVertexMarkers.clear();
    for (const entry of boundaryMidpointMarkers.values()) entry.marker.remove();
    boundaryMidpointMarkers.clear();
  }

  function syncBoundaryHandles() {
    if (!map || destroyed) return;
    const preview = current.boundaryPreview;
    if (!preview) {
      clearBoundaryHandles();
      container.dataset.studioBoundaryVertices = "0";
      return;
    }
    const entering = boundaryVertexMarkers.size === 0 && preview.points.length >= 2;
    const { points, vertex } = preview;
    const canEdit = Boolean(current.editable);
    container.dataset.studioBoundaryVertices = String(points.length);
    if (entering && styleLoaded) {
      const bounds = new maplibregl.LngLatBounds();
      for (const pt of points) bounds.extend([pt.longitude, pt.latitude]);
      map.fitBounds(bounds, { padding: 40, maxZoom: 14.5, duration: 0 });
    }

    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      const isSel = vertex === i;
      const existing = boundaryVertexMarkers.get(i);
      if (existing) {
        existing.index = i;
        existing.el.dataset.boundaryVertex = String(i);
        existing.el.textContent = String(i + 1);
        existing.el.setAttribute("aria-label", `Sudut batas ${i + 1}`);
        existing.el.setAttribute("aria-pressed", isSel ? "true" : "false");
        existing.el.classList.toggle("studio-boundary-vertex-selected", isSel);
        existing.el.classList.toggle("studio-boundary-vertex-invalid", preview.invalid);
        if (existing.draggable !== canEdit) {
          existing.draggable = canEdit;
          existing.marker.setDraggable(canEdit);
        }
        if (existing.lat !== point.latitude || existing.lng !== point.longitude) {
          existing.lat = point.latitude;
          existing.lng = point.longitude;
          existing.marker.setLngLat([point.longitude, point.latitude]);
        }
      } else {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `studio-boundary-vertex${isSel ? " studio-boundary-vertex-selected" : ""}${preview.invalid ? " studio-boundary-vertex-invalid" : ""}`;
        btn.textContent = String(i + 1);
        btn.dataset.boundaryVertex = String(i);
        btn.setAttribute("aria-label", `Sudut batas ${i + 1}`);
        btn.setAttribute("aria-pressed", isSel ? "true" : "false");
        const marker = new maplibregl.Marker({ element: btn, draggable: canEdit })
          .setLngLat([point.longitude, point.latitude])
          .addTo(map);
        const entry: BoundaryVertexEntry = {
          marker,
          el: btn,
          index: i,
          lat: point.latitude,
          lng: point.longitude,
          draggable: canEdit,
          lastDragEnd: 0,
        };
        marker.on("dragstart", () => {
          draggingBoundary = true;
          map?.dragPan.disable();
        });
        marker.on("drag", () => {
          const ll = entry.marker.getLngLat();
          updateLiveBoundaryDrag(entry.index, { latitude: ll.lat, longitude: ll.lng });
        });
        marker.on("dragend", () => {
          releaseBoundaryDrag();
          const ll = entry.marker.getLngLat();
          const coord = roundCoord({ latitude: ll.lat, longitude: ll.lng });
          entry.lat = coord.latitude;
          entry.lng = coord.longitude;
          entry.lastDragEnd = Date.now();
          entry.marker.setLngLat([coord.longitude, coord.latitude]);
          current.onMoveBoundaryVertex?.(entry.index, coord);
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (Date.now() - entry.lastDragEnd < 200) return;
          current.onSelectBoundaryVertex?.(entry.index);
        });
        btn.addEventListener("keydown", (e) => {
          if (!current.editable || !current.boundaryPreview) return;
          const step = e.shiftKey ? BOUNDARY_NUDGE_STEP * 4 : BOUNDARY_NUDGE_STEP;
          const pt = current.boundaryPreview.points[entry.index];
          if (!pt) return;
          if (e.key === "ArrowUp") {
            e.preventDefault();
            current.onMoveBoundaryVertex?.(entry.index, roundCoord({ latitude: pt.latitude + step, longitude: pt.longitude }));
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            current.onMoveBoundaryVertex?.(entry.index, roundCoord({ latitude: pt.latitude - step, longitude: pt.longitude }));
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            current.onMoveBoundaryVertex?.(entry.index, roundCoord({ latitude: pt.latitude, longitude: pt.longitude - step }));
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            current.onMoveBoundaryVertex?.(entry.index, roundCoord({ latitude: pt.latitude, longitude: pt.longitude + step }));
          } else if (e.key === "Delete" || e.key === "Backspace") {
            e.preventDefault();
            current.onRemoveBoundaryVertex?.(entry.index);
          }
        });
        boundaryVertexMarkers.set(i, entry);
      }
    }
    for (const [idx, entry] of boundaryVertexMarkers.entries()) {
      if (idx >= points.length) {
        entry.marker.remove();
        boundaryVertexMarkers.delete(idx);
      }
    }

    const showMidpoints = canEdit && points.length >= 2 && points.length < MAX_BOUNDARY_VERTICES;
    const midCount = showMidpoints ? points.length : 0;
    for (let i = 0; i < midCount; i++) {
      const mid = midpointOf(points[i], points[(i + 1) % points.length]);
      const existing = boundaryMidpointMarkers.get(i);
      if (existing) {
        existing.afterIndex = i;
        existing.el.dataset.boundaryMidpoint = String(i);
        existing.el.setAttribute("aria-label", `Sisipkan sudut setelah sudut ${i + 1}`);
        if (existing.lat !== mid.latitude || existing.lng !== mid.longitude) {
          existing.lat = mid.latitude;
          existing.lng = mid.longitude;
          existing.marker.setLngLat([mid.longitude, mid.latitude]);
        }
      } else {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "studio-boundary-midpoint";
        btn.textContent = "+";
        btn.dataset.boundaryMidpoint = String(i);
        btn.setAttribute("aria-label", `Sisipkan sudut setelah sudut ${i + 1}`);
        const marker = new maplibregl.Marker({ element: btn, draggable: false })
          .setLngLat([mid.longitude, mid.latitude])
          .addTo(map);
        const entry: BoundaryMidpointEntry = {
          marker,
          el: btn,
          afterIndex: i,
          lat: mid.latitude,
          lng: mid.longitude,
        };
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const currentMid = current.boundaryPreview?.points[entry.afterIndex] &&
            current.boundaryPreview.points[(entry.afterIndex + 1) % current.boundaryPreview.points.length]
            ? midpointOf(
                current.boundaryPreview.points[entry.afterIndex],
                current.boundaryPreview.points[(entry.afterIndex + 1) % current.boundaryPreview.points.length],
              )
            : { latitude: entry.lat, longitude: entry.lng };
          current.onInsertBoundaryVertex?.(entry.afterIndex, currentMid);
        });
        boundaryMidpointMarkers.set(i, entry);
      }
    }
    for (const [idx, entry] of boundaryMidpointMarkers.entries()) {
      if (idx >= midCount) {
        entry.marker.remove();
        boundaryMidpointMarkers.delete(idx);
      }
    }
  }

  function updateLiveRadius(target: StudioTarget, coord: GeoCoordinate) {
    if (!map || !styleLoaded || destroyed) return;
    const radiusSrc = map.getSource<maplibregl.GeoJSONSource>("studio-radius");
    if (!radiusSrc) return;
    const features = buildRadiusFeatures(current.record, target, coord);
    radiusSrc.setData({ type: "FeatureCollection", features: features as never });
  }

  let poiCandidates: readonly StudioMapCandidate[] = [];
  let selectedPoiId: string | null = null;

  function syncPoiCandidates() {
    const source = map?.getSource<maplibregl.GeoJSONSource>("osm-poi-candidates");
    if (!source) return;
    container.dataset.studioPreviewCount = String(poiCandidates.length);
    source.setData({
      type: "FeatureCollection",
      features: poiCandidates.map(candidate => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [candidate.longitude, candidate.latitude] },
        properties: { id: candidate.osmId, selected: candidate.osmId === selectedPoiId },
      })),
    });
  }

  function syncSources() {
    if (!map || !styleLoaded || destroyed) return;
    const { boundaryFeatures, radiusFeatures, transitFeatures } = buildGeoJson(
      current.record,
      current.selectedTarget,
      current.transitStations,
      current.boundaryPreview,
    );
    const zoneSource = map.getSource<maplibregl.GeoJSONSource>("studio-zone-shapes");
    if (zoneSource) {
      const features = zoneFeatures(current.record, current.zoneSelected, current.zonePreview);
      container.dataset.studioZoneFeatures = String(features.length);
      zoneSource.setData({ type: "FeatureCollection", features });
    }
    const boundarySrc = map.getSource<maplibregl.GeoJSONSource>("studio-boundary");
    if (boundarySrc) {
      boundarySrc.setData({ type: "FeatureCollection", features: boundaryFeatures as never });
    }
    const radiusSrc = map.getSource<maplibregl.GeoJSONSource>("studio-radius");
    if (radiusSrc) {
      radiusSrc.setData({ type: "FeatureCollection", features: radiusFeatures as never });
    }
    const transitSrc = map.getSource<maplibregl.GeoJSONSource>("studio-transit");
    if (transitSrc) {
      transitSrc.setData({ type: "FeatureCollection", features: transitFeatures as never });
    }
  }

  function syncMarkers() {
    if (!map || destroyed) return;
    const desired: {
      key: string;
      coord: GeoCoordinate;
      label: string;
      classes: string[];
      target: StudioTarget;
    }[] = current.record.snapshot.startPoint.id || !isClaimTeamRulebook(current.record.pack) ? [
      {
        key: `start:${current.record.snapshot.startPoint.id}`,
        coord: current.record.snapshot.startPoint,
        label: `A · ${current.record.snapshot.startPoint.name}`,
        classes: ["board-map-pin-start"],
        target: { kind: "start", id: current.record.snapshot.startPoint.id },
      },
    ] : [];

    const pack = current.record.pack;
    if (isClaimStudioPack(pack) || isClaimTeamRulebook(pack)) {
      const zoneLabelById = isClaimStudioPack(pack) ? new Map(pack.geography.zones.map((z) => [z.id, z.label])) : undefined;
      pack.geography.landmarks.forEach((lm, idx) => {
        const zone = "zoneId" in lm ? zoneLabelById?.get(lm.zoneId) ?? lm.zoneId : undefined;
        desired.push({
          key: `landmark:${lm.id}`,
          coord: lm,
          label: `${idx + 1} · ${zone ? `[${zone}] ` : ""}${lm.name}`,
          classes: [],
          target: { kind: "landmark", id: lm.id },
        });
      });
    } else {
      current.record.snapshot.stations.forEach((st, idx) => {
        desired.push({
          key: `station:${st.id}`,
          coord: st,
          label: `${idx + 1} · ${st.name}`,
          classes: st.eligibleHidingAnchor ? [] : ["board-map-pin-dimmed"],
          target: { kind: "station", id: st.id },
        });
      });
    }
    current.record.snapshot.pois.forEach((poi) => {
      desired.push({
        key: `poi:${poi.id}`,
        coord: poi,
        label: `★ ${poi.name}`,
        classes: ["board-map-pin-claimed"],
        target: { kind: "poi", id: poi.id },
      });
    });

    function renderPinContent(btn: HTMLButtonElement, label: string, err?: { count: number; summary: string }) {
      const badgeText = err && err.count > 0 ? (err.count > 1 ? `!${err.count}` : "!") : "";
      if (!badgeText) {
        if (btn.childElementCount > 0 || btn.textContent !== label) btn.textContent = label;
        btn.removeAttribute("title");
        delete btn.dataset.errorCount;
        btn.setAttribute("aria-label", label);
        return;
      }
      const nextSignature = `${label}\u0000${badgeText}`;
      if (btn.dataset.pinSig !== nextSignature) {
        btn.dataset.pinSig = nextSignature;
        btn.replaceChildren();
        const labelSpan = document.createElement("span");
        labelSpan.className = "board-map-pin-label";
        labelSpan.textContent = label;
        const badge = document.createElement("span");
        badge.className = "board-map-pin-badge";
        badge.setAttribute("aria-hidden", "true");
        badge.textContent = badgeText;
        btn.append(labelSpan, badge);
      }
      btn.dataset.errorCount = String(err!.count);
      btn.title = err!.summary;
      btn.setAttribute("aria-label", `${label} — ${err!.count} masalah: ${err!.summary}`);
    }

    const seenKeys = new Set<string>();
    for (const item of desired) {
      seenKeys.add(item.key);
      const isSel =
        current.selectedTarget?.kind === item.target.kind && current.selectedTarget?.id === item.target.id;
      const canDrag = Boolean(isSel && current.editable);
      const err = current.errorBadges?.get(item.key);
      const hasError = Boolean(err && err.count > 0);
      const classes = [
        "board-map-pin",
        ...item.classes,
        hasError ? "board-map-pin-error" : "",
        isSel ? "board-map-pin-selected" : "",
        canDrag ? "board-map-pin-draggable" : "",
      ].filter(Boolean);
      const existing = markerMap.get(item.key);
      if (existing) {
        existing.target = item.target;
        existing.customClassList = syncStudioPinClasses(existing.el, existing.customClassList, classes);
        if (!hasError) delete existing.el.dataset.pinSig;
        renderPinContent(existing.el, item.label, err);
        existing.el.dataset.mapPoint = item.target.id;
        existing.el.dataset.draggable = canDrag ? "true" : "false";
        if (existing.draggable !== canDrag) {
          existing.draggable = canDrag;
          existing.marker.setDraggable(canDrag);
        }
        if (existing.lat !== item.coord.latitude || existing.lng !== item.coord.longitude) {
          existing.lat = item.coord.latitude;
          existing.lng = item.coord.longitude;
          existing.marker.setLngLat([item.coord.longitude, item.coord.latitude]);
        }
      } else {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.classList.add(...classes);
        renderPinContent(btn, item.label, err);
        btn.dataset.mapPoint = item.target.id;
        btn.dataset.studioKind = item.target.kind;
        btn.dataset.draggable = canDrag ? "true" : "false";
        const marker = new maplibregl.Marker({ element: btn, draggable: canDrag })
          .setLngLat([item.coord.longitude, item.coord.latitude])
          .addTo(map);
        const entry: MarkerEntry = {
          marker,
          el: btn,
          customClassList: classes,
          target: item.target,
          lat: item.coord.latitude,
          lng: item.coord.longitude,
          draggable: canDrag,
          lastDragEnd: 0,
        };
        marker.on("drag", () => {
          const ll = entry.marker.getLngLat();
          updateLiveRadius(entry.target, { latitude: ll.lat, longitude: ll.lng });
        });
        marker.on("dragend", () => {
          const ll = entry.marker.getLngLat();
          const coord: GeoCoordinate = {
            latitude: Number(ll.lat.toFixed(5)),
            longitude: Number(ll.lng.toFixed(5)),
          };
          entry.lat = coord.latitude;
          entry.lng = coord.longitude;
          entry.lastDragEnd = Date.now();
          entry.marker.setLngLat([coord.longitude, coord.latitude]);
          updateLiveRadius(entry.target, coord);
          current.onMoveTarget?.(entry.target, coord);
        });
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (Date.now() - entry.lastDragEnd < 200) return;
          current.onSelectTarget(entry.target);
        });
        markerMap.set(item.key, entry);
      }
    }

    for (const [key, entry] of markerMap.entries()) {
      if (!seenKeys.has(key)) {
        entry.marker.remove();
        markerMap.delete(key);
      }
    }
  }

  function initMap(style: maplibregl.StyleSpecification) {
    if (destroyed) return;
    try {
      map = new maplibregl.Map({
        container: canvasHost,
        style,
        center: computeStudioBounds(current.record).getCenter(),
        zoom: 12.5,
        attributionControl: false,
        transformRequest: sameOriginMapRequest,
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

      map.on("load", () => {
        styleLoaded = true;
        if (!map || destroyed) return;
        const latestGeo = buildGeoJson(
          current.record,
          current.selectedTarget,
          current.transitStations,
          current.boundaryPreview,
        );
        ensureOverlayLayers(map, latestGeo);
        if (isClaimStudioPack(current.record.pack)) mountZoneLayers(map);
        syncSources();
        map.addSource("osm-poi-candidates", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "osm-poi-candidates",
          type: "circle",
          source: "osm-poi-candidates",
          paint: {
            "circle-radius": ["case", ["boolean", ["get", "selected"], false], 10, 7],
            "circle-color": "#fff",
            "circle-opacity": 0.25,
            "circle-stroke-width": 3,
            "circle-stroke-color": "#8b4c05",
          },
        });
        syncPoiCandidates();
        syncSources();
        syncMarkers();
        syncBoundaryHandles();
        map.fitBounds(computeStudioBounds(current.record), { padding: 36, maxZoom: 14.5, duration: 0 });
      });

      map.on("click", (ev) => {
        if (map?.getLayer("osm-poi-candidates")) {
          const padding = new maplibregl.Point(10, 10);
          const bounds: [maplibregl.Point, maplibregl.Point] = [ev.point.sub(padding), ev.point.add(padding)];
          const id = map.queryRenderedFeatures(bounds, { layers: ["osm-poi-candidates"] })[0]?.properties?.id;
          if (typeof id === "string") {
            onSelectPoiCandidate(id);
            return;
          }
        }
        if (current.mode === "select" && current.onToggleTransitStation && map?.getLayer("studio-transit-circles")) {
          const hits = map.queryRenderedFeatures(ev.point, { layers: ["studio-transit-circles"] });
          const hitId = hits[0]?.properties?.id;
          if (typeof hitId === "string" && hitId) {
            current.onToggleTransitStation(hitId);
            return;
          }
        }
        if (current.mode === "zone" && current.zonePreview?.tool === "select" && map?.getLayer("studio-zone-vertices")) {
          const padding = new maplibregl.Point(12, 12);
          const hits = map.queryRenderedFeatures([ev.point.sub(padding), ev.point.add(padding)], { layers: ["studio-zone-vertices"] });
          const vertex = hits[0]?.properties?.vertex;
          if (typeof vertex === "number") {
            current.onSelectZoneVertex?.(vertex);
            return;
          }
        }
        if (current.mode === "select" && current.zoneSelected !== undefined && map?.getLayer("studio-zone-fill")) {
          const zone = map.queryRenderedFeatures(ev.point, { layers: ["studio-zone-fill"] })[0]?.properties?.zoneId;
          if (typeof zone === "string") {
            current.onSelectZone?.(zone);
            return;
          }
        }
        current.onMapClick({
          latitude: Number(ev.lngLat.lat.toFixed(5)),
          longitude: Number(ev.lngLat.lng.toFixed(5)),
        });
      });

      map.on("error", ({ error }) => {
        if (!styleLoaded || mapProviderUnavailable(error)) onError();
      });

      syncMarkers();
      syncBoundaryHandles();
    } catch {
      onError();
    }
  }

  if (config.mode === "geoapify-vector" && config.styleUrl) {
    void fetch(absolutizeMapUrl(config.styleUrl))
      .then(async (res) => {
        if (!res.ok) throw new Error(`style-${res.status}`);
        const raw = (await res.json()) as Record<string, unknown>;
        initMap(absolutizeStyleSpec(raw));
      })
      .catch(() => {
        if (!destroyed) onError();
      });
  } else {
    initMap(offlineStudioStyle());
  }

  let resizeFrame = 0;
  function scheduleResize() {
    if (destroyed || !map || resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      if (!destroyed && map && canvasHost.offsetWidth > 0 && canvasHost.offsetHeight > 0) {
        map.resize();
      }
    });
  }
  const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(() => scheduleResize()) : null;
  resizeObserver?.observe(canvasHost);

  return {
    update(next: StudioMapUpdate) {
      if (destroyed) return;
      current = next;
      syncSources();
      syncMarkers();
      syncBoundaryHandles();
      scheduleResize();
    },
    setPoiCandidates(candidates, selectedId) {
      if (poiCandidates === candidates && selectedPoiId === selectedId) return;
      poiCandidates = candidates;
      selectedPoiId = selectedId;
      syncPoiCandidates();
    },
    recenter() {
      if (destroyed || !map) return;
      map.fitBounds(computeStudioBounds(current.record), { padding: 36, maxZoom: 14.5, duration: 250 });
    },
    panTo(coord: GeoCoordinate, zoom?: number) {
      if (destroyed || !map) return;
      const targetZoom = zoom ?? Math.max(map.getZoom(), 14.5);
      map.easeTo({ center: [coord.longitude, coord.latitude], zoom: targetZoom, duration: 250 });
    },
    resize() {
      scheduleResize();
    },
    destroy() {
      destroyed = true;
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      resizeObserver?.disconnect();
      window.removeEventListener("pointercancel", onWindowPointerRelease);
      window.removeEventListener("blur", onWindowPointerRelease);
      clearBoundaryHandles();
      for (const entry of markerMap.values()) entry.marker.remove();
      markerMap.clear();
      map?.remove();
      map = undefined;
    },
  };
}
