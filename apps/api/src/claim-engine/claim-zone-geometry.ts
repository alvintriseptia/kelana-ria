import { MAX_CLAIM_ZONE_POLYGONS, MAX_CLAIM_ZONE_VERTICES } from "@kelana-ria/contracts";
import type { ClaimZonePolygon, GeoCoordinate } from "@kelana-ria/contracts";
import { isValidCoordinate } from "../seek-engine/rulebook-validator.js";

type Edge = readonly [GeoCoordinate, GeoCoordinate];
type Ring = { vertices: GeoCoordinate[]; edges: Edge[]; orientation: number };
type Report = (code: string, path: string, message: string) => void;
const tolerance = 1e-9;
const field = "snapshot.claimZonePolygons";

function same(a: GeoCoordinate, b: GeoCoordinate) {
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

function cross(a: GeoCoordinate, b: GeoCoordinate, point: GeoCoordinate) {
  return (b.longitude - a.longitude) * (point.latitude - a.latitude) -
    (b.latitude - a.latitude) * (point.longitude - a.longitude);
}

function side(a: GeoCoordinate, b: GeoCoordinate, point: GeoCoordinate) {
  const limit = tolerance * Math.hypot(b.longitude - a.longitude, b.latitude - a.latitude);
  const value = cross(a, b, point);
  return Math.abs(value) <= limit ? 0 : Math.sign(value);
}

function onEdge(point: GeoCoordinate, [a, b]: Edge) {
  return side(a, b, point) === 0
    && point.longitude >= Math.min(a.longitude, b.longitude) - tolerance
    && point.longitude <= Math.max(a.longitude, b.longitude) + tolerance
    && point.latitude >= Math.min(a.latitude, b.latitude) - tolerance
    && point.latitude <= Math.max(a.latitude, b.latitude) + tolerance;
}

function crosses([a, b]: Edge, [c, d]: Edge) {
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function connected(a: Edge, b: Edge) {
  return crosses(a, b) || a.some(point => onEdge(point, b)) || b.some(point => onEdge(point, a));
}

function ringFrom(points: GeoCoordinate[]) {
  const vertices = points.length > 1 && same(points[0], points[points.length - 1]) ? points.slice(0, -1) : points;
  const edges = vertices.map((point, i): Edge => [point, vertices[(i + 1) % vertices.length]]);
  const area = edges.reduce((sum, [a, b]) => sum + cross(vertices[0], a, b), 0);
  return { vertices, edges, orientation: Math.abs(area) > tolerance * tolerance ? Math.sign(area) : 0 };
}

function relation(point: GeoCoordinate, ring: Ring): "boundary" | "inside" | "outside" {
  let inside = false;
  for (const [a, b] of ring.edges) {
    if (onEdge(point, [a, b])) return "boundary";
    if ((a.latitude > point.latitude) !== (b.latitude > point.latitude) &&
        point.longitude < a.longitude + (point.latitude - a.latitude) * (b.longitude - a.longitude) / (b.latitude - a.latitude)) {
      inside = !inside;
    }
  }
  return inside ? "inside" : "outside";
}

function samplesBetweenVertices(edge: Edge, other: Ring) {
  const [a, b] = edge;
  const dx = b.longitude - a.longitude;
  const dy = b.latitude - a.latitude;
  const usesLongitude = Math.abs(dx) >= Math.abs(dy);
  const positions = [0, 1];
  for (const vertex of other.vertices) {
    if (!onEdge(vertex, edge)) continue;
    const offset = usesLongitude ? (vertex.longitude - a.longitude) / dx : (vertex.latitude - a.latitude) / dy;
    if (offset > tolerance && offset < 1 - tolerance) positions.push(offset);
  }
  positions.sort((first, second) => first - second);
  return positions.slice(1).map((offset, index): GeoCoordinate => {
    const mid = (offset + positions[index]) / 2;
    return { longitude: a.longitude + mid * dx, latitude: a.latitude + mid * dy };
  });
}

function simpleRing(ring: Ring) {
  const { edges } = ring;
  if (!ring.orientation || edges.some(([a, b]) => same(a, b))) return false;
  for (const [index, [a, b]] of edges.entries()) {
    const [, c] = edges[(index + 1) % edges.length];
    // Adjacent collinear edges can share a point but cannot double back.
    if (onEdge(c, [a, b]) || onEdge(a, [b, c])) return false;
    for (let other = index + 2; other < edges.length; other++) {
      if (index === 0 && other === edges.length - 1) continue;
      if (connected(edges[index], edges[other])) return false;
    }
  }
  return true;
}

function contained(ring: Ring, outer: Ring) {
  return ring.vertices.every(point => relation(point, outer) !== "outside") &&
    ring.edges.every(edge => !outer.edges.some(other => crosses(edge, other)) &&
      !samplesBetweenVertices(edge, outer).some(point => relation(point, outer) === "outside"));
}

function overlap(a: Ring, b: Ring) {
  for (const edge of a.edges) {
    for (const other of b.edges) {
      if (crosses(edge, other)) return true;
      const [p, q] = edge;
      const [r, s] = other;
      if (side(p, q, r) !== 0 || side(p, q, s) !== 0) continue;
      const axis = Math.abs(p.longitude - q.longitude) > Math.abs(p.latitude - q.latitude) ? "longitude" : "latitude";
      const shared = Math.min(Math.max(p[axis], q[axis]), Math.max(r[axis], s[axis])) -
        Math.max(Math.min(p[axis], q[axis]), Math.min(r[axis], s[axis]));
      const direction = (q[axis] - p[axis]) * (s[axis] - r[axis]) * a.orientation * b.orientation;
      if (shared > tolerance && direction > 0) return true;
    }
  }
  const reachesInterior = (ring: Ring, other: Ring) =>
    ring.vertices.some(point => relation(point, other) === "inside") ||
    ring.edges.some(edge => samplesBetweenVertices(edge, other).some(point => relation(point, other) === "inside"));
  return reachesInterior(a, b) || reachesInterior(b, a);
}

export function validateClaimZoneGeometry(
  value: unknown, zoneIds: ReadonlySet<string>, landmarks: readonly (GeoCoordinate & { zoneId: string; name: string })[],
  boundary: GeoCoordinate[] | undefined, required: boolean, report: Report,
) {
  if (value === undefined && !required) return;
  if (value !== undefined && (!Array.isArray(value) || value.length > MAX_CLAIM_ZONE_POLYGONS)) {
    report("invalid-zone-polygons", field, `Author up to ${MAX_CLAIM_ZONE_POLYGONS} zone polygons.`);
    return;
  }
  const shapes = Array.isArray(value) ? value : [];
  const outer = boundary && boundary.length <= 512 ? ringFrom(boundary) : undefined;
  if (boundary && !outer) {
    report("zone-boundary-too-complex", field, "Simplify the play boundary before drawing the zones.");
    return;
  }
  if (outer && !simpleRing(outer)) {
    report("zone-boundary-invalid", field, "Fix the play boundary before drawing zones.");
    return;
  }
  const received = new Set<string>();
  const validated = new Map<string, Ring>();
  for (const shape of shapes as Partial<ClaimZonePolygon>[]) {
    if (!shape || typeof shape.zoneId !== "string" || !zoneIds.has(shape.zoneId)) {
      report("unknown-zone-polygon", field, "A polygon references a zone outside this edition.");
      continue;
    }
    const { zoneId, ring } = shape;
    const path = `${field}.${zoneId}`;
    if (received.has(zoneId)) {
      report("duplicate-zone-polygon", path, "Only one polygon is supported per zone.");
      continue;
    }
    received.add(zoneId);
    if (!Array.isArray(ring) || ring.length < 4 || ring.length > MAX_CLAIM_ZONE_VERTICES + 1 ||
        !ring.every(isValidCoordinate) || !same(ring[0], ring[ring.length - 1])) {
      report("invalid-zone-polygon", path, `Use a closed ring with 3 to ${MAX_CLAIM_ZONE_VERTICES} distinct vertices and valid coordinates.`);
      continue;
    }
    const geometry = ringFrom(ring);
    if (!simpleRing(geometry)) {
      report("invalid-zone-polygon", path, "The polygon must enclose an area without touching or crossing itself.");
      continue;
    }
    if (outer && !contained(geometry, outer)) {
      report("zone-polygon-outside-boundary", path, "The zone polygon must stay inside the play boundary.");
    }
    for (const previous of validated.values()) {
      if (overlap(geometry, previous)) {
        report("overlapping-zone-polygons", path, "Zones may share borders, but their interiors must not overlap.");
        break;
      }
    }
    validated.set(zoneId, geometry);
  }
  for (const zoneId of zoneIds) {
    if (!received.has(zoneId)) report("missing-zone-polygon", `${field}.${zoneId}`, "Draw a polygon for this zone.");
  }
  for (const point of landmarks) {
    const ring = validated.get(point.zoneId);
    if (ring && relation(point, ring) === "outside") {
      report("landmark-outside-zone-polygon", `${field}.${point.zoneId}`, `${point.name} must be inside its assigned zone.`);
    }
  }
}
