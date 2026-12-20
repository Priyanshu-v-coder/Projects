import { NextResponse } from "next/server";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { clearSessionCookies, revokeSessionById } from "@/server/auth/session";

export async function POST(req: Request) {
  try {
    const { session } = await requireRoleAuth(req, "customer");
    await revokeSessionById(session.sessionId);
    const res = NextResponse.json({ ok: true });
    clearSessionCookies(res.cookies, "customer", req);
    return res;
  } catch (err) {
    return authErrorResponse(err);
  }
}
