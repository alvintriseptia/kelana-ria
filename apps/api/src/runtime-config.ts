import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { normalizeEmail } from "./auth-store.js";
import { parseMapDailyCredits } from "./map-budget.js";
import { readOpsMetricsToken } from "./operational-metrics.js";
import { isPublicOsmService } from "./osm-poi-curator.js";
import { studioAiBudgetSettings, studioAiLimitsFromEnv, studioAiOptionalBudgetSettings } from "./studio-ai-budget.js";
import { readProductionMidtransConfig } from "./midtrans-production-config.js";

type Env = Record<string, string | undefined>;
export type RuntimeMode = "local" | "test" | "staging" | "public";
type HostedMode = Extract<RuntimeMode, "staging" | "public">;
export type HttpsProxy = { origin: string; peer: string };

const sandboxFlags = [
  "ALLOW_SIMULATED_LOCATION", "ALLOW_SANDBOX_AUTH_OTP",
  "ALLOW_RULEBOOK_SANDBOX_CHECKOUT", "ALLOW_OFFICIAL_PREVIEW",
] as const;
const providerEndpoints = [
  "EMAIL_API_BASE_URL", "CLOUDFLARE_AI_BASE_URL", "GEOAPIFY_MAPS_BASE_URL",
  "GEOAPIFY_ROUTING_BASE_URL", "OVERPASS_API_URL", "NOMINATIM_API_URL",
  "MIDTRANS_SANDBOX_SNAP_URL", "MIDTRANS_SANDBOX_API_URL",
] as const;
const providerSettings = [
  "EMAIL_API_KEY", "EMAIL_FROM", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_AI_MODEL", "CLOUDFLARE_AI_DISABLE_THINKING", "GEOAPIFY_API_KEY", "GEOAPIFY_DAILY_CREDIT_LIMIT", "MIDTRANS_SERVER_KEY", ...providerEndpoints,
  "STUDIO_AI_ENABLED", ...studioAiBudgetSettings, ...studioAiOptionalBudgetSettings,
] as const;

function invalid(...keys: string[]): never {
  throw new Error("Invalid runtime configuration: " + keys.join(", "));
}

function flag(env: Env, key: string): boolean {
  const value = env[key]?.trim().toLowerCase();
  if (!value || value === "0" || value === "false") return false;
  if (value === "1" || value === "true") return true;
  return invalid(key);
}

export function runtimeMode(env: Env): RuntimeMode {
  const requested = env.KELANA_ENV?.trim().toLowerCase();
  const node = env.NODE_ENV?.trim().toLowerCase();
  if (requested === "production" || requested === "public") return "public";
  if (requested === "staging") return "staging";
  if (requested === "local" || requested === "test") {
    if (node === "production") return invalid("KELANA_ENV", "NODE_ENV");
    return requested;
  }
  if (requested) return invalid("KELANA_ENV");
  return node === "production" ? "public" : node === "test" ? "test" : "local";
}

function validateUrl(value: string, key: string, https: boolean): URL {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return invalid(key);
  }
  if (parsed.protocol !== "https:" && (https || parsed.protocol !== "http:")) return invalid(key);
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return invalid(key);
  return parsed;
}

