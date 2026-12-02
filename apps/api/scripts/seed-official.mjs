#!/usr/bin/env node
import path from "node:path";
import { bindRuntimeDatabase, runtimeMode } from "../dist/runtime-config.js";
import { authStore, loadVersionedOfficialClaimBundles, rulebookStore } from "../dist/index.js";

const UNSAFE_PROD_PREVIEW_FLAGS = [
  "ALLOW_OFFICIAL_PREVIEW",
  "ALLOW_SIMULATED_LOCATION",
  "ALLOW_SANDBOX_AUTH_OTP",
  "ALLOW_RULEBOOK_SANDBOX_CHECKOUT",
  "ALLOW_HIDE_SEEK_QA",
];

function usage() {
  console.log(`Usage: npm run seed:official -- --mode <preview|release|cleanup|pause|withdraw> [options]

Options:
  --mode <preview|release|cleanup|pause|withdraw>  Required operation mode.
  --edition <id>                                   Filter a specific edition directory under packs dir.
  --pack-id <id>                                   Target official pack ID (required for pause/withdraw).
  --version <n>                                    Target numeric version (e.g. 1; required for pause/withdraw).
  --organizer <userId>                             Authorized organizer user ID (required for preview).
  --reason <text>                                  Operator reason (required for pause/withdraw).
  --db <path>                                      SQLite DB path (default: $KELANA_DATABASE_PATH, $RULEBOOK_DB_PATH, $SOLO_DATABASE_PATH, or :memory: for --dry-run).
  --packs-dir <path>                               Official packs directory (default: apps/api/packs/official).
  --dry-run                                        Validate and report without writing to the database.
  --help                                           Show this help message.
`);
}

function parseArgs(argv) {
  const args = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      args.help = true;
    } else if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token.startsWith("--") && i + 1 < argv.length) {
      const key = token.slice(2);
      const val = argv[++i];
      if (key === "mode") args.mode = val;
      else if (key === "edition") args.edition = val;
      else if (key === "pack-id") args.packId = val;
      else if (key === "version") args.version = Number(val);
      else if (key === "organizer") args.organizer = val;
      else if (key === "reason") args.reason = val;
      else if (key === "db") args.db = val;
      else if (key === "packs-dir") args.packsDir = val;
      else throw new Error(`Unknown option: ${token}`);
    } else {
      throw new Error(`Unexpected argument: ${token}`);
    }
  }
  return args;
}

function fail(message, extra = {}) {
  console.error(JSON.stringify({ ok: false, error: message, ...extra }, null, 2));
  process.exit(1);
}

