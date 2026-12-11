import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const DAY_MS = 86_400_000;
export const DEFAULT_MAP_DAILY_CREDITS = 3_000;
export type MapRequestKind = "tile" | "metadata" | "routing" | "geocoding";

export function parseMapDailyCredits(value?: string): number {
  if (!value?.trim()) return DEFAULT_MAP_DAILY_CREDITS;
  if (!/^\d+$/.test(value.trim())) throw new Error("Invalid runtime configuration: GEOAPIFY_DAILY_CREDIT_LIMIT");
  const limit = Number(value);
  if (!Number.isSafeInteger(limit * 4)) throw new Error("Invalid runtime configuration: GEOAPIFY_DAILY_CREDIT_LIMIT");
  return limit;
}

// An attempted upstream call reserves quarter-credits before dispatch. The shared
// SQLite file keeps one aggregate UTC bucket across workers and restarts.
export function createMapBudget(databasePath: string, limit = DEFAULT_MAP_DAILY_CREDITS, now = Date.now) {
  if (limit < 0 || !Number.isInteger(limit) || !Number.isSafeInteger(limit * 4)) {
    throw new Error("Invalid runtime configuration: GEOAPIFY_DAILY_CREDIT_LIMIT");
  }
  if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS map_provider_budget (
      slot INTEGER PRIMARY KEY CHECK (slot = 1),
      day INTEGER NOT NULL, units INTEGER NOT NULL DEFAULT 0,
      tiles INTEGER NOT NULL DEFAULT 0, tile_failures INTEGER NOT NULL DEFAULT 0,
      metadata INTEGER NOT NULL DEFAULT 0, routes INTEGER NOT NULL DEFAULT 0,
      geocoding INTEGER NOT NULL DEFAULT 0
    );
  `);
  const columns = db.prepare("PRAGMA table_info(map_provider_budget)").all() as { name?: string }[];
  if (!columns.some(column => column.name === "geocoding")) {
    db.exec("ALTER TABLE map_provider_budget ADD COLUMN geocoding INTEGER NOT NULL DEFAULT 0");
  }
  const write = db.prepare(`
    INSERT INTO map_provider_budget (slot, day, units, tiles, metadata, routes, geocoding)
    VALUES (1, $day, $units, $tiles, $metadata, $routes, $geocoding)
    ON CONFLICT(slot) DO UPDATE SET
      day = excluded.day,
      units = CASE WHEN day = excluded.day THEN units ELSE 0 END + excluded.units,
      tiles = CASE WHEN day = excluded.day THEN tiles ELSE 0 END + excluded.tiles,
      tile_failures = CASE WHEN day = excluded.day THEN tile_failures ELSE 0 END,
      metadata = CASE WHEN day = excluded.day THEN metadata ELSE 0 END + excluded.metadata,
      routes = CASE WHEN day = excluded.day THEN routes ELSE 0 END + excluded.routes,
      geocoding = CASE WHEN day = excluded.day THEN geocoding ELSE 0 END + excluded.geocoding
    WHERE day <= excluded.day AND
      (CASE WHEN day = excluded.day THEN units ELSE 0 END) + excluded.units <= $capacity
    RETURNING day
  `);
  const read = db.prepare("SELECT day, units, tiles, tile_failures, metadata, routes, geocoding FROM map_provider_budget WHERE slot = 1");
  const markTileFailure = db.prepare("UPDATE map_provider_budget SET tile_failures = tile_failures + 1 WHERE slot = 1 AND day = ?");

  return {
    limit,
    reserve(kind: MapRequestKind): number | undefined {
      const units = kind === "routing" || kind === "geocoding" ? 4 : 1;
      const capacity = limit * 4;
      if (capacity < units) return;
      const day = Math.floor(now() / DAY_MS);
      const row = write.get({
        day, units, capacity,
        tiles: Number(kind === "tile"),
        metadata: Number(kind === "metadata"),
        routes: Number(kind === "routing"),
        geocoding: Number(kind === "geocoding"),
      });
      return row ? day : undefined;
    },
    tileFailed(day: number) { markTileFailure.run(day); },
    retryAfter() {
      const time = now();
      const day = Math.floor(time / DAY_MS);
      const storedDay = Number(read.get()?.day ?? day);
      return Math.max(1, Math.ceil(((Math.max(storedDay, day) + 1) * DAY_MS - time) / 1000));
    },
    usage() {
      const day = Math.floor(now() / DAY_MS);
      const row = read.get();
      const current = row?.day === day ? row : undefined;
      return {
        budgetDay: new Date(day * DAY_MS).toISOString().slice(0, 10),
        budgetReservedCredits: Number(current?.units ?? 0) / 4,
        tileRequests: Number(current?.tiles ?? 0),
        tileFailures: Number(current?.tile_failures ?? 0),
        metadataRequests: Number(current?.metadata ?? 0),
        routingRequests: Number(current?.routes ?? 0),
        geocodingRequests: Number(current?.geocoding ?? 0),
      };
    },
    close() { db.close(); },
  };
}

export type MapBudget = ReturnType<typeof createMapBudget>;