function validateProviders(env: Env, mode: RuntimeMode) {
  const hosted = mode === "staging" || mode === "public";
  for (const name of providerEndpoints) {
    if (env[name]) {
      const url = validateUrl(env[name], name, hosted);
      if (hosted && (name === "NOMINATIM_API_URL" || name === "OVERPASS_API_URL") && isPublicOsmService(url)) invalid(name);
    }
  }
  for (const name of ["EMAIL_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "GEOAPIFY_API_KEY", "MIDTRANS_SERVER_KEY"]) {
    if (env[name] && (/\s/.test(env[name]) || /^replace[-_ ]?me$/i.test(env[name]))) invalid(name);
  }
  if (Boolean(env.CLOUDFLARE_ACCOUNT_ID) !== Boolean(env.CLOUDFLARE_API_TOKEN)) invalid("CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN");
  if (env.CLOUDFLARE_AI_DISABLE_THINKING !== undefined) flag(env, "CLOUDFLARE_AI_DISABLE_THINKING");
  if (flag(env, "STUDIO_AI_ENABLED")) {
    if (!env.CLOUDFLARE_ACCOUNT_ID) invalid("STUDIO_AI_ENABLED", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN");
    const missing = hosted ? studioAiBudgetSettings.filter(name => !env[name]) : [];
    if (missing.length) invalid(...missing);
  }
  studioAiLimitsFromEnv(env);
  if (Boolean(env.EMAIL_API_KEY) !== Boolean(env.EMAIL_FROM) || (mode === "public" && !env.EMAIL_API_KEY)) invalid("EMAIL_API_KEY", "EMAIL_FROM");
  if (env.EMAIL_FROM && !normalizeEmail(env.EMAIL_FROM)) invalid("EMAIL_FROM");
  if (env.MIDTRANS_SERVER_KEY && (!env.MIDTRANS_SERVER_KEY.startsWith("SB-Mid-server-") || mode === "public")) invalid("MIDTRANS_SERVER_KEY");
}

export function readRuntimeConfig(env: Env) {
  const mode = runtimeMode(env);
  const isPublic = mode === "public";
  const stage = mode === "staging";
  const hosted = isPublic || stage;
  const productionMidtrans = readProductionMidtransConfig(env, mode);
  const flags = Object.fromEntries(sandboxFlags.map((name) => [name, flag(env, name)]));
  if (isPublic) {
    const enabled = sandboxFlags.filter((name) => flags[name]);
    if (enabled.length) invalid(...enabled);
    if (env.OSM_POI_MODE && env.OSM_POI_MODE !== "live") invalid("OSM_POI_MODE");
    if (env.MIDTRANS_SANDBOX_SNAP_URL || env.MIDTRANS_SANDBOX_API_URL) invalid("MIDTRANS_SANDBOX_SNAP_URL", "MIDTRANS_SANDBOX_API_URL");
  }
  if (stage) {
    const unscoped = ["KELANA_DATABASE_PATH", "RULEBOOK_DB_PATH", "SOLO_DATABASE_PATH", "KELANA_OPS_METRICS_TOKEN", ...providerSettings].filter((name) => env[name]?.trim());
    if (unscoped.length) invalid(...unscoped);
  }
  const providerEnv: Env = Object.fromEntries(providerSettings.map((name) => [name, env[stage ? "KELANA_STAGING_" + name : name]?.trim()]));
  validateProviders(providerEnv, mode);
  const mapDailyCredits = parseMapDailyCredits(providerEnv.GEOAPIFY_DAILY_CREDIT_LIMIT);
  const opsSetting = stage ? "KELANA_STAGING_OPS_METRICS_TOKEN" : "KELANA_OPS_METRICS_TOKEN";
  const opsMetricsToken = readOpsMetricsToken(env[opsSetting], opsSetting);

  const databaseKey = stage ? "KELANA_STAGING_DATABASE_PATH" : "KELANA_DATABASE_PATH";
  const databasePath = env[databaseKey]?.trim() || (!hosted ? env.SOLO_DATABASE_PATH?.trim() : undefined);
  if (hosted && (!databasePath || !isAbsolute(databasePath))) invalid(databaseKey);
  const host = env.HOST?.trim() || "127.0.0.1";
  const port = Number(env.PORT?.trim() || 8787);
  if (!Number.isInteger(port) || port < 0 || port > 65_535 || (hosted && port === 0)) invalid("PORT");
  const cookieFlag = flag(env, "SOLO_SECURE_COOKIE");
  let proxy: HttpsProxy | undefined;
  if (hosted && (isPublic || env.KELANA_PUBLIC_ORIGIN || env.KELANA_TRUSTED_PROXY_IP)) {
    const origin = validateUrl(env.KELANA_PUBLIC_ORIGIN?.trim() ?? "", "KELANA_PUBLIC_ORIGIN", true);
    if (origin.pathname !== "/") invalid("KELANA_PUBLIC_ORIGIN");
    const peer = env.KELANA_TRUSTED_PROXY_IP?.trim() ?? "";
    if (!isIP(peer)) invalid("KELANA_TRUSTED_PROXY_IP");
    if (env.SOLO_SECURE_COOKIE !== undefined && !cookieFlag) invalid("SOLO_SECURE_COOKIE");
    proxy = { origin: origin.origin, peer };
  }
  if (stage && !proxy && !["127.0.0.1", "::1", "localhost"].includes(host)) invalid("HOST", "KELANA_PUBLIC_ORIGIN");
  const rawOfficialEmail = env.OFFICIAL_EDITION_EMAIL?.trim();
  let officialEditionEmail: string | undefined;
  if (rawOfficialEmail) {
    const normalized = rawOfficialEmail.includes(",") ? null : normalizeEmail(rawOfficialEmail);
    if (!normalized) invalid("OFFICIAL_EDITION_EMAIL");
    officialEditionEmail = normalized;
  }
  const development = mode === "local" && env.NODE_ENV === "development";
  return {
    mode, providerEnv, productionMidtrans, proxy, host, port, databasePath, mapDailyCredits, opsMetricsToken,
    officialEditionEmail,
    secureCookie: Boolean(proxy) || cookieFlag,
    allowSimulatedLocation: flags.ALLOW_SIMULATED_LOCATION || development,
    allowSandboxAuthOtp: flags.ALLOW_SANDBOX_AUTH_OTP || development,
    allowRulebookSandboxCheckout: flags.ALLOW_RULEBOOK_SANDBOX_CHECKOUT,
  };
}

// A durable role marker prevents hosted instances from opening each other's files.
export function bindRuntimeDatabase(path: string, mode: HostedMode) {
  const database = new DatabaseSync(path);
  try {
    database.exec("BEGIN IMMEDIATE");
    const hasMarker = database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'kelana_runtime'").get();
    if (!hasMarker && mode === "staging" &&
        database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
      invalid("KELANA_STAGING_DATABASE_PATH");
    }
    database.exec("CREATE TABLE IF NOT EXISTS kelana_runtime (slot INTEGER PRIMARY KEY CHECK (slot = 1), mode TEXT NOT NULL)");
    database.prepare("INSERT OR IGNORE INTO kelana_runtime VALUES (1, ?)").run(mode);
    if (database.prepare("SELECT mode FROM kelana_runtime WHERE slot = 1").get()?.mode !== mode) {
      invalid(mode === "staging" ? "KELANA_STAGING_DATABASE_PATH" : "KELANA_DATABASE_PATH");
    }
    database.exec("COMMIT");
  } finally {
    database.close();
  }
}

function normalizePeer(addr: string | undefined) {
  return addr?.toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
}

export function otpClientAddress(request: IncomingMessage, proxy?: HttpsProxy) {
  const peer = normalizePeer(request.socket.remoteAddress) ?? "local";
  const forwarded = request.headers["x-forwarded-for"];
  if (!proxy || peer !== normalizePeer(proxy.peer) || typeof forwarded !== "string") return peer;
  const address = forwarded.trim();
  if (address.includes("%") || !isIP(address)) return peer;
  const normalized = normalizePeer(address)!;
  // Collapse textual variants of a single IPv6 address into one throttle bucket.
  return isIP(normalized) === 6 ? new URL(`http://[${normalized}]`).hostname.slice(1, -1) : normalized;
}

export function trustedHttpsRequest(request: IncomingMessage, proxy: HttpsProxy): boolean {
  const expectedHost = new URL(proxy.origin).host;
  const site = request.headers["sec-fetch-site"];
  const trustedMutation = request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS" ||
    site === undefined || site === "same-origin" || site === "none";
  return normalizePeer(request.socket.remoteAddress) === normalizePeer(proxy.peer) &&
    request.headers["x-forwarded-proto"] === "https" &&
    request.headers.host?.toLowerCase() === expectedHost &&
    trustedMutation &&
    (request.headers.origin === undefined || request.headers.origin === proxy.origin);
}
