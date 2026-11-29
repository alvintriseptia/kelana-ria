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
