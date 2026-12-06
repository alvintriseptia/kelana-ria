export type CommunityMediaSlot = "logo" | "banner";

export type PreparedCommunityImage = {
  dataUrl: string;
  base64: string;
  byteLength: number;
  width: number;
  height: number;
  filename: string;
};

export type CommunityImageErrorCode = "invalid-type" | "too-large" | "unreadable";

export class CommunityImagePrepareError extends Error {
  readonly code: CommunityImageErrorCode;
  constructor(code: CommunityImageErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const SLOT_BUDGETS: Record<CommunityMediaSlot, { maxWidth: number; maxHeight: number; maxBytes: number; qualities: number[] }> = {
  logo: { maxWidth: 512, maxHeight: 512, maxBytes: 512 * 1024, qualities: [0.88, 0.78, 0.66, 0.54] },
  banner: { maxWidth: 1280, maxHeight: 720, maxBytes: 1024 * 1024, qualities: [0.84, 0.74, 0.62, 0.48] },
};

export function formatImageSizeKb(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function base64ByteLength(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

type DecodedImage = {
  width: number;
  height: number;
  drawTo: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  cleanup: () => void;
};

async function decodeImageFile(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          width: bitmap.width,
          height: bitmap.height,
          drawTo: (ctx, width, height) => ctx.drawImage(bitmap, 0, 0, width, height),
          cleanup: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall through to HTMLImageElement decode fallback.
    }
  }

  return new Promise<DecodedImage>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (width <= 0 || height <= 0) {
        URL.revokeObjectURL(url);
        reject(new CommunityImagePrepareError("unreadable", "Berkas gambar tidak dapat dibaca."));
        return;
      }
      resolve({
        width,
        height,
        drawTo: (ctx, targetW, targetH) => ctx.drawImage(img, 0, 0, targetW, targetH),
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new CommunityImagePrepareError("unreadable", "Berkas gambar tidak dapat dibaca. Gunakan PNG, JPG, atau WebP."));
    };
    img.src = url;
  });
}

function encodeCanvas(
  source: DecodedImage,
  slot: CommunityMediaSlot,
  maxWidth: number,
  maxHeight: number,
  maxBytes: number,
  qualities: number[],
  filename: string,
): PreparedCommunityImage | null {
  const scale = Math.min(1, maxWidth / source.width, maxHeight / source.height);
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, width, height);
  source.drawTo(ctx, width, height);

  let best: PreparedCommunityImage | null = null;
  // Prefer WebP first (supports alpha transparency and small output size).
  for (const quality of qualities) {
    const dataUrl = canvas.toDataURL("image/webp", quality);
    if (!dataUrl.startsWith("data:image/webp;base64,")) break;
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    const byteLength = base64ByteLength(base64);
    best = { dataUrl, base64, byteLength, width, height, filename };
    if (byteLength <= maxBytes) return best;
  }

  // Fallback for browsers without WebP canvas export: preserve alpha with PNG for logos.
  if (slot === "logo") {
    const pngUrl = canvas.toDataURL("image/png");
    if (pngUrl.startsWith("data:image/png;base64,")) {
      const base64 = pngUrl.slice(pngUrl.indexOf(",") + 1);
      const byteLength = base64ByteLength(base64);
      if (byteLength <= maxBytes) {
        return { dataUrl: pngUrl, base64, byteLength, width, height, filename };
      }
      best = best && best.byteLength < byteLength
        ? best
        : { dataUrl: pngUrl, base64, byteLength, width, height, filename };
    }
  }

  // Final JPEG fallback (with white background for transparent regions).
  ctx.save();
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
  for (const quality of qualities) {
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    if (!dataUrl.startsWith("data:image/jpeg;base64,")) continue;
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    const byteLength = base64ByteLength(base64);
    best = { dataUrl, base64, byteLength, width, height, filename };
    if (byteLength <= maxBytes) return best;
  }
  return best;
}

export async function prepareCommunityImageFile(
  file: File,
  slot: CommunityMediaSlot,
): Promise<PreparedCommunityImage> {
  if (!file || file.size === 0) {
    throw new CommunityImagePrepareError("unreadable", "Pilih berkas gambar terlebih dahulu.");
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new CommunityImagePrepareError("too-large", "Ukuran gambar maksimal 10 MB sebelum dikompresi.");
  }
  if (file.type && !ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    throw new CommunityImagePrepareError("invalid-type", "Format gambar harus PNG, JPG, atau WebP (bukan SVG/GIF).");
  }

  const decoded = await decodeImageFile(file);
  const budget = SLOT_BUDGETS[slot];
  const filename = file.name || `${slot}.webp`;
  try {
    let encoded = encodeCanvas(
      decoded,
      slot,
      budget.maxWidth,
      budget.maxHeight,
      budget.maxBytes,
      budget.qualities,
      filename,
    );
    if (!encoded || encoded.byteLength > budget.maxBytes) {
      encoded = encodeCanvas(
        decoded,
        slot,
        Math.round(budget.maxWidth * 0.7),
        Math.round(budget.maxHeight * 0.7),
        budget.maxBytes,
        [0.65, 0.5, 0.38],
        filename,
      );
    }
    if (!encoded || !encoded.base64) {
      throw new CommunityImagePrepareError("unreadable", "Gambar belum bisa diproses. Coba berkas lain.");
    }
    if (encoded.byteLength > 2 * 1024 * 1024) {
      throw new CommunityImagePrepareError("too-large", "Gambar masih terlalu besar (maks. 2 MB). Pilih gambar lebih ringan.");
    }
    return encoded;
  } finally {
    decoded.cleanup();
  }
}
