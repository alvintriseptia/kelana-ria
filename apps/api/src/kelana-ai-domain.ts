import { createHash } from "node:crypto";
import { isClaimTeamRulebook } from "@kelana-ria/contracts";
import type {
  ClaimChallengeItem,
  ClaimRulebookPack,
  ClaimTeamChallenge,
  ClaimTeamChallengeStep,
  ClaimTeamLandmarkDefinition,
  ClaimTeamRulebookPack,
  GeoCoordinate,
  GeoSnapshot,
  HideSeekRulebookPack,
  KelanaAiMode,
  KelanaAreaPreset,
  KelanaBriefField,
  KelanaCandidateItem,
  KelanaChallengeMixItem,
  KelanaChangeOperation,
  KelanaDesignPlan,
  KelanaDirectionOption,
  KelanaEditAction,
  KelanaExperienceReview,
  KelanaFieldDiff,
  KelanaFieldOrigin,
  KelanaFormatChoice,
  KelanaIntensity,
  KelanaLivingBrief,
  KelanaMobility,
  KelanaNarrativeTheme,
  KelanaOpenDecision,
  KelanaOperationAlternative,
  KelanaPlanDiffEntry,
  KelanaReviewDimension,
  KelanaReviewFinding,
  KelanaSurveyPlanItem,
  RulebookFormat,
  RulebookValidationIssue,
  StudioPoiCategory,
} from "@kelana-ria/contracts";
import { haversineMeters, isValidCoordinate, pointInPolygon } from "./seek-engine/rulebook-validator.js";
import type { AnyRulebookPack, AnyRulebookValidationResult } from "./rulebook-store.js";

export const KELANA_AREA_PRESETS: readonly KelanaAreaPreset[] = [
  {
    id: "blok-m",
    label: "Blok M, Jakarta Selatan",
    cityLabel: "Jakarta Selatan — Blok M",
    summary: "Koridor pejalan kaki, ruang publik, arsitektur lintas era, dan simpul MRT/Transjakarta.",
    startName: "Taman Literasi Martha Christina Tiahahu",
    startPoint: { latitude: -6.2442, longitude: 106.7988 },
    boundaryPolygon: [
      { latitude: -6.2345, longitude: 106.7910 },
      { latitude: -6.2345, longitude: 106.8045 },
      { latitude: -6.2485, longitude: 106.8045 },
      { latitude: -6.2485, longitude: 106.7910 },
    ],
  },
  {
    id: "kota-tua",
    label: "Kota Tua, Jakarta Barat",
    cityLabel: "Jakarta Barat — Kota Tua",
    summary: "Kawasan bersejarah, plaza terbuka, museum, dan akses Stasiun Jakarta Kota.",
    startName: "Area Plaza Stasiun Jakarta Kota",
    startPoint: { latitude: -6.1355, longitude: 106.8135 },
    boundaryPolygon: [
      { latitude: -6.1260, longitude: 106.8060 },
      { latitude: -6.1260, longitude: 106.8215 },
      { latitude: -6.1425, longitude: 106.8215 },
      { latitude: -6.1425, longitude: 106.8060 },
    ],
  },
  {
    id: "menteng-cikini",
    label: "Menteng & Cikini, Jakarta Pusat",
    cityLabel: "Jakarta Pusat — Menteng & Cikini",
    summary: "Taman kota teduh, pusat budaya, perpustakaan, dan jalur jalan kaki bersejarah.",
    startName: "Taman Suropati — sisi utara",
    startPoint: { latitude: -6.1993, longitude: 106.8326 },
    boundaryPolygon: [
      { latitude: -6.1855, longitude: 106.8215 },
      { latitude: -6.1855, longitude: 106.8460 },
      { latitude: -6.2075, longitude: 106.8460 },
      { latitude: -6.2075, longitude: 106.8215 },
    ],
  },
  {
    id: "jakarta-koridor-selatan",
    label: "Koridor Transit Jakarta Pusat–Selatan",
    cityLabel: "Jakarta — Koridor Transit",
    summary: "Bentang luas antar stasiun MRT/KRL/Transjakarta, cocok untuk format Hide & Seek.",
    startName: "Simpul Transit Dukuh Atas",
    startPoint: { latitude: -6.2008, longitude: 106.8228 },
    boundaryPolygon: [
      { latitude: -6.1750, longitude: 106.7880 },
      { latitude: -6.1750, longitude: 106.8480 },
      { latitude: -6.2560, longitude: 106.8480 },
      { latitude: -6.2560, longitude: 106.7880 },
    ],
  },
];

export const KELANA_DIRECTION_OPTIONS: readonly KelanaDirectionOption[] = [
  {
    id: "lintas-masa",
    title: "Lintas Masa",
    subtitle: "Arsitektur, jejak sejarah, dan lapisan era di kota yang sama",
    themeDirection: "Lintas Masa — sejarah arsitektur dan transformasi ruang kota",
    tone: "Hangat, reflektif, penuh rasa ingin tahu",
    suggestedFormat: "claim-the-city",
    note: "Usulan arah kreatif (bukan fakta lapangan); cocok untuk observasi detail fasad, papan nama, dan perubahan fungsi ruang.",
  },
  {
    id: "di-balik-sudut-kota",
    title: "Di Balik Sudut Kota",
    subtitle: "Detail tersembunyi, lorong publik, dan kisah kecil yang sering terlewat",
    themeDirection: "Di Balik Sudut Kota — detail kecil dan penemuan mikro di ruang publik",
    tone: "Eksploratif, playful, jeli mengamati",
    suggestedFormat: "claim-the-city",
    note: "Usulan arah kreatif; menekankan perbandingan tekstur, petunjuk arah, dan pengamatan langsung.",
  },
  {
    id: "ruang-kita",
    title: "Ruang Kita",
    subtitle: "Taman, ruang temu warga, transit, dan dinamika kehidupan bersama",
    themeDirection: "Ruang Kita — ruang publik, interaksi warga, dan akses bersama",
    tone: "Inklusif, santai, kolaboratif",
    suggestedFormat: "claim-the-city",
    note: "Usulan arah kreatif; memprioritaskan akses gratis, kenyamanan jalan kaki, dan cerita komunitas.",
  },
  {
    id: "jejak-transit",
    title: "Jejak Transit",
    subtitle: "Deduksi cepat antar simpul transportasi publik dan area pencarian",
    themeDirection: "Jejak Transit — petunjuk jarak, koridor, dan pengamatan sekitar stasiun",
    tone: "Taktis, lincah, penuh teka-teki",
    suggestedFormat: "hide-and-seek",
    note: "Usulan arah kreatif untuk permainan kejar-kejaran deduksi Hide & Seek.",
  },
];

const ALL_CATEGORIES: readonly StudioPoiCategory[] = [
  "taman",
  "monumen",
  "museum",
  "ruang_publik",
  "perpustakaan",
  "pasar",
  "ibadah",
  "kuliner_ikon",
];

export const SURVEY_DISCLAIMER =
  "Rencana survei ini hanya untuk persiapan lapangan dan tidak menandai lokasi atau tantangan sebagai terverifikasi lapangan.";

export const BANNED_UI_TOKEN_RE =
  /\b(?:Kartu Taktis|Dek Taktis|Tantangan Berani|Berani \/ Bold|Hadiah Taktis|Kutukan Komposabel|Kutukan Sabotase|Perburuan Makro|Jangkar Sembunyi|Tuan Rumah|observation_mcq|observation_input|photo_proof|timed_micro_task|call_your_shot|multi_step|sabotage_curse|drawCount|keepCount|multi-primitif)\b/i;

export const REMOTE_TRIVIA_RE =
  /\b(?:sebutkan tahun|dibangun pada tahun|kapan .* dibangun|siapa arsitek|siapa pendiri|sebutkan gaya arsitektur|apa ibukota|sejarah singkat|berapa luas|apa kepanjangan|tahun berapa|menurut wikipedia|definisi|sebutkan nama gubernur)\b/i;

const PHYSICAL_OBSERVATION_RE =
  /\b(?:amati|lihat|hitung|bandingkan|temukan|baca|foto|potret|perhatikan|cocokkan|cek|dari trotoar|area publik|fasad|papan|prasasti|tangga|gerbang|pintu|tanda|penunjuk|jalur|bangku|kanopi|tiang|dinding|plaza|lantai)\b/i;

const CONSTRAINT_LABELS: Record<string, string> = {
  tanpa_pembelian_wajib: "Tanpa pembelian wajib",
  tanpa_berlari: "Tanpa berlari (jalan kaki aman)",
  akses_publik: "Prioritas ruang publik terbuka",
  ramah_kursi_roda: "Prioritas jalur landai / aksesibel",
  aman_siang_sore: "Operasional aman siang–sore",
  gratis_masuk: "Prioritas titik masuk gratis",
};

export function cleanText(value: string, maxLen = 280): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export function normalizeName(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("id").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function slugifySafe(value: string, fallback = "kelana-ai"): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug.length >= 3 ? slug : fallback;
}

export function findAreaPreset(input: string | undefined): KelanaAreaPreset | undefined {
  if (!input?.trim()) return undefined;
  const low = input.toLocaleLowerCase("id");
  if (low === "blok-m" || /\bblok\s*m\b|melawai|taman literasi|m\s*bloc/.test(low)) {
    return KELANA_AREA_PRESETS[0];
  }
  if (low === "kota-tua" || /\bkota\s*tua\b|fatahillah|jakarta kota/.test(low)) {
    return KELANA_AREA_PRESETS[1];
  }
  if (low === "menteng-cikini" || /\bmenteng\b|\bcikini\b|suropati|\btim\b/.test(low)) {
    return KELANA_AREA_PRESETS[2];
  }
  if (low === "jakarta-koridor-selatan" || /\bdukuh atas\b|\bsudirman\b|\bkoridor\b/.test(low)) {
    return KELANA_AREA_PRESETS[3];
  }
  return KELANA_AREA_PRESETS.find((preset) => preset.id === low);
}

export function polygonCentroid(polygon: GeoCoordinate[]): GeoCoordinate {
  const valid = polygon.filter(isValidCoordinate);
  if (!valid.length) return KELANA_AREA_PRESETS[0].startPoint;
  const lat = valid.reduce((sum, p) => sum + p.latitude, 0) / valid.length;
  const lng = valid.reduce((sum, p) => sum + p.longitude, 0) / valid.length;
  const center = { latitude: Number(lat.toFixed(5)), longitude: Number(lng.toFixed(5)) };
  return pointInPolygon(center, valid) ? center : valid[0];
}

export function buildPolygonAroundCenter(center: GeoCoordinate, deltaLat = 0.0065, deltaLng = 0.0068): GeoCoordinate[] {
  return [
    { latitude: Number((center.latitude + deltaLat).toFixed(5)), longitude: Number((center.longitude - deltaLng).toFixed(5)) },
    { latitude: Number((center.latitude + deltaLat).toFixed(5)), longitude: Number((center.longitude + deltaLng).toFixed(5)) },
    { latitude: Number((center.latitude - deltaLat).toFixed(5)), longitude: Number((center.longitude + deltaLng).toFixed(5)) },
    { latitude: Number((center.latitude - deltaLat).toFixed(5)), longitude: Number((center.longitude - deltaLng).toFixed(5)) },
  ];
}

export type BriefPatchInput = {
  intent?: string;
  areaLabel?: string;
  areaPresetId?: string;
  boundaryPolygon?: GeoCoordinate[];
  startHint?: GeoCoordinate;
  format?: KelanaFormatChoice;
  themeDirection?: string;
  tone?: string;
  audience?: string;
  durationMinutes?: number;
  teamCount?: number;
  teamSizeLabel?: string;
  intensity?: KelanaIntensity;
  mobility?: KelanaMobility;
  constraints?: string[];
  directionId?: string;
  approveSuggestions?: boolean;
};

function field<T>(value: T, origin: KelanaFieldOrigin, note?: string): KelanaBriefField<T> {
  return note ? { value, origin, note } : { value, origin };
}

function extractSignalsFromText(text: string): Partial<BriefPatchInput> & { requestedStopCount?: number; wantsNoWalk?: boolean } {
  const low = text.toLocaleLowerCase("id");
  const out: Partial<BriefPatchInput> & { requestedStopCount?: number; wantsNoWalk?: boolean } = {};

  const preset = findAreaPreset(text);
  if (preset) {
    out.areaPresetId = preset.id;
    out.areaLabel = preset.label;
    out.boundaryPolygon = preset.boundaryPolygon.map((p) => ({ ...p }));
    out.startHint = { ...preset.startPoint };
  } else {
    const areaMatch = /\b(?:di|sekitar|kawasan|area)\s+([A-ZÀ-Ý][\p{L}0-9'’.-]+(?:\s+[A-ZÀ-Ý0-9][\p{L}0-9'’.-]+){0,3})/u.exec(text);
    if (areaMatch) {
      out.areaLabel = cleanText(areaMatch[1], 80);
    }
  }

  if (/\b(?:hide\s*(?:&|and|dan)?\s*seek|petak\s*umpet|kejar-kejaran|cari\s*penghindar|sembunyi)\b/i.test(low)) {
    out.format = "hide-and-seek";
  } else if (/\b(?:claim\s*the\s*city|klaim\s*kota|format\s*claim|\bclaim\b|rebut\s*landmark|eksplorasi\s*landmark)\b/i.test(low)) {
    out.format = "claim-the-city";
  }

  if (/\blintas\s*masa\b|\bsejarah\b|\barsitektur\b|\bheritage\b|\btempo\s*dulu\b|\bmasa\s*lalu\b/i.test(low)) {
    out.themeDirection = "Lintas Masa — sejarah arsitektur dan transformasi ruang kota";
    out.tone = "Hangat, reflektif, penuh rasa ingin tahu";
  } else if (/\bdi\s*balik\s*sudut\b|\bhidden\s*gem|\btersembunyi\b|\bdetail\s*kecil\b|\blorong\b/i.test(low)) {
    out.themeDirection = "Di Balik Sudut Kota — detail kecil dan penemuan mikro di ruang publik";
    out.tone = "Eksploratif, ceria, jeli mengamati";
  } else if (/\bruang\s*kita\b|\bruang\s*publik\b|\btaman\b|\bkomunitas\b|\bwarga\b/i.test(low)) {
    out.themeDirection = "Ruang Kita — ruang publik, interaksi warga, dan akses bersama";
    out.tone = "Inklusif, santai, kolaboratif";
  } else if (/\bjejak\s*transit\b|\bmrt\b|\btransjakarta\b|\bkrl\b|\bkereta\b|\btransportasi\b/i.test(low)) {
    out.themeDirection = "Jejak Transit — keterhubungan simpul transportasi dan sekitar stasiun";
    out.tone = "Lincah, observatif, terstruktur";
  } else if (/\bkuliner\b|\bpasar\b|\bkopi\b|\bjajan\b/i.test(low)) {
    out.themeDirection = "Rasa & Cerita Kota — pasar publik, sudut kuliner, dan budaya lokal";
    out.tone = "Hangat, ramah, akrab";
  } else if (/\bedukasi\b|\bbudaya\b|\bmuseum\b|\bseni\b/i.test(low)) {
    out.themeDirection = "Belajar dari Kota — observasi budaya, seni, dan ruang edukasi";
    out.tone = "Informatif, inspiratif, ramah pemula";
  }

  if (/\bmahasiswa\b|\bkampus\b|\buniversity\b/i.test(low)) out.audience = "Mahasiswa";
  else if (/\bsiswa\b|\bsma\b|\bsmp\b|\bpelajar\b|\bsekolah\b/i.test(low)) out.audience = "Pelajar / siswa";
  else if (/\bkeluarga\b|\banak\b/i.test(low)) out.audience = "Keluarga & lintas usia";
  else if (/\bkantor\b|\bouting\b|\bperusahaan\b|\brekan kerja\b/i.test(low)) out.audience = "Tim kantor / komunitas kerja";
  else if (/\bkomunitas\b|\bwarga\b|\bteman\b|\bakhir pekan\b/i.test(low)) out.audience = "Komunitas & teman akhir pekan";
  else if (/\bwisatawan\b|\bturis\b|\bpemula\b/i.test(low)) out.audience = "Pengunjung umum & pemula";

  const minMatch = /\b(\d{2,3})\s*(?:menit|mnt|min)\b/i.exec(low);
  const hourMatch = /\b(\d(?:\.\d)?)\s*(?:jam|hour)\b/i.exec(low);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    if (Number.isFinite(mins) && mins >= 15 && mins <= 480) out.durationMinutes = Math.round(mins);
  } else if (hourMatch) {
    const mins = Math.round(Number(hourMatch[1]) * 60);
    if (Number.isFinite(mins) && mins >= 30 && mins <= 480) out.durationMinutes = mins;
  }

  const teamMatch = /\b(\d{1,2})\s*(?:tim|kelompok|regu|team)\b/i.exec(low);
  if (teamMatch) {
    const count = Number(teamMatch[1]);
    if (count >= 2 && count <= 12) out.teamCount = count;
  } else if (/\bempat tim\b/i.test(low)) out.teamCount = 4;
  else if (/\btiga tim\b/i.test(low)) out.teamCount = 3;
  else if (/\bdua tim\b/i.test(low)) out.teamCount = 2;

  const teamSizeMatch = /\b(\d{1,2})\s*(?:[–-]|hingga|sampai)\s*(\d{1,2})\s*(?:pemain|orang)(?:\s*per\s*tim)?\b/i.exec(low);
  if (teamSizeMatch) {
    out.teamSizeLabel = `${teamSizeMatch[1]}–${teamSizeMatch[2]} pemain per tim`;
  }

  const stopMatch = /\b(\d{1,2})\s*(?:landmark|titik|lokasi|pos|kandidat)\b/i.exec(low);
  if (stopMatch) out.requestedStopCount = Number(stopMatch[1]);

  if (/\bsantai\b|\bpelan\b|\brelax\b/i.test(low)) out.intensity = "santai";
  else if (/\bintensif\b|\bkompetitif\b|\bcepat\b|\bmenantang\b/i.test(low)) out.intensity = "intensif";
  else if (/\bsedang\b|\bseimbang\b/i.test(low)) out.intensity = "sedang";

  if (/\bjalan\s+kaki\s+penuh\b/i.test(low)) out.mobility = "jalan_kaki";
  else if (/\bkursi roda\b|\baksesibel\b|\blandai\b|\bdisabilitas\b/i.test(low)) out.mobility = "aksesibel_ramah_kursi_roda";
  else if (/\bmrt\b|\btransjakarta\b|\bkrl\b|\btransit\b|\btransportasi\b/i.test(low)) out.mobility = "transit_dan_jalan";
  else if (/\bjalan kaki\b|\bwalking\b|\bpejalan kaki\b/i.test(low)) out.mobility = "jalan_kaki";

  if (/\btanpa berjalan\b|\btidak jalan kaki\b|\bdaring\b|\bonline saja\b/i.test(low)) {
    out.wantsNoWalk = true;
  }

  const constraints: string[] = [];
  if (/\btanpa (?:pembelian|beli|jajan|bayar) wajib\b|\btidak wajib beli\b|\bno compulsory purchase/i.test(low)) {
    constraints.push("tanpa_pembelian_wajib");
  }
  if (/\btanpa (?:berlari|lari)\b|\bjangan lari\b|\bno running/i.test(low)) {
    constraints.push("tanpa_berlari");
  }
  if (/\bakses publik\b|\bruang publik\b|\bterbuka\b/i.test(low)) {
    constraints.push("akses_publik");
  }
  if (/\bkursi roda\b|\baksesibel\b|\blandai\b/i.test(low)) {
    constraints.push("ramah_kursi_roda");
  }
  if (/\bgratis\b|\btanpa tiket\b/i.test(low)) {
    constraints.push("gratis_masuk");
  }
  if (/\bsiang\b|\bsore\b|\bpagi\b/i.test(low)) {
    constraints.push("aman_siang_sore");
  }
  if (constraints.length) out.constraints = constraints;

  return out;
}

