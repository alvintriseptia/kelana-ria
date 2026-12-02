import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type {
  ClaimRulebookPack,
  ClaimTabletopManifestInput,
  ClaimTeamRulebookPack,
  ClaimZonePolygon,
  GeoSnapshot,
  HideSeekRulebookPack,
} from "@kelana-ria/contracts";
import { validateClaimRulebook } from "./claim-engine/claim-rulebook-validator.js";
import { freezeTabletopManifest } from "./claim-engine/claim-tabletop-manifest.js";
import { validateClaimTeamRulebook } from "./claim-engine/claim-team-validator.js";
import { computeGeoSnapshotHash, validateHideSeekRulebook } from "./seek-engine/rulebook-validator.js";

export const OBSOLETE_OFFICIAL_CLAIM_IDS = [
  "official-jakarta-compact-claim",
  "official-jakarta-wide-claim",
] as const;

export const OBSOLETE_OFFICIAL_CLAIM_ID_SET: ReadonlySet<string> = new Set(OBSOLETE_OFFICIAL_CLAIM_IDS);

export type LoadedOfficialSeekPack = {
  pack: HideSeekRulebookPack;
  snapshot: GeoSnapshot;
};

export type LoadedOfficialClaimPack = {
  pack: ClaimRulebookPack;
  snapshot: GeoSnapshot;
};

export type OfficialClaimReleaseStage = "synthetic-fixture" | "private-candidate" | "approved-release";

export type OfficialClaimReleaseApproval = {
  ownerApproved: true;
  approvedAt: string;
  evidenceRef: string;
  packId: string;
  version: number;
  contentHash: string;
};

export type OfficialClaimTabletopPreset = ClaimTabletopManifestInput & {
  notes?: string;
};

export type OfficialClaimBundleManifest = {
  schemaVersion: "official-claim-bundle-v1";
  packId: string;
  version: number;
  edition: string;
  stage: OfficialClaimReleaseStage;
  contentHash: string;
  provenance: {
    author: string;
    source: string;
    createdAt: string;
    notes?: string;
  };
  tabletopPreset?: OfficialClaimTabletopPreset;
  releaseApproval?: OfficialClaimReleaseApproval;
};

export type LoadedOfficialClaimBundle = {
  pack: ClaimTeamRulebookPack;
  snapshot: GeoSnapshot;
  manifest: OfficialClaimBundleManifest;
  contentHash: string;
  bundleDir: string;
  validation: ReturnType<typeof validateClaimTeamRulebook>;
};

const defaultPacksDir = fileURLToPath(new URL("../packs/official", import.meta.url));

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = canonicalize(v);
    }
    return out;
  }
  return value;
}

export function computeOfficialBundleHash(pack: ClaimTeamRulebookPack, snapshot: GeoSnapshot): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize({ pack, snapshot })))
    .digest("hex");
}

