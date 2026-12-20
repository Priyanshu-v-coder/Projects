import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import {
  clearSessionCookies,
  getClientIpHash,
  revokeAllUserSessions,
} from "@/server/auth/session";
import { getDb } from "@/server/db";
import { customers } from "@/server/db/schema";
import { writeAuditLog } from "@/server/services/audit";

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "customer");
    const db = getDb();
    const now = new Date();

    await db
      .update(customers)
      .set({
        name: "Deleted Member",
        phoneE164: `deleted-${session.userId}`,
        pinHash: "DELETED",
        status: "deleted",
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(customers.id, session.userId));

    await revokeAllUserSessions("customer", session.userId);
    await writeAuditLog(db, {
      businessId: session.businessId,
      actorId: session.userId,
      role: "customer",
      action: "customer.self_deleted",
      entityType: "customer",
      entityId: session.userId,
      ipHash: getClientIpHash(req),
    });

    const res = NextResponse.json({ ok: true });
    clearSessionCookies(res.cookies, "customer", req);
    return res;
  } catch (err) {
    return authErrorResponse(err);
  }
}
