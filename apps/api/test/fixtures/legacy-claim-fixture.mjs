import { computeGeoSnapshotHash } from "../../dist/index.js";

/**
 * Isolated synthetic Claim test fixture for legacy validator, Studio, and #278
 * admission-denial regression tests. Never seeded as an official edition.
 */
export function buildSyntheticLegacyClaimFixture(options = {}) {
  const {
    packId = "qa-legacy-claim-fixture",
    version = 1,
    title = "Synthetic Legacy Claim QA",
    byline = "Kelana QA",
    priceIdr = 0,
    withZonePolygons = true,
    withCurse = false,
  } = options;

  const boundaryPolygon = [
    { latitude: -6.265, longitude: 106.785 },
    { latitude: -6.265, longitude: 106.835 },
    { latitude: -6.220, longitude: 106.835 },
    { latitude: -6.220, longitude: 106.785 },
  ];

  const zonePolygons = [
    {
      zoneId: "blok-m",
      ring: [
        { latitude: -6.252, longitude: 106.788 },
        { latitude: -6.252, longitude: 106.805 },
        { latitude: -6.238, longitude: 106.805 },
        { latitude: -6.238, longitude: 106.788 },
        { latitude: -6.252, longitude: 106.788 },
      ],
    },
    {
      zoneId: "senayan",
      ring: [
        { latitude: -6.236, longitude: 106.788 },
        { latitude: -6.236, longitude: 106.805 },
        { latitude: -6.222, longitude: 106.805 },
        { latitude: -6.222, longitude: 106.788 },
        { latitude: -6.236, longitude: 106.788 },
      ],
    },
    {
      zoneId: "senopati",
      ring: [
        { latitude: -6.252, longitude: 106.807 },
        { latitude: -6.252, longitude: 106.823 },
        { latitude: -6.238, longitude: 106.823 },
        { latitude: -6.238, longitude: 106.807 },
        { latitude: -6.252, longitude: 106.807 },
      ],
    },
    {
      zoneId: "scbd",
      ring: [
        { latitude: -6.236, longitude: 106.807 },
        { latitude: -6.236, longitude: 106.823 },
        { latitude: -6.222, longitude: 106.823 },
        { latitude: -6.222, longitude: 106.807 },
        { latitude: -6.236, longitude: 106.807 },
      ],
    },
  ];

  const snapshot = {
    id: withZonePolygons ? `${packId}-geo-v2` : `${packId}-geo`,
    hash: "",
    boundaryPolygon,
    startPoint: {
      id: "start-blok-m",
      name: "Pintu Utama Blok M QA",
      latitude: -6.244,
      longitude: 106.798,
      accessNotes: "Area pejalan kaki sintetis untuk pengujian.",
    },
    stations: [
      { id: "st-blok-m", name: "Stasiun Blok M QA", mode: "mrt", latitude: -6.2445, longitude: 106.7981 },
      { id: "st-senayan", name: "Stasiun Senayan QA", mode: "mrt", latitude: -6.2275, longitude: 106.8015 },
    ],
    pois: [
      { id: "poi-park-1", name: "Taman Uji A", category: "park", latitude: -6.243, longitude: 106.799 },
      { id: "poi-park-2", name: "Taman Uji B", category: "park", latitude: -6.228, longitude: 106.801 },
      { id: "poi-cafe-1", name: "Kopi Uji A", category: "cafe", latitude: -6.244, longitude: 106.812 },
      { id: "poi-cafe-2", name: "Kopi Uji B", category: "cafe", latitude: -6.229, longitude: 106.814 },
    ],
    attributions: [
      {
        source: "Synthetic QA Fixture",
        retrievedAt: "2026-11-30T00:00:00.000Z",
        notice: "Isolated synthetic test data only.",
      },
    ],
    ...(withZonePolygons ? { claimZonePolygons: zonePolygons } : {}),
  };
  snapshot.hash = computeGeoSnapshotHash(snapshot);

  const landmarks = [
    {
      id: "m-bloc",
      name: "M Bloc Space QA",
      zoneId: "blok-m",
      latitude: -6.2442,
      longitude: 106.7985,
      transitSummary: "Dekat MRT Blok M QA.",
      accessNotes: "Trotoar publik halaman depan.",
      publicHours: "08:00–21:00",
      estimatedTravelFromStartMs: 240_000,
      estimatedChallengeMs: 180_000,
    },
    {
      id: "taman-literasi",
      name: "Taman Literasi QA",
      zoneId: "blok-m",
      latitude: -6.2432,
      longitude: 106.7992,
      transitSummary: "Berjalan kaki dari MRT Blok M QA.",
      accessNotes: "Taman publik terbuka.",
      publicHours: "07:00–21:00",
      estimatedTravelFromStartMs: 300_000,
      estimatedChallengeMs: 180_000,
    },
    {
      id: "gbk-gate",
      name: "Gerbang Senayan QA",
      zoneId: "senayan",
      latitude: -6.2285,
      longitude: 106.8012,
      transitSummary: "Dekat MRT Senayan QA.",
      accessNotes: "Gerbang pejalan kaki utara.",
      publicHours: "06:00–21:00",
      estimatedTravelFromStartMs: 480_000,
      estimatedChallengeMs: 180_000,
    },
    {
      id: "senayan-plaza",
      name: "Plaza Senayan QA",
      zoneId: "senayan",
      latitude: -6.2265,
      longitude: 106.7995,
      transitSummary: "Berjalan kaki dari MRT Senayan QA.",
      accessNotes: "Halaman pintu utama.",
      publicHours: "09:00–21:00",
      estimatedTravelFromStartMs: 540_000,
      estimatedChallengeMs: 180_000,
    },
    {
      id: "senopati-corner",
      name: "Sudut Senopati QA",
      zoneId: "senopati",
      latitude: -6.2445,
      longitude: 106.8125,
      transitSummary: "Akses trotoar Jl. Senopati QA.",
      accessNotes: "Sudut jalan publik.",
      publicHours: "07:00–22:00",
      estimatedTravelFromStartMs: 480_000,
      estimatedChallengeMs: 180_000,
    },
    {
      id: "senopati-park",
      name: "Taman Senopati QA",
      zoneId: "senopati",
      latitude: -6.2465,
      longitude: 106.8145,
      transitSummary: "Berjalan kaki di koridor Senopati QA.",
      accessNotes: "Taman kota terbuka.",
      publicHours: "07:00–20:00",
      estimatedTravelFromStartMs: 540_000,
      estimatedChallengeMs: 180_000,
    },
    {
      id: "scbd-walk",
      name: "Jalur SCBD QA",
      zoneId: "scbd",
      latitude: -6.2288,
      longitude: 106.8122,
      transitSummary: "Jalur pedestrian koridor SCBD QA.",
      accessNotes: "Trotoar publik sepanjang blok utama.",
      publicHours: "07:00–21:00",
      estimatedTravelFromStartMs: 540_000,
      estimatedChallengeMs: 180_000,
    },
    {
      id: "scbd-plaza",
      name: "Alun SCBD QA",
      zoneId: "scbd",
      latitude: -6.2268,
      longitude: 106.8148,
      transitSummary: "Berjalan kaki dari jalur SCBD QA.",
      accessNotes: "Lapangan pejalan kaki publik.",
      publicHours: "07:00–21:00",
      estimatedTravelFromStartMs: 600_000,
      estimatedChallengeMs: 180_000,
    },
  ];

  const landmarkChallenges = {};
  for (const lm of landmarks) {
    landmarkChallenges[lm.id] = [
      {
        id: `ch-${lm.id}`,
        title: `Observasi ${lm.name}`,
        verificationNotes: "Terlihat langsung dari trotoar depan.",
        reviewed: true,
        reviewedAt: "2026-11-30",
        learningFact: `${lm.name} adalah titik referensi pengujian sintetis.`,
        payload: {
          primitive: "observation_mcq",
          prompt: `Apa kode lokasi untuk ${lm.name}?`,
          choices: [
            { id: "a", label: lm.id.toUpperCase() },
            { id: "b", label: "KODE-LAIN-1" },
            { id: "c", label: "KODE-LAIN-2" },
          ],
          correctChoiceId: "a",
        },
      },
    ];
  }

  const cards = [
    {
      id: "shield-card",
      title: "Perisai Landmark",
      description: "Melindungi landmark dari perebutan sementara.",
      copies: 6,
      effect: { primitive: "shield_claim", durationMs: 10 * 60_000 },
    },
    {
      id: "lock-card",
      title: "Kunci Permanen",
      description: "Mengunci landmark milikmu secara permanen.",
      copies: 6,
      effect: { primitive: "instant_lock" },
    },
  ];

  if (withCurse) {
    cards.push({
      id: "curse-detour",
      title: "Hambatan Rute",
      description: "Menunda perebutan sementara untuk lawan.",
      copies: 4,
      effect: {
        primitive: "sabotage_curse",
        blockerType: "block_steals",
        clearCondition: { type: "honor_task", instruction: "Berjalan 50 langkah di trotoar aman." },
      },
    });
  }

  const pack = {
    meta: {
      schemaVersion: "claim-city-rulebook-v1",
      packId,
      version,
      format: "claim-the-city",
      title,
      byline,
      cityLabel: "Jakarta Selatan (QA)",
      difficulty: "starter",
      priceIdr,
      isOfficial: false,
      summary: "Fixture sintetis terisolasi untuk uji regresi Claim the City.",
    },
    session: {
      minPlayers: 1,
      maxPlayers: 8,
      teamMode: "ffa",
      requireStartCheckIn: false,
      durationMs: 90 * 60_000,
      soloTargets: { lockedLandmarks: 4, distinctZones: 2 },
    },
    geography: {
      geoSnapshotId: snapshot.id,
      geoSnapshotHash: snapshot.hash,
      checkInRadiusMeters: 60,
      maxGpsAccuracyMeters: 50,
      maxGpsFixAgeMs: 20_000,
      allowedTransitModes: ["walk", "mrt"],
      zones: [
        { id: "blok-m", name: "Blok M", label: "BM" },
        { id: "senayan", name: "Senayan", label: "SN" },
        { id: "senopati", name: "Senopati", label: "SP" },
        { id: "scbd", name: "SCBD", label: "SC" },
      ],
      landmarks,
    },
    claiming: {
      claimWeight: 1,
      lockWeight: 2,
      stealLocksImmediately: true,
      multiplayerFailPolicy: "cooldown_ms",
      soloFailPolicy: "cooldown_ms",
      failCooldownMs: 3 * 60_000,
      broadcastFailAlert: true,
    },
    challenges: {
      challengeMode: "per_landmark",
      landmarkChallenges,
      backupPool: [
        {
          id: "backup-photo",
          title: "Bukti Foto Cadangan",
          verificationNotes: "Ambil dari ruang publik terbuka.",
          reviewed: true,
          reviewedAt: "2026-11-30",
          payload: {
            primitive: "photo_proof",
            prompt: "Ambil foto papan penanda area dari trotoar.",
            verificationMode: "rival_or_timeout",
            autoApproveMs: 2 * 60_000,
          },
        },
      ],
    },
    tacticalDeck: {
      enabled: true,
      maxHandSize: 3,
      drawTriggers: {
        onLock: true,
        onSteal: true,
        onBoldChallenge: true,
      },
      maxActiveCursesPerTarget: 1,
      cards,
    },
  };

  return { pack, snapshot, zonePolygons };
}
