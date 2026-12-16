import polygonClipping, { type MultiPolygon, type Polygon } from "polygon-clipping";
import * as maplibregl from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoCoordinate, MapConfig, SeekDeductionOverlay, SeekMapPreview, SoloPoint } from "@kelana-ria/contracts";
import { closedMapRing, territoryFeature, type BoardTerritory } from "./tactical-map-geometry";
import { playerMapPalette, playerMapStyle } from "./player-map-style";
import "./board-map.css";
import "./board-map-tokens.css";

maplibregl.setWorkerUrl(maplibreWorkerUrl);

export type BoardMapRadarCircle = {
  id: string;
  center: SoloPoint;
  radiusMeters: number;
  inside: boolean;
  preview?: "pending" | "correct" | "incorrect";
};

export type BoardMapPoint = SoloPoint & {
  label?: string;
  markerText?: string;
  markerKind?: "thermometer" | "seeker" | "station" | "landmark" | "zone" | "rival";
  landmarkArt?: "museum" | "park" | "station";
  ownerStyle?: "mine" | "rival";
  colors?: { foreground: string; background: string };
  freshness?: "fresh" | "aging" | "stale";
  dataAttrs?: Record<string, string>;
  eligible?: boolean;
  claimed?: boolean;
  selectable?: boolean;
  dimmed?: boolean;
  statusTag?: "unclaimed" | "claimed" | "locked" | "shielded" | "double";
};

type BoardCamera = Pick<maplibregl.CameraOptions, "center" | "zoom" | "bearing" | "pitch"> & {
  padding?: maplibregl.PaddingOptions;
};

export type BoardMapOptions = {
  container: HTMLElement;
  config: MapConfig;
  localBasemap?: { style: maplibregl.StyleSpecification; credit: string; creditUrl?: string };
  explorationControls?: boolean;
  theme?: "player";
  start: SoloPoint;
  startSelectable?: boolean;
  hideStart?: boolean;
  startLabel?: string;
  camera?: BoardCamera;
  fitPadding?: maplibregl.PaddingOptions;
  focusPoints?: GeoCoordinate[];
  deductionBoundary?: GeoCoordinate[];
  gameBoundary?: GeoCoordinate[];
  territories?: BoardTerritory[];
  thermometer?: { start: GeoCoordinate; end?: GeoCoordinate; confirmed?: boolean };
  checkpoints: BoardMapPoint[];
  labels?: BoardMapPoint[];
  selectedId?: string;
  radarCircles?: BoardMapRadarCircle[];
  deductionOverlays?: SeekDeductionOverlay[];
  hidingZone?: { center: GeoCoordinate; radiusMeters: number };
  selfLocation?: { latitude: number; longitude: number; accuracy: number };
  checkInTarget?: { center: GeoCoordinate; radiusMeters: number };
  onRequestSelfLocation?: () => void;
  onSelect?: (checkpointId: string) => void;
  onSelectStart?: () => void;
  onError?: (reason: string) => void;
};

export type BoardMapUpdateOptions = Omit<BoardMapOptions, "container" | "config" | "theme" | "localBasemap" | "explorationControls">;

export type BoardMapHandle = {
  getCamera: () => BoardCamera | undefined;
  setQuestionPreview: (preview?: SeekMapPreview, padding?: Required<maplibregl.PaddingOptions>) => void;
  focusQuestionPreview: (padding: maplibregl.PaddingOptions) => void;
  recenterToSelf: () => void;
  pulseDeduction: (geometry: SeekDeductionOverlay["type"]) => void;
  pulseTerritories: (ids: string[]) => void;
  update: (next: BoardMapUpdateOptions) => void;
  destroy: () => void;
};

type BoardMarkerEntry = {
  marker: maplibregl.Marker;
  el: HTMLElement;
  tag: "BUTTON" | "SPAN";
  customClassList: string[];
  label: Node;
  hitArea?: HTMLSpanElement;
  colors?: BoardMapPoint["colors"];
  lat: number;
  lng: number;
  onClick: () => void;
};

const TOKEN_HIT_RADIUS = 22;

/** Give taps in an overlapping hit area to the closest marker center. */
function clipTokenHitArea(polygon: [number, number][], dx: number, dy: number): [number, number][] {
  const bisector = (dx * dx + dy * dy) / 2;
  const clipped: [number, number][] = [];
  let before = polygon[polygon.length - 1];
  let distanceBefore = before[0] * dx + before[1] * dy - bisector;
  for (const point of polygon) {
    const distance = point[0] * dx + point[1] * dy - bisector;
    if ((distanceBefore > 0) !== (distance > 0)) {
      const fraction = distanceBefore / (distanceBefore - distance);
      clipped.push([
        before[0] + fraction * (point[0] - before[0]),
        before[1] + fraction * (point[1] - before[1]),
      ]);
    }
    if (distance <= 0) clipped.push(point);
    before = point;
    distanceBefore = distance;
  }
  return clipped;
}

function syncPinClasses(el: HTMLElement, prev: string[], next: string[]): string[] {
  if (prev.length === next.length && prev.every((c, i) => c === next[i])) return prev;
  for (const cls of prev) {
    if (cls) el.classList.remove(cls);
  }
  for (const cls of next) {
    if (cls) el.classList.add(cls);
  }
  return next;
}

export function circlePolygon(center: GeoCoordinate, radiusMeters: number, steps = 48): [number, number][] {
  const earthRadius = 6_371_000;
  const latRad = (center.latitude * Math.PI) / 180;
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    const dLat = (radiusMeters * Math.cos(angle)) / earthRadius;
    const dLng = (radiusMeters * Math.sin(angle)) / (earthRadius * Math.cos(latRad));
    ring.push([
      center.longitude + (dLng * 180) / Math.PI,
      center.latitude + (dLat * 180) / Math.PI,
    ]);
  }
  ring[ring.length - 1] = ring[0];
  return ring;
}

function bisectorLine(start: GeoCoordinate, end: GeoCoordinate): [number, number][] {
  const midLat = (start.latitude + end.latitude) / 2;
  const midLng = (start.longitude + end.longitude) / 2;
  const dLat = end.latitude - start.latitude;
  const dLng = end.longitude - start.longitude;
  const scale = 2.5;
  return [
    [midLng - dLat * scale, midLat + dLng * scale],
    [midLng + dLat * scale, midLat - dLng * scale],
  ];
}

export function absolutizeMapUrl(value: string): string {
  if (!value.startsWith("/")) return value;
  return `${window.location.origin}${value}`;
}

export function sameOriginMapRequest(value: string): { url: string } {
  const url = new URL(value, window.location.origin);
  if (url.origin !== window.location.origin) throw new Error("invalid-map-asset-origin");
  return { url: url.href };
}

export function mapProviderUnavailable(error: object): boolean {
  const status = "status" in error ? error.status : undefined;
  return typeof status === "number" && (status === 0 || status === 429 || status >= 500);
}

