import crypto from "crypto";
import { cache } from "react";
import { unstable_cache, revalidateTag } from "next/cache";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { getEnv } from "@/server/config/env";
import { ensureDbReady, type AppDatabase } from "@/server/db";
import {
  contentEntries,
  contentRevisions,
  featureFlags,
  messageCatalog,
  siteSections,
} from "@/server/db/schema";
import {
  buildDefaultContentBundle,
  CONTENT_REGISTRY,
  CONTENT_REGISTRY_MAP,
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_SITE_SECTIONS,
  type ContentBundle,
} from "@/lib/content/registry";
import { sanitizePlainText, sanitizeRichText } from "@/lib/content/sanitize";
import { validateSafeUrl, validateTemplateVariables } from "@/lib/content/validators";
import { writeAuditLog } from "./audit";
import { LoyaltyError } from "./loyalty-engine";

export const CONTENT_CACHE_TAG = "content";

export async function seedContentDefaults(db: AppDatabase, businessId: string) {
  for (const item of CONTENT_REGISTRY) {
    if (item.group === "messages") {
      await db
        .insert(messageCatalog)
        .values({
          businessId,
          key: item.key,
          groupName: item.group,
          label: item.label,
          maxLength: item.maxLength,
          allowedVars: item.allowedVariables,
          draftValue: item.defaultValue,
          publishedValue: item.defaultValue,
        })
        .onConflictDoNothing();
    } else {
      await db
        .insert(contentEntries)
        .values({
          businessId,
          key: item.key,
          groupName: item.group,
          label: item.label,
          helpText: item.helpText,
          maxLength: item.maxLength,
          allowedVars: item.allowedVariables,
          isRichText: Boolean(item.isRichText),
          isCore: Boolean(item.isCore),
          draftValue: item.defaultValue,
          publishedValue: item.defaultValue,
        })
        .onConflictDoNothing();
    }
  }

  for (const flag of DEFAULT_FEATURE_FLAGS) {
    await db
      .insert(featureFlags)
      .values({
        businessId,
        key: flag.key,
        label: flag.label,
        description: flag.description,
        draftEnabled: flag.defaultEnabled,
        publishedEnabled: flag.defaultEnabled,
      })
      .onConflictDoNothing();
  }

  const existingSections = await db
    .select({ id: siteSections.id })
    .from(siteSections)
    .where(and(eq(siteSections.businessId, businessId), isNull(siteSections.deletedAt)))
    .limit(1);

  if (existingSections.length === 0) {
    for (const sec of DEFAULT_SITE_SECTIONS) {
      await db.insert(siteSections).values({
        businessId,
        sectionType: sec.sectionType,
        title: sec.title,
        sortOrder: sec.sortOrder,
        isVisible: sec.isVisible,
        isLocked: sec.isLocked,
        draftConfig: sec.config as unknown as Record<string, unknown>,
        publishedConfig: sec.config as unknown as Record<string, unknown>,
      });
    }
  }
}

function sanitizeFieldValue(
  value: string,
  opts: { isRichText: boolean; maxLength: number; allowedVars: string[] }
): string {
  const cleaned = opts.isRichText
    ? sanitizeRichText(value)
    : sanitizePlainText(value);

  if (cleaned.length > opts.maxLength) {
    throw new LoyaltyError(
      `Content exceeds maximum length of ${opts.maxLength} characters`,
      400,
      "CONTENT_TOO_LONG"
    );
  }

  const varCheck = validateTemplateVariables(cleaned, opts.allowedVars);
  if (!varCheck.valid) {
    throw new LoyaltyError(
      `Unknown template variable(s): ${varCheck.unknownVars.join(", ")}`,
      400,
      "UNKNOWN_TEMPLATE_VAR"
    );
  }
  return cleaned;
}

