import type { IncomingMessage, ServerResponse } from "node:http";
import type { MapConfig, MapUsageSummary } from "@kelana-ria/contracts";
import { json } from "./http.js";
import type { MapBudget, MapRequestKind } from "./map-budget.js";
import {
  GEOAPIFY_FREE_DAILY_CREDITS,
  GEOAPIFY_ROUTING_CREDIT_COST,
  GEOAPIFY_TILE_CREDIT_COST,
  GEOAPIFY_WALKING_ATTRIBUTION,
} from "./provider-adapters.js";

const DEFAULT_GEOAPIFY_MAPS_BASE_URL = "https://maps.geoapify.com";
const ALLOWED_GEOAPIFY_HOSTS = new Set([
  "maps.geoapify.com",
  "tiles.geoapify.com",
  "api.geoapify.com",
]);
const MAP_STYLE_SOURCE_TYPES = new Set(["vector", "raster", "raster-dem", "geojson", "image"]);

export type MapProxyOptions = {
  geoapifyApiKey?: string;
  geoapifyMapsBaseUrl?: string;
  fetchImpl?: typeof fetch;
  dailyCreditLimit?: number;
  budget?: MapBudget;
  getRoutingRequestCount?: () => number;
  onStorageError?: (error: unknown) => void;
  onRequestFailure?: (reason: "quota" | "provider") => void;
};

function removeApiKey(url: URL) {
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase() === "apikey") url.searchParams.delete(key);
  }
}

function resourcePath(url: URL, configuredBase?: URL): string | undefined {
  if (configuredBase?.origin === url.origin) {
    const prefix = configuredBase.pathname.replace(/\/$/, "");
    if (url.pathname.startsWith(`${prefix}/`)) {
      return url.pathname.slice(prefix.length);
    }
  }
  if (url.protocol === "https:" && !url.port && ALLOWED_GEOAPIFY_HOSTS.has(url.hostname)) {
    return url.pathname;
  }
}

function isAllowedUpstream(rawUrl: string, configuredBase?: URL): URL | undefined {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return undefined;
  }
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password || parsed.hash) return;
  const path = resourcePath(parsed, configuredBase);
  if (!path || !/^\/v1\/(?:tile|tiles|tilejson|styles|fonts|sprites|glyphs)\//.test(path)) return;
  try {
    if (decodeURIComponent(parsed.pathname).split("/").some(part => part === ".." || part.includes("\\"))) return undefined;
  } catch {
    return undefined;
  }
  return parsed;
}

function encodeProxyParam(rawUrl: string): string {
  const normalized = rawUrl.replace(/%7B/gi, "{").replace(/%7D/gi, "}");
  return encodeURIComponent(normalized).replace(/%7B/gi, "{").replace(/%7D/gi, "}");
}

function proxyResource(value: string, configuredBase?: URL) {
  // Validate templates without expanding them, then encode them for MapLibre.
  const probe = value.replace(/%7B/gi, "{").replace(/%7D/gi, "}").replace(/\{[^}]+\}/g, "0");
  if (!isAllowedUpstream(probe, configuredBase)) throw new Error("Unsupported map resource");
  const clean = new URL(value);
  removeApiKey(clean);
  return `/api/map/asset?u=${encodeProxyParam(clean.toString())}`;
}

