import crypto from "crypto";
import { and, eq, isNull } from "drizzle-orm";
import { ensureDbReady, type AppDatabase } from "@/server/db";
import { mediaAssets } from "@/server/db/schema";
import { sanitizePlainText } from "@/lib/content/sanitize";
import { getStorageAdapter } from "./storage";
import { LoyaltyError } from "./loyalty-engine";

export const MAX_MEDIA_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_IMAGE_DIMENSION = 4096;

export interface DetectedImageType {
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  ext: "png" | "jpg" | "webp";
  width: number | null;
  height: number | null;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const STRIPPED_PNG_CHUNKS = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "tIME", "pHYs", "sPLT"]);

function parseJpegDimensions(buf: Buffer): { width: number | null; height: number | null } {
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1]!;
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9) continue;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;
    // SOF0 / SOF2 markers hold height/width
    if ((marker === 0xc0 || marker === 0xc2) && segLen >= 7) {
      return {
        height: buf.readUInt16BE(offset + 3),
        width: buf.readUInt16BE(offset + 5),
      };
    }
    offset += segLen;
  }
  return { width: null, height: null };
}

/**
 * Strips ancillary metadata chunks (EXIF, tEXt, iTXt, zTXt, tIME) from PNG buffers.
 */
export function stripPngMetadata(buf: Buffer): Buffer {
  if (buf.length < 16 || !buf.subarray(0, 8).equals(PNG_SIG)) return buf;
  const parts: Buffer[] = [buf.subarray(0, 8)];
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > buf.length) break;
    if (!STRIPPED_PNG_CHUNKS.has(type)) {
      parts.push(buf.subarray(offset, chunkEnd));
    }
    offset = chunkEnd;
    if (type === "IEND") break;
  }
  return Buffer.concat(parts);
}

/**
 * Strips EXIF/APP1..APP15 and COM metadata segments from JPEG buffers.
 */
export function stripJpegMetadata(buf: Buffer): Buffer {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const parts: Buffer[] = [buf.subarray(0, 2)];
  let offset = 2;
  while (offset + 2 <= buf.length) {
    if (buf[offset] !== 0xff) {
      parts.push(buf.subarray(offset));
      break;
    }
    const marker = buf[offset + 1]!;
    if (marker === 0xda) {
      // Start of Scan -> append remaining compressed image stream untouched
      parts.push(buf.subarray(offset));
      break;
    }
    if (marker === 0xd9) {
      parts.push(buf.subarray(offset, offset + 2));
      break;
    }
    if (offset + 4 > buf.length) break;
    const segLen = buf.readUInt16BE(offset + 2);
    const segEnd = offset + 2 + segLen;
    if (segLen < 2 || segEnd > buf.length) break;
    // Strip APP1..APP15 (EXIF/XMP/IPTC/ICC) and COM comment segments; keep APP0 (JFIF)
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) {
      parts.push(buf.subarray(offset, segEnd));
    }
    offset = segEnd;
  }
  return Buffer.concat(parts);
}

/**
 * Verifies real image format from magic bytes (NOT file extension or Content-Type header)
 * and reads pixel dimensions. Rejects SVG, HTML, scripts, and disguised binaries.
 */
export function detectImageMagicBytes(buf: Buffer): DetectedImageType | null {
  if (buf.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf.subarray(0, 8).equals(PNG_SIG)) {
    const width = buf.length >= 24 ? buf.readUInt32BE(16) : null;
    const height = buf.length >= 24 ? buf.readUInt32BE(20) : null;
    return { mimeType: "image/png", ext: "png", width, height };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    const dims = parseJpegDimensions(buf);
    return { mimeType: "image/jpeg", ext: "jpg", ...dims };
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    const dims = parseWebpDimensions(buf);
    return { mimeType: "image/webp", ext: "webp", ...dims };
  }

  return null;
}

const STRIPPED_WEBP_CHUNKS = new Set(["EXIF", "XMP ", "ICCP"]);

function parseWebpDimensions(buf: Buffer): { width: number | null; height: number | null } {
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const fourCc = buf.subarray(offset, offset + 4).toString("ascii");
    const size = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (fourCc === "VP8X" && size >= 10 && dataStart + 10 <= buf.length) {
      const w = 1 + (buf[dataStart + 4]! | (buf[dataStart + 5]! << 8) | (buf[dataStart + 6]! << 16));
      const h = 1 + (buf[dataStart + 7]! | (buf[dataStart + 8]! << 8) | (buf[dataStart + 9]! << 16));
      return { width: w, height: h };
    }
    if (fourCc === "VP8L" && size >= 5 && dataStart + 5 <= buf.length && buf[dataStart] === 0x2f) {
      const bits = buf.readUInt32LE(dataStart + 1);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    offset = dataStart + size + (size % 2);
  }
  return { width: null, height: null };
}

