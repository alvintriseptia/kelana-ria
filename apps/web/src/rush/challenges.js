export const cards = [
    {
      title: "Blok M Terselip",
      loc: "Taman Literasi Martha Christina Tiahahu",
      spot: "Area publik di sekitar taman. Mulai di dekat papan informasi.",
      map: "Taman Literasi Martha Christina Tiahahu, Jakarta Selatan",
      genre: "Berburu kata",
      time: "5 menit",
      hook: "Bisa menulis BLOK M tanpa mengambilnya dari nama kawasan?",
      rules: [
        "Temukan lima kata berbeda di sedikitnya tiga papan fisik di dalam taman. Petunjuk arah, peraturan, dan prasasti boleh dipakai.",
        "A mencari B, O, M. B mencari L, K. Ambil satu huruf dari tiap kata. Posisinya bebas. Misalnya, huruf K dari kata rak.",
        "Tiap kata minimal tiga huruf. Kata “Blok” dilarang. Tunjukkan dulu kata aslinya ke pasangan, lalu catat kata dan nomor papan. Urutannya bebas.",
      ],
      win: "Lima kata sah membentuk BLOK M dalam 5 menit. Satu papan boleh menyumbang paling banyak dua kata.",
      manual:
        "Beri nomor tiap papan baru. Tulis lima kata, tandai huruf pilihan dan catat nomor papannya. Pasangan harus bisa menunjukkan kembali semua sumber.",
      guard:
        "Pakai tulisan yang terpasang di taman. Layar HP, pakaian, dan barang bawaan tidak dihitung.",
      design:
        "Papan yang sama bisa memuat beberapa huruf. Sisakan tempat untuk huruf yang sulit dicari.",
      color: "#F4C954",
    },
    {
      title: "Sampul Jadi Patung",
      loc: "Sentra Musik · Blok M Square",
      spot: "Lantai basemen, akses lewat Lobi Berlian atau Mutiara. Cari deretan sampul yang tampak dari lorong.",
      map: "Blok M Square, Melawai, Jakarta Selatan",
      genre: "Tebak gaya",
      time: "2–3 ronde",
      hook: "Bawa satu sampul album ke dunia nyata. Temanmu cuma boleh melihat satu pose.",
      rules: [
        "Sepakati enam sampul album berbeda yang terlihat jelas. Beri nomor 1–6 dari kiri ke kanan. Boleh kaset, CD, atau piringan hitam.",
        "A melihat nomor rahasia. Dalam satu pose diam, tirukan sosok, benda, atau bentuk di sampul itu. Dilarang bicara, menunjuk, atau mengodekan huruf dan angka.",
        "B memilih satu nomor. Waktu berpose dan menebak total 30 detik. Tukar peran tiap ronde. Nomor sasaran yang sudah keluar tidak diulang.",
      ],
      win: "Tebak dengan benar dua kali dalam maksimal tiga ronde. Jika waktu habis, ronde itu dianggap salah.",
      manual:
        "Tanpa versi interaktif, pemeraga memilih nomor yang belum dipakai dan menuliskannya secara rahasia. Mulai waktu setelah nomor dikunci. Buka catatan setelah tebakan.",
      guard:
        "Jangan menyentuh koleksi atau memotret toko. Pilih sisi lorong yang lengang dan beri jalan pada pembeli.",
      design:
        "Sepakati urutan sampul sebelum bermain. Kalau susunannya berubah, batalkan ronde itu.",
      color: "#FF906E",
    },
    {
      title: "Jangan Salah Jalur",
      loc: "Terminal Blok M",
      spot: "Di sisi lorong umum dekat petunjuk jalur keberangkatan. Cari penanda rute yang bisa dibaca tanpa masuk ke peron.",
      map: "Terminal Blok M, Melawai, Jakarta Selatan",
      genre: "Ingatan tim",
      time: "90 + 60 detik",
      hook: "Enam tujuan, tiga penumpang dadakan. Siapa yang bakal ingat harus naik dari jalur mana?",
      rules: [
        "Bagi enam tujuan sesuai daftar A dan B. Selama 90 detik, hafalkan kode bus dan nomor jalur untuk tiga tujuanmu. Tanpa foto atau catatan.",
        "Berpaling dari petunjuk. Kalian punya 60 detik untuk menjawab tiga tujuan acak bersama. Tiap pemain mendapat setidaknya satu tujuan.",
        "Boleh sekali melihat petunjuk lagi selama 10 detik. Waktu jawab tetap berjalan dan satu penumpang tambahan harus dilayani.",
      ],
      win: "Semua pasangan kode bus dan jalur tepat dalam 60 detik. Tiga jawaban tanpa bantuan, empat jika melihat lagi.",
      manual:
        "Tanpa versi interaktif, undi satu nomor dari tiap kelompok, lalu satu dari empat sisanya. Jika mengintip, undi satu lagi. Cocokkan ke petunjuk setelah mengunci jawaban.",
      guard:
        "Berdiri di tepi lorong, di luar antrean. Bila petunjuk berubah atau tidak terbaca, lewati tanpa penalti. Tidak perlu naik bus.",
      design:
        "Putuskan bersama apakah sepuluh detik melihat ulang sepadan dengan satu jawaban ekstra.",
      color: "#9ECAE9",
    },
  ],
  routes = [
    ["Senen", "1P", 2],
    ["Pondok Labu", "1E", 3],
    ["Stasiun Manggarai", "6M", 2],
    ["Rempoa", "1Q", 3],
    ["Kampung Rambutan", "7B", 2],
    ["Pasar Minggu", "6U", 3],
  ];
