import crypto from "crypto";
import { and, eq, isNull } from "drizzle-orm";
import { ensureDbReady, type AppDatabase } from "@/server/db";
import { mediaAssets } from "@/server/db/schema";
import { sanitizePlainText } from "@/lib/content/sanitize";
import { getStorageAdapter } from "./storage";
import { LoyaltyError } from "./loyalty-engine";

export const MAX_MEDIA_BYTES = 2 * 1024 * 1024; // 2 MB

export interface DetectedImageType {
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  ext: "png" | "jpg" | "webp";
}

/**
 * Verifies real image format from magic bytes (NOT file extension or Content-Type header).
 * Rejects SVG, HTML, scripts, and disguised binaries.
 */
export function detectImageMagicBytes(buf: Buffer): DetectedImageType | null {
  if (buf.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mimeType: "image/png", ext: "png" };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: "jpg" };
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mimeType: "image/webp", ext: "webp" };
  }

  return null;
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

  const storageKey = `${crypto.randomUUID()}.${detected.ext}`;
  const stored = await getStorageAdapter().putObject({
    key: storageKey,
    body: params.bytes,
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
      sizeBytes: params.bytes.length,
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
