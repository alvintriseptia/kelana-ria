import { createHash, timingSafeEqual } from "node:crypto";
import { statfsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname } from "node:path";
import { json } from "./http.js";
import type { MapBudget } from "./map-budget.js";

export const opsMetricsPath = "/api/ops/metrics";
const sampleIntervalMs = 10_000;
const countFields = {
  mapQuota: 0, mapFailures: 0, otpQuota: 0, emailFailures: 0,
  studioQuota: 0, studioBusy: 0, studioBudgetFailures: 0, studioProviderFailures: 0, studioRateLimited: 0,
  claimRoomsRecovered: 0, claimTickFailures: 0, paymentReconciliationFailures: 0,
  sqliteBusy: 0, sqliteFull: 0, sqliteFailures: 0,
};

export function readOpsMetricsToken(value?: string, setting = "KELANA_OPS_METRICS_TOKEN"): string | undefined {
  const token = value?.trim();
  if (token && !/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
    throw new Error("Invalid runtime configuration: " + setting);
  }
  return token || undefined;
}

function sampleStorage(databasePath: string) {
  if (databasePath === ":memory:") return { mode: "memory", dataBytes: null, freeBytes: null, totalBytes: null };
  try {
    const data = statSync(databasePath);
    const wal = statSync(databasePath + "-wal", { throwIfNoEntry: false });
    const fs = statfsSync(dirname(databasePath));
    return {
      mode: "file", dataBytes: data.size + (wal?.size ?? 0),
      freeBytes: fs.bavail * fs.bsize, totalBytes: fs.blocks * fs.bsize,
    };
  } catch {
    return { mode: "unavailable", dataBytes: null, freeBytes: null, totalBytes: null };
  }
}

export function createOpsMetrics(token: string, databasePath: string) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const expected = digest(`Bearer ${token}`);
  const startedAt = performance.now();
  const counters = { ...countFields };
  const http = { responses: 0, clientErrors: 0, serverErrors: 0, aborted: 0 };
  const streams = {
    claim: { active: 0, opened: 0, withLastEventId: 0 },
    seek: { active: 0, opened: 0, withLastEventId: 0 },
  };
  const streamResponses = new WeakSet<ServerResponse>();
  let lastStorageSample: ReturnType<typeof sampleStorage> | undefined;
  let lastSampleAt = 0;

  function sqliteError(error: unknown) {
    if (!error || typeof error !== "object" || !("errcode" in error) || typeof error.errcode !== "number") return;
    const code = error.errcode & 0xff;
    if (code === 5 || code === 6) counters.sqliteBusy++;
    else if (code === 13) counters.sqliteFull++;
    else counters.sqliteFailures++;
  }

  function count(event: keyof typeof counters) { counters[event]++; }

  function trackResponse(path: string, response: ServerResponse) {
    // Retain only these fixed route classes in the listeners.
    const isOtp = path === "/api/auth/request-otp";
    const isStudioAi =
      path === "/api/rulebooks/studio/ai-suggest" ||
      path === "/api/rulebooks/studio/ai-chat" ||
      path.startsWith("/api/rulebooks/studio/kelana/");
    response.once("finish", () => {
      if (streamResponses.has(response)) return;
      const { statusCode } = response;
      http.responses++;
      if (statusCode >= 500) http.serverErrors++;
      else if (statusCode >= 400) http.clientErrors++;
      if (isStudioAi && statusCode === 429) count("studioRateLimited");
      if (isOtp) {
        if (statusCode === 429) count("otpQuota");
        if (statusCode === 503) count("emailFailures");
      }
    });
    response.once("close", () => {
      if (!response.writableFinished && !streamResponses.has(response)) http.aborted++;
    });
  }

  function trackStream(format: keyof typeof streams, request: IncomingMessage, response: ServerResponse) {
    const stream = streams[format];
    const lastId = request.headers["last-event-id"];
    streamResponses.add(response);
    stream.active++;
    stream.opened++;
    if (typeof lastId === "string" && /^\d{1,16}$/.test(lastId)) stream.withLastEventId++;
    response.once("close", () => { stream.active--; });
  }

  function snapshot(mapBudget?: MapBudget, getStudioAiUsage?: () => unknown) {
    const now = performance.now();
    if (!lastStorageSample || now - lastSampleAt >= sampleIntervalMs) {
      lastStorageSample = sampleStorage(databasePath);
      lastSampleAt = now;
    }
    let map = null;
    try {
      if (mapBudget) map = { dailyCreditLimit: mapBudget.limit, ...mapBudget.usage() };
    } catch (error) {
      sqliteError(error);
    }
    let studioAi: unknown = null;
    try {
      if (getStudioAiUsage) studioAi = getStudioAiUsage() ?? null;
    } catch (error) {
      sqliteError(error);
    }
    const { rss, heapUsed } = process.memoryUsage();
    return {
      version: 1,
      uptimeSeconds: Math.floor((now - startedAt) / 1000),
      process: { rssBytes: rss, heapUsedBytes: heapUsed },
      storage: lastStorageSample,
      http, streams, counters, map, studioAi,
    };
  }

  function handle(
    request: IncomingMessage,
    response: ServerResponse,
    mapBudget?: MapBudget,
    getStudioAiUsage?: () => unknown,
  ) {
    const authorized = request.method === "GET" && request.headers.authorization &&
      timingSafeEqual(expected, digest(request.headers.authorization));
    const headers = { "Cache-Control": "no-store" };
    if (!authorized) return json(response, 404, { error: "not-found" }, headers);
    return json(response, 200, snapshot(mapBudget, getStudioAiUsage), headers);
  }

  return { count, sqliteError, trackResponse, trackStream, handle };
}
