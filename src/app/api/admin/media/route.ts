import { NextResponse } from "next/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { ensureDbReady } from "@/server/db";
import { mediaAssets } from "@/server/db/schema";
import { LoyaltyError } from "@/server/services/loyalty-engine";
import {
  deleteMediaAsset,
  uploadMediaAsset,
} from "@/server/services/media-service";

export async function GET(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const db = await ensureDbReady();
    const items = await db
      .select()
      .from(mediaAssets)
      .where(
        and(
          eq(mediaAssets.businessId, session.businessId),
          isNull(mediaAssets.deletedAt)
        )
      )
      .orderBy(desc(mediaAssets.createdAt));

    return NextResponse.json({ items });
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const form = await req.formData();
    const file = form.get("file");
    const altText = String(form.get("altText") ?? "");

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Image file is required" }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const db = await ensureDbReady();
    const asset = await uploadMediaAsset(
      {
        businessId: session.businessId,
        ownerId: session.userId,
        bytes,
        altText,
      },
      db
    );
    return NextResponse.json({ ok: true, asset }, { status: 201 });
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

export async function DELETE(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "admin");
    const parsed = z.object({ assetId: z.string().uuid() }).safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Valid assetId required" }, { status: 400 });
    }
    const db = await ensureDbReady();
    const res = await deleteMediaAsset(
      { businessId: session.businessId, assetId: parsed.data.assetId },
      db
    );
    return NextResponse.json(res);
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
