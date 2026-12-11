import type { ClaimTeamCardType } from "@kelana-ria/contracts";

export const cardNames: Record<ClaimTeamCardType, string> = {
  fog: "Fog", detour: "Detour", "empty-pocket": "Empty Pocket", "silent-hand": "Silent Hand",
  "fragile-shield": "Fragile Shield", memory: "Memory", "broken-signal": "Broken Signal", "open-hand": "Open Hand",
  shield: "Shield", counter: "Counter", "safe-passage": "Safe Passage",
  fortune: "Fortune", "trade-off": "Trade-off", "extra-draw": "Extra Draw", recycle: "Recycle",
  "second-chance": "Second Chance", "sacrifice-master": "Sacrifice Master",
  undercover: "Undercover", decoy: "Decoy", "double-agent": "Double Agent", wiretap: "Wiretap", stakeout: "Stakeout",
};

const categories = {
  curse: { name: "Curse", symbol: "ϟ" },
  defense: { name: "Defense", symbol: "⬟" },
  power: { name: "Power-up", symbol: "✦" },
  espionage: { name: "Espionage", symbol: "◉" },
};

type Face = { category: keyof typeof categories; effect: string };
export const claimTeamCardFaces: Record<ClaimTeamCardType, Face> = {
  fog: { category: "curse", effect: "Sembunyikan identitas pemilik dari tim lawan." },
  detour: { category: "curse", effect: "Blokir tantangan baru di satu landmark bagi lawan." },
  "empty-pocket": { category: "curse", effect: "Batasi simpan kartu pada hadiah lawan berikutnya." },
  "silent-hand": { category: "curse", effect: "Cegah lawan memakai Curse baru." },
  "fragile-shield": { category: "curse", effect: "Cegah lawan memakai Shield baru." },
  memory: { category: "curse", effect: "Sembunyikan upaya dan hadiah lokasi yang belum ditemukan lawan." },
  "broken-signal": { category: "curse", effect: "Cegah lawan memakai Espionage baru." },
  "open-hand": { category: "curse", effect: "Perlihatkan kartu tim target kepada lawannya." },
  shield: { category: "defense", effect: "Tambah 2 menit perlindungan aktif di tempat." },
  counter: { category: "defense", effect: "Akhiri Curse yang sedang memengaruhi tim." },
  "safe-passage": { category: "defense", effect: "Cegah Curse baru saat tim rentan." },
  fortune: { category: "power", effect: "Buka hingga 4 kartu dan simpan paling banyak 1." },
  "trade-off": { category: "power", effect: "Buang kartu tambahan, buka hingga 3 dan simpan hingga 2." },
  "extra-draw": { category: "power", effect: "Tambah 1 tarikan pada hadiah penemuan berikutnya." },
  recycle: { category: "power", effect: "Ambil kembali Defense atau Espionage yang pernah dimainkan tim." },
  "second-chance": { category: "power", effect: "Hapus waktu tunggu percobaan ulang pada lokasi yang memenuhi syarat." },
  "sacrifice-master": { category: "power", effect: "Penuhi seluruh biaya tambahan untuk satu Curse yang sah." },
  undercover: { category: "espionage", effect: "Sembunyikan indikator tantangan aktif tim." },
  decoy: { category: "espionage", effect: "Tampilkan indikator tantangan pengalih perhatian." },
  "double-agent": { category: "espionage", effect: "Periksa apakah lawan memegang jenis kartu pilihan." },
  wiretap: { category: "espionage", effect: "Pantau penggunaan kartu satu tim lawan." },
  stakeout: { category: "espionage", effect: "Terima satu kabar aktivitas lawan yang terlihat di landmark." },
};

const categoryFrames: Record<keyof typeof categories, string> = {
  curse: "tl-2-clip-x br-2-clip-x tr-rect bl-rect border inlay",
  defense: "t-clip-x bl-clip br-clip border inlay",
  power: "tl-clip br-clip l-scoop-y r-scoop-y border inlay",
  espionage: "tr-clip bl-clip t-rect-x border inlay",
};

export function TabletopCardFace({ type, heading, descriptionId }: {
  type: ClaimTeamCardType; heading?: string; descriptionId?: string;
}) {
  const face = claimTeamCardFaces[type];
  const category = categories[face.category];
  return <span class="tabletop-card-face" data-category={face.category} data-augmented-ui={categoryFrames[face.category]}>
    <span class="tabletop-card-kind" id={descriptionId && `${descriptionId}-kind`}><span aria-hidden="true">{category.symbol}</span> {category.name}</span>
    <svg aria-hidden="true" class="city-card-art" viewBox="0 0 128 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round">
      <path d="M2 32h26V20h6v18h7M91 34h6V18h8v12h21M14 24h8M106 38h11" opacity=".45" />
      <circle cx="64" cy="24" r="21" fill="currentColor" stroke="none" opacity=".13" />
      {face.category === "power" && <path fill="#ffd85a" d="M67 4 49 28h12l-2 16 20-26H66Z" />}
      {face.category === "defense" && <><path fill="#8cdbc0" d="m64 6 16 6v10q-1 12-16 20-15-8-16-20V12Z" />
        <path d="m56 23 6 6 10-12" /></>}
      {face.category === "curse" && <><path fill="#ff9076" d="M45 18 56 20 64 6 71 19 83 15 77 30 64 42 50 31Z" />
        <path d="m54 24 6 4m14-4-6 4m-7 6h6" /></>}
      {face.category === "espionage" && <><path fill="#bca9ef" d="M42 24q22-27 44 0-22 27-44 0Z" />
        <circle cx="64" cy="24" r="7" fill="currentColor" /><path d="M64 4v6m0 28v6" /></>}
    </svg>
    <strong>{heading ?? cardNames[type]}</strong>
    <small id={descriptionId}>{face.effect}</small>
  </span>;
}
