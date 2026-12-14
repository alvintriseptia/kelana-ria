import { park, bloc, parkCoords, shopCoords } from "./illustrations";
import parkImage from "../assets/edition-covers/rediscover-blok-m.webp";
import blocImage from "../urban-journey/art/blok-m-print.webp";

export const letters = "ABCDEF";

const clues: [clue: string, hint: string, explanation: string][][] = [
  [
    [
      "Aku pakai topi merah dan kaus kuning. Dari semua yang bertopi, aku duduk paling jauh dari panggung.",
      "Mulai dari baris belakang. Cari warna kuning.",
      "Baris paling belakang, sebelah kiri gambar. Topinya merah dan kausnya kuning.",
    ],
    [
      "Bukuku terbuka, kausku biru muda. Aku duduk di baris paling jauh dari panggung, tanpa topi.",
      "Panggung ada di bawah gambar. Periksa baris paling atas.",
      "Pembaca berbaju biru muda ada di ujung kanan baris belakang.",
    ],
    [
      "Aku duduk di baris kedua dari panggung. Temanku di seberang tangga pakai topi merah, aku tidak.",
      "Cari baris tengah. Bandingkan kepala kedua pembaca.",
      "Di baris tengah, pembaca di kiri tidak memakai topi.",
    ],
    [
      "Aku pakai topi merah. Ada satu baris kursi di depanku dan satu lagi di belakangku.",
      "Cari dua orang di baris tengah. Siapa yang memakai topi?",
      "Hanya pembaca di kanan baris tengah yang bertopi merah.",
    ],
    [
      "Dari semua yang pakai kaus kuning, aku duduk paling dekat dengan panggung.",
      "Cari panggung, lalu lihat baris pertama di belakangnya.",
      "Di baris depan, pembaca sebelah kiri memakai kaus kuning.",
    ],
    [
      "Dari tempat dudukku, panggung persis di depan. Aku satu-satunya yang bertopi di baris ini.",
      "Lihat baris terdekat dengan dua pengeras suara.",
      "Pembaca bertopi di baris paling depan duduk di sisi kanan gambar.",
    ],
  ],
  [
    [
      "Carilah pintu di bawah kanopi merah bergaris. Di atasnya ada satu pot, di bawahnya ada dua lampu.",
      "Hitung pot di balkon saja. Bandingkan jumlah lampu yang menggantung.",
      "Toko paling kiri punya satu pot di balkon dan dua lampu di bawah kanopi merah.",
    ],
    [
      "Ada dua pot di balkonnya. Di bawah kanopi hijau bergaris, sepasang lampu menyala.",
      "Ada dua kanopi hijau. Cari yang punya dua lampu.",
      "Toko kedua dari kiri punya kanopi hijau, dua pot dan dua lampu.",
    ],
    [
      "Kanopinya merah bergaris. Ada dua pot di balkon, tapi cuma satu lampu di depan pintu.",
      "Mulai dari jumlah lampu. Periksa warna kanopi di atasnya.",
      "Toko di tengah punya satu lampu, dua pot dan kanopi merah.",
    ],
    [
      "Tepat di bawah satu pot di balkon ada satu lampu gantung. Kain kanopinya bergaris hijau.",
      "Cari dua balkon dengan satu pot. Cek warna kain di bawahnya.",
      "Toko kedua dari kanan punya satu pot, satu lampu dan kanopi hijau.",
    ],
    [
      "Carilah dua pot yang mengapit balkon. Di bawah kanopi bergaris merah, ada dua lampu.",
      "Ada dua toko berkanopi merah dengan dua lampu. Bandingkan balkonnya.",
      "Hanya toko paling kanan yang punya dua pot, dua lampu dan kanopi merah.",
    ],
  ],
];
export const missions = [
  {
    name: "Taman Literasi",
    image: parkImage,
    art: park(),
    coords: parkCoords,
    clues: clues[0],
    description: "Enam pembaca di tiga baris kursi dengan panggung di bawah gambar.",
    objective: "Cari teman · Seri 5–5, unggul penemuan",
    title: "Temukan temanmu",
    owner: "Lokasi netral",
    instruction: "Pilih huruf di samping pembaca yang kamu cari.",
    question: "Kalau nggak ada pertunjukan, kamu bakal duduk di mana? Kenapa?",
    victory: "Menang tipis!",
    outcome: "Lokasi seri 5–5. Penemuan unik jadi penentu. Hijau punya 7, Kuning 6.",
    yellowAfterWin: 5,
  },
  {
    name: "M Bloc Space",
    image: blocImage,
    art: bloc(),
    coords: shopCoords,
    clues: clues[1],
    description: "Lima toko berjajar, masing-masing memiliki pot di balkon, kanopi dan lampu.",
    objective: "Cari toko · Rebut lokasi jadi 5–4",
    title: "Toko yang mana?",
    owner: "Milik Kuning",
    instruction: "Pilih huruf di depan toko yang kamu cari.",
    question: "Apa yang bisa kita lihat dari fasad ini? Cerita apa yang perlu ditanyakan ke warga?",
    victory: "M Bloc direbut!",
    outcome: "M Bloc berpindah dari Kuning ke Hijau. Kalian balik unggul 5–4.",
    yellowAfterWin: 4,
  },
];
