export function claimTeamDraft(packId = "qa-team-claim") {
  const snapshot = {
    id: "qa-team-map", hash: "",
    boundaryPolygon: [
      { latitude: -6.26, longitude: 106.79 },
      { latitude: -6.26, longitude: 106.81 },
      { latitude: -6.24, longitude: 106.81 },
      { latitude: -6.24, longitude: 106.79 },
    ],
    startPoint: {
      id: "gate", name: "Pintu Uji", latitude: -6.25, longitude: 106.8,
      accessNotes: "Jalur pejalan kaki.",
    },
    stations: [], pois: [],
    attributions: [{ source: "Synthetic QA map", retrievedAt: "2026-11-30", notice: "Fixture only" }],
  };
  return {
    snapshot,
    pack: {
      meta: {
        format: "claim-the-city", schemaVersion: "claim-city-rulebook-v2",
        packId, version: 1, isOfficial: false, title: "Jelajah Tim QA",
        byline: "Kelana QA", cityLabel: "Jakarta", difficulty: "starter", priceIdr: 0, summary: "",
      },
      session: { minTeams: 2, maxTeams: 4, minTeamSize: 2, maxTeamSize: 3, durationMs: 120 * 60_000 },
      geography: {
        checkInRadiusMeters: 50, maxGpsAccuracyMeters: 50, maxGpsFixAgeMs: 15_000,
        allowedTransitModes: ["walk"], geoSnapshotId: snapshot.id, geoSnapshotHash: snapshot.hash,
        landmarks: [{
          id: "q1", name: "Taman Uji", latitude: -6.247, longitude: 106.804,
          transitSummary: "", accessNotes: "Pintu umum.", publicHours: "08:00–17:00",
        }],
      },
    },
  };
}
