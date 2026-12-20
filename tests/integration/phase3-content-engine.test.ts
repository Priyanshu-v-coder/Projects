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
  stripJpegMetadata,
  stripPngMetadata,
  stripWebpMetadata,
  uploadMediaAsset,
} from "@/server/services/media-service";
import { GET as previewRouteGet } from "@/app/api/admin/content/preview/route";
import { createRoleSession, ROLE_COOKIE_NAMES } from "@/server/auth/session";
import { registerCustomer } from "@/server/services/customer-service";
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

  it("strips JPEG EXIF GPS data, WebP EXIF/XMP chunks, and rejects decompression-bomb-style image headers", async () => {
    // Minimal JPEG with APP1 EXIF GPS segment
    const gpsPayload = Buffer.from("Exif\0\0GPSLatitude:12.9716N");
    const app1Len = Buffer.alloc(2);
    app1Len.writeUInt16BE(gpsPayload.length + 2, 0);
    const dirtyJpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe1]),
      app1Len,
      gpsPayload,
      Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xff, 0xd9]),
    ]);
    const cleanJpeg = stripJpegMetadata(dirtyJpeg);
    expect(cleanJpeg.includes(Buffer.from("GPSLatitude"))).toBe(false);
    expect(cleanJpeg.length).toBeLessThan(dirtyJpeg.length);

    // Minimal WebP with VP8X + EXIF + XMP chunks
    const vp8xData = Buffer.alloc(10);
    vp8xData.writeUIntLE(99, 4, 3); // width = 100
    vp8xData.writeUIntLE(99, 7, 3); // height = 100
    const exifData = Buffer.from("EXIF_GPS_SECRET");
    const xmpData = Buffer.from("<x:xmpmeta>SECRET</x:xmpmeta>");
    const makeWebpChunk = (id: string, data: Buffer) => {
      const hdr = Buffer.alloc(8);
      hdr.write(id, 0, "ascii");
      hdr.writeUInt32LE(data.length, 4);
      const pad = data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
      return Buffer.concat([hdr, data, pad]);
    };
    const webpBody = Buffer.concat([
      Buffer.from("WEBP", "ascii"),
      makeWebpChunk("VP8X", vp8xData),
      makeWebpChunk("EXIF", exifData),
      makeWebpChunk("XMP ", xmpData),
    ]);
    const riffHdr = Buffer.alloc(8);
    riffHdr.write("RIFF", 0, "ascii");
    riffHdr.writeUInt32LE(webpBody.length, 4);
    const dirtyWebp = Buffer.concat([riffHdr, webpBody]);

    const cleanWebp = stripWebpMetadata(dirtyWebp);
    expect(cleanWebp.includes(Buffer.from("EXIF_GPS_SECRET"))).toBe(false);
    expect(cleanWebp.includes(Buffer.from("xmpmeta"))).toBe(false);
    expect(detectImageMagicBytes(cleanWebp)?.width).toBe(100);

    // Decompression-bomb-style WebP (10000x10000 > 4096 cap) rejected
    const bombVp8x = Buffer.alloc(10);
    bombVp8x.writeUIntLE(9999, 4, 3);
    bombVp8x.writeUIntLE(9999, 7, 3);
    const bombBody = Buffer.concat([Buffer.from("WEBP", "ascii"), makeWebpChunk("VP8X", bombVp8x)]);
    const bombRiff = Buffer.alloc(8);
    bombRiff.write("RIFF", 0, "ascii");
    bombRiff.writeUInt32LE(bombBody.length, 4);
    const bombWebp = Buffer.concat([bombRiff, bombBody]);
    await expect(
      uploadMediaAsset(
        { businessId: ctx.businessId, ownerId, bytes: bombWebp, altText: "Bomb" },
        ctx.db
      )
    ).rejects.toMatchObject({ code: "IMAGE_DIMENSIONS_EXCEEDED" });
  });

  it("customer session and anonymous cannot read drafts via preview API (401), and owner preview never contaminates published cache", async () => {
    const cust = await registerCustomer(
      { name: "Draft Check Guest", phoneRaw: "9899001122", pin: "123456", acceptedTerms: true, ipHash: "dc-1" },
      ctx.db
    );
    const custSess = await createRoleSession(
      { businessId: ctx.businessId, role: "customer", userId: cust.customer.id, ipHash: "dc-1" },
      ctx.db
    );

    const anonRes = await previewRouteGet(
      new Request("http://localhost:3000/api/admin/content/preview")
    );
    expect(anonRes.status).toBe(401);

    const custRes = await previewRouteGet(
      new Request("http://localhost:3000/api/admin/content/preview", {
        headers: {
          cookie: `${ROLE_COOKIE_NAMES.customer}=${custSess.rawToken}`,
        },
      })
    );
    expect(custRes.status).toBe(401);

    await saveDraftEntry(
      { businessId: ctx.businessId, ownerId, key: "card.title", value: "UNPUBLISHED DRAFT TITLE" },
      ctx.db
    );
    const ownerTok = mintPreviewToken({ businessId: ctx.businessId, ownerId, ttlSeconds: 120 });
    const prevRes = await previewRouteGet(
      new Request(`http://localhost:3000/api/admin/content/preview?token=${ownerTok}`)
    );
    expect(prevRes.status).toBe(200);
    expect(prevRes.headers.get("Cache-Control")).toBe("no-store");
    expect(prevRes.headers.get("X-Robots-Tag")).toContain("noindex");
    const prevJson = (await prevRes.json()) as { draft: { entries: Record<string, string> } };
    expect(prevJson.draft.entries["card.title"]).toBe("UNPUBLISHED DRAFT TITLE");

    const pubAfterPreview = await getPublishedContentBundle(ctx.businessId, ctx.db);
    expect(pubAfterPreview.entries["card.title"]).not.toBe("UNPUBLISHED DRAFT TITLE");
  });

  it("two concurrent publishes with the same expectedVersion result in exactly one success and one 409 VERSION_CONFLICT", async () => {
    const revs = await ctx.db
      .select({ version: contentRevisions.version })
      .from(contentRevisions)
      .where(eq(contentRevisions.businessId, ctx.businessId));
    const currentVer = revs.reduce((m, r) => Math.max(m, r.version), 0);

    await saveDraftEntry(
      { businessId: ctx.businessId, ownerId, key: "action.menu", value: "Fresh Menu" },
      ctx.db
    );

    const [r1, r2] = await Promise.allSettled([
      publishContent(
        { businessId: ctx.businessId, ownerId, expectedVersion: currentVer, summary: "Race A" },
        ctx.db
      ),
      publishContent(
        { businessId: ctx.businessId, ownerId, expectedVersion: currentVer, summary: "Race B" },
        ctx.db
      ),
    ]);
    const okCount = [r1, r2].filter((r) => r.status === "fulfilled").length;
    const conflictCount = [r1, r2].filter(
      (r) =>
        r.status === "rejected" &&
        (r.reason as { code?: string })?.code === "VERSION_CONFLICT"
    ).length;
    expect(okCount).toBe(1);
    expect(conflictCount).toBe(1);
  });
});
