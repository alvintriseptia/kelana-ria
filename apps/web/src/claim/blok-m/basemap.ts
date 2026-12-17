import type { StyleSpecification } from "maplibre-gl";
import streets from "./streets.json.gz?url";

const palette = {
  land: "#10253b", park: "#146054", water: "#1977a0", building: "#2a4765",
  streetEdge: "#0a1729", street: "#496785", primaryStreet: "#7288a4",
  path: "#a1bacc", rail: "#4fb5d8", ink: "#e8edfa",
};

// No tiles, location data or font requests leave the app. See README.md for ODbL.
export async function loadBlokMMap(signal: AbortSignal) {
  const response = await fetch(streets, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) });
  if (!response.ok || !response.body) throw new Error("Blok M street asset unavailable");
  const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
  const data: GeoJSON.FeatureCollection = await new Response(stream).json();
  const style: StyleSpecification = {
    version: 8,
    sources: { neighbourhood: { type: "geojson", data, maxzoom: 17 } },
    layers: [
      { id: "land", type: "background", paint: { "background-color": palette.land } },
      {
        id: "open-space", type: "fill", source: "neighbourhood",
        filter: ["in", "kind", "park", "water"],
        paint: { "fill-color": ["match", ["get", "kind"], "park", palette.park, palette.water] },
      },
      {
        id: "building", type: "fill-extrusion", source: "neighbourhood",
        filter: ["==", "kind", "building"],
        paint: {
          "fill-extrusion-color": palette.building,
          "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 13, 2, 17, 12],
        },
      },
      {
        id: "roads-outline", type: "line", source: "neighbourhood",
        filter: ["in", "kind", "main", "street"],
        paint: {
          "line-color": palette.streetEdge,
          "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1.7, 16, 6, 19, 26],
        },
      },
      {
        id: "roads", type: "line", source: "neighbourhood",
        filter: ["in", "kind", "main", "street", "river"],
        paint: {
          "line-color": ["match", ["get", "kind"], "main", palette.primaryStreet, "river", palette.water, palette.street],
          "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1, 16, 5, 19, 24],
        },
      },
      {
        id: "walking", type: "line", source: "neighbourhood", minzoom: 15,
        filter: ["==", "kind", "path"],
        paint: { "line-color": palette.path, "line-width": 1.4, "line-dasharray": [2, 2] },
      },
      {
        id: "mrt", type: "line", source: "neighbourhood",
        filter: ["==", "kind", "rail"],
        paint: { "line-color": palette.rail, "line-width": 3 },
      },
      {
        id: "street-names", type: "symbol", source: "neighbourhood",
        filter: ["!=", "name", ""],
        layout: {
          "symbol-placement": "line", "symbol-spacing": 350, "text-field": ["get", "name"],
          "text-font": ["sans-serif"], "text-size": 12,
        },
        paint: { "text-color": palette.ink, "text-halo-color": palette.streetEdge, "text-halo-width": 1.8 },
      },
    ],
  };
  return { style, credit: "Blok M · © OpenStreetMap contributors", creditUrl: "https://www.openstreetmap.org/copyright" };
}