export function mapAttributionMarkup(config: MapConfig, offlineLabel = "Peta vektor luring"): string {
  const live = config.mode === "geoapify-vector";
  return `<p class="board-map-attribution">
      ${live ? "Peta vektor langsung" : offlineLabel} ·
      <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">© Geoapify</a> ·
      ${live ? `<a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a> ·` : ""}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a> ·
      <a href="https://ppid.transjakarta.co.id/informasi/berkala" target="_blank" rel="noopener noreferrer">Transjakarta GTFS (CC BY 4.0)</a> ·
      <a href="${config.mapLibreLicenseUrl}" target="_blank" rel="noopener noreferrer">MapLibre GL JS</a>
    </p>`;
}

export function absolutizeStyleSpec(raw: Record<string, unknown>): maplibregl.StyleSpecification {
  const cloned = structuredClone(raw);
  if (typeof cloned.sprite === "string") cloned.sprite = absolutizeMapUrl(cloned.sprite);
  if (Array.isArray(cloned.sprite)) {
    cloned.sprite = cloned.sprite.map(sprite => ({ ...sprite, url: absolutizeMapUrl(sprite.url) }));
  }
  if (typeof cloned.glyphs === "string") cloned.glyphs = absolutizeMapUrl(cloned.glyphs);
  if (cloned.sources && typeof cloned.sources === "object") {
    for (const source of Object.values(cloned.sources as Record<string, unknown>)) {
      if (!source || typeof source !== "object") continue;
      const src = source as Record<string, unknown>;
      if (typeof src.url === "string") src.url = absolutizeMapUrl(src.url);
      if (typeof src.data === "string") src.data = absolutizeMapUrl(src.data);
      if (Array.isArray(src.tiles)) {
        src.tiles = src.tiles.map((t) => (typeof t === "string" ? absolutizeMapUrl(t) : t));
      }
    }
  }
  return cloned as unknown as maplibregl.StyleSpecification;
}

function buildOverlayFeatures(
  radarCircles: BoardMapRadarCircle[],
  deductionOverlays: SeekDeductionOverlay[],
  hidingZone?: { center: GeoCoordinate; radiusMeters: number },
) {
  const circleFeatures = [
    ...radarCircles.filter(circle => !circle.preview).map((circle) => ({
      type: "Feature" as const,
      properties: { id: circle.id, inside: circle.inside, preview: circle.preview ?? "" },
      geometry: {
        type: "Polygon" as const,
        coordinates: [circlePolygon(circle.center, circle.radiusMeters)],
      },
    })),
    ...deductionOverlays
      .filter((o): o is Extract<SeekDeductionOverlay, { type: "circle" | "voronoi" }> => o.type === "circle" || o.type === "voronoi")
      .map((overlay, idx) => ({
        type: "Feature" as const,
        properties: { id: `ded-${idx}`, inside: overlay.type === "circle" ? overlay.inside : !overlay.outside },
        geometry: {
          type: "Polygon" as const,
          coordinates: [circlePolygon(overlay.center, overlay.radiusMeters)],
        },
      })),
    ...(hidingZone
      ? [
          {
            type: "Feature" as const,
            properties: { id: "hiding-zone", inside: true },
            geometry: {
              type: "Polygon" as const,
              coordinates: [circlePolygon(hidingZone.center, hidingZone.radiusMeters)],
            },
          },
        ]
      : []),
  ];

  const bisectorFeatures = deductionOverlays
    .filter((o): o is Extract<SeekDeductionOverlay, { type: "bisector" }> => o.type === "bisector")
    .map((overlay, idx) => ({
      type: "Feature" as const,
      properties: { id: `bis-${idx}`, result: overlay.result },
      geometry: {
        type: "LineString" as const,
        coordinates: bisectorLine(overlay.start, overlay.end),
      },
    }));

  return { circleFeatures, bisectorFeatures };
}

function offlineVectorStyle(
  start: SoloPoint,
  checkpoints: BoardMapPoint[],
  radarCircles: BoardMapRadarCircle[],
  deductionOverlays: SeekDeductionOverlay[],
  hidingZone?: { center: GeoCoordinate; radiusMeters: number },
  showRadarFills = true,
  player = false,
): maplibregl.StyleSpecification {
  const corridorFeatures = checkpoints.map((point) => ({
    type: "Feature" as const,
    properties: { id: point.id },
    geometry: {
      type: "LineString" as const,
      coordinates: [
        [start.longitude, start.latitude],
        [point.longitude, point.latitude],
      ],
    },
  }));

  const { circleFeatures, bisectorFeatures } = buildOverlayFeatures(radarCircles, deductionOverlays, hidingZone);

  return {
    version: 8,
    sources: {
      corridors: {
        type: "geojson",
        data: { type: "FeatureCollection", features: corridorFeatures },
      },
      radars: {
        type: "geojson",
        data: { type: "FeatureCollection", features: circleFeatures },
      },
      bisectors: {
        type: "geojson",
        data: { type: "FeatureCollection", features: bisectorFeatures },
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: { "background-color": player ? playerMapPalette.land : "#f3f4eb" },
      },
      {
        id: "corridor-lines",
        type: "line",
        source: "corridors",
        paint: {
          "line-color": player ? playerMapPalette.schematic : "#94a399",
          "line-width": 2,
          "line-dasharray": [3, 2],
        },
      },
      {
        id: "radar-fill",
        type: "fill",
        source: "radars",
        paint: {
          "fill-color": ["case", ["get", "inside"], "#0f766e", "#b45309"],
          "fill-opacity": showRadarFills ? 0.14 : 0,
        },
      },
      {
        id: "radar-outline",
        type: "line",
        source: "radars",
        paint: {
          "line-color": ["case", ["get", "inside"], "#0f766e", "#b45309"],
          "line-width": 2,
        },
      },
      {
        id: "bisector-lines",
        type: "line",
        source: "bisectors",
        paint: {
          "line-color": "#7c3aed",
          "line-width": 2.5,
        },
      },
    ],
  };
}

function searchArea(boundary: GeoCoordinate[], circles: BoardMapRadarCircle[]): GeoJSON.FeatureCollection {
  if (boundary.length < 3 || circles.length === 0) return { type: "FeatureCollection", features: [] };
  const ring: Polygon[0] = boundary.map(point => [point.longitude, point.latitude]);
  ring.push(ring[0]);
  const board: Polygon = [ring];
  let possible: MultiPolygon = [board];
  for (const circle of circles) {
    if (!possible.length) break;
    const radar: Polygon = [circlePolygon(circle.center, circle.radiusMeters, 96)];
    possible = circle.inside ? polygonClipping.intersection(possible, radar) : polygonClipping.difference(possible, radar);
  }
  const excluded = possible.length ? polygonClipping.difference(board, possible) : [board];
  return {
    type: "FeatureCollection",
    features: [
      { type: "Feature", properties: { possible: true }, geometry: { type: "MultiPolygon", coordinates: possible } },
      { type: "Feature", properties: { possible: false }, geometry: { type: "MultiPolygon", coordinates: excluded } },
    ].filter(feature => feature.geometry.coordinates.length > 0) as GeoJSON.Feature[],
  };
}

