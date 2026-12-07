import { isClaimTeamRulebook } from "@kelana-ria/contracts";
import type {
  ClaimTeamLandmarkDefinition,
  ClaimTeamRulebookPack,
  GeoAttribution,
  GeoCoordinate,
  GeoSnapshot,
  StudioChatProposal,
  StudioResolvedPinpoint,
} from "@kelana-ria/contracts";
import { createNewLandmark, createNewPoi, createNewStation, pointInBoundary } from "./studio-step2-view";
import { isClaimStudioPack, type StudioLibraryRecord, type StudioPack } from "./studio-types";

type Row = { key: string; label: string; proposal: StudioChatProposal; point?: StudioResolvedPinpoint };

function coordinates(point: StudioResolvedPinpoint): GeoCoordinate | undefined {
  const { latitude, longitude } = point;
  if (point.status !== "resolved" || typeof latitude !== "number" || !Number.isFinite(latitude) ||
      typeof longitude !== "number" || !Number.isFinite(longitude)) return;
  return { latitude, longitude };
}

export function chatProposalRows(proposals: StudioChatProposal[]): Row[] {
  return proposals.flatMap((proposal): Row[] => {
    const row = (index: number, label: string, fragment: StudioChatProposal, point?: StudioResolvedPinpoint) =>
      ({ key: `${proposal.id}:${index}`, label, proposal: fragment, point });
    switch (proposal.kind) {
      case "update_meta":
        return [row(0, "Perbarui info paket", proposal)];
      case "expand_boundary":
        return [row(0, "Perluas batas area", proposal)];
      case "add_zones":
        return proposal.zones.map((zone, i) => row(i, `Zona · ${zone.name}`, { ...proposal, zones: [zone] }));
      case "add_landmarks":
        return proposal.landmarks.map((point, i) => row(i, `Landmark · ${point.name}`, { ...proposal, landmarks: [point] }, point));
      case "add_pois":
        return proposal.pois.map((point, i) => row(i, `POI · ${point.name}`, { ...proposal, pois: [point] }, point));
      case "add_stations":
        return proposal.stations.map((point, i) => row(i, `Stasiun · ${point.name}`, { ...proposal, stations: [point] }, point));
      case "add_claim_challenges":
        return proposal.challenges.map((item, i) => row(i, `Tantangan · ${item.title}`, { ...proposal, challenges: [item] }));
      case "add_seek_questions":
        return proposal.items.map((item, i) => row(i, `Pertanyaan · ${item.label}`,
          { ...proposal, items: [item] } as StudioChatProposal));
    }
  });
}

export function chatProposalPins(rows: Row[]) {
  return rows.flatMap(({ key, point }) => {
    const location = point && coordinates(point);
    return location ? [{ osmId: key, ...location }] : [];
  });
}

export function addAssistantPoint(pack: StudioPack | ClaimTeamRulebookPack, snapshot: GeoSnapshot, kind: "landmark" | "poi" | "station",
  coord: GeoCoordinate, name: string, point?: StudioResolvedPinpoint) {
  const provenance = point ? {
    source: "osm-curated" as const, osmId: point.osmId,
    fieldVerified: false, fieldVerifiedAt: "", fieldVerificationNote: "",
  } : { source: "manual" as const };
  if (kind === "landmark" && isClaimTeamRulebook(pack)) {
    const landmark: ClaimTeamLandmarkDefinition = {
      id: `lm-${pack.geography.landmarks.length + 1}-${Date.now().toString(36).slice(-4)}`,
      name,
      latitude: coord.latitude,
      longitude: coord.longitude,
      accessNotes: point?.accessHint || `Area publik sekitar ${name} — konfirmasi akses saat survei.`,
      publicHours: point?.publicHoursHint || "Konfirmasi jam buka",
      transitSummary: "",
      ...provenance,
    };
    pack.geography.landmarks.push(landmark);
    return { kind: "landmark" as const, id: landmark.id };
  }
  if (kind === "landmark" && isClaimStudioPack(pack)) {
    const zone = pack.geography.zones.find(zone => zone.id === point?.suggestedZoneId) ?? pack.geography.zones[0];
    if (!zone) throw new Error("Buat zona untuk landmark di Peta terlebih dahulu.");
    const landmark = {
      ...createNewLandmark(coord, zone.id, pack.geography.landmarks.length), name, ...provenance,
      osmCategory: point?.category, publicHours: point?.publicHoursHint ?? "",
      accessNotes: point?.accessHint ?? "", transitSummary: "",
    };
    pack.geography.landmarks.push(landmark);
    return { kind: "landmark" as const, id: landmark.id };
  }
  if (kind === "station") {
    const station = {
      ...createNewStation(coord, snapshot.stations.length), name, ...provenance,
      transitLines: [], attributes: {}, eligibleHidingAnchor: false,
      publicHours: point?.publicHoursHint ?? "", accessNotes: point?.accessHint ?? "",
    };
    snapshot.stations.push(station);
    return { kind: "station" as const, id: station.id };
  }
  const poi = {
    ...createNewPoi(coord, snapshot.pois.length), name, ...provenance,
    category: point?.category ?? "ruang_publik",
  };
  snapshot.pois.push(poi);
  return { kind: "poi" as const, id: poi.id };
}

