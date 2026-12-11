import type { ClaimTeamHistoryEvent, ClaimTeamMatchResult, ClaimTabletopMap } from "@kelana-ria/contracts";
import { cardNames } from "./TabletopCardFace";

export type Moment = {
  time: number;
  teamId: string;
  place?: string;
  previous?: string;
  kind: "claim" | "lock" | "discover" | "card" | "shield";
  action: string;
};

export function cityTimeline(events: ClaimTeamHistoryEvent[]) {
  const sorted = [...events].sort((a, b) => a.at - b.at || a.sequence - b.sequence);
  const start = sorted.find(e => e.activity === "match" && e.kind === "started")?.at ?? sorted[0]?.at ?? 0;
  const owners = new Map<string, string>();
  const moments: Moment[] = [];
  for (const event of sorted) {
    if (!("teamId" in event)) continue;
    const base = { time: Math.max(0, event.at - start), teamId: event.teamId };
    if (event.activity === "challenge" && event.kind === "succeeded") {
      moments.push({ ...base, kind: "discover", place: event.landmarkId, action: "menemukan" });
    } else if (event.activity === "ownership") {
      const place = event.landmarkId;
      if (event.kind === "acquired") {
        const previous = owners.get(place);
        owners.set(place, event.teamId);
        moments.push({ ...base, kind: "claim", place, previous, action: previous ? "merebut" : "menguasai" });
      } else if (event.kind === "locked") {
        moments.push({ ...base, kind: "lock", place, action: "mengunci" });
      } else if (event.kind === "protection-extended") {
        moments.push({ ...base, kind: "shield", place, action: "memperpanjang perlindungan di" });
      }
    } else if (event.activity === "tactical" && event.kind === "activated") {
      moments.push({ ...base, kind: "card", action: "memainkan " + cardNames[event.cardType] });
    }
  }
  return moments;
}

export function cityAwards(moments: Moment[], result: ClaimTeamMatchResult) {
  const cards = new Map<string, number>();
  const steals = new Map<string, number>();
  for (const moment of moments) {
    const counts = moment.kind === "card" ? cards : moment.previous && moment.previous !== moment.teamId ? steals : null;
    if (counts) counts.set(moment.teamId, (counts.get(moment.teamId) ?? 0) + 1);
  }
  const discoveries = new Map(result.standings.map(row => [row.teamId, row.uniqueDiscoveries]));
  return ([
    ["Penjelajah", "penemuan unik", discoveries],
    ["Perebut wilayah", "perebutan", steals],
    ["Ahli taktik", "aktivasi kartu taktis", cards],
  ] as const).flatMap(([title, unit, counts]) => {
    const highest = Math.max(0, ...counts.values());
    return highest ? [{ title, unit, highest, teams: [...counts.keys()].filter(id => counts.get(id) === highest) }] : [];
  });
}

// Local equirectangular projection of edition landmarks. Never consume captain fixes or paths.
export function cityLayout(map: ClaimTabletopMap) {
  const places = map.landmarks;
  if (!places.length) return [];
  const xs = places.map(point => point.longitude);
  const ys = places.map(point => point.latitude);
  const midX = (Math.max(...xs) + Math.min(...xs)) / 2;
  const midY = (Math.max(...ys) + Math.min(...ys)) / 2;
  const aspect = Math.cos(midY * Math.PI / 180);
  const scale = Math.min(274 / Math.max(.000001, aspect * (Math.max(...xs) - Math.min(...xs))),
    160 / Math.max(.000001, Math.max(...ys) - Math.min(...ys)));
  const layout = places.map(point => ({
    id: point.id, name: point.name,
    x: 160 + (point.longitude - midX) * scale * aspect,
    y: 104 - (point.latitude - midY) * scale,
  }));
  // Separate close markers on the schematic, keeping the coordinates in the original map intact.
  for (let pass = 0; pass < 12 && layout.length <= 80; pass++) {
    for (let i = 0; i < layout.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = layout[i], b = layout[j];
        const dx = a.x - b.x, dy = a.y - b.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= 28) continue;
        const shift = (28 - distance) / 2;
        const sx = distance ? shift * dx / distance : shift;
        const sy = distance ? shift * dy / distance : 0;
        a.x = Math.min(300, Math.max(20, a.x + sx));
        b.x = Math.min(300, Math.max(20, b.x - sx));
        a.y = Math.min(188, Math.max(20, a.y + sy));
        b.y = Math.min(188, Math.max(20, b.y - sy));
      }
    }
  }
  return layout;
}
