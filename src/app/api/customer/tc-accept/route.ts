import { NextResponse } from "next/server";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getClientIpHash } from "@/server/auth/session";
import { acceptTermsUpdate } from "@/server/services/customer-service";

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "customer");
    await acceptTermsUpdate(session.userId, session.businessId, getClientIpHash(req));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return authErrorResponse(err);
  }
}