function sanitizeSectionConfigUrls(config: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...config };
  for (const key of ["ctaHref", "href", "url", "linkUrl"]) {
    if (typeof out[key] === "string" && out[key].trim().length > 0) {
      const val = out[key] as string;
      // Allow in-page anchor links like "#join"
      if (val.startsWith("#")) continue;
      const check = validateSafeUrl(val);
      if (!check.valid || !check.sanitized) {
        throw new LoyaltyError(check.reason ?? "Invalid URL", 400, "UNSAFE_URL");
      }
      out[key] = check.sanitized;
    }
  }
  if (typeof out.bodyHtml === "string") {
    out.bodyHtml = sanitizeRichText(out.bodyHtml);
  }
  if (typeof out.heading === "string") {
    out.heading = sanitizePlainText(out.heading);
  }
  if (typeof out.subheading === "string") {
    out.subheading = sanitizePlainText(out.subheading);
  }
  if (typeof out.altText === "string") {
    out.altText = sanitizePlainText(out.altText);
  }
  return out;
}

async function fetchContentBundleFromDb(
  db: AppDatabase,
  businessId: string,
  mode: "published" | "draft"
): Promise<ContentBundle> {
  const fallback = buildDefaultContentBundle();
  try {
    const [entryRows, msgRows, flagRows, sectionRows, latestRev] = await Promise.all([
      db
        .select()
        .from(contentEntries)
        .where(eq(contentEntries.businessId, businessId)),
      db
        .select()
        .from(messageCatalog)
        .where(eq(messageCatalog.businessId, businessId)),
      db
        .select()
        .from(featureFlags)
        .where(eq(featureFlags.businessId, businessId)),
      db
        .select()
        .from(siteSections)
        .where(
          and(
            eq(siteSections.businessId, businessId),
            isNull(siteSections.deletedAt)
          )
        )
        .orderBy(asc(siteSections.sortOrder)),
      db
        .select({ version: contentRevisions.version })
        .from(contentRevisions)
        .where(eq(contentRevisions.businessId, businessId))
        .orderBy(desc(contentRevisions.version))
        .limit(1),
    ]);

    const entries = { ...fallback.entries };
    for (const row of entryRows) {
      const raw = mode === "draft" ? row.draftValue : row.publishedValue;
      // Sanitize on render as defense in depth
      entries[row.key] = row.isRichText
        ? sanitizeRichText(raw)
        : sanitizePlainText(raw);
    }

    const messages = { ...fallback.messages };
    for (const row of msgRows) {
      const raw = mode === "draft" ? row.draftValue : row.publishedValue;
      messages[row.key] = sanitizePlainText(raw);
    }

    const flags = { ...fallback.flags };
    for (const row of flagRows) {
      flags[row.key] =
        mode === "draft" ? row.draftEnabled : row.publishedEnabled;
    }

    const sections = sectionRows
      .filter((s) => mode === "draft" || s.isVisible)
      .map((s) => ({
        id: s.id,
        sectionType: s.sectionType,
        title: sanitizePlainText(s.title),
        sortOrder: s.sortOrder,
        isVisible: s.isVisible,
        isLocked: s.isLocked,
        config: sanitizeSectionConfigUrls(
          (mode === "draft" ? s.draftConfig : s.publishedConfig) ?? {}
        ),
      }));

    return {
      version: latestRev[0]?.version ?? 0,
      entries,
      messages,
      flags,
      sections,
    };
  } catch {
    // Safety net: never render a blank page or raw key if DB fails
    return fallback;
  }
}

const getCachedPublished = unstable_cache(
  async (businessId: string) => {
    const db = await ensureDbReady();
    return fetchContentBundleFromDb(db, businessId, "published");
  },
  ["published-content-bundle"],
  { tags: [CONTENT_CACHE_TAG], revalidate: 300 }
);

/**
 * Single cached content load per request. Always falls back to registry defaults.
 */
export const getPublishedContentBundle = cache(
  async (businessId: string, dbOverride?: AppDatabase): Promise<ContentBundle> => {
    if (dbOverride) {
      return fetchContentBundleFromDb(dbOverride, businessId, "published");
    }
    try {
      return await getCachedPublished(businessId);
    } catch {
      const db = await ensureDbReady();
      return fetchContentBundleFromDb(db, businessId, "published");
    }
  }
);

export async function getDraftContentBundle(
  businessId: string,
  dbOverride?: AppDatabase
): Promise<ContentBundle> {
  const db = dbOverride ?? (await ensureDbReady());
  return fetchContentBundleFromDb(db, businessId, "draft");
}

