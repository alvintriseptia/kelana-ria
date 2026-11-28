export const formats = {
  claim: {
    label: "Claim the City",
    title: "Jelajah Kota Arunika",
    summary: "Kunci landmark dengan tugas pengamatan dan kuasai zona bersama teman.",
    art: "claim-demo-poster.webp",
    action: "Pakai Templat Claim",
    object: "Landmark",
    tabs: ["Sesi", "Tantangan", "Kartu"],
    itemLabel: "Tantangan",
    task: "Perhatikan papan penunjuk di sisi pelataran. Catat simbol yang terlihat.",
    titleOfTask: "Baca papan arah",
  },
  seek: {
    label: "Hide & Seek",
    title: "Jejak Jalur Kuning",
    summary: "Gunakan pertanyaan untuk mempersempit area dan cari tempat persembunyian.",
    art: "seek-questions.webp",
    action: "Pakai Templat Hide & Seek",
    object: "Stasiun",
    tabs: ["Sesi", "Buku Petunjuk", "Dek & Kutukan"],
    itemLabel: "Pertanyaan",
    task: "Ambil foto papan petunjuk arah dari jalan umum. Hindari wajah dan nama stasiun.",
    titleOfTask: "Foto papan petunjuk",
  },
};

export const steps = ["Draf & Info", "Peta & Lokasi", "Aturan & Kartu", "Validasi & Ajukan"];
export const shortSteps = ["Draf", "Peta", "Aturan", "Validasi"];
export const tokenRoot = "../../../apps/web/src/assets/map-tokens/";
export const artRoot = "../../../apps/web/src/assets/";

const outline = [[58, 69], [282, 42], [626, 51], [829, 92], [854, 295], [771, 429], [523, 451], [301, 429], [89, 401], [51, 256]];
const zones = [
  { id: "teras", type: "zone", kind: "Zona", name: "Teras Pesisir", shape: [[100, 148], [325, 107], [401, 197], [354, 343], [133, 349]] },
  { id: "lorong", type: "zone", kind: "Zona", name: "Lorong Pasar", shape: [[562, 153], [770, 130], [802, 276], [720, 373], [577, 350]] },
];

export function makeDraft(format, readOnly = false, imported = {}) {
  const info = formats[format];
  return {
    format, version: readOnly ? 2 : 1, readOnly, status: readOnly ? "Terbit" : "Draf",
    title: info.title, city: "Kota Arunika", author: "Tim Kelana Ria", summary: info.summary, price: 0,
    boundary: structuredClone(outline),
    zones: format === "claim" ? structuredClone(zones) : [],
    points: format === "claim" ? [
      { id: "literasi", type: "landmark", icon: "landmark", kind: "Landmark", name: "Taman Literasi", zone: "teras", at: [245, 218], reviewed: readOnly, notes: "" },
      { id: "pasar", type: "landmark", icon: "museum", kind: "Landmark", name: "Pasar Pesisir", zone: "lorong", at: [690, 235], reviewed: true, notes: "Pelataran luar bisa dipakai." },
      { id: "start", type: "start", icon: "start", kind: "Titik awal", name: "Halte Arunika", at: [332, 153], reviewed: true, notes: "Bertemu di pintu masuk." },
    ] : [
      { id: "literasi", type: "station", icon: "station", kind: "Stasiun", name: "Stasiun Taman Literasi", at: [245, 218], reviewed: readOnly, notes: "" },
      { id: "pasar", type: "poi", icon: "park", kind: "POI", name: "Taman Pesisir", at: [686, 232], reviewed: true, notes: "Pintu umum menghadap barat." },
      { id: "start", type: "start", icon: "start", kind: "Titik awal", name: "Halte Arunika", at: [332, 153], reviewed: true, notes: "Bertemu di pintu masuk." },
    ],
    session: { duration: format === "claim" ? 60 : 30, players: 3, radius: 120 },
    items: [
      { title: info.titleOfTask, text: info.task },
      { title: format === "claim" ? "Jejak bahan bangunan" : "Radar 1 km", text: format === "claim" ? "Bandingkan bahan di depan pintu." : "Tanyakan apakah penyembunyi berada dalam 1 km." },
    ],
    cards: [
      { title: format === "claim" ? "Ganti Tantangan" : "Bonus Waktu", text: format === "claim" ? "Tukar tugas lokasi dengan tugas cadangan." : "Tambahkan waktu ke skor sembunyi." },
    ],
    ...imported,
  };
}
