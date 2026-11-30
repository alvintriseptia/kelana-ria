import type { ClaimTabletopManifestInput, ClaimTabletopSpeed, ClaimTeamRulebookPack, GeoSnapshot } from "@kelana-ria/contracts";
import { haversineMeters, isValidCoordinate, pointInPolygon } from "../seek-engine/rulebook-validator.js";

export type FrozenTabletopManifest = {
  starts: ClaimTabletopManifestInput["starts"];
  routes: (ClaimTabletopManifestInput["routes"][number] & { distanceMeters: number })[];
  challenges: NonNullable<ClaimTabletopManifestInput["challenges"]>;
};

export function isTabletopSpeed(value: unknown): value is ClaimTabletopSpeed {
  return value === 1 || value === 2 || value === 4;
}

export function freezeTabletopManifest(
  input: unknown, pack: ClaimTeamRulebookPack, snapshot: GeoSnapshot, teamIds: string[],
): FrozenTabletopManifest | undefined {
  if (!input || typeof input !== "object") return;
  const { starts, routes, challenges = [] } = input as Partial<ClaimTabletopManifestInput>;
  if (!Array.isArray(starts) || starts.length !== teamIds.length || !Array.isArray(routes) ||
      !Array.isArray(challenges)) return;
  const landmarks = new Map(pack.geography.landmarks.map(point => [point.id, point]));
  const startTeams = new Set<string>();
  const frozen: FrozenTabletopManifest = { starts: [], routes: [], challenges: [] };
  for (const start of starts) {
    if (!start || !teamIds.includes(start.teamId) || startTeams.has(start.teamId) || !landmarks.has(start.landmarkId)) return;
    startTeams.add(start.teamId);
    frozen.starts.push({ teamId: start.teamId, landmarkId: start.landmarkId });
  }
  const routePairs = new Set<string>();
  for (const route of routes) {
    if (!route || route.from === route.to || !Array.isArray(route.path) || route.path.length < 2) return;
    const from = landmarks.get(route.from);
    const to = landmarks.get(route.to);
    if (!from || !to || route.path.some(point => !point || !isValidCoordinate(point) || !pointInPolygon(point, snapshot.boundaryPolygon))) return;
    const key = JSON.stringify([route.from, route.to].sort());
    const first = route.path[0];
    const last = route.path[route.path.length - 1];
    if (routePairs.has(key) || first.latitude !== from.latitude || first.longitude !== from.longitude ||
        last.latitude !== to.latitude || last.longitude !== to.longitude) return;
    const path = route.path.map(({ latitude, longitude }) => ({ latitude, longitude }));
    let distanceMeters = 0;
    for (let i = 1; i < path.length; i++) distanceMeters += haversineMeters(path[i - 1], path[i]);
    if (distanceMeters <= 0) return;
    routePairs.add(key);
    frozen.routes.push({ from: route.from, to: route.to, path, distanceMeters });
  }
  const overrides = new Set<string>();
  for (const setting of challenges) {
    if (!setting || overrides.has(setting.landmarkId) || !landmarks.has(setting.landmarkId) ||
        !Number.isSafeInteger(setting.durationMs) || setting.durationMs <= 0 || setting.durationMs > pack.session.durationMs ||
        !Number.isFinite(setting.successProbability) || setting.successProbability < 0 || setting.successProbability > 1) return;
    overrides.add(setting.landmarkId);
    frozen.challenges.push({ landmarkId: setting.landmarkId, durationMs: setting.durationMs, successProbability: setting.successProbability });
  }
  return frozen;
}
