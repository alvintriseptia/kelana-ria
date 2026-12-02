export const previews = [
  {
    group: "Fondasi",
    component: "experience.css",
    state: "Nature Green, DM Sans, Barlow Condensed, fokus dan kontras",
  },
  {
    group: "Primitif",
    component: "ContextScore, MissionPanel",
    state: "Nama panjang, 2–10 tim, nilai opsional, tombol siap dan menunggu",
  },
  {
    group: "Objek permainan",
    component: "ExperienceBoard, LandmarkDirectory, ExperienceCards, TabletopCardFace",
    state: "Landmark bebas, dikuasai, terlindungi, terkunci, dipilih; kartu hadiah, inventaris dan rincian Shield",
  },
  {
    group: "Gerak dan efek visual",
    component: "RewardDrawCard, game-motion, GameFxOverlay",
    state: "Pilih, buka, simpan kartu; dampak klaim dan Shield; putar ulang dan gerak dikurangi",
  },
  {
    group: "Bunyi dan getaran",
    component: "cues.ts",
    state: "Bunyi pendek dan getaran terpisah, aktif atas pilihan pemain, tanpa dukungan tetap dapat dimainkan",
  },
  {
    group: "Tema edisi",
    component: "experience.css, experience-cards.css, literasi-pavilion.svg",
    state: "Rediscover Blok M dan tema Kota Arunika; warna semantik dan tim tetap terbaca",
  },
  {
    group: "Pengalaman",
    component: "ClaimExperience",
    state: "Peta → misi observasi → klaim → hadiah → Shield → Skor; penuh, kedaluwarsa, ditolak dan sambung ulang",
  },
  {
    group: "Masuk permainan",
    component: "TeamRosterLobby, RoomPreparation",
    state: "Ruang menunggu, daftar tim, persiapan siap, lambat, gagal dan sambung ulang",
  },
  {
    group: "Hasil pertandingan",
    component: "ResultExperience",
    state: "Menang, menang bersama, selesai, hasil menunggu atau gagal, dan perjalanan yang terlihat",
  },
] as const;
