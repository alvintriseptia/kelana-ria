import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createMapBudget } from "../dist/map-budget.js";
import * as osm from "../dist/osm-poi-curator.js";

const point = (latitude, longitude) => ({ latitude, longitude });
const boundaryPolygon = [point(-6.19, 106.81), point(-6.19, 106.84), point(-6.16, 106.84), point(-6.16, 106.81)];
const draft = { boundaryPolygon, cityLabel: "Jakarta" };
const now = Date.UTC(2026, 10, 28);
const nominatim = (name, osm_id, lat = "-6.1754", lon = "106.8272", overrides = {}) => ({
  place_id: osm_id + 1_000_000, osm_type: "node", osm_id, lat, lon, name,
  display_name: `${name}, Jakarta, Indonesia`, category: "tourism", type: "museum",
  address: { city: "Jakarta", country_code: "id" }, ...overrides,
});
const places = (...names) => names.map((name, i) => ({ clientKey: `p${i + 1}`, name }));

test("hosted place search without an approved endpoint keeps names unresolved and avoids public OSM traffic", async () => {
  let calls = 0;
  const requested = places("City Museum");
  const result = await osm.resolvePlaceNamesFromOsm({ ...draft, places: requested }, {
    allowPublicEndpoints: false, nominatimApiUrl: "https://nominatim.openstreetmap.org/search",
    fetchImpl: async () => { calls++; return Response.json([]); },
  });
  assert.deepEqual(result, requested.map(item => ({ ...item, status: "unresolved" })));
  assert.equal(calls, 0);
});

test("recorded search classifies exact, outside, misleading and ambiguous names without inventing coordinates", async () => {
  assert.equal(typeof osm.resolvePlaceNamesFromOsm, "function");
  const results = await osm.resolvePlaceNamesFromOsm({
    ...draft,
    places: places("City Museum", "North Museum", "Garden", "Twin Museum", "Closed Museum", "Remote Museum", "Broken Museum"),
    zones: [{ id: "west", centroid: point(-6.18, 106.813) }, { id: "center", landmarks: [point(-6.175, 106.828)] }],
  }, {
    mode: "recorded-rehearsal",
    fetchImpl: async () => assert.fail("Recorded mode must not contact the provider"),
    recordedResults: {
      "City Museum": [nominatim("Museum Kota", 10, undefined, undefined, {
        namedetails: { "name:en": "City Museum" }, extratags: { access: "public", opening_hours: "Tu-Su 09:00-17:00" },
      })],
      "North Museum": [nominatim("North Museum", 11, "-6.15")],
      Garden: [nominatim("Garden Café", 12)],
      "Twin Museum": [nominatim("Twin Museum", 13), nominatim("Twin Museum", 14, "-6.18")],
      "Closed Museum": [nominatim("Closed Museum", 15, undefined, undefined, { extratags: { access: "private" } })],
      "Remote Museum": [nominatim("Remote Museum", 16, "-6.5")],
      "Broken Museum": [nominatim("Broken Museum", 17, "")],
    },
  });
  assert.deepEqual(results[0], {
    clientKey: "p1", name: "City Museum", status: "resolved", latitude: -6.1754, longitude: 106.8272,
    osmId: "node/10", category: "museum", suggestedZoneId: "center", source: "osm-curated", fieldVerified: false,
    accessHint: "public", publicHoursHint: "Tu-Su 09:00-17:00",
  });
  assert.deepEqual(results[1], {
    clientKey: "p2", name: "North Museum", status: "outside_boundary", latitude: -6.15, longitude: 106.8272,
    osmId: "node/11", category: "museum",
  });
  assert.deepEqual(results.slice(2), ["Garden", "Twin Museum", "Closed Museum", "Remote Museum", "Broken Museum"].map((name, i) => ({
    clientKey: `p${i + 3}`, name, status: "unresolved",
  })));
  assert.equal(osm.osmPlaceNameAttribution(now, { mode: "recorded-rehearsal" }).notice, "© OpenStreetMap contributors (ODbL)");
});

