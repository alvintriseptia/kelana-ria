import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import sharp from "sharp";

export type CommunityMediaSlot = "logo" | "banner";

export type SanitizedCommunityImage = {
  slot: CommunityMediaSlot;
  assetId: string;
  contentType: "image/webp";
  bytes: Buffer;
};

export const COMMUNITY_MEDIA_MAX_BYTES = 2 * 1024 * 1024;
export const COMMUNITY_MEDIA_MAX_BASE64_LENGTH = Math.ceil(COMMUNITY_MEDIA_MAX_BYTES / 3) * 4;

const maxImagePixels = 16_000_000;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const assetIdPattern = /^[A-Za-z0-9_-]{8,32}$/;

const slotDimensions: Record<CommunityMediaSlot, { width: number; height: number; quality: number }> = {
  logo: { width: 320, height: 320, quality: 84 },
  banner: { width: 1280, height: 480, quality: 82 },
};

function isStillPng(input: Buffer): boolean {
  let offset = pngSignature.length;
  while (offset + 12 <= input.length) {
    const length = input.readUInt32BE(offset);
    const type = input.toString("latin1", offset + 4, offset + 8);
    const checksumOffset = offset + length + 8;
    if (checksumOffset + 4 > input.length || type === "acTL" || type === "fcTL" || type === "fdAT") return false;
    if (crc32(input.subarray(offset + 4, checksumOffset)) !== input.readUInt32BE(checksumOffset)) return false;
    offset = checksumOffset + 4;
    if (type === "IEND") return length === 0 && offset === input.length;
  }
  return false;
}

function detectImageFormat(input: Buffer): "jpeg" | "png" | "webp" | undefined {
  if (input.length < 12) return undefined;
  if (input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff
    && input[input.length - 2] === 0xff && input[input.length - 1] === 0xd9) return "jpeg";
  if (input.subarray(0, pngSignature.length).equals(pngSignature) && isStillPng(input)) return "png";
  if (input.toString("latin1", 0, 4) === "RIFF" && input.toString("latin1", 8, 12) === "WEBP"
    && input.readUInt32LE(4) === input.length - 8) return "webp";
  return undefined;
}

export class InvalidCommunityImageError extends Error {
  constructor() {
    super("Invalid community image");
  }
}

export function communityMediaUrl(slug: string, slot: CommunityMediaSlot, assetId: string): string {
  return `/api/rulebooks/communities/${encodeURIComponent(slug)}/media/${slot}?v=${encodeURIComponent(assetId)}`;
}

export function parseManagedCommunityMediaAssetId(
  value: string,
  slug: string,
  slot: CommunityMediaSlot,
): string | undefined {
  const prefix = `/api/rulebooks/communities/${encodeURIComponent(slug)}/media/${slot}?v=`;
  if (!value.startsWith(prefix)) return undefined;
  const assetId = value.slice(prefix.length);
  return assetIdPattern.test(assetId) ? assetId : undefined;
}

export async function sanitizeCommunityImage(
  slot: CommunityMediaSlot,
  encoded: unknown,
): Promise<SanitizedCommunityImage> {
  if (typeof encoded !== "string" || !encoded.length || encoded.length > COMMUNITY_MEDIA_MAX_BASE64_LENGTH || encoded.length % 4 !== 0) {
    throw new InvalidCommunityImageError();
  }
  const padding = encoded.endsWith("==") ? 2 : Number(encoded.endsWith("="));
  if ((encoded.length / 4) * 3 - padding > COMMUNITY_MEDIA_MAX_BYTES) {
    throw new InvalidCommunityImageError();
  }

  const input = Buffer.from(encoded, "base64");
  if (input.toString("base64") !== encoded) throw new InvalidCommunityImageError();
  const format = detectImageFormat(input);
  if (!format) throw new InvalidCommunityImageError();

  const { width, height, quality } = slotDimensions[slot];
  try {
    const image = sharp(input, { failOn: "warning", limitInputPixels: maxImagePixels });
    const metadata = await image.metadata();
    if (metadata.format !== format || (metadata.pages ?? 1) !== 1 || metadata.loop !== undefined) {
      throw new InvalidCommunityImageError();
    }
    const bytes = await image
      .autoOrient()
      .resize(width, height, { fit: "inside", withoutEnlargement: true })
      .webp({ quality })
      .toBuffer();
    const assetId = createHash("sha256").update(bytes).digest("base64url").slice(0, 16);
    return { slot, assetId, contentType: "image/webp", bytes };
  } catch (error) {
    if (error instanceof InvalidCommunityImageError) throw error;
    throw new InvalidCommunityImageError();
  }
}