/**
 * Strips EXIF, XMP, and ICCP metadata chunks from WebP RIFF buffers.
 */
export function stripWebpMetadata(buf: Buffer): Buffer {
  if (
    buf.length < 16 ||
    buf.subarray(0, 4).toString("ascii") !== "RIFF" ||
    buf.subarray(8, 12).toString("ascii") !== "WEBP"
  ) {
    return buf;
  }
  const chunks: Buffer[] = [buf.subarray(8, 12)];
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const fourCc = buf.subarray(offset, offset + 4).toString("ascii");
    const size = buf.readUInt32LE(offset + 4);
    const paddedSize = size + (size % 2);
    const end = offset + 8 + paddedSize;
    if (end > buf.length) break;
    if (!STRIPPED_WEBP_CHUNKS.has(fourCc)) {
      chunks.push(buf.subarray(offset, end));
    }
    offset = end;
  }
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(8);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

export async function uploadMediaAsset(
  params: {
    businessId: string;
    ownerId: string;
    bytes: Buffer;
    altText: string;
  },
  dbOverride?: AppDatabase
) {
  const safeAlt = sanitizePlainText(params.altText ?? "");
  if (safeAlt.length < 2) {
    throw new LoyaltyError(
      "Alt text (at least 2 characters) is required for every image",
      400,
      "ALT_TEXT_REQUIRED"
    );
  }
  if (params.bytes.length === 0 || params.bytes.length > MAX_MEDIA_BYTES) {
    throw new LoyaltyError(
      "Image must be between 1 byte and 2 MB",
      400,
      "INVALID_FILE_SIZE"
    );
  }

  const detected = detectImageMagicBytes(params.bytes);
  if (!detected) {
    throw new LoyaltyError(
      "Unsupported or invalid image file. Only genuine PNG, JPEG, and WebP raster images are allowed (SVG is blocked).",
      400,
      "INVALID_IMAGE_TYPE"
    );
  }

  if (
    (detected.width !== null && detected.width > MAX_IMAGE_DIMENSION) ||
    (detected.height !== null && detected.height > MAX_IMAGE_DIMENSION)
  ) {
    throw new LoyaltyError(
      `Image dimensions exceed ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION} pixels.`,
      400,
      "IMAGE_DIMENSIONS_EXCEEDED"
    );
  }

  // Strip EXIF / XMP / text / comment metadata chunks before storing
  let cleanBytes = params.bytes;
  if (detected.mimeType === "image/png") {
    cleanBytes = stripPngMetadata(params.bytes);
  } else if (detected.mimeType === "image/jpeg") {
    cleanBytes = stripJpegMetadata(params.bytes);
  } else if (detected.mimeType === "image/webp") {
    cleanBytes = stripWebpMetadata(params.bytes);
  }

  const storageKey = `${crypto.randomUUID()}.${detected.ext}`;
  const stored = await getStorageAdapter().putObject({
    key: storageKey,
    body: cleanBytes,
    contentType: detected.mimeType,
  });

  const db = dbOverride ?? (await ensureDbReady());
  const [asset] = await db
    .insert(mediaAssets)
    .values({
      businessId: params.businessId,
      storageKey: stored.key,
      url: stored.url,
      mimeType: detected.mimeType,
      sizeBytes: cleanBytes.length,
      width: detected.width,
      height: detected.height,
      altText: safeAlt,
      usageCount: 0,
      uploadedBy: params.ownerId,
    })
    .returning();

  return asset;
}

export async function deleteMediaAsset(
  params: { businessId: string; assetId: string },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? (await ensureDbReady());
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.id, params.assetId),
        eq(mediaAssets.businessId, params.businessId),
        isNull(mediaAssets.deletedAt)
      )
    )
    .limit(1);

  if (!asset) {
    throw new LoyaltyError("Media asset not found", 404, "MEDIA_NOT_FOUND");
  }
  if (asset.usageCount > 0) {
    throw new LoyaltyError(
      `Cannot delete image while used in ${asset.usageCount} place(s). Replace or remove references first.`,
      409,
      "MEDIA_IN_USE"
    );
  }

  await db
    .update(mediaAssets)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(mediaAssets.id, asset.id));

  await getStorageAdapter().deleteObject(asset.storageKey).catch(() => {});
  return { deleted: true, id: asset.id };
}
