import type { GeoCoordinate } from "@kelana-ria/contracts";

export type BoardTerritory = {
  id: string;
  ring: GeoCoordinate[];
  state: "unclaimed" | "tied" | "controlled";
  color?: string;
};

export function closedMapRing(points: GeoCoordinate[]) {
  const ring = points.map(({ longitude, latitude }) => [longitude, latitude]);
  const first = ring[0];
  const last = ring.at(-1);
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push(first);
  return ring;
}

export function territoryFeature({ id, ring, state, color }: BoardTerritory): GeoJSON.Feature<GeoJSON.Polygon> {
  return {
    type: "Feature", id, properties: { state, color: color ?? "#53796c" },
    geometry: { type: "Polygon", coordinates: [closedMapRing(ring)] },
  };
}

/** A horizontal interior segment provides an anchor even for a concave zone. */
export function territoryLabelAnchor(ring: GeoCoordinate[]): GeoCoordinate | undefined {
  const latitudes = [...new Set(ring.map(point => point.latitude))].sort((a, b) => a - b);
  if (latitudes.length < 2) return;
  let widest = 0;
  let anchor: GeoCoordinate | undefined;
  for (let i = 0; i + 1 < latitudes.length; i++) {
    const latitude = (latitudes[i] + latitudes[i + 1]) / 2;
    const crossings: number[] = [];
    for (let j = 0; j < ring.length; j++) {
      const a = ring[j];
      const b = ring[(j + 1) % ring.length];
      if ((a.latitude > latitude) === (b.latitude > latitude)) continue;
      crossings.push(a.longitude + (b.longitude - a.longitude) * (latitude - a.latitude) / (b.latitude - a.latitude));
    }
    crossings.sort((a, b) => a - b);
    for (let j = 0; j + 1 < crossings.length; j += 2) {
      const width = crossings[j + 1] - crossings[j];
      if (width > widest) {
        widest = width;
        anchor = { latitude, longitude: (crossings[j + 1] + crossings[j]) / 2 };
      }
    }
  }
  return anchor;
}
