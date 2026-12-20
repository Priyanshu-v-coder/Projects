import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import sanitizeHtml from "sanitize-html";
import { z } from "zod";
import { adminSettingsSchema } from "@/lib/validation/schemas";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getClientIpHash } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { business, settings, termsVersions } from "@/server/db/schema";
import { writeAuditLog } from "@/server/services/audit";
import { getDefaultBusinessAndSettings } from "@/server/services/customer-service";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin", { allowOnboarding: true });
    const db = getDb();
    const { biz, cfg } = await getDefaultBusinessAndSettings(db);

    const [currentTerms] = await db
      .select()
      .from(termsVersions)
      .where(
        and(
          eq(termsVersions.businessId, session.businessId),
          eq(termsVersions.isCurrent, true)
        )
      )
      .limit(1);

    return NextResponse.json({
      business: biz,
      settings: cfg,
      terms: currentTerms ?? null,
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const ipHash = getClientIpHash(req);
    const db = getDb();
    const body = (await req.json()) as Record<string, unknown>;

    if (body.kind === "terms") {
      const parsedTerms = z
        .object({
          bodyHtml: z.string().min(20).max(20_000),
          isMaterialChange: z.boolean().default(true),
        })
        .safeParse(body);
      if (!parsedTerms.success) {
        return NextResponse.json({ error: "Invalid T&C content" }, { status: 400 });
      }

      const clean = sanitizeHtml(parsedTerms.data.bodyHtml, {
        allowedTags: ["h3", "h4", "p", "ul", "ol", "li", "strong", "em", "br"],
        allowedAttributes: {},
      });

      const [latest] = await db
        .select()
        .from(termsVersions)
        .where(eq(termsVersions.businessId, session.businessId))
        .orderBy(desc(termsVersions.version))
        .limit(1);

      const nextVer = (latest?.version ?? 0) + 1;
      await db.transaction(async (tx) => {
        await tx
          .update(termsVersions)
          .set({ isCurrent: false })
          .where(eq(termsVersions.businessId, session.businessId));

        await tx.insert(termsVersions).values({
          businessId: session.businessId,
          version: nextVer,
          bodyHtmlSanitized: clean,
          isMaterialChange: parsedTerms.data.isMaterialChange,
          isCurrent: true,
        });

        await writeAuditLog(tx as unknown as typeof db, {
          businessId: session.businessId,
          actorId: session.userId,
          role: "admin",
          action: "terms.published",
          entityType: "terms_versions",
          entityId: String(nextVer),
          after: { version: nextVer, isMaterialChange: parsedTerms.data.isMaterialChange },
          ipHash,
        });
      });

      return NextResponse.json({ ok: true, version: nextVer });
    }

    const parsed = adminSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid settings" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    await db.transaction(async (tx) => {
      await tx
        .update(business)
        .set({
          name: d.name,
          tagline: d.tagline,
          logoUrl: d.logoUrl ?? null,
          googleReviewUrl: d.googleReviewUrl,
          announcement: d.announcement ?? null,
          timezone: d.timezone,
          defaultCountry: d.defaultCountry.toUpperCase(),
          currency: d.currency.toUpperCase(),
          theme: d.theme,
          updatedAt: new Date(),
        })
        .where(eq(business.id, session.businessId));

      await tx
        .update(settings)
        .set({
          stampsRequired: d.stampsRequired,
          rewardPickCount: d.rewardPickCount,
          expiryMonths: d.expiryMonths,
          claimWindowDays: d.claimWindowDays,
          welcomeStampEnabled: d.welcomeStampEnabled,
          minStampGapMinutes: d.minStampGapMinutes,
          maxStampsPerDay: d.maxStampsPerDay,
          minBillAmount: String(d.minBillAmount),
          pinLength: d.pinLength,
          staffPhoneBlocklist: d.staffPhoneBlocklist,
          updatedAt: new Date(),
        })
        .where(eq(settings.businessId, session.businessId));

      await writeAuditLog(tx as unknown as typeof db, {
        businessId: session.businessId,
        actorId: session.userId,
        role: "admin",
        action: "settings.updated",
        entityType: "settings",
        entityId: session.businessId,
        after: { stampsRequired: d.stampsRequired, expiryMonths: d.expiryMonths },
        ipHash,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return authErrorResponse(err);
  }
}
