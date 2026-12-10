import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyClaimEngineAction, computeGeoSnapshotHash, createClaimEngineMatch, createSoloServer,
  loadOfficialClaimPacks, loadOfficialSeekPacks, validateClaimRulebook,
} from "../dist/index.js";
import { validateClaimZoneGeometry } from "../dist/claim-engine/claim-zone-geometry.js";
import { createTestCommunity, makeClient, signInWithSandboxOtp } from "./auth-client.mjs";
import { buildSyntheticLegacyClaimFixture } from "./fixtures/legacy-claim-fixture.mjs";

const coord = (longitude, latitude) => ({ longitude, latitude });
const rectangle = (left, bottom, right, top) =>
  [coord(left, bottom), coord(right, bottom), coord(right, top), coord(left, top), coord(left, bottom)];
const boundary = rectangle(100, 2, 100.08, 2.08).slice(0, -1);
const a = { zoneId: "west", ring: rectangle(100.01, 2.01, 100.04, 2.04) };
const b = { zoneId: "east", ring: rectangle(100.04, 2.01, 100.067, 2.044) };
const points = [
  { ...coord(100.025, 2.02), zoneId: "west", name: "Pintu Barat" },
  { ...coord(100.04, 2.03), zoneId: "east", name: "Pintu di Garis Bersama" },
];
function report(shapes, landmarks = points, outer = boundary, required = true) {
  const issues = [];
  validateClaimZoneGeometry(shapes, new Set(["west", "east"]), landmarks, outer, required,
    (code, path, message) => issues.push({ code, path, message }));
  return issues;
}

test("shared edges and boundary landmarks are valid, while overlapping interiors are rejected", () => {
  assert.deepEqual(report([a, b]), []);
  assert.deepEqual(report([a, { ...b, ring: [...b.ring].reverse() }]), []);
  assert.ok(report([a, { ...b, ring: rectangle(100.03, 2.02, 100.06, 2.04) }]).some(issue => issue.code === "overlapping-zone-polygons"));
  assert.ok(report([a, { ...b, ring: a.ring }]).some(issue => issue.code === "overlapping-zone-polygons"));
  assert.ok(report([a, { ...b, ring: [coord(100.01, 2.01), coord(100.04, 2.025), coord(100.025, 2.04), coord(100.01, 2.01)] }])
    .some(issue => issue.code === "overlapping-zone-polygons"));
});

test("zone polygons validate shape, cardinality, assignment and containment including a concave boundary", () => {
  for (const ring of [
    a.ring.slice(0, -1),
    [a.ring[0], a.ring[2], a.ring[1], a.ring[3], a.ring[0]],
    [a.ring[0], coord(100.025, 2.01), a.ring[1], a.ring[0]],
    [a.ring[0], a.ring[0], a.ring[1], a.ring[3], a.ring[0]],
    [a.ring[0], coord(270, 2), a.ring[2], a.ring[0]],
    Array.from({ length: 50 }, () => a.ring[0]),
  ]) assert.ok(report([{ ...a, ring }, b]).some(issue => issue.code === "invalid-zone-polygon"));
  assert.ok(report([a]).some(issue => issue.code === "missing-zone-polygon" && issue.path.endsWith(".east")));
  assert.ok(report([a, b, b]).some(issue => issue.code === "duplicate-zone-polygon"));
  assert.ok(report([a, b, { ...b, zoneId: "orphan" }]).some(issue => issue.code === "unknown-zone-polygon"));
  assert.ok(report(Array.from({ length: 33 }, () => b)).some(issue => issue.code === "invalid-zone-polygons"));
  assert.ok(report([a, b], [{ ...points[0], longitude: 100.06 }]).some(issue =>
    issue.code === "landmark-outside-zone-polygon" && issue.path.endsWith(".west")));
  assert.ok(report([a, { ...b, ring: rectangle(100.04, 2.01, 100.09, 2.044) }]).some(issue => issue.code === "zone-polygon-outside-boundary"));
  const indented = [coord(100, 2), coord(100.08, 2), coord(100.08, 2.08), coord(100.047, 2.08),
    coord(100.047, 2.037), coord(100.033, 2.037), coord(100.033, 2.08), coord(100, 2.08)];
  const acrossIndent = { ...a, ring: rectangle(100.02, 2.05, 100.065, 2.06) };
  assert.ok(report([acrossIndent, b], [], indented).some(issue => issue.code === "zone-polygon-outside-boundary"));
  assert.deepEqual(report(undefined, points, boundary, false), []);
  assert.equal(report(undefined).filter(issue => issue.code === "missing-zone-polygon").length, 2);
});

const syntheticV1 = buildSyntheticLegacyClaimFixture({ packId: "qa-zone-geometry-fixture", version: 1, withZonePolygons: false });
const syntheticV2 = buildSyntheticLegacyClaimFixture({ packId: "qa-zone-geometry-fixture", version: 2, withZonePolygons: true });
const editions = [syntheticV1, syntheticV2];
const compact = version => editions.find(item => item.pack.meta.version === version);
const now = 1_800_000_000_000;

