import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { ClaimRulebookPack, ClaimZonePolygon, GeoSnapshot, HideSeekRulebookPack } from "@kelana-ria/contracts";
import { validateClaimRulebook } from "./claim-engine/claim-rulebook-validator.js";
import { computeGeoSnapshotHash, validateHideSeekRulebook } from "./seek-engine/rulebook-validator.js";

export type LoadedOfficialSeekPack = {
  pack: HideSeekRulebookPack;
  snapshot: GeoSnapshot;
};

export type LoadedOfficialClaimPack = {
  pack: ClaimRulebookPack;
  snapshot: GeoSnapshot;
};

const defaultPacksDir = fileURLToPath(new URL("../packs/official", import.meta.url));

export function loadOfficialSeekPacks(packsDir = defaultPacksDir): LoadedOfficialSeekPack[] {
  const entries = readdirSync(packsDir)
    .filter((file) => file.endsWith(".pack.json"))
    .sort();
  const loaded: LoadedOfficialSeekPack[] = [];

  for (const packFile of entries) {
    const rawPack = JSON.parse(readFileSync(path.join(packsDir, packFile), "utf8")) as HideSeekRulebookPack;
    if (rawPack?.meta?.format !== "hide-and-seek") continue;
    const baseName = packFile.replace(/\.pack\.json$/, "");
    const geoPath = path.join(packsDir, `${baseName}.geo.json`);
    const snapshot = JSON.parse(readFileSync(geoPath, "utf8")) as GeoSnapshot;
    const validation = validateHideSeekRulebook(rawPack, snapshot);
    if (!validation.ok) {
      throw new Error(
        `Official pack "${packFile}" failed validation: ${validation.errors.map((e) => `${e.code}:${e.path}`).join(", ")}`,
      );
    }
    loaded.push({ pack: rawPack, snapshot });
  }
  return loaded;
}

export function loadOfficialClaimPacks(packsDir = defaultPacksDir): LoadedOfficialClaimPack[] {
  const entries = readdirSync(packsDir)
    .filter((file) => file.endsWith(".pack.json"))
    .sort();
  const loaded: LoadedOfficialClaimPack[] = [];

  for (const packFile of entries) {
    const source = readFileSync(path.join(packsDir, packFile), "utf8");
    const rawPack = JSON.parse(source) as ClaimRulebookPack;
    if (rawPack?.meta?.format !== "claim-the-city") continue;
    const baseName = packFile.replace(/\.pack\.json$/, "");
    const geoPath = path.join(packsDir, `${baseName}.geo.json`);
    const snapshot = JSON.parse(readFileSync(geoPath, "utf8")) as GeoSnapshot;
    const validation = validateClaimRulebook(rawPack, snapshot);
    if (!validation.ok) {
      throw new Error(
        `Official Claim pack "${packFile}" failed validation: ${validation.errors.map((e) => `${e.code}:${e.path}`).join(", ")}`,
      );
    }
    loaded.push({ pack: rawPack, snapshot });

    const revisionPath = path.join(packsDir, `${baseName}.zones-v2.json`);
    if (!existsSync(revisionPath)) continue;
    const revision = JSON.parse(readFileSync(revisionPath, "utf8")) as {
      basePackSha256: string; baseSnapshotHash: string; zonePolygons: ClaimZonePolygon[];
    };
    if (rawPack.meta.version !== 1 || snapshot.hash !== revision.baseSnapshotHash ||
        createHash("sha256").update(source).digest("hex") !== revision.basePackSha256) {
      throw new Error(`Zone revision "${baseName}" does not match immutable version 1.`);
    }
    const revisedSnapshot: GeoSnapshot = {
      ...snapshot, id: `${snapshot.id}-v2`, claimZonePolygons: revision.zonePolygons,
    };
    revisedSnapshot.hash = computeGeoSnapshotHash(revisedSnapshot);
    const revisedPack: ClaimRulebookPack = {
      ...rawPack, meta: { ...rawPack.meta, version: 2 },
      geography: { ...rawPack.geography, geoSnapshotId: revisedSnapshot.id, geoSnapshotHash: revisedSnapshot.hash },
    };
    const revisionValidation = validateClaimRulebook(revisedPack, revisedSnapshot, { requireZonePolygons: true });
    if (!revisionValidation.ok) {
      throw new Error(`Official Claim zone revision "${baseName}" failed validation: ${revisionValidation.errors.map(item => `${item.code}:${item.path}`).join(", ")}`);
    }
    loaded.push({ pack: revisedPack, snapshot: revisedSnapshot });
  }
  return loaded.sort((a, b) => b.pack.meta.version - a.pack.meta.version);
}