function rewriteStyleJson(
  style: Record<string, unknown>,
  configuredBase?: URL,
): Record<string, unknown> {
  const rewriteUrl = (value: unknown) => typeof value === "string" ? proxyResource(value, configuredBase) : value;

  const cloned = structuredClone(style);
  if (typeof cloned.sprite === "string") {
    cloned.sprite = rewriteUrl(cloned.sprite);
  } else if (Array.isArray(cloned.sprite)) {
    cloned.sprite = cloned.sprite.map((sprite) => ({ ...sprite, url: rewriteUrl(sprite.url) }));
  }
  if (typeof cloned.glyphs === "string") {
    cloned.glyphs = rewriteUrl(cloned.glyphs);
  }
  if (cloned.sources && typeof cloned.sources === "object") {
    for (const source of Object.values(cloned.sources as Record<string, unknown>)) {
      if (!source || typeof source !== "object") throw new Error("Invalid map source");
      const src = source as Record<string, unknown>;
      if (typeof src.type !== "string" || !MAP_STYLE_SOURCE_TYPES.has(src.type)) {
        throw new Error("Unsupported map source type");
      }
      if (typeof src.url === "string") src.url = rewriteUrl(src.url);
      if (typeof src.data === "string") src.data = rewriteUrl(src.data);
      if (Array.isArray(src.tiles)) {
        src.tiles = src.tiles.map((tile) => rewriteUrl(tile));
      }
    }
  }
  return cloned;
}

