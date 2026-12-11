import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createSoloServer } from "../dist/index.js";
import { createTestCommunity, makeClient, signInWithSandboxOtp } from "./auth-client.mjs";

const token = "synthetic-operator-credential-for-rehearsal";
const metricsPath = "/api/ops/metrics";
const authorization = { Authorization: `Bearer ${token}` };

async function start(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), "kelana-ops-"));
  const server = createSoloServer({ databasePath: join(dir, "game.sqlite"), ...options });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { force: true, recursive: true });
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test("operational snapshots are opt-in, authenticated and aggregate request and map pressure", async t => {
  const disabled = await start(t);
  assert.equal((await fetch(disabled + metricsPath, { headers: authorization })).status, 404);
  assert.equal((await fetch(disabled + "/api/health")).status, 200);
  const origin = await start(t, { opsMetricsToken: token, mapProxy: {
    geoapifyApiKey: "synthetic-geoapify-secret", dailyCreditLimit: 1,
    fetchImpl: async () => new Response("unavailable", { status: 503 }),
  } });
  assert.equal((await fetch(origin + metricsPath)).status, 404);
  assert.equal((await fetch(origin + metricsPath, { headers: { Authorization: "Bearer wrong" } })).status, 404);
  assert.equal((await fetch(origin + "/api/private-user-marker?location=private-location-marker")).status, 404);
  for (let index = 0; index < 4; index++) assert.equal((await fetch(origin + "/api/map/style.json")).status, 502);
  assert.equal((await fetch(origin + "/api/map/style.json")).status, 429);
  const response = await fetch(origin + metricsPath, { headers: authorization });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.text();
  assert.doesNotMatch(body, /private-user-marker|private-location-marker|kelana-ops-|synthetic-geoapify-secret|synthetic-operator-credential/);
  const snapshot = JSON.parse(body);
  assert.equal(snapshot.http.serverErrors, 4);
  assert.equal(snapshot.http.clientErrors, 2);
  assert.equal(snapshot.counters.mapFailures, 4);
  assert.equal(snapshot.counters.mapQuota, 1);
  assert.equal(snapshot.map.budgetReservedCredits, 1);
  assert.ok(snapshot.storage.dataBytes > 0);
  assert.ok(snapshot.storage.freeBytes >= 0);
  assert.ok(snapshot.process.rssBytes > 0);
});

test("Seek stream counters observe resume and close without inflating HTTP errors", async t => {
  const origin = await start(t, { opsMetricsToken: token, allowSandboxAuthOtp: true });
  const host = makeClient(origin);
  const session = await signInWithSandboxOtp(host, "metrics-host@kelana.test");
  const room = await host.post("/api/rulebooks", {
    type: "create-free-room", packId: "official-jakarta-compact-seek", version: 3, mode: "group",
  });
  assert.equal(room.status, 200);
  const cookie = session.setCookies[0].split(";")[0];
  const { roomCode } = room.body;
  const streamUrl = origin + `/api/rulebooks/rooms/${roomCode}/events`;
  async function open(lastEventId) {
    const controller = new AbortController();
    const response = await fetch(streamUrl, {
      headers: { Cookie: cookie, ...(lastEventId !== undefined ? { "Last-Event-ID": lastEventId } : {}) },
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3_000)]),
    });
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (!text.includes("event: rev\n")) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false);
      text += decoder.decode(chunk.value, { stream: true });
    }
    const id = text.match(/^id: (\d+)/m)?.[1];
    assert.ok(id);
    return { controller, id };
  }
  const view = async () => (await (await fetch(origin + metricsPath, { headers: authorization })).json());
  const first = await open();
  const second = await open(first.id);
  assert.deepEqual((await view()).streams.seek, { active: 2, opened: 2, withLastEventId: 1 });
  first.controller.abort();
  second.controller.abort();
  await t.waitFor(async () => assert.equal((await view()).streams.seek.active, 0));
  assert.equal((await view()).http.aborted, 0);
});