export function detectBriefConflicts(
  brief: KelanaLivingBrief,
  rawNote?: string,
  requestedStopCount?: number,
  wantsNoWalk?: boolean,
): string[] {
  const conflicts: string[] = [];
  const low = (rawNote ?? "").toLocaleLowerCase("id");
  const stopCount = requestedStopCount ?? (() => {
    const m = /\b(\d{1,2})\s*(?:landmark|titik|lokasi|pos|kandidat)\b/i.exec(brief.intent.value);
    return m ? Number(m[1]) : undefined;
  })();
  if (stopCount !== undefined && brief.durationMinutes.value > 0 && stopCount * 8 > brief.durationMinutes.value * 1.4) {
    conflicts.push(
      `Target ${stopCount} titik cukup padat untuk durasi ${brief.durationMinutes.value} menit (estimasi kasar ${Math.round(stopCount * 8)} menit). Pertimbangkan durasi lebih panjang atau fokus 6–8 titik awal.`,
    );
  }
  if (brief.durationMinutes.value < 45 && brief.intensity.value === "santai" && brief.teamCount.value >= 4) {
    conflicts.push(
      `Durasi ${brief.durationMinutes.value} menit dengan ${brief.teamCount.value} tim bertempo santai memberi ruang sangat sempit. Pertimbangkan 60–90 menit atau 2–3 tim.`,
    );
  }
  if (brief.format.value === "hide-and-seek" && brief.mobility.value === "jalan_kaki" && /\bblok m\b/i.test(brief.areaLabel.value)) {
    conflicts.push(
      "Hide & Seek biasanya optimal di koridor transit dengan beberapa stasiun aktif. Untuk eksplorasi jalan kaki di satu kawasan seperti Blok M, Claim the City (tim) lebih sesuai — atau perluas area transit.",
    );
  }
  if (wantsNoWalk || /\btanpa berjalan\b|\btidak jalan kaki\b/i.test(low)) {
    conflicts.push(
      "Kelana Ria dirancang untuk eksplorasi kota nyata (atau uji coba tabletop/sandbox sebelum turun lapangan). Jika akses gerak terbatas, pilih mobilitas ramah kursi roda dengan radius rapat.",
    );
  }
  if (brief.teamCount.value > 6) {
    conflicts.push(
      `Jumlah ${brief.teamCount.value} tim berpotensi menimbulkan antrean di titik publik sempit. Disarankan 2–4 tim per sesi atau menyiapkan lebih banyak kandidat landmark.`,
    );
  }
  return conflicts;
}

export function buildOpenDecisions(brief: KelanaLivingBrief): KelanaOpenDecision[] {
  const decisions: KelanaOpenDecision[] = [];
  if (brief.areaLabel.origin === "undecided" || !brief.areaLabel.value.trim()) {
    decisions.push({
      id: "pick-area",
      field: "areaLabel",
      question: "Kawasan mana yang ingin kamu jadikan arena eksplorasi?",
      consequentialReason: "Menentukan batas peta, kandidat lokasi sumber peta, dan titik mulai.",
      options: KELANA_AREA_PRESETS.slice(0, 3).map((preset) => ({
        label: preset.label,
        value: preset.id,
        description: preset.summary,
      })),
    });
  }
  if (brief.themeDirection.origin === "undecided" || !brief.themeDirection.value.trim()) {
    decisions.push({
      id: "pick-theme",
      field: "themeDirection",
      question: "Apa yang paling ingin kamu buat pemain temukan di kawasan ini?",
      consequentialReason: "Membentuk tema non-linear dan gaya tantangan observasi (bukan trivia umum).",
      options: KELANA_DIRECTION_OPTIONS.slice(0, 3).map((dir) => ({
        label: dir.title,
        value: dir.id,
        description: dir.subtitle,
      })),
    });
  }
  if (brief.format.value === "undecided" || brief.format.origin === "undecided") {
    decisions.push({
      id: "pick-format",
      field: "format",
      question: "Format permainan mana yang paling cocok untuk pengalaman ini?",
      consequentialReason: "Menentukan aturan resmi yang dipakai: landmark tim (Claim) atau deduksi stasiun (Hide & Seek).",
      options: [
        {
          label: "Claim the City (Tim · direkomendasikan untuk jalan kaki)",
          value: "claim-the-city",
          description: "Tim mengunjungi landmark terbuka tanpa zona, menyelesaikan observasi, dan mengklaim titik.",
        },
        {
          label: "Hide & Seek (Transit & deduksi)",
          value: "hide-and-seek",
          description: "Pencari memakai petunjuk radar, jarak, foto, dan simpul transit untuk melacak lokasi.",
        },
      ],
    });
  }
  if (decisions.length < 3 && brief.durationMinutes.origin === "undecided") {
    decisions.push({
      id: "pick-duration",
      field: "durationMinutes",
      question: "Berapa lama sesi ideal dan jumlah timnya?",
      consequentialReason: "Menentukan target kandidat lokasi dan perkiraan kapasitas rute.",
      options: [
        { label: "60 menit · 2 tim (ringkas)", value: "60:2", description: "Cocok untuk kelas, pemula, atau kumpul singkat." },
        { label: "90 menit · 3 tim (seimbang)", value: "90:3", description: "Nyaman untuk komunitas akhir pekan." },
        { label: "120 menit · 4 tim (eksplorasi penuh)", value: "120:4", description: "Ideal untuk jelajah kawasan berlapis seperti Blok M." },
      ],
    });
  }
  return decisions.slice(0, 3);
}

function extractGuideProseSignals(guideText: string | undefined) {
  if (!guideText?.trim()) return {};
  const prose = guideText
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !/^#{1,6}\s+/.test(line) &&
        !/^(?:[-*+•●▪◦–—]\s+|\[[ xX]\]\s+)/.test(line) &&
        !/^(?:(?:stop|titik|pemberhentian|stasiun\s+ke)\s*#?\d{1,3}\s*[:.)–—-]?\s+|\d{1,3}[.)]\s+)/i.test(line),
    )
    .join(" ");
  const snippet = cleanText(prose, 4_000);
  return snippet.length >= 20 ? extractSignalsFromText(snippet) : {};
}

export function createInitialLivingBrief(input: {
  prompt: string;
  areaLabel?: string;
  areaPresetId?: string;
  boundaryPolygon?: GeoCoordinate[];
  startHint?: GeoCoordinate;
  format?: KelanaFormatChoice;
  guideDocIds?: string[];
  guideText?: string;
}): KelanaLivingBrief {
  const cleanedPrompt = cleanText(input.prompt, 1_200);
  const promptSignals = extractSignalsFromText(cleanedPrompt);
  const guideSignals = extractGuideProseSignals(input.guideText);
  const mergedConstraints = [...new Set([...(guideSignals.constraints ?? []), ...(promptSignals.constraints ?? [])])];
  const signals: ReturnType<typeof extractSignalsFromText> = {
    ...guideSignals,
    ...promptSignals,
    ...(mergedConstraints.length ? { constraints: mergedConstraints } : {}),
  };
  const explicitPreset = findAreaPreset(input.areaPresetId || input.areaLabel);
  const chosenPreset = explicitPreset ?? findAreaPreset(signals.areaPresetId);
  const explicitArea = input.areaLabel ? cleanText(input.areaLabel, 80) : undefined;
  const resolvedArea = explicitPreset?.label ?? explicitArea ?? signals.areaLabel ?? "";
  const hasArea = Boolean(resolvedArea);

  const explicitFormat = input.format && input.format !== "undecided" ? input.format : undefined;
  const inferredFormat: KelanaFormatChoice =
    explicitFormat ??
    signals.format ??
    (/\btransit\b|\bmrt\b|\bkrl\b|\btransjakarta\b/i.test(cleanedPrompt) && !/\btim\b|\blandmark\b|\bmahasiswa\b|\bsejarah\b/i.test(cleanedPrompt)
      ? "hide-and-seek"
      : "claim-the-city");
  const formatOrigin: KelanaFieldOrigin = explicitFormat || signals.format ? "creator" : "suggested";

  const hasValidPoly =
    Array.isArray(input.boundaryPolygon) &&
    input.boundaryPolygon.length >= 3 &&
    input.boundaryPolygon.every(isValidCoordinate);

  const boundaryPolygon = hasValidPoly
    ? input.boundaryPolygon!.map((p) => ({ latitude: p.latitude, longitude: p.longitude }))
    : chosenPreset?.boundaryPolygon.map((p) => ({ ...p }));
  const startHint =
    input.startHint && isValidCoordinate(input.startHint)
      ? { latitude: input.startHint.latitude, longitude: input.startHint.longitude }
      : chosenPreset
        ? { ...chosenPreset.startPoint }
        : boundaryPolygon
          ? polygonCentroid(boundaryPolygon)
          : undefined;

  const brief: KelanaLivingBrief = {
    briefRevision: 1,
    intent: field(cleanedPrompt || "Eksplorasi ruang kota yang ramah pemula", cleanedPrompt ? "creator" : "undecided"),
    areaLabel: field(
      resolvedArea,
      explicitArea || explicitPreset || signals.areaLabel ? "creator" : "undecided",
      !hasArea ? "Pilih preset kawasan atau tulis nama area yang ingin dijelajahi." : undefined,
    ),
    ...(chosenPreset ? { areaPresetId: chosenPreset.id } : {}),
    ...(boundaryPolygon ? { boundaryPolygon } : {}),
    ...(startHint ? { startHint } : {}),
    format: field(
      inferredFormat,
      formatOrigin,
      formatOrigin === "suggested"
        ? inferredFormat === "hide-and-seek"
          ? "Disarankan karena fokus transit; kamu bisa menggantinya sebelum menyetujui rencana."
          : "Disarankan untuk eksplorasi landmark berbasis tim; bisa diubah kapan saja."
        : undefined,
    ),
    themeDirection: signals.themeDirection
      ? field(signals.themeDirection, "creator")
      : field("", "undecided", "Pilih salah satu arah cerita atau tulis fokus penemuan sendiri."),
    tone: signals.tone
      ? field(signals.tone, "suggested")
      : field("Hangat, observatif, dan mudah dipahami", "suggested"),
    audience: signals.audience
      ? field(signals.audience, "creator")
      : field("Peserta umum / komunitas pemula", "suggested"),
    durationMinutes: signals.durationMinutes
      ? field(signals.durationMinutes, "creator")
      : field(120, signals.themeDirection && signals.audience ? "suggested" : "undecided"),
    teamCount: signals.teamCount
      ? field(signals.teamCount, "creator")
      : field(inferredFormat === "hide-and-seek" ? 2 : 4, "suggested"),
    teamSizeLabel: signals.teamSizeLabel
      ? field(signals.teamSizeLabel, "creator")
      : field(inferredFormat === "hide-and-seek" ? "1–2 pemain per peran" : "2–4 orang per tim", "suggested"),
    intensity: signals.intensity ? field(signals.intensity, "creator") : field("sedang", "suggested"),
    mobility: signals.mobility ? field(signals.mobility, "creator") : field("jalan_kaki", "suggested"),
    constraints: signals.constraints?.length
      ? field([...new Set(signals.constraints)], "creator")
      : field(["akses_publik", "tanpa_pembelian_wajib", "tanpa_berlari"], "suggested", "Usulan standar keamanan ruang publik."),
    guideDocIds: [...new Set(input.guideDocIds ?? [])].slice(0, 5),
    openDecisions: [],
    conflicts: [],
    readyForPlan: false,
    directions: [...KELANA_DIRECTION_OPTIONS],
  };

  brief.openDecisions = buildOpenDecisions(brief);
  brief.conflicts = detectBriefConflicts(brief, cleanedPrompt, signals.requestedStopCount, signals.wantsNoWalk);
  brief.readyForPlan = Boolean(
    brief.areaLabel.value.trim() &&
      brief.themeDirection.value.trim() &&
      brief.format.value !== "undecided",
  );
  return brief;
}

