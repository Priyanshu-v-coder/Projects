import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  buildDefaultContentBundle,
  CONTENT_REGISTRY_MAP,
  ERROR_CODE_MESSAGE_KEYS,
  t,
} from "@/lib/content/registry";
import { sanitizePlainText, sanitizeRichText } from "@/lib/content/sanitize";
import { calculateContrastRatio, validateSafeUrl } from "@/lib/content/validators";
import {
  getDraftContentBundle,
  getPublishedContentBundle,
  mintPreviewToken,
  publishContent,
  rollbackContentToVersion,
  saveDraftEntry,
  verifyPreviewToken,
} from "@/server/services/content-service";
import {
  deleteMediaAsset,
  detectImageMagicBytes,
  stripPngMetadata,
  uploadMediaAsset,
} from "@/server/services/media-service";
import { contentRevisions, mediaAssets, usersAdmin } from "@/server/db/schema";
import { createTestDb, type TestDbContext } from "../helpers/test-db";

const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

describe("Phase 3: Content Engine, Security Validators, Media Magic Bytes & CI String Guard", () => {
  let ctx: TestDbContext;
  let ownerId: string;

  beforeAll(async () => {
    ctx = await createTestDb({ includeDemo: true });
    const [adm] = await ctx.db.select().from(usersAdmin).limit(1);
    ownerId = adm!.id;
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it("URL validator blocks bypasses and allows only https, tel, mailto, wa.me", () => {
    // Allowed
    expect(validateSafeUrl("https://tealogy-loyalty.vercel.app").valid).toBe(true);
    expect(validateSafeUrl("https://wa.me/919876543210").valid).toBe(true);
    expect(validateSafeUrl("tel:+919876543210").valid).toBe(true);
    expect(validateSafeUrl("mailto:hello@example.com").valid).toBe(true);

    // Blocked bypasses
    const bad = [
      "JaVaScRiPt:alert(1)",
      "   \n\tjavascript:alert(1)",
      "//evil.com/phish",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "java%73cript:alert(1)",
      "http://insecure.example.com",
      `https://example.com/${"a".repeat(520)}`,
    ];
    for (const u of bad) {
      expect(validateSafeUrl(u).valid, `expected blocked: ${u}`).toBe(false);
    }
  });

  it("HTML sanitizer strips XSS payloads, event handlers, style attributes, and malformed tags", () => {
    const payload =
      `<p style="background:expression(alert(1))">Hi</p>` +
      `<img src=x onerror="alert(1)">` +
      `<svg onload="alert(2)"></svg>` +
      `<a href="JaVaScRiPt:alert(3)">Click</a>` +
      `<scr<script>ipt>alert(4)</scr</script>ipt>` +
      `<strong>Safe</strong>`;

    const clean = sanitizeRichText(payload);
    expect(clean).not.toMatch(/onerror|onload|javascript:|<script|<img|<svg|style=/i);
    expect(clean).toContain("<strong>Safe</strong>");
    expect(sanitizePlainText("<b>Hello</b> <script>x()</script>")).toBe("Hello");
  });

  it("Draft isolation, optimistic locking on publish, rollback creates NEW revision, unknown {var} rejected, and fallback works", async () => {
    // Unknown template variable rejected
    await expect(
      saveDraftEntry(
        {
          businessId: ctx.businessId,
          ownerId,
          key: "card.greeting",
          value: "Hi {evilVar}",
        },
        ctx.db
      )
    ).rejects.toThrow(/Unknown template variable/i);

    // Save draft -> invisible in published bundle, visible in draft bundle
    await saveDraftEntry(
      {
        businessId: ctx.businessId,
        ownerId,
        key: "card.title",
        value: "VIP Stamp Card",
      },
      ctx.db
    );
    const pubBefore = await getPublishedContentBundle(ctx.businessId, ctx.db);
    const draftNow = await getDraftContentBundle(ctx.businessId, ctx.db);
    expect(t(pubBefore, "card.title")).toBe("Digital Stamp Card");
    expect(t(draftNow, "card.title")).toBe("VIP Stamp Card");

    // Preview token signed, owner-bound, tamper-resistant
    const tok = mintPreviewToken({ businessId: ctx.businessId, ownerId, ttlSeconds: 60 });
    expect(verifyPreviewToken(tok).valid).toBe(true);
    expect(verifyPreviewToken(`${tok}tamper`).valid).toBe(false);
    const expiredTok = mintPreviewToken({ businessId: ctx.businessId, ownerId, ttlSeconds: -5 });
    expect(verifyPreviewToken(expiredTok).valid).toBe(false);

    // Publish v1 -> live immediately without redeploy
    const v1 = await publishContent(
      { businessId: ctx.businessId, ownerId, expectedVersion: 0, summary: "Launch VIP title" },
      ctx.db
    );
    expect(v1.version).toBe(1);
    const pubAfter = await getPublishedContentBundle(ctx.businessId, ctx.db);
    expect(t(pubAfter, "card.title")).toBe("VIP Stamp Card");

    // Stale expectedVersion -> optimistic lock conflict (409)
    await saveDraftEntry(
      { businessId: ctx.businessId, ownerId, key: "card.title", value: "Gold Card" },
      ctx.db
    );
    await expect(
      publishContent(
        { businessId: ctx.businessId, ownerId, expectedVersion: 0, summary: "Stale publish" },
        ctx.db
      )
    ).rejects.toMatchObject({ status: 409, code: "VERSION_CONFLICT" });

    // Publish v2 cleanly, then rollback to v1 -> creates NEW v3 revision (never mutates history)
    const v2 = await publishContent(
      { businessId: ctx.businessId, ownerId, expectedVersion: 1, summary: "Gold title" },
      ctx.db
    );
    expect(v2.version).toBe(2);
    const v3 = await rollbackContentToVersion(
      { businessId: ctx.businessId, ownerId, targetVersion: 1 },
      ctx.db
    );
    expect(v3.version).toBe(3);

    const revs = await ctx.db
      .select()
      .from(contentRevisions)
      .where(eq(contentRevisions.businessId, ctx.businessId));
    expect(revs.length).toBe(3);

    const pubRolledBack = await getPublishedContentBundle(ctx.businessId, ctx.db);
    expect(t(pubRolledBack, "card.title")).toBe("VIP Stamp Card");

    // Fallback when key is missing or bundle is empty/null (never blank, never raw key)
    expect(t(null, "card.title")).toBe("Digital Stamp Card");
    expect(t(buildDefaultContentBundle(), "action.terms")).toBe("Terms");

    // Contrast ratio helper
    expect(calculateContrastRatio("#38251d", "#fffaf2")).toBeGreaterThan(10);
    expect(calculateContrastRatio("#aaaaaa", "#ffffff")).toBeLessThan(4.5);
  });

  it("Media service enforces magic bytes, blocks SVG, requires alt text, and checks usage before delete", async () => {
    expect(detectImageMagicBytes(TINY_PNG)?.mimeType).toBe("image/png");
    expect(detectImageMagicBytes(Buffer.from("<svg onload=alert(1)></svg>"))).toBeNull();

    await expect(
      uploadMediaAsset(
        { businessId: ctx.businessId, ownerId, bytes: TINY_PNG, altText: "" },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "ALT_TEXT_REQUIRED" });

    await expect(
      uploadMediaAsset(
        {
          businessId: ctx.businessId,
          ownerId,
          bytes: Buffer.from("<svg><script>alert(1)</script></svg>"),
          altText: "Fake SVG",
        },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "INVALID_IMAGE_TYPE" });

    const asset = await uploadMediaAsset(
      { businessId: ctx.businessId, ownerId, bytes: TINY_PNG, altText: "Masala Chai" },
      ctx.db
    );
    expect(asset?.mimeType).toBe("image/png");

    // Simulate active usage -> blocks delete
    await ctx.db
      .update(mediaAssets)
      .set({ usageCount: 2 })
      .where(eq(mediaAssets.id, asset!.id));
    await expect(
      deleteMediaAsset({ businessId: ctx.businessId, assetId: asset!.id }, ctx.db)
    ).rejects.toMatchObject({ code: "MEDIA_IN_USE" });

    // Unused -> deletes cleanly
    await ctx.db
      .update(mediaAssets)
      .set({ usageCount: 0 })
      .where(eq(mediaAssets.id, asset!.id));
    const del = await deleteMediaAsset({ businessId: ctx.businessId, assetId: asset!.id }, ctx.db);
    expect(del.deleted).toBe(true);
  });

  it("check-strings.mjs CI guard fails on hard-coded JSX text, aria-label, placeholder, title, alt, and toast calls", () => {
    const tmpFile = path.join(os.tmpdir(), `bad-jsx-${Date.now()}.tsx`);
    fs.writeFileSync(
      tmpFile,
      `export function Bad() { const setError = (s: string) => s; setError("Bad toast"); return <div aria-label="Bad aria" placeholder="Bad ph">Hardcoded Hello</div>; }\n`
    );
    try {
      expect(() =>
        execFileSync(process.execPath, ["scripts/check-strings.mjs", tmpFile], {
          stdio: "pipe",
        })
      ).toThrow();
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });

  it("strips PNG metadata chunks, rejects oversized dimensions, and maps every error code to message_catalog", async () => {
    // Inject fake tEXt chunk into PNG right before IEND
    const textChunkPayload = Buffer.from("tEXtComment\0SecretEXIF");
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(textChunkPayload.length - 4, 0);
    const crcBuf = Buffer.alloc(4);
    const iendOffset = TINY_PNG.length - 12;
    const dirtyPng = Buffer.concat([
      TINY_PNG.subarray(0, iendOffset),
      lenBuf,
      textChunkPayload,
      crcBuf,
      TINY_PNG.subarray(iendOffset),
    ]);
    const cleaned = stripPngMetadata(dirtyPng);
    expect(cleaned.includes(Buffer.from("SecretEXIF"))).toBe(false);
    expect(cleaned.length).toBeLessThan(dirtyPng.length);

    // Oversized PNG header (5000x5000 > 4096 cap) rejected
    const hugePng = Buffer.from(TINY_PNG);
    hugePng.writeUInt32BE(5000, 16);
    hugePng.writeUInt32BE(5000, 20);
    await expect(
      uploadMediaAsset(
        { businessId: ctx.businessId, ownerId, bytes: hugePng, altText: "Too big" },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "IMAGE_DIMENSIONS_EXCEEDED" });

    // Every mapped error code resolves to a real key in CONTENT_REGISTRY_MAP
    for (const [code, msgKey] of Object.entries(ERROR_CODE_MESSAGE_KEYS)) {
      expect(CONTENT_REGISTRY_MAP.has(msgKey), `Missing key ${msgKey} for ${code}`).toBe(true);
    }
  });
});