test("a simulated SQLite full reservation reports aggregate pressure and leaves health available", async t => {
  const origin = await start(t, { opsMetricsToken: token, mapProxy: {
    geoapifyApiKey: "synthetic-geoapify-secret",
    budget: {
      limit: 1, reserve() { throw Object.assign(new Error("fixture-private-path"), { errcode: 13 }); },
      usage() { return { budgetReservedCredits: 0 }; }, close() {},
    },
    fetchImpl() { assert.fail("No provider request after a storage failure"); },
  } });
  assert.equal((await fetch(origin + "/api/map/style.json")).status, 503);
  const health = await fetch(origin + "/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("cache-control"), "no-store");
  const body = await (await fetch(origin + metricsPath, { headers: authorization })).text();
  assert.doesNotMatch(body, /fixture-private-path/);
  const snapshot = JSON.parse(body);
  assert.equal(snapshot.counters.sqliteFull, 1);
  assert.equal(snapshot.counters.mapFailures, 0);
});

test("offline map responses do not count as provider failures", async t => {
  const origin = await start(t, { opsMetricsToken: token });
  assert.equal((await fetch(origin + "/api/map/style.json")).status, 503);
  const snapshot = await (await fetch(origin + metricsPath, { headers: authorization })).json();
  assert.equal(snapshot.counters.mapFailures, 0);
  assert.equal(snapshot.counters.mapQuota, 0);
});

test("operational metrics report aggregate Studio AI tokens without PII and count Kelana 429 responses", async t => {
  const secretEmail = "ops-ai-creator@kelana.test";
  const secretToken = "synthetic-cf-bearer-secret-42";
  const origin = await start(t, {
    opsMetricsToken: token,
    allowSandboxAuthOtp: true,
    studioAi: {
      enabled: true,
      mode: "recorded-rehearsal",
      accountId: "synthetic-cf-acct",
      apiToken: secretToken,
      limits: {
        dailyAttempts: 40,
        accountDailyAttempts: 20,
        concurrentAttempts: 2,
      },
      fetchImpl: async () => Response.json({
        success: true,
        result: {
          response: JSON.stringify({ reply: "Siap bantu menyusun brief." }),
          usage: { prompt_tokens: 180, completion_tokens: 65, total_tokens: 245 },
        },
      }),
    },
  });
  const creator = makeClient(origin);
  await signInWithSandboxOtp(creator, secretEmail);

  const created = await creator.post("/api/rulebooks/studio/kelana/sessions", {
    communitySlug: await createTestCommunity(creator),
    prompt: "Tur sejarah Blok M santai 120 menit untuk 4 tim mahasiswa tanpa belanja wajib.",
    areaPresetId: "blok-m",
    format: "claim-the-city",
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));

  // Trigger per-minute rate limit on /api/rulebooks/studio/kelana/sessions/:id/brief
  const sessionId = created.body.session.sessionId;
  let hit429 = false;
  for (let i = 0; i < 15; i++) {
    const res = await creator.post(`/api/rulebooks/studio/kelana/sessions/${sessionId}/brief`, {
      message: `Catatan brief singkat ke-${i}`,
    });
    if (res.status === 429) {
      hit429 = true;
      break;
    }
  }
  assert.equal(hit429, true, "expected 429 from /api/rulebooks/studio/kelana/sessions/:id/brief");

  const resp = await fetch(origin + metricsPath, { headers: authorization });
  assert.equal(resp.status, 200);
  const raw = await resp.text();
  assert.doesNotMatch(raw, /ops-ai-creator@kelana\.test|synthetic-cf-bearer-secret-42|synthetic-cf-acct/);
  const snapshot = JSON.parse(raw);
  assert.equal(snapshot.studioAi.mode, "recorded-rehearsal");
  assert.ok(snapshot.studioAi.dailyUsed >= 1);
  assert.equal(snapshot.studioAi.dailyLimit, 40);
  assert.equal(snapshot.studioAi.concurrentLimit, 2);
  assert.ok(snapshot.studioAi.tokensToday.prompt >= 180);
  assert.ok(snapshot.studioAi.tokensToday.completion >= 65);
  assert.equal(
    snapshot.studioAi.tokensToday.total,
    snapshot.studioAi.tokensToday.prompt + snapshot.studioAi.tokensToday.completion,
  );
  assert.ok(snapshot.counters.studioRateLimited >= 1);
});