export function mergeLivingBrief(
  current: KelanaLivingBrief,
  message?: string,
  patch?: BriefPatchInput,
): { brief: KelanaLivingBrief; changedFields: string[]; materialChange: boolean } {
  const next: KelanaLivingBrief = structuredClone(current);
  const changedFields: string[] = [];
  let materialChange = false;

  const setCreator = <K extends keyof KelanaLivingBrief>(
    key: K,
    val: KelanaLivingBrief[K] extends KelanaBriefField<infer T> ? T : never,
    material = true,
  ) => {
    const prevField = next[key] as KelanaBriefField<unknown>;
    if (JSON.stringify(prevField.value) !== JSON.stringify(val) || prevField.origin !== "creator") {
      (next[key] as KelanaBriefField<unknown>) = { value: val, origin: "creator" };
      changedFields.push(String(key));
      if (material) materialChange = true;
    }
  };

  let requestedStopCount: number | undefined;
  let wantsNoWalk: boolean | undefined;

  if (message?.trim()) {
    const cleaned = cleanText(message, 1_200);
    const sig = extractSignalsFromText(cleaned);
    requestedStopCount = sig.requestedStopCount;
    wantsNoWalk = sig.wantsNoWalk;
    if (sig.areaLabel) {
      setCreator("areaLabel", sig.areaLabel, true);
      if (sig.areaPresetId) next.areaPresetId = sig.areaPresetId;
      if (sig.boundaryPolygon) next.boundaryPolygon = sig.boundaryPolygon;
      if (sig.startHint) next.startHint = sig.startHint;
    }
    if (sig.format) setCreator("format", sig.format, true);
    if (sig.themeDirection) setCreator("themeDirection", sig.themeDirection, true);
    if (sig.tone && next.tone.origin !== "creator") {
      next.tone = { value: sig.tone, origin: "suggested" };
      changedFields.push("tone");
    }
    if (sig.audience) setCreator("audience", sig.audience, true);
    if (sig.durationMinutes !== undefined) setCreator("durationMinutes", sig.durationMinutes, true);
    if (sig.teamCount !== undefined) setCreator("teamCount", sig.teamCount, true);
    if (sig.intensity) setCreator("intensity", sig.intensity, false);
    if (sig.mobility) setCreator("mobility", sig.mobility, true);
    if (sig.constraints?.length) {
      const merged = [...new Set([...next.constraints.value, ...sig.constraints])];
      setCreator("constraints", merged, false);
    }
    if (!changedFields.length && cleaned.length >= 6) {
      // Preserve existing creator values; capture nuance into intent or theme if still undecided.
      if (next.themeDirection.origin === "undecided" || !next.themeDirection.value) {
        setCreator("themeDirection", cleaned.slice(0, 140), true);
      } else {
        next.intent = {
          value: cleanText(`${next.intent.value}. Catatan: ${cleaned}`, 600),
          origin: "creator",
        };
        changedFields.push("intent");
      }
    }
  }

  if (patch) {
    if (patch.directionId) {
      const dir = KELANA_DIRECTION_OPTIONS.find((item) => item.id === patch.directionId);
      if (dir) {
        setCreator("themeDirection", dir.themeDirection, true);
        if (next.tone.origin !== "creator") next.tone = { value: dir.tone, origin: "suggested" };
        if (next.format.origin !== "creator") {
          next.format = { value: dir.suggestedFormat, origin: "suggested", note: `Selaras dengan arah ${dir.title}.` };
          materialChange = true;
        }
      }
    }
    if (typeof patch.intent === "string" && patch.intent.trim()) setCreator("intent", cleanText(patch.intent, 600), false);
    if (patch.areaPresetId) {
      const preset = findAreaPreset(patch.areaPresetId);
      if (preset) {
        setCreator("areaLabel", preset.label, true);
        next.areaPresetId = preset.id;
        next.boundaryPolygon = preset.boundaryPolygon.map((p) => ({ ...p }));
        next.startHint = { ...preset.startPoint };
      }
    } else if (typeof patch.areaLabel === "string" && patch.areaLabel.trim()) {
      const matched = findAreaPreset(patch.areaLabel);
      setCreator("areaLabel", cleanText(patch.areaLabel, 80), true);
      if (matched) {
        next.areaPresetId = matched.id;
        if (!patch.boundaryPolygon) next.boundaryPolygon = matched.boundaryPolygon.map((p) => ({ ...p }));
        if (!patch.startHint) next.startHint = { ...matched.startPoint };
      }
    }
    if (Array.isArray(patch.boundaryPolygon) && patch.boundaryPolygon.length >= 3 && patch.boundaryPolygon.every(isValidCoordinate)) {
      next.boundaryPolygon = patch.boundaryPolygon.map((p) => ({ latitude: p.latitude, longitude: p.longitude }));
      next.startHint = patch.startHint && isValidCoordinate(patch.startHint)
        ? { ...patch.startHint }
        : polygonCentroid(next.boundaryPolygon);
      changedFields.push("boundaryPolygon");
      materialChange = true;
    } else if (patch.startHint && isValidCoordinate(patch.startHint)) {
      next.startHint = { ...patch.startHint };
      changedFields.push("startHint");
    }
    if (patch.format && (patch.format === "undecided" || patch.format === "claim-the-city" || patch.format === "hide-and-seek")) {
      setCreator("format", patch.format, true);
    }
    if (typeof patch.themeDirection === "string") {
      const val = cleanText(patch.themeDirection, 160);
      if (val) setCreator("themeDirection", val, true);
    }
    if (typeof patch.tone === "string" && patch.tone.trim()) setCreator("tone", cleanText(patch.tone, 120), false);
    if (typeof patch.audience === "string" && patch.audience.trim()) setCreator("audience", cleanText(patch.audience, 100), true);
    if (typeof patch.durationMinutes === "number" && Number.isFinite(patch.durationMinutes) && patch.durationMinutes >= 15 && patch.durationMinutes <= 480) {
      setCreator("durationMinutes", Math.round(patch.durationMinutes), true);
    }
    if (typeof patch.teamCount === "number" && Number.isSafeInteger(patch.teamCount) && patch.teamCount >= 2 && patch.teamCount <= 12) {
      setCreator("teamCount", patch.teamCount, true);
    }
    if (typeof patch.teamSizeLabel === "string" && patch.teamSizeLabel.trim()) {
      setCreator("teamSizeLabel", cleanText(patch.teamSizeLabel, 60), false);
    }
    if (patch.intensity === "santai" || patch.intensity === "sedang" || patch.intensity === "intensif") {
      setCreator("intensity", patch.intensity, false);
    }
    if (patch.mobility === "jalan_kaki" || patch.mobility === "transit_dan_jalan" || patch.mobility === "aksesibel_ramah_kursi_roda") {
      setCreator("mobility", patch.mobility, true);
    }
    if (Array.isArray(patch.constraints)) {
      const safe = patch.constraints
        .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
        .map((c) => cleanText(c, 60))
        .slice(0, 8);
      setCreator("constraints", [...new Set(safe)], false);
    }
    if (patch.approveSuggestions) {
      for (const key of ["format", "audience", "durationMinutes", "teamCount", "tone", "intensity", "mobility", "constraints"] as const) {
        if (next[key].origin === "suggested") {
          next[key] = { ...next[key], origin: "approved" } as never;
        }
      }
      changedFields.push("approveSuggestions");
    }
  }

  next.briefRevision = changedFields.length > 0 ? current.briefRevision + 1 : current.briefRevision;
  next.openDecisions = buildOpenDecisions(next);
  next.conflicts = detectBriefConflicts(next, message, requestedStopCount, wantsNoWalk);
  next.readyForPlan = Boolean(
    next.areaLabel.value.trim() &&
      next.themeDirection.value.trim() &&
      next.format.value !== "undecided",
  );
  return { brief: next, changedFields, materialChange };
}

export function applyGuideSignalsToBrief(current: KelanaLivingBrief, guideText: string): KelanaLivingBrief {
  const sig = extractGuideProseSignals(guideText);
  const next: KelanaLivingBrief = structuredClone(current);
  const fill = <K extends keyof KelanaLivingBrief>(
    key: K,
    val: (KelanaLivingBrief[K] extends KelanaBriefField<infer T> ? T : never) | undefined,
  ) => {
    if (val === undefined) return;
    const prev = next[key] as KelanaBriefField<unknown>;
    if (prev.origin !== "creator" && prev.origin !== "approved") {
      (next[key] as KelanaBriefField<unknown>) = { value: val, origin: "creator" };
    }
  };
  if (sig.areaLabel && next.areaLabel.origin !== "creator" && next.areaLabel.origin !== "approved") {
    next.areaLabel = { value: sig.areaLabel, origin: "creator" };
    if (sig.areaPresetId) next.areaPresetId = sig.areaPresetId;
    if (sig.boundaryPolygon) next.boundaryPolygon = sig.boundaryPolygon;
    if (sig.startHint) next.startHint = sig.startHint;
  }
  fill("format", sig.format);
  fill("themeDirection", sig.themeDirection);
  if (sig.tone && next.tone.origin !== "creator" && next.tone.origin !== "approved") {
    next.tone = { value: sig.tone, origin: "suggested" };
  }
  fill("audience", sig.audience);
  fill("durationMinutes", sig.durationMinutes);
  fill("teamCount", sig.teamCount);
  fill("teamSizeLabel", sig.teamSizeLabel);
  fill("intensity", sig.intensity);
  fill("mobility", sig.mobility);
  if (sig.constraints?.length && next.constraints.origin !== "creator" && next.constraints.origin !== "approved") {
    next.constraints = { value: [...new Set([...next.constraints.value, ...sig.constraints])], origin: "creator" };
  }
  next.openDecisions = buildOpenDecisions(next);
  next.conflicts = detectBriefConflicts(next, undefined, sig.requestedStopCount, sig.wantsNoWalk);
  next.readyForPlan = Boolean(
    next.areaLabel.value.trim() &&
      next.themeDirection.value.trim() &&
      next.format.value !== "undecided",
  );
  return next;
}

export function buildAdaptiveBriefReply(
  brief: KelanaLivingBrief,
  hasGuideDocs: boolean,
  guidePlaceNames: readonly string[] = [],
): string {
  const parts: string[] = [];
  if (brief.readyForPlan) {
    const fmtLabel = brief.format.value === "hide-and-seek" ? "Hide & Seek" : "Claim the City (tim, tanpa zona)";
    parts.push(
      `Brief sudah cukup lengkap untuk ${brief.areaLabel.value} (${fmtLabel}, ${brief.durationMinutes.value} menit, ${brief.teamCount.value} tim, ${brief.audience.value}).`,
    );
    parts.push("Kamu bisa langsung menyusun Rencana Desain atau menyunting detail mana saja di Living Brief.");
  } else {
    const known: string[] = [];
    if (brief.areaLabel.value) known.push(`area ${brief.areaLabel.value}`);
    if (brief.audience.origin === "creator") known.push(`peserta ${brief.audience.value}`);
    if (brief.themeDirection.value) known.push(`tema ${brief.themeDirection.value.split("—")[0].trim()}`);
    if (brief.durationMinutes.origin === "creator") known.push(`${brief.durationMinutes.value} menit`);
    parts.push(
      known.length
        ? `Saya mencatat ${known.join(", ")}.`
        : "Ceritakan sedikit lagi agar rencana desain lebih tajam dan membumi.",
    );
    const first = brief.openDecisions[0];
    if (first) {
      parts.push(`Pertanyaan utama: ${first.question}`);
    }
  }
  if (brief.conflicts.length) {
    parts.push(`Catatan benturan: ${brief.conflicts[0]}`);
  }
  if (hasGuideDocs && guidePlaceNames.length > 0) {
    const preview = guidePlaceNames.slice(0, 5).join(", ");
    const more = guidePlaceNames.length > 5 ? `, dan ${guidePlaceNames.length - 5} lainnya` : "";
    parts.push(`Terbaca ${guidePlaceNames.length} kandidat titik dari panduan (${preview}${more}); penempatan pin ke peta dilakukan pada tahap Bangun Draf.`);
  }
  if (hasGuideDocs) {
    parts.push("Data sensitif pada panduan (email, tautan, koordinat, kunci jawaban, dan token) disensor lokal di server sebelum ringkasannya dipakai Kelana AI.");
  }
  return parts.join(" ");
}

function selectCategoriesForBrief(brief: KelanaLivingBrief): StudioPoiCategory[] {
  const low = `${brief.intent.value} ${brief.themeDirection.value}`.toLocaleLowerCase("id");
  const out: StudioPoiCategory[] = [];
  if (/sejarah|arsitektur|lintas masa|heritage|monumen|museum/.test(low)) {
    out.push("monumen", "museum", "ruang_publik", "ibadah");
  }
  if (/taman|ruang kita|ruang publik|komunitas|santai/.test(low)) {
    out.push("taman", "ruang_publik", "perpustakaan");
  }
  if (/kuliner|pasar|kopi|hidden|sudut/.test(low)) {
    out.push("pasar", "kuliner_ikon", "ruang_publik", "taman");
  }
  if (/edukasi|buku|literasi|pelajar|mahasiswa/.test(low)) {
    out.push("perpustakaan", "museum", "taman", "monumen");
  }
  for (const cat of ALL_CATEGORIES) {
    if (!out.includes(cat)) out.push(cat);
  }
  return out.slice(0, 6);
}

function buildNarrativeThemes(brief: KelanaLivingBrief, format: RulebookFormat): KelanaNarrativeTheme[] {
  const note =
    format === "claim-the-city"
      ? "Tema narasi non-linear — bukan zona peta dan bukan bab berurutan; setiap landmark berdiri bebas."
      : "Tema petunjuk atmosfer — melengkapi buku pertanyaan Hide & Seek tanpa mengubah aturan inti.";
  const low = `${brief.themeDirection.value} ${brief.intent.value}`.toLocaleLowerCase("id");
  if (/lintas masa|sejarah|arsitektur|heritage/.test(low)) {
    return [
      { id: "jejak-masa-lalu", name: "Jejak Masa Lalu", description: "Fasad bangunan, penanda era, dan jejak fungsi lama yang masih terlihat dari ruang publik.", nonZoneNote: note },
      { id: "kota-yang-bergerak", name: "Kota yang Bergerak", description: "Simpul pejalan kaki, jembatan integrasi, dan penunjuk arah transportasi publik.", nonZoneNote: note },
      { id: "ruang-kita", name: "Ruang Kita", description: "Taman, plaza terbuka, dan titik kumpul warga lintas generasi.", nonZoneNote: note },
    ];
  }
  if (/sudut|hidden|tersembunyi/.test(low)) {
    return [
      { id: "detail-terlewat", name: "Detail yang Terlewat", description: "Ornamen kecil, pola lantai, dan papan informasi yang jarang diperhatikan.", nonZoneNote: note },
      { id: "kontras-ruang", name: "Kontras Ruang", description: "Pertemuan ruang lama dan baru, sudut tenang di sebelah koridor ramai.", nonZoneNote: note },
      { id: "titik-jeda", name: "Titik Jeda Warga", description: "Area duduk umum, ruang baca, dan sudut ramah pejalan kaki.", nonZoneNote: note },
    ];
  }
  if (/transit|mrt|krl|transjakarta/.test(low)) {
    return [
      { id: "simpul-gerak", name: "Simpul Gerak", description: "Pintu akses, papan rute, dan pertemuan moda transportasi.", nonZoneNote: note },
      { id: "penanda-sekitar", name: "Penanda Sekitar Stasiun", description: "Bangunan publik, taman, dan ikon jalan kaki di radius stasiun.", nonZoneNote: note },
      { id: "koridor-kota", name: "Koridor Kota", description: "Keterhubungan antar area melalui jalur aman pejalan kaki.", nonZoneNote: note },
    ];
  }
  return [
    { id: "wajah-kawasan", name: "Wajah Kawasan", description: "Identitas visual utama kawasan yang mudah dikenali di ruang terbuka.", nonZoneNote: note },
    { id: "interaksi-ruang", name: "Interaksi & Ruang Publik", description: "Taman, pasar, dan ruang temu warga yang bebas diakses.", nonZoneNote: note },
    { id: "cerita-kecil", name: "Cerita Kecil di Sekitar", description: "Penemuan detail lokal yang memicu percakapan antar pemain.", nonZoneNote: note },
  ];
}

export type PlanPatchInput = {
  title?: string;
  subtitle?: string;
  format?: RulebookFormat;
  objectiveSummary?: string;
  emotionalIntent?: string;
  targetCandidateCount?: number;
  initialBatchTarget?: number;
  durationMinutes?: number;
  teamCount?: number;
  themes?: Array<{ id?: string; name: string; description: string }>;
};

