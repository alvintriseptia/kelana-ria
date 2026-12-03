import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as api from "../dist/index.js";
import { createMapBudget } from "../dist/map-budget.js";

const SECRET_KEY = "geoapify-secret-map-key-9999";

async function listen(context, server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(
    () =>
      new Promise((resolve, reject) =>
        server.listening ? server.close((err) => (err ? reject(err) : resolve())) : resolve(),
      ),
  );
  return `http://127.0.0.1:${server.address().port}`;
}

test("map endpoints stay in offline-vector mode without credentials and never expose keys", async (context) => {
  const url = await listen(context, api.createSoloServer({ databasePath: ":memory:" }));
  const config = await (await fetch(`${url}/api/map/config`)).json();
  assert.equal(config.mode, "offline-vector");
  assert.equal(config.styleUrl, null);
  assert.equal(config.mapLibreLicenseUrl, "/licenses/maplibre-gl.txt");
  assert.equal(config.tileCreditCost, 0.25);
  assert.equal(config.freeDailyCredits, 3000);

  const styleRes = await fetch(`${url}/api/map/style.json`);
  assert.equal(styleRes.status, 503);

  const usage = await (await fetch(`${url}/api/map/usage`)).json();
  assert.equal(usage.mode, "offline-vector");
  assert.equal(usage.tileRequests, 0);
  assert.equal(usage.totalEstimatedCredits, 0);
});

test("Geoapify vector map proxy rewrites URLs, keeps apiKey server-side, blocks SSRF, and tracks tile+routing credits (§8)", async (context) => {
  let failTile = false;
  let mockBaseUrl = "";
  const upstream = createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    assert.equal(reqUrl.searchParams.get("apiKey"), SECRET_KEY);
    if (reqUrl.pathname === "/maps/v1/styles/osm-bright/style.json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          version: 8,
          sprite: `${mockBaseUrl}/v1/styles/osm-bright/sprite?apiKey=${SECRET_KEY}`,
          glyphs: `${mockBaseUrl}/v1/styles/osm-bright/fonts/{fontstack}/{range}.pbf?apiKey=${SECRET_KEY}`,
          sources: {
            openmaptiles: {
              type: "vector",
              url: `${mockBaseUrl}/v1/tilejson/openmaptiles.json?apiKey=${SECRET_KEY}`,
            },
          },
          layers: [],
        }),
      );
      return;
    }
    if (reqUrl.pathname === "/maps/v1/tilejson/openmaptiles.json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          tiles: [`${mockBaseUrl}/v1/tile/14/13054/8467.pbf?apiKey=${SECRET_KEY}`],
        }),
      );
      return;
    }
    if (reqUrl.pathname === "/maps/v1/styles/osm-bright/sprite@2x.json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({}));
      return;
    }
    if (reqUrl.pathname.endsWith(".pbf")) {
      if (failTile) {
        res.writeHead(503);
        res.end("unavailable");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/x-protobuf" });
      res.end(Buffer.from([0x1a, 0x00]));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  mockBaseUrl = `${await listen(context, upstream)}/maps`;

  const apiUrl = await listen(
    context,
    api.createSoloServer({
      databasePath: ":memory:",
      mapProxy: {
        geoapifyApiKey: SECRET_KEY,
        geoapifyMapsBaseUrl: mockBaseUrl,
        getRoutingRequestCount: () => 13,
      },
    }),
  );

  const config = await (await fetch(`${apiUrl}/api/map/config`)).json();
  assert.equal(config.mode, "geoapify-vector");
  assert.equal(config.styleUrl, "/api/map/style.json");
  assert.ok(!JSON.stringify(config).includes(SECRET_KEY));

  // Style JSON rewrites every Geoapify URL through /api/map/asset with zero apiKey leakage.
  const styleText = await (await fetch(`${apiUrl}/api/map/style.json`)).text();
  assert.ok(!styleText.includes(SECRET_KEY), "Style JSON must never leak GEOAPIFY_API_KEY");
  const style = JSON.parse(styleText);
  assert.match(style.sources.openmaptiles.url, /^\/api\/map\/asset\?u=/);
  assert.match(style.sprite, /^\/api\/map\/asset\?u=/);
  assert.ok(style.glyphs.includes("{fontstack}") && style.glyphs.includes("{range}"), "Glyph placeholders must stay literal for MapLibre");
  const spriteUrl = style.sprite.replace("/api/map/asset", "/api/map/asset@2x.json");
  const spriteRes = await fetch(`${apiUrl}${spriteUrl}`);
  assert.equal(spriteRes.status, 200, "Sprite suffix inserted before ?u= must proxy cleanly");

  // TileJSON proxy also rewrites tile URLs without leaking apiKey.
  const tileJsonText = await (await fetch(`${apiUrl}${style.sources.openmaptiles.url}`)).text();
  assert.ok(!tileJsonText.includes(SECRET_KEY));
  const tileJson = JSON.parse(tileJsonText);
  assert.match(tileJson.tiles[0], /^\/api\/map\/asset\?u=/);

  // Fetch two tiles (1 ok, 1 failing 503) and verify credit telemetry (0.25/tile + 1/routing).
  const okTile = await fetch(`${apiUrl}${tileJson.tiles[0]}`);
  assert.equal(okTile.status, 200);
  failTile = true;
  const badTile = await fetch(`${apiUrl}${tileJson.tiles[0]}`);
  assert.equal(badTile.status, 502);

  // SSRF protection rejects any non-allowlisted host.
  const ssrf1 = await fetch(
    `${apiUrl}/api/map/asset?u=${encodeURIComponent("http://169.254.169.254/latest/meta-data")}`,
  );
  assert.equal(ssrf1.status, 400);
  const ssrf2 = await fetch(
    `${apiUrl}/api/map/asset?u=${encodeURIComponent("https://evil.example/tiles/1/2/3.pbf")}`,
  );
  assert.equal(ssrf2.status, 400);

  const usage = await (await fetch(`${apiUrl}/api/map/usage`)).json();
  assert.equal(usage.mode, "geoapify-vector");
  assert.equal(usage.tileRequests, 2);
  assert.equal(usage.tileFailures, 1);
  assert.equal(usage.estimatedTileCredits, 0.5);
  assert.equal(usage.routingRequests, 13);
  assert.equal(usage.estimatedRoutingCredits, 13);
  assert.equal(usage.totalEstimatedCredits, 13.5);
  assert.equal(usage.freeDailyCredits, 3000);
});

