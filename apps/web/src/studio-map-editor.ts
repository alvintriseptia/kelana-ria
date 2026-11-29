import { openedZoneRing, studioZoneShapes, type StudioZonePreview } from "./studio-zone-editor";
import * as maplibregl from "maplibre-gl";
import { MAX_CLAIM_ZONE_POLYGONS, type GeoCoordinate, type MapConfig, type StudioPoiCandidate } from "@kelana-ria/contracts";
import { absolutizeMapUrl, absolutizeStyleSpec, circlePolygon } from "./board-map";
import type { StudioVersionRecord } from "./studio-types";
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
  record: StudioVersionRecord;
  mode: StudioMapMode;
  editable?: boolean;
  selectedTarget: { kind: "start" | "station" | "poi" | "landmark"; id: string } | null;
  transitStations?: StudioTransitPin[];
  zoneSelected?: string | null;
  zonePreview?: StudioZonePreview;
  onSelectZone?: (id: string) => void;
  onSelectZoneVertex?: (index: number) => void;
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
  | "zoneSelected"
  | "zonePreview"
  | "onSelectZone"
  | "onSelectZoneVertex"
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
  destroy: () => void;
};

function buildRadiusFeatures(
  record: StudioVersionRecord,
  selectedTarget: StudioMapEditorOptions["selectedTarget"],
  overrideCoord?: GeoCoordinate,
) {
  let radiusCenter: GeoCoordinate | null = null;
  let radiusMeters = 0;
  if (selectedTarget) {
    if (selectedTarget.kind === "start") {
      radiusCenter = overrideCoord ?? record.snapshot.startPoint;
      radiusMeters = isClaimStudioPack(record.pack)
        ? record.pack.geography.checkInRadiusMeters
        : record.pack.geography.hidingZoneRadiusMeters;
    } else if (selectedTarget.kind === "station") {
      const st = record.snapshot.stations.find((s) => s.id === selectedTarget.id);
      if (st) {
        radiusCenter = overrideCoord ?? st;
        radiusMeters = isClaimStudioPack(record.pack) ? 100 : record.pack.geography.hidingZoneRadiusMeters;
      }
    } else if (selectedTarget.kind === "landmark" && isClaimStudioPack(record.pack)) {
      const lm = record.pack.geography.landmarks.find((l) => l.id === selectedTarget.id);
      if (lm) {
        radiusCenter = overrideCoord ?? lm;
        radiusMeters = record.pack.geography.checkInRadiusMeters;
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

function buildGeoJson(
  record: StudioVersionRecord,
  selectedTarget: StudioMapEditorOptions["selectedTarget"],
  transitStations: StudioTransitPin[] = [],
) {
  const boundaryCoords = record.snapshot.boundaryPolygon.map((p) => [p.longitude, p.latitude]);
  if (boundaryCoords.length >= 3) {
    boundaryCoords.push(boundaryCoords[0]);
  }
  const boundaryFeatures =
    boundaryCoords.length >= 4
      ? [
          {
            type: "Feature" as const,
            properties: {},
            geometry: { type: "Polygon" as const, coordinates: [boundaryCoords] },
          },
        ]
      : [];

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

function zoneFeatures(record: StudioVersionRecord, selected?: string | null, preview?: StudioZonePreview): GeoJSON.Feature[] {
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
      paint: { "fill-color": "#0f766e", "fill-opacity": 0.06 },
    });
    map.addLayer({
      id: "studio-boundary-line",
      type: "line",
      source: "studio-boundary",
      paint: { "line-color": "#153d34", "line-width": 2, "line-dasharray": [4, 2] },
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

function computeStudioBounds(record: StudioVersionRecord): maplibregl.LngLatBounds {
  const bounds = new maplibregl.LngLatBounds();
  bounds.extend([record.snapshot.startPoint.longitude, record.snapshot.startPoint.latitude]);
  if (isClaimStudioPack(record.pack)) {
    for (const lm of record.pack.geography.landmarks) bounds.extend([lm.longitude, lm.latitude]);
  } else {
    for (const st of record.snapshot.stations) bounds.extend([st.longitude, st.latitude]);
  }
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
    zoneSelected: options.zoneSelected,
    zonePreview: options.zonePreview,
    onSelectZone: options.onSelectZone,
    onSelectZoneVertex: options.onSelectZoneVertex,
    onToggleTransitStation: options.onToggleTransitStation,
    onMapClick: options.onMapClick,
    onSelectTarget: options.onSelectTarget,
    onMoveTarget: options.onMoveTarget,
  };

  container.innerHTML = `<div class="board-map-shell">
    <div class="board-map-canvas" role="region" aria-label="Editor peta interaktif Studio Kreator"></div>
    <p class="board-map-attribution">
      ${config.mode === "geoapify-vector" ? "Peta vektor langsung" : "Peta vektor luring"} · © Geoapify · © OpenStreetMap contributors · Data Halte Transjakarta
    </p>
  </div>`;

  const canvasHost = container.querySelector<HTMLElement>(".board-map-canvas")!;

  let map: maplibregl.Map | undefined;
  let destroyed = false;
  let styleLoaded = false;
  const markerMap = new Map<string, MarkerEntry>();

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
    }[] = [
      {
        key: `start:${current.record.snapshot.startPoint.id}`,
        coord: current.record.snapshot.startPoint,
        label: `A · ${current.record.snapshot.startPoint.name}`,
        classes: ["board-map-pin-start"],
        target: { kind: "start", id: current.record.snapshot.startPoint.id },
      },
    ];

    if (isClaimStudioPack(current.record.pack)) {
      const zoneLabelById = new Map(current.record.pack.geography.zones.map((z) => [z.id, z.label]));
      current.record.pack.geography.landmarks.forEach((lm, idx) => {
        const zl = zoneLabelById.get(lm.zoneId) ?? lm.zoneId;
        desired.push({
          key: `landmark:${lm.id}`,
          coord: lm,
          label: `${idx + 1} · [${zl}] ${lm.name}`,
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

    const seenKeys = new Set<string>();
    for (const item of desired) {
      seenKeys.add(item.key);
      const isSel =
        current.selectedTarget?.kind === item.target.kind && current.selectedTarget?.id === item.target.id;
      const canDrag = Boolean(isSel && current.editable);
      const classes = [
        "board-map-pin",
        ...item.classes,
        isSel ? "board-map-pin-selected" : "",
        canDrag ? "board-map-pin-draggable" : "",
      ].filter(Boolean);
      const existing = markerMap.get(item.key);
      if (existing) {
        existing.target = item.target;
        existing.customClassList = syncStudioPinClasses(existing.el, existing.customClassList, classes);
        if (existing.el.textContent !== item.label) existing.el.textContent = item.label;
        existing.el.setAttribute("aria-label", item.label);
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
        btn.textContent = item.label;
        btn.dataset.mapPoint = item.target.id;
        btn.dataset.studioKind = item.target.kind;
        btn.dataset.draggable = canDrag ? "true" : "false";
        btn.setAttribute("aria-label", item.label);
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
        center: [current.record.snapshot.startPoint.longitude, current.record.snapshot.startPoint.latitude],
        zoom: 12.5,
        attributionControl: false,
        transformRequest: (url) => ({ url: absolutizeMapUrl(url) }),
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

      map.on("load", () => {
        styleLoaded = true;
        if (!map || destroyed) return;
        const latestGeo = buildGeoJson(
          current.record,
          current.selectedTarget,
          current.transitStations,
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

      map.on("error", () => {
        if (!styleLoaded) onError();
      });

      syncMarkers();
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

  return {
    update(next: StudioMapUpdate) {
      if (destroyed) return;
      current = next;
      syncSources();
      syncMarkers();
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
    destroy() {
      destroyed = true;
      for (const entry of markerMap.values()) entry.marker.remove();
      markerMap.clear();
      map?.remove();
      map = undefined;
    },
  };
}