function questionPreviewFeatures(preview?: SeekMapPreview): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  if (!preview) return { type: "FeatureCollection", features };
  const coordinates = (point: GeoCoordinate) => [point.longitude, point.latitude];
  const origin = coordinates(preview.reference);
  if (preview.radiusMeters !== undefined) {
    features.push({
      type: "Feature", properties: { kind: "radius" },
      geometry: { type: "Polygon", coordinates: [circlePolygon(preview.reference, preview.radiusMeters, 96)] },
    });
  }
  for (const target of preview.station ? [preview.station] : preview.targets ?? []) {
    const targetPoint = coordinates(target);
    if (preview.radiusMeters === undefined) {
      features.push({
        type: "Feature", properties: { kind: "connection" }, geometry: { type: "LineString", coordinates: [origin, targetPoint] },
      });
    }
    features.push({ type: "Feature", properties: { kind: "target" }, geometry: { type: "Point", coordinates: targetPoint } });
  }
  features.push({ type: "Feature", properties: { kind: "reference" }, geometry: { type: "Point", coordinates: origin } });
  return { type: "FeatureCollection", features };
}

export function mountBoardMap(options: BoardMapOptions): BoardMapHandle {
  const { container, config } = options;
  const player = options.theme === "player";
  let current: BoardMapUpdateOptions = options;

  delete container.dataset.mapReady;
  container.innerHTML = `<div class="board-map-shell">
    <div class="board-map-canvas${player ? " board-map-canvas--player" : ""}" role="region" aria-label="Peta interaktif papan permainan"></div>
    ${mapAttributionMarkup(config, player ? "Peta skematis luring" : undefined)}
  </div>`;

  const shell = container.querySelector<HTMLElement>(".board-map-shell")!;
  const attribution = shell.querySelector<HTMLElement>(".board-map-attribution")!;
  if (options.localBasemap) {
    const { credit, creditUrl } = options.localBasemap;
    attribution.textContent = credit;
    if (creditUrl) {
      const link = document.createElement("a");
      link.href = creditUrl;
      link.textContent = credit;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      attribution.replaceChildren(link);
    }
  }
  const canvasHost = container.querySelector<HTMLElement>(".board-map-canvas")!;

  let map: maplibregl.Map | undefined;
  let destroyed = false;
  let styleLoaded = false;
  let questionPreview: SeekMapPreview | undefined;
  let previewPadding: Required<maplibregl.PaddingOptions> | undefined;
  let deductionPulse: number | undefined;
  let resetDeductionPulse: (() => void) | undefined;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let territoryPulse: number | undefined;
  let pulsingTerritories: string[] = [];
  let lastSearchKey = "";
  const geoSignatures = new Map<string, string>();
  const markerMap = new Map<string, BoardMarkerEntry>();
  let selfMarker: maplibregl.Marker | undefined;
  let selfMarkerEl: HTMLSpanElement | undefined;
  let recenterBtn: HTMLButtonElement | undefined;

  function recenterToSelf() {
    if (!map || destroyed) return;
    const fix = current.selfLocation;
    if (!fix) {
      current.onRequestSelfLocation?.();
      return;
    }
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    map.easeTo({
      center: [fix.longitude, fix.latitude],
      zoom: Math.max(map.getZoom(), 15.5),
      duration: reduced ? 0 : 350,
    });
  }

  function syncRecenterButton() {
    if (!recenterBtn) return;
    const hasFix = Boolean(current.selfLocation);
    const visible = hasFix || Boolean(current.onRequestSelfLocation);
    recenterBtn.hidden = !visible;
    recenterBtn.dataset.hasFix = hasFix ? "true" : "false";
    recenterBtn.setAttribute("aria-label", hasFix ? "Pusatkan ke posisiku" : "Aktifkan & pusatkan ke posisiku");
    recenterBtn.title = hasFix ? "Pusatkan ke posisiku" : "Aktifkan lokasi";
  }

  function syncRadarList() {
    const radars = current.radarCircles ?? [];
    const existing = shell.querySelector<HTMLUListElement>(".board-map-radars");
    if (current.deductionBoundary || radars.length === 0) {
      existing?.remove();
      return;
    }
    const radarList = existing ?? document.createElement("ul");
    if (!existing) {
      radarList.className = "board-map-radars";
      radarList.setAttribute("aria-label", "Lingkaran radar terkirim");
      shell.insertBefore(radarList, attribution);
    }
    const items: HTMLLIElement[] = [];
    for (const circle of radars) {
      const item = document.createElement("li");
      item.dataset.radarInside = String(circle.inside);
      const badge = document.createElement("span");
      badge.className = `board-map-radar-badge ${circle.inside ? "board-map-radar-in" : "board-map-radar-out"}`;
      badge.textContent = circle.inside ? "Di dalam (Ya)" : "Di luar (Tidak)";
      const desc = document.createElement("span");
      desc.textContent = `Radar ${circle.radiusMeters} m · acuan ${circle.center.name}`;
      item.append(badge, desc);
      items.push(item);
    }
    radarList.replaceChildren(...items);
  }

  function computeFitBounds(points: GeoCoordinate[]): maplibregl.LngLatBounds {
    const b = new maplibregl.LngLatBounds();
    for (const p of points) b.extend([p.longitude, p.latitude]);
    return b;
  }

  function updateGeoSource(id: string, data: GeoJSON.FeatureCollection) {
    const source = map?.getSource<maplibregl.GeoJSONSource>(id);
    if (!source) return;
    const key = JSON.stringify(data);
    if (geoSignatures.get(id) === key) return;
    geoSignatures.set(id, key);
    source.setData(data);
  }

  function resetTerritoryPulse() {
    window.clearTimeout(territoryPulse);
    for (const id of pulsingTerritories) map?.removeFeatureState({ source: "claim-territories", id }, "pulse");
    pulsingTerritories = [];
  }

  function stopTacticalMotion() {
    if (!reducedMotion.matches) return;
    window.clearTimeout(deductionPulse);
    resetDeductionPulse?.();
    resetDeductionPulse = undefined;
    resetTerritoryPulse();
  }
  reducedMotion.addEventListener("change", stopTacticalMotion);

  function syncTacticalSources() {
    if (!map || !player) return;
    const boundary = current.gameBoundary ?? current.deductionBoundary;
    const territory = current.territories;
    if (!boundary && !territory && !map.getSource("tactical-boundary")) return;
    if (!map.getSource("tactical-boundary")) {
      const empty = { type: "FeatureCollection" as const, features: [] };
      const before = map.getLayer("radar-outline") ? "radar-outline" : undefined;
      map.addSource("tactical-boundary", { type: "geojson", data: empty });
      map.addSource("claim-territories", { type: "geojson", data: empty });
      map.addLayer({
        id: "claim-territory-fill", type: "fill", source: "claim-territories",
        paint: {
          "fill-color": ["match", ["get", "state"], "tied", "#b4864b", "controlled", ["get", "color"], "#719e90"],
          "fill-opacity": ["case", ["boolean", ["feature-state", "pulse"], false], 0.42,
            ["match", ["get", "state"], "controlled", 0.19, "tied", 0.16, 0.10]],
          "fill-opacity-transition": { duration: 250 },
        },
      }, before);
      map.addLayer({
        id: "claim-territory-outline", type: "line", source: "claim-territories",
        filter: ["!=", ["get", "state"], "tied"],
        paint: { "line-color": ["get", "color"], "line-width": ["match", ["get", "state"], "controlled", 2, 1.25] },
      }, before);
      map.addLayer({
        id: "claim-territory-contested-outline", type: "line", source: "claim-territories",
        filter: ["==", ["get", "state"], "tied"],
        paint: { "line-color": "#855c35", "line-width": 2.25, "line-dasharray": [2, 1.4] },
      }, before);
      map.addLayer({
        id: "tactical-boundary-outline", type: "line", source: "tactical-boundary",
        paint: { "line-color": "#365e53", "line-width": 1.75, "line-opacity": 0.8, "line-dasharray": [4, 2.5] },
      }, before);
    }
    updateGeoSource("tactical-boundary", { type: "FeatureCollection", features: boundary && boundary.length >= 3
      ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [closedMapRing(boundary)] } }] : [] });
    updateGeoSource("claim-territories", { type: "FeatureCollection", features: (territory ?? []).map(territoryFeature) });
    if (territory?.length) container.dataset.territoryCount = String(territory.length);
    else delete container.dataset.territoryCount;
  }

  function syncSources() {
    if (!map || !styleLoaded || destroyed) return;
    syncTacticalSources();
    const radars = current.radarCircles ?? [];
    const overlays = current.deductionOverlays ?? [];
    const { circleFeatures, bisectorFeatures } = buildOverlayFeatures(radars, overlays, current.hidingZone);

    const corridorSrc = map.getSource<maplibregl.GeoJSONSource>("corridors");
    if (corridorSrc) {
      updateGeoSource("corridors", {
        type: "FeatureCollection",
        features: current.checkpoints.map((point) => ({
          type: "Feature" as const,
          properties: { id: point.id },
          geometry: {
            type: "LineString" as const,
            coordinates: [
              [current.start.longitude, current.start.latitude],
              [point.longitude, point.latitude],
            ],
          },
        })),
      });
    }

    const radarsSrc = map.getSource<maplibregl.GeoJSONSource>("radars");
    if (radarsSrc) {
      updateGeoSource("radars", { type: "FeatureCollection", features: circleFeatures });
    } else if (config.mode === "geoapify-vector" && circleFeatures.length > 0) {
      map.addSource("radars", {
        type: "geojson",
        data: { type: "FeatureCollection", features: circleFeatures },
      });
      map.addLayer({
        id: "radar-fill",
        type: "fill",
        source: "radars",
        paint: {
          "fill-color": ["case", ["get", "inside"], "#0f766e", "#b45309"],
          "fill-opacity": current.deductionBoundary ? 0 : 0.16,
        },
      });
      map.addLayer({
        id: "radar-outline",
        type: "line",
        source: "radars",
        paint: {
          "line-color": ["case", ["get", "inside"], "#0f766e", "#b45309"],
          "line-width": 2,
        },
      });
    }

    if (map.getLayer("radar-fill")) {
      if (current.hidingZone && current.deductionBoundary) {
        map.setPaintProperty("radar-fill", "fill-opacity", ["case", ["==", ["get", "id"], "hiding-zone"], 0.16, 0]);
      } else {
        map.setPaintProperty("radar-fill", "fill-opacity", current.deductionBoundary ? 0 : 0.16);
      }
    }

    const confirmedCircles = radars.filter(circle => !circle.preview);
    const searchKey = JSON.stringify([current.deductionBoundary, confirmedCircles.map(({ center, radiusMeters, inside }) =>
      [center.latitude, center.longitude, radiusMeters, inside])]);
    if (searchKey !== lastSearchKey) {
      lastSearchKey = searchKey;
      const areaData: GeoJSON.FeatureCollection = current.deductionBoundary
        ? searchArea(current.deductionBoundary, confirmedCircles)
        : { type: "FeatureCollection", features: [] };
      if (map.getSource("radar-search-area")) {
        updateGeoSource("radar-search-area", areaData);
      } else if (areaData.features.length > 0) {
        map.addSource("radar-search-area", { type: "geojson", data: areaData });
        map.addLayer({
          id: "radar-search-shading", type: "fill", source: "radar-search-area",
          paint: {
            "fill-color": ["case", ["get", "possible"], "#71d1aa", "#283e51"],
            "fill-opacity": ["case", ["get", "possible"], 0.20, 0.24],
          },
        }, map.getLayer("radar-outline") ? "radar-outline" : undefined);
      }
      container.dataset.confirmedRadarCount = String(confirmedCircles.length);
    }

    const preview = radars.find((c) => c.preview);
    const previewData: GeoJSON.FeatureCollection = preview
      ? {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: { type: "Polygon", coordinates: [circlePolygon(preview.center, preview.radiusMeters)] },
            },
          ],
        }
      : { type: "FeatureCollection", features: [] };
    const previewColor = preview
      ? preview.preview === "correct"
        ? "#087b61"
        : preview.preview === "incorrect"
          ? "#bc2e29"
          : "#295c8d"
      : "#295c8d";
    const previewSrc = map.getSource<maplibregl.GeoJSONSource>("radar-preview");
    if (previewSrc) {
      updateGeoSource("radar-preview", previewData);
      if (map.getLayer("radar-preview-fill")) map.setPaintProperty("radar-preview-fill", "fill-color", previewColor);
      if (map.getLayer("radar-preview-outline")) map.setPaintProperty("radar-preview-outline", "line-color", previewColor);
    } else if (preview) {
      map.addSource("radar-preview", { type: "geojson", data: previewData });
      map.addLayer({
        id: "radar-preview-fill",
        type: "fill",
        source: "radar-preview",
        paint: { "fill-color": previewColor, "fill-opacity": 0.12 },
      });
      map.addLayer({
        id: "radar-preview-outline",
        type: "line",
        source: "radar-preview",
        paint: { "line-color": previewColor, "line-width": 3, "line-dasharray": [2, 2] },
      });
    }

    const bisectorsSrc = map.getSource<maplibregl.GeoJSONSource>("bisectors");
    if (bisectorsSrc) {
      updateGeoSource("bisectors", { type: "FeatureCollection", features: bisectorFeatures });
    } else if (config.mode === "geoapify-vector" && bisectorFeatures.length > 0) {
      map.addSource("bisectors", {
        type: "geojson",
        data: { type: "FeatureCollection", features: bisectorFeatures },
      });
      map.addLayer({
        id: "bisector-lines",
        type: "line",
        source: "bisectors",
        paint: {
          "line-color": "#7c3aed",
          "line-width": 2.5,
        },
      });
    }

    const thermData: GeoJSON.FeatureCollection = current.thermometer?.end
      ? {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { confirmed: Boolean(current.thermometer.confirmed) },
              geometry: {
                type: "LineString",
                coordinates: [
                  [current.thermometer.start.longitude, current.thermometer.start.latitude],
                  [current.thermometer.end.longitude, current.thermometer.end.latitude],
                ],
              },
            },
          ],
        }
      : { type: "FeatureCollection", features: [] };
    if (current.thermometer?.end) {
      container.dataset.thermometerTrack = current.thermometer.confirmed ? "confirmed" : "preview";
    } else {
      delete container.dataset.thermometerTrack;
    }
    const thermSrc = map.getSource<maplibregl.GeoJSONSource>("thermometer-track");
    if (thermSrc) {
      updateGeoSource("thermometer-track", thermData);
    } else if (current.thermometer?.end) {
      map.addSource("thermometer-track", { type: "geojson", data: thermData });
      map.addLayer({
        id: "thermometer-track-line",
        type: "line",
        source: "thermometer-track",
        filter: ["==", ["get", "confirmed"], false],
        paint: { "line-color": "#255d9f", "line-width": 3.5, "line-dasharray": [2, 2] },
      });
      map.addLayer({
        id: "thermometer-track-confirmed", type: "line", source: "thermometer-track",
        filter: ["==", ["get", "confirmed"], true],
        paint: { "line-color": "#9f214b", "line-width": 3.5 },
      });
    }

    const selfLoc = current.selfLocation;
    const selfAccuracyData: GeoJSON.FeatureCollection = selfLoc
      ? {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { accuracy: Math.round(selfLoc.accuracy) },
              geometry: {
                type: "Polygon",
                coordinates: [circlePolygon(selfLoc, Math.max(8, selfLoc.accuracy), 48)],
              },
            },
          ],
        }
      : { type: "FeatureCollection", features: [] };
    const selfAccSrc = map.getSource<maplibregl.GeoJSONSource>("self-accuracy");
    if (selfAccSrc) {
      selfAccSrc.setData(selfAccuracyData);
    } else if (selfLoc) {
      map.addSource("self-accuracy", { type: "geojson", data: selfAccuracyData });
      map.addLayer({
        id: "self-accuracy-fill",
        type: "fill",
        source: "self-accuracy",
        paint: { "fill-color": "#2563eb", "fill-opacity": 0.14 },
      });
      map.addLayer({
        id: "self-accuracy-outline",
        type: "line",
        source: "self-accuracy",
        paint: { "line-color": "#3b82f6", "line-width": 1.5, "line-opacity": 0.55 },
      });
    }
    if (selfLoc) {
      container.dataset.selfLocation = `${selfLoc.latitude.toFixed(6)},${selfLoc.longitude.toFixed(6)},${Math.round(selfLoc.accuracy)}`;
    } else {
      delete container.dataset.selfLocation;
    }

    const checkInTarget = current.checkInTarget;
    const checkInRingData: GeoJSON.FeatureCollection =
      checkInTarget && checkInTarget.radiusMeters > 0
        ? {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: { radiusMeters: Math.round(checkInTarget.radiusMeters) },
                geometry: {
                  type: "Polygon",
                  coordinates: [circlePolygon(checkInTarget.center, checkInTarget.radiusMeters, 48)],
                },
              },
            ],
          }
        : { type: "FeatureCollection", features: [] };
    const ringSrc = map.getSource<maplibregl.GeoJSONSource>("checkin-target-ring");
    if (ringSrc) {
      ringSrc.setData(checkInRingData);
    } else if (checkInTarget && checkInTarget.radiusMeters > 0) {
      map.addSource("checkin-target-ring", { type: "geojson", data: checkInRingData });
      map.addLayer({
        id: "checkin-target-fill",
        type: "fill",
        source: "checkin-target-ring",
        paint: { "fill-color": "#0f766e", "fill-opacity": 0.08 },
      });
      map.addLayer({
        id: "checkin-target-outline",
        type: "line",
        source: "checkin-target-ring",
        paint: { "line-color": "#0f766e", "line-width": 2.5, "line-dasharray": [3, 2] },
      });
    }
    if (checkInTarget && checkInTarget.radiusMeters > 0) {
      container.dataset.checkInTarget = String(Math.round(checkInTarget.radiusMeters));
    } else {
      delete container.dataset.checkInTarget;
    }
  }

  function syncMarkers() {
    if (!map || destroyed) return;
    const start = current.start;
    const startSelectable = current.startSelectable ?? false;
    const selectedId = current.selectedId;
    const startLabel = current.startLabel;

    type DesiredMarker = {
      key: string;
      id: string;
      tag: "BUTTON" | "SPAN";
      classes: string[];
      dataAttrs?: Record<string, string>;
      colors?: BoardMapPoint["colors"];
      role?: "img";
      token?: string;
      text: string;
      title?: string;
      ariaLabel: string;
      lat: number;
      lng: number;
      onClick: () => void;
    };

    const desired: DesiredMarker[] = [];
    if (!current.hideStart) desired.push({
      key: "__start__",
      id: start.id,
      tag: startSelectable ? "BUTTON" : "SPAN",
      classes: [
        "board-map-pin",
        "board-map-pin-start",
        player ? "board-map-token" : "",
        start.id === selectedId ? "board-map-pin-selected" : "",
      ].filter(Boolean),
      token: player ? "start" : undefined,
      role: player && !startSelectable ? "img" : undefined,
      text: startLabel ? `${startLabel} · ${start.name}` : `A · ${start.name}`,
      ariaLabel: `${start.name} (Titik awal)`,
      lat: start.latitude,
      lng: start.longitude,
      onClick: () => {
        if (current.onSelectStart) current.onSelectStart();
        else current.onSelect?.(current.start.id);
      },
    });

    [...current.checkpoints, ...(current.labels ?? [])].forEach((point, index) => {
      const pointId = point.id;
      const token = !player ? undefined : point.markerKind === "landmark" ? point.landmarkArt ?? "landmark"
        : point.markerKind === "seeker" ? "player"
        : point.markerKind === "station" || point.markerKind === "rival" ? point.markerKind : undefined;
      desired.push({
        key: `${index < current.checkpoints.length ? "ck" : "label"}:${pointId}`,
        id: pointId,
        tag: point.selectable ? "BUTTON" : "SPAN",
        classes: [
          "board-map-pin",
          token ? "board-map-token" : "",
          token ? `board-map-token-${token}` : "",
          point.claimed ? "board-map-pin-claimed" : "",
          point.dimmed ? "board-map-pin-dimmed" : "",
          point.markerKind ? `board-map-pin-${point.markerKind}` : "",
          point.statusTag ? `board-map-pin-${point.statusTag}` : "",
          point.ownerStyle ? `board-map-pin-${point.ownerStyle}` : "",
          point.freshness ? `board-map-pin-${point.freshness}` : "",
          point.eligible ? "board-map-pin-eligible" : "",
          index < current.checkpoints.length && point.id === selectedId ? "board-map-pin-selected" : "",
        ].filter(Boolean),
        dataAttrs: point.dataAttrs,
        colors: point.colors,
        role: point.markerKind === "zone" || (token && !point.selectable) ? "img" : undefined,
        token,
        text: point.markerText ?? (point.label ? `${index + 1} · ${point.name} · ${point.label}` : `${index + 1} · ${point.name}`),
        title: point.markerKind === "station" || point.markerKind === "landmark" || point.markerKind === "rival" ? point.name : undefined,
        ariaLabel: point.label ? `${point.name} (${point.label})` : point.name,
        lat: point.latitude,
        lng: point.longitude,
        onClick: () => current.onSelect?.(pointId),
      });
    });

    const syncDataAttrs = (el: HTMLElement, next?: Record<string, string>) => {
      for (const attr of Array.from(el.attributes)) {
        if (attr.name.startsWith("data-") && attr.name !== "data-map-point" && attr.name !== "data-game-motion" && attr.name !== "data-zone-obscured" && (!next || !(attr.name in next))) {
          el.removeAttribute(attr.name);
        }
      }
      if (next) {
        for (const [k, v] of Object.entries(next)) {
          if (el.getAttribute(k) !== v) el.setAttribute(k, v);
        }
      }
    };

    const seenKeys = new Set<string>();
    let tokenGeometryChanged = false;
    function applyMarkerColors(el: HTMLElement, item: DesiredMarker) {
      if (item.token) {
        el.style.setProperty("--map-token-team", item.colors?.foreground ?? "");
        el.style.setProperty("--map-token-tint", item.colors?.background ?? "");
      } else {
        el.style.color = item.colors?.foreground ?? "";
        el.style.backgroundColor = item.colors?.background ?? "";
      }
    }
    for (const item of desired) {
      seenKeys.add(item.key);
      const existing = markerMap.get(item.key);
      if (existing && existing.tag === item.tag) {
        existing.onClick = item.onClick;
        existing.customClassList = syncPinClasses(existing.el, existing.customClassList, item.classes);
        syncDataAttrs(existing.el, item.dataAttrs);
        if (existing.colors?.foreground !== item.colors?.foreground || existing.colors?.background !== item.colors?.background) {
          applyMarkerColors(existing.el, item);
        }
        existing.colors = item.colors;
        if (existing.label.textContent !== item.text) existing.label.textContent = item.text;
        existing.el.dataset.mapPoint = item.id;
        existing.el.setAttribute("aria-label", item.ariaLabel);
        if (item.title !== undefined) existing.el.title = item.title;
        else if (existing.el.hasAttribute("title")) existing.el.removeAttribute("title");
        if (existing.lat !== item.lat || existing.lng !== item.lng) {
          existing.lat = item.lat;
          existing.lng = item.lng;
          existing.marker.setLngLat([item.lng, item.lat]);
          tokenGeometryChanged ||= Boolean(existing.hitArea) || item.dataAttrs?.["data-zone-geometry"] === "true";
        }
      } else {
        if (existing) {
          tokenGeometryChanged ||= Boolean(existing.hitArea);
          existing.marker.remove();
          markerMap.delete(item.key);
        }
        const el = document.createElement(item.tag === "BUTTON" ? "button" : "span");
        const hitArea = item.token && item.tag === "BUTTON" ? document.createElement("span") : undefined;
        if (item.dataAttrs?.["data-zone-geometry"] === "true") tokenGeometryChanged = true;
        if (hitArea) {
          tokenGeometryChanged = true;
          hitArea.className = "board-map-token-hit";
          hitArea.setAttribute("aria-hidden", "true");
          el.append(hitArea);
        }
        const label = item.token ? document.createElement("span") : document.createTextNode("");
        if (label instanceof HTMLElement) {
          label.className = "board-map-token-label";
          label.setAttribute("aria-hidden", "true");
        }
        label.textContent = item.text;
        el.append(label);
        const entry: BoardMarkerEntry = {
          marker: undefined as unknown as maplibregl.Marker,
          el,
          tag: item.tag,
          customClassList: item.classes,
          label,
          hitArea,
          colors: item.colors,
          lat: item.lat,
          lng: item.lng,
          onClick: item.onClick,
        };
        if (el instanceof HTMLButtonElement) {
          el.type = "button";
          el.addEventListener("click", () => entry.onClick());
        }
        el.classList.add(...item.classes);
        syncDataAttrs(el, item.dataAttrs);
        if (item.colors) applyMarkerColors(el, item);
        if (item.role) el.setAttribute("role", item.role);
        if (item.title !== undefined) el.title = item.title;
        el.dataset.mapPoint = item.id;
        el.setAttribute("aria-label", item.ariaLabel);
        entry.marker = new maplibregl.Marker({ element: el, ...(item.token && { subpixelPositioning: true }) })
          .setLngLat([item.lng, item.lat]).addTo(map);
        markerMap.set(item.key, entry);
      }
    }

    for (const [key, entry] of markerMap.entries()) {
      if (!seenKeys.has(key)) {
        entry.marker.remove();
        markerMap.delete(key);
        tokenGeometryChanged ||= Boolean(entry.hitArea);
      }
    }

    const selfLoc = current.selfLocation;
    if (selfLoc) {
      if (!selfMarker) {
        selfMarkerEl = document.createElement("span");
        selfMarkerEl.className = `board-map-self-dot${player ? " board-map-token board-map-token-player" : ""}`;
        selfMarkerEl.dataset.testid = "map-self-dot";
        selfMarkerEl.dataset.selfLocation = "true";
        selfMarkerEl.setAttribute("role", "img");
        selfMarkerEl.setAttribute("aria-label", "Posisimu saat ini");
        selfMarker = new maplibregl.Marker({ element: selfMarkerEl })
          .setLngLat([selfLoc.longitude, selfLoc.latitude])
          .addTo(map);
      } else {
        selfMarker.setLngLat([selfLoc.longitude, selfLoc.latitude]);
      }
    } else if (selfMarker) {
      selfMarker.remove();
      selfMarker = undefined;
      selfMarkerEl = undefined;
    }
    syncRecenterButton();
    if (tokenGeometryChanged) syncTokenHits();
  }

  function syncTokenHits() {
    const activeMap = map;
    if (!player || !activeMap) return;
    const markers = [...markerMap.values()].flatMap(entry => entry.hitArea
      ? [{ area: entry.hitArea, center: activeMap.project([entry.lng, entry.lat]) }] : []);
    const shownZones: Array<{ x: number; y: number; width: number }> = [];
    const labelOffsets: maplibregl.PointLike[] = [
      [0, 0], [0, -28], [0, 28], [-28, -28], [28, -28], [0, -52], [0, 52],
    ];
    for (const entry of markerMap.values()) {
      if (entry.el.dataset.zoneGeometry !== "true") {
        if (entry.el.hasAttribute("data-zone-obscured")) {
          entry.el.removeAttribute("data-zone-obscured");
          entry.marker.setOffset([0, 0]);
        }
        continue;
      }
      const point = activeMap.project([entry.lng, entry.lat]);
      const width = entry.el.offsetWidth;
      const offset = labelOffsets.find(candidate => {
        const { x, y } = point.add(maplibregl.Point.convert(candidate));
        return x >= width / 2 && x <= canvasHost.clientWidth - width / 2 && y >= 12 && y <= canvasHost.clientHeight - 12 &&
          !markers.some(({ center }) => Math.abs(x - center.x) < width / 2 + 15 && Math.abs(y - center.y) < 23) &&
          !shownZones.some(label => Math.abs(x - label.x) < (width + label.width) / 2 + 4 && Math.abs(y - label.y) < 24);
      });
      entry.el.toggleAttribute("data-zone-obscured", !offset);
      if (offset) {
        const shift = maplibregl.Point.convert(offset);
        if (!entry.marker.getOffset().equals(shift)) entry.marker.setOffset(shift);
        shownZones.push({ x: point.x + shift.x, y: point.y + shift.y, width });
      }
    }
    const r = TOKEN_HIT_RADIUS;
    for (const marker of markers) {
      const square: [number, number][] = [[-r, -r], [r, -r], [r, r], [-r, r]];
      let hit = square;
      for (const near of markers) {
        const dx = near.center.x - marker.center.x;
        const dy = near.center.y - marker.center.y;
        if (Math.abs(dx) >= 2 * r || Math.abs(dy) >= 2 * r || Math.hypot(dx, dy) < 1) continue;
        if ((dx * dx + dy * dy) / 2 < r * (Math.abs(dx) + Math.abs(dy))) hit = clipTokenHitArea(hit, dx, dy);
      }
      const clip = hit === square ? "" : `polygon(${hit.map(([x, y]) => `${x + r}px ${y + r}px`).join(",")})`;
      if (marker.area.style.clipPath !== clip) marker.area.style.clipPath = clip;
      marker.area.toggleAttribute("data-overlap", hit !== square);
    }
  }

  function focusQuestionPreview(padding: maplibregl.PaddingOptions) {
    if (!map || !questionPreview || !styleLoaded) return;
    const { reference, station, targets, radiusMeters } = questionPreview;
    const b = new maplibregl.LngLatBounds();
    for (const point of [reference, ...(station ? [station] : targets ?? [])]) b.extend([point.longitude, point.latitude]);
    if (radiusMeters !== undefined) {
      for (const point of circlePolygon(reference, radiusMeters, 16)) b.extend(point);
    }
    map.fitBounds(b, { padding, maxZoom: 16, duration: 0 });
  }

  function drawQuestionPreview() {
    if (!map || !styleLoaded) return;
    const source = map.getSource<maplibregl.GeoJSONSource>("question-draft");
    if (source) {
      updateGeoSource("question-draft", questionPreviewFeatures(questionPreview));
    } else if (questionPreview) {
      map.addSource("question-draft", { type: "geojson", data: questionPreviewFeatures(questionPreview) });
      map.addLayer({
        id: "question-draft-fill", source: "question-draft", type: "fill",
        filter: ["==", ["get", "kind"], "radius"],
        paint: { "fill-color": "#2664aa", "fill-opacity": 0.12 },
      });
      map.addLayer({
        id: "question-draft-outline", source: "question-draft", type: "line",
        filter: ["match", ["get", "kind"], ["radius", "connection"], true, false],
        paint: { "line-color": "#255d9f", "line-width": 3, "line-dasharray": [2, 2] },
      });
      map.addLayer({
        id: "question-draft-points", source: "question-draft", type: "circle",
        filter: ["match", ["get", "kind"], ["reference", "target"], true, false],
        paint: {
          "circle-color": ["case", ["==", ["get", "kind"], "reference"], "#255d9f", "#6745a8"],
          "circle-radius": ["case", ["==", ["get", "kind"], "reference"], 7, 5],
          "circle-stroke-color": "#fff",
          "circle-stroke-width": 2,
        },
      });
    }
    if (!questionPreview) {
      delete container.dataset.questionPreview;
      return;
    }
    container.dataset.questionPreview = String(questionPreview.radiusMeters ?? "point");
    if (previewPadding) {
      const { reference } = questionPreview;
      const { x, y } = map.project([reference.longitude, reference.latitude]);
      if (x < previewPadding.left || x > canvasHost.clientWidth - previewPadding.right ||
          y < previewPadding.top || y > canvasHost.clientHeight - previewPadding.bottom) {
        focusQuestionPreview(previewPadding);
      }
    }
  }

  function addExplorationControls(board: maplibregl.Map) {
    const controls = document.createElement("div");
    controls.className = "maplibregl-ctrl board-map-explore";
    const tilt = document.createElement("button");
    const fit = document.createElement("button");
    for (const button of [tilt, fit]) {
      button.type = "button";
      controls.append(button);
    }
    const syncPitch = () => {
      const raised = board.getPitch() > 1;
      tilt.textContent = raised ? "2D" : "3D";
      tilt.setAttribute("aria-label", raised ? "Lihat peta 2D" : "Lihat peta 3D");
    };
    const duration = () => reducedMotion.matches ? 0 : 300;
    tilt.onclick = () => board.easeTo({ pitch: board.getPitch() > 1 ? 0 : 45, duration: duration() });
    fit.textContent = "⛶";
    fit.setAttribute("aria-label", "Tampilkan semua landmark");
    fit.onclick = () => {
      const points = [current.start, ...current.checkpoints];
      board.fitBounds(computeFitBounds(points), {
        bearing: 0, pitch: 0, padding: current.fitPadding ?? 40, maxZoom: 16, duration: duration(),
      });
    };
    board.addControl({
      onAdd() {
        syncPitch();
        board.on("pitchend", syncPitch);
        return controls;
      },
      onRemove() {
        board.off("pitchend", syncPitch);
        controls.remove();
      },
    }, "top-left");
    board.addControl(new maplibregl.ScaleControl({ maxWidth: 72, unit: "metric" }), "bottom-right");
  }

  function initMap(style: maplibregl.StyleSpecification) {
    if (destroyed) return;
    try {
      const initialPoints: SoloPoint[] = [
        current.start,
        ...current.checkpoints,
        ...(current.radarCircles ?? []).map((circle) => circle.center),
      ];
      const initialCamera = current.camera;
      const { padding, ...camera } = initialCamera ?? {};
      map = new maplibregl.Map({
        container: canvasHost,
        style,
        center: [current.start.longitude, current.start.latitude],
        zoom: 12.5,
        ...camera,
        attributionControl: false,
        transformRequest: player ? sameOriginMapRequest : url => ({ url: absolutizeMapUrl(url) }),
      });
      if (padding) map.setPadding(padding);
      if (player) {
        const syncDensity = () => canvasHost.classList.toggle("board-map-tokens-compact", (map?.getZoom() ?? 0) < 14);
        syncDensity();
        map.on("zoomend", syncDensity);
        map.on("moveend", syncTokenHits);
      }

      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      const recenterControl: maplibregl.IControl = {
        onAdd() {
          const wrap = document.createElement("div");
          wrap.className = "maplibregl-ctrl board-map-recenter-ctrl";
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "board-map-recenter-btn";
          btn.dataset.testid = "map-recenter-btn";
          btn.textContent = "◎";
          btn.addEventListener("click", () => recenterToSelf());
          recenterBtn = btn;
          syncRecenterButton();
          wrap.append(btn);
          return wrap;
        },
        onRemove() {
          recenterBtn?.parentElement?.remove();
          recenterBtn = undefined;
        },
      };
      map.addControl(recenterControl, "top-right");
      if (options.explorationControls) addExplorationControls(map);

      map.on("load", () => {
        styleLoaded = true;
        if (!map || destroyed) return;
        syncSources();
        syncMarkers();
        const fitTarget = current.focusPoints ?? initialPoints;
        if (!initialCamera && fitTarget.length > 1) {
          map.fitBounds(computeFitBounds(fitTarget), { padding: current.fitPadding ?? 36, maxZoom: 14.5, duration: 0 });
        }
        drawQuestionPreview();
        container.dataset.mapReady = "true";
      });

      map.on("error", ({ error }) => {
        // Readiness of the style does not guarantee that later tiles are available.
        if (!styleLoaded || mapProviderUnavailable(error)) current.onError?.("tile-load-failed");
      });

      syncMarkers();
    } catch {
      current.onError?.("webgl-unavailable");
    }
  }

  syncRadarList();

  if (options.localBasemap) {
    initMap(options.localBasemap.style);
  } else if (config.mode === "geoapify-vector" && config.styleUrl) {
    void fetch(absolutizeMapUrl(config.styleUrl))
      .then(async (res) => {
        if (!res.ok) throw new Error(`style-${res.status}`);
        const raw = (await res.json()) as Record<string, unknown>;
        const style = absolutizeStyleSpec(raw);
        initMap(player ? playerMapStyle(style) : style);
      })
      .catch(() => {
        if (!destroyed) current.onError?.("tile-load-failed");
      });
  } else {
    initMap(
      offlineVectorStyle(
        current.start,
        current.checkpoints,
        current.radarCircles ?? [],
        current.deductionOverlays ?? [],
        current.hidingZone,
        !current.deductionBoundary,
        player,
      ),
    );
  }

  return {
    getCamera: () =>
      map && styleLoaded
        ? { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), padding: map.getPadding() }
        : undefined,
    setQuestionPreview(preview?: SeekMapPreview, padding?: Required<maplibregl.PaddingOptions>) {
      if (preview === questionPreview) return;
      questionPreview = preview;
      previewPadding = padding;
      drawQuestionPreview();
    },
    focusQuestionPreview,
    recenterToSelf,
    pulseDeduction(geometry) {
      if (!map || !styleLoaded || destroyed || reducedMotion.matches) return;
      window.clearTimeout(deductionPulse);
      resetDeductionPulse?.();
      resetDeductionPulse = undefined;
      const currentMap = map;
      if (geometry === "circle" && map.getLayer("radar-search-shading")) {
        map.setPaintProperty("radar-search-shading", "fill-opacity-transition", { duration: 0 });
        map.setPaintProperty("radar-search-shading", "fill-opacity", ["case", ["get", "possible"], 0.5, 0.46]);
        resetDeductionPulse = () => {
          currentMap.setPaintProperty("radar-search-shading", "fill-opacity-transition", { duration: 440 });
          currentMap.setPaintProperty("radar-search-shading", "fill-opacity", ["case", ["get", "possible"], 0.20, 0.24]);
        };
      } else if (geometry === "bisector" || geometry === "voronoi") {
        const layer = geometry === "bisector" ? "bisector-lines" : "radar-outline";
        if (!map.getLayer(layer)) return;
        map.setPaintProperty(layer, "line-width-transition", { duration: 0 });
        map.setPaintProperty(layer, "line-width", 5);
        resetDeductionPulse = () => {
          currentMap.setPaintProperty(layer, "line-width-transition", { duration: 440 });
          currentMap.setPaintProperty(layer, "line-width", geometry === "bisector" ? 2.5 : 2);
        };
      } else {
        return;
      }
      deductionPulse = window.setTimeout(() => {
        resetDeductionPulse?.();
        resetDeductionPulse = undefined;
      }, 55);
    },
    pulseTerritories(ids) {
      if (!map || destroyed || !map.getSource("claim-territories") ||
          reducedMotion.matches) return;
      const visible = new Set(current.territories?.map(zone => zone.id) ?? []);
      resetTerritoryPulse();
      pulsingTerritories = [...new Set(ids)].filter(id => visible.has(id));
      for (const id of pulsingTerritories) map.setFeatureState({ source: "claim-territories", id }, { pulse: true });
      if (pulsingTerritories.length) territoryPulse = window.setTimeout(resetTerritoryPulse, 360);
    },
    update(next: BoardMapUpdateOptions) {
      if (destroyed) return;
      current = next;
      syncRadarList();
      syncSources();
      syncMarkers();
      if (map && styleLoaded && next.focusPoints && next.focusPoints.length > 0) {
        map.fitBounds(computeFitBounds(next.focusPoints), {
          padding: next.fitPadding ?? 36,
          maxZoom: 14.5,
          duration: 0,
        });
      }
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(deductionPulse);
      window.clearTimeout(territoryPulse);
      reducedMotion.removeEventListener("change", stopTacticalMotion);
      geoSignatures.clear();
      delete container.dataset.territoryCount;
      delete container.dataset.confirmedRadarCount;
      delete container.dataset.thermometerTrack;
      delete container.dataset.mapReady;
      delete container.dataset.questionPreview;
      delete container.dataset.selfLocation;
      delete container.dataset.checkInTarget;
      selfMarker?.remove();
      selfMarker = undefined;
      selfMarkerEl = undefined;
      recenterBtn = undefined;
      for (const entry of markerMap.values()) entry.marker.remove();
      markerMap.clear();
      map?.remove();
      map = undefined;
    },
  };
}