export function hashApprovedPlan(plan: KelanaDesignPlan): string {
  const canonical = {
    planVersion: plan.planVersion,
    briefRevision: plan.briefRevision,
    ruleset: plan.ruleset,
    format: plan.format,
    title: plan.title,
    subtitle: plan.subtitle,
    experienceObjective: plan.experienceObjective,
    narrativeThemes: plan.narrativeThemes,
    spatialStrategy: plan.spatialStrategy,
    gameplayComposition: plan.gameplayComposition,
    pacingAssumptions: plan.pacingAssumptions,
    feasibilityEvidence: plan.feasibilityEvidence,
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function diffDesignPlans(prev: KelanaDesignPlan | undefined, next: KelanaDesignPlan): KelanaPlanDiffEntry[] {
  if (!prev) return [];
  const diffs: KelanaPlanDiffEntry[] = [];
  const push = (section: string, label: string, before: string, after: string) => {
    if (before !== after) diffs.push({ section, label, before, after });
  };
  push("Identitas", "Judul rencana", prev.title, next.title);
  push("Identitas", "Format & aturan", `${prev.format} (${prev.ruleset})`, `${next.format} (${next.ruleset})`);
  push("Tujuan", "Ringkasan pengalaman", prev.experienceObjective.summary, next.experienceObjective.summary);
  push("Tujuan", "Nuansa emosi", prev.experienceObjective.emotionalIntent, next.experienceObjective.emotionalIntent);
  push(
    "Tema",
    "Tema non-linear",
    prev.narrativeThemes.map((t) => t.name).join(", "),
    next.narrativeThemes.map((t) => t.name).join(", "),
  );
  push("Spasial", "Area", prev.spatialStrategy.areaLabel, next.spatialStrategy.areaLabel);
  push(
    "Spasial",
    "Target kandidat / batch awal",
    `${prev.spatialStrategy.targetCandidateCount} / ${prev.spatialStrategy.initialBatchTarget}`,
    `${next.spatialStrategy.targetCandidateCount} / ${next.spatialStrategy.initialBatchTarget}`,
  );
  push(
    "Pacing",
    "Durasi & jumlah tim",
    `${prev.pacingAssumptions.durationMinutes} mnt · ${prev.pacingAssumptions.teamCount} tim`,
    `${next.pacingAssumptions.durationMinutes} mnt · ${next.pacingAssumptions.teamCount} tim`,
  );
  return diffs;
}

export function buildDesignPlan(input: {
  brief: KelanaLivingBrief;
  previous?: KelanaDesignPlan;
  patch?: PlanPatchInput;
  instruction?: string;
  guideDocCount: number;
  nowIso: string;
  mode: KelanaAiMode;
  fallbackReason?: string;
  privateGuideLocalOnly: boolean;
  aiOverlay?: { title?: string; subtitle?: string; objectiveSummary?: string; emotionalIntent?: string };
}): KelanaDesignPlan {
  const { brief, previous, patch, instruction, guideDocCount, nowIso, mode, fallbackReason, privateGuideLocalOnly, aiOverlay } = input;
  const format: RulebookFormat =
    patch?.format ??
    (instruction && /\bhide\s*(?:&|and)?\s*seek\b/i.test(instruction)
      ? "hide-and-seek"
      : instruction && /\bclaim\b/i.test(instruction)
        ? "claim-the-city"
        : brief.format.value === "hide-and-seek"
          ? "hide-and-seek"
          : "claim-the-city");

  const ruleset = format === "claim-the-city" ? "claim-city-rulebook-v2" : "hide-seek-rulebook-v1";
  const preset = findAreaPreset(brief.areaPresetId || brief.areaLabel.value) ?? KELANA_AREA_PRESETS[0];
  const areaLabel = brief.areaLabel.value.trim() || preset.label;
  const boundaryPolygon =
    brief.boundaryPolygon && brief.boundaryPolygon.length >= 3
      ? brief.boundaryPolygon.map((p) => ({ ...p }))
      : preset.boundaryPolygon.map((p) => ({ ...p }));
  const startPoint =
    brief.startHint && isValidCoordinate(brief.startHint) && pointInPolygon(brief.startHint, boundaryPolygon)
      ? { ...brief.startHint }
      : pointInPolygon(preset.startPoint, boundaryPolygon)
        ? { ...preset.startPoint }
        : polygonCentroid(boundaryPolygon);

  const areaShort = areaLabel.split(",")[0].trim() || "Kota";
  const themeLead = brief.themeDirection.value
    ? brief.themeDirection.value.split("—")[0].trim()
    : format === "hide-and-seek"
      ? "Jejak Transit"
      : "Lintas Masa";

  let durationMinutes = patch?.durationMinutes ?? brief.durationMinutes.value ?? 120;
  let teamCount = patch?.teamCount ?? brief.teamCount.value ?? (format === "hide-and-seek" ? 2 : 4);
  if (instruction) {
    const durM = /\b(\d{2,3})\s*(?:menit|mnt)\b/i.exec(instruction);
    if (durM) {
      const parsed = Number(durM[1]);
      if (parsed >= 20 && parsed <= 480) durationMinutes = parsed;
    }
    const tmM = /\b(\d{1,2})\s*(?:tim|kelompok)\b/i.exec(instruction);
    if (tmM) {
      const parsed = Number(tmM[1]);
      if (parsed >= 2 && parsed <= 8) teamCount = parsed;
    }
  }
  durationMinutes = Math.max(20, Math.min(480, Math.round(durationMinutes)));
  teamCount = Math.max(2, Math.min(format === "hide-and-seek" ? 2 : 8, Math.round(teamCount)));

  const defaultTarget = format === "claim-the-city" ? Math.max(6, Math.min(16, Math.round(durationMinutes / 8))) : 10;
  let targetCandidateCount = patch?.targetCandidateCount ?? previous?.spatialStrategy.targetCandidateCount ?? defaultTarget;
  if (instruction) {
    const candM = /\b(\d{1,2})\s*(?:landmark|kandidat|titik|lokasi)\b/i.exec(instruction);
    if (candM) {
      const n = Number(candM[1]);
      if (n >= 3 && n <= 24) targetCandidateCount = n;
    }
  }
  targetCandidateCount = Math.max(3, Math.min(24, Math.round(targetCandidateCount)));
  const initialBatchTarget = Math.max(
    3,
    Math.min(targetCandidateCount, patch?.initialBatchTarget ?? Math.min(8, targetCandidateCount)),
  );

  const rawTitle = cleanText(
    patch?.title ??
      aiOverlay?.title ??
      previous?.title ??
      (themeLead.toLowerCase().includes(areaShort.toLowerCase()) ? themeLead : `${themeLead}: ${areaShort}`),
    80,
  );
  const title = BANNED_UI_TOKEN_RE.test(rawTitle) ? `Jelajah ${areaShort}` : rawTitle;
  const subtitle = cleanText(
    patch?.subtitle ??
      aiOverlay?.subtitle ??
      previous?.subtitle ??
      (format === "claim-the-city"
        ? "Kota yang sama, cerita yang berbeda — eksplorasi tim berbasis observasi nyata."
        : "Deduksi cepat antar simpul transit dan pengamatan di sekitar stasiun."),
    140,
  );

  const themes: KelanaNarrativeTheme[] = patch?.themes?.length
    ? patch.themes.slice(0, 4).map((t, i) => ({
        id: slugifySafe(t.id || t.name, `tema-${i + 1}`),
        name: cleanText(t.name, 60),
        description: cleanText(t.description, 180),
        nonZoneNote:
          format === "claim-the-city"
            ? "Tema narasi non-linear — bukan zona peta dan bukan bab berurutan."
            : "Tema panduan atmosfer Hide & Seek.",
      }))
    : previous && previous.format === format && !instruction?.match(/tema|ganti arah/i)
      ? structuredClone(previous.narrativeThemes)
      : buildNarrativeThemes(brief, format);

  const stopMins = brief.intensity.value === "santai" ? 7 : brief.intensity.value === "intensif" ? 4 : 6;
  const walkMins = format === "hide-and-seek" ? 10 : brief.mobility.value === "aksesibel_ramah_kursi_roda" ? 8 : 6;
  const capacityLow = Math.max(2, Math.floor((durationMinutes * 0.65) / (stopMins + walkMins)));
  const capacityHigh = Math.max(capacityLow + 1, Math.floor((durationMinutes * 0.9) / (stopMins + walkMins)));

  const challengeMix: KelanaChallengeMixItem[] =
    format === "claim-the-city"
      ? [
          { pattern: "see_and_explain", label: "Pilihan Ganda Observasi", targetCount: Math.ceil(initialBatchTarget * 0.45), rationale: "Mengajak tim mengamati bentuk, arah, atau detail fisik nyata tanpa hafalan." },
          { pattern: "compare_features", label: "Isian Observasi Singkat", targetCount: Math.max(1, Math.floor(initialBatchTarget * 0.3)), rationale: "Memverifikasi angka, penanda, atau teks pendek yang hanya terlihat di lokasi." },
          { pattern: "record_detail", label: "Bukti Foto Ruang Publik", targetCount: Math.max(1, initialBatchTarget - Math.ceil(initialBatchTarget * 0.45) - Math.max(1, Math.floor(initialBatchTarget * 0.3))), rationale: "Menangkap detail visual aman dari trotoar tanpa merekam wajah warga." },
        ]
      : [
          { pattern: "record_detail", label: "Petunjuk Foto Sekitar Stasiun", targetCount: 3, rationale: "Foto penanda publik yang jelas dan aman dari area terbuka." },
          { pattern: "clue_family", label: "Pencocokan & Pengukuran POI", targetCount: 3, rationale: "Membandingkan kategori ruang publik dan jarak ke titik acuan resmi." },
          { pattern: "read_connection", label: "Tentakel & Koridor Transit", targetCount: 2, rationale: "Memanfaatkan simpul MRT/KRL/Transjakarta di dalam batas area." },
        ];

  const constraintsText = brief.constraints.value.map((c) => CONSTRAINT_LABELS[c] ?? c);
  const dataSources = [
    "OpenStreetMap (Overpass / pencarian nama tempat dengan verifikasi batas)",
    ...(format === "hide-and-seek" ? ["Katalog transit Jakarta bawaan"] : ["Data simpul transit untuk catatan akses"]),
    ...(guideDocCount > 0 ? [`${guideDocCount} panduan kreator (ringkasan tersensor)`] : []),
  ];

  const nextPlan: KelanaDesignPlan = {
    planVersion: (previous?.planVersion ?? 0) + 1,
    briefRevision: brief.briefRevision,
    ruleset,
    format,
    title,
    subtitle,
    status: "draft",
    createdAt: previous?.createdAt ?? nowIso,
    updatedAt: nowIso,
    mode,
    ...(fallbackReason ? { fallbackReason } : {}),
    privateGuideLocalOnly,
    experienceObjective: {
      summary: cleanText(
        patch?.objectiveSummary ??
          aiOverlay?.objectiveSummary ??
          `Membawa ${brief.audience.value.toLowerCase()} menjelajahi ${areaShort} melalui ${themeLead.toLowerCase()} selama ${durationMinutes} menit dengan tantangan berbasis observasi langsung.`,
        260,
      ),
      emotionalIntent: cleanText(
        patch?.emotionalIntent ?? aiOverlay?.emotionalIntent ?? brief.tone.value,
        140,
      ),
      targetAudience: brief.audience.value,
      playerTakeaway:
        format === "claim-the-city"
          ? "Pemain pulang dengan sudut pandang baru atas detail kota yang sebelumnya sering terlewat."
          : "Pemain merasakan serunya membaca peta transit dan menyusun deduksi bersama.",
      origin: patch?.objectiveSummary ? "creator" : "suggested",
    },
    narrativeThemes: themes,
    spatialStrategy: {
      areaLabel,
      boundaryPolygon,
      startAreaHint: preset.startName,
      startPoint,
      targetCandidateCount,
      initialBatchTarget,
      categories: selectCategoriesForBrief(brief),
      clusteringNotes:
        format === "claim-the-city"
          ? "Sebarkan kandidat minimal 45 m antar titik dan hindari penumpukan pada satu sisi agar alur tim terbagi rata. Tidak memakai zona peta."
          : "Pilih simpul transit dan POI dalam batas area dengan sebaran kategori bervariasi untuk mendukung deduksi.",
      dataSources,
    },
    gameplayComposition: {
      format,
      rulesetLabel:
        format === "claim-the-city"
          ? "Claim the City — Aturan Tim v2 (tanpa zona)"
          : "Hide & Seek — Buku Pertanyaan v1",
      supportedPrimitives:
        format === "claim-the-city"
          ? ["Pilihan Ganda Observasi", "Isian Observasi", "Bukti Foto"]
          : ["Radar", "Termometer", "Pencocokan", "Pengukuran", "Tentakel", "Foto"],
      challengeMix,
      deckPresetOrFamilies:
        format === "claim-the-city"
          ? "Dek standar (bisa disesuaikan di Langkah 3 Aturan & Kartu)"
          : "6 keluarga pertanyaan & 9 efek kartu standar Hide & Seek",
      ownershipLabel:
        format === "claim-the-city"
          ? "Rebut ulang (contestable) — satu pemilik aktif per landmark"
          : "Tim pencari vs penyembunyi bergantian sesuai sesi",
    },
    pacingAssumptions: {
      durationMinutes,
      teamCount,
      minTeamSize: format === "hide-and-seek" ? 1 : 2,
      maxTeamSize: format === "hide-and-seek" ? 2 : 4,
      estimatedStopMinutes: stopMins,
      estimatedWalkMinutesPerHop: walkMins,
      illustrativeCapacityRange: `${capacityLow}–${capacityHigh} titik per tim`,
      illustrativeCapacityNote:
        "Perhitungan ilustratif deterministik (bukan jaminan keseimbangan atau waktu tempuh nyata). Uji tabletop dan survei lapangan tetap diperlukan.",
      queueAssumptions: `Dengan ${teamCount} tim dan batch awal ${initialBatchTarget} kandidat, peluang penumpukan awal ${initialBatchTarget >= teamCount * 2 ? "relatif longgar" : "perlu dipantau saat survei"}.`,
      isGuarantee: false,
    },
    feasibilityEvidence: {
      limitations: [
        "Koordinat sumber peta berasal dari data publik/rekaman — jam buka, pagar, dan kenyamanan akses wajib dicek langsung.",
        "Jawaban tantangan bersifat sementara (provisional) dan bukan fakta lapangan terkonfirmasi.",
        ...(targetCandidateCount > initialBatchTarget
          ? [`Batch awal dibatasi ${initialBatchTarget} dari target ${targetCandidateCount} kandidat agar panggilan sumber tetap terukur; kamu bisa memperluas batch setelah meninjau.`]
          : []),
      ],
      assumptions: [
        { text: `Format permainan: ${format === "claim-the-city" ? "Claim the City (tim, tanpa zona)" : "Hide & Seek"}`, origin: brief.format.origin },
        { text: `Batasan utama: ${constraintsText.join(", ") || "Ruang publik aman"}`, origin: brief.constraints.origin },
        { text: `Mobilitas: ${brief.mobility.value.replace(/_/g, " ")}`, origin: brief.mobility.origin },
      ],
      requiredSurveyChecks: [
        "Akses publik bebas tanpa pembelian wajib dan jalur penyeberangan aman.",
        "Keberadaan fisik penanda/detail yang dijadikan bahan observasi tantangan.",
        "Kesesuaian jawaban sementara dan durasi upaya di lokasi.",
        "Jam operasional nyata pada waktu permainan yang direncanakan.",
      ],
      fieldVerified: false,
    },
    revisionDiff: [],
  };
  nextPlan.revisionDiff = diffDesignPlans(previous, nextPlan);
  return nextPlan;
}

const CATEGORY_DISCOVERY_ANGLE: Record<string, { cue: string; insight: string; survey: string }> = {
  taman: {
    cue: "papan nama taman, jalur pejalan kaki, atau area duduk terbuka",
    insight: "Taman kota mencerminkan bagaimana warga berbagi ruang jeda dan peneduh.",
    survey: "Cek papan nama/penanda permanen taman serta akses gerbang saat jam main.",
  },
  monumen: {
    cue: "prasasti, relief, atau orientasi sisi utama monumen dari trotoar aman",
    insight: "Monumen menyimpan simbol dan memori yang bisa dibaca langsung lewat detail fisiknya.",
    survey: "Pastikan teks prasasti/detail terbaca jelas dari area publik tanpa menghalangi lalu lintas.",
  },
  museum: {
    cue: "fasad depan, papan jadwal luar, atau informasi gerbang utama museum",
    insight: "Arsitektur dan papan publik museum memberi konteks sejarah bahkan dari halaman luar.",
    survey: "Pastikan tantangan dapat diselesaikan dari area luar gratis jika ada tiket masuk.",
  },
  ruang_publik: {
    cue: "plaza terbuka, penunjuk arah, atau pola arsitektur selasar publik",
    insight: "Ruang temu publik mempertemukan mobilitas harian dengan kegiatan komunitas.",
    survey: "Periksa kepadatan keramaian dan keberadaan peneduh/jalur landai.",
  },
  perpustakaan: {
    cue: "penanda ruang baca, papan informasi umum, atau material fasad luar",
    insight: "Ruang literasi menandai perhatian kota terhadap akses pengetahuan bersama.",
    survey: "Jaga agar tugas tidak mengganggu ketenangan pengunjung di dalam ruang baca.",
  },
  pasar: {
    cue: "gerbang utama, papan nama blok, atau penunjuk arah koridor luar pasar",
    insight: "Pasar tradisional/rakyat menyimpan denyut ekonomi lokal dan lapisan sosial kota.",
    survey: "Arahkan observasi dari sisi aman tanpa mewajibkan pembelian apa pun.",
  },
  ibadah: {
    cue: "papan nama di gerbang luar atau bentuk atap/fasad dari seberang jalan",
    insight: "Rumah ibadah bersejarah merekam ragam arsitektur dan harmoni lingkungan.",
    survey: "Pastikan tugas menghormati kekhusyukan ibadah dan dilakukan hanya dari ruang publik luar.",
  },
  kuliner_ikon: {
    cue: "papan nama klasik di area luar atau suasana koridor jalan di sekitarnya",
    insight: "Koridor kuliner kerap bertahan lintas dekade sebagai penanda memori warga.",
    survey: "Wajib bisa dijawab dari luar tanpa pembelian wajib.",
  },
};

export function buildClaimV2ChallengeDraft(input: {
  candidate: KelanaCandidateItem;
  index: number;
  themeName: string;
  intensity: KelanaIntensity;
  aiHint?: { narrativeHook?: string; prompt?: string; learningExplanation?: string; choices?: string[] };
}): {
  challenge: ClaimTeamChallenge;
  discoveryObjective: string;
  insightNote: string;
  unknowns: string[];
  surveyTasks: string[];
  patternLabel: string;
} {
  const { candidate, index, themeName, intensity, aiHint } = input;
  const angle = CATEGORY_DISCOVERY_ANGLE[candidate.category ?? "ruang_publik"] ?? CATEGORY_DISCOVERY_ANGLE.ruang_publik;
  const name = candidate.name;
  const slot = index % 3;
  const effortMinutes = intensity === "santai" ? 5 + (index % 2) : intensity === "intensif" ? 4 + (index % 3) : 5 + (index % 3);
  const timeLimitMs = Math.max(4, effortMinutes + 2) * 60_000;

  let step: ClaimTeamChallengeStep;
  let patternLabel: string;
  let discoveryObjective: string;
  const unknowns: string[] = [
    "Detail fisik dan jawaban sementara belum dikonfirmasi di lapangan.",
  ];
  if (!candidate.openingHours) unknowns.push("Jam operasional publik tidak tercatat di sumber peta.");
  if (!candidate.wheelchair) unknowns.push("Aksesibilitas kursi roda belum tercatat di sumber peta.");

  const safeHook = aiHint?.narrativeHook && !BANNED_UI_TOKEN_RE.test(aiHint.narrativeHook)
    ? cleanText(aiHint.narrativeHook, 180)
    : `${themeName}: berhenti sejenak di area publik sekitar ${name} dan baca petunjuk visual yang terpasang nyata.`;
  const safeExplanation = aiHint?.learningExplanation && !BANNED_UI_TOKEN_RE.test(aiHint.learningExplanation)
    ? cleanText(aiHint.learningExplanation, 220)
    : `${angle.insight} Lengkapi cerita lokal setelah survei lapangan di ${name}.`;

  if (slot === 0) {
    patternLabel = "Pilihan Ganda Observasi";
    discoveryObjective = `Mengamati langsung ${angle.cue} di ${name} dari area publik yang aman.`;
    const promptText =
      aiHint?.prompt && !REMOTE_TRIVIA_RE.test(aiHint.prompt) && !BANNED_UI_TOKEN_RE.test(aiHint.prompt)
        ? cleanText(aiHint.prompt, 220)
        : `Berdiri di area publik yang aman dekat ${name}. Amati ${angle.cue}, lalu pilih deskripsi yang paling sesuai dengan kondisi nyata (perbarui opsi setelah survei lapangan).`;
    const seenChoices = new Set<string>();
    const cleanAiChoices = Array.isArray(aiHint?.choices)
      ? aiHint.choices
          .filter((item): item is string => typeof item === "string")
          .map((item) => cleanText(item, 96))
          .filter((item) => {
            if (item.length < 4 || BANNED_UI_TOKEN_RE.test(item) || REMOTE_TRIVIA_RE.test(item)) return false;
            const key = item.toLowerCase();
            if (seenChoices.has(key)) return false;
            seenChoices.add(key);
            return true;
          })
          .slice(0, 4)
      : [];
    const choiceIds = ["a", "b", "c", "d"] as const;
    const choices = cleanAiChoices.length >= 2
      ? cleanAiChoices.map((label, cIdx) => ({
          id: choiceIds[cIdx],
          label: /konfirmasi/i.test(label) ? label : `${label} (konfirmasi di lokasi)`,
        }))
      : [
          { id: "a", label: "Penanda utama menghadap langsung jalur pejalan kaki (konfirmasi di lokasi)" },
          { id: "b", label: "Penanda terpasang di dalam selasar/plaza terbuka (konfirmasi di lokasi)" },
          { id: "c", label: "Tidak ada penanda di sisi depan; akses berada di sudut samping" },
        ];
    step = {
      primitive: "observation_mcq",
      prompt: promptText,
      choices,
      correctChoiceId: "a",
    };
  } else if (slot === 1) {
    patternLabel = "Isian Observasi";
    discoveryObjective = `Membaca teks pendek atau menghitung elemen fisik yang terlihat di ${name}.`;
    const promptText =
      aiHint?.prompt && !REMOTE_TRIVIA_RE.test(aiHint.prompt) && !BANNED_UI_TOKEN_RE.test(aiHint.prompt)
        ? cleanText(aiHint.prompt, 220)
        : `Dari trotoar/plaza terbuka di ${name}, perhatikan ${angle.cue} dan tuliskan kata kunci atau angka penanda yang terpasang permanen (ganti kunci sementara setelah survei).`;
    step = {
      primitive: "observation_input",
      prompt: promptText,
      inputMode: "text",
      acceptedAnswers: ["konfirmasi-survei-lapangan"],
    };
  } else {
    patternLabel = "Bukti Foto";
    discoveryObjective = `Mendokumentasikan sudut unik ${angle.cue} di ${name} tanpa mengganggu pengunjung.`;
    const promptText =
      aiHint?.prompt && !REMOTE_TRIVIA_RE.test(aiHint.prompt) && !BANNED_UI_TOKEN_RE.test(aiHint.prompt)
        ? cleanText(aiHint.prompt, 220)
        : `Ambil satu foto dari ruang publik aman di ${name} yang memperlihatkan ${angle.cue} dalam kaitannya dengan tema ${themeName} (hindari memotret wajah warga atau area privat).`;
    step = {
      primitive: "photo_proof",
      prompt: promptText,
    };
  }

  return {
    challenge: {
      timeLimitMs,
      effortMinutes,
      narrativeHook: safeHook,
      learningExplanation: safeExplanation,
      steps: [step],
    },
    discoveryObjective,
    insightNote: angle.insight,
    unknowns,
    surveyTasks: [
      angle.survey,
      `Konfirmasi bahwa waktu ${effortMinutes} menit realistis tanpa berlari.`,
      slot === 2
        ? "Pastikan pengambilan foto di area luar diperbolehkan dan aman."
        : "Ganti jawaban sementara dengan hasil pengamatan langsung di lokasi.",
    ],
    patternLabel,
  };
}

export function buildSeekQuestionDraft(
  candidate: KelanaCandidateItem,
  index: number,
  aiHint?: { prompt?: string; narrativeHook?: string },
): {
  family: "photo" | "measuring";
  item: Record<string, unknown>;
  label: string;
  surveyTasks: string[];
} {
  const slug = slugifySafe(candidate.name, `titik-${index + 1}`);
  if (index % 2 === 0) {
    const label = `Foto penanda dekat ${candidate.name}`;
    const safePrompt =
      aiHint?.prompt && !REMOTE_TRIVIA_RE.test(aiHint.prompt) && !BANNED_UI_TOKEN_RE.test(aiHint.prompt)
        ? cleanText(aiHint.prompt, 220)
        : `Kirim foto ruang publik terbuka yang memperlihatkan penunjuk jalan atau sudut ${candidate.name} dari jarak aman (tanpa wajah orang).`;
    return {
      family: "photo",
      label,
      item: {
        id: `kai-photo-${slug}-${index + 1}`,
        label,
        prompt: safePrompt,
        phase: "endgame",
        fieldVerified: false,
        fieldVerifiedAt: "",
        verificationNotes: "[PERLU CEK LAPANGAN] Pastikan sudut foto aman dan terlihat dari area publik.",
      },
      surveyTasks: [
        `Pastikan area sekitar ${candidate.name} aman untuk memotret dari trotoar.`,
        "Perbarui catatan verifikasi lapangan sebelum membuka uji coba.",
      ],
    };
  }
  const label = `Lebih dekat ke ${candidate.name}?`;
  return {
    family: "measuring",
    label,
    item: {
      id: `kai-measure-${slug}-${index + 1}`,
      label,
      mode: "named_poi",
      poiId: `poi-${slug}-${index + 1}`,
    },
    surveyTasks: [`Verifikasi posisi ${candidate.name} berada di dalam batas area permainan.`],
  };
}

function summarizeStep(step: ClaimTeamChallengeStep | undefined): string {
  if (!step) return "(kosong)";
  const kind =
    step.primitive === "observation_mcq"
      ? "Pilihan Ganda"
      : step.primitive === "observation_input"
        ? "Isian"
        : "Bukti Foto";
  return `[${kind}] ${step.prompt}`;
}

function rewriteToObservationPrompt(placeName: string, oldPrompt: string, action: KelanaEditAction, customPrompt: string): {
  prompt: string;
  narrativeHook: string;
  rationale: string;
  effortDelta: number;
} {
  const lowCustom = customPrompt.toLocaleLowerCase("id");
  if (action === "simplify" || /sederhana|singkat|ringkas|mudah/i.test(lowCustom)) {
    return {
      prompt: `Dari area publik ${placeName}, amati penanda atau detail utama di depan pintu masuk, lalu pilih/catat ciri yang paling jelas terlihat.`,
      narrativeHook: `Fokus cepat di ${placeName}: satu detail nyata sudah cukup untuk membuka cerita tempat ini.`,
      rationale: "Memadatkan kalimat agar lebih mudah dibaca cepat di layar ponsel saat di luar ruangan.",
      effortDelta: -1,
    };
  }
  if (action === "adjust_effort" || /durasi|menit|cepat|lebih lama|upaya/i.test(lowCustom)) {
    const faster = /cepat|singkat|pendek|turun|kurang/i.test(lowCustom);
    return {
      prompt: oldPrompt,
      narrativeHook: faster
        ? `Singgah ringkas di ${placeName} dengan fokus satu observasi aman.`
        : `Luangkan waktu ekstra di ${placeName} untuk membandingkan dua detail fisik sekitar.`,
      rationale: faster
        ? "Menyesuaikan estimasi upaya agar ritme sesi terasa lebih ringan."
        : "Menambah ruang pengamatan agar pemain sempat menikmati konteks tempat.",
      effortDelta: faster ? -2 : 2,
    };
  }
  if (action === "review_evidence" || /bukti|akses|aman|verifikasi|survei/i.test(lowCustom)) {
    return {
      prompt: `${cleanText(oldPrompt.replace(/\s*\(konfirmasi.*?\)/gi, ""), 160)} Pastikan pengamatan dilakukan dari trotoar atau area publik gratis yang aman.`,
      narrativeHook: `Observasi aman di ruang terbuka ${placeName} (tanpa pembelian wajib).`,
      rationale: "Memperjelas syarat posisi aman di area publik dan menandai kebutuhan cek lapangan.",
      effortDelta: 0,
    };
  }
  if (action === "alternate_challenge" || /alternatif|ganti variasi|beda/i.test(lowCustom)) {
    return {
      prompt: `Bandingkan dua elemen fisik yang terlihat dari plaza terbuka ${placeName} (misalnya material lama vs baru atau dua arah penunjuk jalan), lalu pilih kecocokan yang nyata di lokasi.`,
      narrativeHook: `Sudut pandang baru di ${placeName}: lihat bagaimana dua lapisan kota berdampingan.`,
      rationale: "Menyajikan sudut perbandingan langsung agar tidak monoton dengan tantangan di titik lain.",
      effortDelta: 0,
    };
  }
  const wantsSpecific = cleanText(customPrompt, 120);
  const focusHint =
    wantsSpecific && !/ubah|revisi|perbaiki|semua|trivia|hafalan|observasi/i.test(wantsSpecific)
      ? ` Fokus: ${wantsSpecific}.`
      : "";
  return {
    prompt: `Amati langsung fasad, papan nama, atau penanda fisik di area publik yang aman di ${placeName}, lalu pilih deskripsi pola yang sesuai dengan kondisi nyata (konfirmasi jawaban saat survei).${focusHint}`,
    narrativeHook: `Jangan tebak dari ingatan — temukan bukti fisiknya langsung di ${placeName}.`,
    rationale: REMOTE_TRIVIA_RE.test(oldPrompt)
      ? "Mengubah soal hafalan yang bisa dijawab dari jauh menjadi observasi fisik langsung di lokasi."
      : "Memperkuat tuntutan pengamatan fisik langsung dan kejelasan instruksi lapangan.",
    effortDelta: 0,
  };
}

export function buildCollaborativeEditOperations(input: {
  pack: AnyRulebookPack;
  snapshot: GeoSnapshot;
  scope: "object" | "batch" | "pack";
  targetIds: string[];
  action: KelanaEditAction;
  prompt: string;
  aiOverrides?: ReadonlyMap<string, { prompt?: string; narrativeHook?: string; rationale?: string }>;
}): { ok: true; operations: KelanaChangeOperation[]; summary: string } | { ok: false; error: "unknown-target-id" | "no-matching-targets" } {
  const { pack, scope, targetIds, action, prompt, aiOverrides } = input;
  const operations: KelanaChangeOperation[] = [];
  const wantsTriviaFilter = action === "fix_trivia" || /\btrivia\b|\bhafalan\b|\bremote/i.test(prompt);

  if (isClaimTeamRulebook(pack)) {
    const landmarks = pack.geography.landmarks;
    const byId = new Map(landmarks.map((lm) => [lm.id, lm]));
    let selected: ClaimTeamLandmarkDefinition[];
    if (targetIds.length > 0) {
      for (const id of targetIds) {
        if (!byId.has(id)) return { ok: false, error: "unknown-target-id" };
      }
      selected = targetIds.map((id) => byId.get(id)!);
    } else if (scope === "pack" || wantsTriviaFilter) {
      selected = wantsTriviaFilter
        ? landmarks.filter((lm) => {
            const p = lm.challenge?.steps[0]?.prompt ?? "";
            return !lm.challenge || REMOTE_TRIVIA_RE.test(p) || !PHYSICAL_OBSERVATION_RE.test(p);
          })
        : landmarks.slice(0, 8);
      if (wantsTriviaFilter && !selected.length) selected = landmarks.slice(0, 4);
    } else {
      return { ok: false, error: "no-matching-targets" };
    }
    if (!selected.length) return { ok: false, error: "no-matching-targets" };

    for (const [idx, lm] of selected.slice(0, 12).entries()) {
      const prevChallenge: ClaimTeamChallenge = lm.challenge
        ? structuredClone(lm.challenge)
        : {
            timeLimitMs: 7 * 60_000,
            effortMinutes: 5,
            steps: [{ primitive: "photo_proof", prompt: `Ambil foto penanda publik di ${lm.name}.` }],
          };
      const prevStep = prevChallenge.steps[0];
      const override = aiOverrides?.get(lm.id);
      const rewritten = rewriteToObservationPrompt(lm.name, prevStep?.prompt ?? "", action, prompt);
      const nextPrompt =
        override?.prompt && !BANNED_UI_TOKEN_RE.test(override.prompt)
          ? cleanText(override.prompt, 240)
          : rewritten.prompt;
      const nextHook =
        override?.narrativeHook && !BANNED_UI_TOKEN_RE.test(override.narrativeHook)
          ? cleanText(override.narrativeHook, 180)
          : rewritten.narrativeHook;
      const maxEffort = pack.session.rewardPolicy === "extended-effort" ? 30 : 10;
      const nextEffort = Math.max(3, Math.min(maxEffort, prevChallenge.effortMinutes + rewritten.effortDelta));
      const nextTimeLimitMs = Math.min(pack.session.durationMs, Math.max(prevChallenge.timeLimitMs, (nextEffort + 2) * 60_000));

      const updatedStep: ClaimTeamChallengeStep =
        prevStep?.primitive === "observation_mcq"
          ? { ...prevStep, prompt: nextPrompt }
          : prevStep?.primitive === "observation_input"
            ? { ...prevStep, prompt: nextPrompt }
            : prevStep?.primitive === "photo_proof"
              ? { primitive: "photo_proof", prompt: nextPrompt }
              : {
                  primitive: "observation_mcq",
                  prompt: nextPrompt,
                  choices: [
                    { id: "a", label: "Pola utama menghadap jalur pejalan kaki (konfirmasi survei)" },
                    { id: "b", label: "Pola berada di sisi plaza/selasar terbuka (konfirmasi survei)" },
                  ],
                  correctChoiceId: "a",
                };

      const updatedChallenge: ClaimTeamChallenge = {
        ...prevChallenge,
        effortMinutes: nextEffort,
        timeLimitMs: nextTimeLimitMs,
        narrativeHook: nextHook,
        steps: [updatedStep, ...prevChallenge.steps.slice(1)],
      };

      const diffs: KelanaFieldDiff[] = [];
      if ((prevStep?.prompt ?? "") !== updatedStep.prompt) {
        diffs.push({
          field: "challenge.steps[0].prompt",
          label: "Instruksi tantangan",
          before: prevStep?.prompt ?? "(belum ada tantangan)",
          after: updatedStep.prompt,
        });
      }
      if ((prevChallenge.narrativeHook ?? "") !== (updatedChallenge.narrativeHook ?? "")) {
        diffs.push({
          field: "challenge.narrativeHook",
          label: "Kait cerita",
          before: prevChallenge.narrativeHook ?? "(kosong)",
          after: updatedChallenge.narrativeHook ?? "",
        });
      }
      if (prevChallenge.effortMinutes !== updatedChallenge.effortMinutes) {
        diffs.push({
          field: "challenge.effortMinutes",
          label: "Estimasi upaya",
          before: `${prevChallenge.effortMinutes} menit`,
          after: `${updatedChallenge.effortMinutes} menit`,
        });
      }
      if (!diffs.length) {
        diffs.push({
          field: "challenge.steps[0].prompt",
          label: "Instruksi tantangan",
          before: summarizeStep(prevStep),
          after: summarizeStep(updatedStep),
        });
      }

      const photoAltChallenge: ClaimTeamChallenge = {
        ...updatedChallenge,
        steps: [
          {
            primitive: "photo_proof",
            prompt: `Potret satu detail fisik unik di area publik aman dekat ${lm.name} tanpa memotret wajah warga.`,
          },
          ...prevChallenge.steps.slice(1),
        ],
      };
      const mcqAltChallenge: ClaimTeamChallenge = {
        ...updatedChallenge,
        steps: [
          {
            primitive: "observation_mcq",
            prompt: `Amati pintu masuk utama atau penanda ${lm.name} dari trotoar aman, lalu pilih deskripsi yang cocok (konfirmasi jawaban saat survei).`,
            choices: [
              { id: "a", label: "Penanda berdiri terpisah di tepi plaza/trotoar" },
              { id: "b", label: "Penanda menyatu pada fasad atau gerbang bangunan" },
              { id: "c", label: "Penanda berupa petunjuk arah di sudut persimpangan" },
            ],
            correctChoiceId: "a",
          },
          ...prevChallenge.steps.slice(1),
        ],
      };
      const alternatives: KelanaOperationAlternative[] = [
        {
          id: "alt-default",
          label: "Opsi A · Perbaikan utama",
          summary: "Mempertahankan tipe tantangan sambil memperkuat observasi langsung.",
          diffs,
          claimV2Challenge: updatedChallenge,
        },
        prevStep?.primitive === "photo_proof"
          ? {
              id: "alt-mcq",
              label: "Opsi B · Ubah ke Pilihan Ganda",
              summary: "Mengganti langkah utama menjadi pilihan ganda berbasis observasi fisik.",
              diffs: [
                {
                  field: "challenge.steps[0]",
                  label: "Tipe & instruksi",
                  before: summarizeStep(prevStep),
                  after: summarizeStep(mcqAltChallenge.steps[0]),
                },
              ],
              claimV2Challenge: mcqAltChallenge,
            }
          : {
              id: "alt-photo",
              label: "Opsi B · Ubah ke Bukti Foto",
              summary: "Cocok bila teks/angka di lokasi belum sempat dikonfirmasi.",
              diffs: [
                {
                  field: "challenge.steps[0]",
                  label: "Tipe & instruksi",
                  before: summarizeStep(prevStep),
                  after: summarizeStep(photoAltChallenge.steps[0]),
                },
              ],
              claimV2Challenge: photoAltChallenge,
            },
      ];

      const invalidatesProof = lm.fieldVerified === true;
      operations.push({
        opId: `op-edit-lm-${idx + 1}-${slugifySafe(lm.id, "lm").slice(0, 18)}`,
        kind: "update_claim_v2_landmark",
        label: `Sunting tantangan · ${lm.name}`,
        targetId: lm.id,
        dependsOnOpIds: [],
        selectedByDefault: true,
        rationale: override?.rationale ? cleanText(override.rationale, 200) : rewritten.rationale,
        evidenceState: {
          sourceGrounded: lm.source === "osm-curated" || Boolean(lm.osmId),
          aiAssisted: true,
          structurallyValid: true,
          fieldVerified: false,
        },
        invalidatesProof,
        ...(invalidatesProof
          ? { proofImpact: "Landmark ini sebelumnya berstatus terverifikasi lapangan; menerapkan edit akan membatalkan status cek lapangan hingga dikonfirmasi ulang." }
          : { proofImpact: "Tetap memerlukan cek lapangan sebelum uji coba/publikasi." }),
        diffs,
        alternatives,
        unknowns: ["Kesesuaian jawaban & detail fisik wajib diverifikasi ulang di lokasi."],
        surveyTasks: [`Uji instruksi baru langsung dari area publik aman di ${lm.name}.`],
        payload: {
          kind: "update_claim_v2_landmark",
          targetLandmarkId: lm.id,
          targetLandmarkName: lm.name,
          patch: { challenge: updatedChallenge },
        },
      });
    }
    return {
      ok: true,
      operations,
      summary: `Menyiapkan ${operations.length} usulan suntingan tantangan (${scope === "batch" ? "batch" : scope === "pack" ? "seluruh paket" : "objek terpilih"}).`,
    };
  }

  if (pack.meta.format === "claim-the-city") {
    const legacy = pack as ClaimRulebookPack;
    const allEntries: Array<{ targetKey: string; placeName: string; item: ClaimChallengeItem }> = [];
    const nameById = new Map(legacy.geography.landmarks.map((lm) => [lm.id, lm.name]));
    for (const [key, list] of Object.entries(legacy.challenges.landmarkChallenges ?? {})) {
      for (const item of list ?? []) {
        allEntries.push({ targetKey: key, placeName: nameById.get(key) ?? key, item });
      }
    }
    for (const item of legacy.challenges.backupPool ?? []) {
      allEntries.push({ targetKey: "backup", placeName: "Cadangan", item });
    }
    const byId = new Map(allEntries.map((entry) => [entry.item.id, entry]));
    let selected = targetIds.length
      ? targetIds.flatMap((id) => {
          const hit = byId.get(id);
          if (hit) return [hit];
          const byLm = allEntries.filter((e) => e.targetKey === id);
          return byLm;
        })
      : wantsTriviaFilter
        ? allEntries.filter((e) => {
            const p = "prompt" in e.item.payload ? String(e.item.payload.prompt) : e.item.title;
            return REMOTE_TRIVIA_RE.test(p) || !PHYSICAL_OBSERVATION_RE.test(p);
          })
        : allEntries.slice(0, 6);
    if (targetIds.length > 0 && selected.length === 0) return { ok: false, error: "unknown-target-id" };
    if (!selected.length) return { ok: false, error: "no-matching-targets" };

    for (const [idx, entry] of selected.slice(0, 10).entries()) {
      const prev = structuredClone(entry.item);
      const oldPrompt = "prompt" in prev.payload ? String(prev.payload.prompt) : prev.title;
      const rewritten = rewriteToObservationPrompt(entry.placeName, oldPrompt, action, prompt);
      const nextPayload = "prompt" in prev.payload ? { ...prev.payload, prompt: rewritten.prompt } : prev.payload;
      const updated: ClaimChallengeItem = {
        ...prev,
        payload: nextPayload,
        reviewed: false,
        reviewedAt: "",
        verificationNotes: `[PERLU CEK LAPANGAN] ${cleanText(prev.verificationNotes.replace(/\[PERLU CEK LAPANGAN\]\s*/gi, "") || `Verifikasi observasi di ${entry.placeName}.`, 180)}`,
      };
      const invalidatesProof = prev.reviewed === true;
      operations.push({
        opId: `op-edit-v1-${idx + 1}-${slugifySafe(prev.id, "ch").slice(0, 16)}`,
        kind: "update_claim_v1_challenge",
        label: `Sunting · ${prev.title} (${entry.placeName})`,
        targetId: prev.id,
        dependsOnOpIds: [],
        selectedByDefault: true,
        rationale: rewritten.rationale,
        evidenceState: { sourceGrounded: false, aiAssisted: true, structurallyValid: true, fieldVerified: false },
        invalidatesProof,
        ...(invalidatesProof ? { proofImpact: "Status tinjauan tantangan akan direset untuk dicek ulang di lapangan." } : {}),
        diffs: [{ field: "payload.prompt", label: "Instruksi tantangan", before: oldPrompt, after: rewritten.prompt }],
        unknowns: ["Perlu pengecekan lapangan ulang sebelum pengajuan tinjauan."],
        surveyTasks: [`Cek ulang kejelasan instruksi di ${entry.placeName}.`],
        payload: {
          kind: "update_claim_v1_challenge",
          targetKey: entry.targetKey,
          challengeId: prev.id,
          challengeTitle: prev.title,
          updatedChallenge: updated,
        },
      });
    }
    return { ok: true, operations, summary: `Menyiapkan ${operations.length} usulan suntingan tantangan Claim.` };
  }

  // Hide & Seek contextual edit
  const seek = pack as HideSeekRulebookPack;
  const families = ["photo", "matching", "measuring", "tentacles"] as const;
  const allItems: Array<{ family: (typeof families)[number]; item: Record<string, unknown> & { id: string; label: string } }> = [];
  for (const family of families) {
    const list = (seek.investigationBook?.families?.[family]?.items ?? []) as Array<Record<string, unknown> & { id: string; label: string }>;
    for (const item of list) allItems.push({ family, item });
  }
  const byId = new Map(allItems.map((entry) => [entry.item.id, entry]));
  if (targetIds.length > 0 && targetIds.some((id) => !byId.has(id))) {
    return { ok: false, error: "unknown-target-id" };
  }
  const selected = targetIds.length
    ? targetIds.map((id) => byId.get(id)!)
    : allItems.filter((e) => e.family === "photo").slice(0, 6);
  if (!selected.length) return { ok: false, error: "no-matching-targets" };

  for (const [idx, entry] of selected.slice(0, 10).entries()) {
    const prev = structuredClone(entry.item);
    const oldText = entry.family === "photo" ? String(prev.prompt ?? prev.label) : String(prev.label);
    const rewritten = rewriteToObservationPrompt(String(prev.label), oldText, action, prompt);
    const nextItem: Record<string, unknown> =
      entry.family === "photo"
        ? {
            ...prev,
            prompt: rewritten.prompt,
            fieldVerified: false,
            fieldVerifiedAt: "",
            verificationNotes: "[PERLU CEK LAPANGAN] Periksa sudut foto publik dan keselamatan sekitar.",
          }
        : {
            ...prev,
            label: cleanText(action === "simplify" ? prev.label.slice(0, 64) : `${prev.label} (cek peta)`, 90),
          };
    const invalidatesProof = entry.family === "photo" && prev.fieldVerified === true;
    operations.push({
      opId: `op-edit-seek-${idx + 1}-${slugifySafe(prev.id, "q").slice(0, 16)}`,
      kind: "update_seek_question",
      label: `Sunting pertanyaan · ${prev.label}`,
      targetId: prev.id,
      dependsOnOpIds: [],
      selectedByDefault: true,
      rationale: rewritten.rationale,
      evidenceState: { sourceGrounded: false, aiAssisted: true, structurallyValid: true, fieldVerified: false },
      invalidatesProof,
      ...(invalidatesProof ? { proofImpact: "Status cek lapangan pertanyaan foto ini akan direset." } : {}),
      diffs: [
        {
          field: entry.family === "photo" ? "prompt" : "label",
          label: entry.family === "photo" ? "Instruksi foto" : "Label pertanyaan",
          before: oldText,
          after: String(entry.family === "photo" ? nextItem.prompt : nextItem.label),
        },
      ],
      unknowns: ["Pastikan petunjuk aman dan tidak membocorkan lokasi privat."],
      surveyTasks: [`Uji pertanyaan "${prev.label}" saat dry-run atau survei lapangan.`],
      payload: {
        kind: "update_seek_question",
        family: entry.family,
        itemId: prev.id,
        item: nextItem,
      },
    });
  }
  return { ok: true, operations, summary: `Menyiapkan ${operations.length} usulan suntingan pertanyaan Hide & Seek.` };
}

function isFieldCheckIssueCode(code: string): boolean {
  return (
    code.startsWith("unverified-osm-") ||
    code === "osm-verification-note-required" ||
    code.startsWith("unverified-ai-") ||
    code === "unedited-ai-verification-notes"
  );
}

export function computeExperienceReview(input: {
  reviewId: string;
  packId: string;
  version: number;
  draftRevision: number;
  pack: AnyRulebookPack;
  snapshot: GeoSnapshot;
  validation: AnyRulebookValidationResult;
  plan?: KelanaDesignPlan;
  brief?: KelanaLivingBrief;
  previous?: KelanaExperienceReview;
  onlyFindingIds?: ReadonlySet<string>;
  nowIso: string;
  mode: KelanaAiMode;
  fallbackReason?: string;
  privateGuideLocalOnly: boolean;
  aiNote?: string;
}): KelanaExperienceReview {
  const {
    reviewId, packId, version, draftRevision, pack, snapshot, validation,
    plan, brief, previous, onlyFindingIds, nowIso, mode, fallbackReason, privateGuideLocalOnly, aiNote,
  } = input;

  const prevDecisions = new Map(
    (previous?.findings ?? [])
      .filter((f) => f.kind === "advisory" && (f.state === "acknowledged" || f.state === "dismissed"))
      .map((f) => [f.findingId, f.state]),
  );
  const prevSurveyDone = new Map<string, boolean>();
  for (const item of previous?.surveyPlan ?? []) {
    for (const c of item.checks) prevSurveyDone.set(`${item.targetId}:${c.key}`, c.doneInPlan);
  }

  const allErrors: RulebookValidationIssue[] = validation.errors ?? [];
  const allWarnings: RulebookValidationIssue[] = validation.warnings ?? [];
  const fieldGateErrors = allErrors.filter((e) => isFieldCheckIssueCode(e.code));
  const structuralErrors = allErrors.filter((e) => !isFieldCheckIssueCode(e.code));

  const findings: KelanaReviewFinding[] = [];
  const surveyPlan: KelanaSurveyPlanItem[] = [];
  const addFinding = (f: Omit<KelanaReviewFinding, "draftRevision" | "state">) => {
    const retained = f.kind === "advisory" ? prevDecisions.get(f.findingId) : undefined;
    findings.push({ ...f, draftRevision, state: retained ?? "open" });
  };

  for (const [idx, err] of structuralErrors.slice(0, 12).entries()) {
    addFinding({
      findingId: `gate-${err.code}-${idx}`,
      dimension: "evidence_readiness",
      kind: "hard_gate",
      priority: "tinggi",
      title: `Perbaikan wajib: ${err.code}`,
      affectedIds: [],
      affectedLabels: [err.path],
      jumpTarget: { step: err.path.startsWith("meta") ? 1 : err.path.includes("challenge") ? 3 : 2, kind: "validation", label: "Buka Langkah terkait" },
      observedEvidence: err.message,
      evidenceSource: "deterministic",
      possibleImpact: "Menahan kelayakan uji coba privat dan pengajuan tinjauan.",
      recommendedAction: "Perbaiki field yang ditandai oleh validator sebelum melanjutkan.",
      canProposeEdit: false,
      uncertainty: "Pemeriksaan deterministik dari validator aturan resmi.",
    });
  }

  if (isClaimTeamRulebook(pack)) {
    const landmarks = pack.geography.landmarks;
    const withChallenges = landmarks.filter((lm) => Boolean(lm.challenge));
    const triviaLandmarks = landmarks.filter((lm) => {
      const p = lm.challenge?.steps[0]?.prompt ?? "";
      return Boolean(p) && REMOTE_TRIVIA_RE.test(p);
    });
    const weakObsLandmarks = landmarks.filter((lm) => {
      const p = lm.challenge?.steps[0]?.prompt ?? "";
      return Boolean(p) && !REMOTE_TRIVIA_RE.test(p) && !PHYSICAL_OBSERVATION_RE.test(p);
    });
    const primitiveCounts = new Map<string, number>();
    const normalizedPrompts = new Map<string, string[]>();
    const efforts: number[] = [];
    for (const lm of withChallenges) {
      const step = lm.challenge!.steps[0];
      if (step) {
        primitiveCounts.set(step.primitive, (primitiveCounts.get(step.primitive) ?? 0) + 1);
        const key = normalizeName(step.prompt).slice(0, 48);
        if (key) normalizedPrompts.set(key, [...(normalizedPrompts.get(key) ?? []), lm.id]);
      }
      efforts.push(lm.challenge!.effortMinutes);
    }

    // Spatial pairwise spacing
    let minPairMeters = Infinity;
    let closestPair: [string, string] | undefined;
    for (let i = 0; i < landmarks.length; i++) {
      for (let j = i + 1; j < landmarks.length; j++) {
        const d = Math.round(haversineMeters(landmarks[i], landmarks[j]));
        if (d < minPairMeters) {
          minPairMeters = d;
          closestPair = [landmarks[i].name, landmarks[j].name];
        }
      }
    }

    const unverifiedOsm = landmarks.filter((lm) => lm.source === "osm-curated" && lm.fieldVerified !== true);
    const provisionalAnswers = landmarks.filter((lm) =>
      (lm.challenge?.steps ?? []).some(
        (s) =>
          (s.primitive === "observation_input" && (s.acceptedAnswers ?? []).some((a) => /konfirmasi|isi jawaban/i.test(a))) ||
          (s.primitive === "observation_mcq" && s.choices.some((c) => /konfirmasi/i.test(c.label))),
      ),
    );
    const missingHours = landmarks.filter((lm) => !lm.publicHours.trim() || /belum|konfirmasi|tbd/i.test(lm.publicHours));
    const missingAccessDetail = landmarks.filter((lm) => lm.accessNotes.trim().length < 12 || /konfirmasi/i.test(lm.accessNotes));

    if (triviaLandmarks.length > 0) {
      addFinding({
        findingId: "adv-remote-trivia",
        dimension: "discovery_quality",
        kind: "advisory",
        priority: "tinggi",
        title: "Tantangan terlalu mengandalkan hafalan",
        affectedIds: triviaLandmarks.map((l) => l.id),
        affectedLabels: triviaLandmarks.map((l) => l.name),
        jumpTarget: { step: 3, kind: "landmark", id: triviaLandmarks[0].id, label: `Buka ${triviaLandmarks[0].name}` },
        observedEvidence: `${triviaLandmarks.length} tantangan mengandung pola pertanyaan hafalan yang dapat dijawab tanpa hadir di lokasi.`,
        evidenceSource: "deterministic",
        possibleImpact: "Pemain cenderung mencari jawaban di mesin pencari alih-alih mengamati kota nyata.",
        recommendedAction: "Ubah instruksi agar merujuk pada detail fisik yang terlihat dari ruang publik aman.",
        canProposeEdit: true,
        suggestedEditAction: "fix_trivia",
        suggestedEditPrompt: "Ubah semua soal hafalan menjadi observasi fisik langsung di lokasi.",
        uncertainty: "Deteksi berbasis pola frasa; kreator tetap menentukan konteks cerita yang diinginkan.",
      });
    }

    if (weakObsLandmarks.length > 0) {
      addFinding({
        findingId: "adv-weak-observation",
        dimension: "discovery_quality",
        kind: "advisory",
        priority: "sedang",
        title: "Instruksi observasi bisa dibuat lebih konkret",
        affectedIds: weakObsLandmarks.map((l) => l.id),
        affectedLabels: weakObsLandmarks.map((l) => l.name),
        jumpTarget: { step: 3, kind: "landmark", id: weakObsLandmarks[0].id, label: `Buka ${weakObsLandmarks[0].name}` },
        observedEvidence: `${weakObsLandmarks.length} tantangan belum menyebut tindakan pengamatan fisik yang eksplisit (amati/bandingkan/hitung/foto).`,
        evidenceSource: "ai-interpretation",
        possibleImpact: "Pemain pemula bisa bingung bagian mana dari lokasi yang harus diperhatikan.",
        recommendedAction: "Tambahkan kata kerja pengamatan dan penanda posisi aman di ruang publik.",
        canProposeEdit: true,
        suggestedEditAction: "improve_observation",
        suggestedEditPrompt: "Perkuat instruksi agar pemain mengamati detail fisik yang spesifik dari ruang publik aman.",
        uncertainty: "Penilaian interpretatif atas teks draf; kejelasan nyata tetap perlu diuji dengan pemain.",
      });
    }

    if (withChallenges.length >= 3 && primitiveCounts.size === 1) {
      const only = [...primitiveCounts.keys()][0];
      const friendly = only === "observation_mcq" ? "Pilihan Ganda" : only === "observation_input" ? "Isian Singkat" : "Bukti Foto";
      addFinding({
        findingId: "adv-low-variety",
        dimension: "gameplay_variety",
        kind: "advisory",
        priority: "sedang",
        title: "Semua tantangan memakai satu tipe yang sama",
        affectedIds: withChallenges.slice(1, 4).map((l) => l.id),
        affectedLabels: withChallenges.slice(1, 4).map((l) => l.name),
        jumpTarget: { step: 3, kind: "landmark", id: withChallenges[1].id, label: `Buka ${withChallenges[1].name}` },
        observedEvidence: `${withChallenges.length} dari ${withChallenges.length} landmark memakai ${friendly}.`,
        evidenceSource: "deterministic",
        possibleImpact: "Ritme eksplorasi bisa terasa repetitif di pertengahan sesi.",
        recommendedAction: "Kombinasikan Pilihan Ganda Observasi, Isian Singkat, dan Bukti Foto sesuai karakter titik.",
        canProposeEdit: true,
        suggestedEditAction: "alternate_challenge",
        suggestedEditPrompt: "Buat variasi tantangan alternatif agar tipe aktivitas lebih beragam.",
        uncertainty: "Keseragaman kadang disengaja untuk acara tertentu — keputusan ada di kreator.",
      });
    }

    const repeatedGroups = [...normalizedPrompts.values()].filter((ids) => ids.length >= 2);
    if (repeatedGroups.length > 0) {
      const ids = repeatedGroups.flat();
      addFinding({
        findingId: "adv-repetitive-wording",
        dimension: "gameplay_variety",
        kind: "advisory",
        priority: "sedang",
        title: "Ada instruksi tantangan yang terlalu mirip",
        affectedIds: ids,
        affectedLabels: ids.map((id) => landmarks.find((l) => l.id === id)?.name ?? id),
        jumpTarget: { step: 3, kind: "landmark", id: ids[0], label: "Buka landmark pertama" },
        observedEvidence: `${ids.length} landmark memiliki awalan instruksi identik.`,
        evidenceSource: "deterministic",
        possibleImpact: "Mengurangi kesan kekhasan setiap lokasi.",
        recommendedAction: "Sesuaikan kait cerita dan objek amatan dengan keunikan masing-masing tempat.",
        canProposeEdit: true,
        suggestedEditAction: "alternate_challenge",
        suggestedEditPrompt: "Bedakan instruksi agar masing-masing landmark punya fokus penemuan unik.",
        uncertainty: "Perbandingan berbasis teks draf saat ini.",
      });
    }

    if (closestPair && minPairMeters < 80) {
      addFinding({
        findingId: "adv-tight-cluster",
        dimension: "spatial_design",
        kind: "advisory",
        priority: "rendah",
        title: "Dua landmark sangat berdekatan",
        affectedIds: [],
        affectedLabels: closestPair,
        jumpTarget: { step: 2, kind: "boundary", label: "Tinjau di Peta & Lokasi" },
        observedEvidence: `Jarak lurus ${closestPair[0]} ↔ ${closestPair[1]} sekitar ${minPairMeters} m (< 80 m).`,
        evidenceSource: "deterministic",
        possibleImpact: "Radius check-in dapat terasa tumpang tindih atau memicu penumpukan tim.",
        recommendedAction: "Pastikan radius check-in sesuai atau beri jarak lebih lega jika area memungkinkan.",
        canProposeEdit: false,
        uncertainty: "Jarak lurus tidak memperhitungkan sekat jalan, sungai, atau penyeberangan nyata.",
      });
    }

    const durationMin = Math.round(pack.session.durationMs / 60_000);
    const planTarget = plan?.spatialStrategy.targetCandidateCount;
    if (planTarget && landmarks.length < planTarget) {
      addFinding({
        findingId: "adv-plan-shortfall",
        dimension: "creative_alignment",
        kind: "advisory",
        priority: "rendah",
        title: `Jumlah landmark (${landmarks.length}) di bawah target rencana (${planTarget})`,
        affectedIds: [],
        affectedLabels: [pack.meta.title],
        jumpTarget: { step: 2, kind: "boundary", label: "Tambah landmark di Peta" },
        observedEvidence: `Rencana v${plan.planVersion} menargetkan ${planTarget} kandidat, sedangkan draf saat ini berisi ${landmarks.length} landmark.`,
        evidenceSource: "deterministic",
        possibleImpact: "Tim cepat bisa kehabisan pilihan titik sebelum durasi berakhir.",
        recommendedAction: "Perluas batch kandidat di Kelana AI atau tambahkan titik manual sesuai kapasitas survei.",
        canProposeEdit: false,
        uncertainty: "Batch awal yang ringkas sering lebih sehat untuk uji coba perdana.",
      });
    }

    if (unverifiedOsm.length > 0) {
      addFinding({
        findingId: "ev-unverified-osm",
        dimension: "evidence_readiness",
        kind: "evidence_gap",
        priority: "sedang",
        title: `${unverifiedOsm.length} landmark sumber peta belum diuji lewat Uji Lapangan`,
        affectedIds: unverifiedOsm.map((l) => l.id),
        affectedLabels: unverifiedOsm.map((l) => l.name),
        jumpTarget: { step: 4, kind: "validation", label: "Buka Uji Lapangan" },
        observedEvidence: `${unverifiedOsm.length} titik berasal dari kurasi OpenStreetMap. Uji Sandbox dan Uji Lapangan GPS sudah dapat langsung dibuka.`,
        evidenceSource: "deterministic",
        possibleImpact: "Akses fisik, jam buka, atau posisi pin dapat berbeda dari data peta publik.",
        recommendedAction: "Jalankan Uji Lapangan di Tahap 4 untuk memastikan rute, akses publik, dan kunci tantangan akurat di lokasi nyata.",
        canProposeEdit: false,
        uncertainty: "Data peta publik tidak menggantikan pengamatan langsung saat Uji Lapangan.",
      });
    }

    if (provisionalAnswers.length > 0) {
      addFinding({
        findingId: "ev-provisional-answers",
        dimension: "evidence_readiness",
        kind: "evidence_gap",
        priority: "tinggi",
        title: `${provisionalAnswers.length} tantangan masih memakai jawaban sementara`,
        affectedIds: provisionalAnswers.map((l) => l.id),
        affectedLabels: provisionalAnswers.map((l) => l.name),
        jumpTarget: { step: 3, kind: "landmark", id: provisionalAnswers[0].id, label: `Sunting ${provisionalAnswers[0].name}` },
        observedEvidence: "Opsi atau jawaban masih memuat penanda konfirmasi survei lapangan.",
        evidenceSource: "deterministic",
        possibleImpact: "Pemain tidak akan bisa menjawab akurat jika kunci sementara tidak diganti.",
        recommendedAction: "Konfirmasi jawaban asli saat survei lapangan lalu perbarui di Langkah 3.",
        canProposeEdit: false,
        uncertainty: "AI tidak boleh mengarang jawaban pengamatan fisik tanpa sumber lapangan.",
      });
    }

    if (missingHours.length > 0 || missingAccessDetail.length > 0) {
      const affected = [...new Set([...missingHours, ...missingAccessDetail])];
      addFinding({
        findingId: "ev-access-hours",
        dimension: "accessibility_safety",
        kind: "evidence_gap",
        priority: "sedang",
        title: "Catatan jam buka atau akses publik belum lengkap",
        affectedIds: affected.map((l) => l.id),
        affectedLabels: affected.map((l) => l.name),
        jumpTarget: { step: 2, kind: "landmark", id: affected[0].id, label: `Lengkapi ${affected[0].name}` },
        observedEvidence: `${missingHours.length} titik belum punya jam buka terkonfirmasi; ${missingAccessDetail.length} titik punya catatan akses singkat/sementara.`,
        evidenceSource: "deterministic",
        possibleImpact: "Tim bisa diarahkan ke titik yang tutup atau sulit diakses.",
        recommendedAction: "Catat jam buka nyata, sisi masuk gratis, dan ketersediaan jalur landai saat survei.",
        canProposeEdit: false,
        uncertainty: "Data publik sering terlambat mencatat perubahan jam operasional sementara.",
      });
    }

    for (const lm of landmarks) {
      surveyPlan.push({
        id: `survey-${lm.id}`,
        targetId: lm.id,
        targetName: lm.name,
        targetKind: "landmark",
        alreadyFieldVerified: lm.fieldVerified === true,
        fieldVerified: false,
        checks: [
          { key: "access", label: "Akses publik & tanpa pembelian wajib", why: "Memastikan semua tim bisa masuk/mengamati secara adil dan gratis.", doneInPlan: prevSurveyDone.get(`${lm.id}:access`) ?? false },
          { key: "visibility", label: "Visibilitas aman dari trotoar/plaza", why: "Menghindari pemain berhenti di badan jalan atau area privat.", doneInPlan: prevSurveyDone.get(`${lm.id}:visibility`) ?? false },
          { key: "answer", label: "Konfirmasi jawaban sementara tantangan", why: "Mengganti draf sementara dengan bukti fisik yang benar-benar ada.", doneInPlan: prevSurveyDone.get(`${lm.id}:answer`) ?? false },
          { key: "effort", label: `Uji durasi upaya (${lm.challenge?.effortMinutes ?? 5} mnt) & kenyamanan jalan`, why: "Mengecek apakah estimasi waktu dan teduhnya jalur realistis.", doneInPlan: prevSurveyDone.get(`${lm.id}:effort`) ?? false },
        ],
      });
    }

    const avgEffort = efforts.length ? (efforts.reduce((a, b) => a + b, 0) / efforts.length).toFixed(1) : "0";
    const spread = efforts.length >= 2 ? Math.max(...efforts) - Math.min(...efforts) : 0;
    const dimensions: KelanaReviewDimension[] = [
      {
        id: "creative_alignment",
        label: "Keselarasan kreatif",
        status: plan ? (landmarks.length >= Math.min(4, plan.spatialStrategy.initialBatchTarget) ? "kuat" : "perlu_perhatian") : "bukti_belum_lengkap",
        summary: aiNote || (plan ? `Terhubung ke rencana "${plan.title}" (v${plan.planVersion}). ${brief ? `Audiens: ${brief.audience.value}.` : ""}` : "Belum tertaut ke Living Brief/Rencana Kelana AI; tinjauan dinilai dari isi draf langsung."),
        metrics: [
          { label: "Landmark aktif", value: String(landmarks.length) },
          { label: "Target rencana", value: plan ? String(plan.spatialStrategy.targetCandidateCount) : "—" },
        ],
        uncertainty: "Kecocokan nuansa cerita paling akurat dinilai oleh kreator dan peserta uji coba.",
      },
      {
        id: "discovery_quality",
        label: "Kualitas penemuan",
        status: triviaLandmarks.length > 0 ? "perlu_perhatian" : weakObsLandmarks.length > 0 ? "perlu_perhatian" : withChallenges.length > 0 ? "kuat" : "bukti_belum_lengkap",
        summary: triviaLandmarks.length > 0
          ? `${triviaLandmarks.length} tantangan terdeteksi mirip hafalan jarak jauh.`
          : `${withChallenges.length} dari ${landmarks.length} landmark sudah memiliki tantangan observasi.`,
        metrics: [
          { label: "Terindikasi hafalan", value: String(triviaLandmarks.length) },
          { label: "Perlu perjelas observasi", value: String(weakObsLandmarks.length) },
        ],
        uncertainty: "Deteksi pola bahasa tidak menggantikan pembacaan langsung di lokasi.",
      },
      {
        id: "gameplay_variety",
        label: "Variasi gameplay",
        status: primitiveCounts.size >= 2 && repeatedGroups.length === 0 ? "kuat" : withChallenges.length === 0 ? "bukti_belum_lengkap" : "perlu_perhatian",
        summary: `${primitiveCounts.size} tipe tantangan berbeda dipakai di ${withChallenges.length} landmark.`,
        metrics: [
          { label: "Ragam tipe", value: `${primitiveCounts.size}/3` },
          { label: "Pola berulang", value: String(repeatedGroups.length) },
        ],
        uncertainty: "Variasi ideal bergantung pada gaya kelompok dan durasi acara.",
      },
      {
        id: "spatial_design",
        label: "Desain spasial",
        status: landmarks.length >= 2 ? (minPairMeters < 80 ? "perlu_perhatian" : "kuat") : "bukti_belum_lengkap",
        summary: Number.isFinite(minPairMeters) ? `Jarak lurus terdekat antar landmark sekitar ${minPairMeters} m.` : "Tambahkan minimal 2 landmark untuk mengecek sebaran jarak.",
        metrics: [
          { label: "Jarak terdekat", value: Number.isFinite(minPairMeters) ? `${minPairMeters} m` : "—" },
          { label: "Titik batas", value: String(snapshot.boundaryPolygon.length) },
        ],
        uncertainty: "Menggunakan jarak garis lurus, bukan rute jalan kaki atau penyeberangan nyata.",
      },
      {
        id: "pacing_difficulty",
        label: "Pacing & tingkat upaya",
        status: efforts.length > 0 ? (spread > 5 ? "perlu_perhatian" : "kuat") : "bukti_belum_lengkap",
        summary: `Sesi ${durationMin} menit untuk ${pack.session.minTeams}–${pack.session.maxTeams} tim; rata-rata upaya ${avgEffort} mnt.`,
        metrics: [
          { label: "Durasi sesi", value: `${durationMin} mnt` },
          { label: "Rentang upaya", value: efforts.length ? `${Math.min(...efforts)}–${Math.max(...efforts)} mnt` : "—" },
        ],
        uncertainty: "Estimasi upaya bukan jaminan keseimbangan atau bebas antrean.",
      },
      {
        id: "accessibility_safety",
        label: "Aksesibilitas & keamanan",
        status: missingHours.length === 0 && missingAccessDetail.length === 0 && landmarks.length > 0 ? "kuat" : "bukti_belum_lengkap",
        summary: `${missingHours.length} titik belum punya jam buka pasti; ${missingAccessDetail.length} titik butuh detail akses lebih lengkap.`,
        metrics: [
          { label: "Jam buka belum pasti", value: String(missingHours.length) },
          { label: "Catatan akses singkat", value: String(missingAccessDetail.length) },
        ],
        uncertainty: "Keamanan trotoar, teduh, dan hambatan fisik hanya bisa dipastikan lewat survei langsung.",
      },
      {
        id: "evidence_readiness",
        label: "Bukti & kesiapan lapangan",
        status: structuralErrors.length === 0 && unverifiedOsm.length === 0 && provisionalAnswers.length === 0 ? "kuat" : "bukti_belum_lengkap",
        summary: `${unverifiedOsm.length} titik OSM disarankan dicek via Uji Lapangan; ${provisionalAnswers.length} tantangan berjawaban sementara.`,
        metrics: [
          { label: "Error struktur", value: String(structuralErrors.length) },
          { label: "Titik OSM", value: String(unverifiedOsm.length) },
        ],
        uncertainty: "Gunakan Uji Lapangan di Tahap 4 untuk mengonfirmasi kondisi nyata di lokasi.",
      },
    ];

    const mergedFindings = onlyFindingIds && previous
      ? [
          ...previous.findings.filter((f) => !onlyFindingIds.has(f.findingId)).map((f) => ({ ...f, draftRevision })),
          ...findings.filter((f) => onlyFindingIds.has(f.findingId)),
        ]
      : findings;

    const playtestReasons: string[] = [];
    if (structuralErrors.length > 0) playtestReasons.push(`${structuralErrors.length} kesalahan struktur wajib diperbaiki.`);
    if (fieldGateErrors.length > 0) playtestReasons.push(`${unverifiedOsm.length || fieldGateErrors.length} titik sumber peta menunggu cek lapangan manual.`);
    const publishReasons = [...playtestReasons];
    if (provisionalAnswers.length > 0) publishReasons.push(`${provisionalAnswers.length} tantangan masih memakai jawaban sementara.`);
    publishReasons.push("Publikasi dan penerimaan publik tetap memerlukan tinjauan manusia / gerbang rilis terpisah.");

    return {
      reviewId,
      packId,
      version,
      draftRevision,
      currentDraftRevision: draftRevision,
      stale: false,
      format: pack.meta.format,
      generatedAt: nowIso,
      mode,
      ...(fallbackReason ? { fallbackReason } : {}),
      privateGuideLocalOnly,
      readinessSeparation: {
        structural: {
          status: structuralErrors.length === 0 ? "passed" : "needs-fixes",
          errorCount: structuralErrors.length,
          warningCount: allWarnings.length,
          summary: structuralErrors.length === 0
            ? "Skema, aturan tim tanpa zona, batas, dan primitif tantangan valid."
            : `${structuralErrors.length} perbaikan struktur wajib sebelum lanjut.`,
        },
        privatePlaytest: {
          eligible: validation.ok,
          reasons: validation.ok ? ["Memenuhi gerbang validasi draf saat ini untuk membuka uji coba privat."] : playtestReasons,
        },
        publishing: {
          eligible: validation.ok && provisionalAnswers.length === 0,
          reasons: publishReasons,
        },
      },
      dimensions,
      findings: mergedFindings,
      surveyPlan,
      surveyDisclaimer: SURVEY_DISCLAIMER,
    };
  }

  // Hide & Seek or legacy v1 Claim compact semantic review
  const pois = snapshot.pois ?? [];
  const stations = snapshot.stations ?? [];
  const unverifiedPoints = [...pois, ...stations].filter((p) => p.source === "osm-curated" && p.fieldVerified !== true);
  if (pack.meta.format === "hide-and-seek") {
    const seek = pack as HideSeekRulebookPack;
    const photos = seek.investigationBook.families.photo?.items ?? [];
    const unverifiedPhotos = photos.filter((p) => p.fieldVerified !== true && p.aiProvenance);
    if (unverifiedPhotos.length > 0) {
      addFinding({
        findingId: "ev-seek-photos",
        dimension: "evidence_readiness",
        kind: "evidence_gap",
        priority: "tinggi",
        title: `${unverifiedPhotos.length} pertanyaan foto belum dicek lapangan`,
        affectedIds: unverifiedPhotos.map((p) => p.id),
        affectedLabels: unverifiedPhotos.map((p) => p.label),
        jumpTarget: { step: 3, kind: "question", id: unverifiedPhotos[0].id, label: "Buka Buku Pertanyaan" },
        observedEvidence: "Pertanyaan foto buatan AI wajib diverifikasi sebelum uji coba atau publikasi.",
        evidenceSource: "deterministic",
        possibleImpact: "Menahan gerbang validasi Hide & Seek.",
        recommendedAction: "Periksa keamanan sudut foto lalu catat hasil verifikasi di Langkah 3.",
        canProposeEdit: true,
        suggestedEditAction: "review_evidence",
        suggestedEditPrompt: "Perjelas instruksi keamanan sudut foto di ruang publik.",
        uncertainty: "Verifikasi foto harus dilakukan oleh manusia.",
      });
    }
    for (const p of photos.slice(0, 8)) {
      surveyPlan.push({
        id: `survey-${p.id}`,
        targetId: p.id,
        targetName: p.label,
        targetKind: "photo_question",
        alreadyFieldVerified: p.fieldVerified === true,
        fieldVerified: false,
        checks: [
          { key: "public", label: "Sudut foto dari ruang publik aman", why: "Menghindari area privat atau membocorkan data personal.", doneInPlan: prevSurveyDone.get(`${p.id}:public`) ?? false },
          { key: "clue", label: "Keadilan tingkat petunjuk", why: "Tidak terlalu samar dan tidak langsung mengungkap kode rahasia.", doneInPlan: prevSurveyDone.get(`${p.id}:clue`) ?? false },
        ],
      });
    }
  } else {
    const legacy = pack as ClaimRulebookPack;
    const triviaIds: string[] = [];
    const triviaLabels: string[] = [];
    for (const [key, list] of Object.entries(legacy.challenges.landmarkChallenges ?? {})) {
      for (const ch of list ?? []) {
        const prompt = "prompt" in ch.payload ? String(ch.payload.prompt) : "";
        if (REMOTE_TRIVIA_RE.test(prompt)) {
          triviaIds.push(ch.id);
          triviaLabels.push(`${ch.title} (${key})`);
        }
      }
    }
    if (triviaIds.length > 0) {
      addFinding({
        findingId: "adv-legacy-trivia",
        dimension: "discovery_quality",
        kind: "advisory",
        priority: "tinggi",
        title: "Tantangan terindikasi mengandalkan hafalan",
        affectedIds: triviaIds,
        affectedLabels: triviaLabels,
        jumpTarget: { step: 2, kind: "challenge", id: triviaIds[0], label: "Buka tantangan di Peta" },
        observedEvidence: `${triviaIds.length} tantangan memuat pola pertanyaan hafalan jarak jauh.`,
        evidenceSource: "deterministic",
        possibleImpact: "Mengurangi motivasi observasi langsung di lokasi.",
        recommendedAction: "Gunakan Sunting Terarah AI untuk mengubahnya ke pengamatan fisik.",
        canProposeEdit: true,
        suggestedEditAction: "fix_trivia",
        suggestedEditPrompt: "Ubah soal hafalan menjadi observasi fisik di lokasi.",
        uncertainty: "Deteksi berbasis pola bahasa.",
      });
    }
    for (const lm of legacy.geography.landmarks) {
      surveyPlan.push({
        id: `survey-${lm.id}`,
        targetId: lm.id,
        targetName: lm.name,
        targetKind: "landmark",
        alreadyFieldVerified: lm.fieldVerified === true,
        fieldVerified: false,
        checks: [
          { key: "access", label: "Akses publik & keselamatan", why: "Pastikan aman dan terbuka untuk pemain.", doneInPlan: prevSurveyDone.get(`${lm.id}:access`) ?? false },
        ],
      });
    }
  }

  if (unverifiedPoints.length > 0) {
    addFinding({
      findingId: "ev-osm-points",
      dimension: "evidence_readiness",
      kind: "evidence_gap",
      priority: "tinggi",
      title: `${unverifiedPoints.length} titik peta OSM menunggu cek lapangan`,
      affectedIds: unverifiedPoints.map((p) => p.id),
      affectedLabels: unverifiedPoints.map((p) => p.name),
      jumpTarget: { step: 2, kind: "poi", id: unverifiedPoints[0].id, label: "Buka Peta & Lokasi" },
      observedEvidence: "Titik kurasi OpenStreetMap belum dicentang terverifikasi lapangan.",
      evidenceSource: "deterministic",
      possibleImpact: "Menahan gerbang validasi draf.",
      recommendedAction: "Catat observasi nyata dan tanggal verifikasi pada tiap titik.",
      canProposeEdit: false,
      uncertainty: "Verifikasi lapangan selalu dilakukan manusia.",
    });
  }

  const dimensions: KelanaReviewDimension[] = [
    { id: "creative_alignment", label: "Keselarasan kreatif", status: plan ? "kuat" : "bukti_belum_lengkap", summary: plan ? `Tertaut ke rencana "${plan.title}" (v${plan.planVersion}).` : "Belum tertaut ke rencana Kelana AI.", metrics: [{ label: "Format", value: pack.meta.format === "hide-and-seek" ? "Hide & Seek" : "Claim (lama)" }], uncertainty: "Penilaian pengalaman tetap di tangan kreator." },
    { id: "discovery_quality", label: "Kualitas penemuan", status: findings.some((f) => f.dimension === "discovery_quality") ? "perlu_perhatian" : "kuat", summary: "Memeriksa pola pertanyaan hafalan dan kejelasan observasi.", metrics: [{ label: "Temuan", value: String(findings.filter((f) => f.dimension === "discovery_quality").length) }], uncertainty: "Berbasis teks draf saat ini." },
    { id: "gameplay_variety", label: "Variasi gameplay", status: "kuat", summary: "Mengikuti struktur buku pertanyaan/tantangan paket aktif.", metrics: [{ label: "POI", value: String(pois.length) }, { label: "Stasiun", value: String(stations.length) }], uncertainty: "Uji coba nyata dibutuhkan untuk menilai rasa variasi." },
    { id: "spatial_design", label: "Desain spasial", status: snapshot.boundaryPolygon.length >= 3 ? "kuat" : "perlu_perhatian", summary: `Area memuat ${stations.length} stasiun dan ${pois.length} POI.`, metrics: [{ label: "Titik batas", value: String(snapshot.boundaryPolygon.length) }], uncertainty: "Tidak menggantikan pemeriksaan rute jalan kaki." },
    { id: "pacing_difficulty", label: "Pacing & tingkat upaya", status: "bukti_belum_lengkap", summary: "Gunakan dry-run / sandbox untuk memverifikasi ritme sesi.", metrics: [{ label: "Peringatan", value: String(allWarnings.length) }], uncertainty: "Bukan jaminan keseimbangan permainan." },
    { id: "accessibility_safety", label: "Aksesibilitas & keamanan", status: unverifiedPoints.length ? "bukti_belum_lengkap" : "kuat", summary: "Pastikan seluruh titik dapat dijangkau dari area publik aman.", metrics: [{ label: "Belum dicek", value: String(unverifiedPoints.length) }], uncertainty: "Hanya bisa dipastikan lewat survei lapangan." },
    { id: "evidence_readiness", label: "Bukti & kesiapan lapangan", status: validation.ok ? "kuat" : "bukti_belum_lengkap", summary: `${structuralErrors.length} error struktur · ${fieldGateErrors.length} gerbang cek lapangan.`, metrics: [{ label: "Error wajib", value: String(allErrors.length) }], uncertainty: "Checklist survei tidak menandai terverifikasi." },
  ];

  const playtestReasons = validation.ok
    ? ["Memenuhi gerbang validasi draf saat ini."]
    : [
        ...(structuralErrors.length ? [`${structuralErrors.length} perbaikan struktur wajib.`] : []),
        ...(fieldGateErrors.length ? [`${fieldGateErrors.length} pengecekan lapangan wajib belum selesai.`] : []),
      ];

  return {
    reviewId,
    packId,
    version,
    draftRevision,
    currentDraftRevision: draftRevision,
    stale: false,
    format: pack.meta.format,
    generatedAt: nowIso,
    mode,
    ...(fallbackReason ? { fallbackReason } : {}),
    privateGuideLocalOnly,
    readinessSeparation: {
      structural: {
        status: structuralErrors.length === 0 ? "passed" : "needs-fixes",
        errorCount: structuralErrors.length,
        warningCount: allWarnings.length,
        summary: structuralErrors.length === 0 ? "Struktur dasar valid." : `${structuralErrors.length} perbaikan struktur wajib.`,
      },
      privatePlaytest: { eligible: validation.ok, reasons: playtestReasons },
      publishing: {
        eligible: validation.ok,
        reasons: [...playtestReasons, "Publikasi tetap memerlukan tinjauan editorial manusia."],
      },
    },
    dimensions,
    findings,
    surveyPlan,
    surveyDisclaimer: SURVEY_DISCLAIMER,
  };
}