export async function saveDraftEntry(
  params: {
    businessId: string;
    ownerId: string;
    key: string;
    value: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? (await ensureDbReady());
  const def = CONTENT_REGISTRY_MAP.get(params.key);
  if (!def) {
    throw new LoyaltyError(`Unknown content key: ${params.key}`, 400, "UNKNOWN_KEY");
  }

  const sanitized = sanitizeFieldValue(params.value, {
    isRichText: Boolean(def.isRichText),
    maxLength: def.maxLength,
    allowedVars: def.allowedVariables,
  });

  if (def.group === "messages") {
    const [updated] = await db
      .insert(messageCatalog)
      .values({
        businessId: params.businessId,
        key: def.key,
        groupName: def.group,
        label: def.label,
        maxLength: def.maxLength,
        allowedVars: def.allowedVariables,
        draftValue: sanitized,
        publishedValue: def.defaultValue,
        updatedBy: params.ownerId,
      })
      .onConflictDoUpdate({
        target: [messageCatalog.businessId, messageCatalog.key],
        set: { draftValue: sanitized, updatedBy: params.ownerId, updatedAt: new Date() },
      })
      .returning();
    return updated;
  }

  const [updated] = await db
    .insert(contentEntries)
    .values({
      businessId: params.businessId,
      key: def.key,
      groupName: def.group,
      label: def.label,
      helpText: def.helpText,
      maxLength: def.maxLength,
      allowedVars: def.allowedVariables,
      isRichText: Boolean(def.isRichText),
      isCore: Boolean(def.isCore),
      draftValue: sanitized,
      publishedValue: def.defaultValue,
      updatedBy: params.ownerId,
    })
    .onConflictDoUpdate({
      target: [contentEntries.businessId, contentEntries.key],
      set: { draftValue: sanitized, updatedBy: params.ownerId, updatedAt: new Date() },
    })
    .returning();
  return updated;
}

export async function saveDraftFeatureFlag(
  params: {
    businessId: string;
    ownerId: string;
    key: string;
    enabled: boolean;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? (await ensureDbReady());
  const def = DEFAULT_FEATURE_FLAGS.find((f) => f.key === params.key);
  if (!def) {
    throw new LoyaltyError(`Unknown feature flag: ${params.key}`, 400, "UNKNOWN_FLAG");
  }

  const [updated] = await db
    .insert(featureFlags)
    .values({
      businessId: params.businessId,
      key: def.key,
      label: def.label,
      description: def.description,
      draftEnabled: params.enabled,
      publishedEnabled: def.defaultEnabled,
      updatedBy: params.ownerId,
    })
    .onConflictDoUpdate({
      target: [featureFlags.businessId, featureFlags.key],
      set: {
        draftEnabled: params.enabled,
        updatedBy: params.ownerId,
        updatedAt: new Date(),
      },
    })
    .returning();
  return updated;
}

export async function saveDraftSection(
  params: {
    businessId: string;
    id?: string;
    sectionType:
      | "hero"
      | "text"
      | "image_text"
      | "steps"
      | "benefits"
      | "links"
      | "faq"
      | "banner"
      | "contact";
    title: string;
    sortOrder: number;
    isVisible: boolean;
    config: Record<string, unknown>;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? (await ensureDbReady());
  const safeConfig = sanitizeSectionConfigUrls(params.config);
  const safeTitle = sanitizePlainText(params.title).slice(0, 80);

  if (params.id) {
    const [updated] = await db
      .update(siteSections)
      .set({
        title: safeTitle,
        sortOrder: params.sortOrder,
        isVisible: params.isVisible,
        draftConfig: safeConfig,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(siteSections.id, params.id),
          eq(siteSections.businessId, params.businessId)
        )
      )
      .returning();
    if (!updated) throw new LoyaltyError("Section not found", 404, "SECTION_NOT_FOUND");
    return updated;
  }

  const [created] = await db
    .insert(siteSections)
    .values({
      businessId: params.businessId,
      sectionType: params.sectionType,
      title: safeTitle,
      sortOrder: params.sortOrder,
      isVisible: params.isVisible,
      isLocked: false,
      draftConfig: safeConfig,
      publishedConfig: {},
    })
    .returning();
  return created;
}

/**
 * Atomic publish with optimistic locking (`expectedVersion`).
 * Snapshots to append-only `content_revisions` and calls `revalidateTag("content")`.
 */
export async function publishContent(
  params: {
    businessId: string;
    ownerId: string;
    expectedVersion: number;
    summary?: string;
    ipHash?: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? (await ensureDbReady());
  const now = new Date();

  const published = await db.transaction(async (tx) => {
    const [latest] = await tx
      .select({ version: contentRevisions.version })
      .from(contentRevisions)
      .where(eq(contentRevisions.businessId, params.businessId))
      .orderBy(desc(contentRevisions.version))
      .limit(1);

    const currentVersion = latest?.version ?? 0;
    if (params.expectedVersion !== currentVersion) {
      throw new LoyaltyError(
        `Content was modified by another session (expected v${params.expectedVersion}, current v${currentVersion}). Reload and try again.`,
        409,
        "VERSION_CONFLICT"
      );
    }

    const entries = await tx
      .select()
      .from(contentEntries)
      .where(eq(contentEntries.businessId, params.businessId));
    const messages = await tx
      .select()
      .from(messageCatalog)
      .where(eq(messageCatalog.businessId, params.businessId));
    const flags = await tx
      .select()
      .from(featureFlags)
      .where(eq(featureFlags.businessId, params.businessId));
    const sections = await tx
      .select()
      .from(siteSections)
      .where(
        and(
          eq(siteSections.businessId, params.businessId),
          isNull(siteSections.deletedAt)
        )
      )
      .orderBy(asc(siteSections.sortOrder));

    // Re-validate all drafts before promoting
    for (const row of entries) {
      sanitizeFieldValue(row.draftValue, {
        isRichText: row.isRichText,
        maxLength: row.maxLength,
        allowedVars: row.allowedVars ?? [],
      });
    }
    for (const row of messages) {
      sanitizeFieldValue(row.draftValue, {
        isRichText: false,
        maxLength: row.maxLength,
        allowedVars: row.allowedVars ?? [],
      });
    }

    const snapshot = {
      entries: Object.fromEntries(entries.map((e) => [e.key, e.draftValue])),
      messages: Object.fromEntries(messages.map((m) => [m.key, m.draftValue])),
      flags: Object.fromEntries(flags.map((f) => [f.key, f.draftEnabled])),
      sections: sections.map((s) => ({
        id: s.id,
        sectionType: s.sectionType,
        title: s.title,
        sortOrder: s.sortOrder,
        isVisible: s.isVisible,
        config: s.draftConfig,
      })),
    };

    const nextVersion = currentVersion + 1;
    let revRow;
    try {
      const [inserted] = await tx
        .insert(contentRevisions)
        .values({
          businessId: params.businessId,
          version: nextVersion,
          snapshotJson: snapshot,
          summary: params.summary ?? `Published v${nextVersion}`,
          publishedBy: params.ownerId,
          publishedAt: now,
        })
        .returning();
      revRow = inserted;
    } catch {
      throw new LoyaltyError(
        "Concurrent publish detected. Please reload and retry.",
        409,
        "VERSION_CONFLICT"
      );
    }

    for (const row of entries) {
      await tx
        .update(contentEntries)
        .set({ publishedValue: row.draftValue, updatedAt: now })
        .where(eq(contentEntries.id, row.id));
    }
    for (const row of messages) {
      await tx
        .update(messageCatalog)
        .set({ publishedValue: row.draftValue, updatedAt: now })
        .where(eq(messageCatalog.id, row.id));
    }
    for (const row of flags) {
      await tx
        .update(featureFlags)
        .set({ publishedEnabled: row.draftEnabled, updatedAt: now })
        .where(eq(featureFlags.id, row.id));
    }
    for (const sec of sections) {
      await tx
        .update(siteSections)
        .set({ publishedConfig: sec.draftConfig, updatedAt: now })
        .where(eq(siteSections.id, sec.id));
    }

    await writeAuditLog(tx as unknown as AppDatabase, {
      businessId: params.businessId,
      actorId: params.ownerId,
      role: "admin",
      action: "content.published",
      entityType: "content_revision",
      entityId: revRow?.id,
      after: { version: nextVersion, summary: params.summary },
      ipHash: params.ipHash,
    });

    return { version: nextVersion, revision: revRow };
  });

  try {
    revalidateTag(CONTENT_CACHE_TAG);
  } catch {
    // Non-Next test runtime ignores revalidateTag
  }
  return published;
}

/**
 * Rolls back to a previous revision snapshot by creating a NEW revision (never edits history).
 */
export async function rollbackContentToVersion(
  params: {
    businessId: string;
    ownerId: string;
    targetVersion: number;
    ipHash?: string;
  },
  dbOverride?: AppDatabase
) {
  const db = dbOverride ?? (await ensureDbReady());
  const [target] = await db
    .select()
    .from(contentRevisions)
    .where(
      and(
        eq(contentRevisions.businessId, params.businessId),
        eq(contentRevisions.version, params.targetVersion)
      )
    )
    .limit(1);

  if (!target) {
    throw new LoyaltyError("Revision not found", 404, "REVISION_NOT_FOUND");
  }

  const [latest] = await db
    .select({ version: contentRevisions.version })
    .from(contentRevisions)
    .where(eq(contentRevisions.businessId, params.businessId))
    .orderBy(desc(contentRevisions.version))
    .limit(1);

  const snap = target.snapshotJson as {
    entries?: Record<string, string>;
    messages?: Record<string, string>;
    flags?: Record<string, boolean>;
  };

  for (const [key, val] of Object.entries(snap.entries ?? {})) {
    if (CONTENT_REGISTRY_MAP.has(key)) {
      await saveDraftEntry(
        { businessId: params.businessId, ownerId: params.ownerId, key, value: val },
        db
      );
    }
  }
  for (const [key, val] of Object.entries(snap.messages ?? {})) {
    if (CONTENT_REGISTRY_MAP.has(key)) {
      await saveDraftEntry(
        { businessId: params.businessId, ownerId: params.ownerId, key, value: val },
        db
      );
    }
  }
  for (const [key, enabled] of Object.entries(snap.flags ?? {})) {
    if (DEFAULT_FEATURE_FLAGS.some((f) => f.key === key)) {
      await saveDraftFeatureFlag(
        { businessId: params.businessId, ownerId: params.ownerId, key, enabled },
        db
      );
    }
  }

  return publishContent(
    {
      businessId: params.businessId,
      ownerId: params.ownerId,
      expectedVersion: latest?.version ?? 0,
      summary: `Rollback to v${params.targetVersion}`,
      ipHash: params.ipHash,
    },
    db
  );
}

/**
 * Signed, short-lived, owner-bound preview token (HMAC-SHA256).
 */
export function mintPreviewToken(params: {
  businessId: string;
  ownerId: string;
  ttlSeconds?: number;
}): string {
  const secret = getEnv().sessionSecret;
  const exp = Math.floor(Date.now() / 1000) + (params.ttlSeconds ?? 600);
  const payload = Buffer.from(
    JSON.stringify({ b: params.businessId, o: params.ownerId, e: exp }),
    "utf8"
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`preview:${payload}`)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyPreviewToken(
  token: string
): { valid: true; businessId: string; ownerId: string } | { valid: false } {
  if (!token || !token.includes(".")) return { valid: false };
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return { valid: false };
  const secret = getEnv().sessionSecret;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`preview:${payload}`)
    .digest("base64url");
  if (sig.length !== expected.length) return { valid: false };
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return { valid: false };
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      b?: string;
      o?: string;
      e?: number;
    };
    if (!parsed.b || !parsed.o || typeof parsed.e !== "number") {
      return { valid: false };
    }
    if (Math.floor(Date.now() / 1000) > parsed.e) {
      return { valid: false };
    }
    return { valid: true, businessId: parsed.b, ownerId: parsed.o };
  } catch {
    return { valid: false };
  }
}
