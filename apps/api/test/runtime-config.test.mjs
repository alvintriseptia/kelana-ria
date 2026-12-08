import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { request as httpRequest } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createHttpEmailOtpAdapter, createSoloServer } from "../dist/index.js";
import { makeClient, signInWithSandboxOtp } from "./auth-client.mjs";
import { bindRuntimeDatabase, otpClientAddress, readRuntimeConfig, trustedHttpsRequest } from "../dist/runtime-config.js";

const origin = "https://play.example.test";
const publicEnv = {
  KELANA_ENV: "public",
  KELANA_DATABASE_PATH: join(tmpdir(), "public-profile.sqlite"),
  KELANA_PUBLIC_ORIGIN: origin,
  KELANA_TRUSTED_PROXY_IP: "127.0.0.1",
  EMAIL_API_KEY: "synthetic-email-token",
  EMAIL_FROM: "game@example.test",
};
const stagingEnv = {
  KELANA_ENV: "staging",
  NODE_ENV: "production",
  KELANA_STAGING_DATABASE_PATH: join(tmpdir(), "staging-profile.sqlite"),
};
const headers = { Host: "play.example.test", "X-Forwarded-Proto": "https", Origin: origin };

function listen(options) {
  const server = createSoloServer(options);
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => {
    resolve({
      url: "http://127.0.0.1:" + server.address().port,
      close: () => new Promise((done) => server.close(done)),
    });
  }));
}

function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const client = httpRequest(url, options, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve(new Response(Buffer.concat(chunks), {
        status: response.statusCode, headers: response.headers,
      })));
      response.on("error", reject);
    });
    client.on("error", reject);
    client.end(options.body);
  });
}

const post = (url, body, extra = {}) => request(url + "/api/rulebooks", {
  method: "POST", headers: { "content-type": "application/json", ...extra }, body: JSON.stringify(body),
});

