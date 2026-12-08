import { isClaimTeamRulebook, type GeoCoordinate, type RulebookValidationIssue } from "@kelana-ria/contracts";
import { validateBoundaryPolygon } from "./studio-boundary-editor";
import { isClaimStudioPack, type StudioLibraryRecord } from "./studio-types";

export type StudioPointErrorBadge = {
  count: number;
  messages: string[];
  summary: string;
};

export type StudioPointErrorMap = {
  byKey: Map<string, StudioPointErrorBadge>;
  challengeByLandmark: Map<string, string[]>;
  zonesById: Map<string, string[]>;
  emptyLandmarks: string[];
  boundary: string[];
  layerCounts: {
    primary: number;
    secondary: number;
    pois: number;
    start: number;
    boundary: number;
  };
  totalPinErrors: number;
};

function pointInPolygon(coord: { latitude: number; longitude: number }, polygon: readonly GeoCoordinate[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].longitude;
    const yi = polygon[i].latitude;
    const xj = polygon[j].longitude;
    const yj = polygon[j].latitude;
    const intersect =
      yi > coord.latitude !== yj > coord.latitude &&
      coord.longitude < ((xj - xi) * (coord.latitude - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function resolveIssuePoint(
  record: StudioLibraryRecord | undefined,
  path: string,
): { kind: "start" | "landmark" | "station" | "poi"; id: string; name: string; isChallenge?: boolean } | null {
  if (!record) return null;
  if (path === "snapshot.startPoint" || path.startsWith("snapshot.startPoint.")) {
    const sp = record.snapshot.startPoint;
    return { kind: "start", id: sp.id, name: sp.name?.trim() || "Titik mulai" };
  }
  const lmIdx = /^geography\.landmarks\[(\d+)\](\..*)?$/.exec(path);
  if (lmIdx && (isClaimStudioPack(record.pack) || isClaimTeamRulebook(record.pack))) {
    const lm = record.pack.geography.landmarks[Number(lmIdx[1])];
    if (lm) {
      return {
        kind: "landmark",
        id: lm.id,
        name: lm.name?.trim() || `Landmark ${Number(lmIdx[1]) + 1}`,
        isChallenge: lmIdx[2]?.startsWith(".challenge") ?? false,
      };
    }
  }
  const lmChal = /^challenges\.landmarkChallenges\.([^[.]+)/.exec(path);
  if (lmChal && isClaimStudioPack(record.pack)) {
    const lm = record.pack.geography.landmarks.find((item) => item.id === lmChal[1]);
    if (lm) {
      return { kind: "landmark", id: lm.id, name: lm.name?.trim() || lm.id, isChallenge: true };
    }
  }
  const stIdx = /^snapshot\.stations\[(\d+)\]/.exec(path);
  if (stIdx) {
    const st = record.snapshot.stations[Number(stIdx[1])];
    if (st) return { kind: "station", id: st.id, name: st.name?.trim() || `Stasiun ${Number(stIdx[1]) + 1}` };
  }
  const poiIdx = /^snapshot\.pois\[(\d+)\]/.exec(path);
  if (poiIdx) {
    const poi = record.snapshot.pois[Number(poiIdx[1])];
    if (poi) return { kind: "poi", id: poi.id, name: poi.name?.trim() || `POI ${Number(poiIdx[1]) + 1}` };
  }
  return null;
}

function diagnoseLandmarkDetail(record: StudioLibraryRecord, landmarkId: string, boundary: readonly GeoCoordinate[]): string {
  if (!isClaimTeamRulebook(record.pack)) return "Periksa nama, catatan akses, jam buka, dan posisi pin di dalam batas area.";
  const lm = record.pack.geography.landmarks.find((item) => item.id === landmarkId);
  if (!lm) return "Lengkapi detail landmark ini.";
  const missing: string[] = [];
  if (!lm.name.trim()) missing.push("nama");
  if (lm.accessNotes.trim().length < 4) missing.push("catatan akses (min. 4 karakter)");
  if (lm.publicHours.trim().length < 2) missing.push("jam buka");
  if (boundary.length >= 3 && !pointInPolygon(lm, boundary)) missing.push("posisi pin di dalam batas area");
  if (missing.length === 0) return "Periksa ID unik, koordinat, dan detail landmark ini.";
  return `Lengkapi ${missing.join(", ")}.`;
}

function diagnoseStartDetail(record: StudioLibraryRecord, boundary: readonly GeoCoordinate[]): string {
  const sp = record.snapshot.startPoint;
  const missing: string[] = [];
  if (!sp.name.trim()) missing.push("nama titik mulai");
  if ((sp.accessNotes ?? "").trim().length < 4) missing.push("catatan akses (min. 4 karakter)");
  if (boundary.length >= 3 && !pointInPolygon(sp, boundary)) missing.push("posisi di dalam batas area");
  if (missing.length === 0) return "Periksa koordinat dan detail titik mulai.";
  return `Lengkapi ${missing.join(", ")}.`;
}

export function formatStudioValidationMessage(
  issue: RulebookValidationIssue,
  label: string,
  record?: StudioLibraryRecord,
): string {
  const point = resolveIssuePoint(record, issue.path);
  const withName = (text: string) => (point ? `${point.name}: ${text}` : text);
  if (issue.path === "geography.hidingZoneRadiusMeters") return "Atur radius zona sembunyi antara 100 dan 5.000 meter.";
  const zoneMessages: Record<string, string> = {
    "missing-zone-polygon": "Gambar batas untuk zona ini.",
    "invalid-zone-polygon": "Buat batas tertutup dengan 3–48 sudut tanpa garis berpotongan.",
    "zone-polygon-outside-boundary": "Geser sudut zona ke dalam batas permainan.",
    "overlapping-zone-polygons": "Pisahkan area zona yang bertumpuk. Garis tepinya boleh bersentuhan.",
    "landmark-outside-zone-polygon": `${issue.message.split(" must be inside")[0]} perlu berada di dalam batas zona ini.`,
    "zone-boundary-invalid": "Perbaiki batas permainan sebelum menggambar zona.",
  };
  if (zoneMessages[issue.code]) return zoneMessages[issue.code];
  if (issue.code === "empty-zone") {
    const name = /"([^"]+)"/.exec(issue.message)?.[1];
    return name ? `Tambahkan landmark ke zona ${name} atau hapus zona tersebut.` : "Tambahkan landmark ke zona yang masih kosong.";
  }
  if (/^unverified-osm/.test(issue.code)) return withName("Periksa titik ini di lokasi dan simpan catatan verifikasinya.");
  if (/^(?:unverified-ai|unedited-ai|unreviewed-challenge|osm-verification-note)/.test(issue.code)) {
    return withName("Periksa item ini di lapangan, isi catatan yang sebenarnya, lalu tandai sudah diverifikasi.");
  }
  if (issue.code === "invalid-landmark" && record && point?.kind === "landmark") {
    return `${point.name}: ${diagnoseLandmarkDetail(record, point.id, record.snapshot.boundaryPolygon)}`;
  }
  if (issue.code === "invalid-start-point" && record) {
    return `${point?.name ?? "Titik mulai"}: ${diagnoseStartDetail(record, record.snapshot.boundaryPolygon)}`;
  }
  if (issue.code === "claim-landmark-required") return "Tambahkan minimal satu landmark di Peta & Lokasi.";
  if (issue.code === "claim-team-challenges-required") return withName("Tambahkan tantangan untuk landmark ini.");
  if (issue.code === "invalid-team-challenge") {
    return withName("Periksa batas waktu, upaya (menit), instruksi, serta pilihan/jawaban tantangan.");
  }
  if (issue.code === "invalid-interaction-radius") return withName("Atur radius check-in landmark antara 10 dan 500 meter.");
  if (issue.code === "invalid-district") return withName("Gunakan label distrik 1–100 karakter.");
  if (issue.code === "invalid-team-range") return "Atur rentang jumlah tim yang valid (minimal 2 tim).";
  if (issue.code === "invalid-team-size") return "Atur rentang pemain per tim yang valid (minimal 1 pemain).";
  if (issue.code === "invalid-duration") return "Durasi permainan harus lebih dari 0 menit.";
  if (issue.code === "invalid-dispersed-session") {
    return "Titik mulai terpisah memerlukan kepemilikan klaim pertama, durasi 480 menit, maks. 4 tim, dan maks. 3 pemain/tim.";
  }
  if (issue.code === "invalid-meta") return "Periksa judul (min. 3 karakter), nama kreator, kota, dan tingkat kesulitan.";
  if (issue.code === "invalid-price") return "Harga harus ≥ 0 dan Edisi Resmi wajib gratis (Rp0).";
  if (issue.code === "invalid-answer-key") return withName("Periksa kunci jawaban dan pastikan jawaban yang benar dapat dipilih.");
  if (issue.code.endsWith("outside-boundary")) return withName("Pindahkan titik ini ke dalam batas area permainan.");
  if (issue.code === "invalid-boundary") return "Buat batas area dengan minimal tiga koordinat yang valid.";
  if (issue.code === "missing-attributions") return "Tambahkan sumber data peta yang digunakan.";
  if (issue.code === "invalid-player-range") return "Sesuaikan batas minimum dan maksimum jumlah pemain.";
  if (issue.code === "duplicate-zone-id") return "Gunakan pengenal yang berbeda untuk setiap zona.";
  return withName(`Periksa pengaturan di bagian ${label}.`);
}

export function collectStudioPointErrors(
  record: StudioLibraryRecord,
  issues: readonly RulebookValidationIssue[],
  boundaryOverride?: readonly GeoCoordinate[],
): StudioPointErrorMap {
  const byKey = new Map<string, string[]>();
  const challengeByLandmark = new Map<string, string[]>();
  const zonesById = new Map<string, string[]>();
  const emptyLandmarks: string[] = [];
  const boundaryMsgs: string[] = [];

  const pushMsg = (map: Map<string, string[]>, key: string, msg: string) => {
    const list = map.get(key) ?? [];
    if (!list.includes(msg)) list.push(msg);
    map.set(key, list);
  };

  for (const issue of issues) {
    const point = resolveIssuePoint(record, issue.path);
    const shortMsg = formatStudioValidationMessage(issue, "Peta & Lokasi", record);
    if (point) {
      const stripped = shortMsg.startsWith(`${point.name}: `) ? shortMsg.slice(point.name.length + 2) : shortMsg;
      const key = `${point.kind}:${point.id}`;
      pushMsg(byKey, key, stripped);
      if (point.kind === "landmark" && point.isChallenge) {
        pushMsg(challengeByLandmark, point.id, stripped);
      }
    } else if (issue.code === "claim-landmark-required" || issue.code === "invalid-landmarks") {
      if (!emptyLandmarks.includes(shortMsg)) emptyLandmarks.push(shortMsg);
    } else if (isClaimStudioPack(record.pack) && (issue.path.startsWith("snapshot.claimZonePolygons.") || issue.path.startsWith("geography.zones"))) {
      const polyPrefix = "snapshot.claimZonePolygons.";
      const zoneIdx = /^geography\.zones\[(\d+)\]/.exec(issue.path);
      const matchedZoneId = issue.path.startsWith(polyPrefix)
        ? issue.path.slice(polyPrefix.length)
        : zoneIdx
          ? record.pack.geography.zones[Number(zoneIdx[1])]?.id
          : issue.code === "empty-zone"
            ? (/"([^"]+)"/.exec(issue.message)?.[1]
              ? record.pack.geography.zones.find((z) => z.id === /"([^"]+)"/.exec(issue.message)?.[1] || z.name === /"([^"]+)"/.exec(issue.message)?.[1])?.id
              : undefined)
            : undefined;
      if (matchedZoneId) pushMsg(zonesById, matchedZoneId, shortMsg);
    } else if (
      issue.path === "snapshot.boundaryPolygon" ||
      issue.path.startsWith("snapshot.boundaryPolygon.") ||
      issue.code === "invalid-boundary" ||
      issue.code === "zone-boundary-invalid"
    ) {
      if (!boundaryMsgs.includes(shortMsg)) boundaryMsgs.push(shortMsg);
    }
  }

  // Live out-of-boundary detection so pins get red badges immediately while editing geometry
  const activeBoundary = boundaryOverride ?? record.snapshot.boundaryPolygon;
  const outsideText = "Titik berada di luar batas area permainan.";
  if (activeBoundary.length >= 3) {
    const geomIssues = validateBoundaryPolygon(activeBoundary, record);
    const hasStructuralBoundaryError = geomIssues.some((g) => g.code !== "points-outside-boundary");
    if (hasStructuralBoundaryError) {
      for (const g of geomIssues) {
        if (g.code !== "points-outside-boundary" && !boundaryMsgs.includes(g.message)) {
          boundaryMsgs.push(g.message);
        }
      }
    } else {
      const sp = record.snapshot.startPoint;
      if ((sp.id || !isClaimTeamRulebook(record.pack)) && !pointInPolygon(sp, activeBoundary)) {
        const key = `start:${sp.id}`;
        const existing = byKey.get(key) ?? [];
        if (!existing.some((m) => m.includes("batas area"))) {
          pushMsg(byKey, key, outsideText);
        }
      }
      if (isClaimStudioPack(record.pack) || isClaimTeamRulebook(record.pack)) {
        for (const lm of record.pack.geography.landmarks) {
          if (!pointInPolygon(lm, activeBoundary)) {
            const key = `landmark:${lm.id}`;
            const existing = byKey.get(key) ?? [];
            if (!existing.some((m) => m.includes("batas area"))) {
              pushMsg(byKey, key, outsideText);
            }
          }
        }
      } else {
        for (const st of record.snapshot.stations) {
          if (!pointInPolygon(st, activeBoundary)) {
            const key = `station:${st.id}`;
            const existing = byKey.get(key) ?? [];
            if (!existing.some((m) => m.includes("batas area"))) {
              pushMsg(byKey, key, outsideText);
            }
          }
        }
      }
    }
  } else if (boundaryOverride && activeBoundary.length < 3) {
    const msg = "Batas area memerlukan minimal 3 sudut.";
    if (!boundaryMsgs.includes(msg)) boundaryMsgs.push(msg);
  }

  const badges = new Map<string, StudioPointErrorBadge>();
  let totalPinErrors = 0;
  for (const [key, messages] of byKey.entries()) {
    badges.set(key, {
      count: messages.length,
      messages,
      summary: messages.join(" • "),
    });
    totalPinErrors += 1;
  }

  const legacyClaim = isClaimStudioPack(record.pack);
  let primary = 0;
  let pois = 0;
  if (isClaimStudioPack(record.pack) || isClaimTeamRulebook(record.pack)) {
    for (const lm of record.pack.geography.landmarks) {
      if (badges.has(`landmark:${lm.id}`)) primary++;
    }
  } else {
    for (const st of record.snapshot.stations) {
      if (badges.has(`station:${st.id}`)) primary++;
    }
  }
  for (const poi of record.snapshot.pois) {
    if (badges.has(`poi:${poi.id}`)) pois++;
  }
  if (primary === 0 && emptyLandmarks.length > 0) primary = emptyLandmarks.length;
  const start = badges.has(`start:${record.snapshot.startPoint.id}`) ? 1 : 0;
  const secondary = legacyClaim ? zonesById.size : pois;

  return {
    byKey: badges,
    challengeByLandmark,
    zonesById,
    emptyLandmarks,
    boundary: boundaryMsgs,
    layerCounts: {
      primary,
      secondary,
      pois,
      start,
      boundary: boundaryMsgs.length,
    },
    totalPinErrors,
  };
}