test("map credits cap concurrent attempts across servers and restart, then reset on the UTC day", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "kelana-map-budget-"));
  const databasePath = join(directory, "game.sqlite");
  let now = Date.UTC(2026, 11, 2, 23, 59, 59);
  let providerCalls = 0;
  const options = {
    databasePath,
    now: () => now,
    mapProxy: {
      geoapifyApiKey: SECRET_KEY,
      dailyCreditLimit: 1,
      fetchImpl: async () => {
        providerCalls++;
        return new Response(new Uint8Array([0x1a, 0x00]), { headers: { "Content-Type": "application/x-protobuf" } });
      },
    },
  };
  const first = api.createSoloServer(options);
  const second = api.createSoloServer(options);
  const firstUrl = await listen(context, first);
  const secondUrl = await listen(context, second);
  context.after(() => rm(directory, { force: true, recursive: true }));
  const path = "/api/map/asset?u=" + encodeURIComponent("https://maps.geoapify.com/v1/tile/14/13054/8467.pbf");
  const responses = await Promise.all([firstUrl, secondUrl, firstUrl, secondUrl, firstUrl].map(url => fetch(url + path)));
  assert.deepEqual(responses.map(reply => reply.status).sort(), [200, 200, 200, 200, 429]);
  const blocked = responses.find(reply => reply.status === 429);
  assert.deepEqual(await blocked.json(), { error: "map-quota-exhausted" });
  assert.equal(blocked.headers.get("retry-after"), "1");
  assert.equal(providerCalls, 4);
  const routeBudget = createMapBudget(databasePath, 1, () => now);
  try {
    const events = [];
    const routeProvider = api.createGeoapifyWalkingRouteProvider({
      apiKey: SECRET_KEY, mapBudget: routeBudget, now: () => now,
      fetchImpl: async () => { providerCalls++; return Response.json({}); },
      onEvent: event => events.push(event),
    });
    const prepared = await api.prepareProviderEdition({ routeProvider });
    assert.equal(prepared.ok, true);
    assert.equal(prepared.edition.routes.source, "snapshot");
    assert.equal(events[0].outcome, "quota-exhausted");
    assert.doesNotMatch(JSON.stringify(events), /geoapify-secret|waypoints/);
    assert.equal(providerCalls, 4);
  } finally {
    routeBudget.close();
  }
  const usage = await (await fetch(firstUrl + "/api/map/usage")).json();
  assert.equal(usage.tileRequests, 4);
  assert.equal(usage.budgetReservedCredits, 1);
  assert.doesNotMatch(JSON.stringify(usage), /geoapify-secret|13054|8467/);
  await new Promise(resolve => first.close(resolve));
  const restarted = await listen(context, api.createSoloServer(options));
  assert.equal((await fetch(restarted + path)).status, 429);
  now += 1_000;
  assert.equal((await fetch(restarted + path)).status, 200);
  assert.equal(providerCalls, 5);
});

test("map provider failure charges attempted assets and keeps untrusted metadata out of the response", async (context) => {
  let providerCalls = 0;
  let style = { version: 8, sources: {}, layers: [], metadata: { private: SECRET_KEY } };
  const url = await listen(context, api.createSoloServer({ databasePath: ":memory:", mapProxy: {
    geoapifyApiKey: SECRET_KEY,
    dailyCreditLimit: 2,
    fetchImpl: async (input, options) => {
      providerCalls++;
      assert.equal(options.redirect, "error");
      if (new URL(input).pathname.endsWith(".pbf")) throw new DOMException("fixture timeout", "TimeoutError");
      return Response.json(style);
    },
  } }));
  const unsupported = await fetch(url + "/api/map/asset?u=" + encodeURIComponent("https://maps.geoapify.com/v1/routing"));
  assert.equal(unsupported.status, 400);
  assert.equal(providerCalls, 0);
  const secretStyle = await fetch(url + "/api/map/style.json");
  assert.equal(secretStyle.status, 502);
  assert.doesNotMatch(await secretStyle.text(), /geoapify-secret/);
  style = { version: 8, layers: [], sources: { fixture: { type: "video", urls: ["https://example.test/map.mp4"] } } };
  const videoStyle = await fetch(url + "/api/map/style.json");
  assert.equal(videoStyle.status, 502);
  assert.doesNotMatch(await videoStyle.text(), /example\.test/);
  const tile = await fetch(url + "/api/map/asset?u=" + encodeURIComponent("https://maps.geoapify.com/v1/tile/14/13054/8467.pbf"));
  assert.equal(tile.status, 502);
  const usage = await (await fetch(url + "/api/map/usage")).json();
  assert.equal(usage.budgetReservedCredits, 0.75);
  assert.equal(usage.metadataRequests, 2);
  assert.equal(usage.tileRequests, 1);
  assert.equal(usage.tileFailures, 1);
  assert.equal(providerCalls, 3);
});