test("Nominatim requests use an Indonesian geofence and cache provider results while projecting the current draft", async () => {
  const calls = [];
  let timestamp = now;
  const options = {
    nominatimApiUrl: "https://fixture-nominatim.example.test/",
    now: () => timestamp,
    fetchImpl: async (url, init) => {
      calls.push([new URL(url), init]);
      return Response.json([nominatim("City Museum", 10)]);
    },
  };
  const input = { ...draft, places: places("City Museum"), startPoint: point(-6.170987, 106.831234) };
  const first = await osm.resolvePlaceNamesFromOsm(input, options);
  assert.equal(first[0].status, "resolved");
  const [url, init] = calls[0];
  assert.equal(url.pathname, "/search");
  assert.equal(url.searchParams.get("q"), "City Museum, Jakarta");
  assert.equal(url.searchParams.get("countrycodes"), "id");
  assert.equal(url.searchParams.get("bounded"), "1");
  const viewbox = url.searchParams.get("viewbox").split(",").map(Number);
  assert.ok(viewbox[0] < 106.81 && viewbox[1] > -6.16 && viewbox[2] > 106.84 && viewbox[3] < -6.19);
  assert.doesNotMatch(url.href, /170987|831234/);
  assert.match(new Headers(init.headers).get("user-agent"), /KelanaRia.*github\.com/);
  assert.ok(init.signal);

  timestamp += 599_999;
  const second = await osm.resolvePlaceNamesFromOsm({ ...input, zones: [{ id: "new", centroid: point(-6.175, 106.827) }] }, options);
  assert.equal(second[0].suggestedZoneId, "new");
  assert.equal(calls.length, 1);
  timestamp++;
  await osm.resolvePlaceNamesFromOsm(input, options);
  assert.equal(calls.length, 2);
});

test("default Overpass requests batch at most fifteen names and retain unmatched client keys", async () => {
  const calls = [];
  const results = await osm.resolvePlaceNamesFromOsm({ ...draft, places: places(...Array.from({ length: 16 }, (_, i) => `Museum ${i + 1}`)) }, {
    fetchImpl: async (url, init) => {
      calls.push([url, init]);
      return Response.json({ elements: [
        { type: "way", id: 100, center: { lat: -6.174, lon: 106.827 }, tags: { name: "Museum 1", tourism: "museum" } },
        { type: "node", id: 200, lat: -6.173, lon: 106.828, tags: { name: "Museum 16", tourism: "museum" } },
      ] });
    },
  });
  assert.equal(calls.length, 1);
  const [url, init] = calls[0];
  assert.equal(url, "https://overpass-api.de/api/interpreter");
  assert.equal(init.method, "POST");
  assert.match(init.body.get("data"), /"ISO3166-1"="ID"/);
  assert.match(init.body.get("data"), /Museum 15/);
  assert.doesNotMatch(init.body.get("data"), /Museum 16/);
  assert.equal(results.length, 16);
  assert.equal(results[0].osmId, "way/100");
  assert.deepEqual(results[15], { clientKey: "p16", name: "Museum 16", status: "unresolved" });
});

test("provider failure, malformed JSON and aborts leave names unresolved", async () => {
  const input = { ...draft, places: places("City Museum") };
  const expected = [{ ...input.places[0], status: "unresolved" }];
  for (const fetchImpl of [
    async () => { throw new TypeError("Unavailable"); },
    async () => new Response("", { status: 503 }),
    async () => new Response("not JSON"),
    async () => new Promise(() => {}),
  ]) assert.deepEqual(await osm.resolvePlaceNamesFromOsm(input, { fetchImpl, timeoutMs: 20 }), expected);

  const controller = new AbortController();
  const result = osm.resolvePlaceNamesFromOsm(input, { signal: controller.signal, fetchImpl: async () => new Promise(() => {}) });
  controller.abort();
  assert.deepEqual(await result, expected);
});

