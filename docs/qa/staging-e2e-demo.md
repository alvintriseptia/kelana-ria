# Staging End-to-End Product Demo Runbook

Panduan ini disiapkan untuk mendemonstrasikan alur lengkap **Kelana Ria** di lingkungan **staging**:

> **Creator membangun game (Templat Blok M) → Admin meninjau & menerbitkan → Pemain membeli edisi → Bermain 2 tim × 1 anggota (dengan simulasi GPS staging) → Hasil Akhir (Post-Game) → Dashboard Kreator & Pencairan Komunitas.**

## 1. Konfigurasi Environment Staging

Pastikan environment staging memakai profil `KELANA_ENV=staging` dengan database terpisah dan flag sandbox staging berikut (seluruh flag ini otomatis ditolak pada `KELANA_ENV=public`):

```env
KELANA_ENV=staging
KELANA_STAGING_DATABASE_PATH=/srv/kelana-staging/game.sqlite

# Bootstrap akun admin peninjau & pengelola edisi resmi
ADMIN_EMAILS=admin@kelanaria.id
OFFICIAL_EDITION_EMAIL=official@kelanaria.id

# Flag khusus staging untuk demo tanpa jalan kaki di lokasi & tanpa pembayaran uang asli
ALLOW_SIMULATED_LOCATION=1
ALLOW_RULEBOOK_SANDBOX_CHECKOUT=1
ALLOW_SANDBOX_AUTH_OTP=1

# Opsional: isi jika ingin demo pembayaran Midtrans Sandbox asli
# KELANA_STAGING_MIDTRANS_SERVER_KEY=SB-Mid-server-...

# Opsional: aktifkan Cloudflare Workers AI asli untuk demo Kelana AI di staging
# (wajib memakai prefix KELANA_STAGING_ dan ketiga batas kuota harian/konkurensi)
# KELANA_STAGING_CLOUDFLARE_ACCOUNT_ID=...
# KELANA_STAGING_CLOUDFLARE_API_TOKEN=...
# KELANA_STAGING_STUDIO_AI_ENABLED=1
# KELANA_STAGING_STUDIO_AI_DAILY_ATTEMPTS=64
# KELANA_STAGING_STUDIO_AI_ACCOUNT_DAILY_ATTEMPTS=16
# KELANA_STAGING_STUDIO_AI_CONCURRENT_ATTEMPTS=4
# Opsional: kuota harian lebih tinggi khusus akun admin / OFFICIAL_EDITION_EMAIL saat demo
# KELANA_STAGING_STUDIO_AI_ADMIN_DAILY_ATTEMPTS=48
# Opsional: endpoint Overpass/Nominatim non-publik untuk kandidat lokasi peta asli di Flow 04
# KELANA_STAGING_OVERPASS_API_URL=https://overpass-privat.contoh.invalid/api/interpreter
# KELANA_STAGING_NOMINATIM_API_URL=https://nominatim-privat.contoh.invalid
```

Verifikasi cepat setelah deploy: buka `GET /api/health` dan pastikan respons memuat:
- `"runtimeMode": "staging"`
- `"allowSimulatedLocation": true`
- `"allowStagingMatchFinish": true`
- `"studioAiMode": "live"` *(bila Cloudflare Workers AI diaktifkan; jangan hanya memeriksa `"aiMode"`, karena `"studioAiMode"` tetap `"template-fallback"` bila `KELANA_STAGING_STUDIO_AI_ENABLED=1` belum disetel)*

> **Catatan demo Kelana AI:** Di Beranda Studio, klik **Buat game dengan AI**. Pastikan lencana mode menampilkan **`AI Langsung`** dan lencana kuota menampilkan sisa aksi harian (`Sisa X/Y AI hari ini`). Bila terjadi batas waktu atau kuota habis, lencana menampilkan alasan fallback yang spesifik (`Templat · AI Batas Waktu`, `Templat · Kuota AI Harian Habis`, atau `Mode Lokal · Panduan Privat` saat melampirkan panduan pribadi). Tanpa `KELANA_STAGING_OVERPASS_API_URL` non-publik, penemuan lokasi Flow 04 memakai titik cadangan lokal berlabel.

## 2. Persiapan Perangkat / Browser

Siapkan 2–3 profil browser (mis. Chrome Normal + Incognito, atau Laptop + Ponsel):
- **Browser A (Kreator + Admin)**: masuk dengan akun yang juga terdaftar di `ADMIN_EMAILS` agar alur buat game → terbitkan → lihat dashboard & proses pencairan berjalan mulus dari satu browser.
- **Browser B (Pemain 1 — Pembeli & Kapten Tim 1)**: akun email pemain pertama (mis. `pemain1@demo.id`).
- **Browser C (Pemain 2 — Kapten Tim 2)**: akun email pemain kedua atau tamu (mis. `pemain2@demo.id`).

## 3. Alur Presentasi End-to-End

### Tahap 1 — Creator Build Game (Studio Kreator)
1. Di **Browser A**, buka `/?play=rulebook-studio` lalu masuk dengan Email OTP.
2. *(Opsional untuk demo saldo & pencairan)* Klik **Buat Komunitas** di kartu **Profil Komunitas** (mis. nama *Komunitas Blok M*, slug `komunitas-blok-m`).
3. Klik **Buat Game** → pilih **Claim the City**.
4. Pada kartu **Mulai dari Templat**, pastikan templat **`Blok M Cepat (Templat Claim the City)`** terpilih (`6 landmark Blok M siap pakai · 10 menit · 2+ tim (1+ pemain/tim)`):
   - Pilih **Pemilik draf**: Komunitas yang dibuat (atau *Pribadi*).
   - Isi **Judul Paket** (mis. `Jelajah Blok M Demo`), **Harga Paket**: `35000`.
   - Klik **Buat draf**.
