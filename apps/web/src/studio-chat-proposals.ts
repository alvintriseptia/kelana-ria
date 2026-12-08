import { isClaimTeamRulebook } from "@kelana-ria/contracts";
import type {
  ClaimTeamLandmarkDefinition,
  ClaimTeamRulebookPack,
  GeoCoordinate,
  GeoSnapshot,
  StudioResolvedPinpoint,
} from "@kelana-ria/contracts";
import { createNewLandmark, createNewPoi, createNewStation } from "./studio-step2-view";
import { isClaimStudioPack, type StudioPack } from "./studio-types";

export function addAssistantPoint(
  pack: StudioPack | ClaimTeamRulebookPack,
  snapshot: GeoSnapshot,
  kind: "landmark" | "poi" | "station",
  coord: GeoCoordinate,
  name: string,
  point?: StudioResolvedPinpoint,
) {
  const provenance = point
    ? {
        source: "osm-curated" as const,
        osmId: point.osmId,
        fieldVerified: false,
        fieldVerifiedAt: "",
        fieldVerificationNote: "",
      }
    : { source: "manual" as const };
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
    const zone = pack.geography.zones.find((z) => z.id === point?.suggestedZoneId) ?? pack.geography.zones[0];
    if (!zone) throw new Error("Buat zona untuk landmark di Peta terlebih dahulu.");
    const landmark = {
      ...createNewLandmark(coord, zone.id, pack.geography.landmarks.length),
      name,
      ...provenance,
      osmCategory: point?.category,
      publicHours: point?.publicHoursHint ?? "",
      accessNotes: point?.accessHint ?? "",
      transitSummary: "",
    };
    pack.geography.landmarks.push(landmark);
    return { kind: "landmark" as const, id: landmark.id };
  }
  if (kind === "station") {
    const station = {
      ...createNewStation(coord, snapshot.stations.length),
      name,
      ...provenance,
      transitLines: [],
      attributes: {},
      eligibleHidingAnchor: false,
      publicHours: point?.publicHoursHint ?? "",
      accessNotes: point?.accessHint ?? "",
    };
    snapshot.stations.push(station);
    return { kind: "station" as const, id: station.id };
  }
  const poi = {
    ...createNewPoi(coord, snapshot.pois.length),
    name,
    ...provenance,
    category: point?.category ?? "ruang_publik",
  };
  snapshot.pois.push(poi);
  return { kind: "poi" as const, id: poi.id };
}