function addPoints(pack: StudioPack | ClaimTeamRulebookPack, snapshot: GeoSnapshot, kind: "landmark" | "poi" | "station", points: StudioResolvedPinpoint[]) {
  let changed = 0;
  for (const point of points) {
    const coord = coordinates(point);
    if (!coord || !point.osmId || !pointInBoundary(coord, snapshot.boundaryPolygon)) {
      throw new Error(`Periksa lokasi ${point.name} di peta sebelum menambahkannya.`);
    }
    const existing = kind === "landmark" && (isClaimStudioPack(pack) || isClaimTeamRulebook(pack)) ? pack.geography.landmarks :
      kind === "station" ? snapshot.stations : snapshot.pois;
    if (existing.some(item => item.osmId === point.osmId || item.name.toLocaleLowerCase("id") === point.name.toLocaleLowerCase("id"))) continue;
    addAssistantPoint(pack, snapshot, kind, coord, point.name, point);
    changed++;
  }
  return changed;
}

const order = {
  update_meta: 0, expand_boundary: 1, add_zones: 2, add_landmarks: 3, add_pois: 3,
  add_stations: 3, add_claim_challenges: 4, add_seek_questions: 4,
};

export function applyChatProposals(
  record: Pick<StudioLibraryRecord, "pack" | "snapshot">, proposals: StudioChatProposal[], attribution?: GeoAttribution,
) {
  const pack = structuredClone(record.pack);
  const snapshot = structuredClone(record.snapshot) as GeoSnapshot;
  let changed = 0;
  let pointsAdded = 0;
  for (const proposal of proposals.slice().sort((a, b) => order[a.kind] - order[b.kind])) {
    switch (proposal.kind) {
      case "update_meta": {
        const { title, summary, cityLabel } = proposal;
        const updates = { title: title ?? pack.meta.title, summary: summary ?? pack.meta.summary, cityLabel: cityLabel ?? pack.meta.cityLabel };
        if (Object.entries(updates).some(([key, value]) => pack.meta[key as keyof typeof updates] !== value)) {
          Object.assign(pack.meta, updates);
          changed++;
        }
        break;
      }
      case "expand_boundary":
        if (JSON.stringify(snapshot.boundaryPolygon) !== JSON.stringify(proposal.suggestedPolygon)) {
          snapshot.boundaryPolygon = structuredClone(proposal.suggestedPolygon);
          changed++;
        }
        break;
      case "add_zones":
        if (!isClaimStudioPack(pack)) break;
        for (const zone of proposal.zones) {
          if (pack.geography.zones.some(existing => existing.id === zone.id || existing.name.toLocaleLowerCase("id") === zone.name.toLocaleLowerCase("id"))) continue;
          pack.geography.zones.push(structuredClone(zone));
          changed++;
        }
        break;
      case "add_landmarks":
        if (isClaimStudioPack(pack) || isClaimTeamRulebook(pack)) pointsAdded += addPoints(pack, snapshot, "landmark", proposal.landmarks);
        break;
      case "add_pois":
        pointsAdded += addPoints(pack, snapshot, "poi", proposal.pois);
        break;
      case "add_stations":
        pointsAdded += addPoints(pack, snapshot, "station", proposal.stations);
        break;
      case "add_claim_challenges": {
        if (isClaimTeamRulebook(pack)) {
          const name = proposal.targetLandmarkNameOrId.toLocaleLowerCase("id");
          const target = pack.geography.landmarks.find(landmark => [landmark.id, landmark.name].some(value => value.toLocaleLowerCase("id") === name));
          if (!target) throw new Error(`Pilih juga usulan landmark ${proposal.targetLandmarkNameOrId} untuk menyimpan tantangannya.`);
          const first = proposal.challenges[0];
          if (first) {
            const p = first.payload;
            const step = p.primitive === "observation_mcq"
              ? { primitive: "observation_mcq" as const, prompt: p.prompt, choices: structuredClone(p.choices), correctChoiceId: p.correctChoiceId }
              : p.primitive === "observation_input"
                ? { primitive: "observation_input" as const, prompt: p.prompt, inputMode: p.inputMode, ...(p.acceptedAnswers ? { acceptedAnswers: [...p.acceptedAnswers] } : {}), ...(p.numericRange ? { numericRange: { ...p.numericRange } } : {}) }
                : { primitive: "photo_proof" as const, prompt: "prompt" in p ? p.prompt : first.title };
            target.challenge = {
              timeLimitMs: Math.min(pack.session.durationMs, 7 * 60_000),
              effortMinutes: 5,
              narrativeHook: first.title,
              ...(first.learningExplanation ? { learningExplanation: first.learningExplanation } : {}),
              steps: [step],
            };
            target.fieldVerified = false;
            target.fieldVerifiedAt = "";
            changed++;
          }
          break;
        }
        if (!isClaimStudioPack(pack)) break;
        const name = proposal.targetLandmarkNameOrId.toLocaleLowerCase("id");
        const target = pack.geography.landmarks.find(landmark => [landmark.id, landmark.name].some(value => value.toLocaleLowerCase("id") === name));
        if (!target) throw new Error(`Pilih juga usulan landmark ${proposal.targetLandmarkNameOrId} untuk menyimpan tantangannya.`);
        const items = pack.challenges.landmarkChallenges[target.id] ??= [];
        for (const item of proposal.challenges) {
          if (items.some(existing => existing.id === item.id)) continue;
          items.push({ ...structuredClone(item), reviewed: false, reviewedAt: "" });
          changed++;
        }
        break;
      }
      case "add_seek_questions": {
        if (isClaimStudioPack(pack) || isClaimTeamRulebook(pack)) break;
        const book = pack.investigationBook.families;
        const defaults = { enabled: true, drawCount: 2, keepCount: 1, availableInPhases: ["seeking" as const] };
        const add = <T extends { id: string }>(existing: T[], additions: T[]) => {
          for (const item of additions) {
            if (existing.some(value => value.id === item.id)) continue;
            existing.push(structuredClone(item));
            changed++;
          }
        };
        if (proposal.family === "photo") add((book.photo ??= { ...defaults, items: [] }).items,
          proposal.items.map(item => ({ ...item, fieldVerified: false, fieldVerifiedAt: "" })));
        else if (proposal.family === "matching") add((book.matching ??= { ...defaults, items: [] }).items, proposal.items);
        else if (proposal.family === "measuring") add((book.measuring ??= { ...defaults, items: [] }).items, proposal.items);
        else add((book.tentacles ??= { ...defaults, items: [] }).items, proposal.items);
        break;
      }
    }
  }
  if (pointsAdded && !attribution) throw new Error("Sumber lokasi belum tersedia. Minta usulan lokasi lagi.");
  if (pointsAdded && attribution && !snapshot.attributions.some(current => current.source === attribution.source && current.license === attribution.license)) {
    snapshot.attributions.push(structuredClone(attribution));
  }
  return { pack, snapshot, changed: changed + pointsAdded };
}
