import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { ensureDbReady } from "@/server/db";
import { contentRevisions } from "@/server/db/schema";
import {
  getDraftContentBundle,
  saveDraftEntry,
  saveDraftFeatureFlag,
  saveDraftSection,
} from "@/server/services/content-service";
import { LoyaltyError } from "@/server/services/loyalty-engine";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const db = await ensureDbReady();
    const draft = await getDraftContentBundle(session.businessId, db);
    const revisions = await db
      .select({
        id: contentRevisions.id,
        version: contentRevisions.version,
        summary: contentRevisions.summary,
        publishedAt: contentRevisions.publishedAt,
      })
      .from(contentRevisions)
      .where(eq(contentRevisions.businessId, session.businessId))
      .orderBy(desc(contentRevisions.version))
      .limit(20);

    return NextResponse.json({ draft, revisions });
  } catch (err) {
    return authErrorResponse(err);
  }
}

const putSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("entry"),
    key: z.string().min(1).max(120),
    value: z.string(),
  }),
  z.object({
    kind: z.literal("flag"),
    key: z.string().min(1).max(120),
    enabled: z.boolean(),
  }),
  z.object({
    kind: z.literal("section"),
    id: z.string().uuid().optional(),
    sectionType: z.enum([
      "hero",
      "text",
      "image_text",
      "steps",
      "benefits",
      "links",
      "faq",
      "banner",
      "contact",
    ]),
    title: z.string().min(1).max(80),
    sortOrder: z.number().int().min(0).max(999),
    isVisible: z.boolean(),
    config: z.record(z.string(), z.unknown()),
  }),
]);

export async function PUT(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const parsed = putSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid content payload" },
        { status: 400 }
      );
    }

    const db = await ensureDbReady();
    if (parsed.data.kind === "entry") {
      const updated = await saveDraftEntry(
        {
          businessId: session.businessId,
          ownerId: session.userId,
          key: parsed.data.key,
          value: parsed.data.value,
        },
        db
      );
      return NextResponse.json({ ok: true, entry: updated });
    }
    if (parsed.data.kind === "flag") {
      const updated = await saveDraftFeatureFlag(
        {
          businessId: session.businessId,
          ownerId: session.userId,
          key: parsed.data.key,
          enabled: parsed.data.enabled,
        },
        db
      );
      return NextResponse.json({ ok: true, flag: updated });
    }
    const updated = await saveDraftSection(
      {
        businessId: session.businessId,
        id: parsed.data.id,
        sectionType: parsed.data.sectionType,
        title: parsed.data.title,
        sortOrder: parsed.data.sortOrder,
        isVisible: parsed.data.isVisible,
        config: parsed.data.config,
      },
      db
    );
    return NextResponse.json({ ok: true, section: updated });
  } catch (err) {
    if (err instanceof LoyaltyError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    return authErrorResponse(err);
  }
}
