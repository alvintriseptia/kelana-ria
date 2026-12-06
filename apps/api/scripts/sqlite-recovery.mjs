#!/usr/bin/env node
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  chmod, link, lstat, mkdtemp, readFile, realpath, rename, rm, stat, statfs, writeFile,
} from "node:fs/promises";
import { isAbsolute, join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

const schemaPolicy = "no-photo-guide-or-auth-session-data-v1";
const excludedTables = new Set([
  "claim_team_photos", "rulebook_room_photos", "studio_guide_docs", "studio_guide_chunks",
  "user_sessions", "auth_otp_challenges", "studio_platform_revision",
]);
// Reviewed non-evidence binary tables: sanitized creator community logos/banners (EXIF-stripped WebP).
const reviewedBinaryTables = new Set(["community_media"]);
const virtualTables = new Set(["studio_platform_fts", "studio_guide_fts"]);
const requiredTables = ["users", "rulebook_versions", "rulebook_live_rooms", "claim_team_rooms", "rulebook_orders"];
const revisionPattern = /^[a-f0-9]{40}$/;
const allowance = 4 * 1024 * 1024;

class RecoveryError extends Error {}

function fail(message) {
  throw new RecoveryError(message);
}

function sqlName(name) {
  return '"' + name.replaceAll('"', '""') + '"';
}

function schema(db, namespace = "main") {
  return db.prepare(`SELECT type, name, tbl_name AS tableName, sql FROM ${namespace}.sqlite_schema
    WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type, name`).all();
}

function databaseShape(db, namespace = "main") {
  const entries = schema(db, namespace);
  const userVersion = db.prepare(`PRAGMA ${namespace}.user_version`).get().user_version;
  const schemaHash = createHash("sha256").update(JSON.stringify(entries)).digest("hex");
  if (requiredTables.some((table) => !entries.some((entry) => entry.name === table && entry.type === "table"))) {
    fail("Unsupported Kelana Ria database schema");
  }
  const mode = entries.some((entry) => entry.name === "kelana_runtime")
    ? db.prepare(`SELECT mode FROM ${namespace}.kelana_runtime WHERE slot = 1`).get()?.mode
    : null;
  if (mode !== null && mode !== "public" && mode !== "staging") fail("Invalid database role marker");
  return { userVersion, schemaHash, mode };
}

function verifyDatabase(db, expected) {
  const actual = databaseShape(db);
  if (actual.userVersion !== expected.userVersion || actual.schemaHash !== expected.schemaHash || actual.mode !== expected.mode) {
    fail("Backup database schema does not match its manifest");
  }
  if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" || db.prepare("PRAGMA foreign_key_check").get()) {
    fail("Backup database failed SQLite integrity checks");
  }
  for (const table of [...excludedTables, ...virtualTables]) {
    const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table);
    if (exists && db.prepare(`SELECT 1 FROM ${sqlName(table)} LIMIT 1`).get()) fail("Backup includes excluded data");
  }
}

function copyDatabase(sourcePath, snapshotPath) {
  const db = new DatabaseSync(snapshotPath, { enableForeignKeyConstraints: false });
  const source = pathToFileURL(sourcePath);
  source.searchParams.set("mode", "ro");
  try {
    db.prepare("ATTACH DATABASE ? AS source").run(source.href);
    db.exec("BEGIN");
    const shape = databaseShape(db, "source");
    const definitions = schema(db, "source");
    const types = new Map(db.prepare("PRAGMA source.table_list").all().map((table) => [table.name, table.type]));
    for (const entry of definitions) {
      if (entry.type !== "table") continue;
      const kind = types.get(entry.name);
      if (kind === "shadow") {
        if (!Array.from(virtualTables).some((name) => entry.name.startsWith(name + "_"))) fail("Unsupported SQLite shadow table");
        continue;
      }
      if (kind !== "table" && !(kind === "virtual" && virtualTables.has(entry.name))) fail("Unsupported SQLite table");
      db.exec(entry.sql);
    }
    for (const entry of definitions) {
      if (entry.type !== "table" || types.get(entry.name) !== "table" || excludedTables.has(entry.name)) continue;
      const name = sqlName(entry.name);
      const columns = db.prepare(`PRAGMA source.table_info(${name})`).all();
      if (!reviewedBinaryTables.has(entry.name) && columns.some((column) => /\bBLOB\b/i.test(column.type))) {
        fail("Unreviewed binary data in backup schema");
      }
      db.exec(`INSERT INTO main.${name} SELECT * FROM source.${name}`);
    }
    const sequence = db.prepare("SELECT 1 FROM source.sqlite_schema WHERE name = 'sqlite_sequence'").get();
    if (sequence) db.exec("DELETE FROM main.sqlite_sequence; INSERT INTO main.sqlite_sequence SELECT * FROM source.sqlite_sequence");
    for (const entry of definitions) {
      if (entry.type === "table" || types.get(entry.tableName) === "shadow") continue;
      db.exec(entry.sql);
    }
    db.exec(`PRAGMA main.user_version = ${shape.userVersion}`);
    db.exec("COMMIT");
    verifyDatabase(db, shape);
    return shape;
  } finally {
    db.close();
  }
}

