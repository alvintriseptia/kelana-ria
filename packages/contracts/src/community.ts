import type { FieldIterationPlan } from "./field-comparison.js";
export type CommunityRole = "owner" | "editor";

export type CommunityProfile = {
  slug: string;
  name: string;
  description: string;
  logoUrl: string;
  bannerUrl: string;
  instagram: string;
  website: string;
};

export type CommunityBrand = Pick<CommunityProfile, "slug" | "name" | "logoUrl">;

export type StudioCommunity = CommunityProfile & {
  isPublic: boolean;
  role: CommunityRole;
};

export type CommunityMember = {
  userId: string;
  displayName: string;
  role: CommunityRole;
};

export type CommunityInvitation = {
  id: string;
  email: string;
  role: CommunityRole;
  expiresAt: number;
};

export type FieldTestReadiness = {
  publicAccess: boolean;
  openingHours: boolean;
  startAndRegroup: boolean;
  organizerContact: string;
  weatherPlan: string;
  stopPlan: string;
};

export type FieldTestSafety = Pick<FieldTestReadiness, "organizerContact" | "weatherPlan" | "stopPlan">;

export type CommunityFieldRoom = {
  roomCode: string;
  phase: string;
  players: number;
  capacity: number;
  canOpen: boolean;
  inviteExpiresAt: number | null;
};

export type CommunityFieldTest = {
  id: string;
  communitySlug: string;
  packId: string;
  version: number;
  format: "claim-the-city" | "hide-and-seek";
  title: string;
  label: string;
  iteration: number;
  createdAt: number;
  stoppedAt: number | null;
  modes: ("group" | "solo")[];
  snapshotHash: string;
  rooms: CommunityFieldRoom[];
  metricsVersion?: 1;
  plan?: FieldIterationPlan;
};

export type CommunityFieldInvite = {
  roomCode: string;
  token: string;
  expiresAt: number;
};

export type CommunityFieldInvitationPreview = FieldTestSafety & {
  title: string;
  label: string;
  communityName: string;
  format: CommunityFieldTest["format"];
  metricsVersion?: 1;
  expiresAt: number;
};

export type CommunityPayoutChannel = "bank-transfer" | "e-wallet" | "other";
export type CommunityPayoutStatus = "pending" | "paid" | "rejected" | "canceled";

export type CommunityPayoutRequest = {
  payoutId: string;
  communitySlug: string;
  communityName: string;
  amountIdr: number;
  status: CommunityPayoutStatus;
  recipientLabel: string;
  payoutChannel: CommunityPayoutChannel;
  recipientNote: string;
  requestedByUserId: string;
  requestedByName: string;
  requestedAt: number;
  resolvedByUserId: string | null;
  resolvedByName: string | null;
  resolvedAt: number | null;
  transferReference: string | null;
  resolutionNote: string | null;
};

export type CommunityLedgerSummary = {
  communitySlug: string;
  grossIdr: number;
  platformFeeIdr: number;
  totalCreditIdr: number;
  pendingPayoutIdr: number;
  paidOutIdr: number;
  availableBalanceIdr: number;
};