export function loadOfficialSeekPacks(packsDir = defaultPacksDir): LoadedOfficialSeekPack[] {
  if (!existsSync(packsDir)) return [];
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
  if (!existsSync(packsDir)) return [];
  const entries = readdirSync(packsDir)
    .filter((file) => file.endsWith(".pack.json"))
    .sort();
  const loaded: LoadedOfficialClaimPack[] = [];

  for (const packFile of entries) {
    const source = readFileSync(path.join(packsDir, packFile), "utf8");
    const rawPack = JSON.parse(source) as ClaimRulebookPack;
    if (rawPack?.meta?.format !== "claim-the-city") continue;
    if (OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(rawPack.meta.packId)) {
      throw new Error(
        `Obsolete dummy Claim pack "${rawPack.meta.packId}" is prohibited in canonical official packs.`,
      );
    }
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

const VALID_STAGES: ReadonlySet<string> = new Set(["synthetic-fixture", "private-candidate", "approved-release"]);

export function loadVersionedOfficialClaimBundles(
  packsDir = defaultPacksDir,
  filter?: { edition?: string; version?: number },
): LoadedOfficialClaimBundle[] {
  if (!existsSync(packsDir)) return [];
  const loaded: LoadedOfficialClaimBundle[] = [];
  const editions = readdirSync(packsDir)
    .filter((entry) => {
      const full = path.join(packsDir, entry);
      return statSync(full).isDirectory() && (!filter?.edition || entry === filter.edition);
    })
    .sort();

  const seenKeys = new Set<string>();

  for (const edition of editions) {
    if (!/^[a-z0-9-]+$/.test(edition)) {
      throw new Error(`Official Claim edition directory "${edition}" must use lowercase slug characters.`);
    }
    const editionDir = path.join(packsDir, edition);
    const versionDirs = readdirSync(editionDir)
      .filter((entry) => /^v[1-9]\d*$/.test(entry) && statSync(path.join(editionDir, entry)).isDirectory())
      .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));

    for (const versionDir of versionDirs) {
      const dirVersion = Number(versionDir.slice(1));
      if (filter?.version !== undefined && dirVersion !== filter.version) continue;
      const bundleDir = path.join(editionDir, versionDir);
      const packPath = path.join(bundleDir, "pack.json");
      const geoPath = path.join(bundleDir, "geo.json");
      const manifestPath = path.join(bundleDir, "manifest.json");
      for (const required of [packPath, geoPath, manifestPath]) {
        if (!existsSync(required)) {
          throw new Error(`Official Claim bundle "${edition}/${versionDir}" is missing ${path.basename(required)}.`);
        }
      }
      const pack = JSON.parse(readFileSync(packPath, "utf8")) as ClaimTeamRulebookPack;
      const snapshot = JSON.parse(readFileSync(geoPath, "utf8")) as GeoSnapshot;
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as OfficialClaimBundleManifest;

      if (manifest?.schemaVersion !== "official-claim-bundle-v1") {
        throw new Error(`Bundle "${edition}/${versionDir}" has unsupported manifest schemaVersion.`);
      }
      if (!VALID_STAGES.has(manifest.stage)) {
        throw new Error(`Bundle "${edition}/${versionDir}" has invalid stage "${String(manifest.stage)}".`);
      }
      if (OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(pack?.meta?.packId) || OBSOLETE_OFFICIAL_CLAIM_ID_SET.has(manifest.packId)) {
        throw new Error(`Bundle "${edition}/${versionDir}" uses prohibited obsolete dummy Claim ID.`);
      }
      if (pack?.meta?.isOfficial !== true) {
        throw new Error(`Bundle "${edition}/${versionDir}" must set pack.meta.isOfficial to true.`);
      }
      if (manifest.edition !== edition || manifest.version !== dirVersion ||
          pack?.meta?.version !== dirVersion || pack?.meta?.packId !== manifest.packId) {
        throw new Error(`Bundle "${edition}/${versionDir}" metadata does not match directory/manifest IDs or version.`);
      }
      const key = `${manifest.packId}@${manifest.version}`;
      if (seenKeys.has(key)) {
        throw new Error(`Duplicate official Claim bundle identity "${key}".`);
      }
      seenKeys.add(key);
      if (!manifest.provenance?.author?.trim() || !manifest.provenance?.source?.trim() || !manifest.provenance?.createdAt?.trim()) {
        throw new Error(`Bundle "${edition}/${versionDir}" is missing required provenance metadata.`);
      }
      const validation = validateClaimTeamRulebook(pack, snapshot);
      if (!validation.ok) {
        throw new Error(
          `Bundle "${edition}/${versionDir}" failed validation: ${validation.errors.map(e => `${e.code}:${e.path}`).join(", ")}`,
        );
      }
      const contentHash = computeOfficialBundleHash(pack, snapshot);
      if (manifest.contentHash !== contentHash) {
        throw new Error(
          `Bundle "${edition}/${versionDir}" contentHash mismatch: manifest=${manifest.contentHash}, actual=${contentHash}.`,
        );
      }
      if (manifest.tabletopPreset !== undefined) {
        const teamIds = Array.isArray(manifest.tabletopPreset?.starts)
          ? manifest.tabletopPreset.starts.map(start => start?.teamId).filter((id): id is string => typeof id === "string")
          : [];
        if (teamIds.length < 2 || !freezeTabletopManifest(manifest.tabletopPreset, pack, snapshot, teamIds)) {
          throw new Error(`Bundle "${edition}/${versionDir}" has an invalid tabletopPreset manifest.`);
        }
      }
      loaded.push({ pack, snapshot, manifest, contentHash, bundleDir, validation });
    }
  }
  return loaded;
}