test("local/test defaults, staging-only credentials, and public launch requirements are explicit", () => {
  assert.equal(readRuntimeConfig({}).mode, "local");
  assert.equal(readRuntimeConfig({ NODE_ENV: "development" }).allowSandboxAuthOtp, true);
  assert.equal(readRuntimeConfig({ NODE_ENV: "test" }).officialEditionEmail, undefined);
  assert.equal(
    readRuntimeConfig({ NODE_ENV: "test", OFFICIAL_EDITION_EMAIL: "Official@Kelana.test" }).officialEditionEmail,
    "official@kelana.test",
  );
  assert.throws(() => readRuntimeConfig({ NODE_ENV: "test", OFFICIAL_EDITION_EMAIL: "a@kelana.test,b@kelana.test" }), /OFFICIAL_EDITION_EMAIL/);
  assert.throws(() => readRuntimeConfig({ NODE_ENV: "test", OFFICIAL_EDITION_EMAIL: "not-an-email" }), /OFFICIAL_EDITION_EMAIL/);
  assert.equal(readRuntimeConfig({ ...stagingEnv, ALLOW_SANDBOX_AUTH_OTP: "true" }).allowSandboxAuthOtp, true);
  assert.equal(readRuntimeConfig({
    ...stagingEnv, KELANA_STAGING_MIDTRANS_SERVER_KEY: "SB-Mid-server-synthetic",
  }).providerEnv.MIDTRANS_SERVER_KEY, "SB-Mid-server-synthetic");
  assert.throws(() => readRuntimeConfig({ ...stagingEnv, EMAIL_API_KEY: "unscoped" }), /EMAIL_API_KEY/);
  assert.throws(() => readRuntimeConfig({ ...stagingEnv, KELANA_DATABASE_PATH: "/generic.sqlite" }), /KELANA_DATABASE_PATH/);
  assert.throws(() => readRuntimeConfig({ ...stagingEnv, HOST: "0.0.0.0" }), /HOST/);
  assert.equal(readRuntimeConfig(publicEnv).secureCookie, true);
  assert.equal(readRuntimeConfig({ ...publicEnv, GEOAPIFY_DAILY_CREDIT_LIMIT: "0" }).mapDailyCredits, 0);
  assert.equal(readRuntimeConfig({ ...stagingEnv, KELANA_STAGING_GEOAPIFY_DAILY_CREDIT_LIMIT: "250" }).mapDailyCredits, 250);
  assert.throws(() => readRuntimeConfig({ ...stagingEnv, GEOAPIFY_DAILY_CREDIT_LIMIT: "250" }), /GEOAPIFY_DAILY_CREDIT_LIMIT/);
  const opsToken = "synthetic-staging-ops-credential-value";
  assert.equal(readRuntimeConfig(stagingEnv).opsMetricsToken, undefined);
  assert.equal(readRuntimeConfig({ ...stagingEnv, KELANA_STAGING_OPS_METRICS_TOKEN: opsToken }).opsMetricsToken, opsToken);
  assert.throws(() => readRuntimeConfig({ ...stagingEnv, KELANA_OPS_METRICS_TOKEN: opsToken }), /KELANA_OPS_METRICS_TOKEN/);
  assert.throws(() => readRuntimeConfig({ ...stagingEnv, KELANA_STAGING_OPS_METRICS_TOKEN: "invalid" }), /KELANA_STAGING_OPS_METRICS_TOKEN/);
  assert.throws(() => readRuntimeConfig({ ...publicEnv, KELANA_OPS_METRICS_TOKEN: "short-value" }), /^Error: Invalid runtime configuration: KELANA_OPS_METRICS_TOKEN$/);
  assert.equal(readRuntimeConfig({ ...publicEnv, KELANA_ENV: "production" }).mode, "public");
  assert.throws(() => readRuntimeConfig({ NODE_ENV: "production", KELANA_ENV: "local" }), /NODE_ENV/);
  assert.throws(() => readRuntimeConfig({ ...publicEnv, KELANA_ENV: "unknown" }), /KELANA_ENV/);
  for (const [name, value] of [
    ["EMAIL_API_KEY", ""], ["KELANA_DATABASE_PATH", ":memory:"], ["KELANA_PUBLIC_ORIGIN", "http://play.example.test"],
    ["KELANA_TRUSTED_PROXY_IP", "127.0.0.0/8"], ["SOLO_SECURE_COOKIE", "0"], ["PORT", "65536"],
    ["ALLOW_SIMULATED_LOCATION", "1"], ["ALLOW_SANDBOX_AUTH_OTP", "true"],
    ["OFFICIAL_EDITION_EMAIL", "a@example.test,b@example.test"],
    ["ALLOW_RULEBOOK_SANDBOX_CHECKOUT", "1"], ["ALLOW_OFFICIAL_PREVIEW", "1"],
    ["MIDTRANS_SERVER_KEY", "SB-Mid-server-synthetic"], ["OSM_POI_MODE", "fixture"],
    ["CLOUDFLARE_API_TOKEN", "unpaired-synthetic-token"],
    ["EMAIL_FROM", "Display<game@example.test>"],
    ["GEOAPIFY_DAILY_CREDIT_LIMIT", "-1"], ["GEOAPIFY_DAILY_CREDIT_LIMIT", "1.25"],
    ["NOMINATIM_API_URL", "https://nominatim.openstreetmap.org/search"],
    ["OVERPASS_API_URL", "https://overpass-api.de/api/interpreter"],
    ["OVERPASS_API_URL", "https://overpass.private.coffee/api/interpreter"],
    ["EMAIL_API_BASE_URL", "https://synthetic-secret@example.test"],
  ]) {
    assert.throws(() => readRuntimeConfig({ ...publicEnv, [name]: value }), (error) => {
      assert.ok(error.message.includes(name), error.message);
      assert.doesNotMatch(error.message, /synthetic-secret|unpaired-synthetic-token|server-synthetic/);
      return true;
    });
  }
});