test("hosted place search falls back to budgeted Geoapify geocoding when public OSM is disabled", async () => {
  const secretKey = "geoapify-staging-secret-1234";
  const budget = createMapBudget(":memory:", 5, () => now);
  try {
    const calls = [];
    const responses = {
      "Museum Sejarah Jakarta": {
        results: [{
          name: "Jakarta History Museum",
          address_line1: "Jakarta History Museum",
          lat: -6.175,
          lon: 106.827,
          country_code: "id",
          result_type: "building",
          categories: ["entertainment.museum"],
          datasource: { raw: { osm_type: "w", osm_id: 501, name: "Museum Sejarah Jakarta", opening_hours: "Tu-Su 09:00-15:00" } },
        }],
      },
      "Toko Merah": {
        results: [{
          name: "Toko Merah",
          lat: -6.176,
          lon: 106.825,
          country_code: "id",
          result_type: "amenity",
          categories: ["tourism.sights"],
          place_id: "51abcde1234567890",
          datasource: { raw: {} },
        }],
      },
      "Foreign Museum": {
        results: [{ name: "Foreign Museum", lat: -6.175, lon: 106.827, country_code: "sg", result_type: "building", datasource: { raw: { osm_type: "n", osm_id: 701 } } }],
      },
      "Private House": {
        results: [{ name: "Private House", lat: -6.175, lon: 106.827, country_code: "id", result_type: "building", datasource: { raw: { osm_type: "w", osm_id: 702, building: "house" } } }],
      },
      Jakarta: {
        results: [{ name: "Jakarta", lat: -6.175, lon: 106.827, country_code: "id", result_type: "city", datasource: { raw: { osm_type: "r", osm_id: 703 } } }],
      },
    };
    const options = {
      allowPublicEndpoints: false,
      geoapifyApiKey: secretKey,
      geoapifyBaseUrl: "https://fixture-geoapify.example.test",
      mapBudget: budget,
      now: () => now,
      fetchImpl: async (url, init) => {
        const parsed = new URL(url);
        assert.equal(parsed.pathname, "/v1/geocode/search");
        assert.equal(parsed.searchParams.get("apiKey"), secretKey);
        assert.equal(parsed.searchParams.get("format"), "json");
        assert.match(parsed.searchParams.get("filter") ?? "", /^rect:/);
        assert.match(parsed.searchParams.get("bias") ?? "", /^proximity:/);
        assert.equal(init.redirect, "error");
        calls.push(parsed.searchParams.get("text"));
        return Response.json(responses[parsed.searchParams.get("text")] ?? { results: [] });
      },
    };
    assert.equal(osm.hasPlaceNameResolver({ allowPublicEndpoints: false }), false);
    assert.equal(osm.hasPlaceNameResolver(options), true);

    const input = { ...draft, places: places("Museum Sejarah Jakarta", "Toko Merah", "Foreign Museum", "Private House", "Jakarta") };
    const results = await osm.resolvePlaceNamesFromOsm(input, options);
    assert.equal(JSON.stringify(results).includes(secretKey), false);
    assert.equal(results[0].status, "resolved");
    assert.equal(results[0].osmId, "way/501");
    assert.equal(results[0].category, "museum");
    assert.equal(results[0].publicHoursHint, "Tu-Su 09:00-15:00");
    assert.equal(results[1].status, "resolved");
    assert.equal(results[1].osmId, "geoapify/51abcde1234567890");
    assert.equal(results[1].category, "monumen");
    assert.deepEqual(results.slice(2).map(item => item.status), ["unresolved", "unresolved", "unresolved"]);
    assert.equal(calls.length, 5);
    assert.equal(budget.usage().geocodingRequests, 5);
    assert.equal(budget.usage().budgetReservedCredits, 5);

    const attr = osm.osmPlaceNameAttribution(now, options);
    assert.equal(attr.source, "Geoapify Geocoding");
    assert.match(attr.notice, /Geoapify/);
    assert.match(attr.notice, /OpenStreetMap/);

    // Repeat lookup hits in-memory cache without charging extra Geoapify credits.
    const cached = await osm.resolvePlaceNamesFromOsm({ ...draft, places: places("Museum Sejarah Jakarta") }, options);
    assert.equal(cached[0].status, "resolved");
    assert.equal(calls.length, 5);
    assert.equal(budget.usage().geocodingRequests, 5);
  } finally {
    budget.close();
  }
});

