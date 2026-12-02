import type { ClaimObservationInputPayload, ClaimTeamHistoryEvent, ClaimTeamStanding } from "@kelana-ria/contracts";
import type { BoardMapPoint } from "../board-map";
import type { MissionState, TeamRow } from "../experience/ClaimExperience";
import pavilion from "../assets/map-tokens/literasi-pavilion.svg";
import { coordinate } from "./city";

export const ownId = "lintas";
export const missionId = "taman";
const rivalId = "jelajah";
const ownedBy: Record<string, string> = {
  galeri: rivalId,
  plaza: rivalId,
  pasar: rivalId,
  tamanMarta: ownId,
  pelataran: ownId,
} as const;

export const missionStates: Record<MissionState, string> = {
  brief: "Eksplorasi",
  answer: "Jawaban",
  pending: "Menunggu",
  rejected: "Ditolak",
  confirmed: "Dikonfirmasi",
};

// This Lab adapter supplies projected fixtures, including a sanitized active step.
const step: Omit<ClaimObservationInputPayload, "acceptedAnswers" | "numericRange"> = {
  primitive: "observation_input",
  inputMode: "text",
  prompt: "Amati papan bertuliskan TAMAN LITERASI. Masukkan kata kedua pada papan.",
};
export const observation = { ...step, title: "Baca papan taman" };

export function answerOutcome(answer: string) {
  return answer.trim().toLocaleUpperCase("id") === "LITERASI" ? "confirmed" : "rejected";
}

export function claimEvent(sequence: number): ClaimTeamHistoryEvent {
  return {
    sequence, activity: "ownership", kind: "acquired", at: 1_800_000_000_000,
    teamId: ownId, landmarkId: missionId,
  };
}

export function teamFixture(count: number, claimed: boolean, longNames: boolean) {
  const names = ["Jelajah", "Lintas", "Pijar", "Arus", "Langkah", "Kelana"];
  const symbols = ["◆", "▲", "●", "✦", "■", "✚"];
  const colors = ["#ffae8e", "#b4d7ff", "#efdc90", "#aadac3", "#e0c0ea", "#a9d8df"];
  return Array.from({ length: count }, (_, index): TeamRow & { standing: ClaimTeamStanding } => {
    const id = index === 0 ? rivalId : index === 1 ? ownId : "team-" + index;
    const ownedLandmarks = index === 0 ? 3 : index === 1 ? (claimed ? 3 : 2) : 0;
    return {
      id,
      name: index === 1 && longNames ? "Komunitas Penjelajah Jakarta Selatan" : (names[index] ?? "Tim " + (index + 1)),
      emblem: symbols[index % symbols.length],
      color: colors[index % colors.length],
      standing: { teamId: id, rank: index === 0 || (index === 1 && claimed) ? 1 : index === 1 ? 2 : 3, ownedLandmarks, uniqueDiscoveries: ownedLandmarks },
    };
  });
}

export const origin = { id: "start", name: "Terminal", x: 0, y: 0, ...coordinate(-3, -3) };
export const camera = { center: [106.798, -6.244] as [number, number], zoom: 15.9 };

const locations = [
  { id: missionId, name: "Taman Literasi", east: 0.3, north: 0.4, landmarkArt: "park", art: pavilion, preview: "Cari petunjuk pada papan taman." },
  { id: "galeri", name: "Galeri Melawai", east: -2, north: 2.7, landmarkArt: "museum", preview: "Landmark terkunci untuk sisa permainan." },
  { id: "plaza", name: "Plaza Blok M", east: 2.5, north: -2.5, preview: "Landmark ini tidak memiliki misi dalam simulasi." },
  { id: "pasar", name: "Pasar Melawai", east: 6, north: 2, preview: "Landmark ini tidak memiliki misi dalam simulasi." },
  { id: "tamanMarta", name: "Taman Martha", east: -4.8, north: 4.6, landmarkArt: "park", preview: "Tim kamu sudah menemukan landmark ini." },
  { id: "pelataran", name: "Pelataran Selatan", east: -4.8, north: -4.5, preview: "Tim kamu sudah menemukan landmark ini." },
] as const;

export function landmarkFixture(claimed: boolean, protectionActive: boolean, cooldown: boolean, teams: TeamRow[]): (BoardMapPoint & { art?: string; preview: string })[] {
  return locations.map((location) => {
    const objective = location.id === missionId;
    const owner = teams.find(({ id }) => id === (objective ? (claimed ? ownId : undefined) : ownedBy[location.id]));
    const locked = location.id === "galeri";
    const protectedClaim = objective && claimed && protectionActive;
    const eligible = objective && !claimed && !cooldown;
    const mine = owner?.id === ownId;
    return {
      id: location.id,
      name: location.name,
      x: 0, y: 0,
      ...coordinate(location.east, location.north),
      markerKind: "landmark",
      landmarkArt: "landmarkArt" in location ? location.landmarkArt : undefined,
      art: "art" in location ? location.art : undefined,
      preview: eligible || !objective ? location.preview : settledPreview(claimed),
      statusTag: locked ? "locked" : protectedClaim ? "shielded" : owner ? "claimed" : "unclaimed",
      label: locked ? "Terkunci · " + owner?.name
        : protectedClaim ? "Tim kamu · terlindungi"
        : owner ? "Dikuasai " + (mine ? "tim kamu" : owner.name)
        : cooldown ? "Jeda tim · 20 menit" : "Belum diklaim",
      eligible,
      claimed: Boolean(owner),
      selectable: true,
      ownerStyle: owner ? (mine ? "mine" : "rival") : undefined,
      colors: { foreground: owner && !mine ? "#703d2b" : "#174c46", background: owner?.color ?? "#d9f181" },
      markerText: owner ? owner.emblem + " " + owner.name : location.name,
      dataAttrs: protectedClaim ? { "data-protected": "true" } : undefined,
    };
  });
}

function settledPreview(claimed: boolean) {
  return claimed ? "Tim kamu sudah menemukan landmark ini." : "Tim dapat mencoba lagi setelah jeda berakhir.";
}
