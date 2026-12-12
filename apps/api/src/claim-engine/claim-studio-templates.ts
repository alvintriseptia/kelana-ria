import type { ClaimTeamRulebookPack, GeoSnapshot, StudioTemplateSummary } from "@kelana-ria/contracts";
import { computeGeoSnapshotHash } from "../seek-engine/rulebook-validator.js";
import { validateClaimStudioReadiness } from "./claim-team-validator.js";

export type BuiltInClaimTemplate = {
  summary: StudioTemplateSummary;
  pack: ClaimTeamRulebookPack;
  snapshot: GeoSnapshot;
};

export const DEMO_BLOK_M_TEMPLATE_ID = "demo-blok-m-claim";

function buildDemoBlokMTemplate(): BuiltInClaimTemplate {
  const snapshotBase: Omit<GeoSnapshot, "hash"> = {
    id: `${DEMO_BLOK_M_TEMPLATE_ID}-geo`,
    boundaryPolygon: [
      { latitude: -6.2345, longitude: 106.7910 },
      { latitude: -6.2345, longitude: 106.8045 },
      { latitude: -6.2485, longitude: 106.8045 },
      { latitude: -6.2485, longitude: 106.7910 },
    ],
    startPoint: {
      id: "bm-demo-start",
      name: "Taman Literasi Martha Christina Tiahahu",
      latitude: -6.2442,
      longitude: 106.7988,
      accessNotes: "Plaza terbuka gratis di dekat Stasiun MRT Blok M BCA, jalur landai ramah pejalan kaki.",
    },
    stations: [
      {
        id: "mrt-blok-m-bca",
        name: "MRT Blok M BCA",
        latitude: -6.24438,
        longitude: 106.79812,
        transitLines: ["MRT Utara-Selatan"],
        attributes: {},
        eligibleHidingAnchor: false,
        accessNotes: "Akses pejalan kaki langsung menuju Taman Literasi dan Blok M Plaza.",
        publicHours: "05:00–24:00 WIB",
      },
      {
        id: "mrt-asean",
        name: "MRT ASEAN",
        latitude: -6.23874,
        longitude: 106.79844,
        transitLines: ["MRT Utara-Selatan"],
        attributes: {},
        eligibleHidingAnchor: false,
        accessNotes: "Terhubung langsung ke jembatan integrasi CSW–ASEAN.",
        publicHours: "05:00–24:00 WIB",
      },
      {
        id: "tj-blok-m",
        name: "Halte Transjakarta Blok M",
        latitude: -6.24354,
        longitude: 106.80172,
        transitLines: ["Koridor 1"],
        attributes: {},
        eligibleHidingAnchor: false,
        accessNotes: "Simpul Transjakarta di sisi timur kawasan Blok M.",
        publicHours: "05:00–23:00 WIB",
      },
    ],
    pois: [
      {
        id: "bm-taman-literasi",
        name: "Taman Literasi Martha Christina Tiahahu",
        latitude: -6.2442,
        longitude: 106.7988,
        category: "park",
        source: "manual",
      },
      {
        id: "bm-m-bloc",
        name: "M Bloc Space",
        latitude: -6.24645,
        longitude: 106.7979,
        category: "cultural",
        source: "manual",
      },
      {
        id: "bm-blok-m-plaza",
        name: "Blok M Plaza & Akses MRT",
        latitude: -6.24435,
        longitude: 106.7975,
        category: "transit",
        source: "manual",
      },
      {
        id: "bm-csw-asean",
        name: "Kawasan Integrasi CSW–ASEAN",
        latitude: -6.2389,
        longitude: 106.79855,
        category: "transit",
        source: "manual",
      },
      {
        id: "bm-little-tokyo",
        name: "Koridor Melawai (Little Tokyo)",
        latitude: -6.24585,
        longitude: 106.8014,
        category: "landmark",
        source: "manual",
      },
      {
        id: "bm-taman-ayodya",
        name: "Taman Bendera Pusaka (Ayodya)",
        latitude: -6.24525,
        longitude: 106.79385,
        category: "park",
        source: "manual",
      },
    ],
    attributions: [
      {
        source: "manual",
        retrievedAt: "2026-12-06T00:00:00.000Z",
        notice: "Templat Blok M Kelana Ria untuk penyusunan edisi Claim the City.",
      },
    ],
  };

  const hash = computeGeoSnapshotHash(snapshotBase);
  const snapshot: GeoSnapshot = { ...snapshotBase, hash };

  const pack: ClaimTeamRulebookPack = {
    meta: {
      schemaVersion: "claim-city-rulebook-v2",
      format: "claim-the-city",
      packId: DEMO_BLOK_M_TEMPLATE_ID,
      version: 1,
      title: "Blok M Cepat (Templat Claim the City)",
      byline: "Kelana Ria",
      summary: "Templat 6 landmark ikonik Blok M dengan variasi tantangan pilihan ganda, isian observasi, dan bukti foto. Siap dimainkan mulai 2 tim (1+ pemain/tim).",
      cityLabel: "Blok M, Jakarta Selatan",
      difficulty: "starter",
      isOfficial: false,
      priceIdr: 35000,
    },
    session: {
      minTeams: 2,
      maxTeams: 4,
      minTeamSize: 1,
      maxTeamSize: 4,
      durationMs: 10 * 60_000,
      ownershipPolicy: "contestable",
      tacticalDeckPreset: "standard",
      rewardPolicy: "standard",
    },
    geography: {
      checkInRadiusMeters: 45,
      maxGpsAccuracyMeters: 45,
      maxGpsFixAgeMs: 30_000,
      allowedTransitModes: ["walk", "mrt", "transjakarta"],
      geoSnapshotId: snapshot.id,
      geoSnapshotHash: snapshot.hash,
      landmarks: [
        {
          id: "bm-taman-literasi",
          name: "Taman Literasi Martha Christina Tiahahu",
          district: "Melawai",
          latitude: -6.2442,
          longitude: 106.7988,
          transitSummary: "1 menit jalan kaki dari MRT Blok M BCA.",
          accessNotes: "Taman publik gratis dan terbuka; tidak perlu tiket atau belanja.",
          publicHours: "07:00–22:00 WIB",
          interactionRadiusMeters: 45,
          source: "manual",
          challenge: {
            timeLimitMs: 180_000,
            effortMinutes: 4,
            narrativeHook: "Ruang baca dan panggung terbuka di jantung TOD Blok M.",
            learningExplanation: "Taman Literasi memadukan ruang baca publik, panggung terbuka, dan konektivitas MRT Blok M BCA tanpa batas tiket.",
            steps: [
              {
                primitive: "observation_mcq",
                prompt: "Dari jalur datar di plaza taman, bagaimana susunan tempat duduk amfiteater terhadap panggung terbuka?",
                choices: [
                  { id: "a", label: "Berundak naik menghadap panggung terbuka" },
                  { id: "b", label: "Semua baris sejajar pada satu permukaan datar" },
                  { id: "c", label: "Menghadap keluar taman dari lantai atas paviliun" },
                  { id: "d", label: "Lebih rendah daripada panggung di tepi kolam" },
                ],
                correctChoiceId: "a",
              },
            ],
          },
        },
        {
          id: "bm-m-bloc",
          name: "M Bloc Space",
          district: "Melawai",
          latitude: -6.24645,
          longitude: 106.7979,
          transitSummary: "3 menit jalan kaki ke selatan dari MRT Blok M BCA.",
          accessNotes: "Amati dari trotoar publik Jl. Panglima Polim tanpa wajib masuk tenant.",
          publicHours: "10:00–22:00 WIB",
          interactionRadiusMeters: 45,
          source: "manual",
          challenge: {
            timeLimitMs: 180_000,
            effortMinutes: 5,
            narrativeHook: "Bekas rumah dinas Peruri 1950-an yang hidup kembali sebagai ruang kreatif.",
            learningExplanation: "Alih fungsi kompleks rumah dinas Peruri mempertahankan fasad rendah 2 lantai bergaya modernis 1950-an sebagai ruang publik kreatif.",
            steps: [
              {
                primitive: "observation_input",
                prompt: "Kompleks deretan bangunan rendah M Bloc Space dulunya merupakan rumah dinas karyawan BUMN percetakan uang. Ketik nama singkat BUMN tersebut (6 huruf).",
                inputMode: "text",
                acceptedAnswers: ["Peruri", "PERURI", "Perum Peruri", "PN Peruri"],
              },
              {
                primitive: "observation_input",
                prompt: "Amati ketinggian deretan unit rumah dinas lama di sisi depan M Bloc Space. Berapa lantai bangunan utamanya? Tuliskan angkanya saja.",
                inputMode: "number",
                acceptedAnswers: ["2"],
              },
            ],
          },
        },
        {
          id: "bm-blok-m-plaza",
          name: "Blok M Plaza & Akses MRT",
          district: "Kramat Pela",
          latitude: -6.24435,
          longitude: 106.7975,
          transitSummary: "Tersambung langsung dengan pintu masuk Stasiun MRT Blok M BCA.",
          accessNotes: "Titik pengamatan berada di selasar luar dan jembatan penghubung publik.",
          publicHours: "07:00–22:00 WIB",
          interactionRadiusMeters: 45,
          source: "manual",
          challenge: {
            timeLimitMs: 180_000,
            effortMinutes: 6,
            narrativeHook: "Ikon pusat perbelanjaan 1990-an yang terhubung langsung ke kereta modern.",
            learningExplanation: "Stasiun MRT Blok M BCA menjadi penghubung langsung pejalan kaki antara angkutan rel dan koridor Blok M Plaza.",
            steps: [
              {
                primitive: "observation_input",
                prompt: "Sebutkan nama moda kereta perkotaan tiga huruf yang terhubung langsung dengan selasar Blok M Plaza.",
                inputMode: "text",
                acceptedAnswers: ["MRT", "mrt", "MRT Jakarta"],
              },
            ],
          },
        },
        {
          id: "bm-csw-asean",
          name: "Kawasan Integrasi CSW–ASEAN",
          district: "Selong",
          latitude: -6.2389,
          longitude: 106.79855,
          transitSummary: "6 menit jalan kaki ke utara menuju simpang CSW–ASEAN.",
          accessNotes: "Amati dari trotoar luar simpang Jl. Sisingamangaraja – Trunojoyo.",
          publicHours: "24 jam area trotoar luar",
          interactionRadiusMeters: 45,
          source: "manual",
          challenge: {
            timeLimitMs: 180_000,
            effortMinutes: 7,
            narrativeHook: "Cakram layang yang mempertemukan rencana kota 1948 dan transit abad ke-21.",
            learningExplanation: "CSW (Centrale Stichting Wederopbouw) merupakan badan perancang Kebayoran Baru tahun 1948 yang kini menjadi simpul MRT dan Transjakarta.",
            steps: [
              {
                primitive: "observation_mcq",
                prompt: "Apa fungsi utama struktur melingkar layang di simpang CSW–ASEAN?",
                choices: [
                  { id: "a", label: "Memisahkan jalur kendaraan pribadi agar tidak berhenti di lampu merah" },
                  { id: "b", label: "Menjadi jembatan khusus pesepeda antar-taman kota" },
                  { id: "c", label: "Menghubungkan jalur MRT dan koridor Transjakarta dalam satu simpul transit" },
                  { id: "d", label: "Menampung area parkir bertingkat di atas persimpangan" },
                ],
                correctChoiceId: "c",
              },
            ],
          },
        },
        {
          id: "bm-little-tokyo",
          name: "Koridor Melawai (Little Tokyo)",
          district: "Melawai",
          latitude: -6.24585,
          longitude: 106.8014,
          transitSummary: "4 menit jalan kaki ke timur dari Taman Literasi.",
          accessNotes: "Berhenti di trotoar publik koridor Melawai; tidak perlu masuk restoran.",
          publicHours: "09:00–22:00 WIB",
          interactionRadiusMeters: 45,
          source: "manual",
          challenge: {
            timeLimitMs: 180_000,
            effortMinutes: 5,
            narrativeHook: "Papan nama dwibahasa dan suasana kuliner khas di gang Melawai.",
            learningExplanation: "Koridor Melawai tumbuh sejak 1980-an sebagai kantong kuliner dan budaya Jepang paling dikenal di Jakarta Selatan.",
            steps: [
              {
                primitive: "photo_proof",
                prompt: "Ambil foto suasana koridor atau papan nama khas di area Melawai dari trotoar publik (tanpa mengganggu pengunjung).",
              },
            ],
          },
        },
        {
          id: "bm-taman-ayodya",
          name: "Taman Bendera Pusaka (Ayodya)",
          district: "Kramat Pela",
          latitude: -6.24525,
          longitude: 106.79385,
          transitSummary: "7 menit jalan kaki ke barat melalui Jl. Mahakam – Barito.",
          accessNotes: "Taman publik gratis di sekitar kolam dan jalur pedestrian Barito.",
          publicHours: "06:00–21:00 WIB",
          interactionRadiusMeters: 45,
          source: "manual",
          challenge: {
            timeLimitMs: 180_000,
            effortMinutes: 9,
            narrativeHook: "Oase kolam kota yang dulu dikenal sebagai Pasar Bunga Barito.",
            learningExplanation: "Taman Ayodya kini terhubung dalam koridor hijau Taman Bendera Pusaka yang menyatukan jalur pejalan kaki Kebayoran Baru.",
            steps: [
              {
                primitive: "observation_mcq",
                prompt: "Unsur lanskap utama apa yang menjadi pusat taman di sisi Barito ini?",
                choices: [
                  { id: "a", label: "Lapangan beton terbuka tanpa pepohonan dan air" },
                  { id: "b", label: "Kolam terbuka dengan penyangga tanaman tepi dan jalur jalan kaki mengelilinginya" },
                  { id: "c", label: "Deretan kios tertutup yang membatasi tepi taman" },
                  { id: "d", label: "Jalur lintasan kendaraan yang melingkari pusat taman" },
                ],
                correctChoiceId: "b",
              },
              {
                primitive: "photo_proof",
                prompt: "Ambil foto sudut hijau atau jalur pedestrian taman dari area publik.",
              },
            ],
          },
        },
      ],
    },
  };

  const readiness = validateClaimStudioReadiness(pack, snapshot);
  if (!readiness.ok) {
    throw new Error(
      `Built-in Claim template "${DEMO_BLOK_M_TEMPLATE_ID}" failed validation: ` +
        readiness.errors.map(issue => `${issue.code}:${issue.path}`).join(", "),
    );
  }

  return {
    summary: {
      packId: DEMO_BLOK_M_TEMPLATE_ID,
      title: pack.meta.title,
      format: "claim-the-city",
      isOfficial: true,
      builtIn: true,
      description: "6 landmark Blok M siap pakai · 10 menit · 2+ tim (1+ pemain/tim)",
    },
    pack,
    snapshot,
  };
}

const BUILT_IN_CLAIM_TEMPLATES: readonly BuiltInClaimTemplate[] = [buildDemoBlokMTemplate()];

export function listBuiltInClaimTemplates(): StudioTemplateSummary[] {
  return BUILT_IN_CLAIM_TEMPLATES.map(item => ({ ...item.summary }));
}

export function findBuiltInClaimTemplate(packId: string): BuiltInClaimTemplate | undefined {
  return BUILT_IN_CLAIM_TEMPLATES.find(item => item.summary.packId === packId);
}