test("Geoapify geocoding honors daily credit limit, zero-limit disable, invalid payloads, and retry after failure", async () => {
  const zeroBudget = createMapBudget(":memory:", 0, () => now);
  try {
    let calls = 0;
    const opts = { allowPublicEndpoints: false, geoapifyApiKey: "secret", mapBudget: zeroBudget, fetchImpl: async () => { calls++; return Response.json({ results: [] }); } };
    assert.equal(osm.hasPlaceNameResolver(opts), false);
    const res = await osm.resolvePlaceNamesFromOsm({ ...draft, places: places("City Museum") }, opts);
    assert.equal(res[0].status, "unresolved");
    assert.equal(calls, 0);
  } finally {
    zeroBudget.close();
  }

  const tightBudget = createMapBudget(":memory:", 1, () => now);
  try {
    let calls = 0;
    let shouldFail = true;
    const fetchImpl = async (url) => {
      calls++;
      if (shouldFail) return new Response("", { status: 503 });
      const text = new URL(url).searchParams.get("text");
      return Response.json({
        results: [{ name: text, lat: -6.175, lon: 106.827, country_code: "id", result_type: "building", datasource: { raw: { osm_type: "n", osm_id: 901 } } }],
      });
    };
    const opts = { allowPublicEndpoints: false, geoapifyApiKey: "secret", geoapifyBaseUrl: "https://fixture-geoapify.example.test", mapBudget: tightBudget, now: () => now, fetchImpl };
    const first = await osm.resolvePlaceNamesFromOsm({ ...draft, places: places("City Museum") }, opts);
    assert.equal(first[0].status, "unresolved");
    assert.equal(calls, 1);
    assert.equal(tightBudget.usage().geocodingRequests, 1);

    // Exhausted budget blocks the next dispatch completely.
    shouldFail = false;
    const blocked = await osm.resolvePlaceNamesFromOsm({ ...draft, places: places("City Museum") }, opts);
    assert.equal(blocked[0].status, "unresolved");
    assert.equal(calls, 1);

    // With fresh budget, the earlier 503 failure was not cached and retries cleanly.
    const freshBudget = createMapBudget(":memory:", 2, () => now);
    try {
      const retried = await osm.resolvePlaceNamesFromOsm({ ...draft, places: places("City Museum") }, { ...opts, mapBudget: freshBudget });
      assert.equal(retried[0].status, "resolved");
      assert.equal(retried[0].osmId, "node/901");
      const malformed = await osm.resolvePlaceNamesFromOsm({ ...draft, places: places("Bad Place") }, {
        ...opts, mapBudget: freshBudget, fetchImpl: async () => Response.json({ unexpected: true }),
      });
      assert.equal(malformed[0].status, "unresolved");
    } finally {
      freshBudget.close();
    }
  } finally {
    tightBudget.close();
  }
});

test("resolver collapses co-located duplicate OSM geometry within 150 m and prefers in-polygon match over outer padding", async () => {
  const results = await osm.resolvePlaceNamesFromOsm({
    ...draft,
    places: places("Museum Bank Indonesia", "Toko Merah"),
  }, {
    mode: "recorded-rehearsal",
    recordedResults: {
      "Museum Bank Indonesia": [
        nominatim("Museum Bank Indonesia", 201, "-6.1750", "106.8270", { osm_type: "node", category: "building", type: "yes" }),
        nominatim("Museum Bank Indonesia", 202, "-6.1753", "106.8272", { osm_type: "way", category: "tourism", type: "museum" }),
      ],
      "Toko Merah": [
        nominatim("Toko Merah", 301, "-6.1760", "106.8260"),
        nominatim("Toko Merah", 302, "-6.1520", "106.8260"),
      ],
    },
  });
  assert.equal(results[0].status, "resolved");
  assert.equal(results[0].osmId, "way/202");
  assert.equal(results[0].category, "museum");
  assert.equal(results[1].status, "resolved");
  assert.equal(results[1].osmId, "node/301");
});

test("createMapBudget migrates legacy SQLite schema lacking geocoding column", async (context) => {
  const dir = await mkdtemp(join(tmpdir(), "kelana-map-migrate-"));
  const dbPath = join(dir, "legacy.sqlite");
  context.after(() => rm(dir, { recursive: true, force: true }));
  const legacy = new DatabaseSync(dbPath);
  legacy.exec(`
    CREATE TABLE map_provider_budget (
      slot INTEGER PRIMARY KEY CHECK (slot = 1),
      day INTEGER NOT NULL, units INTEGER NOT NULL DEFAULT 0,
      tiles INTEGER NOT NULL DEFAULT 0, tile_failures INTEGER NOT NULL DEFAULT 0,
      metadata INTEGER NOT NULL DEFAULT 0, routes INTEGER NOT NULL DEFAULT 0
    );
  `);
  legacy.close();
  const budget = createMapBudget(dbPath, 3, () => now);
  try {
    assert.notEqual(budget.reserve("geocoding"), undefined);
    assert.equal(budget.usage().geocodingRequests, 1);
    assert.equal(budget.usage().budgetReservedCredits, 1);
  } finally {
    budget.close();
  }
});