test("hosted database roles survive restart and reject shared or unmarked staging data", async () => {
  const folder = await mkdtemp(join(tmpdir(), "kelana-runtime-"));
  try {
    const stage = join(folder, "stage.sqlite");
    const live = join(folder, "live.sqlite");
    bindRuntimeDatabase(stage, "staging");
    bindRuntimeDatabase(stage, "staging");
    bindRuntimeDatabase(live, "public");
    bindRuntimeDatabase(live, "public");
    assert.throws(() => bindRuntimeDatabase(live, "staging"), /KELANA_STAGING_DATABASE_PATH/);
    assert.throws(() => bindRuntimeDatabase(stage, "public"), /KELANA_DATABASE_PATH/);
    const old = join(folder, "old.sqlite");
    const database = new DatabaseSync(old);
    database.exec("CREATE TABLE existing_records (id INTEGER)");
    database.close();
    assert.throws(() => bindRuntimeDatabase(old, "staging"), /KELANA_STAGING_DATABASE_PATH/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("hosted Studio AI requires explicit approval settings and staging caps stay in staging", async () => {
  const settings = {
    CLOUDFLARE_ACCOUNT_ID: "fixture-account", CLOUDFLARE_API_TOKEN: "fixture-token",
    STUDIO_AI_ENABLED: "1", STUDIO_AI_DAILY_ATTEMPTS: "5",
    STUDIO_AI_ACCOUNT_DAILY_ATTEMPTS: "2", STUDIO_AI_CONCURRENT_ATTEMPTS: "1",
  };
  assert.throws(() => readRuntimeConfig({ ...publicEnv, STUDIO_AI_ENABLED: "1" }), /CLOUDFLARE_ACCOUNT_ID/);
  assert.throws(() => readRuntimeConfig({ ...publicEnv, ...settings, STUDIO_AI_DAILY_ATTEMPTS: "" }), /STUDIO_AI_DAILY_ATTEMPTS/);
  assert.throws(() => readRuntimeConfig({ ...publicEnv, ...settings, STUDIO_AI_CONCURRENT_ATTEMPTS: "33" }), /STUDIO_AI_CONCURRENT_ATTEMPTS/);
  assert.throws(() => readRuntimeConfig({ ...stagingEnv, STUDIO_AI_DAILY_ATTEMPTS: "5" }), /STUDIO_AI_DAILY_ATTEMPTS/);
  const scoped = Object.fromEntries(Object.entries(settings).map(([key, value]) => ["KELANA_STAGING_" + key, value]));
  assert.equal(readRuntimeConfig({ ...stagingEnv, ...scoped }).providerEnv.STUDIO_AI_DAILY_ATTEMPTS, "5");
  assert.throws(() => readRuntimeConfig({ ...stagingEnv, ...scoped, CLOUDFLARE_AI_DISABLE_THINKING: "1" }), /CLOUDFLARE_AI_DISABLE_THINKING/);
  assert.throws(() => readRuntimeConfig({ ...stagingEnv, ...scoped, STUDIO_AI_ADMIN_DAILY_ATTEMPTS: "50" }), /STUDIO_AI_ADMIN_DAILY_ATTEMPTS/);
  assert.throws(() => readRuntimeConfig({ ...stagingEnv, ...scoped, KELANA_STAGING_CLOUDFLARE_AI_DISABLE_THINKING: "maybe" }), /CLOUDFLARE_AI_DISABLE_THINKING/);
  const scopedOptional = readRuntimeConfig({
    ...stagingEnv, ...scoped,
    KELANA_STAGING_CLOUDFLARE_AI_DISABLE_THINKING: "1",
    KELANA_STAGING_STUDIO_AI_ADMIN_DAILY_ATTEMPTS: "25",
  }).providerEnv;
  assert.equal(scopedOptional.CLOUDFLARE_AI_DISABLE_THINKING, "1");
  assert.equal(scopedOptional.STUDIO_AI_ADMIN_DAILY_ATTEMPTS, "25");

  const app = (enabled) => listen({
    runtimeMode: "staging", databasePath: ":memory:",
    studioAi: { accountId: "fixture-account", apiToken: "fixture-token", enabled,
      fetchImpl: () => assert.fail("health must not call the provider") },
  });
  for (const enabled of [undefined, true]) {
    const server = await app(enabled);
    try {
      assert.equal((await (await request(server.url + "/api/health")).json()).studioAiMode,
        enabled ? "live" : "template-fallback");
    } finally {
      await server.close();
    }
  }
});

test("proxy trust derives from the socket and requires HTTPS, configured Host and matching browser Origin", () => {
  const proxy = readRuntimeConfig(publicEnv).proxy;
  const request = { socket: { remoteAddress: "::ffff:127.0.0.1" }, headers: {
    host: "play.example.test", "x-forwarded-proto": "https", origin,
  } };
  assert.equal(trustedHttpsRequest(request, proxy), true);
  assert.equal(trustedHttpsRequest({ ...request, socket: { remoteAddress: "192.0.2.3" } }, proxy), false);
  const forwarded = (value) => ({ ...request, headers: { ...request.headers, "x-forwarded-for": value } });
  assert.equal(otpClientAddress(forwarded("192.0.2.31"), proxy), "192.0.2.31");
  assert.equal(otpClientAddress(forwarded("2001:0db8:0:0:0:0:0:5"), proxy), "2001:db8::5");
  for (const value of [undefined, "invalid", "192.0.2.31, 192.0.2.33"]) {
    assert.equal(otpClientAddress(forwarded(value), proxy), "127.0.0.1");
  }
  assert.equal(otpClientAddress({ ...forwarded("192.0.2.31"), socket: { remoteAddress: "192.0.2.3" } }, proxy), "192.0.2.3");
  const browserRequest = { ...request, headers: { ...request.headers, origin: undefined, "sec-fetch-site": "same-site" } };
  assert.equal(trustedHttpsRequest({ ...browserRequest, method: "POST" }, proxy), false);
  assert.equal(trustedHttpsRequest({ ...browserRequest, method: "GET" }, proxy), true);
  assert.equal(trustedHttpsRequest({ ...request, method: "POST", headers: { ...request.headers, "sec-fetch-site": "same-origin" } }, proxy), true);
  for (const [name, value] of [
    ["host", "foreign.example.test"], ["x-forwarded-proto", "https,http"], ["origin", "https://foreign.example.test"],
  ]) {
    assert.equal(trustedHttpsRequest({ ...request, headers: { ...request.headers, [name]: value } }, proxy), false);
  }
});

test("staging catalog offers both bundled Claim editions and can start their team matches", async t => {
  const folder = await mkdtemp(join(tmpdir(), "kelana-staging-claim-"));
  const databasePath = join(folder, "staging.sqlite");
  bindRuntimeDatabase(databasePath, "staging");
  const server = await listen({ runtimeMode: "staging", databasePath, allowSandboxAuthOtp: true, now: () => 1_800_000_000_000 });
  t.after(async () => {
    await server.close();
    await rm(folder, { recursive: true, force: true });
  });
  const catalog = (await makeClient(server.url).get("/api/rulebooks/catalog")).body;
  assert.equal(catalog.editions.filter(edition => edition.format === "hide-and-seek").length, 2);
  const claim = catalog.editions.filter(edition => edition.format === "claim-the-city");
  assert.deepEqual(claim.map(({ title }) => title), ["Jakarta Edition", "Rediscover Blok M"]);
  const players = await Promise.all(["host", "captain", "east", "west"].map(async name => {
    const client = makeClient(server.url);
    const { user } = (await signInWithSandboxOtp(client, `${name}@staging-qa.test`)).body;
    return { client, id: user.userId };
  }));
  const [host, captain, east, west] = players;
  for (const { packId, version, durationMs } of claim) {
    const key = { packId, version };
    const lobby = await host.client.post("/api/rulebooks", {
      ...key, type: "create-public-claim-lobby", requestId: "staging-start",
      roster: [
        { teamId: "east", captainId: host.id, memberIds: [host.id, east.id] },
        { teamId: "west", captainId: captain.id, memberIds: [captain.id, west.id] },
      ],
    });
    assert.equal(lobby.status, 200, JSON.stringify(lobby.body));
    const room = { ...key, publicRoom: lobby.body.publicRoom };
    for (const player of [host, captain]) {
      assert.equal((await player.client.post("/api/rulebooks", { ...room, type: "set-claim-team-ready", ready: true })).status, 200);
    }
    const started = await host.client.post("/api/rulebooks", { ...room, type: "start-claim-team-match" });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(started.body.match.deadline - started.body.match.now, durationMs);
    assert.equal(started.body.field.map.landmarks.length, packId === "official-jakarta-edition" ? 13 : 16);
  }
});

test("public runtime retains supported play, issues Secure cookies, denies unauthenticated private routes, and isolates Studio playtest", async () => {
  const folder = await mkdtemp(join(tmpdir(), "kelana-public-"));
  const databasePath = join(folder, "game.sqlite");
  let server;
  try {
    const config = readRuntimeConfig({ ...publicEnv, KELANA_DATABASE_PATH: databasePath, OFFICIAL_EDITION_EMAIL: "official@example.test" });
    bindRuntimeDatabase(databasePath, "public");
    assert.throws(() => createSoloServer({ runtimeMode: "public" }), /public server options/);
    let deliveredCode;
    const emailAdapter = createHttpEmailOtpAdapter({ apiKey: "fixture-provider-key", fromEmail: "game@example.test",
      fetchImpl: async (_url, init) => {
        deliveredCode = JSON.parse(init.body).text.match(/\b\d{6}\b/)?.[0];
        return Response.json({ id: "fixture-receipt" });
      } });
    server = await listen({
      databasePath,
      runtimeMode: "public",
      httpsProxy: config.proxy,
      secureCookie: config.secureCookie,
      emailAdapter,
      officialEditionEmail: config.officialEditionEmail,
    });
    assert.equal((await request(server.url + "/api/health")).status, 403);
    const health = await request(server.url + "/api/health", { headers });
    assert.equal(health.status, 200);
    const data = await health.json();
    assert.equal(data.runtimeMode, "public");
    assert.equal(data.allowSimulatedLocation, false);
    assert.doesNotMatch(JSON.stringify(data), /synthetic-email-token|game@example.test|game\.sqlite|proxy/);

    const pack = { packId: "official-jakarta-compact-seek", version: 3, mode: "group" };
    const catalog = await request(server.url + "/api/rulebooks/catalog", { headers });
    assert.equal(catalog.status, 200);
    const listed = await catalog.json();
    assert.ok(!listed.editions.some(edition => edition.format === "claim-the-city"));

    assert.equal((await post(server.url, { type: "create-free-room", ...pack }, headers)).status, 401);
    for (const path of [
      "/api/rulebooks/claim-team/tabletop/rediscover-blok-m/1/events",
      "/api/rulebooks/claim-team/sandbox/rediscover-blok-m/1/events",
      "/api/rulebooks/claim-team/rediscover-blok-m/1/submit",
    ]) {
      assert.equal((await request(server.url + path, { headers })).status, 404);
    }
    for (const body of [
      { type: "create-claim-team-lobby", packId: "rediscover-blok-m", version: 1, roomMode: "competitive-tabletop" },
      { type: "create-claim-team-lobby", packId: "rediscover-blok-m", version: 1, roomMode: "sandbox" },
      { type: "read-claim-playtest-report", packId: "rediscover-blok-m", version: 1, roomMode: "sandbox" },
      { type: "claim-sandbox-control", packId: "rediscover-blok-m", version: 1, roomMode: "sandbox",
        actionId: "public-pause", action: { type: "pause" } },
    ]) assert.equal((await post(server.url, body, headers)).status, 404);
    assert.equal((await post(server.url, { type: "create-free-room", ...pack, qa: true }, headers)).status, 403);
    assert.equal((await post(server.url, { type: "start-draft-playtest", ...pack }, headers)).status, 401);
    assert.equal((await request(server.url + "/api/rulebooks/midtrans-notification", { method: "POST", headers })).status, 403);
    assert.equal(deliveredCode, undefined);

    const auth = (path, body, extra = {}) => request(server.url + "/api/auth/" + path, {
      method: "POST", headers: { ...headers, "X-Forwarded-For": "192.0.2.31", "Content-Type": "application/json", ...extra },
      body: JSON.stringify(body),
    });
    const challenge = await auth("request-otp", { email: "official@example.test" });
    assert.equal(challenge.status, 200);
    const issued = await challenge.json();
    assert.equal(issued.sandboxCode, undefined);
    assert.match(deliveredCode, /^\d{6}$/);
    const verified = await auth("verify-otp", { challengeId: issued.challengeId, code: deliveredCode });
    assert.equal(verified.status, 200);
    assert.equal(verified.headers.get("cache-control"), "no-store");
    const sessionCookie = verified.headers.get("set-cookie");
    for (const property of [/Path=\/api/, /HttpOnly/, /SameSite=Lax/, /; Secure/]) assert.match(sessionCookie, property);
    const cookie = sessionCookie.split(";", 1)[0];

    const room = await post(server.url, { type: "create-free-room", ...pack }, { ...headers, Cookie: cookie });
    const { roomCode, error } = await room.json();
    assert.equal(room.status, 200, error);
    const invite = await request(server.url + `/api/rulebooks/rooms/${roomCode}/invite`, { headers });
    assert.equal(invite.status, 200);
    assert.match(invite.headers.get("set-cookie"), /; Secure/);

    // Authenticated Official Edition Manager can run isolated Studio Playtest in public mode without leaking into public catalog.
    const playtest = await post(server.url, {
      type: "start-draft-playtest",
      packId: pack.packId,
      version: pack.version,
      playtestMode: "sandbox",
      speed: 2,
    }, { ...headers, Cookie: cookie });
    assert.equal(playtest.status, 200);
    const playtestBody = await playtest.json();
    assert.ok(playtestBody.roomCode);
    const afterCatalog = await (await request(server.url + "/api/rulebooks/catalog", { headers: { ...headers, Cookie: cookie } })).json();
    assert.ok(!afterCatalog.activeRooms.some((r) => r.roomCode === playtestBody.roomCode));

    const logout = await auth("logout", {}, { Cookie: cookie });
    assert.match(logout.headers.get("set-cookie"), /Max-Age=0; Secure/);
    const me = await request(server.url + "/api/auth/me", { headers: { ...headers, Cookie: cookie } });
    assert.equal((await me.json()).authenticated, false);
  } finally {
    await server?.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("entry point rejects invalid public configuration and the seeder cannot create public previews", () => {
  const base = { PATH: process.env.PATH, NODE_NO_WARNINGS: "1", KELANA_ENV: "public" };
  const exec = (entry, args, env) => spawnSync(process.execPath, [fileURLToPath(new URL(entry, import.meta.url)), ...args], { env, encoding: "utf8" });
  const startup = exec("../dist/index.js", [], base);
  assert.equal(startup.status, 1);
  assert.match(startup.stderr, /Invalid runtime configuration:/);
  assert.doesNotMatch(startup.stdout, /listening/);
  const seed = exec("../scripts/seed-official.mjs", ["--mode", "preview", "--dry-run"], base);
  assert.equal(seed.status, 1);
  assert.match(seed.stderr, /production-preview-prohibited/);
});
