import { isClaimTeamRulebook } from "@kelana-ria/contracts";
import type {
  ClaimRulebookPack,
  ClaimTabletopManifestInput,
  ClaimTeamGeoSnapshot,
  ClaimTeamRulebookPack,
  GeoSnapshot,
  HideSeekRulebookPack,
  RulebookFormat,
  RulebookValidationIssue,
} from "@kelana-ria/contracts";

export type StudioPack = HideSeekRulebookPack | ClaimRulebookPack;

export type StudioStep = 1 | 2 | 3 | 4;

export type StudioVersionRecord = {
  packId: string;
  version: number;
  format: RulebookFormat;
  isOfficial: boolean;
  status: string;
  pack: StudioPack;
  snapshot: GeoSnapshot;
  revision?: number;
  communitySlug?: string;
  reviewNote: string | null;
  pausedReason?: string | null;
};

export type StudioTeamDraftRecord = Omit<StudioVersionRecord, "pack" | "snapshot"> & {
  pack: ClaimTeamRulebookPack;
  snapshot: ClaimTeamGeoSnapshot;
  tabletopPreset?: ClaimTabletopManifestInput & { notes?: string };
};
export type StudioLibraryRecord = StudioVersionRecord | StudioTeamDraftRecord;

export function isTeamDraft(record: StudioLibraryRecord): record is StudioTeamDraftRecord {
  return isClaimTeamRulebook(record.pack);
}

export type StudioEarningsRecord = {
  earningsEntryId: string;
  orderId: string;
  packId: string;
  version: number;
  title: string;
  byline?: string;
  communitySlug?: string;
  communityName?: string;
  grossAmountIdr: number;
  platformFeeIdr?: number;
  creatorShareIdr: number;
  settledAt?: number;
};

export type StudioValidationState = {
  ok: boolean;
  errors: RulebookValidationIssue[];
  warnings?: RulebookValidationIssue[];
};

export function isClaimStudioPack(pack: StudioLibraryRecord["pack"]): pack is ClaimRulebookPack {
  return pack.meta.format === "claim-the-city" && !isClaimTeamRulebook(pack);
}