async function needSpace(directory, minimum) {
  const { bavail, bsize } = await statfs(directory, { bigint: true });
  if (bavail * bsize < BigInt(minimum)) fail("Insufficient free disk space for recovery work");
}

async function operatorKey(path) {
  if (!path || !isAbsolute(path)) fail("Set KELANA_BACKUP_KEY_FILE to a protected absolute path");
  const info = await stat(path);
  if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > 128) fail("Backup key file must be a private regular file");
  const value = (await readFile(path, "utf8")).trim();
  if (!/^[0-9a-f]{64}$/i.test(value)) fail("Backup key must contain exactly 32 bytes encoded as hexadecimal");
  return Buffer.from(value, "hex");
}

async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function authenticatedMeta({ format, policy, revision, capturedAt, userVersion, schemaHash, mode }) {
  return { format, policy, revision, capturedAt, userVersion, schemaHash, mode };
}

export async function createBackup({ database, destination, key, revision, now = Date.now() }) {
  if (!isAbsolute(database) || !isAbsolute(destination) || !revisionPattern.test(revision)) fail("Use absolute paths and a full reviewed Git revision");
  const source = await realpath(database);
  if (!(await stat(source)).isFile()) fail("Backup source must be a SQLite file");
  const folder = await realpath(destination);
  const sizeDb = new DatabaseSync(source, { readOnly: true });
  let previousBytes;
  try {
    previousBytes = sizeDb.prepare("PRAGMA page_count").get().page_count * sizeDb.prepare("PRAGMA page_size").get().page_size;
  } finally {
    sizeDb.close();
  }
  const sameDisk = (await stat(tmpdir())).dev === (await stat(folder)).dev;
  await needSpace(tmpdir(), (sameDisk ? 2 : 1) * previousBytes + allowance);
  if (!sameDisk) await needSpace(folder, previousBytes + allowance);
  const scratch = await mkdtemp(join(tmpdir(), "kelana-recovery-"));
  let staging;
  try {
    staging = await mkdtemp(join(folder, ".kelana-archive-"));
    const snapshot = join(scratch, "snapshot.sqlite");
    const shape = copyDatabase(source, snapshot);
    const metadata = { format: 1, policy: schemaPolicy, revision, capturedAt: now, ...shape };
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(JSON.stringify(authenticatedMeta(metadata))));
    const payload = join(staging, "database.enc");
    await pipeline(createReadStream(snapshot), cipher, createWriteStream(payload, { flags: "wx", mode: 0o600 }));
    const manifest = { ...metadata, iv: iv.toString("hex"), tag: cipher.getAuthTag().toString("hex"), sha256: await sha256(payload) };
    await writeFile(join(staging, "manifest.json"), JSON.stringify(manifest) + "\n", { flag: "wx", mode: 0o600 });
    const archiveName = `kelana-${now}-${randomUUID()}`;
    await rename(staging, join(folder, archiveName));
    staging = undefined;
    return { archiveName, mode: shape.mode, revision };
  } finally {
    await rm(scratch, { recursive: true, force: true });
    if (staging) await rm(staging, { recursive: true, force: true });
  }
}

async function assertUnused(path) {
  for (const candidate of [path, path + "-wal", path + "-shm", path + "-journal"]) {
    const exists = await lstat(candidate).then(() => true, (error) => {
      if (error.code === "ENOENT") return false;
      throw error;
    });
    if (exists) fail("Restore requires a new database path without existing SQLite files");
  }
}