try {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    process.exit(0);
  }
  if (!["preview", "release", "cleanup", "pause", "withdraw"].includes(args.mode ?? "")) {
    fail("invalid-mode", { message: "Specify --mode preview, release, cleanup, pause, or withdraw." });
  }
  if (args.version !== undefined && (!Number.isSafeInteger(args.version) || args.version < 1)) {
    fail("invalid-version", { message: "--version must be a positive integer." });
  }
  const envName = (process.env.NODE_ENV ?? "").toLowerCase();
  const mode = runtimeMode(process.env);
  const isProd = envName === "production" || mode === "public";
  if (isProd) {
    if (args.mode === "preview") {
      fail("production-preview-prohibited", { message: "Preview seeding is prohibited in production." });
    }
    const unsafeFlags = UNSAFE_PROD_PREVIEW_FLAGS.filter((flag) => process.env[flag] === "1" || process.env[flag] === "true");
    if (unsafeFlags.length > 0) {
      fail("unsafe-production-flags", { message: "Refusing to run official seed with preview/sandbox flags in production.", unsafeFlags });
    }
  }

  const stagedDb = process.env.KELANA_STAGING_DATABASE_PATH;
  if (mode === "staging" && (args.db || process.env.KELANA_DATABASE_PATH || process.env.RULEBOOK_DB_PATH || process.env.SOLO_DATABASE_PATH)) {
    fail("isolated-staging-database-required", { message: "Set KELANA_STAGING_DATABASE_PATH for staging seed operations." });
  }
  const dbPath = (mode === "staging" ? stagedDb :
    args.db ?? process.env.KELANA_DATABASE_PATH ?? process.env.RULEBOOK_DB_PATH ?? process.env.SOLO_DATABASE_PATH) ??
    (args.dryRun ? ":memory:" : undefined);
  if (!dbPath) {
    fail("db-path-required", {
      message: "Provide --db <path> or set KELANA_DATABASE_PATH / RULEBOOK_DB_PATH (no implicit destructive reset).",
    });
  }
  const resolvedDb = dbPath === ":memory:" ? ":memory:" : path.resolve(dbPath);
  if (!args.dryRun && (mode === "staging" || mode === "public")) {
    if (resolvedDb === ":memory:" || !path.isAbsolute(dbPath)) fail("invalid-hosted-database-path");
    bindRuntimeDatabase(resolvedDb, mode);
  }
  const auth = authStore(resolvedDb);
  const store = rulebookStore(resolvedDb, {
    hasAccount: auth.hasUser,
    officialPacksDir: args.packsDir ? path.resolve(args.packsDir) : undefined,
  });
  try {
    if (args.mode === "cleanup") {
      const report = store.cleanupObsoleteOfficialClaim({ dryRun: args.dryRun });
      console.log(JSON.stringify({ mode: "cleanup", dbPath: resolvedDb, ...report }, null, 2));
      process.exit(0);
    }

    if (args.mode === "pause" || args.mode === "withdraw") {
      if (!args.packId || !args.version || !args.reason) {
        fail("availability-args-required", {
          message: `--mode ${args.mode} requires --pack-id <id>, --version <n>, and --reason <text>.`,
        });
      }
      if (args.dryRun) {
        const existing = store.listAllVersions().find((r) => r.packId === args.packId && r.version === args.version && r.isOfficial);
        if (!existing) fail("not-found", { mode: args.mode, packId: args.packId, version: args.version });
        console.log(JSON.stringify({
          ok: true, mode: args.mode, dbPath: resolvedDb, dryRun: true,
          packId: existing.packId, version: existing.version, currentStatus: existing.status, targetStatus: "paused", reason: args.reason,
        }, null, 2));
        process.exit(0);
      }
      const res = store.setOfficialEditionAvailability({
        packId: args.packId,
        version: args.version,
        action: args.mode,
        reason: args.reason,
      });
      if (!res.ok) fail(res.error, { mode: args.mode, dbPath: resolvedDb, packId: args.packId, version: args.version });
      console.log(JSON.stringify({
        ok: true, mode: args.mode, dbPath: resolvedDb, dryRun: false,
        packId: res.record.packId, version: res.record.version, status: res.record.status, pausedReason: res.record.pausedReason,
      }, null, 2));
      process.exit(0);
    }

    const bundles = loadVersionedOfficialClaimBundles(
      args.packsDir ? path.resolve(args.packsDir) : undefined,
      { edition: args.edition, version: args.version },
    );
    if (bundles.length === 0) {
      fail("no-matching-bundles", {
        mode: args.mode,
        edition: args.edition ?? null,
        version: args.version ?? null,
      });
    }

    const seeded = store.seedOfficialClaimBundles({
      mode: args.mode,
      bundles,
      organizerUserId: args.organizer,
      dryRun: args.dryRun,
      env: process.env,
    });
    if (!seeded.ok) {
      fail(seeded.error ?? "seed-failed", { mode: args.mode, dbPath: resolvedDb, dryRun: args.dryRun, results: seeded.results });
    }
    console.log(JSON.stringify({
      ok: true, mode: args.mode, dbPath: resolvedDb, dryRun: args.dryRun, results: seeded.results,
    }, null, 2));
  } finally {
    store.close();
    auth.close();
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
