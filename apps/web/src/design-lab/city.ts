import type { Feature, Polygon } from "geojson";
import type { StyleSpecification } from "maplibre-gl";
import type { BoardMapOptions } from "../board-map";

// Original schematic blocks, parks and water. Coordinates describe a practice board only.
export function coordinate(east: number, north: number) {
  return {
    longitude: 106.798 + east * 0.00036 + north * 0.00008,
    latitude: -6.244 + north * 0.00036 - east * 0.00008,
  };
}

function ring(points: number[][]) {
  return points.map(([east, north]) => {
    const { longitude, latitude } = coordinate(east, north);
    return [longitude, latitude];
  });
}

const blocks: Feature<Polygon>[] = [];
function block(kind: string, points: number[][]) {
  blocks.push({
    type: "Feature",
    properties: { kind },
    geometry: { type: "Polygon", coordinates: [ring([...points, points[0]])] },
  });
}

for (let col = -16; col <= 16; col++) {
  for (let row = -18; row <= 18; row++) {
    const x = col * 1.8,
      y = row * 1.3;
    const w = col % 4 === 0 ? 1.55 : 1.68;
    const h = row % 4 === 0 ? 1.03 : 1.16;
    const park = (col + row * 2) % 7 === 0;
    block(park ? "park" : "block", [
      [x, y],
      [x + w, y],
      [x + w, y + h - 0.12],
      [x + w - 0.15, y + h],
      [x, y + h],
    ]);
    if (!park)
      block("building", [
        [x + 0.16, y + 0.14],
        [x + w - 0.17, y + 0.14],
        [x + w - 0.17, y + 0.47],
        [x + 0.58, y + 0.47],
        [x + 0.58, y + h - 0.14],
        [x + 0.16, y + h - 0.14],
      ]);
  }
}
block("water", [
  [-30, -5],
  [-7, 1],
  [1, 4],
  [6, 10],
  [30, 17],
  [30, 18],
  [5.5, 10.8],
  [0.6, 4.7],
  [-7, 1.6],
  [-30, -4.4],
]);
const style: StyleSpecification = {
  version: 8,
  sources: {
    city: {
      type: "geojson",
      data: { type: "FeatureCollection", features: blocks },
    },
  },
  layers: [
    {
      id: "street",
      type: "background",
      paint: { "background-color": "#fffaf0" },
    },
    {
      id: "city",
      type: "fill",
      source: "city",
      paint: {
        "fill-color": [
          "match",
          ["get", "kind"],
          "park",
          "#b4d6a9",
          "water",
          "#acd5d8",
          "building",
          "#d8d4be",
          "#ede7d4",
        ],
        "fill-outline-color": "#d9d8c4",
      },
    },
  ],
};
export const labMap: Pick<BoardMapOptions, "config" | "localBasemap"> = {
  config: {
    mode: "offline-vector",
    styleUrl: null,
    attribution: "",
    mapLibreLicenseUrl: "/licenses/maplibre-gl.txt",
    tileCreditCost: 0,
    routingCreditCost: 0,
    freeDailyCredits: 0,
  },
  localBasemap: { style, credit: "Peta simulasi · Kelana Ria / MapLibre" },
};
