import type { BoardMapPoint } from "../board-map";
import type { TeamRow } from "../experience/ClaimExperience";
import { coordinate } from "./city";

export const ownId = "lintas";

export function teamFixture(
  count: number,
  claimed: boolean,
  longNames: boolean,
): TeamRow[] {
  const names = ["Jelajah", "Lintas", "Pijar", "Arus", "Langkah", "Kelana"];
  const symbols = ["◆", "▲", "●", "✦", "■", "✚"];
  const colors = [
    "#ffae8e",
    "#b4d7ff",
    "#efdc90",
    "#aadac3",
    "#e0c0ea",
    "#a9d8df",
  ];
  const rows = Array.from({ length: count }, (_, i) => {
    const id = i === 1 ? ownId : "team-" + i;
    const owned = i === 0 ? 3 : i === 1 ? 2 + Number(claimed) : i % 2;
    return {
      id,
      name:
        i === 1 && longNames
          ? "Komunitas Penjelajah Jakarta Selatan"
          : (names[i] ?? "Tim " + (i + 1)),
      emblem: symbols[i % symbols.length],
      color: colors[i % colors.length],
      standing: {
        teamId: id,
        rank: 0,
        ownedLandmarks: owned,
        uniqueDiscoveries: owned,
      },
    };
  }).sort((a, b) => b.standing.ownedLandmarks - a.standing.ownedLandmarks);
  rows.forEach((row, i) => {
    row.standing.rank =
      i && rows[i - 1].standing.ownedLandmarks === row.standing.ownedLandmarks
        ? rows[i - 1].standing.rank
        : i + 1;
  });
  return rows;
}

export const origin = {
  id: "start",
  name: "Terminal",
  x: 0,
  y: 0,
  ...coordinate(-3, -3),
};
export const camera = {
  center: [106.798, -6.244] as [number, number],
  zoom: 15.9,
};
export function landmarkFixture(
  claimed: boolean,
  cooldown: boolean,
): BoardMapPoint[] {
  return [
    {
      id: "taman",
      name: "Taman Literasi",
      x: 0,
      y: 0,
      ...coordinate(0.3, 0.4),
      markerKind: "landmark",
      landmarkArt: "park",
      statusTag: claimed ? "shielded" : "unclaimed",
      eligible: !claimed && !cooldown,
      claimed,
      selectable: true,
      ownerStyle: claimed ? "mine" : undefined,
      label: claimed
        ? "Tim kamu · terlindungi"
        : cooldown
          ? "Jeda tim · 20 menit"
          : "Belum diklaim",
      colors: {
        foreground: "#174c46",
        background: claimed ? "#b4d7ff" : "#dded95",
      },
      markerText: claimed ? "▲ Lintas" : "Taman Literasi",
      dataAttrs: claimed ? { "data-protected": "true" } : undefined,
    },
    {
      id: "galeri",
      name: "Galeri Melawai",
      x: 0,
      y: 0,
      ...coordinate(-2, 2.7),
      markerKind: "landmark",
      landmarkArt: "museum",
      statusTag: "locked",
      claimed: true,
      ownerStyle: "rival",
      selectable: true,
      label: "Terkunci · Jelajah",
      colors: { foreground: "#703d2b", background: "#ffcaad" },
      markerText: "◆ Jelajah",
    },
    {
      id: "plaza",
      name: "Plaza Blok M",
      x: 0,
      y: 0,
      ...coordinate(2.5, -2.5),
      markerKind: "landmark",
      statusTag: "claimed",
      claimed: true,
      ownerStyle: "rival",
      selectable: true,
      label: "Dikuasai Jelajah",
      colors: { foreground: "#703d2b", background: "#ffcaad" },
      markerText: "◆ Jelajah",
    },
  ];
}
