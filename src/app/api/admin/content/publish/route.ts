import { NextResponse } from "next/server";
import { z } from "zod";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getClientIpHash } from "@/server/auth/session";
import { ensureDbReady } from "@/server/db";
import {
  mintPreviewToken,
  publishContent,
  rollbackContentToVersion,
} from "@/server/services/content-service";
import { LoyaltyError } from "@/server/services/loyalty-engine";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("publish"),
    expectedVersion: z.number().int().min(0),
    summary: z.string().trim().max(160).optional(),
  }),
  z.object({
    action: z.literal("rollback"),
    targetVersion: z.number().int().min(1),
  }),
  z.object({
    action: z.literal("mint_preview"),
    ttlSeconds: z.number().int().min(60).max(1800).optional(),
  }),
]);

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const ipHash = getClientIpHash(req);
    const parsed = actionSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid action payload" },
        { status: 400 }
      );
    }

    const db = await ensureDbReady();
    if (parsed.data.action === "publish") {
      const result = await publishContent(
        {
          businessId: session.businessId,
          ownerId: session.userId,
          expectedVersion: parsed.data.expectedVersion,
          summary: parsed.data.summary,
          ipHash,
        },
        db
      );
      return NextResponse.json({ ok: true, ...result });
    }

    if (parsed.data.action === "rollback") {
      const result = await rollbackContentToVersion(
        {
          businessId: session.businessId,
          ownerId: session.userId,
          targetVersion: parsed.data.targetVersion,
          ipHash,
        },
        db
      );
      return NextResponse.json({ ok: true, ...result });
    }

    const token = mintPreviewToken({
      businessId: session.businessId,
      ownerId: session.userId,
      ttlSeconds: parsed.data.ttlSeconds,
    });
    return NextResponse.json({ ok: true, previewToken: token });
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