export async function restoreBackup({ archive, target, key, revision, confirm, maxAgeHours, now = Date.now() }) {
  if (!isAbsolute(archive) || !isAbsolute(target) || !revisionPattern.test(revision)) fail("Use absolute paths and a full reviewed Git revision");
  if (confirm !== target) fail("Confirm the exact new database path before restoring");
  await assertUnused(target);
  const manifestPath = join(archive, "manifest.json");
  if ((await stat(manifestPath)).size > 4096) fail("Invalid archive manifest");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (manifest.format !== 1 || manifest.policy !== schemaPolicy || manifest.revision !== revision ||
      !/^[a-f0-9]{64}$/.test(manifest.schemaHash) || !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
      !/^[a-f0-9]{24}$/.test(manifest.iv) || !/^[a-f0-9]{32}$/.test(manifest.tag) ||
      !Number.isSafeInteger(manifest.capturedAt)) fail("Invalid or incompatible recovery archive");
  if (maxAgeHours !== undefined && now - manifest.capturedAt >= maxAgeHours * 3_600_000) fail("Backup is outside the configured restore age");
  const payload = join(archive, "database.enc");
  if (await sha256(payload) !== manifest.sha256) fail("Encrypted backup checksum mismatch");
  const parent = dirname(target);
  await needSpace(parent, (await stat(payload)).size + allowance);
  const scratch = await mkdtemp(join(parent, ".kelana-restore-"));
  try {
    const snapshot = join(scratch, "restored.sqlite");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(manifest.iv, "hex"));
    decipher.setAAD(Buffer.from(JSON.stringify(authenticatedMeta(manifest))));
    decipher.setAuthTag(Buffer.from(manifest.tag, "hex"));
    try {
      await pipeline(createReadStream(payload), decipher, createWriteStream(snapshot, { flags: "wx", mode: 0o600 }));
    } catch {
      fail("Backup authentication or decryption failed");
    }
    const db = new DatabaseSync(snapshot, { readOnly: true });
    try {
      verifyDatabase(db, manifest);
    } finally {
      db.close();
    }
    await chmod(snapshot, 0o600);
    await assertUnused(target);
    await link(snapshot, target);
    return { mode: manifest.mode, revision };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

function readOptions(args) {
  if (args.length % 2 !== 0) fail("Options require a name and a value");
  const options = Object.create(null);
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    if (!/^--[a-z-]+$/.test(name) || name in options) fail("Invalid or duplicate recovery option");
    options[name] = args[index + 1];
  }
  return options;
}

if (import.meta.main) {
  try {
    const [command, ...args] = process.argv.slice(2);
    const options = readOptions(args);
    const key = await operatorKey(process.env.KELANA_BACKUP_KEY_FILE);
    const revision = options["--revision"];
    const allowed = command === "backup" ? ["--db", "--revision"]
      : command === "restore" ? ["--archive", "--target", "--confirm", "--revision", "--max-age-hours"] : [];
    if (!allowed.length || Object.keys(options).some((name) => !allowed.includes(name))) fail("Use the documented backup or restore command");
    const age = options["--max-age-hours"];
    const maxAgeHours = age === undefined ? undefined : Number(age);
    if (maxAgeHours !== undefined && (!Number.isFinite(maxAgeHours) || maxAgeHours <= 0)) fail("Restore age must be positive hours");
    const started = performance.now();
    const result = command === "backup"
      ? await createBackup({ database: options["--db"] ?? "", destination: process.env.KELANA_BACKUP_DESTINATION ?? "", key, revision })
      : await restoreBackup({ archive: options["--archive"] ?? "", target: options["--target"] ?? "", confirm: options["--confirm"],
          key, revision, maxAgeHours });
    console.log(JSON.stringify({ operation: command, ...result, elapsedMs: Math.round(performance.now() - started) }));
  } catch (error) {
    // Node and SQLite errors can include operator paths and source configuration.
    if (error instanceof RecoveryError) console.error(error.message);
    else if (typeof error?.code === "string" && /^[A-Z0-9_]+$/.test(error.code)) {
      console.error("Recovery operation failed (" + error.code + ")");
    } else console.error("Recovery operation failed");
    process.exitCode = 1;
  }
}