test("synthetic v1 and v2 remain immutable and shapes hash with the snapshot, including a shifted city", () => {
  assert.deepEqual(loadOfficialClaimPacks(), []);
  for (const { pack, snapshot } of editions) {
    assert.equal(validateClaimRulebook(pack, snapshot, { requireZonePolygons: pack.meta.version === 2 }).ok, true);
    assert.equal(snapshot.hash, computeGeoSnapshotHash(snapshot));
    assert.equal(pack.geography.geoSnapshotHash, snapshot.hash);
    assert.equal(snapshot.claimZonePolygons?.length, pack.meta.version === 2 ? pack.geography.zones.length : undefined);
  }
  const revision = structuredClone(compact(2));
  const shift = point => { point.latitude -= 0.47; point.longitude += 0.82; };
  revision.pack.meta.cityLabel = "Kota Sagara";
  revision.pack.geography.landmarks.forEach(shift);
  revision.snapshot.boundaryPolygon.forEach(shift);
  revision.snapshot.claimZonePolygons.forEach(shape => shape.ring.forEach(shift));
  revision.snapshot.stations.forEach(shift);
  revision.snapshot.pois.forEach(shift);
  shift(revision.snapshot.startPoint);
  revision.pack.geography.geoSnapshotHash = revision.snapshot.hash = computeGeoSnapshotHash(revision.snapshot);
  assert.ok(validateClaimRulebook(revision.pack, revision.snapshot, { requireZonePolygons: true }).ok);
  revision.snapshot.claimZonePolygons[0].ring[1].longitude += 0.0002;
  assert.notEqual(revision.snapshot.hash, computeGeoSnapshotHash(revision.snapshot));
});

const fix = ({ latitude, longitude }, timestamp) => ({ latitude, longitude, accuracy: 5, timestamp });
test("v2 territory leaves check-in, challenge scoring and outcomes identical to v1", () => {
  function play(version) {
    const { pack, snapshot } = compact(version);
    const match = createClaimEngineMatch({
      pack, snapshot, code: "ZONEQA", mode: "solo", hostSeatId: "creator", hostName: "Creator",
      hostCredentialHash: "fixture", rngInt: () => 0,
    });
    const landmark = pack.geography.landmarks.find(item => item.id === "m-bloc");
    let index = 0;
    const playAction = (action, at = now) => {
      const res = applyClaimEngineAction(match, "creator", { ...action, actionId: `zone-${index++}` }, at);
      assert.equal(res.error, undefined);
      return res.room;
    };
    playAction({ type: "check-in-start", fix: fix(snapshot.startPoint, now) });
    playAction({ type: "ready", ready: true });
    playAction({ type: "start" });
    playAction({ type: "check-in-landmark", landmarkId: landmark.id, fix: fix(landmark, now + 1_000) }, now + 1_000);
    const result = playAction({ type: "submit-challenge", landmarkId: landmark.id, choiceId: "a" }, now + 2_000);
    const completed = applyClaimEngineAction(match, "creator", { type: "ready", ready: true, actionId: "late" }, result.deadline).room;
    return { zones: result.zones, standings: result.standings, progress: result.soloProgress, outcome: completed.outcome };
  }
  assert.deepEqual(play(2), play(1));
});

test("Hide & Seek room payloads expose public geometry and Studio keeps missing-shape Claim drafts editable", async t => {
  const server = createSoloServer({ databasePath: ":memory:", now: () => now, allowSandboxAuthOtp: true });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const creator = makeClient(`http://127.0.0.1:${server.address().port}`);
  await signInWithSandboxOtp(creator, "zone-creator@kelana.test");
  const route = "/api/rulebooks";
  for (const { pack, snapshot } of loadOfficialSeekPacks()) {
    const { packId, version } = pack.meta;
    const created = await creator.post(route, { type: "create-free-room", packId, version, hostName: "Geometry tester" });
    assert.equal(created.status, 200);
    const view = await creator.get(`${route}/rooms/${created.body.roomCode}`);
    assert.equal(view.status, 200);
    const { publicBoard } = view.body;
    assert.deepEqual(publicBoard.boundaryPolygon, snapshot.boundaryPolygon);
    assert.ok(publicBoard.boundaryPolygon.every(point => Object.keys(point).sort().join() === "latitude,longitude"));
    assert.deepEqual(publicBoard.stations.map(station => station.id),
      snapshot.stations.filter(station => station.eligibleHidingAnchor).map(station => station.id));
    assert.ok(publicBoard.stations.every(station => Object.keys(station).sort().join() === "id,latitude,longitude,name,transitLines"));
    assert.doesNotMatch(JSON.stringify(publicBoard), /verificationNotes|acceptedAnswers|credentialHash|eligibleHidingAnchor/);
  }
  const draftId = "zone-polygon-draft";
  const draftFixture = buildSyntheticLegacyClaimFixture({ packId: draftId, title: "Zone Tester", byline: "Creator", priceIdr: 0, withZonePolygons: true });
  const cloned = await creator.post(route, {
    communitySlug: await createTestCommunity(creator), type: "save-draft", pack: draftFixture.pack, snapshot: draftFixture.snapshot });
  assert.equal(cloned.status, 200);
  const original = cloned.body.record;
  const missing = { ...original.snapshot };
  delete missing.claimZonePolygons;
  const save = await creator.post(route, { type: "save-draft", pack: original.pack, snapshot: missing, rehashSnapshot: true });
  assert.equal(save.status, 200);
  assert.ok(save.body.validation.errors.some(issue => issue.code === "missing-zone-polygon"));
  const review = () => creator.post(route, { type: "submit-draft", packId: draftId, version: 1 });
  assert.equal((await review()).body.error, "validation-failed");
  assert.ok((await creator.post(route, {
    type: "save-draft", pack: original.pack, snapshot: original.snapshot, rehashSnapshot: true,
  })).body.validation.ok);
  assert.equal((await review()).status, 200);
});
