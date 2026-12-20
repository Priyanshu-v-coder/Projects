import { NextResponse } from "next/server";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { ensureDbReady } from "@/server/db";
import {
  getDraftContentBundle,
  verifyPreviewToken,
} from "@/server/services/content-service";

/**
 * Draft preview endpoint.
 * Strictly requires EITHER a valid signed, short-lived, owner-bound `token`
 * OR an active Owner (`admin`) session. Customers and anonymous callers are rejected.
 */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const token = url.searchParams.get("token")?.trim();

    if (token) {
      const check = verifyPreviewToken(token);
      if (!check.valid) {
        return NextResponse.json(
          { error: "Invalid or expired preview token" },
          { status: 401 }
        );
      }
      const db = await ensureDbReady();
      const draft = await getDraftContentBundle(check.businessId, db);
      return NextResponse.json(
        { preview: true, ownerId: check.ownerId, draft },
        {
          headers: {
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex, nofollow",
          },
        }
      );
    }

    const { session } = await requireRoleAuth(req, "admin");
    const db = await ensureDbReady();
    const draft = await getDraftContentBundle(session.businessId, db);
    return NextResponse.json(
      { preview: true, ownerId: session.userId, draft },
      {
        headers: {
          "Cache-Control": "no-store",
          "X-Robots-Tag": "noindex, nofollow",
        },
      }
    );
  } catch (err) {
    return authErrorResponse(err);
  }
}
