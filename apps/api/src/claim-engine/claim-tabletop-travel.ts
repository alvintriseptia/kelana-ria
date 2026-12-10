import type { ClaimTabletopMovement, ClaimTeamHistoryFact, ClaimTabletopMap, GeoCoordinate } from "@kelana-ria/contracts";
import { haversineMeters } from "../seek-engine/rulebook-validator.js";
import type { FrozenTabletopManifest } from "./claim-tabletop-manifest.js";

type Position = { landmarkId: string } | { edge: number; meters: number };
type Leg = { edge: number; from: number; to: number };
type Trip = {
  landmarkId: string;
  startedAt: number;
  arrivesAt: number;
  distanceMeters: number;
  legs: Leg[];
};
type Receipt = { actionId: string; landmarkId: string | null };
type TeamTravel = { teamId: string; position: Position; trip?: Trip; receipts: Receipt[] };
export type TabletopTravelState = TeamTravel[];

const speedMetersPerMs = 4_500 / 3_600_000;
const legLength = ({ from, to }: Leg) => Math.abs(to - from);
const pathLength = (legs: Leg[]) => legs.reduce((length, leg) => length + legLength(leg), 0);
const travelTime = (distance: number) => Math.ceil(distance / speedMetersPerMs);

export function createTabletopTravel(
  manifest: FrozenTabletopManifest, map: ClaimTabletopMap, saved: TabletopTravelState | undefined,
  record: (fact: ClaimTeamHistoryFact) => void,
  directLocation = false,
) {
  const teams: TabletopTravelState = saved ?? manifest.starts.map(({ teamId, landmarkId }) => ({
    teamId, position: { landmarkId }, receipts: [],
  }));
  const landmarks = new Map(map.landmarks.map(({ id, latitude, longitude }) => [id, { latitude, longitude }]));
  const edges = manifest.routes;
  const connections = new Map<string, { landmarkId: string; leg: Leg }[]>();
  edges.forEach((edge, index) => {
    for (const [from, to, first, last] of [[edge.from, edge.to, 0, edge.distanceMeters],
      [edge.to, edge.from, edge.distanceMeters, 0]] as const) {
      const links = connections.get(from) ?? [];
      links.push({ landmarkId: to, leg: { edge: index, from: first, to: last } });
      connections.set(from, links);
    }
  });

  function shortestRoutes(start: string) {
    const candidates = new Map([[start, { distance: 0, legs: [] as Leg[] }]]);
    const visited = new Set<string>();
    while (true) {
      const next = [...candidates].filter(([id]) => !visited.has(id)).sort((a, b) => a[1].distance - b[1].distance)[0];
      if (!next) return candidates;
      const [id, path] = next;
      visited.add(id);
      for (const link of connections.get(id) ?? []) {
        const distance = path.distance + legLength(link.leg);
        if (distance >= (candidates.get(link.landmarkId)?.distance ?? Infinity)) continue;
        candidates.set(link.landmarkId, { distance, legs: [...path.legs, link.leg] });
      }
    }
  }

  function routesFrom(position: Position) {
    if ("landmarkId" in position) return shortestRoutes(position.landmarkId);
    const edge = edges[position.edge];
    const options = new Map<string, { distance: number; legs: Leg[] }>();
    for (const [endpoint, meters] of [[edge.from, 0], [edge.to, edge.distanceMeters]] as const) {
      const first: Leg = { edge: position.edge, from: position.meters, to: meters };
      for (const [destination, path] of shortestRoutes(endpoint)) {
        const distance = legLength(first) + path.distance;
        if (distance >= (options.get(destination)?.distance ?? Infinity)) continue;
        options.set(destination, { distance, legs: [first, ...path.legs] });
      }
    }
    return options;
  }

  function normalizedPosition(edgeIndex: number, meters: number): Position {
    const edge = edges[edgeIndex];
    if (meters <= 0) return { landmarkId: edge.from };
    if (meters >= edge.distanceMeters) return { landmarkId: edge.to };
    return { edge: edgeIndex, meters };
  }

  function positionAt(team: TeamTravel, at: number): Position {
    const trip = team.trip;
    if (!trip || at <= trip.startedAt) return team.position;
    if (at >= trip.arrivesAt) return { landmarkId: trip.landmarkId };
    let distance = (at - trip.startedAt) * speedMetersPerMs;
    for (const leg of trip.legs) {
      const length = legLength(leg);
      if (distance <= length) return normalizedPosition(leg.edge, leg.from + Math.sign(leg.to - leg.from) * distance);
      distance -= length;
    }
    return { landmarkId: trip.landmarkId };
  }

  function coordinate(position: Position): GeoCoordinate {
    if ("landmarkId" in position) return { ...landmarks.get(position.landmarkId)! };
    const { path } = edges[position.edge];
    let meters = position.meters;
    for (let i = 1; i < path.length; i++) {
      const from = path[i - 1];
      const to = path[i];
      const length = haversineMeters(from, to);
      if (length > 0 && meters <= length) {
        const ratio = meters / length;
        return {
          latitude: from.latitude + (to.latitude - from.latitude) * ratio,
          longitude: from.longitude + (to.longitude - from.longitude) * ratio,
        };
      }
      meters -= length;
    }
    return { ...path[path.length - 1] };
  }

  function move(teamId: string, landmarkId: string | null, actionId: string, at: number, busy: boolean) {
    const team = teams.find(team => team.teamId === teamId);
    if (!team || !actionId || actionId.length > 100) return "invalid-request";
    const receipt = team.receipts.find(receipt => receipt.actionId === actionId);
    if (receipt) return receipt.landmarkId === landmarkId ? undefined : "action-conflict";
    if (busy) return "team-busy";
    const position = positionAt(team, at);
    if (directLocation) {
      if (!landmarkId || !landmarks.has(landmarkId)) return "invalid-location";
      if ("landmarkId" in position && position.landmarkId === landmarkId) return "already-at-landmark";
      team.position = { landmarkId };
      record({ activity: "movement", kind: "arrived", teamId, landmarkId, at });
    } else if (landmarkId === null) {
      if (!team.trip) return "not-walking";
      record({ activity: "movement", kind: "canceled", teamId, landmarkId: team.trip.landmarkId, at });
      team.position = position;
      team.trip = undefined;
    } else if (team.trip?.landmarkId !== landmarkId) {
      const path = routesFrom(position).get(landmarkId);
      if (!path || !path.distance) return path ? "already-at-landmark" : "route-unavailable";
      const distanceMeters = pathLength(path.legs);
      team.position = position;
      team.trip = { landmarkId, startedAt: at, arrivesAt: at + travelTime(distanceMeters), distanceMeters, legs: path.legs };
      record({ activity: "movement", kind: "started", teamId, landmarkId, at });
    }
    team.receipts.push({ actionId, landmarkId });
  }

  function teleport(teamId: string, landmarkId: string, at: number) {
    const team = teams.find(team => team.teamId === teamId);
    if (!team || !landmarks.has(landmarkId)) return "sandbox-destination-unavailable";
    if (team.trip) {
      record({ activity: "movement", kind: "canceled", teamId, landmarkId: team.trip.landmarkId, at });
    }
    team.position = { landmarkId };
    team.trip = undefined;
  }

  function advance(at: number) {
    for (const team of teams) {
      const trip = team.trip;
      if (!trip || trip.arrivesAt > at) continue;
      team.position = { landmarkId: trip.landmarkId };
      team.trip = undefined;
      record({ activity: "movement", kind: "arrived", teamId: team.teamId, landmarkId: trip.landmarkId, at: trip.arrivesAt });
    }
  }

  function finish(at: number) {
    for (const team of teams) {
      if (!team.trip) continue;
      team.position = positionAt(team, at);
      record({ activity: "movement", kind: "canceled", teamId: team.teamId, landmarkId: team.trip.landmarkId, at });
      team.trip = undefined;
    }
  }

  function view(teamId: string, at: number): ClaimTabletopMovement | undefined {
    const team = teams.find(team => team.teamId === teamId);
    if (!team) return;
    const position = positionAt(team, at);
    const trip = team.trip;
    return {
      position: coordinate(position),
      atLandmarkId: !trip && "landmarkId" in position ? position.landmarkId : null,
      travel: trip ? {
        landmarkId: trip.landmarkId, startedAt: trip.startedAt, arrivesAt: trip.arrivesAt, distanceMeters: trip.distanceMeters,
        remainingMeters: Math.max(0, trip.distanceMeters - (at - trip.startedAt) * speedMetersPerMs),
      } : null,
      destinations: [...routesFrom(position)].filter(([, path]) => path.distance > 0).map(([landmarkId, path]) => ({
        landmarkId, distanceMeters: path.distance, durationMs: travelTime(path.distance),
      })),
    };
  }

  return {
    move, teleport, advance, finish, view, snapshot: () => teams,
    positions(at: number) {
      return teams.map(team => ({ ...coordinate(positionAt(team, at)), teamId: team.teamId }));
    },
    availableAt: (teamId: string, landmarkId: string) => teams.some(team =>
      team.teamId === teamId && !team.trip && "landmarkId" in team.position && team.position.landmarkId === landmarkId),
    reachableLandmarks: (teamId: string, at: number) => {
      const team = teams.find(entry => entry.teamId === teamId);
      return team ? new Set(directLocation ? landmarks.keys() : routesFrom(positionAt(team, at)).keys()) : new Set<string>();
    },
    nextArrivalAt: () => teams.reduce((at, team) => Math.min(at, team.trip?.arrivesAt ?? Infinity), Infinity),
  };
}