export function mapHandler(options: MapProxyOptions = {}) {
  const apiKey = options.geoapifyApiKey?.trim() || "";
  const mapsBaseUrl = (options.geoapifyMapsBaseUrl?.trim() || DEFAULT_GEOAPIFY_MAPS_BASE_URL).replace(/\/$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const configuredBase = (() => {
    try {
      return new URL(mapsBaseUrl);
    } catch {
      return undefined;
    }
  })();

  const { budget } = options;
  const live = Boolean(apiKey && budget && budget.limit > 0);

  function reserve(response: ServerResponse, kind: MapRequestKind): number | undefined {
    try {
      const day = budget?.reserve(kind);
      if (day !== undefined) return day;
      options.onRequestFailure?.("quota");
      json(response, 429, { error: "map-quota-exhausted" }, {
        "Cache-Control": "no-store", "Retry-After": String(budget?.retryAfter() ?? 1),
      });
    } catch (error) {
      options.onStorageError?.(error);
      json(response, 503, { error: "map-provider-unavailable" }, { "Cache-Control": "no-store" });
    }
  }

  function metadata(response: ServerResponse, value: object) {
    const body = JSON.stringify(value);
    if (body.includes(apiKey) || body.includes(encodeURIComponent(apiKey))) {
      throw new Error("Unredacted map metadata");
    }
    return json(response, 200, value, { "Cache-Control": "no-store" });
  }

  function config(): MapConfig {
    return {
      mode: live ? "geoapify-vector" : "offline-vector",
      styleUrl: live ? "/api/map/style.json" : null,
      attribution: GEOAPIFY_WALKING_ATTRIBUTION,
      mapLibreLicenseUrl: "/licenses/maplibre-gl.txt",
      tileCreditCost: GEOAPIFY_TILE_CREDIT_COST,
      routingCreditCost: GEOAPIFY_ROUTING_CREDIT_COST,
      freeDailyCredits: GEOAPIFY_FREE_DAILY_CREDITS,
    };
  }

  function usage(): MapUsageSummary {
    const reserved = budget?.usage();
    const tileRequests = reserved?.tileRequests ?? 0;
    const tileFailures = reserved?.tileFailures ?? 0;
    const routingRequests = options.getRoutingRequestCount?.() ?? reserved?.routingRequests ?? 0;
    const estimatedTileCredits = Number((tileRequests * GEOAPIFY_TILE_CREDIT_COST).toFixed(2));
    const estimatedRoutingCredits = routingRequests * GEOAPIFY_ROUTING_CREDIT_COST;
    return {
      ...reserved,
      mode: live ? "geoapify-vector" : "offline-vector",
      tileRequests,
      tileFailures,
      estimatedTileCredits,
      routingRequests,
      estimatedRoutingCredits,
      totalEstimatedCredits: Number((estimatedTileCredits + estimatedRoutingCredits).toFixed(2)),
      freeDailyCredits: GEOAPIFY_FREE_DAILY_CREDITS,
      budgetDailyCreditLimit: budget?.limit ?? 0,
    };
  }

  return async (request: IncomingMessage, response: ServerResponse, url: URL) => {
    if (request.method !== "GET") return json(response, 405, { error: "method-not-allowed" });

    if (url.pathname === "/api/map/config") {
      return json(response, 200, config());
    }

    if (url.pathname === "/api/map/usage") {
      return json(response, 200, usage(), { "Cache-Control": "no-store" });
    }

    if (url.pathname === "/api/map/style.json") {
      if (!live) return json(response, 503, { error: "map-provider-unconfigured" });
      if (reserve(response, "metadata") === undefined) return;
      try {
        const upstream = await fetchImpl(
          `${mapsBaseUrl}/v1/styles/osm-bright/style.json?apiKey=${encodeURIComponent(apiKey)}`,
          { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(8_000) },
        );
        if (!upstream.ok) throw new Error("Map style unavailable");
        const style = (await upstream.json()) as Record<string, unknown>;
        if (style?.version !== 8 || !Array.isArray(style.layers) || !style.sources || typeof style.sources !== "object") {
          throw new Error("Invalid map style");
        }
        const rewritten = rewriteStyleJson(style, configuredBase);
        return metadata(response, rewritten);
      } catch {
        options.onRequestFailure?.("provider");
        return json(response, 502, { error: "map-provider-unavailable" });
      }
    }

    const assetMatch = url.pathname.match(/^\/api\/map\/asset((?:@\dx)?\.(?:json|png))?$/);
    if (assetMatch) {
      if (!live) return json(response, 503, { error: "map-provider-unconfigured" });
      const rawTarget = url.searchParams.get("u");
      if (!rawTarget) return json(response, 400, { error: "invalid-map-asset" });
      const parsed = isAllowedUpstream(rawTarget, configuredBase);
      if (!parsed) return json(response, 400, { error: "invalid-map-asset" });
      if (assetMatch[1]) {
        parsed.pathname += assetMatch[1];
      }

      removeApiKey(parsed);
      parsed.searchParams.set("apiKey", apiKey);
      const path = resourcePath(parsed, configuredBase) ?? "";
      const countsAsTile = /^\/v1\/tiles?\//.test(path) && !path.endsWith(".json");
      const day = reserve(response, countsAsTile ? "tile" : "metadata");
      if (day === undefined) return;
      try {
        const upstream = await fetchImpl(parsed.toString(), {
          redirect: "error",
          signal: AbortSignal.timeout(8_000),
        });
        if (!upstream.ok) throw new Error("Map asset unavailable");
        const contentType = upstream.headers.get("content-type") ?? "application/octet-stream";
        if (/json/i.test(contentType)) {
          // Rewrite TileJSON URLs inside Geoapify source definitions so apiKey stays server-side.
          const data = (await upstream.json()) as Record<string, unknown>;
          if (Array.isArray(data.tiles)) {
            data.tiles = data.tiles.map((tile) => {
              if (typeof tile !== "string") throw new Error("Unsupported tile resource");
              return proxyResource(tile, configuredBase);
            });
          }
          return metadata(response, data);
        }
        if (!/^(?:image\/(?:png|webp|jpe?g)|application\/(?:octet-stream|(?:x-)?protobuf|(?:vnd\.)?mapbox-vector-tile))(?:;|$)/i.test(contentType)) {
          throw new Error("Unsupported map asset format");
        }
        const bytes = Buffer.from(await upstream.arrayBuffer());
        response.writeHead(200, {
          "Cache-Control": upstream.headers.get("cache-control") ?? "no-store",
          "Content-Type": contentType,
          "Content-Length": bytes.byteLength,
          "X-Content-Type-Options": "nosniff",
        });
        response.end(bytes);
        return;
      } catch {
        options.onRequestFailure?.("provider");
        if (countsAsTile) budget?.tileFailed(day);
        return json(response, 502, { error: "map-provider-unavailable" });
      }
    }

    return json(response, 404, { error: "not-found" });
  };
}