5. Tunjukkan singkat 4 tahap Studio:
   - **1. Draf & Info**: identitas, ringkasan, harga.
   - **2. Peta & Lokasi**: batas area Blok M & 6 landmark ikonik di peta.
   - **3. Aturan & Kartu**: tunjukkan `Pemain minimum per tim = 1`, durasi `10` menit, dan variasi tantangan (Pilihan Ganda di *Taman Literasi*, Isian Teks di *Blok M Plaza*, Bukti Foto di *Little Tokyo*, 2 Langkah di *Taman Ayodya*).
   - **4. Validasi & Ajukan**: klik **Periksa Validasi** (lolos 0 temuan) → klik **Ajukan untuk Tinjauan**.
6. Kembali ke Beranda Studio → klik **Panel Admin** → buka draf yang baru diajukan → klik **Terbitkan ke Katalog**.

### Tahap 2 — Player Buy Game (Arena Catalog & Checkout)
1. Di **Browser B**, buka `/catalog` (Arena).
2. Pilih edisi **`Jelajah Blok M Demo`** (harga **Rp 35.000**).
3. Klik **Beli paket · Uji pembayaran** → masuk dengan email **Pemain 1** → klik **Simulasikan pembayaran berhasil** *(atau selesaikan Midtrans Sandbox jika dikonfigurasi)*.
4. Edisi kini berstatus **Dimiliki** (sekali beli, tersimpan permanen di akun). Klik **Buat ruang** untuk membuka **Ruang Tunggu Claim the City**.

### Tahap 3 — Playing the Game (2 Tim × 1 Anggota)
1. Di **Browser B (Penyelenggara & Tim 1)**:
   - Klik **Gabung Tim** → pilih **Tim 1** → klik **Tim siap**.
   - Klik **Undang** untuk menampilkan kode ruang / menyalin tautan undangan.
2. Di **Browser C (Pemain 2)**:
   - Buka tautan undangan (atau masukkan kode ruang dari Arena → **Gabung Ruang**).
   - Isi nama pemain → pilih **Tim 2** → klik **Gabung Tim 2** → klik **Tim siap**.
3. Di **Browser B**, klik **Mulai pertandingan** — kedua layar langsung masuk ke papan permainan **Claim the City**!
4. Demonstrasikan permainan secara real-time di dalam ruangan menggunakan kontrol **Lokasi GPS simulasi (Staging)**:
   - **Tim 1**: ketuk landmark **Taman Literasi Martha Christina Tiahahu** → klik **Simulasikan tiba di sini** → klik **Mulai tantangan** → jawab pilihan ganda (`Berundak naik menghadap panggung terbuka`) → buka tab **Kartu** untuk mengambil hadiah kartu taktis!
   - **Tim 2**: ketuk **Blok M Plaza & Akses MRT** → klik **Simulasikan tiba di sini** → jawab isian `MRT`; lalu ketuk **Koridor Melawai (Little Tokyo)** → **Simulasikan tiba di sini** → unggah foto bukti untuk memamerkan tantangan foto D17.
   - *(Opsional)* Gunakan kartu taktis dari tab **Kartu** (mis. Curse / Espionage / Shield) atau **Token Kunci Permanen** di landmark yang dikuasai.
5. Saat siap berpindah ke hasil akhir tanpa menunggu jam habis:
   - Di **Browser B (Penyelenggara)**, buka menu **Lainnya** di pojok kanan atas → klik **Akhiri pertandingan (Staging)** → konfirmasi.

### Tahap 4 — Post-Game
1. Kedua browser otomatis beralih ke layar **Hasil Akhir**:
   - Tunjukkan **Pemenang** & **Klasemen akhir** (jumlah landmark dikuasai & penemuan unik).
   - Buka tab **Riwayat** untuk menunjukkan linimasa kejadian permainan privat dan **Bukti foto privat** (retensi maksimal 24 jam, tanpa EXIF, hanya untuk tim pengirim & penyelenggara).

### Tahap 5 — Creator Dashboard & Pencairan Komunitas
1. Kembali ke **Browser A**, buka `/?play=rulebook-studio` (Beranda Studio).
2. Tunjukkan kartu **Dashboard Kreator**:
   - **Total Penjualan** (`1 · 1 pembeli unik`)
   - **Bagian Kreator (85%)** (`Rp 29.750` dari Bruto `Rp 35.000`)
   - **Pertandingan Selesai** (`1 · 2 pemain`)
   - **Performa Edisi** (menampilkan statistik per edisi) & **Riwayat Penjualan**.
3. *(Jika menggunakan Komunitas)* Klik **Kelola Saldo & Pencairan** (langsung membuka tab **Saldo** komunitas) → isi form **Ajukan pencairan saldo** → kembali ke Beranda Studio → buka **Antrean Pencairan Komunitas** → klik **Tandai Ditransfer** dengan referensi transfer → saldo berpindah dari *Menunggu Transfer* ke *Sudah Dicairkan*.
